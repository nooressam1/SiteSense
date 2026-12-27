import { Injectable, Logger } from '@nestjs/common';
import { validateEmailAddress } from '../security/email-validation.js';
import { getSafeFilenameSlug, toSafeHref } from '../security/url-safety.js';
import type { EmailableAudit } from './email-format.utils.js';
import { renderFullReportHtml } from './templates/full-report.template.js';
import { renderSummaryEmail } from './templates/summary-email.template.js';

export type { EmailableAudit } from './email-format.utils.js';

const RESEND_URL = 'https://api.resend.com/emails';
const RESEND_TIMEOUT_MS = 15_000;

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  async sendAuditReport(to: string, audit: EmailableAudit): Promise<void> {
    const safeTo = validateEmailAddress(to);
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) throw new Error('RESEND_API_KEY is not configured');

    const from = process.env.RESEND_FROM ?? 'SiteSense <onboarding@resend.dev>';
    const appUrl = toSafeHref(process.env.FRONTEND_URL) ?? undefined;
    const host = getSafeFilenameSlug(audit.rootUrl, 'report');
    const filename = `sitesense-audit-${host}.html`;

    const res = await fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [safeTo],
        subject: `SiteSense Audit Report — ${host}`,
        html: renderSummaryEmail(audit, safeTo, filename, appUrl),
        attachments: [
          {
            filename,
            content: Buffer.from(renderFullReportHtml(audit), 'utf8').toString(
              'base64',
            ),
          },
        ],
      }),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      this.logger.error(`Resend failed (${res.status}): ${body}`);
      throw new Error('Failed to send email');
    }
  }
}
