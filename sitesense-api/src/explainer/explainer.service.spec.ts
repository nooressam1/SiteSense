import { describe, expect, it, vi } from 'vitest';
import { ExplainerService } from './explainer.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { GroqClient } from './groq.client.js';

describe('ExplainerService', () => {
  it('throws when GROQ_API_KEY is not configured', async () => {
    const prisma = { findingGroup: { findMany: vi.fn() } } as unknown as PrismaService;
    const groq = { isConfigured: () => false } as unknown as GroqClient;
    const service = new ExplainerService(prisma, groq);

    await expect(service.explainAudit('audit-1')).rejects.toThrow(
      /GROQ_API_KEY is not set/,
    );
  });

  it('rethrows Groq API errors instead of silently swallowing them', async () => {
    const prisma = {
      findingGroup: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'g-1',
            source: 'seo',
            ruleId: 'missing-title',
            category: 'seo',
            severity: 'serious',
            help: 'Missing title',
            occurrenceCount: 1,
            pagesAffected: 1,
            findings: [],
          },
        ]),
      },
    } as unknown as PrismaService;
    const groq = {
      isConfigured: () => true,
      chatJson: vi.fn().mockRejectedValue(new Error('Groq HTTP 401: Invalid API Key')),
    } as unknown as GroqClient;

    const service = new ExplainerService(prisma, groq);
    await expect(service.explainAudit('audit-1')).rejects.toThrow(
      'Groq HTTP 401: Invalid API Key',
    );
    expect(prisma.findingGroup.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { auditId: 'audit-1', llmModel: null } }),
    );
  });
});
