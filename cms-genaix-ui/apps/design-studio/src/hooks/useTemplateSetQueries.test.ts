import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createQueryClient } from '@shared/helper/queryClient/queryClient';
import { useErrorNotificationStore } from '@shared/store/useErrorNotificationStore';
import { createWrapper } from '@shared/test/renderWithProviders';

import { deleteTemplateSet, fetchTemplateSets, importTemplateSet, type TemplateSet, TemplateSetNameTakenError } from '@/services/templateSetService/templateSetService';

import { templateSetKeys, useDeleteTemplateSet, useImportTemplateSet, useTemplateSets } from './useTemplateSetQueries';

// The service's requests replaced; its error class kept, as the hook tells it apart.
vi.mock('@/services/templateSetService/templateSetService', async (importOriginal) => ({
    TemplateSetNameTakenError: (await importOriginal<typeof import('@/services/templateSetService/templateSetService')>()).TemplateSetNameTakenError,
    fetchTemplateSets: vi.fn(),
    deleteTemplateSet: vi.fn(),
    importTemplateSet: vi.fn(),
}));

const sets: TemplateSet[] = [
    { id: 's1', name: 'Stadtwerke relaunch', status: 'draft', versionCount: 2, pageCount: 0, updatedAt: new Date('2026-12-14T10:00:00Z'), nodeId: 41 },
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
        { id: 's2', name: 'Messe 2027 microsite', status: 'verified', versionCount: 2, pageCount: 0, updatedAt: new Date('2026-12-14T07:00:00Z'), nodeId: 41 },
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
        await act(() => result.current.mutateAsync({ name: 'Startseite', nodeId: 41, templateImport }).catch(() => {}));

        expect(useErrorNotificationStore.getState().errors).toEqual([]);

        vi.mocked(importTemplateSet).mockRejectedValueOnce(new TypeError('Failed to fetch'));
        await act(() => result.current.mutateAsync({ name: 'Startseite', nodeId: 41, templateImport }).catch(() => {}));

        expect(useErrorNotificationStore.getState().errors).toEqual([expect.objectContaining({ messageKey: 'studio.templateSets.importFailed' })]);
    });

    it('imports the set for its node, puts it at the top of the cached list and reads the list again', async () => {
        const imported: TemplateSet = { id: 'import-1', name: 'Nordlicht', status: 'draft', versionCount: 1, pageCount: 0, updatedAt: new Date('2026-12-14T12:00:00Z'), nodeId: 41 };

        vi.mocked(importTemplateSet).mockResolvedValue(imported);
        vi.mocked(fetchTemplateSets).mockResolvedValue([imported, ...sets]);
        const queryClient = createQueryClient();

        queryClient.setQueryData(templateSetKeys.list(), sets);

        const { result } = renderHook(() => useImportTemplateSet(), { wrapper: createWrapper(queryClient) });

        const templateImport = { fileName: 'nordlicht-release.zip', templates: ['index.html'], shared: [], unassignable: [], unsupported: 0 };

        await act(() => result.current.mutateAsync({ name: 'Nordlicht', nodeId: 41, templateImport }));

        expect(importTemplateSet).toHaveBeenCalledWith('Nordlicht', 41, templateImport);
        expect(queryClient.getQueryData<TemplateSet[]>(templateSetKeys.list())?.map((set) => set.id)).toEqual(['import-1', 's1']);
        expect(queryClient.getQueryState(templateSetKeys.list())?.isInvalidated).toBe(true);
    });
});
