import type { Prisma } from '@prisma/client';
import type { ChatMessage } from './groq.client.js';

export const groupWithSamples = {
  include: {
    findings: {
      take: 2,
      select: { selector: true, htmlSnippet: true, evidence: true },
    },
  },
} satisfies Prisma.FindingGroupDefaultArgs;

/** A FindingGroup row plus its sample findings, derived from the Prisma schema. */
export type GroupWithSamples = Prisma.FindingGroupGetPayload<
  typeof groupWithSamples
>;

export interface ExplainedGroup {
  groupId: string;
  explanation: string;
  suggestedFix: string;
  userImpact: string;
}

export const EXPLAINER_SYSTEM_PROMPT =
  'You are a web accessibility, SEO, performance, and UX/design auditor. ' +
  'Given a JSON array of grouped website audit findings, return a JSON object with a single key "items" ' +
  'containing an array of objects, one per input groupId, with exact keys: ' +
  '"groupId" (string), "explanation" (concise plain-English explanation referencing the samples), ' +
  '"suggestedFix" (concrete code, SEO, or copy/design fix; for custom AI-slop rules include specific rewrite guidance), ' +
  'and "userImpact" (how this affects real users, accessibility, or conversions/SEO).';

const MAX_HTML_SNIPPET_LEN = 200;
const MAX_SELECTOR_LEN = 120;
const MAX_AFFECTED_URLS = 3;

function truncate(value: string | null, maxLen: number): string | null {
  if (value === null || value.length <= maxLen) return value;
  return `${value.slice(0, maxLen)}...`;
}

function trimEvidence(evidence: unknown): unknown {
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
    return evidence;
  }
  const record = evidence as Record<string, unknown>;
  if (
    Array.isArray(record.affectedUrls) &&
    record.affectedUrls.length > MAX_AFFECTED_URLS
  ) {
    return {
      ...record,
      affectedUrls: record.affectedUrls.slice(0, MAX_AFFECTED_URLS),
      totalAffectedUrls: record.affectedUrls.length,
    };
  }
  return evidence;
}

export function buildExplainerMessages(batch: GroupWithSamples[]): ChatMessage[] {
  const groups = batch.map((g) => ({
    groupId: g.id,
    source: g.source,
    ruleId: g.ruleId,
    category: g.category,
    severity: g.severity,
    help: g.help,
    occurrenceCount: g.occurrenceCount,
    pagesAffected: g.pagesAffected,
    samples: g.findings.map((f) => ({
      selector: truncate(f.selector, MAX_SELECTOR_LEN),
      htmlSnippet: truncate(f.htmlSnippet, MAX_HTML_SNIPPET_LEN),
      evidence: trimEvidence(f.evidence),
    })),
  }));
  return [
    { role: 'system', content: EXPLAINER_SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify({ groups }) },
  ];
}

const str = (v: unknown): string =>
  typeof v === 'string' ? v.trim() : '';

/**
 * Validates untrusted LLM output. Drops items with unknown/missing groupIds
 * and coerces all text fields to trimmed strings.
 */
export function parseExplainerResponse(
  raw: unknown,
  allowedIds: Set<string>,
): ExplainedGroup[] {
  const items = (raw as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];

  const out: ExplainedGroup[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const groupId = str(r.groupId);
    if (!groupId || !allowedIds.has(groupId)) continue;

    out.push({
      groupId,
      explanation: str(r.explanation),
      suggestedFix: str(r.suggestedFix),
      userImpact: str(r.userImpact),
    });
  }
  return out;
}
