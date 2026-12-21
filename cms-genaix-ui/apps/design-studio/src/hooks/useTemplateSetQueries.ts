import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { useToast } from '@shared/components/ui/use-toast';
import { errorMessageKey } from '@shared/helper/errorMapper/errorMapper';
import { useErrorNotificationStore } from '@shared/store/useErrorNotificationStore';

import { buildTemplateDocument } from '@/helper/designPage/designPage';
import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';
import type { TemplateImport } from '@/helper/templateImport/templateImport';
import {
    deleteTemplateSet, fetchDecomposition, fetchSetTemplates, fetchTemplateFile, fetchTemplatePage, fetchTemplateSet, fetchTemplateSets, importTemplateSet, type OpenTemplateSet,
    saveTagTypes, type TemplateSet, TemplateSetChangedError, TemplateSetNameTakenError,
} from '@/services/templateSetService/templateSetService';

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
    /** Any file of a set, e.g. a page's stylesheet or image. */
    file: (id: string, path: string) => ['template-sets', 'set', id, 'file', path] as const,
    /** The `decomposition.json` of a revision of a set. */
    decomposition: (id: string, revisionId: string) => ['template-sets', 'set', id, 'decomposition', revisionId] as const,
    /** The mutation that deletes a set (`useDeleteTemplateSet`), for the deletes under way (`useDeletingTemplateSetIds`). */
    deleteSet: () => ['template-sets', 'delete'] as const,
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
        queryFn: ({ signal }) => (variant === null ? [] : fetchSetTemplates(id, revisionId, variant, signal)),
        meta: { errorMessageKey: 'studio.canvas.loadFailed' },
    });
}

/**
 * The page file `path` of the set `id` with the files it refers to, ready for `TemplateFrame` (`fetchTemplatePage`,
 * `buildTemplateDocument`). Each file is a query of its own (`fetchTemplateFile`), so pages that share a stylesheet
 * load it once. A revision's files never change, so nothing is read again while cached. A notification once loading
 * the page has failed for good; a file that fails is left out (`buildTemplateDocument`).
 */
export function useTemplateDocument(id: string, path: string) {
    const queryClient = useQueryClient();

    return useQuery({
        queryKey: templateSetKeys.document(id, path),
        queryFn: async ({ signal }) => buildTemplateDocument(await fetchTemplatePage(path, signal), path, (file) => queryClient.fetchQuery({
            queryKey: templateSetKeys.file(id, file),
            queryFn: ({ signal: fileSignal }) => fetchTemplateFile(file, fileSignal),
            staleTime: Infinity,
        })),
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
 * The decomposition of the revision `revisionId` of the set `id` (`fetchDecomposition`); none, without a request,
 * unless `isEnabled` (a set without a variant has none). A revision never changes, so it is not read again while
 * cached. A notification once loading it has failed for good.
 */
export function useDecomposition(id: string, revisionId: string, isEnabled = true) {
    return useQuery({
        queryKey: templateSetKeys.decomposition(id, revisionId),
        queryFn: ({ signal }) => fetchDecomposition(id, revisionId, signal),
        enabled: isEnabled,
        staleTime: Infinity,
        meta: { errorMessageKey: 'studio.tagTypes.loadFailed' },
    });
}

/**
 * Saves tag types as a new revision of a set (`saveTagTypes`, variables: the set as opened and the tag types),
 * resolving its id. Then the set and the list are read again, so the set opens on its new revision. A notification if
 * it fails; another revision made current meanwhile (`TemplateSetChangedError`) has its own message.
 */
export function useSaveTagTypes() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ set, tagTypes }: { set: OpenTemplateSet; tagTypes: TagType[] }) => saveTagTypes(set, tagTypes),
        onSuccess: (_revisionId, { set }) => {
            void queryClient.invalidateQueries({ queryKey: templateSetKeys.set(set.id), exact: true });
            void queryClient.invalidateQueries({ queryKey: templateSetKeys.list() });
        },
        onError: (error) => {
            useErrorNotificationStore.getState().addError({
                messageKey: 'studio.tagTypes.saveFailed',
                detailKey: error instanceof TemplateSetChangedError ? 'studio.tagTypes.changedMeanwhile' : errorMessageKey(error),
            });
        },
    });
}
