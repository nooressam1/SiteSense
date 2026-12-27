import { describe, expect, it } from 'vitest';
import { calculateAuditHealthScores } from './health.scorer.js';

describe('calculateAuditHealthScores', () => {
  it('returns 100 across all categories when there are no findings and performance is 100', () => {
    expect(
      calculateAuditHealthScores({
        findingGroups: [],
        totalPages: 5,
        avgPerformance: 100,
      }),
    ).toEqual({
      overallScore: 100,
      accessibilityScore: 100,
      seoScore: 100,
      designScore: 100,
    });
  });

  it('deducts per category based on severity and site-wide reach', () => {
    const result = calculateAuditHealthScores({
      findingGroups: [
        // axe: 1 critical on all pages => 20 + 5 = -25 => 75
        { source: 'axe', severity: 'critical', pagesAffected: 4 },
        // seo: 1 serious on 2/4 pages (12 + 2 = 14) + 1 moderate on 4/4 pages (6 + 3 = 9) => -23 => 77
        { source: 'seo', severity: 'serious', pagesAffected: 2 },
        { source: 'seo', severity: 'moderate', pagesAffected: 4 },
        // custom: 1 minor on 1/4 pages (2 + 1 = 3) => 97
        { source: 'custom', severity: 'minor', pagesAffected: 1 },
      ],
      totalPages: 4,
      avgPerformance: 80,
    });

    expect(result.accessibilityScore).toBe(75);
    expect(result.seoScore).toBe(77);
    expect(result.designScore).toBe(97);
    // 75*0.3 + 77*0.3 + 97*0.15 + 80*0.25 = 22.5 + 23.1 + 14.55 + 20 = 80.15 -> 80
    expect(result.overallScore).toBe(80);
  });

  it('re-normalizes overallScore weights when avgPerformance is null', () => {
    const result = calculateAuditHealthScores({
      findingGroups: [
        { source: 'axe', severity: 'critical', pagesAffected: 1 }, // 75
      ],
      totalPages: 1,
      avgPerformance: null,
    });

    expect(result.accessibilityScore).toBe(75);
    expect(result.seoScore).toBe(100);
    expect(result.designScore).toBe(100);
    // (75*0.3 + 100*0.3 + 100*0.15) / 0.75 = 67.5 / 0.75 = 90
    expect(result.overallScore).toBe(90);
  });

  it('clamps category scores at 0 when penalties exceed 100', () => {
    const result = calculateAuditHealthScores({
      findingGroups: Array.from({ length: 10 }, () => ({
        source: 'seo',
        severity: 'critical',
        pagesAffected: 5,
      })),
      totalPages: 5,
      avgPerformance: 50,
    });

    expect(result.seoScore).toBe(0);
    expect(result.overallScore).toBeGreaterThanOrEqual(0);
    expect(result.overallScore).toBeLessThanOrEqual(100);
  });
});
