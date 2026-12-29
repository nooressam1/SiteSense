import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { withPrismaRetry, type PrismaRetryOptions } from './prisma.retry.js';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit() {
    await this.withRetry(() => this.$connect());
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  withRetry<T>(
    operation: () => Promise<T>,
    options: PrismaRetryOptions = {},
  ): Promise<T> {
    return withPrismaRetry(operation, {
      ...options,
      onRetry: (err, attempt, delayMs) => {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `Transient Prisma error (attempt ${attempt}), retrying in ${delayMs}ms: ${msg}`,
        );
        options.onRetry?.(err, attempt, delayMs);
      },
    });
  }

  async checkReady(options?: PrismaRetryOptions): Promise<void> {
    await this.withRetry(() => this.$queryRaw`SELECT 1`, options);
  }
}
