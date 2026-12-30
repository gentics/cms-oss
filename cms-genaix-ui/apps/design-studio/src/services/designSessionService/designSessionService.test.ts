import { afterEach, describe, expect, it, vi } from 'vitest';

import { postMessage } from '@shared/services/apiService/apiService';

import { designSessionId, type OpenTemplateSet } from '@/services/templateSetService/templateSetService';

import { startDesignAction } from './designSessionService';

vi.mock('@shared/services/apiService/apiService', () => ({ postMessage: vi.fn() }));
vi.mock('@/services/templateSetService/templateSetService', () => ({ designSessionId: vi.fn() }));

const set: OpenTemplateSet = { id: '12', name: 'stadtwerke-relaunch', status: 'draft', versionCount: 2, pageCount: 4, updatedAt: new Date('2026-12-14T10:00:00Z'), nodeId: 41, currentRevision: 'r0003-aaaa', variant: 'imported' };

describe('startDesignAction', () => {
    afterEach(() => {
        vi.resetAllMocks();
    });

    it('posts the action in the user\'s design session of the set', async () => {
        vi.mocked(designSessionId).mockResolvedValue('ses_9');
        vi.mocked(postMessage).mockResolvedValue({ message_id: 'msg_1', run_id: 'run_2', session_id: 'ses_9' });

        await expect(startDesignAction(set, 'propose_rest', 'r0003-aaaa')).resolves.toEqual({ sessionId: 'ses_9', runId: 'run_2' });

        expect(designSessionId).toHaveBeenCalledWith(set);
        expect(postMessage).toHaveBeenCalledExactlyOnceWith('ses_9', { parts: [{ type: 'design_action', action: 'propose_rest', revision_id: 'r0003-aaaa' }] });
    });

    it('posts nothing without a session', async () => {
        vi.mocked(designSessionId).mockRejectedValue(new Error('no session'));

        await expect(startDesignAction(set, 'decompose', 'r0003-aaaa')).rejects.toThrow('no session');
        expect(postMessage).not.toHaveBeenCalled();
    });
});
