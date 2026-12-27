import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  InternalServerErrorException,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Queue } from 'bullmq';
import type { Request, Response } from 'express';
import { EmailService } from '../email/email.service.js';
import { QUEUES } from '../queues/queues.constants.js';
import { DailyAuditQuotaService } from '../security/daily-audit-quota.service.js';
import { RateLimit, RateLimitGuard } from '../security/rate-limit.guard.js';
import { validateEmailAddress } from '../security/email-validation.js';
import {
  assertSafeCrawlUrl,
  UnsafeUrlError,
  validatePublicHttpUrl,
} from '../security/url-safety.js';
import { AuditLifecycleService } from './services/audit-lifecycle.service.js';
import { AuditQueryService } from './services/audit-query.service.js';

function readPositiveIntEnv(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isInteger(raw) && raw > 0 ? raw : fallback;
}

const EMAIL_RATE_LIMIT = {
  key: 'scans:email',
  max: readPositiveIntEnv('EMAIL_RATE_LIMIT_MAX', 5),
  windowMs: readPositiveIntEnv('EMAIL_RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000),
  message: 'Too many email requests. Please try again later.',
};

export function validateStartUrl(raw: unknown): string {
  try {
    return validatePublicHttpUrl(raw);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'startUrl must be a valid URL';
    throw new BadRequestException(message);
  }
}

@Controller('scans')
export class ScansController {
  constructor(
    @InjectQueue(QUEUES.CRAWL) private readonly crawlQueue: Queue,
    private readonly lifecycle: AuditLifecycleService,
    private readonly queries: AuditQueryService,
    private readonly email: EmailService,
    private readonly dailyQuota: DailyAuditQuotaService,
  ) {}

  @Post(':id/email')
  @UseGuards(RateLimitGuard)
  @RateLimit(EMAIL_RATE_LIMIT)
  async emailScan(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body('email') rawEmail: unknown,
  ) {
    let to: string;
    try {
      to = validateEmailAddress(rawEmail);
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'A valid email is required',
      );
    }

    const audit = await this.queries.findById(id);
    if (!audit) throw new NotFoundException(`Audit ${id} not found`);
    if (audit.status !== 'completed') {
      throw new BadRequestException('Audit is not complete yet');
    }
    try {
      await this.email.sendAuditReport(to, audit as any);
    } catch {
      throw new InternalServerErrorException('Could not send the email');
    }
    return { sent: true };
  }

  @Post()
  async createScan(
    @Body('startUrl') rawStartUrl: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const startUrl = validateStartUrl(rawStartUrl);
    try {
      await assertSafeCrawlUrl(startUrl);
    } catch (err) {
      if (err instanceof UnsafeUrlError) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }

    const clientId = req.ip || req.socket?.remoteAddress || 'unknown';
    const quota = await this.dailyQuota.consume(clientId);

    res.setHeader('X-RateLimit-Limit', quota.limit);
    res.setHeader('X-RateLimit-Remaining', quota.remaining);
    res.setHeader('X-RateLimit-Reset', Math.ceil(quota.resetAtMs / 1000));

    if (!quota.allowed) {
      res.setHeader('Retry-After', quota.retryAfterSeconds);
      throw new HttpException(
        `You've reached the limit of ${quota.limit} audits per day. Try again tomorrow.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const audit = await this.lifecycle.createAudit(startUrl);
    const job = await this.crawlQueue.add('crawl-site', {
      auditId: audit.id,
      startUrl,
    });
    return {
      auditId: audit.id,
      jobId: job.id,
      startUrl,
      status: audit.status,
    };
  }

  @Get('quota')
  getQuota(@Req() req: Request) {
    const clientId = req.ip || req.socket?.remoteAddress || 'unknown';
    return this.dailyQuota.getQuota(clientId);
  }

  @Get()
  listScans() {
    return this.queries.list();
  }

  @Get(':id')
  async getScan(@Param('id', new ParseUUIDPipe()) id: string) {
    const audit = await this.queries.findById(id);
    if (!audit) {
      throw new NotFoundException(`Audit ${id} not found`);
    }
    return audit;
  }
}
