import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { GroqClient } from './groq.client.js';
import {
  buildExplainerMessages,
  groupWithSamples,
  parseExplainerResponse,
  type GroupWithSamples,
} from './explainer.prompt.js';

const DEFAULT_BATCH_SIZE = 6;

@Injectable()
export class ExplainerService {
  private readonly logger = new Logger(ExplainerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly groq: GroqClient,
  ) { }

  private get batchSize(): number {
    const n = Number.parseInt(process.env.EXPLAINER_BATCH_SIZE ?? '', 10);
    return Number.isFinite(n) && n > 0 ? n : DEFAULT_BATCH_SIZE;
  }

  /**
   * Populates explanation, suggestedFix, and userImpact on each
   * FindingGroup for the audit. Throws if GROQ_API_KEY is missing or Groq errors.
   */
  async explainAudit(auditId: string): Promise<void> {
    if (!this.groq.isConfigured()) {
      const msg = `GROQ_API_KEY is not set; cannot explain audit ${auditId}`;
      this.logger.error(msg);
      throw new Error(msg);
    }

    const groups = await this.prisma.findingGroup.findMany({
      where: { auditId, llmModel: null },
      ...groupWithSamples,
    });
    if (groups.length === 0) return;

    const size = this.batchSize;
    for (let i = 0; i < groups.length; i += size) {
      await this.explainBatch(auditId, groups.slice(i, i + size));
    }
  }

  private async explainBatch(auditId: string, batch: GroupWithSamples[]) {
    try {
      const raw = await this.groq.chatJson(buildExplainerMessages(batch));
      const explained = parseExplainerResponse(
        raw,
        new Set(batch.map((g) => g.id)),
      );
      if (explained.length === 0) {
        throw new Error(
          `Groq returned 0 valid explanations for batch of ${batch.length} group(s)`,
        );
      }

      const model = this.groq.model;
      await this.prisma.$transaction(
        explained.map((item) =>
          this.prisma.findingGroup.update({
            where: { id: item.groupId },
            data: {
              explanation: item.explanation || null,
              suggestedFix: item.suggestedFix || null,
              userImpact: item.userImpact || null,
              llmModel: model,
            },
          }),
        ),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Groq batch failed for ${auditId}: ${message}`);
      throw err instanceof Error ? err : new Error(message);
    }
  }
}
