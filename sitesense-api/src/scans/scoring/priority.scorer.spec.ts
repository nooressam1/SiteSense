import { describe, expect, it } from 'vitest';
import { calculatePriorityScore } from './priority.scorer.js';

describe('calculatePriorityScore', () => {
  it('ranks critical site-wide fundamentals near the top and minor isolated issues low', () => {
    const criticalBroken = calculatePriorityScore({
      ruleId: 'http-status-error',
      severity: 'critical',
      occurrenceCount: 10,
      pagesAffected: 5,
      totalPages: 5,
    });
    const minorFavicon = calculatePriorityScore({
      ruleId: 'missing-favicon',
      severity: 'minor',
      occurrenceCount: 1,
      pagesAffected: 1,
      totalPages: 10,
    });

    expect(criticalBroken).toBe(100);
    expect(minorFavicon).toBeLessThanOrEqual(25);
    expect(criticalBroken).toBeGreaterThan(minorFavicon);
  });

  it('gives higher scores when an issue affects more pages or occurs more frequently', () => {
    const singlePage = calculatePriorityScore({
      ruleId: 'color-contrast',
      severity: 'serious',
      occurrenceCount: 1,
      pagesAffected: 1,
      totalPages: 10,
    });
    const siteWide = calculatePriorityScore({
      ruleId: 'color-contrast',
      severity: 'serious',
      occurrenceCount: 25,
      pagesAffected: 10,
      totalPages: 10,
    });

    expect(siteWide).toBeGreaterThan(singlePage);
  });

  it('always returns an integer clamped to 1..100 and is deterministic', () => {
    const a = calculatePriorityScore({
      ruleId: 'missing-title',
      severity: 'serious',
      occurrenceCount: 3,
      pagesAffected: 2,
      totalPages: 4,
    });
    const b = calculatePriorityScore({
      ruleId: 'missing-title',
      severity: 'serious',
      occurrenceCount: 3,
      pagesAffected: 2,
      totalPages: 4,
    });

    expect(a).toBe(b);
    expect(Number.isInteger(a)).toBe(true);
    expect(a).toBeGreaterThanOrEqual(1);
    expect(a).toBeLessThanOrEqual(100);
  });
});
