import { toSafeHref } from '../../security/url-safety.js';
import {
  type EmailableAudit,
  esc,
  formatAuditDateTime,
  renderSafeUrl,
  scoreColor,
} from '../email-format.utils.js';

/** Clean, formal email body directing the recipient to the attached report document. */
export function renderSummaryEmail(
  audit: EmailableAudit,
  to: string,
  filename: string,
  appUrl?: string,
): string {
  const s = audit.scores ?? {};
  const { date, time } = formatAuditDateTime(audit);

  const hasOverall = s.overallScore != null;
  const overallNumeric = Number(s.overallScore);
  const overallColor =
    hasOverall && Number.isFinite(overallNumeric)
      ? scoreColor(overallNumeric)
      : '#18181b';

  const categoryScores = [
    { label: 'Accessibility', value: s.accessibilityScore },
    { label: 'SEO', value: s.seoScore },
    { label: 'Design', value: s.designScore },
    { label: 'Performance', value: s.avgPerformance },
  ].filter((item) => item.value != null);

  const categoryCells = categoryScores
    .map((item) => {
      const numeric = Number(item.value);
      const color = Number.isFinite(numeric) ? scoreColor(numeric) : '#18181b';
      return `<td style="padding:10px 8px 0;text-align:center;vertical-align:top">
          <div style="font-size:11px;color:#71717a;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:2px">${esc(item.label)}</div>
          <div style="font-size:16px;font-weight:700;color:${color}">${esc(item.value)}</div>
        </td>`;
    })
    .join('');

  const detailRow = (label: string, valueHtml: string) =>
    `<tr>
        <td style="padding:8px 0;font-size:13px;color:#71717a;border-bottom:1px solid #f4f4f5;width:140px;vertical-align:top">${esc(label)}</td>
        <td style="padding:8px 0;font-size:13px;color:#18181b;border-bottom:1px solid #f4f4f5;font-weight:500;word-break:break-word;vertical-align:top">${valueHtml}</td>
      </tr>`;

  const safeAppUrl = toSafeHref(appUrl);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>SiteSense Audit Report</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f4f4f5;padding:32px 16px">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:12px;overflow:hidden">
          <tr>
            <td style="padding:28px 32px 20px;border-bottom:1px solid #f4f4f5">
              <div style="font-size:18px;font-weight:700;color:#18181b;letter-spacing:-0.01em">SiteSense</div>
              <div style="font-size:13px;color:#71717a;margin-top:2px">Website Audit Report</div>
            </td>
          </tr>

          <tr>
            <td style="padding:24px 32px 0">
              <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#18181b">Hello,</p>
              <p style="margin:0;font-size:14px;line-height:1.6;color:#3f3f46">
                On <strong>${esc(date)}</strong> at <strong>${esc(time)}</strong>, you ran an audit on
                ${renderSafeUrl(audit.rootUrl, 'color:#2563eb;text-decoration:none;word-break:break-all')}.
              </p>
            </td>
          </tr>

          ${hasOverall || categoryScores.length > 0 ? `<tr>
            <td style="padding:22px 32px 0">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#fafafa;border:1px solid #e4e4e7;border-radius:10px;padding:18px 16px">
                ${hasOverall ? `<tr>
                  <td colspan="${Math.max(categoryScores.length, 1)}" style="text-align:center;padding-bottom:${categoryScores.length > 0 ? '14px' : '0'};${categoryScores.length > 0 ? 'border-bottom:1px solid #e4e4e7;' : ''}">
                    <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.06em;color:#71717a;margin-bottom:4px">Overall Score</div>
                    <div style="font-size:32px;font-weight:700;color:${overallColor};line-height:1.1">${esc(s.overallScore)} <span style="font-size:16px;font-weight:500;color:#71717a">/ 100</span></div>
                  </td>
                </tr>` : ''}
                ${categoryScores.length > 0 ? `<tr>${categoryCells}</tr>` : ''}
              </table>
            </td>
          </tr>` : ''}

          <tr>
            <td style="padding:22px 32px 0">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse">
                ${detailRow('Website', renderSafeUrl(audit.rootUrl, 'color:#2563eb;text-decoration:none'))}
                ${detailRow('Date &amp; Time', `${esc(date)} at ${esc(time)}`)}
                ${detailRow('Recipient', esc(to))}
                ${s.totalPages != null ? detailRow('Pages Scanned', esc(s.totalPages)) : ''}
                ${detailRow('Attached Report', esc(filename))}
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:22px 32px 0">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f4f4f5;border-radius:8px">
                <tr>
                  <td style="padding:14px 16px;font-size:13px;line-height:1.55;color:#3f3f46">
                    Your full audit document is attached to this email as <strong>${esc(filename)}</strong>. Open the file in any web browser to review every finding, explanation, and suggested fix in detail.
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          ${safeAppUrl ? `<tr>
            <td style="padding:22px 32px 0">
              <a href="${esc(safeAppUrl)}" style="display:inline-block;background-color:#18181b;color:#ffffff;font-size:13px;font-weight:600;text-decoration:none;padding:10px 20px;border-radius:8px">Open SiteSense</a>
            </td>
          </tr>` : ''}

          <tr>
            <td style="padding:24px 32px 28px;margin-top:20px">
              <p style="margin:0;font-size:12px;color:#a1a1aa;border-top:1px solid #f4f4f5;padding-top:16px">Sent by SiteSense</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
