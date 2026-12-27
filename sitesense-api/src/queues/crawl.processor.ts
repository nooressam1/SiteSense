
import {
  InjectFlowProducer,
  OnWorkerEvent,
  Processor,
  WorkerHost,
} from '@nestjs/bullmq';
import { FlowProducer, Job } from 'bullmq';
import { QUEUES, SCAN_FLOW } from './queues.constants.js';
import { CrawlerService } from '../crawler/crawler.service.js';
import { AuditLifecycleService } from '../scans/services/audit-lifecycle.service.js';
import { CrawlResultsPersister } from '../scans/services/crawl-results.persister.js';

interface CrawlJobData {
  auditId: string;
  startUrl: string;
}

@Processor(QUEUES.CRAWL, { concurrency: 2 })
export class CrawlProcessor extends WorkerHost {
  constructor(
    @InjectFlowProducer(SCAN_FLOW) private readonly flow: FlowProducer,
    private readonly crawlerService: CrawlerService,
    private readonly lifecycle: AuditLifecycleService,
    private readonly persister: CrawlResultsPersister,
  ) {
    super();
  }

  async process(job: Job<CrawlJobData>) {
    const { auditId, startUrl } = job.data;
    console.log(`[Crawl] Starting ${auditId} for ${startUrl}`);

    await this.lifecycle.markCrawling(auditId);

    const crawlResult = await this.crawlerService.crawl(startUrl);
    const pickedPages = await this.persister.saveCrawlResults(
      auditId,
      crawlResult,
    );

    const hasAuditablePage = crawlResult.pages.some(
      (p) => !p.skippedReason && !p.error,
    );
    if (!hasAuditablePage && crawlResult.pages.some((p) => p.skippedReason)) {
      const firstGate = crawlResult.pages.find((p) => p.skippedMessage);
      const reason =
        firstGate?.skippedMessage ??
        'This site requires sign-in or blocks automated crawlers, so no public pages could be audited.';
      await this.lifecycle.markAuditFailed(
        auditId,
        `${reason}. Only publicly accessible pages can be audited.`,
      );
      return {
        crawledCount: crawlResult.pages.length,
        findingsCount: crawlResult.findings.length,
        pickedCount: 0,
      };
    }

    await this.flow.add({
      name: 'finalize-scan',
      queueName: QUEUES.REPORT,
      data: { auditId, startUrl: crawlResult.startUrl },
      children: pickedPages.map((p) => ({
        name: 'audit-page',
        queueName: QUEUES.LIGHTHOUSE,
        data: {
          auditId,
          auditPageId: p.auditPageId,
          url: p.url,
          template: p.template,
        },
        opts: {
          attempts: 2,
          backoff: { type: 'exponential', delay: 3000 },
          ignoreDependencyOnFailure: true,
        },
      })),
    });

    console.log(
      `[Crawl] Done ${auditId} -> crawled ${crawlResult.pages.length} page(s), ${crawlResult.findings.length} finding(s), queued ${pickedPages.length} Lighthouse job(s)`,
    );
    return {
      crawledCount: crawlResult.pages.length,
      findingsCount: crawlResult.findings.length,
      pickedCount: pickedPages.length,
    };
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<CrawlJobData>, err: Error) {
    console.error(`[Crawl] Job ${job?.id} failed:`, err.message);
    if (job?.data?.auditId) {
      await this.lifecycle.markAuditFailed(job.data.auditId, err.message);
    }
  }
}
