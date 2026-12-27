import { Injectable } from '@nestjs/common';
import type { Page } from 'playwright';
import {
  AiSlopDomData,
  extractAiSlopData,
} from './ai-slop.extractor.js';
import { auditPageAiSlop } from './ai-slop.rules.js';
import { Finding } from '../../scans/audit.types.js';

export type { AiSlopDomData };

@Injectable()
export class AiSlopService {
  extractAiSlopData(page: Page): Promise<AiSlopDomData> {
    return extractAiSlopData(page);
  }

  auditPageAiSlop(params: { url: string; data: AiSlopDomData }): Finding[] {
    return auditPageAiSlop(params);
  }
}
