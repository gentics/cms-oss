import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { useToast } from '@shared/components/ui/use-toast';
import { errorMessageKey, problemMessageKey } from '@shared/helper/errorMapper/errorMapper';
import { cancelRun } from '@shared/services/apiService/apiService';
import { connectSessionEvents } from '@shared/services/apiService/eventStream';
import type { GenaixEvent } from '@shared/services/apiService/genaix/types';
import { useErrorNotificationStore } from '@shared/store/useErrorNotificationStore';

import { differsOnlySamples } from '@/helper/tagTypeSettings/tagTypeSettings';
import { templateSetKeys, useSaveTemplateSet, useTemplateSet } from '@/hooks/useTemplateSetQueries';
import { type DesignAction, startDesignAction } from '@/services/designSessionService/designSessionService';
import { type OpenTemplateSet, TemplateSetChangedError } from '@/services/templateSetService/templateSetService';
import { useDecomposeStore } from '@/store/useDecomposeStore';
import { selectIsDirty, useTagTypeStore } from '@/store/useTagTypeStore';

/** When the first proposed tag type appears and how long until the next, in ms (mockup `REVEAL_START`, `REVEAL_STEP`). */
export const REVEAL_START_MS = 450;
export const REVEAL_STEP_MS = 160;

/**
 * Has GenAIx decompose the set `setId` (mockup "Decompose with AI", `decompose`) or propose tag types for what no tag
 * type covers yet ("AI: propose the rest", `hProposeRest`), `useDecomposeStore` showing how far it is:
 *
 * 1. Unsaved tag types are saved first (mockup: `if (dirty) save()`), as GenAIx starts from a saved revision: only as a
 *    new revision (`useSaveTemplateSet` without a first save or a build), so nothing is written to the CMS yet; the
 *    next Save has GenAIx build them (`needsBuild`), as it does the proposed ones.
 * 2. The action goes to GenAIx on that revision (`startDesignAction`); the session's events are followed, from its
 *    start, so the run's are not missed however soon it ends, until the run's terminal event. Its `status` texts show.
 * 3. Completed: the set is read again, so the page opens its new revision (`TemplateCanvas`), whose tag types it did
 *    not have before appear one by one (`REVEAL_START_MS`, `REVEAL_STEP_MS`); then "Set decomposed". The contract
 *    reports the revision in a `design_revision` part and names no other signal; the set's `design.json` names it too.
 *    A run that wrote no new revision says that nothing was proposed.
 * 4. Failed (the run, the request or the stream): a notification. Cancelled: idle again.
 *
 * `cancel` asks GenAIx to stop the run (its `run.cancelled` ends it). Leaving the set stops following it (`reset`).
 */
export function useDecompose(setId: string) {
    const { t } = useTranslation();
    const toast = useToast();
    const queryClient = useQueryClient();
    const { data: set } = useTemplateSet(setId);
    const save = useSaveTemplateSet();

    // Something went wrong: releases the lock and shows the error.
    function fail(error: unknown, messageKey = errorMessageKey(error)) {
        useDecomposeStore.getState().reset();
        useErrorNotificationStore.getState().addError({ messageKey: 'studio.decompose.failed', detailKey: messageKey });
    }

    // Show the new tag types: once the page has opened the new revision (unless `signal` aborts first), those it brought
    // appear one by one, then "Set decomposed".
    function revealNew(before: Set<string>, revisionBefore: string, signal: AbortSignal) {
        const store = useDecomposeStore.getState();
        const show = (tagTypeIds: string[]) => {
            store.revealing(tagTypeIds);

            tagTypeIds.forEach((_id, index) => {
                store.addTimer(window.setTimeout(() => useDecomposeStore.getState().showNext(), REVEAL_START_MS + index * REVEAL_STEP_MS));
            });
            // One step after the last one appeared.
            store.addTimer(window.setTimeout(() => {
                useDecomposeStore.getState().reset();
                toast.add({ title: t('studio.decompose.done'), type: 'success' });
            }, REVEAL_START_MS + tagTypeIds.length * REVEAL_STEP_MS));
        };
        const opened = (state: ReturnType<typeof useTagTypeStore.getState>) => state.revisionId !== revisionBefore;

        if (opened(useTagTypeStore.getState())) {
            show(useTagTypeStore.getState().tagTypes.filter((tagType) => !before.has(tagType.id)).map((tagType) => tagType.id));

            return;
        }

        const unsubscribe = useTagTypeStore.subscribe((state) => {
            if (opened(state)) {
                unsubscribe();
                show(state.tagTypes.filter((tagType) => !before.has(tagType.id)).map((tagType) => tagType.id));
            }
        });

        // Stopped meanwhile (the set left): no reveal.
        signal.addEventListener('abort', unsubscribe, { once: true });
    }

    async function start(action: DesignAction) {
        // Lock: only one decomposition at a time; `running` locks the canvas and the layers.
        if (!set || useDecomposeStore.getState().phase !== 'idle') {
            return;
        }

        // Stops following GenAIx's events, not GenAIx itself (that is `cancel`); in the store, so that `reset` can abort it.
        const controller = new AbortController();
        const decompose = useDecomposeStore.getState();

        // An "Undo" still open would change the tag types while they are locked, as in the canvas's Save.
        toast.close();
        decompose.running(controller);

        let isSaving = false;

        try {
            // Save unsaved changes: GenAIx works from a saved revision. Without a build, so the next Save has to build them
            // (`needsBuild`), unless only samples changed.
            const tagTypeStore = useTagTypeStore.getState();
            let revisionId = tagTypeStore.revisionId ?? set.currentRevision;

            if (selectIsDirty(tagTypeStore)) {
                isSaving = true;
                ({ revisionId } = await save.mutateAsync({ set: { ...set, currentRevision: revisionId }, tagTypes: tagTypeStore.tagTypes, isFirstSave: false, build: false }));
                isSaving = false;

                if (!differsOnlySamples(tagTypeStore.savedTagTypes, tagTypeStore.tagTypes)) {
                    useTagTypeStore.getState().setNeedsBuild(true);
                }
            }

            // Remember what is there, to tell the new tag types from them later.
            const before = new Set(useTagTypeStore.getState().tagTypes.map((tagType) => tagType.id));

            // Start GenAIx; "Cancel" needs the ids of the session and the run.
            const { sessionId, runId } = await startDesignAction(set, action, revisionId);

            if (controller.signal.aborted) {
                return;
            }

            useDecomposeStore.getState().setRun(sessionId, runId);

            // Follow the progress: the events of this run only, until it has completed, failed or been cancelled.
            const onEvent = (event: GenaixEvent) => {
                if (event.run_id !== runId) {
                    return;
                }

                if (event.type === 'status') {
                    useDecomposeStore.getState().setStatusText(event.text);
                } else if (event.type === 'run.completed') {
                    // A new controller for the wait for the new revision, as an aborted one cannot be used again.
                    const waitingController = new AbortController();

                    // GenAIx is done: closes the event stream.
                    controller.abort();
                    // Kept in the store, so that leaving the set (going to another page) can stop the wait; else the reveal could start there.
                    useDecomposeStore.setState({ controller: waitingController });
                    // Loads the set again, which names the new revision.
                    void Promise.all([
                        queryClient.invalidateQueries({ queryKey: templateSetKeys.set(setId), exact: true }),
                        queryClient.invalidateQueries({ queryKey: templateSetKeys.list() }),
                    ]).then(() => {
                        // The set was left while it was loading.
                        if (waitingController.signal.aborted) {
                            return;
                        }

                        // No new revision: nothing to reveal.
                        if (queryClient.getQueryData<OpenTemplateSet | null>(templateSetKeys.set(setId))?.currentRevision === revisionId) {
                            useDecomposeStore.getState().reset();
                            toast.add({ title: t('studio.decompose.nothing') });

                            return;
                        }

                        // Built before: whether the new revision is, its tag types tell (`selectNeedsBuild`).
                        if (useTagTypeStore.getState().needsBuild === false) {
                            useTagTypeStore.getState().setNeedsBuild(null);
                        }

                        revealNew(before, revisionId, waitingController.signal);
                    });
                } else if (event.type === 'run.failed') {
                    fail(event.error, problemMessageKey(event.error));
                } else if (event.type === 'run.cancelled') {
                    useDecomposeStore.getState().reset();
                }
            };

            await connectSessionEvents({
                sessionId,
                lastSeq: 0,
                onEvent,
                onPruned: () => {},
                onStatus: (status, error) => {
                    if (status === 'failed') {
                        fail(error);
                    }
                },
                signal: controller.signal,
            });
        } catch (error) {
            if (isSaving) {
                // As the canvas's Save says it.
                useDecomposeStore.getState().reset();
                toast.add({ title: t('studio.save.failed'), description: t(error instanceof TemplateSetChangedError ? 'studio.save.conflict' : errorMessageKey(error)), type: 'error' });
            } else if (controller.signal.aborted) {
                useDecomposeStore.getState().reset();
            } else {
                fail(error);
            }
        }
    }

    // Cancel: only asks GenAIx to stop; its `run.cancelled` releases the lock. Nothing until the run's id is known.
    async function cancel() {
        const { sessionId, runId } = useDecomposeStore.getState();

        if (sessionId && runId) {
            try {
                await cancelRun(sessionId, runId);
            } catch (error) {
                fail(error);
            }
        }
    }

    return { start, cancel };
}
