import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { errorMessageKey } from '@shared/helper/errorMapper/errorMapper';
import { genaixRetry, genaixRetryDelay } from '@shared/services/apiService/apiService';
import type { SessionCreateBody } from '@shared/services/apiService/genaix/types';
import { useErrorNotificationStore } from '@shared/store/useErrorNotificationStore';

import { createSetSession, deleteTemplateSet, fetchTemplateSets, importTemplateSet, listSetSessions, type TemplateSet } from '@/services/templateSetService/templateSetService';

/** Query keys of the template sets. */
export const templateSetKeys = {
    all: ['template-sets'] as const,
    list: () => ['template-sets', 'list'] as const,
    /** The GenAIx sessions of the set with the design target `targetId`. */
    sessions: (targetId: string) => ['template-sets', 'sessions', targetId] as const,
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
 * Creates a template set from an import (`importTemplateSet`, variables: the set's name and the chosen file). The
 * new set goes to the top of the cached list at once, and the list is read again.
 *
 * TODO: the import is not saved yet (see `importTemplateSet`), so it cannot fail and there is no error notification;
 * add one (like `useDeleteTemplateSet`) once it sends a request.
 */
export function useImportTemplateSet() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ name, file }: { name: string; file: File }) => importTemplateSet(name, file),
        onSuccess: (set) => {
            queryClient.setQueryData<TemplateSet[]>(templateSetKeys.list(), (sets) => [set, ...sets ?? []]);
            void queryClient.invalidateQueries({ queryKey: templateSetKeys.list() });
        },
    });
}

/**
 * The sessions of the set with the design target `targetId` (`listSetSessions`), newest activity first;
 * `fetchNextPage` follows `next_cursor`. Retried like every GenAIx read; a notification once it has failed for good,
 * also for a target id too long for a session label.
 */
export function useSetSessions(targetId: string) {
    return useInfiniteQuery({
        queryKey: templateSetKeys.sessions(targetId),
        queryFn: ({ pageParam }) => listSetSessions(targetId, { cursor: pageParam }),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
        retry: genaixRetry,
        retryDelay: genaixRetryDelay,
        meta: { errorMessageKey: 'studio.sessions.loadFailed' },
    });
}

/**
 * Creates a session for the set with the design target `targetId` (`createSetSession`, labelled `design:<target_id>`;
 * the variable is the rest of the body). Once created, the set's sessions are read again; a notification if it fails.
 * Never retried: a repeat would create a second session.
 */
export function useCreateSetSession(targetId: string) {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (body: SessionCreateBody = {}) => createSetSession(targetId, body),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: templateSetKeys.sessions(targetId) });
        },
        onError: (error) => {
            useErrorNotificationStore.getState().addError({ messageKey: 'studio.sessions.createFailed', detailKey: errorMessageKey(error) });
        },
    });
}
