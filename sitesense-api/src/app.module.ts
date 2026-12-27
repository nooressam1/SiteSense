import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AiSlopService } from './auditors/ai-slop/ai-slop.service.js';
import { AuditRunner } from './auditors/audit-runner.service.js';
import { CrawlerService } from './crawler/crawler.service.js';
import { AxeService } from './crawler/axe.service.js';
import { LighthouseService } from './crawler/lighthouse.service.js';
import { SelectorService } from './crawler/selector.service.js';
import { ExplainerService } from './explainer/explainer.service.js';
import { GroqClient } from './explainer/groq.client.js';
import { PrismaService } from './prisma/prisma.service.js';
import { CrawlProcessor } from './queues/crawl.processor.js';
import { LighthouseProcessor } from './queues/lighthouse.processor.js';
import { QUEUES, SCAN_FLOW } from './queues/queues.constants.js';
import { ReportProcessor } from './queues/report.processor.js';
import { buildBullRedisConnection } from './queues/redis.config.js';
import { AuditFinalizerService } from './scans/services/audit-finalizer.service.js';
import { AuditLifecycleService } from './scans/services/audit-lifecycle.service.js';
import { AuditQueryService } from './scans/services/audit-query.service.js';
import { CrawlResultsPersister } from './scans/services/crawl-results.persister.js';
import { LighthouseResultsService } from './scans/services/lighthouse-results.service.js';
import { EmailService } from './email/email.service.js';
import { ScansController } from './scans/scans.controller.js';
import { DailyAuditQuotaService } from './security/daily-audit-quota.service.js';
import { RateLimitGuard } from './security/rate-limit.guard.js';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    BullModule.forRootAsync({
      useFactory: () => ({
        connection: buildBullRedisConnection(),
        defaultJobOptions: { attempts: 3 },
      }),
    }),
    BullModule.registerQueue({ name: QUEUES.CRAWL }, { name: QUEUES.LIGHTHOUSE }, { name: QUEUES.REPORT })
    , BullModule.registerFlowProducer({ name: SCAN_FLOW })

  ],

  controllers: [AppController, ScansController],
  providers: [
    AppService,
    EmailService,
    CrawlProcessor,
    LighthouseProcessor,
    ReportProcessor,
    AiSlopService,
    CrawlerService,
    AxeService,
    AuditRunner,
    ExplainerService,
    GroqClient,
    LighthouseService,
    PrismaService,
    AuditLifecycleService,
    AuditQueryService,
    AuditFinalizerService,
    CrawlResultsPersister,
    LighthouseResultsService,
    SelectorService,
    DailyAuditQuotaService,
    RateLimitGuard,
  ],
})
export class AppModule { }
