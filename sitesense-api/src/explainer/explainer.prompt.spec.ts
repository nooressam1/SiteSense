import { describe, expect, it } from 'vitest';
import {
  buildExplainerMessages,
  EXPLAINER_SYSTEM_PROMPT,
  parseExplainerResponse,
  type GroupWithSamples,
} from './explainer.prompt.js';

function makeGroup(overrides: Partial<GroupWithSamples> = {}): GroupWithSamples {
  return {
    id: 'group-1',
    auditId: 'audit-1',
    source: 'axe',
    ruleId: 'color-contrast',
    category: 'accessibility',
    severity: 'serious',
    help: 'Elements must have sufficient color contrast',
    helpUrl: 'https://dequeuniversity.com/rules/axe/color-contrast',
    occurrenceCount: 5,
    pagesAffected: 2,
    explanation: null,
    suggestedFix: null,
    userImpact: null,
    priorityScore: null,
    llmModel: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    findings: [
      {
        selector: '.btn',
        htmlSnippet: '<button class="btn">Buy</button>',
        evidence: { pageUrl: 'https://example.com/' },
      },
    ],
    ...overrides,
  };
}

describe('buildExplainerMessages', () => {
  it('builds system + user JSON messages with only prompt-relevant fields', () => {
    const messages = buildExplainerMessages([makeGroup()]);

    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({
      role: 'system',
      content: EXPLAINER_SYSTEM_PROMPT,
    });
    expect(messages[1].role).toBe('user');

    const parsed = JSON.parse(messages[1].content);
    expect(parsed.groups).toEqual([
      {
        groupId: 'group-1',
        source: 'axe',
        ruleId: 'color-contrast',
        category: 'accessibility',
        severity: 'serious',
        help: 'Elements must have sufficient color contrast',
        occurrenceCount: 5,
        pagesAffected: 2,
        samples: [
          {
            selector: '.btn',
            htmlSnippet: '<button class="btn">Buy</button>',
            evidence: { pageUrl: 'https://example.com/' },
          },
        ],
      },
    ]);
  });

  it('truncates long selectors, htmlSnippets, and caps affectedUrls', () => {
    const longSelector = 'div > '.repeat(40);
    const longHtml = `<div class="x">${'a'.repeat(400)}</div>`;
    const urls = Array.from({ length: 10 }, (_, i) => `https://example.com/p${i}`);

    const messages = buildExplainerMessages([
      makeGroup({
        findings: [
          {
            selector: longSelector,
            htmlSnippet: longHtml,
            evidence: { pageUrl: 'https://example.com/', affectedUrls: urls },
          },
        ],
      }),
    ]);

    const sample = JSON.parse(messages[1].content).groups[0].samples[0];
    expect(sample.selector).toBe(`${longSelector.slice(0, 120)}...`);
    expect(sample.htmlSnippet).toBe(`${longHtml.slice(0, 200)}...`);
    expect(sample.evidence).toEqual({
      pageUrl: 'https://example.com/',
      affectedUrls: urls.slice(0, 3),
      totalAffectedUrls: 10,
    });
  });
});

describe('parseExplainerResponse', () => {
  it('returns cleaned items for allowed IDs and coerces non-string fields safely', () => {
    const raw = {
      items: [
        {
          groupId: ' group-1 ',
          explanation: '  Low contrast text.  ',
          suggestedFix: '  Darken text color to #222. ',
          userImpact: ' Hard to read for low-vision users. ',
        },
        {
          groupId: 'group-2',
          explanation: 'Malformed fields',
          suggestedFix: 123,
          userImpact: null,
        },
      ],
    };

    const result = parseExplainerResponse(
      raw,
      new Set(['group-1', 'group-2']),
    );

    expect(result).toEqual([
      {
        groupId: 'group-1',
        explanation: 'Low contrast text.',
        suggestedFix: 'Darken text color to #222.',
        userImpact: 'Hard to read for low-vision users.',
      },
      {
        groupId: 'group-2',
        explanation: 'Malformed fields',
        suggestedFix: '',
        userImpact: '',
      },
    ]);
  });

  it('drops hallucinated or unknown groupIds and malformed entries', () => {
    const raw = {
      items: [
        null,
        'not-an-object',
        { groupId: 'hallucinated-id', explanation: 'Nope' },
        { explanation: 'Missing groupId' },
        { groupId: 'group-1', explanation: 'Valid' },
      ],
    };

    const result = parseExplainerResponse(raw, new Set(['group-1']));
    expect(result).toEqual([
      {
        groupId: 'group-1',
        explanation: 'Valid',
        suggestedFix: '',
        userImpact: '',
      },
    ]);
  });

  it('returns an empty array for null or non-array items', () => {
    expect(parseExplainerResponse(null, new Set(['group-1']))).toEqual([]);
    expect(parseExplainerResponse({}, new Set(['group-1']))).toEqual([]);
    expect(
      parseExplainerResponse({ items: 'bad' }, new Set(['group-1'])),
    ).toEqual([]);
  });
});
