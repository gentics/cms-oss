import { useParams } from '@tanstack/react-router';
import { CircleQuestionMarkIcon } from 'lucide-react';
import { type CSSProperties, type RefObject, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';

import { Button } from '@shared/components/ui/button';
import { errorMessageKey } from '@shared/helper/errorMapper/errorMapper';
import type { InteractionAnswer, Plan, UserMessagePart } from '@shared/services/apiService/genaix/types';
import { useErrorNotificationStore } from '@shared/store/useErrorNotificationStore';

import { AppShell } from '@/components/AppShell/AppShell';
import { ChatStream } from '@/components/ChatStream/ChatStream';
import { Composer, type ComposerHandle } from '@/components/Composer/Composer';
import { EventLog } from '@/components/EventLog/EventLog';
import { GuidelineColumn } from '@/components/GuidelineColumn/GuidelineColumn';
import { HistoryColumn } from '@/components/HistoryColumn/HistoryColumn';
import { PlanBar } from '@/components/PlanBar/PlanBar';
import { PreviewColumn } from '@/components/PreviewColumn/PreviewColumn';
import { pageElementImageParts, pageElementNaming, pageElementParts, pageElementReplaceImageNaming, pageSettingsParts } from '@/helper/composerParts/composerParts';
import { planGuideline } from '@/helper/guidelines/guidelines';
import { reviseOptions } from '@/helper/planActions/planActions';
import { type SendTurnInput, type StartFile, type StartSessionInput, useCancelRun, useSendTurn } from '@/hooks/useGenaixQueries';
import { lockAfterFailure, useInteractionLock } from '@/hooks/useInteractionLock';
import { type PickedPlan, useOpenPlan, useOpenPlans } from '@/hooks/useOpenPlan';
import { usePlanPresence } from '@/hooks/usePlanPresence';
import { useSessionEvents } from '@/hooks/useSessionEvents';
import { isEventLogEnabled, useEventLogStore } from '@/store/useEventLogStore';
import { useHandOffStore } from '@/store/useHandOffStore';
import { useInteractionDraftStore } from '@/store/useInteractionDraftStore';
import { isSessionWorking, type LivePreview, selectSession, useWorkspaceEventStore } from '@/store/useWorkspaceEventStore';

import styles from './SessionPage.module.css';

// The written text of a turn, as the answer to an `ask_user` question that the card holds none for.
function textAnswer(parts: UserMessagePart[]): InteractionAnswer | undefined {
    const text = parts.map((part) => (part.type === 'text' || part.type === 'verbatim' ? part.text : '')).join('').trim();

    return text ? { text } : undefined;
}

/**
 * The chat composer of one session. Enter or send posts the turn (`useSendTurn`); on success the
 * field is emptied, on failure an error is shown and the input stays. `SessionPage` keys it by the
 * session, so going on to another session from the left column starts with an empty composer.
 * While a run of the session agent or a side run is working, it holds the composer and Stop cancels it
 * (`POST …/runs/{run_id}/cancel`). A plan's own run does not hold it: beside it a turn is a read-only side
 * run (rc.4), so the composer offers Stop for the plan's run while its field is empty and send once there
 * is input; the plan's head has its Stop too (`PlanHead`). While the message is being sent, a disabled Stop
 * shows; once GenAIx accepted it, Stop cancels its run by the id the `202` named, also before the stream
 * reports it (`awaitedRunIds`), so the composer never stays held by a run that is not reported. While a run
 * waits for an answer, a turn answers the pending interaction (`reply_to_interaction`) with what its
 * card holds, or for `ask_user` with the turn's text; with nothing to answer, it asks for the card
 * first. Once the interaction is answered, from the card or here, or has expired
 * (`useInteractionLock`), the run counts as working again: no second answer is sent, and Stop is offered.
 *
 * "Edit these" in a result card (`useHandOffStore`) puts the selected objects into the field. The
 * next message is an ordinary turn of this session, whose session agent drafts a plan for them (rc.4).
 *
 * While a plan executes, a turn is a plain message: GenAIx's router decides whether it is a question,
 * answered by a side run while the plan goes on, or a redirection of the plan (09-integration-guide.md,
 * "Stop and change"); the conversation shows which it was. Otherwise a turn revises the bar's `plan`
 * (`reviseOptions`), unless it answers an interaction or is sent as a side question (the toggle, enabled
 * only while a turn would revise); then GenAIx's session agent decides.
 */
function SessionComposer({ sessionId, plan, composerRef }: { sessionId: string; plan: Plan | undefined; composerRef: RefObject<ComposerHandle | null> }) {
    const { t } = useTranslation();
    const sendTurn = useSendTurn(sessionId);
    const cancelRun = useCancelRun(sessionId);
    // The latest run without a plan (the session agent's, or a side run beside a plan's run), which holds
    // the composer; a plan's run does not, and is stopped from the plan's head (`PlanHead`) and from here.
    const run = useWorkspaceEventStore((state) => selectSession(sessionId)(state).runs?.findLast((live) => !live.planId));
    // The latest plan's run, stopped from here too while the field is empty.
    const planRun = useWorkspaceEventStore((state) => selectSession(sessionId)(state).runs?.findLast((live) => live.planId));
    // The run of a sent message, accepted (its id from the `202`) but not reported yet: still sending, for the composer.
    const awaitedRunId = useWorkspaceEventStore((state) => selectSession(sessionId)(state).awaitedRunIds?.at(-1));
    const pending = useWorkspaceEventStore((state) => selectSession(sessionId)(state).interactions?.at(-1));
    const pendingRunStatus = useWorkspaceEventStore((state) => selectSession(sessionId)(state).runs?.find((live) => live.id === pending?.run_id)?.status);
    // What "Edit these" handed over, until it is in the field.
    const handOff = useHandOffStore((state) => state.handOffs[sessionId]);
    const pendingLock = useInteractionLock(pending);
    const isWaiting = pendingRunStatus === 'waiting_for_input' && Boolean(pending) && !pendingLock;
    const isPlanRunActive = useWorkspaceEventStore((state) => Boolean(plan && selectSession(sessionId)(state).runs?.some((live) => live.planId === plan.id)));
    const revise = run || isWaiting ? undefined : reviseOptions(plan, isPlanRunActive);
    // Leaves `revise` out of the next message only.
    const [isSideQuestion, setIsSideQuestion] = useState(false);
    // Upload progress of the files sent, by their position, for the composer's attachment list.
    const [uploadProgress, setUploadProgress] = useState<number[]>([]);

    function reportUploadProgress(index: number, fraction: number) {
        setUploadProgress((current) => {
            const next = [...current];

            next[index] = fraction;

            return next;
        });
    }

    // Takes the objects of "Edit these" over into the field.
    useEffect(() => {
        if (!handOff) {
            return;
        }

        composerRef.current?.addReferences(handOff);
        useHandOffStore.getState().end(sessionId);
    }, [composerRef, handOff, sessionId]);

    function handleSubmit(input: StartSessionInput) {
        let replyTo: SendTurnInput['replyTo'];

        if (isWaiting && pending) {
            const answer = useInteractionDraftStore.getState().drafts[pending.id] ?? (pending.kind === 'ask_user' ? textAnswer(input.parts) : undefined);

            if (!answer) {
                useErrorNotificationStore.getState().addError({ messageKey: 'chat.interaction.answerFirst' });

                return;
            }

            replyTo = { interaction_id: pending.id, answer };
            useInteractionDraftStore.getState().lock(pending.id, 'sending');
        }

        // The interaction still locked as `sending`, unless `interaction.resolved` came first and took it away.
        const repliedTo = () => (replyTo && useInteractionDraftStore.getState().locks[replyTo.interaction_id] ? replyTo.interaction_id : undefined);

        setUploadProgress([]);
        // The promise, not `mutate` callbacks: those are dropped once the user has gone on to another
        // session, and a failed send would go unreported.
        sendTurn.mutateAsync({ ...input, replyTo, options: isSideQuestion ? undefined : revise, onFileProgress: reportUploadProgress }).then(
            () => {
                setIsSideQuestion(false);

                const interactionId = repliedTo();

                if (interactionId) {
                    useInteractionDraftStore.getState().lock(interactionId, 'answered');
                }

                composerRef.current?.reset();
            },
            (error: unknown) => {
                const interactionId = repliedTo();

                if (interactionId) {
                    lockAfterFailure(interactionId, error);
                }

                useErrorNotificationStore.getState().addError({ messageKey: 'chat.sendFailed', detailKey: errorMessageKey(error) });
            },
        );
    }

    // What Stop cancels: the run that holds the composer, else the sent message's run not reported yet, else the
    // plan's run beside which the field is empty. Nothing while a message is being sent: its run has no id yet, and
    // the plan's run is not what Stop would mean then (its head has its own Stop).
    const isRunning = Boolean(run) && !isWaiting;
    const fallbackRunId = sendTurn.isPending ? undefined : awaitedRunId ?? planRun?.id;
    const stoppableId = isRunning ? run?.id : fallbackRunId;
    const stoppableStatus = useWorkspaceEventStore((state) => selectSession(sessionId)(state).runs?.find((live) => live.id === stoppableId)?.status);

    function handleStop() {
        if (!stoppableId) {
            return;
        }

        cancelRun.mutate(stoppableId, {
            onError: (error) => {
                useErrorNotificationStore.getState().addError({ messageKey: 'chat.stopFailed', detailKey: errorMessageKey(error) });
            },
        });
    }

    return (
        <Composer
            ref={composerRef}
            variant="chat"
            onSubmit={handleSubmit}
            isSubmitting={sendTurn.isPending || Boolean(awaitedRunId)}
            uploadProgress={uploadProgress}
            sessionId={sessionId}
            isRunning={isRunning}
            isRunningBeside={Boolean(planRun) && planRun?.status !== 'waiting_for_input'}
            isStopping={!stoppableId || stoppableStatus === 'cancelling' || cancelRun.isPending}
            onStop={handleStop}
            extraAction={
                <Button disabled={!revise} variant="ghost" size="sm" aria-pressed={isSideQuestion} onClick={() => setIsSideQuestion(!isSideQuestion)}>
                    <CircleQuestionMarkIcon size={16} />
                    {t('composer.sideQuestion')}
                </Button>
            }
        />
    );
}

/**
 * The preview of one session's pages (`PreviewColumn`, with a page select when it wrote several): a
 * part of it goes into the chat composer, and feedback on a part is sent as a turn of its own, as the page plus the part named in the text
 * (`pageElementParts`). An image uploaded for a part is sent the same way, as the page, a text asking to
 * replace the part's image (`pageElementImageParts`) and the turn's file (`file_ref` part); new text, a link
 * and a CMS image are saved directly in the CMS by the preview itself. Changed page
 * settings go as the page, a text asking to change them, and each new value (`pageSettingsParts`). None needs a run
 * to be working or waiting: a second message would be refused (`409 run_already_active`), and none is an
 * answer to the run's question.
 */
function SessionPreview({ sessionId, preview, composerRef }: { sessionId: string; preview: LivePreview; composerRef: RefObject<ComposerHandle | null> }) {
    const { t } = useTranslation();
    const sendTurn = useSendTurn(sessionId);
    const run = useWorkspaceEventStore((state) => selectSession(sessionId)(state).run);
    const previews = useWorkspaceEventStore((state) => selectSession(sessionId)(state).previews);
    // By plan; the stored object itself, so that the selector stays stable.
    const publications = useWorkspaceEventStore((state) => selectSession(sessionId)(state).publications);
    // GenAIx still at work (also a plan's run): the page may grow.
    const isBuilding = useWorkspaceEventStore((state) => isSessionWorking(selectSession(sessionId)(state)));

    async function send(parts: UserMessagePart[], files: StartFile[] = []) {
        try {
            await sendTurn.mutateAsync({ parts, files });
        } catch (error) {
            useErrorNotificationStore.getState().addError({ messageKey: 'chat.sendFailed', detailKey: errorMessageKey(error) });

            throw error;
        }
    }

    return (
        <PreviewColumn
            preview={preview}
            previews={previews}
            publications={Object.values(publications ?? {}).flat()}
            isBuilding={isBuilding}
            onReferenceInChat={(element, text) => composerRef.current?.insertPageElement(element, text)}
            onSendFeedback={(element, text) => send(pageElementParts({ ...element, text: pageElementNaming(t, element) }, text))}
            // An uploaded image goes into the session with the turn, as a source (`useSendTurn`).
            onSendImage={(element, image) => send(pageElementImageParts({ ...element, text: pageElementReplaceImageNaming(t, element) }), [{ file: image, mode: 'source' }])}
            onSendSettings={(page, changes) => send(pageSettingsParts(t, page, changes))}
            canSendFeedback={!run && !sendTurn.isPending}
        />
    );
}

/**
 * The page of the session routes (`/sessions/$id`, `/sessions/$id/review`): the workspace with the
 * session's conversation in the middle column and its chat composer at the bottom. It follows the
 * session's event stream, so sent turns and replies land in `useWorkspaceEventStore`. The left column
 * is the searchable session history, the right one the CMS preview once there is one.
 */
export function SessionPage() {
    const { id } = useParams({ strict: false });

    // The chat view is the one consumer of the stream (other components read the store). With
    // `npm run dev:debug` every event also goes to the event log beside the chat. A session opened
    // without live state is loaded whole first (`loadFirst`), so the chat does not replay it.
    const isLoading = useSessionEvents(id, isEventLogEnabled && id ? (event) => useEventLogStore.getState().add(id, event) : undefined, { loadFirst: true });
    // The chat composer, for the preview to add a part of the page to it.
    const composerRef = useRef<ComposerHandle>(null);
    const preview = useWorkspaceEventStore((state) => (id ? selectSession(id)(state).preview : undefined));
    // While GenAIx is at work, a preview that arrives slides in; one there on opening the session is simply there.
    const isWorking = useWorkspaceEventStore((state) => (id ? isSessionWorking(selectSession(id)(state)) : false));
    // The plan the bar above the composer is for, if any; the stream keeps room for the bar meanwhile,
    // as high as it is, expanded or not. None for a plan with nothing left to show (`planPresence`).
    // The plan the user picked from several open ones (`PlanSwitcher`), while GenAIx names the same open
    // and executing plan as when it was picked (`PickedPlan`).
    const [pickedPlan, setPickedPlan] = useState<PickedPlan>();
    const sessionPlanIds = useWorkspaceEventStore(useShallow((state) => {
        const session = selectSession(id ?? '')(state);

        return { openPlanId: session.openPlanId, executingPlanId: session.executingPlanId };
    }));
    const barPlan = useOpenPlan(id ?? '', pickedPlan);
    const openPlans = useOpenPlans(id ?? '');
    const openPlan = usePlanPresence(id ?? '', barPlan) === 'none' ? undefined : barPlan;
    const [planBarHeight, setPlanBarHeight] = useState(0);
    const chatStyle = openPlan ? ({ '--plan-bar-space': `${planBarHeight}px` } as CSSProperties) : undefined;
    // The guideline the shown plan works on, if any: edited in the right column instead of a preview.
    const guideline = barPlan && planGuideline(barPlan);

    // The composer floats over the bottom of the middle column, the column scrolls underneath (draft
    // `.composerwrap`), with the plan bar right above it (design.md §11). Both routes have an `id`; the
    // composer that sends renders only with one.
    const chat = (
        <div className={styles.chat} style={chatStyle}>
            {id && <ChatStream key={id} sessionId={id} isLoading={isLoading} />}
            {id && (
                <div className={styles.dock}>
                    {openPlan && (
                        <PlanBar
                            key={openPlan.id}
                            sessionId={id}
                            plan={openPlan}
                            openPlans={openPlans}
                            onPickPlan={(planId) => setPickedPlan({ planId, ...sessionPlanIds })}
                            onHeightChange={setPlanBarHeight}
                        />
                    )}
                    <SessionComposer key={id} sessionId={id} plan={barPlan} composerRef={composerRef} />
                </div>
            )}
        </div>
    );

    // A session starts without a preview; the right column appears once GenAIx sends one
    // (`preview.updated`, design.md §11 "Vorschau erst bei Bedarf"), or once the shown plan works on a
    // guideline, which has no preview but its text to edit (`GuidelineColumn`).
    const right = id && (guideline && barPlan
        ? <GuidelineColumn key={guideline.slug} sessionId={id} plan={barPlan} slug={guideline.slug} />
        : preview && <SessionPreview key={id} sessionId={id} preview={preview} composerRef={composerRef} />);

    return (
        <AppShell
            left={<HistoryColumn />}
            center={isEventLogEnabled && id
                ? (
                    <div className={styles.debugRow}>
                        {chat}
                        <EventLog key={id} sessionId={id} />
                    </div>
                )
                : chat}
            right={right}
            isRightColumnVisible={Boolean(id && (guideline || preview))}
            animatesColumns={isWorking}
        />
    );
}
