import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { QUEUES } from './queues.constants.js';
import { ExplainerService } from '../explainer/explainer.service.js';
import { LighthouseAuditResult } from '../crawler/lighthouse.service.js';
import { AuditFinalizerService } from '../scans/services/audit-finalizer.service.js';
import { AuditLifecycleService } from '../scans/services/audit-lifecycle.service.js';

interface ReportJobData {
    auditId: string;
    startUrl: string;
}

@Processor(QUEUES.REPORT, { concurrency: 1 })
export class ReportProcessor extends WorkerHost {
    constructor(
        private readonly lifecycle: AuditLifecycleService,
        private readonly finalizer: AuditFinalizerService,
        private readonly explainerService: ExplainerService,
    ) {
        super();
    }

    async process(job: Job<ReportJobData>) {
        const { auditId, startUrl } = job.data;
        console.log(`[Report] Finalizing ${auditId} (${startUrl})...`);

        const childrenValues = await job.getChildrenValues<LighthouseAuditResult>();

        await this.lifecycle.markExplaining(auditId);
        await this.explainerService.explainAudit(auditId);

        const scores = await this.finalizer.finalizeAudit(auditId);

        console.log(`[Report] Audit ${auditId} completed!`, scores);
        console.table(Object.values(childrenValues));

        return scores;
    }

    @OnWorkerEvent('failed')
    async onFailed(job: Job<ReportJobData>, err: Error) {
        console.error(`[Report] Job ${job?.id} failed:`, err.message);
        if (job?.data?.auditId) {
            await this.lifecycle.markAuditFailed(job.data.auditId, err.message);
        }
    }
}
