import { Finding } from '../audit.types.js';

export interface FindingGroupDraft {
  source: Finding['source'];
  ruleId: string;
  category: string;
  severity: string;
  help: string;
  helpUrl?: string;
  items: Finding[];
  pages: Set<string>;
}

/**
 * Groups findings by (source, ruleId) so rule metadata and LLM explanations
 * are stored once per rule. Pure: no I/O.
 */
export function groupFindings(findings: Finding[]): FindingGroupDraft[] {
  const grouped = new Map<string, FindingGroupDraft>();

  for (const f of findings) {
    const key = `${f.source}:${f.ruleId}`;
    let entry = grouped.get(key);
    if (!entry) {
      entry = {
        source: f.source,
        ruleId: f.ruleId,
        category: f.category ?? (f.source === 'axe' ? 'accessibility' : 'seo'),
        severity: f.impact ?? 'moderate',
        help: f.help,
        helpUrl: f.helpUrl,
        items: [],
        pages: new Set<string>(),
      };
      grouped.set(key, entry);
    }
    entry.items.push(f);
    entry.pages.add(f.pageUrl);
  }

  return [...grouped.values()];
}
