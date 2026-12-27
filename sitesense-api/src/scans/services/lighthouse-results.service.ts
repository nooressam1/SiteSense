import { Injectable } from '@nestjs/common';
import { LighthouseAuditResult } from '../../crawler/lighthouse.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';

/** Persists Lighthouse run outcomes. */
@Injectable()
export class LighthouseResultsService {
  constructor(private readonly prisma: PrismaService) {}

  saveLighthouseRun(auditPageId: string, result: LighthouseAuditResult) {
    return this.prisma.lighthouseRun.create({
      data: {
        auditPageId,
        status: 'done',
        performanceScore: result.performanceScore,
        lcpMs: result.lcpMs,
        fcpMs: result.fcpMs,
        tbtMs: result.tbtMs,
        cls: result.clsValue,
        speedIndexMs: result.speedIndexMs,
        durationMs: result.durationMs,
        extra: { lcp: result.lcp, cls: result.cls, tbt: result.tbt },
      },
    });
  }

  saveLighthouseFailure(auditPageId: string, error: string) {
    return this.prisma.lighthouseRun.create({
      data: { auditPageId, status: 'failed', error },
    });
  }
}
