import { QueryClient } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWrapper } from '@shared/test/renderWithProviders';

import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';
import { templateSetKeys } from '@/hooks/useTemplateSetQueries';
import type { OpenTemplateSet } from '@/services/templateSetService/templateSetService';
import { useDecomposeStore } from '@/store/useDecomposeStore';
import { useTagTypeStore } from '@/store/useTagTypeStore';

import { DecomposeAi } from './DecomposeAi';

import '@/i18n';

const { start, cancel } = vi.hoisted(() => ({ start: vi.fn(), cancel: vi.fn() }));

vi.mock('@/hooks/useDecompose', () => ({ useDecompose: () => ({ start, cancel }) }));

const set: OpenTemplateSet = { id: '12', name: 'stadtwerke-relaunch', status: 'draft', versionCount: 2, pageCount: 4, updatedAt: new Date('2026-12-14T10:00:00Z'), nodeId: 41, currentRevision: 'r1', variant: 'imported' };
const tagType = (id: string, source: 'hand' | 'ai' = 'hand'): TagType => ({ id, name: id, kind: 'content', reusable: false, confirmed: source === 'hand', source, spots: [], parts: [] });

function renderDecomposeAi(openSet: OpenTemplateSet = set) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });

    queryClient.setQueryData(templateSetKeys.set(openSet.id), openSet);

    return render(<DecomposeAi setId={openSet.id} />, { wrapper: createWrapper(queryClient) });
}

describe('DecomposeAi', () => {
    beforeEach(() => {
        useTagTypeStore.getState().load(set.id, 'r1', []);
    });

    afterEach(() => {
        act(() => useDecomposeStore.getState().reset());
        useTagTypeStore.setState({ setId: null, revisionId: null, tagTypes: [], savedTagTypes: [] });
        vi.clearAllMocks();
    });

    it('decomposes a set without tag types', async () => {
        renderDecomposeAi();

        await userEvent.click(screen.getByRole('button', { name: 'Decompose with AI' }));

        expect(start).toHaveBeenCalledWith('decompose');
    });

    it('proposes the rest of a set with tag types made by hand', async () => {
        act(() => useTagTypeStore.getState().load(set.id, 'r2', [tagType('tt-1')]));
        renderDecomposeAi();

        await userEvent.click(screen.getByRole('button', { name: 'AI: propose the rest' }));

        expect(start).toHaveBeenCalledWith('propose_rest');
    });

    it('is gone once the set has tag types GenAIx proposed', () => {
        act(() => useTagTypeStore.getState().load(set.id, 'r2', [tagType('tt-1'), tagType('tt-2', 'ai')]));
        renderDecomposeAi();

        expect(screen.queryByRole('button')).toBeNull();
    });

    it('cannot decompose a set without a node, and says why', () => {
        renderDecomposeAi({ ...set, nodeId: null });

        const button = screen.getByRole('button', { name: 'Decompose with AI' });

        expect(button).toBeDisabled();
        expect(button).toHaveAttribute('title', 'The set belongs to no node, so GenAIx cannot decompose it.');
    });

    it('waits until the set\'s tag types are loaded', () => {
        useTagTypeStore.setState({ setId: null, revisionId: null, tagTypes: [], savedTagTypes: [] });
        renderDecomposeAi();

        expect(screen.getByRole('button', { name: 'Decompose with AI' })).toBeDisabled();
    });

    it('shows GenAIx working: its status, else a general one, and Cancel once the run is known', async () => {
        act(() => useDecomposeStore.getState().running(new AbortController()));
        renderDecomposeAi();

        expect(screen.getByRole('status')).toHaveTextContent('GenAIx is decomposing …');
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
        expect(screen.queryByRole('button', { name: 'Decompose with AI' })).toBeNull();

        act(() => {
            useDecomposeStore.getState().setRun('ses_1', 'run_1');
            useDecomposeStore.getState().setStatusText('Proposing tag types …');
        });
        expect(screen.getByRole('status')).toHaveTextContent('Proposing tag types …');
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(cancel).toHaveBeenCalled();
    });

    it('counts the proposed tag types as they appear', () => {
        act(() => {
            useDecomposeStore.getState().running(new AbortController());
            useDecomposeStore.getState().revealing(['tt-2', 'tt-3', 'tt-4']);
            useDecomposeStore.getState().showNext();
        });
        renderDecomposeAi();

        expect(screen.getByRole('status')).toHaveTextContent('Decomposing … 1 of 3 tag types');
        expect(screen.queryByRole('button')).toBeNull();
    });
});
