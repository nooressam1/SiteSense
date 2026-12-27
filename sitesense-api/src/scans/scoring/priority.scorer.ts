export interface PriorityScoreInput {
  ruleId: string;
  severity: string;
  occurrenceCount: number;
  pagesAffected: number;
  totalPages: number;
}

const SEVERITY_BASE: Record<string, number> = {
  critical: 70,
  serious: 55,
  moderate: 35,
  minor: 15,
};

/**
 * Extra weight for high-impact fundamentals (broken pages/links, indexability,
 * missing core metadata, or unfinished template blockers).
 */
const RULE_BOOST: Record<string, number> = {
  'http-status-error': 15,
  'robots-meta-issue': 15,
  'placeholder-content': 15,
  'dead-cta-links': 12,
  'broken-internal-link': 12,
  'missing-title': 10,
  'missing-image-alt': 8,
  'missing-h1': 6,
  'missing-meta-description': 5,
  'missing-canonical': 5,
};

/**
 * Deterministically scores a FindingGroup from 1-100 based on severity,
 * rule impact, site-wide reach, and occurrence volume.
 */
export function calculatePriorityScore(input: PriorityScoreInput): number {
  const base = SEVERITY_BASE[input.severity.toLowerCase()] ?? 35;
  const ruleBoost = RULE_BOOST[input.ruleId] ?? 0;

  const totalPages = Math.max(1, input.totalPages);
  const clampedPages = Math.max(0, Math.min(input.pagesAffected, totalPages));
  const reachBoost = Math.round((clampedPages / totalPages) * 15);

  const count = Math.max(1, input.occurrenceCount);
  const volumeBoost = Math.min(10, Math.round(Math.log2(count + 1) * 2.5));

  return Math.max(1, Math.min(100, base + ruleBoost + reachBoost + volumeBoost));
}
