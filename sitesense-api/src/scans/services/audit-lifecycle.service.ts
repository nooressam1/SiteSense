import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../prisma/prisma.service.js';

const AUDIT_TTL_MS = 24 * 60 * 60 * 1000;

/** Owns the audit row, its status transitions, and scheduled cleanup. */
@Injectable()
export class AuditLifecycleService {
  private readonly logger = new Logger(AuditLifecycleService.name);

  constructor(private readonly prisma: PrismaService) { }

  createAudit(rootUrl: string) {
    return this.prisma.withRetry(() =>
      this.prisma.audit.create({
        data: {
          rootUrl,
          status: 'queued',
          expiresAt: new Date(Date.now() + AUDIT_TTL_MS),
        },
      }),
    );
  }

  async markCrawling(auditId: string) {
    await this.prisma.withRetry(() =>
      this.prisma.audit.update({
        where: { id: auditId },
        data: { status: 'crawling', startedAt: new Date() },
      }),
    );
  }

  async markExplaining(auditId: string) {
    await this.prisma.withRetry(() =>
      this.prisma.audit.update({
        where: { id: auditId },
        data: { status: 'explaining' },
      }),
    );
  }

  async markAuditFailed(auditId: string, error: string) {
    await this.prisma.withRetry(() =>
      this.prisma.audit.update({
        where: { id: auditId },
        data: { status: 'failed', error, finishedAt: new Date() },
      }),
    );
  }

  /** Runs every 24 hours and deletes expired audits (cascading to pages, findings, and Lighthouse runs). */
  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async deleteExpiredAudits(): Promise<number> {
    try {
      const now = new Date();
      const { count } = await this.prisma.audit.deleteMany({
        where: {
          OR: [{ expiresAt: { lte: now } }, { expiresAt: null }],
        },
      });
      if (count > 0) {
        this.logger.log(`Deleted ${count} expired audit(s)`);
      }
      return count;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Failed to delete expired audits: ${message}`);
      return 0;
    }
  }
}
