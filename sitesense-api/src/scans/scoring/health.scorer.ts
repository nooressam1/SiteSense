export interface HealthFindingGroup {
  source: string;
  severity: string;
  pagesAffected: number;
}

export interface AuditHealthScores {
  overallScore: number;
  accessibilityScore: number;
  seoScore: number;
  designScore: number;
}

const SEVERITY_PENALTY: Record<string, { base: number; maxExtra: number }> = {
  critical: { base: 20, maxExtra: 5 },
  serious: { base: 12, maxExtra: 4 },
  moderate: { base: 6, maxExtra: 3 },
  minor: { base: 2, maxExtra: 2 },
};

function scoreCategory(
  groups: HealthFindingGroup[],
  totalPages: number,
): number {
  const pages = Math.max(1, totalPages);
  let totalPenalty = 0;

  for (const g of groups) {
    const rule = SEVERITY_PENALTY[g.severity.toLowerCase()] ?? {
      base: 6,
      maxExtra: 3,
    };
    const reach = Math.max(0, Math.min(g.pagesAffected, pages)) / pages;
    totalPenalty += rule.base + Math.round(reach * rule.maxExtra);
  }

  return Math.max(0, Math.min(100, 100 - totalPenalty));
}

/**
 * Computes deterministic 0-100 category health scores (accessibility, SEO, design)
 * and a weighted overallScore (re-normalizing weights when Lighthouse performance is null).
 */
export function calculateAuditHealthScores(params: {
  findingGroups: HealthFindingGroup[];
  totalPages: number;
  avgPerformance: number | null;
}): AuditHealthScores {
  const { findingGroups, totalPages, avgPerformance } = params;

  const accessibilityScore = scoreCategory(
    findingGroups.filter((g) => g.source === 'axe'),
    totalPages,
  );
  const seoScore = scoreCategory(
    findingGroups.filter((g) => g.source === 'seo'),
    totalPages,
  );
  const designScore = scoreCategory(
    findingGroups.filter((g) => g.source === 'custom'),
    totalPages,
  );

  const weightedParts: { score: number; weight: number }[] = [
    { score: accessibilityScore, weight: 0.3 },
    { score: seoScore, weight: 0.3 },
    { score: designScore, weight: 0.15 },
  ];

  if (typeof avgPerformance === 'number' && Number.isFinite(avgPerformance)) {
    weightedParts.push({
      score: Math.max(0, Math.min(100, avgPerformance)),
      weight: 0.25,
    });
  }

  const totalWeight = weightedParts.reduce((sum, p) => sum + p.weight, 0);
  const overallScore = Math.round(
    weightedParts.reduce((sum, p) => sum + p.score * p.weight, 0) / totalWeight,
  );

  return {
    overallScore: Math.max(0, Math.min(100, overallScore)),
    accessibilityScore,
    seoScore,
    designScore,
  };
}
