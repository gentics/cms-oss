import { type QueryClient, useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useToast } from '@shared/components/ui/use-toast';
import { errorMessageKey } from '@shared/helper/errorMapper/errorMapper';
import { useErrorNotificationStore } from '@shared/store/useErrorNotificationStore';

import { buildTemplateDocument, pageInAnyRevision, type TemplateDocument } from '@/helper/designPage/designPage';
import { hasForeignSelectors, mapGenaixSelectors } from '@/helper/mapGenaixSelectors/mapGenaixSelectors';
import { sampleKey } from '@/helper/previewTags/previewTags';
import { missingInTemplates } from '@/helper/tagTypeSettings/tagTypeSettings';
import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';
import type { TemplateImport } from '@/helper/templateImport/templateImport';
import {
    buildDecomposition,
    checkTemplateSet,
    cmsPreviewPage,
    deleteTemplateSet,
    type DesignTemplate,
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
    type SavedPageType,
    saveTagTypes,
    saveTemplateSet,
    templateFile,
    type TemplateSet,
    TemplateSetNameTakenError,
} from '@/services/templateSetService/templateSetService';
import { useTagTypeStore } from '@/store/useTagTypeStore';

/** Query keys of the template sets. */
export const templateSetKeys = {
    all: ['template-sets'] as const,
    list: () => ['template-sets', 'list'] as const,
    /** One set, by its id (the id of its CMS branch). */
    set: (id: string) => ['template-sets', 'set', id] as const,
    /** The templates of a variant in a revision of a set; `null`: a set without a variant. */
    templates: (id: string, revisionId: string, variant: string | null) => ['template-sets', 'set', id, 'templates', revisionId, variant] as const,
    /** A page file of a set, ready for the frame with its files (`buildTemplateDocument`). */
    document: (id: string, path: string) => ['template-sets', 'set', id, 'document', path] as const,
    /** The CMS's rendering of a set's saved templates, for the frame (`cmsDocument`). */
    cmsDocuments: (id: string) => ['template-sets', 'set', id, 'cms-document'] as const,
    /**
     * The CMS's rendering of the saved template `templateId` with the files of the page file `path`, in whatever
     * revision (`pageInAnyRevision`: what the CMS renders does not change with a revision of the design files; it is
     * read again after a save that changes it, `useSaveTemplateSet`), showing the samples `samples` (`sampleKey`;
     * `null`: those of the set's current revision).
     */
    cmsDocument: (id: string, path: string, templateId: number, samples: string | null = null) => ['template-sets', 'set', id, 'cms-document', templateId, pageInAnyRevision(path), samples] as const,
    /** Any file of a set, e.g. a page's stylesheet or image. */
    file: (id: string, path: string) => ['template-sets', 'set', id, 'file', path] as const,
    /** The page types of a revision of a set that its first save gave a CMS template (`fetchSavedPageTypes`). */
    saved: (id: string, revisionId: string) => ['template-sets', 'set', id, 'saved', revisionId] as const,
    /** The `decomposition.json` of a revision of a set, read with the pages of a variant (`useDecomposition`). */
    decomposition: (id: string, revisionId: string, variant: string | null) => ['template-sets', 'set', id, 'decomposition', revisionId, variant] as const,
    /** The mutation that deletes a set (`useDeleteTemplateSet`), for the deletes under way (`useDeletingTemplateSetIds`). */
    deleteSet: () => ['template-sets', 'delete'] as const,
    /** The mutation that saves a set (`useSaveTemplateSet`), for the save under way (`useSavingTemplateSet`). */
    saveSet: () => ['template-sets', 'save'] as const,
};

/** The template sets of the user (`fetchTemplateSets`); a notification once loading them has failed for good. */
export function useTemplateSets() {
    return useQuery({
        queryKey: templateSetKeys.list(),
        queryFn: ({ signal }) => fetchTemplateSets(signal),
        meta: { errorMessageKey: 'studio.templateSets.loadFailed' },
    });
}

/**
 * The template set `id` (`fetchTemplateSet`): `null` if there is no such set. A notification once loading it has
 * failed for good.
 */
export function useTemplateSet(id: string) {
    return useQuery({
        queryKey: templateSetKeys.set(id),
        queryFn: ({ signal }) => fetchTemplateSet(id, signal),
        meta: { errorMessageKey: 'studio.set.loadFailed' },
    });
}

/**
 * The templates of the variant `variant` in the revision `revisionId` of the set `id` (`fetchSetTemplates`); none,
 * without a request, for a set without a variant (`null`). A notification once loading them has failed for good.
 */
export function useSetTemplates(id: string, revisionId: string, variant: string | null) {
    return useQuery({
        queryKey: templateSetKeys.templates(id, revisionId, variant),
        // A save moves the set to a new revision: its templates before stay until the new one's are read, so the canvas
        // keeps the open template instead of showing the overview meanwhile.
        placeholderData: (previous: DesignTemplate[] | undefined, previousQuery) => previousQuery?.queryKey[2] === id && previousQuery.queryKey[5] === variant ? previous : undefined,
        queryFn: ({ signal }) => (variant === null ? [] : fetchSetTemplates(id, revisionId, variant, signal)),
        meta: { errorMessageKey: 'studio.canvas.loadFailed' },
    });
}

// Whether the query `key` is a page (`document`, `cmsDocument`) of the set `id` that shows the page file `path`, in
// whatever revision.
function isSamePage(key: readonly unknown[], id: string, path: string) {
    const page = key[3] === 'document' ? key[4] : key[3] === 'cms-document' ? key[5] : null;

    return key[2] === id && typeof page === 'string' && pageInAnyRevision(page) === pageInAnyRevision(path);
}

/**
 * The page file `path` of the set `id` with the files it refers to, ready for `TemplateFrame` (`fetchTemplatePage`,
 * `buildTemplateDocument`). Each file is a query of its own (`fetchTemplateFile`), so pages that share a stylesheet
 * load it once. A revision's files never change, so nothing is read again while cached. A notification once loading
 * the page has failed for good; a file that fails is left out (`buildTemplateDocument`).
 *
 * With `cmsTemplate`, the page type's CMS template the set's first save created, the page is the CMS's rendering of an
 * unsaved page with it instead (`previewSavedTemplate`, `cmsPreviewPage`), its files those of the portal implementation
 * in the set's branch. It is read again after the next save (`useSaveTemplateSet`), and whenever a sample of the
 * tag types worked on changes (`sampleKey`, decided 2026-12-22): it shows them unsaved, and the page before stays
 * until the new one is rendered.
 */
export function useTemplateDocument(id: string, path: string, cmsTemplate?: SavedPageType) {
    const queryClient = useQueryClient();
    // The samples of the open set's tag types; `null` for another set, whose preview shows its current revision's.
    const samples = useTagTypeStore((state) => cmsTemplate && state.setId === id ? sampleKey(state.tagTypes) : null);

    return useQuery({
        queryKey: cmsTemplate ? templateSetKeys.cmsDocument(id, path, cmsTemplate.templateId, samples) : templateSetKeys.document(id, path),
        // While the same page loads again (other samples, another revision, the CMS's rendering after the first save),
        // the page before stays.
        placeholderData: (previous: TemplateDocument | undefined, previousQuery) => previousQuery && isSamePage(previousQuery.queryKey, id, path) ? previous : undefined,
        queryFn: async ({ signal }) => {
            if (cmsTemplate) {
                const set = await queryClient.fetchQuery({ queryKey: templateSetKeys.set(id), queryFn: ({ signal: setSignal }) => fetchTemplateSet(id, setSignal) });

                if (!set) {
                    throw new Error(`Design Studio: the template set ${id} does not exist.`);
                }

                const store = useTagTypeStore.getState();
                const tagTypes = samples !== null && store.setId === id ? store.tagTypes : undefined;
                const { html, loadFile } = cmsPreviewPage(await previewSavedTemplate(set, cmsTemplate.pageType, cmsTemplate.templateId, tagTypes), set, path);

                return buildTemplateDocument(html, path, loadFile);
            }

            return buildTemplateDocument(await fetchTemplatePage(path, signal), path, (file) => queryClient.fetchQuery({
                queryKey: templateSetKeys.file(id, file),
                queryFn: ({ signal: fileSignal }) => fetchTemplateFile(file, fileSignal),
                staleTime: Infinity,
            }));
        },
        staleTime: Infinity,
        meta: { errorMessageKey: 'studio.canvas.loadFailed' },
    });
}

/**
 * Deletes a template set (`deleteTemplateSet`, the set's id as the variable). Once deleted, the set leaves the cached
 * list at once and the list is read again, and a toast says "Set “X” deleted"; a notification if deleting fails. Both
 * come from the mutation itself, so each delete gets its own, also when several run at once or the page that started
 * it is gone (callbacks passed to `mutate` are only called for the last call of a mounted component).
 */
export function useDeleteTemplateSet() {
    const queryClient = useQueryClient();
    const toast = useToast();
    const { t } = useTranslation();

    return useMutation({
        mutationKey: templateSetKeys.deleteSet(),
        mutationFn: (id: string) => deleteTemplateSet(id),
        onSuccess: (_result, id) => {
            // Its name, read before it leaves the list.
            const name = queryClient.getQueryData<TemplateSet[]>(templateSetKeys.list())?.find((set) => set.id === id)?.name ?? '';

            toast.add({ title: t('studio.templateSets.deleted', { name }), type: 'success' });
            queryClient.setQueryData<TemplateSet[]>(templateSetKeys.list(), (sets) => sets?.filter((set) => set.id !== id));
            void queryClient.invalidateQueries({ queryKey: templateSetKeys.list() });
        },
        onError: (error) => {
            useErrorNotificationStore.getState().addError({ messageKey: 'studio.templateSets.deleteFailed', detailKey: errorMessageKey(error) });
        },
    });
}

/** The ids of the sets being deleted (`useDeleteTemplateSet`, still pending), e.g. for the overview's loading cards. */
export function useDeletingTemplateSetIds() {
    return useMutationState({
        filters: { mutationKey: templateSetKeys.deleteSet(), status: 'pending' },
        // The only mutation with this key is `useDeleteTemplateSet`'s, whose variable is the set's id.
        select: (mutation) => mutation.state.variables as string,
    });
}

/**
 * Creates a template set from an import (`importTemplateSet`, variables: the set's name, its CMS node and what the
 * file holds). The new set goes to the top of the cached list at once, and the list is read again. A notification if
 * it fails, unless the name is taken (`TemplateSetNameTakenError`), which the dialog shows at the name.
 */
export function useImportTemplateSet() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ name, nodeId, templateImport }: { name: string; nodeId: number; templateImport: TemplateImport }) => importTemplateSet(name, nodeId, templateImport),
        onSuccess: (set) => {
            queryClient.setQueryData<TemplateSet[]>(templateSetKeys.list(), (sets) => [set, ...sets ?? []]);
            void queryClient.invalidateQueries({ queryKey: templateSetKeys.list() });
        },
        onError: (error) => {
            if (!(error instanceof TemplateSetNameTakenError)) {
                useErrorNotificationStore.getState().addError({ messageKey: 'studio.templateSets.importFailed', detailKey: errorMessageKey(error) });
            }
        },
    });
}

/**
 * The page types of the revision `revisionId` of the set `id` that have a CMS template (`fetchSavedPageTypes`): none
 * until the set's first save. A notification once loading them has failed for good.
 */
export function useSavedPageTypes(id: string, revisionId: string) {
    return useQuery({
        queryKey: templateSetKeys.saved(id, revisionId),
        queryFn: ({ signal }) => fetchSavedPageTypes(id, revisionId, signal),
        meta: { errorMessageKey: 'studio.save.loadFailed' },
    });
}

/** What `useSaveTemplateSet` saves. */
export interface SaveTemplateSetVariables {
    /** The set as opened, at the revision the tag types were loaded from or last saved to. */
    set: OpenTemplateSet;
    /** The changed tag types, saved first as a new revision (`saveTagTypes`); `null`: none changed. */
    tagTypes: TagType[] | null;
    /** The set is not in the CMS yet: the Studio's first save follows (`saveTemplateSet`), then the repair. */
    isFirstSave: boolean;
    /** GenAIx builds the revision saved last (`buildDecomposition`): its tag types changed, or were not built yet. */
    build: boolean;
}

/** What `useSaveTemplateSet` saved. */
export interface SaveTemplateSetResult {
    /** The set's current revision afterwards. */
    revisionId: string;
    /** The page types the first save created a CMS template for; `null` without a first save. */
    saved: SavedPageType[] | null;
    /** Why the repair after the first save failed; `null` if it did not, or there was none. */
    repairError: unknown;
    /** Why GenAIx did not build the revision; `null` if it did, or was not asked. */
    buildError: unknown;
    /**
     * The names of the tag types that are not in the templates though the build completed (`missingInTemplates`);
     * `undefined` if GenAIx was not asked, or its record of the build could not be read.
     */
    missing?: string[];
}

/**
 * Saves the open set, as the one "Save" does (decided with ioflair 2026-12-21; `10-design-studio.md` §2.1), each step
 * only where needed and on the revision the one before wrote; pending until all are done:
 *
 * 1. The changed tag types as a new revision (`saveTagTypes`); the tag types are saved from then on (`useTagTypeStore`).
 * 2. The Studio's first save (`saveTemplateSet`), then the repair of the node's content repository
 *    (`repairTemplateSetContentRepository`), so that the portal has what it wrote.
 * 3. GenAIx builds the revision in the branch (`buildDecomposition`) and records what it built as one more revision
 *    (`12-design-studio-files.md` §3), which is loaded before the save ends (`loadBuiltRevision`).
 *
 * What the steps wrote stays when a later one fails: a failed repair or build does not undo the save, it resolves as
 * `repairError` or `buildError`; a failed first save is thrown (a `TemplateSetSaveError` names what is missing, a
 * `TemplateSetConflictError` that another writer moved the set on, so does a `TemplateSetChangedError` from step 1).
 * Afterwards the set and the list are read again, and so are the CMS's renderings of its templates.
 *
 * `isSending`: the save still has to send something itself, and would be cut off if the page were left: from the start
 * until GenAIx has taken the build (step 3), or to the end without one. While GenAIx builds, the Studio only reads.
 */
export function useSaveTemplateSet() {
    const queryClient = useQueryClient();
    const [isHandedOver, setHandedOver] = useState(false);

    const mutation = useMutation({
        mutationKey: templateSetKeys.saveSet(),
        onMutate: () => setHandedOver(false),
        mutationFn: async ({ set, tagTypes, isFirstSave, build }: SaveTemplateSetVariables): Promise<SaveTemplateSetResult> => {
            let current = set;
            let saved: SavedPageType[] | null = null;
            let repairError: unknown = null;
            let buildError: unknown = null;
            let missing: string[] | undefined;
            const moveTo = (revisionId: string) => {
                current = { ...current, currentRevision: revisionId, versionCount: current.versionCount + 1, updatedAt: new Date() };
                queryClient.setQueryData(templateSetKeys.set(set.id), current);
            };

            // The tag types worked on are this set's, unless another set was opened meanwhile, whose must stay as they are.
            const isOpen = () => [null, set.id].includes(useTagTypeStore.getState().setId);

            if (tagTypes) {
                const revisionId = await saveTagTypes(current, tagTypes);

                if (isOpen()) {
                    useTagTypeStore.getState().saved(revisionId, tagTypes);
                }
                moveTo(revisionId);
            }

            if (isFirstSave) {
                const result = await saveTemplateSet(current);

                repairError = await repairTemplateSetContentRepository(current).then(() => null, (error: unknown) => error);
                saved = result.saved;
                queryClient.setQueryData(templateSetKeys.saved(set.id, result.revisionId), saved);

                // The first save copies the tag types into its revision unchanged.
                if (isOpen() && useTagTypeStore.getState().revisionId === current.currentRevision) {
                    useTagTypeStore.getState().saved(result.revisionId, useTagTypeStore.getState().savedTagTypes);
                }

                moveTo(result.revisionId);
            }

            if (build) {
                buildError = await buildDecomposition(current, current.currentRevision, () => setHandedOver(true)).then(() => null, (error: unknown) => error);

                if (!buildError) {
                    missing = await loadBuiltRevision(queryClient, set.id, current.currentRevision);
                }
            }

            return { revisionId: current.currentRevision, saved, repairError, buildError, missing };
        },
        onSettled: (_result, _error, { set, isFirstSave, build }) => {
            void queryClient.invalidateQueries({ queryKey: templateSetKeys.set(set.id), exact: true });
            void queryClient.invalidateQueries({ queryKey: templateSetKeys.list() });

            // Only what wrote to the CMS changes its rendering; a save of tag types alone, unbuilt, does not.
            if (isFirstSave || build) {
                void queryClient.invalidateQueries({ queryKey: templateSetKeys.cmsDocuments(set.id) });
            }
        },
    });

    return { ...mutation, isSending: mutation.isPending && !isHandedOver };
}

// Loads the revision GenAIx wrote with its build of `builtRevision`, as the canvas reads it, while nothing can be edited yet: it replaces
// the tag types worked on, so a change made before it arrives would be lost. What cannot be loaded does not fail the
// save; the canvas's own queries read it again and say so. Resolves the names of the tag types missing in the templates
// (`SaveTemplateSetResult.missing`).
async function loadBuiltRevision(queryClient: QueryClient, id: string, builtRevision: string): Promise<string[] | undefined> {
    try {
        const set = await queryClient.fetchQuery({ queryKey: templateSetKeys.set(id), queryFn: ({ signal }) => fetchTemplateSet(id, signal), retry: false });

        if (set) {
            const { currentRevision } = set;

            const [decomposition] = await Promise.all([
                queryClient.fetchQuery({ queryKey: templateSetKeys.decomposition(id, currentRevision, set.variant), queryFn: ({ signal }) => loadDecomposition(id, currentRevision, set.variant, signal), staleTime: Infinity, retry: false }),
                queryClient.fetchQuery({ queryKey: templateSetKeys.saved(id, currentRevision), queryFn: ({ signal }) => fetchSavedPageTypes(id, currentRevision, signal), staleTime: Infinity, retry: false }),
            ]);

            if (currentRevision !== builtRevision) {
                return missingInTemplates(decomposition.tag_types).map((tagType) => tagType.name);
            }

            console.warn('Design Studio: GenAIx wrote no revision with what it built.');
        }
    } catch (error) {
        console.warn('Design Studio: the revision GenAIx built could not be loaded.', error);
    }

    return undefined;
}

/**
 * What is being saved of the set `id` (`useSaveTemplateSet`), `undefined` when nothing is: also after its page was left
 * and opened again while GenAIx still builds. Until it is done, the set must not be edited.
 */
export function useSavingTemplateSet(id: string): SaveTemplateSetVariables | undefined {
    return useMutationState({
        filters: { mutationKey: templateSetKeys.saveSet(), status: 'pending' },
        // The only mutation with this key is `useSaveTemplateSet`'s.
        select: (mutation) => mutation.state.variables as SaveTemplateSetVariables,
    }).findLast(({ set }) => set.id === id);
}

/**
 * Checks the open set before publishing (`checkTemplateSet`): GenAIx's checks on the design plan's `release`, with
 * `acknowledge` the ids of the warnings the user has acknowledged. The caller keeps the outcome. Never retried: each
 * call runs every check again.
 */
export function useCheckTemplateSet() {
    return useMutation({ mutationFn: ({ set, acknowledge }: { set: OpenTemplateSet; acknowledge?: string[] }) => checkTemplateSet(set, acknowledge) });
}

/**
 * Publishes the open set (`publishTemplateSet`, the set as the variable): merges its branch,
 * then repairs the content repository. Afterwards the CMS's renderings of its templates are read again.
 */
export function usePublishTemplateSet() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (set: OpenTemplateSet) => publishTemplateSet(set),
        onSuccess: (_result, set) => {
            void queryClient.invalidateQueries({ queryKey: templateSetKeys.cmsDocuments(set.id) });
        },
    });
}

// The decomposition of a revision (`fetchDecomposition`), its areas and parts named by the Studio's paths: what others
// named, as GenAIx does, is looked up in the revision's pages (`mapGenaixSelectors`), which are read for that only. A page's
// first language is read, as its translations are built alike.
async function loadDecomposition(id: string, revisionId: string, variant: string | null, signal: AbortSignal) {
    const decomposition = await fetchDecomposition(id, revisionId, signal);

    if (variant === null || !hasForeignSelectors(decomposition.tag_types)) {
        return decomposition;
    }

    const templates = await fetchSetTemplates(id, revisionId, variant, signal);
    const pages = await Promise.all(templates.map(async (template) => [template.key, await fetchTemplatePage(templateFile(template, ''), signal)] as const));

    return { ...decomposition, tag_types: mapGenaixSelectors(decomposition.tag_types, Object.fromEntries(pages)) };
}

/**
 * The decomposition of the revision `revisionId` of the set `id`, whose variant is `variant` (`loadDecomposition`);
 * none, without a request, for a set without a variant (`null`). A revision never changes, so it is not read again
 * while cached. A notification once loading it has failed for good.
 */
export function useDecomposition(id: string, revisionId: string, variant: string | null) {
    return useQuery({
        queryKey: templateSetKeys.decomposition(id, revisionId, variant),
        queryFn: ({ signal }) => loadDecomposition(id, revisionId, variant, signal),
        enabled: variant !== null,
        staleTime: Infinity,
        meta: { errorMessageKey: 'studio.tagTypes.loadFailed' },
    });
}
