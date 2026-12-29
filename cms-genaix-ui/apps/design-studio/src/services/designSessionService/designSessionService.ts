import { postMessage } from '@shared/services/apiService/apiService';
import type { UserDesignActionPart } from '@shared/services/apiService/genaix/types';

import { designSessionId, type OpenTemplateSet } from '@/services/templateSetService/templateSetService';

/** A decomposition GenAIx starts from a fixed trigger (`UserDesignActionPart.action`); `save` is `buildDecomposition`'s. */
export type DesignAction = Extract<UserDesignActionPart['action'], 'decompose' | 'propose_rest'>;

/**
 * Starts a decomposition on a set's revision `revisionId` (`10-design-studio.md` §2.1): one message with only the
 * `design_action` part in the user's design session of the set (`designSessionId`, the one saving and checking use),
 * which starts its run at once. Resolves the session's and the run's ids.
 */
export async function startDesignAction(set: OpenTemplateSet, action: DesignAction, revisionId: string): Promise<{ sessionId: string; runId: string }> {
    const sessionId = await designSessionId(set);
    const { run_id: runId } = await postMessage(sessionId, { parts: [{ type: 'design_action', action, revision_id: revisionId }] });

    return { sessionId, runId };
}
