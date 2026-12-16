import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { errorMessageKey } from '@shared/helper/errorMapper/errorMapper';
import { useErrorNotificationStore } from '@shared/store/useErrorNotificationStore';

import type { TemplateImport } from '@/helper/templateImport/templateImport';
import { deleteTemplateSet, fetchTemplateSets, importTemplateSet, type TemplateSet, TemplateSetNameTakenError } from '@/services/templateSetService/templateSetService';

/** Query keys of the template sets. */
export const templateSetKeys = {
    all: ['template-sets'] as const,
    list: () => ['template-sets', 'list'] as const,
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
 * Deletes a template set (`deleteTemplateSet`, the set's id as the variable). Once deleted, the set leaves the cached
 * list at once and the list is read again; a notification if deleting fails.
 */
export function useDeleteTemplateSet() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (id: string) => deleteTemplateSet(id),
        onSuccess: (_result, id) => {
            queryClient.setQueryData<TemplateSet[]>(templateSetKeys.list(), (sets) => sets?.filter((set) => set.id !== id));
            void queryClient.invalidateQueries({ queryKey: templateSetKeys.list() });
        },
        onError: (error) => {
            useErrorNotificationStore.getState().addError({ messageKey: 'studio.templateSets.deleteFailed', detailKey: errorMessageKey(error) });
        },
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
