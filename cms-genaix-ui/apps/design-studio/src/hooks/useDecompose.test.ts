import { act, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createQueryClient } from '@shared/helper/queryClient/queryClient';
import { cancelRun } from '@shared/services/apiService/apiService';
import { connectSessionEvents, type SessionEventStreamOptions } from '@shared/services/apiService/eventStream';
import type { GenaixEvent } from '@shared/services/apiService/genaix/types';
import { useErrorNotificationStore } from '@shared/store/useErrorNotificationStore';
import { createWrapper } from '@shared/test/renderWithProviders';

import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';
import { templateSetKeys } from '@/hooks/useTemplateSetQueries';
import { startDesignAction } from '@/services/designSessionService/designSessionService';
import { fetchTemplateSet, type OpenTemplateSet, saveTagTypes } from '@/services/templateSetService/templateSetService';
import { useDecomposeStore } from '@/store/useDecomposeStore';
import { useTagTypeStore } from '@/store/useTagTypeStore';

import { REVEAL_START_MS, REVEAL_STEP_MS, useDecompose } from './useDecompose';

import '@/i18n';

vi.mock('@/services/designSessionService/designSessionService', () => ({ startDesignAction: vi.fn() }));
vi.mock('@shared/services/apiService/eventStream', () => ({ connectSessionEvents: vi.fn() }));
vi.mock('@shared/services/apiService/apiService', async (importOriginal) => ({
    ...await importOriginal<typeof import('@shared/services/apiService/apiService')>(),
    cancelRun: vi.fn(),
}));
vi.mock('@/services/templateSetService/templateSetService', async (importOriginal) => ({
    ...await importOriginal<typeof import('@/services/templateSetService/templateSetService')>(),
    fetchTemplateSet: vi.fn(),
    saveTagTypes: vi.fn(),
}));

const set: OpenTemplateSet = { id: '12', name: 'stadtwerke-relaunch', status: 'draft', versionCount: 2, pageCount: 4, updatedAt: new Date('2026-12-14T10:00:00Z'), nodeId: 41, currentRevision: 'r1', variant: 'imported' };
const tagType = (id: string, source: 'hand' | 'ai' = 'hand'): TagType => ({ id, name: id, kind: 'content', reusable: false, confirmed: source === 'hand', source, spots: [], parts: [] });
const event = (fields: Record<string, unknown>) => ({ seq: 1, ts: '', session_id: 'ses_1', run_id: 'run_1', ...fields }) as unknown as GenaixEvent;

// The session's event stream: `emit` passes an event to the hook; the stream ends when the hook aborts it.
let stream: SessionEventStreamOptions | undefined;
const emit = (fields: Record<string, unknown>) => act(() => stream!.onEvent(event(fields)));

// Starts it; `start` resolves only once the stream ends, so it is not awaited: until the stream is open, or `done`.
async function begin(start: () => Promise<void>, done: () => boolean = () => stream !== undefined) {
    act(() => {
        void start();
    });
    await waitFor(() => expect(done()).toBe(true));
}

function renderDecompose() {
    const queryClient = createQueryClient({ defaultOptions: { queries: { retry: false } } });

    queryClient.setQueryData(templateSetKeys.set(set.id), set);

    return { queryClient, ...renderHook(() => useDecompose(set.id), { wrapper: createWrapper(queryClient) }) };
}

describe('useDecompose', () => {
    beforeEach(() => {
        stream = undefined;
        vi.mocked(connectSessionEvents).mockImplementation((options) => {
            stream = options;

            return new Promise((resolve) => options.signal.addEventListener('abort', () => resolve(), { once: true }));
        });
        vi.mocked(startDesignAction).mockResolvedValue({ sessionId: 'ses_1', runId: 'run_1' });
        vi.mocked(fetchTemplateSet).mockResolvedValue({ ...set, currentRevision: 'r2' });
        useTagTypeStore.getState().load(set.id, 'r1', [tagType('tt-1')]);
    });

    afterEach(() => {
        act(() => useDecomposeStore.getState().reset());
        useTagTypeStore.setState({ setId: null, revisionId: null, tagTypes: [], savedTagTypes: [], needsBuild: null });
        useErrorNotificationStore.setState({ errors: [] });
        vi.resetAllMocks();
    });

    it('starts the action on the loaded revision, follows the run\'s status, then reveals the new tag types one by one', async () => {
        const { result } = renderDecompose();

        await begin(() => result.current.start('propose_rest'));

        expect(startDesignAction).toHaveBeenCalledWith(set, 'propose_rest', 'r1');
        expect(connectSessionEvents).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'ses_1', lastSeq: 0 }));
        expect(useDecomposeStore.getState()).toMatchObject({ phase: 'running', sessionId: 'ses_1', runId: 'run_1', statusText: null });

        emit({ type: 'status', text: 'Proposing tag types …', kind: 'thinking' });
        // Another run's events are not this one's.
        emit({ type: 'status', run_id: 'run_other', text: 'Something else', kind: 'thinking' });
        expect(useDecomposeStore.getState().statusText).toBe('Proposing tag types …');

        emit({ type: 'run.completed', run: { id: 'run_1', status: 'completed' } });
        expect(stream!.signal.aborted).toBe(true);
        // The set is read again; the page opens its new revision (`TemplateCanvas`).
        await waitFor(() => expect(fetchTemplateSet).toHaveBeenCalledWith(set.id, expect.anything()));
        act(() => useTagTypeStore.getState().load(set.id, 'r2', [tagType('tt-1'), tagType('tt-2', 'ai'), tagType('tt-3', 'ai')]));

        await waitFor(() => expect(useDecomposeStore.getState()).toMatchObject({ phase: 'revealing', reveal: { ids: ['tt-2', 'tt-3'] } }));
        await waitFor(() => expect(useDecomposeStore.getState().reveal?.shown).toBe(2), { timeout: REVEAL_START_MS + 4 * REVEAL_STEP_MS });
        expect(await screen.findByText('Set decomposed', {}, { timeout: 2 * REVEAL_STEP_MS })).toBeInTheDocument();
        expect(useDecomposeStore.getState().phase).toBe('idle');
    });

    it('saves unsaved tag types first and starts from the revision saved', async () => {
        vi.mocked(saveTagTypes).mockResolvedValue('r1b');
        act(() => {
            useTagTypeStore.getState().change([tagType('tt-1'), tagType('tt-2')]);
        });
        const { result } = renderDecompose();

        await begin(() => result.current.start('propose_rest'));

        expect(saveTagTypes).toHaveBeenCalledWith(set, [tagType('tt-1'), tagType('tt-2')]);
        expect(startDesignAction).toHaveBeenCalledWith(set, 'propose_rest', 'r1b');
        expect(useTagTypeStore.getState().revisionId).toBe('r1b');
        // Saved without a build, which the next Save makes up for (`selectNeedsBuild`).
        expect(useTagTypeStore.getState().needsBuild).toBe(true);
    });

    it('does not ask GenAIx when saving fails, and says so as Save does', async () => {
        vi.mocked(saveTagTypes).mockRejectedValue(new TypeError('Failed to fetch'));
        act(() => {
            useTagTypeStore.getState().change([tagType('tt-1'), tagType('tt-2')]);
        });
        const { result } = renderDecompose();

        await begin(() => result.current.start('decompose'), () => useDecomposeStore.getState().phase === 'idle' && vi.mocked(saveTagTypes).mock.calls.length > 0);

        expect(startDesignAction).not.toHaveBeenCalled();
        expect(useDecomposeStore.getState().phase).toBe('idle');
        expect(await screen.findByText('The template set could not be saved.')).toBeInTheDocument();
        expect(useErrorNotificationStore.getState().errors).toEqual([]);
    });

    it('notifies when the run fails, with the problem\'s message', async () => {
        const { result } = renderDecompose();

        await begin(() => result.current.start('decompose'));
        emit({ type: 'run.failed', run: { id: 'run_1', status: 'failed' }, error: { type: '', title: '', status: 422, genaix_code: 'design_action_invalid' } });

        expect(useDecomposeStore.getState().phase).toBe('idle');
        expect(useErrorNotificationStore.getState().errors).toEqual([expect.objectContaining({ messageKey: 'studio.decompose.failed', detailKey: 'errors.genaix.design_action_invalid' })]);
    });

    it('notifies when GenAIx cannot be asked', async () => {
        vi.mocked(startDesignAction).mockRejectedValue(new TypeError('Failed to fetch'));
        const { result } = renderDecompose();

        await begin(() => result.current.start('decompose'), () => useErrorNotificationStore.getState().errors.length > 0);

        expect(useDecomposeStore.getState().phase).toBe('idle');
        expect(useErrorNotificationStore.getState().errors).toEqual([expect.objectContaining({ messageKey: 'studio.decompose.failed' })]);
    });

    it('asks GenAIx to cancel the run, whose cancellation ends it', async () => {
        vi.mocked(cancelRun).mockResolvedValue({ id: 'run_1', status: 'cancelled', started_at: '', step_count: 0 });
        const { result } = renderDecompose();

        await begin(() => result.current.start('decompose'));
        await act(() => result.current.cancel());

        expect(cancelRun).toHaveBeenCalledWith('ses_1', 'run_1');
        expect(useDecomposeStore.getState().phase).toBe('running');

        emit({ type: 'run.cancelled', run: { id: 'run_1', status: 'cancelled' } });
        expect(useDecomposeStore.getState().phase).toBe('idle');
        expect(stream!.signal.aborted).toBe(true);
        expect(useErrorNotificationStore.getState().errors).toEqual([]);
    });

    it('says so when the run wrote no new revision', async () => {
        vi.mocked(fetchTemplateSet).mockResolvedValue(set);
        const { result } = renderDecompose();

        await begin(() => result.current.start('decompose'));
        emit({ type: 'run.completed', run: { id: 'run_1', status: 'completed' } });

        expect(await screen.findByText('GenAIx proposed no new tag types')).toBeInTheDocument();
        expect(useDecomposeStore.getState().phase).toBe('idle');
    });
});
