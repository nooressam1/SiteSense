import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CrawlResult, SelectedPage } from '../audit.types.js';
import { groupFindings } from '../scoring/finding-grouper.js';
import { calculatePriorityScore } from '../scoring/priority.scorer.js';

const FINDING_BATCH_SIZE = 500;

export interface PickedAuditPage extends SelectedPage {
  auditPageId: string;
}

/** Persists the output of a crawl: pages, finding groups and findings. */
@Injectable()
export class CrawlResultsPersister {
  constructor(private readonly prisma: PrismaService) { }

  /**
   * Returns the selected Lighthouse pages with their created audit_page IDs.
   */
  async saveCrawlResults(
    auditId: string,
    crawlResult: CrawlResult,
  ): Promise<PickedAuditPage[]> {
    const picksByUrl = new Map(crawlResult.picks.map((p) => [p.url, p]));
    const groups = groupFindings(crawlResult.findings);
    const totalPages = Math.max(1, crawlResult.pages.length);

      // Prepare all rows and UUIDs in memory before opening the DB transaction.
      const pageIdByUrl = new Map<string, string>();
      const pageRows = crawlResult.pages.map((p) => {
        const id = randomUUID();
        pageIdByUrl.set(p.url, id);
        const pick = picksByUrl.get(p.url);
        return {
          id,
          auditId,
          url: p.url,
          redirectedTo: p.redirectedTo ?? null,
          depth: p.depth,
          inlinks: p.inlinks ?? 0,
          templateKey: p.template,
          httpStatus: p.status ?? null,
          contentType: p.contentType ?? null,
          title: p.title ?? null,
          status: p.error
            ? 'failed'
            : p.redirectedTo || p.skippedReason
              ? 'skipped'
              : 'done',
          error: p.error ?? p.skippedMessage ?? null,
          lighthouseSelected: Boolean(pick),
          selectionReason: pick?.reason ?? null,
          selectionScore: pick?.score ?? null,
        };
      });

      const groupIdByKey = new Map<string, string>();
      const groupRows = groups.map((g) => {
        const id = randomUUID();
        groupIdByKey.set(`${g.source}:${g.ruleId}`, id);
        return {
          id,
          auditId,
          source: g.source,
          ruleId: g.ruleId,
          category: g.category,
          severity: g.severity,
          help: g.help,
          helpUrl: g.helpUrl ?? null,
          occurrenceCount: g.items.length,
          pagesAffected: g.pages.size,
          priorityScore: calculatePriorityScore({
            ruleId: g.ruleId,
            severity: g.severity,
            occurrenceCount: g.items.length,
            pagesAffected: g.pages.size,
            totalPages,
          }),
        };
      });

      const findingRows = groups.flatMap((g) => {
        const groupId = groupIdByKey.get(`${g.source}:${g.ruleId}`) ?? null;
        return g.items.map((f) => {
          const pageId = pageIdByUrl.get(f.pageUrl) ?? null;
          const isSitewide = f.scope === 'site' || pageId === null;
          return {
            auditId,
            auditPageId: isSitewide ? null : pageId,
            isSitewide,
            groupId,
            source: f.source,
            ruleId: f.ruleId,
            category: g.category,
            severity: f.impact ?? 'moderate',
            selector: f.selector,
            htmlSnippet: f.html,
            evidence: {
              pageUrl: f.pageUrl,
              ...(f.affectedUrls ? { affectedUrls: f.affectedUrls } : {}),
            },
          };
        });
      });

      const operations: Prisma.PrismaPromise<unknown>[] = [];

      if (pageRows.length > 0) {
        operations.push(this.prisma.auditPage.createMany({ data: pageRows }));
      }

          if(groupRows.length > 0) {
          operations.push(this.prisma.findingGroup.createMany({ data: groupRows }));
        }

        for (let i = 0; i < findingRows.length; i += FINDING_BATCH_SIZE) {
          operations.push(
            this.prisma.auditFinding.createMany({
              data: findingRows.slice(i, i + FINDING_BATCH_SIZE),
      }),
      );
  }

    operations.push(
      this.prisma.audit.update({
        where: { id: auditId },
        data: { status: 'analyzing' },
  }),
    );

await this.prisma.$transaction(operations);

return crawlResult.picks
  .map((p) => {
    const auditPageId = pageIdByUrl.get(p.url);
    return auditPageId ? { ...p, auditPageId } : null;
  })
  .filter((p): p is PickedAuditPage => p !== null);
  }
}
