import { describe, expect, it } from 'vitest';
import { type EmailableAudit, esc } from './email-format.utils.js';
import { renderFullReportHtml } from './templates/full-report.template.js';
import { renderSummaryEmail } from './templates/summary-email.template.js';

function makeAudit(overrides: Partial<EmailableAudit> = {}): EmailableAudit {
  return {
    id: '00000000-0000-0000-0000-000000000001',
    rootUrl: 'https://example.com/',
    createdAt: '2026-12-23T12:00:00.000Z',
    scores: {
      overallScore: 88,
      accessibilityScore: 91,
      seoScore: 85,
      designScore: 88,
      totalPages: 4,
    },
    findingGroups: [
      {
        ruleId: 'color-contrast',
        category: 'accessibility',
        severity: 'serious',
        help: 'Ensure contrast',
        explanation: 'Low contrast text',
        suggestedFix: 'Darken the text color',
        pagesAffected: 2,
      },
    ],
    ...overrides,
  };
}

describe('email templates', () => {
  it('escapes non-primitive values safely without [object Object]', () => {
    expect(esc('<b>hi</b>')).toBe('&lt;b&gt;hi&lt;/b&gt;');
    expect(esc(42)).toBe('42');
    expect(esc(null)).toBe('');
    expect(esc({ bad: true })).toBe('');
  });

  it('escapes untrusted HTML/XSS payloads in full report and summary email', () => {
    const xssAudit = makeAudit({
      rootUrl: 'https://example.com/"><script>alert(1)</script>',
      findingGroups: [
        {
          ruleId: 'xss-test',
          category: 'seo',
          severity: 'critical',
          help: '<script>alert(1)</script>',
          explanation: '<img src=x onerror=alert(2)>',
          suggestedFix: '<b>not raw html</b>',
          pagesAffected: 1,
        },
      ],
    });

    const fullHtml = renderFullReportHtml(xssAudit);
    expect(fullHtml).not.toContain('<script>');
    expect(fullHtml).not.toContain('<img src=x');
    expect(fullHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(fullHtml).toContain('&lt;img src=x onerror=alert(2)&gt;');

    const summaryHtml = renderSummaryEmail(
      xssAudit,
      'user@example.com',
      'sitesense-audit-example.com.html',
      'https://app.example.com',
    );
    expect(summaryHtml).not.toContain('<script>');
    expect(summaryHtml).toContain('href="https://app.example.com/"');
  });

  it('blocks javascript: URLs in rootUrl and appUrl', () => {
    const unsafeAudit = makeAudit({ rootUrl: 'javascript:alert(1)' });

    const fullHtml = renderFullReportHtml(unsafeAudit);
    expect(fullHtml).not.toContain('href="javascript:');

    const summaryHtml = renderSummaryEmail(
      unsafeAudit,
      'user@example.com',
      'report.html',
      'javascript:alert(2)',
    );
    expect(summaryHtml).not.toContain('href="javascript:');
    expect(summaryHtml).not.toContain('Open SiteSense');
  });
});
