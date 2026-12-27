import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CrawlResult, SelectedPage } from '../audit.types.js';
import { groupFindings } from '../scoring/finding-grouper.js';
import { calculatePriorityScore } from '../scoring/priority.scorer.js';

export interface PickedAuditPage extends SelectedPage {
  auditPageId: string;
}

/** Persists the output of a crawl: pages, finding groups and findings. */
@Injectable()
export class CrawlResultsPersister {
  constructor(private readonly prisma: PrismaService) {}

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

    return this.prisma.$transaction(async (tx) => {
      const pageIdByUrl = new Map<string, string>();

      for (const p of crawlResult.pages) {
        const pick = picksByUrl.get(p.url);
        const pageRow = await tx.auditPage.create({
          data: {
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
          },
        });
        pageIdByUrl.set(p.url, pageRow.id);
      }

      for (const g of groups) {
        const groupRow = await tx.findingGroup.create({
          data: {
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
          },
        });

        await tx.auditFinding.createMany({
          data: g.items.map((f) => {
            const pageId = pageIdByUrl.get(f.pageUrl) ?? null;
            const isSitewide = f.scope === 'site' || pageId === null;
            return {
              auditId,
              auditPageId: isSitewide ? null : pageId,
              isSitewide,
              groupId: groupRow.id,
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
          }),
        });
      }

      await tx.audit.update({
        where: { id: auditId },
        data: { status: 'analyzing' },
      });

      return crawlResult.picks
        .map((p) => {
          const auditPageId = pageIdByUrl.get(p.url);
          return auditPageId ? { ...p, auditPageId } : null;
        })
        .filter((p): p is PickedAuditPage => p !== null);
    });
  }
}
