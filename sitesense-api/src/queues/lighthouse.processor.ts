import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { QUEUES } from './queues.constants.js';
import {
  LighthouseAuditResult,
  LighthouseService,
} from '../crawler/lighthouse.service.js';
import { LighthouseResultsService } from '../scans/services/lighthouse-results.service.js';

interface LighthouseJobData {
  auditId: string;
  auditPageId: string;
  url: string;
  template: string;
}

@Processor(QUEUES.LIGHTHOUSE, {
  concurrency: 1,
  lockDuration: 120_000,
})
export class LighthouseProcessor extends WorkerHost {
  constructor(
    private readonly lighthouseService: LighthouseService,
    private readonly results: LighthouseResultsService,
  ) {
    super();
  }

  async process(job: Job<LighthouseJobData>): Promise<LighthouseAuditResult> {
    const { auditId, auditPageId, url } = job.data;
    console.log(`[Lighthouse] Auditing ${url} (audit ${auditId})`);

    const result = await this.lighthouseService.audit(url);
    await this.results.saveLighthouseRun(auditPageId, result);

    console.log(
      `[Lighthouse] Finished ${url} -> score ${result.performanceScore ?? 'n/a'}`,
    );

    return result;
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<LighthouseJobData>, err: Error) {
    console.error(`[Lighthouse] Job ${job?.id} failed:`, err.message);
    const maxAttempts = job?.opts?.attempts ?? 1;
    if (job?.data?.auditPageId && job.attemptsMade >= maxAttempts) {
      await this.results.saveLighthouseFailure(
        job.data.auditPageId,
        err.message,
      );
    }
  }
}