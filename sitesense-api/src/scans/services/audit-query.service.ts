import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

/** Read-only queries for audits. */
@Injectable()
export class AuditQueryService {
  constructor(private readonly prisma: PrismaService) {}

  findById(auditId: string) {
    return this.prisma.withRetry(() =>
      this.prisma.audit.findUnique({
        where: { id: auditId },
        include: {
          pages: { include: { lighthouseRuns: true } },
          findingGroups: {
            orderBy: [{ priorityScore: 'desc' }, { occurrenceCount: 'desc' }],
            include: { findings: true },
          },
        },
      }),
    );
  }

  list() {
    return this.prisma.withRetry(() =>
      this.prisma.audit.findMany({
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    );
  }
}
