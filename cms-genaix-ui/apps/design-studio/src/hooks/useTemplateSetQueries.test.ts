import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { createElement, Fragment } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createQueryClient } from '@shared/helper/queryClient/queryClient';
import { useErrorNotificationStore } from '@shared/store/useErrorNotificationStore';
import { createWrapper } from '@shared/test/renderWithProviders';

import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';
import {
    buildDecomposition,
    checkTemplateSet,
    cmsPreviewPage,
    deleteTemplateSet,
    fetchDecomposition,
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
    saveTagTypes,
    saveTemplateSet,
    type TemplateSet,
    TemplateSetNameTakenError,
} from '@/services/templateSetService/templateSetService';
import { useTagTypeStore } from '@/store/useTagTypeStore';

import { templateSetKeys, useCheckTemplateSet, useDeleteTemplateSet, useDeletingTemplateSetIds, useImportTemplateSet, usePublishTemplateSet, useSavedPageTypes, useSaveTemplateSet, useSavingTemplateSet, useSetTemplates, useTemplateDocument, useTemplateSet, useTemplateSets } from './useTemplateSetQueries';

// The service's requests replaced; its error class kept, as the hook tells it apart.
vi.mock('@/services/templateSetService/templateSetService', async (importOriginal) => ({
    TemplateSetNameTakenError: (await importOriginal<typeof import('@/services/templateSetService/templateSetService')>()).TemplateSetNameTakenError,
    fetchTemplateSets: vi.fn(),
    fetchTemplateSet: vi.fn(),
    fetchSetTemplates: vi.fn(),
    fetchTemplatePage: vi.fn(),
    fetchTemplateFile: vi.fn(),
    templateFile: (template: { files: Record<string, string> }) => Object.values(template.files)[0],
    deleteTemplateSet: vi.fn(),
    importTemplateSet: vi.fn(),
    fetchDecomposition: vi.fn(),
    fetchSavedPageTypes: vi.fn(),
    saveTemplateSet: vi.fn(),
    previewSavedTemplate: vi.fn(),
    repairTemplateSetContentRepository: vi.fn(),
    cmsPreviewPage: vi.fn(),
    publishTemplateSet: vi.fn(),
    checkTemplateSet: vi.fn(),
    saveTagTypes: vi.fn(),
    buildDecomposition: vi.fn(),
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

    it('keeps the templates of the revision before while another revision\'s of the set load', async () => {
        const templates = (revision: string) => [{ key: 'home', files: { de: `branches/s1/design/revisions/${revision}/variants/imported/pages/home.de.html` } }];
        let finish: (value: ReturnType<typeof templates>) => void = () => undefined;

        vi.mocked(fetchSetTemplates).mockResolvedValueOnce(templates('r0002-aaaa')).mockImplementationOnce(() => new Promise((resolve) => {
            finish = resolve;
        }));
        const { result, rerender } = renderHook(({ revision }) => useSetTemplates('s1', revision, 'imported'), { initialProps: { revision: 'r0002-aaaa' }, wrapper: createWrapper(createQueryClient()) });

        await waitFor(() => expect(result.current.data).toEqual(templates('r0002-aaaa')));
        rerender({ revision: 'r0003-cccc' });
        expect(result.current.data).toEqual(templates('r0002-aaaa'));

        await act(async () => finish(templates('r0003-cccc')));
        await waitFor(() => expect(result.current.data).toEqual(templates('r0003-cccc')));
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
        expect(previewSavedTemplate).toHaveBeenCalledWith(openSet, 'home', 88, undefined);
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

    it('renders the CMS\'s preview of a page once for every revision: a save\'s new revision reads it not again', async () => {
        const page = (revision: string) => `branches/s1/design/revisions/${revision}/variants/imported/pages/home.de.html`;

        vi.mocked(fetchTemplateSet).mockResolvedValue(openSet);
        vi.mocked(previewSavedTemplate).mockResolvedValue({ html: '<h1>CMS</h1>', portalImplementationId: 4, staticDir: 'static/design/s1' });
        vi.mocked(cmsPreviewPage).mockImplementation(({ html }) => ({ html, loadFile: vi.fn() }));
        const { result, rerender } = renderHook(({ path }) => useTemplateDocument('s1', path, { pageType: 'home', templateId: 88 }), {
            initialProps: { path: page('r0002-aaaa') },
            wrapper: createWrapper(createQueryClient()),
        });

        await waitFor(() => expect(result.current.data).toBeDefined());

        const shown = result.current.data;

        rerender({ path: page('r0003-cccc') });
        expect(result.current.data).toBe(shown);
        expect(previewSavedTemplate).toHaveBeenCalledTimes(1);
        vi.mocked(fetchTemplateSet).mockReset();
        vi.mocked(previewSavedTemplate).mockReset();
        vi.mocked(cmsPreviewPage).mockReset();
    });

    it('renders the CMS\'s preview again with the samples worked on when one changes, unsaved, keeping the page before meanwhile', async () => {
        const home = 'branches/s1/design/revisions/r0002-aaaa/variants/imported/pages/home.de.html';
        const tagType = {
            id: 'tt-1', name: 'Hero', kind: 'content' as const, reusable: false, confirmed: true, source: 'hand' as const,
            spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > section' }],
            parts: [{ id: 'p1', name: 'Heading', element: 'h1', editors: 'editable' as const, value: 'Before' }],
        };
        const changed = [{ ...tagType, parts: [{ ...tagType.parts[0]!, value: 'After' }] }];
        let finish: (value: { html: string; portalImplementationId: number; staticDir: string }) => void = () => undefined;

        vi.mocked(fetchTemplateSet).mockResolvedValue(openSet);
        vi.mocked(previewSavedTemplate)
            .mockResolvedValueOnce({ html: '<h1>Before</h1>', portalImplementationId: 4, staticDir: 'static/design/s1' })
            .mockImplementationOnce(() => new Promise((resolve) => {
                finish = resolve;
            }));
        vi.mocked(cmsPreviewPage).mockImplementation(({ html }) => ({ html, loadFile: vi.fn() }));
        useTagTypeStore.getState().load('s1', 'r0002-aaaa', [tagType]);
        const queryClient = createQueryClient();

        const { result } = renderHook(() => useTemplateDocument('s1', home, { pageType: 'home', templateId: 88 }), { wrapper: createWrapper(queryClient) });

        await waitFor(() => expect(result.current.data?.html).toContain('Before'));
        expect(previewSavedTemplate).toHaveBeenLastCalledWith(openSet, 'home', 88, [tagType]);

        // A change that is no sample renders nothing again.
        act(() => {
            useTagTypeStore.getState().change([{ ...tagType, confirmed: false }]);
        });
        expect(previewSavedTemplate).toHaveBeenCalledTimes(1);

        act(() => {
            useTagTypeStore.getState().change(changed);
        });
        await waitFor(() => expect(previewSavedTemplate).toHaveBeenCalledTimes(2));
        expect(previewSavedTemplate).toHaveBeenLastCalledWith(openSet, 'home', 88, changed);
        expect(result.current.data?.html).toContain('Before');

        await act(async () => finish({ html: '<h1>After</h1>', portalImplementationId: 4, staticDir: 'static/design/s1' }));
        await waitFor(() => expect(result.current.data?.html).toContain('After'));
        useTagTypeStore.getState().reset();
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
    // The Studio's first save of a set without tag types.
    const firstSave = { set: openSet, tagTypes: null, isFirstSave: true, build: false };
    const intro: TagType = {
        id: 'tt-1', name: 'Intro', kind: 'content', reusable: false, confirmed: true, source: 'hand',
        spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > h1' }], parts: [],
    };

    afterEach(() => {
        vi.mocked(saveTemplateSet).mockReset();
        vi.mocked(repairTemplateSetContentRepository).mockReset();
        vi.mocked(saveTagTypes).mockReset();
        vi.mocked(buildDecomposition).mockReset();
        vi.mocked(fetchTemplateSet).mockReset();
        vi.mocked(fetchSavedPageTypes).mockReset();
        vi.mocked(fetchDecomposition).mockReset();
        useTagTypeStore.getState().reset();
    });

    it('saves changed tag types as a new revision, then has GenAIx build it, and moves the set and the tag types to it', async () => {
        vi.mocked(saveTagTypes).mockResolvedValue('r0003-cccc');
        vi.mocked(buildDecomposition).mockResolvedValue();
        useTagTypeStore.getState().load('s1', 'r0002-aaaa', []);
        useTagTypeStore.getState().change([intro]);
        const tagTypes = useTagTypeStore.getState().tagTypes;
        const queryClient = createQueryClient();
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(queryClient) });

        await expect(act(() => result.current.mutateAsync({ set: openSet, tagTypes, isFirstSave: false, build: true })))
            .resolves.toEqual({ revisionId: 'r0003-cccc', saved: null, repairError: null, buildError: null });

        expect(saveTagTypes).toHaveBeenCalledExactlyOnceWith(openSet, tagTypes);
        expect(buildDecomposition).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 's1', currentRevision: 'r0003-cccc' }), 'r0003-cccc', expect.any(Function));
        expect(saveTemplateSet).not.toHaveBeenCalled();
        expect(useTagTypeStore.getState()).toMatchObject({ revisionId: 'r0003-cccc', savedTagTypes: tagTypes });
        expect(queryClient.getQueryData(templateSetKeys.set('s1'))).toMatchObject({ currentRevision: 'r0003-cccc', versionCount: openSet.versionCount + 1 });
    });

    it('is saving until the revision GenAIx wrote with its build is loaded, so that nothing is edited before it replaces the tag types', async () => {
        const built = { revision_id: 'r0004-dddd', page_types: [], tag_types: [intro] };
        const pageTypes = [{ pageType: 'home', templateId: 88 }];
        let load!: () => void;

        vi.mocked(saveTagTypes).mockResolvedValue('r0003-cccc');
        vi.mocked(buildDecomposition).mockResolvedValue();
        vi.mocked(fetchTemplateSet).mockResolvedValue({ ...openSet, currentRevision: 'r0004-dddd' });
        vi.mocked(fetchSavedPageTypes).mockResolvedValue(pageTypes);
        vi.mocked(fetchDecomposition).mockImplementation(() => new Promise((resolve) => {
            load = () => resolve(built);
        }));
        const queryClient = createQueryClient();
        const { result } = renderHook(() => ({ save: useSaveTemplateSet(), saving: useSavingTemplateSet('s1'), other: useSavingTemplateSet('s2') }), { wrapper: createWrapper(queryClient) });

        expect(result.current.saving).toBeUndefined();
        act(() => result.current.save.mutate({ set: openSet, tagTypes: [intro], isFirstSave: false, build: true }));

        await waitFor(() => expect(fetchDecomposition).toHaveBeenCalledWith('s1', 'r0004-dddd', expect.any(AbortSignal)));
        expect(result.current).toMatchObject({ save: { isPending: true }, saving: { build: true } });
        expect(result.current.other).toBeUndefined();

        await act(async () => load());
        await waitFor(() => expect(result.current.save.isSuccess).toBe(true));
        expect(result.current.saving).toBeUndefined();
        expect(queryClient.getQueryData(templateSetKeys.decomposition('s1', 'r0004-dddd', 'imported'))).toEqual(built);
        expect(queryClient.getQueryData(templateSetKeys.saved('s1', 'r0004-dddd'))).toEqual(pageTypes);
        // GenAIx's record has nothing of the tag type.
        expect(result.current.save.data?.missing).toEqual([intro.name]);
    });

    it('loads what GenAIx built with its areas named by the Studio\'s paths before the save ends', async () => {
        const proposed = { ...intro, source: 'ai' as const, spots: [{ region_id: 'rg-1', page_type: 'home', selector: '.intro' }], parts: [{ id: 'p1', name: 'Title', element: '.intro h1', editors: 'editable' as const }] };

        vi.mocked(buildDecomposition).mockResolvedValue();
        vi.mocked(fetchTemplateSet).mockResolvedValue({ ...openSet, currentRevision: 'r0004-dddd' });
        vi.mocked(fetchSavedPageTypes).mockResolvedValue([]);
        vi.mocked(fetchDecomposition).mockResolvedValue({ revision_id: 'r0004-dddd', page_types: [], tag_types: [proposed] });
        vi.mocked(fetchSetTemplates).mockResolvedValue([{ key: 'home', files: { en: 'pages/home.en.html' } }]);
        vi.mocked(fetchTemplatePage).mockResolvedValue('<body><main><div class="intro"><h1>Hello</h1></div></main></body>');
        const queryClient = createQueryClient();
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(queryClient) });

        await act(() => result.current.mutateAsync({ set: openSet, tagTypes: null, isFirstSave: false, build: true }));

        expect(queryClient.getQueryData(templateSetKeys.decomposition('s1', 'r0004-dddd', 'imported'))).toMatchObject({
            tag_types: [{ spots: [{ selector: 'body > main > div' }], parts: [{ element: 'h1' }] }],
        });
        vi.mocked(fetchSetTemplates).mockReset();
        vi.mocked(fetchTemplatePage).mockReset();
    });

    it('is sending until GenAIx has taken the build, though pending until it is built', async () => {
        let take!: () => void;
        let finish!: () => void;
        let save!: (revisionId: string) => void;

        vi.mocked(saveTagTypes).mockImplementation(() => new Promise((resolve) => {
            save = resolve;
        }));
        vi.mocked(buildDecomposition).mockImplementation((_set, _revisionId, onSent) => new Promise((resolve) => {
            take = () => onSent?.();
            finish = () => resolve();
        }));
        useTagTypeStore.getState().load('s1', 'r0002-aaaa', []);
        useTagTypeStore.getState().change([intro]);
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(createQueryClient()) });

        expect(result.current.isSending).toBe(false);
        act(() => result.current.mutate({ set: openSet, tagTypes: useTagTypeStore.getState().tagTypes, isFirstSave: false, build: true }));
        await waitFor(() => expect(saveTagTypes).toHaveBeenCalled());
        expect(result.current.isSending).toBe(true);

        await act(async () => save('r0003-cccc'));
        await waitFor(() => expect(buildDecomposition).toHaveBeenCalled());
        expect(result.current.isSending).toBe(true);

        act(() => take());
        expect(result.current).toMatchObject({ isSending: false, isPending: true });

        await act(async () => finish());
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.isSending).toBe(false);
    });

    it('is sending to the end of a save GenAIx builds nothing of', async () => {
        let save!: (revisionId: string) => void;

        vi.mocked(saveTagTypes).mockImplementation(() => new Promise((resolve) => {
            save = resolve;
        }));
        useTagTypeStore.getState().load('s1', 'r0002-aaaa', []);
        useTagTypeStore.getState().change([intro]);
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(createQueryClient()) });

        act(() => result.current.mutate({ set: openSet, tagTypes: useTagTypeStore.getState().tagTypes, isFirstSave: false, build: false }));
        await waitFor(() => expect(result.current.isSending).toBe(true));

        await act(async () => save('r0003-cccc'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.isSending).toBe(false);
    });

    it('saves the tag types first, then the set into the CMS on their revision, then has GenAIx build the first save\'s revision', async () => {
        vi.mocked(saveTagTypes).mockResolvedValue('r0003-cccc');
        vi.mocked(saveTemplateSet).mockResolvedValue({ revisionId: 'r0004-dddd', saved: [{ pageType: 'home', templateId: 88 }] });
        vi.mocked(repairTemplateSetContentRepository).mockResolvedValue();
        vi.mocked(buildDecomposition).mockResolvedValue();
        useTagTypeStore.getState().load('s1', 'r0002-aaaa', []);
        useTagTypeStore.getState().change([intro]);
        const tagTypes = useTagTypeStore.getState().tagTypes;
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(createQueryClient()) });

        await expect(act(() => result.current.mutateAsync({ set: openSet, tagTypes, isFirstSave: true, build: true })))
            .resolves.toEqual({ revisionId: 'r0004-dddd', saved: [{ pageType: 'home', templateId: 88 }], repairError: null, buildError: null });

        expect(saveTemplateSet).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ currentRevision: 'r0003-cccc' }));
        expect(buildDecomposition).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ currentRevision: 'r0004-dddd' }), 'r0004-dddd', expect.any(Function));
        expect(vi.mocked(saveTagTypes).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(saveTemplateSet).mock.invocationCallOrder[0]!);
        expect(vi.mocked(repairTemplateSetContentRepository).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(buildDecomposition).mock.invocationCallOrder[0]!);
        expect(useTagTypeStore.getState()).toMatchObject({ revisionId: 'r0004-dddd', savedTagTypes: tagTypes });
    });

    it('renders the CMS\'s preview again after a save that wrote to the CMS, not after one of unbuilt tag types', async () => {
        vi.mocked(saveTagTypes).mockResolvedValue('r0003-cccc');
        vi.mocked(buildDecomposition).mockResolvedValue();
        useTagTypeStore.getState().load('s1', 'r0002-aaaa', []);
        const queryClient = createQueryClient();
        const rendering = templateSetKeys.cmsDocument('s1', 'branches/s1/design/revisions/r0002-aaaa/variants/imported/pages/home.de.html', 88);
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(queryClient) });

        queryClient.setQueryData(rendering, { html: '<h1>CMS</h1>' });
        await act(() => result.current.mutateAsync({ set: openSet, tagTypes: [intro], isFirstSave: false, build: false }));
        expect(queryClient.getQueryState(rendering)?.isInvalidated).toBe(false);

        await act(() => result.current.mutateAsync({ set: { ...openSet, currentRevision: 'r0003-cccc' }, tagTypes: [intro], isFirstSave: false, build: true }));
        expect(queryClient.getQueryState(rendering)?.isInvalidated).toBe(true);
    });

    it('leaves the tag types of another set opened while it saved alone', async () => {
        const other: TagType = { ...intro, id: 'tt-9', name: 'Other' };
        let finish: (revisionId: string) => void = () => undefined;

        vi.mocked(saveTagTypes).mockImplementation(() => new Promise((resolve) => {
            finish = resolve;
        }));
        vi.mocked(saveTemplateSet).mockResolvedValue({ revisionId: 'r0004-dddd', saved: [{ pageType: 'home', templateId: 88 }] });
        vi.mocked(repairTemplateSetContentRepository).mockResolvedValue();
        useTagTypeStore.getState().load('s1', 'r0002-aaaa', []);
        useTagTypeStore.getState().change([intro]);
        const tagTypes = useTagTypeStore.getState().tagTypes;
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(createQueryClient()) });
        const saving = result.current.mutateAsync({ set: openSet, tagTypes, isFirstSave: true, build: false });

        // The set is left and another one opened before the save ends.
        await waitFor(() => expect(saveTagTypes).toHaveBeenCalled());
        useTagTypeStore.getState().reset();
        useTagTypeStore.getState().load('s2', 'r0007-eeee', [other]);
        await act(async () => {
            finish('r0003-cccc');
            await saving;
        });

        expect(useTagTypeStore.getState()).toMatchObject({ setId: 's2', revisionId: 'r0007-eeee', tagTypes: [other], savedTagTypes: [other] });
    });

    it('keeps what it saved when GenAIx does not build it, and resolves the build\'s error', async () => {
        const failure = new Error('run failed');

        vi.mocked(saveTagTypes).mockResolvedValue('r0003-cccc');
        vi.mocked(buildDecomposition).mockRejectedValue(failure);
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(createQueryClient()) });

        await expect(act(() => result.current.mutateAsync({ set: openSet, tagTypes: [intro], isFirstSave: false, build: true })))
            .resolves.toEqual({ revisionId: 'r0003-cccc', saved: null, repairError: null, buildError: failure });
        expect(useTagTypeStore.getState().revisionId).toBe('r0003-cccc');
    });

    it('only has GenAIx build the open revision when nothing else is to be saved', async () => {
        vi.mocked(buildDecomposition).mockResolvedValue();
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(createQueryClient()) });

        await expect(act(() => result.current.mutateAsync({ set: openSet, tagTypes: null, isFirstSave: false, build: true })))
            .resolves.toEqual({ revisionId: 'r0002-aaaa', saved: null, repairError: null, buildError: null });
        expect(buildDecomposition).toHaveBeenCalledExactlyOnceWith(openSet, 'r0002-aaaa', expect.any(Function));
        expect(saveTagTypes).not.toHaveBeenCalled();
        expect(saveTemplateSet).not.toHaveBeenCalled();
    });

    it('keeps the tag types saved when the first save after them fails', async () => {
        vi.mocked(saveTagTypes).mockResolvedValue('r0003-cccc');
        vi.mocked(saveTemplateSet).mockRejectedValue(new Error('save failed'));
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(createQueryClient()) });

        await expect(act(() => result.current.mutateAsync({ set: openSet, tagTypes: [intro], isFirstSave: true, build: true }))).rejects.toThrow('save failed');
        expect(useTagTypeStore.getState().revisionId).toBe('r0003-cccc');
        expect(buildDecomposition).not.toHaveBeenCalled();
    });

    it('saves the open set, then repairs its content repository, and moves the set to the new revision, whose saved page types are what it created', async () => {
        vi.mocked(saveTemplateSet).mockResolvedValue({ revisionId: 'r0003-bbbb', saved: [{ pageType: 'home', templateId: 88 }] });
        vi.mocked(repairTemplateSetContentRepository).mockResolvedValue();
        const queryClient = createQueryClient();
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(queryClient) });

        await expect(act(() => result.current.mutateAsync(firstSave))).resolves.toEqual({ revisionId: 'r0003-bbbb', saved: [{ pageType: 'home', templateId: 88 }], repairError: null, buildError: null });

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

        act(() => result.current.mutate(firstSave));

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

        await expect(act(() => result.current.mutateAsync(firstSave))).resolves.toEqual({ revisionId: 'r0003-bbbb', saved: [{ pageType: 'home', templateId: 88 }], repairError: failure, buildError: null });
        expect(queryClient.getQueryData(templateSetKeys.saved('s1', 'r0003-bbbb'))).toEqual([{ pageType: 'home', templateId: 88 }]);
    });

    it('repairs nothing when the save fails', async () => {
        vi.mocked(saveTemplateSet).mockRejectedValue(new Error('save failed'));
        const { result } = renderHook(() => useSaveTemplateSet(), { wrapper: createWrapper(createQueryClient()) });

        await expect(act(() => result.current.mutateAsync(firstSave))).rejects.toThrow('save failed');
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
