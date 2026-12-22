import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { createElement, Fragment } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createQueryClient } from '@shared/helper/queryClient/queryClient';
import { useErrorNotificationStore } from '@shared/store/useErrorNotificationStore';
import { createWrapper } from '@shared/test/renderWithProviders';

import {
    checkTemplateSet,
    cmsPreviewPage,
    deleteTemplateSet,
    fetchSavedPageTypes,
    fetchSetTemplates,
    fetchTemplateFile,
    fetchTemplatePage,
    fetchTemplateSet,
    fetchTemplateSets,
    importTemplateSet,
    type OpenTemplateSet,
    previewSavedTemplate,
    publishTemplateSet,
    repairTemplateSetContentRepository,
    saveTemplateSet,
    type TemplateSet,
    TemplateSetNameTakenError,
} from '@/services/templateSetService/templateSetService';

import { templateSetKeys, useCheckTemplateSet, useDeleteTemplateSet, useDeletingTemplateSetIds, useImportTemplateSet, usePublishTemplateSet, useSavedPageTypes, useSaveTemplateSet, useSetTemplates, useTemplateDocument, useTemplateSet, useTemplateSets } from './useTemplateSetQueries';

// The service's requests replaced; its error class kept, as the hook tells it apart.
vi.mock('@/services/templateSetService/templateSetService', async (importOriginal) => ({
    TemplateSetNameTakenError: (await importOriginal<typeof import('@/services/templateSetService/templateSetService')>()).TemplateSetNameTakenError,
    fetchTemplateSets: vi.fn(),
    fetchTemplateSet: vi.fn(),
    fetchSetTemplates: vi.fn(),
    fetchTemplatePage: vi.fn(),
    fetchTemplateFile: vi.fn(),
    deleteTemplateSet: vi.fn(),
    importTemplateSet: vi.fn(),
    fetchSavedPageTypes: vi.fn(),
    saveTemplateSet: vi.fn(),
    previewSavedTemplate: vi.fn(),
    repairTemplateSetContentRepository: vi.fn(),
    cmsPreviewPage: vi.fn(),
    publishTemplateSet: vi.fn(),
    checkTemplateSet: vi.fn(),
}));

const sets: TemplateSet[] = [
    { id: 's1', name: 'Stadtwerke relaunch', status: 'draft', versionCount: 2, pageCount: 0, updatedAt: new Date('2026-12-14T10:00:00Z'), nodeId: 41 },
];

// The first set as its working area loads it, with its current revision.
const openSet: OpenTemplateSet = { ...sets[0]!, currentRevision: 'r0002-aaaa', variant: 'imported' };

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

describe('useTemplateSet', () => {
    afterEach(() => {
        vi.mocked(fetchTemplateSet).mockReset();
        useErrorNotificationStore.setState({ errors: [] });
    });

    it('loads one set and keeps it under its key', async () => {
        vi.mocked(fetchTemplateSet).mockResolvedValue(openSet);
        const queryClient = createQueryClient();

        const { result } = renderHook(() => useTemplateSet('s1'), { wrapper: createWrapper(queryClient) });

        await waitFor(() => expect(result.current.data).toEqual(openSet));
        expect(fetchTemplateSet).toHaveBeenCalledWith('s1', expect.any(AbortSignal));
        expect(queryClient.getQueryData(templateSetKeys.set('s1'))).toEqual(openSet);
    });

    it('notifies once loading has failed for good', async () => {
        vi.mocked(fetchTemplateSet).mockRejectedValue(new TypeError('Failed to fetch'));
        const queryClient = createQueryClient({ defaultOptions: { queries: { retry: false } } });

        const { result } = renderHook(() => useTemplateSet('s1'), { wrapper: createWrapper(queryClient) });

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(useErrorNotificationStore.getState().errors).toEqual([expect.objectContaining({ messageKey: 'studio.set.loadFailed' })]);
    });
});

describe('useSetTemplates and useTemplateDocument', () => {
    afterEach(() => {
        vi.mocked(fetchSetTemplates).mockReset();
        vi.mocked(fetchTemplatePage).mockReset();
        vi.mocked(fetchTemplateFile).mockReset();
        useErrorNotificationStore.setState({ errors: [] });
    });

    it('loads the templates of a revision under their key', async () => {
        const templates = [{ key: 'home', files: { de: 'branches/s1/design/revisions/r0002-aaaa/variants/imported/pages/home.de.html' } }];

        vi.mocked(fetchSetTemplates).mockResolvedValue(templates);
        const queryClient = createQueryClient();

        const { result } = renderHook(() => useSetTemplates('s1', 'r0002-aaaa', 'imported'), { wrapper: createWrapper(queryClient) });

        await waitFor(() => expect(result.current.data).toEqual(templates));
        expect(fetchSetTemplates).toHaveBeenCalledWith('s1', 'r0002-aaaa', 'imported', expect.any(AbortSignal));
        expect(queryClient.getQueryData(templateSetKeys.templates('s1', 'r0002-aaaa', 'imported'))).toEqual(templates);
    });

    it('has no templates, without a request, for a set without a variant', async () => {
        const queryClient = createQueryClient();

        const { result } = renderHook(() => useSetTemplates('s1', 'r0002-aaaa', null), { wrapper: createWrapper(queryClient) });

        await waitFor(() => expect(result.current.data).toEqual([]));
        expect(fetchSetTemplates).not.toHaveBeenCalled();
    });

    it('loads a page with its files under its key, each file once for all pages, and never again while cached', async () => {
        const css = new Blob(['body { color: red }'], { type: 'text/css' });

        vi.mocked(fetchTemplatePage).mockResolvedValue('<link rel="stylesheet" href="../assets/site.css"><h1>Home</h1>');
        vi.mocked(fetchTemplateFile).mockResolvedValue(css);
        const queryClient = createQueryClient();
        const home = 'branches/s1/design/revisions/r0002-aaaa/variants/imported/pages/home.de.html';
        const news = 'branches/s1/design/revisions/r0002-aaaa/variants/imported/pages/news.de.html';

        const { result, unmount } = renderHook(() => useTemplateDocument('s1', home), { wrapper: createWrapper(queryClient) });

        await waitFor(() => expect(result.current.data).toBeDefined());
        expect(result.current.data!.html).toContain(`<link rel="stylesheet" href="gx-file:${result.current.data!.nonce}/0">`);
        expect(result.current.data!.files).toEqual([{ blob: css, css: 'body { color: red }' }]);
        unmount();

        renderHook(() => useTemplateDocument('s1', home), { wrapper: createWrapper(queryClient) });
        const other = renderHook(() => useTemplateDocument('s1', news), { wrapper: createWrapper(queryClient) });

        await waitFor(() => expect(other.result.current.data).toBeDefined());
        expect(fetchTemplatePage).toHaveBeenCalledTimes(2);
        expect(fetchTemplatePage).toHaveBeenCalledWith(home, expect.any(AbortSignal));
        expect(fetchTemplateFile).toHaveBeenCalledTimes(1);
        expect(fetchTemplateFile).toHaveBeenCalledWith('branches/s1/design/revisions/r0002-aaaa/variants/imported/assets/site.css', expect.any(AbortSignal));
        expect(queryClient.getQueryData(templateSetKeys.file('s1', 'branches/s1/design/revisions/r0002-aaaa/variants/imported/assets/site.css'))).toBe(css);
    });

    it('notifies once loading a page has failed for good', async () => {
        vi.mocked(fetchTemplatePage).mockRejectedValue(new TypeError('Failed to fetch'));
        const queryClient = createQueryClient({ defaultOptions: { queries: { retry: false } } });

        renderHook(() => useTemplateDocument('s1', 'branches/s1/design/revisions/r0002-aaaa/variants/imported/pages/home.de.html'), { wrapper: createWrapper(queryClient) });

        await waitFor(() => expect(useErrorNotificationStore.getState().errors).toEqual([expect.objectContaining({ messageKey: 'studio.canvas.loadFailed' })]));
        expect(fetchTemplateFile).not.toHaveBeenCalled();
    });

    it('loads the CMS\'s rendering of a saved page type\'s template instead, with the files from the portal implementation', async () => {
        const css = new Blob(['h1 { color: red }'], { type: 'text/css' });
        const preview = { html: '<link rel="stylesheet" href="/static/design/s1/assets/site.css"><h1>CMS</h1>', portalImplementationId: 4, staticDir: 'static/design/s1' };
        const loadFile = vi.fn().mockResolvedValue(css);
        const home = 'branches/s1/design/revisions/r0002-aaaa/variants/imported/pages/home.de.html';

        vi.mocked(fetchTemplateSet).mockResolvedValue(openSet);
        vi.mocked(previewSavedTemplate).mockResolvedValue(preview);
        vi.mocked(cmsPreviewPage).mockReturnValue({ html: '<link rel="stylesheet" href="../assets/site.css"><h1>CMS</h1>', loadFile });
        const queryClient = createQueryClient();

        const { result } = renderHook(() => useTemplateDocument('s1', home, { pageType: 'home', templateId: 88 }), { wrapper: createWrapper(queryClient) });

        await waitFor(() => expect(result.current.data).toBeDefined());
        expect(previewSavedTemplate).toHaveBeenCalledWith(openSet, 'home', 88);
        expect(cmsPreviewPage).toHaveBeenCalledWith(preview, openSet, home);
        expect(loadFile).toHaveBeenCalledWith('branches/s1/design/revisions/r0002-aaaa/variants/imported/assets/site.css');
        expect(result.current.data!.html).toContain(`<html><head><link rel="stylesheet" href="gx-file:${result.current.data!.nonce}/0"></head><body><h1>CMS</h1></body></html>`);
        expect(result.current.data!.files).toEqual([{ blob: css, css: 'h1 { color: red }' }]);
        expect(fetchTemplatePage).not.toHaveBeenCalled();
        expect(queryClient.getQueryData(templateSetKeys.cmsDocument('s1', home, 88))).toBe(result.current.data);
        vi.mocked(fetchTemplateSet).mockReset();
        vi.mocked(previewSavedTemplate).mockReset();
        vi.mocked(cmsPreviewPage).mockReset();
    });

    it('notifies once loading the templates has failed for good', async () => {
        vi.mocked(fetchSetTemplates).mockRejectedValue(new TypeError('Failed to fetch'));
        const queryClient = createQueryClient({ defaultOptions: { queries: { retry: false } } });

        const { result } = renderHook(() => useSetTemplates('s1', 'r0002-aaaa', 'imported'), { wrapper: createWrapper(queryClient) });

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(useErrorNotificationStore.getState().errors).toEqual([expect.objectContaining({ messageKey: 'studio.canvas.loadFailed' })]);
    });
});

describe('useDeleteTemplateSet', () => {
    const twoSets: TemplateSet[] = [
        sets[0]!,
        { id: 's2', name: 'Messe 2027 microsite', status: 'decomposed', versionCount: 2, pageCount: 0, updatedAt: new Date('2026-12-14T07:00:00Z'), nodeId: 41 },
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

    it('says in a toast that each set is deleted, also for two at once and once the component that started it is gone', async () => {
        const answers = new Map<string, () => void>();

        vi.mocked(deleteTemplateSet).mockImplementation((id) => new Promise<void>((resolve) => {
            answers.set(id, resolve);
        }));
        vi.mocked(fetchTemplateSets).mockResolvedValue([]);
        const queryClient = createQueryClient();

        queryClient.setQueryData(templateSetKeys.list(), twoSets);

        let remove: ReturnType<typeof useDeleteTemplateSet>['mutate'] = () => {};

        function Deleter() {
            remove = useDeleteTemplateSet().mutate;

            return null;
        }

        const { rerender } = render(createElement(Deleter), { wrapper: createWrapper(queryClient) });

        act(() => remove('s1'));
        act(() => remove('s2'));
        await waitFor(() => expect(answers.size).toBe(2));

        // The first one ends after the second one started, the second one once the component is gone.
        await act(async () => answers.get('s1')!());
        expect(await screen.findByText('Set “Stadtwerke relaunch” deleted')).toBeInTheDocument();

        rerender(createElement(Fragment));
        await act(async () => answers.get('s2')!());
        expect(await screen.findByText('Set “Messe 2027 microsite” deleted')).toBeInTheDocument();
    });

    it('lists the sets being deleted until deleting ends (useDeletingTemplateSetIds)', async () => {
        let finish = () => {};

        vi.mocked(deleteTemplateSet).mockReturnValue(new Promise<void>((resolve) => {
            finish = resolve;
        }));
        vi.mocked(fetchTemplateSets).mockResolvedValue([sets[0]!]);
        const queryClient = createQueryClient();

        queryClient.setQueryData(templateSetKeys.list(), twoSets);

        const { result } = renderHook(() => ({ remove: useDeleteTemplateSet(), deleting: useDeletingTemplateSetIds() }), { wrapper: createWrapper(queryClient) });

        expect(result.current.deleting).toEqual([]);

        act(() => result.current.remove.mutate('s2'));
        await waitFor(() => expect(result.current.deleting).toEqual(['s2']));

        await act(async () => finish());
        await waitFor(() => expect(result.current.deleting).toEqual([]));
    });
});

describe('useImportTemplateSet', () => {
    afterEach(() => {
        vi.mocked(importTemplateSet).mockReset();
        vi.mocked(fetchTemplateSets).mockReset();
        useErrorNotificationStore.setState({ errors: [] });
    });

    const templateImport = { file: new File([''], 'Startseite.html'), fileName: 'Startseite.html', templates: ['Startseite.html'], shared: [], unassignable: [], unsupported: 0 };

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
        const imported: TemplateSet = { id: 'import-1', name: 'Nordlicht', status: 'reviewed', versionCount: 1, pageCount: 0, updatedAt: new Date('2026-12-14T12:00:00Z'), nodeId: 41 };

        vi.mocked(importTemplateSet).mockResolvedValue(imported);
        vi.mocked(fetchTemplateSets).mockResolvedValue([imported, ...sets]);
        const queryClient = createQueryClient();

        queryClient.setQueryData(templateSetKeys.list(), sets);

        const { result } = renderHook(() => useImportTemplateSet(), { wrapper: createWrapper(queryClient) });

        const templateImport = { file: new File([''], 'nordlicht-release.zip'), fileName: 'nordlicht-release.zip', templates: ['index.html'], shared: [], unassignable: [], unsupported: 0 };

        await act(() => result.current.mutateAsync({ name: 'Nordlicht', nodeId: 41, templateImport }));

        expect(importTemplateSet).toHaveBeenCalledWith('Nordlicht', 41, templateImport);
        expect(queryClient.getQueryData<TemplateSet[]>(templateSetKeys.list())?.map((set) => set.id)).toEqual(['import-1', 's1']);
        expect(queryClient.getQueryState(templateSetKeys.list())?.isInvalidated).toBe(true);
    });
});

describe('useSavedPageTypes', () => {
    afterEach(() => {
        vi.mocked(fetchSavedPageTypes).mockReset();
    });

    it('loads the saved page types of the revision under its key', async () => {
        vi.mocked(fetchSavedPageTypes).mockResolvedValue([{ pageType: 'home', templateId: 88 }]);
        const queryClient = createQueryClient();
        const { result } = renderHook(() => useSavedPageTypes('s1', 'r0002-aaaa'), { wrapper: createWrapper(queryClient) });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));

        expect(fetchSavedPageTypes).toHaveBeenCalledWith('s1', 'r0002-aaaa', expect.any(AbortSignal));
        expect(queryClient.getQueryData(templateSetKeys.saved('s1', 'r0002-aaaa'))).toEqual([{ pageType: 'home', templateId: 88 }]);
    });
});

describe('useSaveTemplateSet', () => {
    afterEach(() => {
        vi.mocked(saveTemplateSet).mockReset();
        vi.mocked(repairTemplateSetContentRepository).mockReset();
    });

    it('saves the open set, then repairs its content repository, and moves the set to the new revision, whose saved page types are what it created', async () => {
        vi.mocked(saveTemplateSet).mockResolvedValue({ revisionId: 'r0003-bbbb', saved: [{ pageType: 'home', templateId: 88 }] });
        vi.mocked(repairTemplateSetContentRepository).mockResolvedValue();
        const queryClient = createQueryClient();
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(queryClient) });

        await expect(act(() => result.current.mutateAsync(openSet))).resolves.toEqual({ revisionId: 'r0003-bbbb', saved: [{ pageType: 'home', templateId: 88 }], repairError: null });

        expect(saveTemplateSet).toHaveBeenCalledWith(openSet);
        expect(repairTemplateSetContentRepository).toHaveBeenCalledWith(openSet);
        expect(vi.mocked(repairTemplateSetContentRepository).mock.invocationCallOrder[0]).toBeGreaterThan(vi.mocked(saveTemplateSet).mock.invocationCallOrder[0]!);
        expect(queryClient.getQueryData(templateSetKeys.saved('s1', 'r0003-bbbb'))).toEqual([{ pageType: 'home', templateId: 88 }]);
        expect(queryClient.getQueryData(templateSetKeys.set('s1'))).toMatchObject({ currentRevision: 'r0003-bbbb', versionCount: openSet.versionCount + 1 });
    });

    it('stays pending until the repair is done', async () => {
        let finishRepair!: () => void;

        vi.mocked(saveTemplateSet).mockResolvedValue({ revisionId: 'r0003-bbbb', saved: [{ pageType: 'home', templateId: 88 }] });
        vi.mocked(repairTemplateSetContentRepository).mockReturnValue(new Promise((resolve) => {
            finishRepair = resolve;
        }));
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(createQueryClient()) });

        act(() => result.current.mutate(openSet));

        await waitFor(() => expect(repairTemplateSetContentRepository).toHaveBeenCalled());
        expect(result.current.isPending).toBe(true);
        act(() => finishRepair());
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
    });

    it('keeps the save when the repair fails, and resolves the repair\'s error', async () => {
        const failure = new Error('repair failed');

        vi.mocked(saveTemplateSet).mockResolvedValue({ revisionId: 'r0003-bbbb', saved: [{ pageType: 'home', templateId: 88 }] });
        vi.mocked(repairTemplateSetContentRepository).mockRejectedValue(failure);
        const queryClient = createQueryClient();
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(queryClient) });

        await expect(act(() => result.current.mutateAsync(openSet))).resolves.toEqual({ revisionId: 'r0003-bbbb', saved: [{ pageType: 'home', templateId: 88 }], repairError: failure });
        expect(queryClient.getQueryData(templateSetKeys.saved('s1', 'r0003-bbbb'))).toEqual([{ pageType: 'home', templateId: 88 }]);
    });

    it('repairs nothing when the save fails', async () => {
        vi.mocked(saveTemplateSet).mockRejectedValue(new Error('save failed'));
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(createQueryClient()) });

        await expect(act(() => result.current.mutateAsync(openSet))).rejects.toThrow('save failed');
        expect(repairTemplateSetContentRepository).not.toHaveBeenCalled();
    });
});

describe('usePublishTemplateSet', () => {
    afterEach(() => {
        vi.mocked(publishTemplateSet).mockReset();
    });

    it('publishes the open set and reads the CMS\'s renderings of its templates again', async () => {
        vi.mocked(publishTemplateSet).mockResolvedValue({ repairError: null });
        const queryClient = createQueryClient();
        const rendering = templateSetKeys.cmsDocument('s1', 'branches/s1/design/revisions/r0002-aaaa/variants/imported/pages/home.de.html', 88);

        queryClient.setQueryData(rendering, { nonce: 'n', html: '', files: [] });
        const { result } = renderHook(() => usePublishTemplateSet(), { wrapper: createWrapper(queryClient) });

        await expect(act(() => result.current.mutateAsync(openSet))).resolves.toEqual({ repairError: null });
        expect(publishTemplateSet).toHaveBeenCalledWith(openSet);
        expect(queryClient.getQueryState(rendering)?.isInvalidated).toBe(true);
    });
});



describe('useCheckTemplateSet', () => {
    afterEach(() => {
        vi.mocked(checkTemplateSet).mockReset();
    });

    it('checks the open set and keeps the outcome', async () => {
        vi.mocked(checkTemplateSet).mockResolvedValue({ passed: true });
        const { result } = renderHook(() => useCheckTemplateSet(), { wrapper: createWrapper(createQueryClient()) });

        await act(() => result.current.mutateAsync({ set: openSet }));

        expect(checkTemplateSet).toHaveBeenCalledWith(openSet, undefined);
        await waitFor(() => expect(result.current.data).toEqual({ passed: true }));
    });

    it('checks again with the acknowledged warnings', async () => {
        vi.mocked(checkTemplateSet).mockResolvedValue({ passed: true });
        const { result } = renderHook(() => useCheckTemplateSet(), { wrapper: createWrapper(createQueryClient()) });

        await act(() => result.current.mutateAsync({ set: openSet, acknowledge: ['design_create/chk-accessibility'] }));

        expect(checkTemplateSet).toHaveBeenCalledWith(openSet, ['design_create/chk-accessibility']);
    });
});
