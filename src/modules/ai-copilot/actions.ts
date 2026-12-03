'use server';

import { requireStaffPermission } from '@/lib/auth/context';
import { AI_MAX_AUDIO_BYTES, assertBase64PayloadWithinLimit } from '@/lib/ai/safety';
import { checkRateLimit } from '@/lib/rateLimit';
import { CopilotOperationSchema, type CopilotOperation, type CopilotProposal } from './schemas';
import { applyCopilotOperations, planStaffCopilotTurn } from './service';

export interface CopilotActionResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export async function planStaffCopilotTurnAction(input: {
  orgId: string;
  text?: string;
  audioBase64?: string;
  audioMimeType?: string;
  locale: 'ar' | 'en';
}): Promise<CopilotActionResult<CopilotProposal>> {
  try {
    const ctx = await requireStaffPermission('canUseCopilotBriefs', { orgId: input.orgId });
    assertBase64PayloadWithinLimit(input.audioBase64, AI_MAX_AUDIO_BYTES, 'copilot_audio');
    const rl = await checkRateLimit({ key: `ai:copilot:${ctx.orgId}`, limit: 40, windowSec: 60 });
    if (!rl.allowed) {
      return {
        success: false,
        error: `AI Copilot rate limit reached. Try again in ${rl.retryAfterSec}s.`,
      };
    }
    const data = await planStaffCopilotTurn({
      orgId: ctx.orgId,
      role: ctx.role,
      text: input.text,
      audioBase64: input.audioBase64,
      audioMimeType: input.audioMimeType,
      locale: input.locale,
    });
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Copilot failed' };
  }
}

export async function applyCopilotOperationsAction(input: {
  orgId: string;
  operations: CopilotOperation[];
  branchId?: string;
}): Promise<
  CopilotActionResult<{
    appliedCount: number;
    notifiedPatients: number;
    messagesAr: string[];
    messagesEn: string[];
  }>
> {
  try {
    const ctx = await requireStaffPermission('canUseCopilotSchedule', {
      orgId: input.orgId,
      branchId: input.branchId,
    });
    const parsedOps = input.operations.map((o) => CopilotOperationSchema.parse(o));
    const data = await applyCopilotOperations({
      orgId: ctx.orgId,
      role: ctx.role,
      actor: ctx.name || ctx.email || ctx.userId,
      operations: parsedOps,
      branchId: input.branchId,
    });
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to apply updates' };
  }
}
