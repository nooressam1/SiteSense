import {
  type EmailableAudit,
  esc,
  formatAuditDateTime,
  formatCategory,
  renderSafeUrl,
  scoreColor,
  SEVERITY_BADGE_STYLES,
} from '../email-format.utils.js';

/** Standalone HTML document containing every finding group. */
export function renderFullReportHtml(audit: EmailableAudit): string {
  const s = audit.scores ?? {};
  const { date, time } = formatAuditDateTime(audit);

  const scoreCards = [
    { label: 'Overall', value: s.overallScore, isScore: true },
    { label: 'Accessibility', value: s.accessibilityScore, isScore: true },
    { label: 'SEO', value: s.seoScore, isScore: true },
    { label: 'Design', value: s.designScore, isScore: true },
    { label: 'Performance', value: s.avgPerformance, isScore: true },
    { label: 'Pages Scanned', value: s.totalPages, isScore: false },
  ]
    .filter((item) => item.value != null)
    .map((item) => {
      const numeric = Number(item.value);
      const color =
        item.isScore && Number.isFinite(numeric)
          ? scoreColor(numeric)
          : '#18181b';
      return `<div style="flex:1 1 110px;min-width:110px;background:#f9fafb;border:1px solid #e4e4e7;border-radius:10px;padding:12px 14px;text-align:center">
          <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;color:#71717a;margin-bottom:4px">${esc(item.label)}</div>
          <div style="font-size:24px;font-weight:700;color:${color}">${esc(item.value)}</div>
        </div>`;
    })
    .join('');

  const groups = audit.findingGroups
    .map((g) => {
      const sevKey = String(g.severity ?? '').toLowerCase();
      const badgeStyle =
        SEVERITY_BADGE_STYLES[sevKey] ?? SEVERITY_BADGE_STYLES.minor;
      const metaParts: string[] = [];
      if (g.category) metaParts.push(esc(formatCategory(g.category)));
      metaParts.push(`Rule: ${esc(g.ruleId)}`);
      if (g.occurrenceCount != null) {
        metaParts.push(
          `${esc(g.occurrenceCount)} occurrence${g.occurrenceCount === 1 ? '' : 's'}`,
        );
      }
      metaParts.push(
        `${esc(g.pagesAffected)} page${g.pagesAffected === 1 ? '' : 's'} affected`,
      );

      return `<section style="background:#ffffff;border:1px solid #e4e4e7;border-radius:10px;padding:18px 20px;margin:14px 0">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:8px">
            <h3 style="margin:0;font-size:15px;font-weight:600;color:#18181b;line-height:1.4">${esc(g.help ?? g.ruleId)}</h3>
            <span style="display:inline-block;padding:2px 8px;border-radius:9999px;font-size:11px;font-weight:600;text-transform:capitalize;white-space:nowrap;${badgeStyle}">${esc(g.severity)}</span>
          </div>
          <p style="margin:0 0 10px;font-size:12px;color:#71717a">${metaParts.join(' &middot; ')}</p>
          ${g.explanation ? `<p style="margin:0 0 10px;font-size:14px;color:#3f3f46;line-height:1.55">${esc(g.explanation)}</p>` : ''}
          ${g.userImpact ? `<p style="margin:0 0 10px;font-size:13px;color:#52525b;line-height:1.5"><strong>User impact:</strong> ${esc(g.userImpact)}</p>` : ''}
          ${g.suggestedFix ? `<div style="background:#f4f4f5;border-left:3px solid #18181b;border-radius:4px;padding:10px 12px;font-size:13px;color:#27272a;line-height:1.5"><strong>Suggested fix:</strong> ${esc(g.suggestedFix)}</div>` : ''}
        </section>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>SiteSense Audit Report — ${esc(audit.rootUrl)}</title>
</head>
<body style="margin:0;padding:32px 16px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b">
  <main style="max-width:820px;margin:0 auto">
    <header style="background:#ffffff;border:1px solid #e4e4e7;border-radius:12px;padding:28px 32px;margin-bottom:20px">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#71717a;margin-bottom:6px">SiteSense</div>
      <h1 style="margin:0 0 8px;font-size:24px;font-weight:700;color:#18181b">Website Audit Report</h1>
      <p style="margin:0 0 12px;font-size:14px">${renderSafeUrl(audit.rootUrl, 'color:#2563eb;text-decoration:none;word-break:break-all')}</p>
      <p style="margin:0;font-size:12px;color:#71717a">Audited on ${esc(date)} at ${esc(time)} &middot; Audit ID: ${esc(audit.id)}</p>
    </header>

    ${scoreCards ? `<section style="background:#ffffff;border:1px solid #e4e4e7;border-radius:12px;padding:20px 24px;margin-bottom:20px">
      <h2 style="margin:0 0 14px;font-size:14px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;color:#52525b">Scores Summary</h2>
      <div style="display:flex;flex-wrap:wrap;gap:10px">${scoreCards}</div>
    </section>` : ''}

    <section>
      <h2 style="margin:0 0 12px;font-size:16px;font-weight:600;color:#18181b">All Findings (${audit.findingGroups.length})</h2>
      ${groups || '<div style="background:#ffffff;border:1px solid #e4e4e7;border-radius:10px;padding:24px;text-align:center;color:#52525b;font-size:14px">No issues were found during this audit.</div>'}
    </section>

    <footer style="margin-top:28px;text-align:center;font-size:12px;color:#71717a">
      Generated by SiteSense
    </footer>
  </main>
</body>
</html>`;
}
