import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { calculateAuditHealthScores } from '../scoring/health.scorer.js';

type Group = { source: string; occurrenceCount: number };

const countBySource = (groups: Group[], source: string) =>
  groups
    .filter((g) => g.source === source)
    .reduce((sum, g) => sum + g.occurrenceCount, 0);

/** Aggregates results into final scores and marks the audit completed. */
@Injectable()
export class AuditFinalizerService {
  constructor(private readonly prisma: PrismaService) {}

  async finalizeAudit(auditId: string) {
    const [pagesCount, findingGroups, lighthouseRuns] = await Promise.all([
      this.prisma.auditPage.count({ where: { auditId } }),
      this.prisma.findingGroup.findMany({ where: { auditId } }),
      this.prisma.lighthouseRun.findMany({
        where: { auditPage: { auditId }, status: 'done' },
      }),
    ]);

    const perfScores = lighthouseRuns
      .map((r) => r.performanceScore)
      .filter((s): s is number => typeof s === 'number');
    const avgPerformance =
      perfScores.length > 0
        ? Math.round(perfScores.reduce((a, b) => a + b, 0) / perfScores.length)
        : null;

    const health = calculateAuditHealthScores({
      findingGroups,
      totalPages: pagesCount,
      avgPerformance,
    });

    const scores = {
      ...health,
      totalPages: pagesCount,
      findingGroups: findingGroups.length,
      seoFindings: countBySource(findingGroups, 'seo'),
      axeFindings: countBySource(findingGroups, 'axe'),
      customFindings: countBySource(findingGroups, 'custom'),
      lighthouseRuns: lighthouseRuns.length,
      avgPerformance,
    };

    await this.prisma.audit.update({
      where: { id: auditId },
      data: { status: 'completed', scores, finishedAt: new Date() },
    });

    return scores;
  }
}
