import { toSafeHref } from '../security/url-safety.js';

export const SEVERITY_BADGE_STYLES: Record<string, string> = {
  critical: 'background:#fef2f2;color:#b91c1c;border:1px solid #fecaca',
  serious: 'background:#fff7ed;color:#c2410c;border:1px solid #fed7aa',
  moderate: 'background:#fffbeb;color:#b45309;border:1px solid #fde68a',
  minor: 'background:#f4f4f5;color:#3f3f46;border:1px solid #e4e4e7',
};

export interface EmailableAuditScores {
  overallScore?: number | null;
  accessibilityScore?: number | null;
  seoScore?: number | null;
  designScore?: number | null;
  avgPerformance?: number | null;
  totalPages?: number | null;
}

export interface EmailableFindingGroup {
  ruleId: string;
  category?: string;
  severity: string;
  help: string | null;
  explanation: string | null;
  suggestedFix: string | null;
  userImpact?: string | null;
  occurrenceCount?: number;
  pagesAffected: number;
}

export interface EmailableAudit {
  id: string;
  rootUrl: string;
  scores?: EmailableAuditScores | null;
  createdAt?: Date | string | null;
  finishedAt?: Date | string | null;
  findingGroups: EmailableFindingGroup[];
}

export function esc(value: unknown): string {
  const raw =
    typeof value === 'string'
      ? value
      : typeof value === 'number' || typeof value === 'boolean'
        ? String(value)
        : '';

  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderSafeUrl(url: string, style: string): string {
  const safeHref = toSafeHref(url);
  if (!safeHref) {
    return `<span style="word-break:break-all">${esc(url)}</span>`;
  }
  return `<a href="${esc(safeHref)}" style="${style}">${esc(url)}</a>`;
}

export function formatAuditDateTime(audit: EmailableAudit): {
  date: string;
  time: string;
} {
  const raw = audit.finishedAt ?? audit.createdAt;
  const parsed = raw ? new Date(raw) : new Date();
  const dt = Number.isNaN(parsed.getTime()) ? new Date() : parsed;

  const date = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(dt);
  const time = `${new Intl.DateTimeFormat('en-US', {
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(dt)} UTC`;

  return { date, time };
}

export function scoreColor(score: number): string {
  if (score >= 90) return '#059669';
  if (score >= 50) return '#d97706';
  return '#dc2626';
}

export function formatCategory(category: string): string {
  if (category.toLowerCase() === 'seo') return 'SEO';
  return category.charAt(0).toUpperCase() + category.slice(1);
}
