import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createQueryClient } from '@shared/helper/queryClient/queryClient';
import { useErrorNotificationStore } from '@shared/store/useErrorNotificationStore';
import { createWrapper } from '@shared/test/renderWithProviders';

import { createSetSession, deleteTemplateSet, fetchTemplateSets, importTemplateSet, listSetSessions, type TemplateSet, TemplateSetNameTakenError } from '@/services/templateSetService/templateSetService';

import { templateSetKeys, useCreateSetSession, useDeleteTemplateSet, useImportTemplateSet, useSetSessions, useTemplateSets } from './useTemplateSetQueries';

// The service's requests replaced; its error class kept, as the hook tells it apart.
vi.mock('@/services/templateSetService/templateSetService', async (importOriginal) => ({
    TemplateSetNameTakenError: (await importOriginal<typeof import('@/services/templateSetService/templateSetService')>()).TemplateSetNameTakenError,
    fetchTemplateSets: vi.fn(),
    deleteTemplateSet: vi.fn(),
    importTemplateSet: vi.fn(),
    listSetSessions: vi.fn(),
    createSetSession: vi.fn(),
}));

const sets: TemplateSet[] = [
    { id: 's1', name: 'Stadtwerke relaunch', status: 'draft', versionCount: 2, pageCount: 0, updatedAt: new Date('2026-12-14T10:00:00Z') },
];

describe('useTemplateSets', () => {
    afterEach(() => {
        vi.mocked(fetchTemplateSets).mockReset();
        useErrorNotificationStore.setState({ errors: [] });
    });

    it('loads the template sets and keeps them under the list key', async () => {
        vi.mocked(fetchTemplateSets).mockResolvedValue(sets);
        const queryClient = createQueryClient();

        const { result } = renderHook(() => useTemplateSets(), { wrapper: createWrapper(queryClient) });

        await waitFor(() => expect(result.current.data).toEqual(sets));
        expect(fetchTemplateSets).toHaveBeenCalledWith(expect.any(AbortSignal));
        expect(queryClient.getQueryData(templateSetKeys.list())).toEqual(sets);
    });

    it('notifies once loading has failed for good', async () => {
        vi.mocked(fetchTemplateSets).mockRejectedValue(new TypeError('Failed to fetch'));
        const queryClient = createQueryClient({ defaultOptions: { queries: { retry: false } } });

        const { result } = renderHook(() => useTemplateSets(), { wrapper: createWrapper(queryClient) });

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(useErrorNotificationStore.getState().errors).toEqual([expect.objectContaining({ messageKey: 'studio.templateSets.loadFailed' })]);
    });
});

describe('useDeleteTemplateSet', () => {
    const twoSets: TemplateSet[] = [
        sets[0]!,
        { id: 's2', name: 'Messe 2027 microsite', status: 'verified', versionCount: 2, pageCount: 0, updatedAt: new Date('2026-12-14T07:00:00Z') },
    ];

    afterEach(() => {
        vi.mocked(deleteTemplateSet).mockReset();
        vi.mocked(fetchTemplateSets).mockReset();
        useErrorNotificationStore.setState({ errors: [] });
    });

    it('takes the deleted set out of the cached list and reads the list again', async () => {
        vi.mocked(deleteTemplateSet).mockResolvedValue();
        vi.mocked(fetchTemplateSets).mockResolvedValue([sets[0]!]);
        const queryClient = createQueryClient();

        queryClient.setQueryData(templateSetKeys.list(), twoSets);

        const { result } = renderHook(() => useDeleteTemplateSet(), { wrapper: createWrapper(queryClient) });

        await act(() => result.current.mutateAsync('s2'));

        expect(deleteTemplateSet).toHaveBeenCalledWith('s2');
        expect(queryClient.getQueryData<TemplateSet[]>(templateSetKeys.list())?.map((set) => set.id)).toEqual(['s1']);
        expect(queryClient.getQueryState(templateSetKeys.list())?.isInvalidated).toBe(true);
    });

    it('keeps the set and notifies when deleting fails', async () => {
        vi.mocked(deleteTemplateSet).mockRejectedValue(new TypeError('Failed to fetch'));
        const queryClient = createQueryClient();

        queryClient.setQueryData(templateSetKeys.list(), twoSets);

        const { result } = renderHook(() => useDeleteTemplateSet(), { wrapper: createWrapper(queryClient) });

        await act(() => result.current.mutateAsync('s2').catch(() => {}));

        expect(queryClient.getQueryData<TemplateSet[]>(templateSetKeys.list())).toEqual(twoSets);
        expect(useErrorNotificationStore.getState().errors).toEqual([expect.objectContaining({ messageKey: 'studio.templateSets.deleteFailed' })]);
    });
});

describe('useImportTemplateSet', () => {
    afterEach(() => {
        vi.mocked(importTemplateSet).mockReset();
        vi.mocked(fetchTemplateSets).mockReset();
        useErrorNotificationStore.setState({ errors: [] });
    });

    const templateImport = { fileName: 'Startseite.html', templates: ['Startseite.html'], shared: [], unassignable: [], unsupported: 0 };

    it('notifies when the import fails, but not when the name is taken, which the dialog shows', async () => {
        const queryClient = createQueryClient();
        const { result } = renderHook(() => useImportTemplateSet(), { wrapper: createWrapper(queryClient) });

        vi.mocked(importTemplateSet).mockRejectedValueOnce(new TemplateSetNameTakenError('Startseite'));
        await act(() => result.current.mutateAsync({ name: 'Startseite', templateImport }).catch(() => {}));

        expect(useErrorNotificationStore.getState().errors).toEqual([]);

        vi.mocked(importTemplateSet).mockRejectedValueOnce(new TypeError('Failed to fetch'));
        await act(() => result.current.mutateAsync({ name: 'Startseite', templateImport }).catch(() => {}));

        expect(useErrorNotificationStore.getState().errors).toEqual([expect.objectContaining({ messageKey: 'studio.templateSets.importFailed' })]);
    });

    it('puts the new set at the top of the cached list and reads the list again', async () => {
        const imported: TemplateSet = { id: 'import-1', name: 'Nordlicht', status: 'draft', versionCount: 1, pageCount: 0, updatedAt: new Date('2026-12-14T12:00:00Z') };

        vi.mocked(importTemplateSet).mockResolvedValue(imported);
        vi.mocked(fetchTemplateSets).mockResolvedValue([imported, ...sets]);
        const queryClient = createQueryClient();

        queryClient.setQueryData(templateSetKeys.list(), sets);

        const { result } = renderHook(() => useImportTemplateSet(), { wrapper: createWrapper(queryClient) });

        const templateImport = { fileName: 'nordlicht-release.zip', templates: ['index.html'], shared: [], unassignable: [], unsupported: 0 };

        await act(() => result.current.mutateAsync({ name: 'Nordlicht', templateImport }));

        expect(importTemplateSet).toHaveBeenCalledWith('Nordlicht', templateImport);
        expect(queryClient.getQueryData<TemplateSet[]>(templateSetKeys.list())?.map((set) => set.id)).toEqual(['import-1', 's1']);
        expect(queryClient.getQueryState(templateSetKeys.list())?.isInvalidated).toBe(true);
    });
});

describe('useSetSessions', () => {
    afterEach(() => {
        vi.mocked(listSetSessions).mockReset();
        useErrorNotificationStore.setState({ errors: [] });
    });

    it('loads the set\'s sessions page by page, under the set\'s sessions key', async () => {
        vi.mocked(listSetSessions)
            .mockResolvedValueOnce({ items: [{ id: 'a' }], next_cursor: 'c2' } as never)
            .mockResolvedValueOnce({ items: [{ id: 'b' }], next_cursor: null } as never);
        const queryClient = createQueryClient();

        const { result } = renderHook(() => useSetSessions('umdasch-2026-11'), { wrapper: createWrapper(queryClient) });

        await waitFor(() => expect(result.current.data?.pages).toHaveLength(1));
        expect(listSetSessions).toHaveBeenCalledWith('umdasch-2026-11', { cursor: undefined });

        await act(() => result.current.fetchNextPage());
        await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));

        expect(listSetSessions).toHaveBeenLastCalledWith('umdasch-2026-11', { cursor: 'c2' });
        expect(result.current.data?.pages.flatMap((page) => page.items.map((session) => session.id))).toEqual(['a', 'b']);
        expect(result.current.hasNextPage).toBe(false);
        expect(queryClient.getQueryData(templateSetKeys.sessions('umdasch-2026-11'))).toBeDefined();
    });

    it('notifies once loading has failed for good, e.g. for a target id too long for a label', async () => {
        vi.mocked(listSetSessions).mockImplementation(() => {
            throw new RangeError('too long');
        });

        const { result } = renderHook(() => useSetSessions('x'.repeat(58)), { wrapper: createWrapper(createQueryClient()) });

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(listSetSessions).toHaveBeenCalledTimes(1);
        expect(useErrorNotificationStore.getState().errors).toEqual([expect.objectContaining({ messageKey: 'studio.sessions.loadFailed' })]);
    });
});

describe('useCreateSetSession', () => {
    afterEach(() => {
        vi.mocked(createSetSession).mockReset();
        useErrorNotificationStore.setState({ errors: [] });
    });

    it('creates the session for the set and reads the set\'s sessions again', async () => {
        vi.mocked(createSetSession).mockResolvedValue({ id: 'new' } as never);
        const queryClient = createQueryClient();
        const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

        const { result } = renderHook(() => useCreateSetSession('umdasch-2026-11'), { wrapper: createWrapper(queryClient) });

        await act(() => result.current.mutateAsync({ title: 'Header' }));

        expect(createSetSession).toHaveBeenCalledWith('umdasch-2026-11', { title: 'Header' });
        expect(invalidate).toHaveBeenCalledWith({ queryKey: templateSetKeys.sessions('umdasch-2026-11') });
    });

    it('notifies when creating fails, and does not try again', async () => {
        vi.mocked(createSetSession).mockRejectedValue(new TypeError('Failed to fetch'));

        const { result } = renderHook(() => useCreateSetSession('umdasch-2026-11'), { wrapper: createWrapper(createQueryClient()) });

        await act(async () => {
            await result.current.mutateAsync({}).catch(() => {});
        });

        expect(createSetSession).toHaveBeenCalledTimes(1);
        expect(useErrorNotificationStore.getState().errors).toEqual([expect.objectContaining({ messageKey: 'studio.sessions.createFailed' })]);
    });
});
