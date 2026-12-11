import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';

import type { MessagePart, MessageRole, UserMessagePart, UserSettingPart } from '@shared/services/apiService/genaix/types';

import { AgentSender, ChatMessage } from '@/components/ChatMessage/ChatMessage';
import { ConfirmedSettingsCard, InteractionCard } from '@/components/InteractionCard/InteractionCard';
import { RunNotice } from '@/components/RunNotice/RunNotice';
import { ThinkingIndicator } from '@/components/ThinkingIndicator/ThinkingIndicator';
import { WorkflowSteps } from '@/components/WorkflowSteps/WorkflowSteps';
import { isConstructRequest, latestConstructDraft } from '@/helper/constructRequest/constructRequest';
import type { StepLine } from '@/helper/workflowSteps/workflowSteps';
import { useSessionMessages } from '@/hooks/useGenaixQueries';
import { useWorkflowSteps } from '@/hooks/useWorkflowSteps';
import { isSessionWorking, type LiveMessage, messageKey, type ReceivedMessage, type RunNotice as Notice, selectSession, useWorkspaceEventStore } from '@/store/useWorkspaceEventStore';

import styles from './ChatStream.module.css';

// How close to the end counts as "at the end": the stream then follows new content.
const STICK_THRESHOLD_PX = 40;

type Parts = (MessagePart | UserMessagePart | undefined)[];

interface Entry {
    key: string;
    runId?: string;
    isAgent?: boolean;
    /** A user or system message: it shows its sender itself, and ends the agent's block before it. */
    hasOwnSender?: boolean;
    /** An agent message's parts, shown split where something else came in between (`splitMessage`). */
    parts?: Parts;
    isStreaming?: boolean;
    /** Everything else, shown as it is. */
    node?: ReactNode;
}

interface Item {
    key: string;
    hasOwnSender?: boolean;
    /** Only shows what the items after it say again (the agent's head): left out for assistive technology. */
    isDecorative?: boolean;
    node: ReactNode;
}

/** Something placed inside an agent message: after its first `afterPart` parts (all without one). */
interface Cut {
    seq: number;
    afterPart?: number;
    item: Item;
}

// An agent message with what came while it was streaming (`StreamAnchor`): its parts up to each cut,
// then what came there, then the rest, in the order the stream sent them. The first piece keeps the
// message's key, so it is not mounted again when a cut comes; the piece with its newest parts is the
// busy one. A message without parts yet shows nothing.
function splitMessage(entry: Entry, cuts: Cut[], sessionId: string): Item[] {
    const { parts } = entry;

    if (!parts) {
        return [{ key: entry.key, hasOwnSender: entry.hasOwnSender, node: entry.node }, ...cuts.map(({ item }) => item)];
    }

    const items: Item[] = [];
    let from = 0;

    const piece = (to: number) => {
        if (to <= from) {
            return;
        }

        const start = from;

        items.push({
            key: start === 0 ? entry.key : `${entry.key}-from-${start}`,
            node: (
                <ChatMessage
                    role="assistant"
                    parts={parts.map((part, index) => (index >= start && index < to ? part : undefined))}
                    sessionId={sessionId}
                    isStreaming={entry.isStreaming && to === parts.length}
                    hidesSender
                />
            ),
        });
        from = to;
    };

    [...cuts]
        .sort((a, b) => (a.afterPart ?? Infinity) - (b.afterPart ?? Infinity) || a.seq - b.seq)
        .forEach(({ afterPart, item }) => {
            piece(Math.min(afterPart ?? Infinity, parts.length));
            items.push(item);
        });
    piece(parts.length);

    return items;
}

// The agent's avatar and name at the top of each of its blocks: everything between two messages with a
// sender of their own (steps, plan, the agent's messages, notices, interactions, thinking). Keyed by
// what stands before the block, so the head stays put while the block grows.
function withAgentSenders(items: Item[]): Item[] {
    return items.flatMap((item, index) => {
        const previous = items[index - 1];
        const startsBlock = !item.hasOwnSender && (!previous || previous.hasOwnSender);

        return startsBlock
            ? [{ key: `sender-after-${previous?.key ?? 'start'}`, isDecorative: true, node: <AgentSender /> }, item]
            : [item];
    });
}

// The parts a sent turn was composed of; a turn sent as `content` shows as one text part.
function sentParts(message: Extract<LiveMessage, { kind: 'sent' }>): UserMessagePart[] {
    const { parts, content } = message.request;

    return parts ?? [{ type: 'text', text: content ?? '' }];
}

interface MessageInput {
    id: string;
    runId?: string;
    role: MessageRole;
    parts: Parts;
    interactionId?: string;
    isStreaming?: boolean;
}

// TEMPORARY: GenAIx's warnings are hidden in the chat for now, to be shown again later: a
// `status_note` of kind `warning` and a recoverable `error` (`RunNotice` kind `error`). A hidden part
// stays an empty slot, so the part indices (`afterPart`, streamed deltas) stay as they are.
function withoutWarnings(parts: Parts): Parts {
    return parts.map((part) => (part?.type === 'status_note' && part.kind === 'warning' ? undefined : part));
}

// One message of the stream, from the history or the event stream: a confirmation as its card, an
// agent message by its parts (`splitMessage`), any other as its sender's own turn.
function messageEntry({ id, runId, role, parts: allParts, interactionId, isStreaming }: MessageInput, sessionId: string): Entry {
    const parts = withoutWarnings(allParts);

    if (interactionId) {
        return confirmationEntry(id, runId, parts);
    }

    if (role === 'assistant') {
        return { key: id, runId, isAgent: true, parts, isStreaming };
    }

    return { key: id, runId, hasOwnSender: true, node: <ChatMessage role={role} parts={parts} sessionId={sessionId} isStreaming={isStreaming} /> };
}

// The user message a confirmed settings review became (`Message.interaction_id`): shown as the review's
// card, confirmed, in the agent's block; it carries no sender of its own.
function confirmationEntry(id: string, runId: string | undefined, parts: Parts): Entry {
    const settings = parts.filter((part): part is UserSettingPart => part?.type === 'setting');

    return { key: id, runId, node: <ConfirmedSettingsCard settings={settings} /> };
}

/**
 * The conversation of a session: the history (`GET …/messages`, every page), then what the event
 * stream added since (`useWorkspaceEventStore`), each message once. A message the stream has is shown
 * as streamed, also where the history lists it already while it is still in progress, until the
 * refetched history replaces it (`useSessionEvents`). A plan's steps (`WorkflowSteps`) go with the agent's
 * latest block until they are through, then stay there, so they are in view without one per answer. A
 * confirmed settings review (`ConfirmedSettingsCard`) stands where its `interaction.resolved` came; an
 * agent message that went on streaming after it is shown split there (`splitMessage`).
 * How a run ended (`RunNotice`) follows the last message of that run; the answer of a side run (a message
 * GenAIx's router took as a question while a plan executes, rc.5) is followed by a note saying so. At the end: the pending
 * interaction to answer and, while the agent works, the thinking indicator with its latest status.
 * The agent's avatar and name head each of its blocks (`AgentSender`), so they show first, before
 * its steps and thinking. Follows new content while scrolled to the end. Plans are not in the
 * conversation: the open one is in the plan bar above the composer (`PlanBar`, `useOpenPlan`), and
 * while several are open the bar offers the others (`PlanSwitcher`).
 *
 * While the history loads, or while `isLoading` (the session is loaded whole first, `useSessionEvents`),
 * skeletons stand where the conversation will, so it appears at once rather than piece by piece.
 */
export function ChatStream({ sessionId, isLoading = false }: { sessionId: string; isLoading?: boolean }) {
    const { t } = useTranslation();
    const history = useSessionMessages(sessionId);
    const { messages, run, awaitedRunIds, notices, interactions, plans, confirmations, executingPlanId, sideRunIds } = useWorkspaceEventStore(useShallow((state) => {
        const session = selectSession(sessionId)(state);

        return {
            executingPlanId: session.executingPlanId,
            sideRunIds: session.sideRunIds,
            messages: session.messages,
            run: session.run,
            awaitedRunIds: session.awaitedRunIds,
            notices: session.notices,
            interactions: session.interactions,
            plans: session.plans,
            confirmations: session.confirmations,
        };
    }));
    const stepLines = useWorkflowSteps(sessionId);
    const scrollRef = useRef<HTMLDivElement>(null);
    const stickRef = useRef(true);

    // Messages list oldest first, so the whole history is every page (contract §13).
    const { hasNextPage, isFetchingNextPage, fetchNextPage } = history;

    useEffect(() => {
        if (hasNextPage && !isFetchingNextPage) {
            void fetchNextPage();
        }
    }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

    const persisted = history.data?.pages.flatMap((page) => page.items) ?? [];
    const persistedIds = new Set(persisted.map((message) => message.id));
    const received = new Map(messages.flatMap((message) => (message.kind === 'received' ? [[message.id, message]] : [])));

    const receivedEntry = (message: ReceivedMessage) => messageEntry({ ...message, isStreaming: message.status === 'streaming' }, sessionId);

    const allEntries: Entry[] = [
        ...persisted.map((message) => {
            const live = received.get(message.id);

            return live
                ? receivedEntry(live)
                : messageEntry({ id: message.id, runId: message.run_id ?? undefined, role: message.role, parts: message.parts, interactionId: message.interaction_id }, sessionId);
        }),
        ...messages
            .filter((message) => !persistedIds.has(message.kind === 'sent' ? message.messageId ?? '' : message.id))
            .map((message) => (message.kind === 'sent'
                ? {
                    key: messageKey(message),
                    // Its run once sent, so a notice of that run stands after it, not at the end.
                    runId: message.runId,
                    hasOwnSender: true,
                    node: (
                        <ChatMessage
                            role="user"
                            parts={sentParts(message)}
                            sessionId={sessionId}
                            isPending={message.status === 'sending'}
                            hasFailed={message.status === 'send_failed'}
                        />
                    ),
                }
                : receivedEntry(message))),
    ];

    // A confirmation stands where its `interaction.resolved` came, inside the agent message it came in
    // (`StreamAnchor`), not where the history lists it. Without that place (the agent had not written
    // yet, or the events are gone) it stays where it is.
    const anchoredConfirmations = new Map((confirmations ?? [])
        .filter(({ afterMessageId }) => afterMessageId && allEntries.some((entry) => entry.key === afterMessageId))
        .map((confirmation) => [confirmation.messageId, confirmation]));
    const entries = allEntries.filter((entry) => !anchoredConfirmations.has(entry.key));
    const confirmationCuts = allEntries.flatMap((entry) => {
        const confirmation = anchoredConfirmations.get(entry.key);

        return confirmation
            ? [{
                after: entries.findIndex(({ key }) => key === confirmation.afterMessageId),
                seq: confirmation.seq,
                afterPart: confirmation.afterPart,
                item: { key: entry.key, node: entry.node },
            }]
            : [];
    });

    const cutsAfter = (index: number): Cut[] => confirmationCuts.filter(({ after }) => after === index);

    // Each notice after the last message of its run, else at the end.
    const placed: Item[] = [];
    // TEMPORARY: a recoverable `error` is a warning and hidden for now (`withoutWarnings`).
    const unplaced: Notice[] = (notices ?? []).filter((notice) => notice.kind !== 'error');

    // Each run's first agent message, where a steps line it took through stays.
    const runStarts = new Map<string, number>();

    entries.forEach((entry, index) => {
        if (entry.isAgent && entry.runId && !runStarts.has(entry.runId)) {
            runStarts.set(entry.runId, placed.length);
        }

        placed.push(...splitMessage(entry, cutsAfter(index), sessionId));

        if (entry.runId && !entries.slice(index + 1).some((next) => next.runId === entry.runId)) {
            // A side run's answer: GenAIx took the message as a question, and the plan went on (rc.5).
            if (entry.isAgent && sideRunIds?.includes(entry.runId)) {
                placed.push({ key: `side-${entry.runId}`, node: <p className={styles.sideNote}>{t('chat.sideRun')}</p> });
            }

            unplaced
                .filter((notice) => notice.runId === entry.runId)
                .forEach((notice) => placed.push({ key: `notice-${notice.seq}`, node: <RunNotice notice={notice} /> }));
        }
    });

    // A line that is through stays in the block where it stood then, its closing run's.
    const stepsItem = ({ key, steps }: StepLine): Item => ({ key, node: <WorkflowSteps steps={steps} /> });
    const blockStart = (index: number) => {
        let start = index;

        while (start > 0 && !placed[start - 1].hasOwnSender) {
            start -= 1;
        }

        return start;
    };
    const anchorOf = ({ closingRunId, runIds }: StepLine): number | undefined => {
        const runId = closingRunId ? [closingRunId, ...[...runIds].reverse()].find((id) => runStarts.has(id)) : undefined;

        return runId === undefined ? undefined : blockStart(runStarts.get(runId)!);
    };
    const steps = stepLines.map((line, order) => ({ line, order, at: anchorOf(line) }));

    // From the end, as each insertion shifts the places after it.
    steps
        .filter(({ at }) => at !== undefined)
        .sort((a, b) => b.at! - a.at! || b.order - a.order)
        .forEach(({ line, at }) => placed.splice(at!, 0, stepsItem(line)));

    const anchoredRuns = new Set(entries.map((entry) => entry.runId).filter(Boolean));

    unplaced
        .filter((notice) => !notice.runId || !anchoredRuns.has(notice.runId))
        .forEach((notice) => placed.push({ key: `notice-${notice.seq}`, node: <RunNotice notice={notice} /> }));

    (interactions ?? []).forEach((interaction) => placed.push({
        key: `interaction-${interaction.id}`,
        node: (
            <InteractionCard
                interaction={interaction}
                sessionId={sessionId}
                // A construct request asks for the draft its run showed before it.
                constructDraft={isConstructRequest(interaction) ? latestConstructDraft(allEntries, interaction.run_id) : undefined}
            />
        ),
    }));

    // An accepted plan runs one execute run per segment of one module's items (rc.5): between one
    // segment's `run.completed` and the next one's `run.started` no run is active, but the plan is still
    // `running`. Whether it is done comes from its status, never from `run.completed`.
    const isBetweenSegments = !run && (plans ?? []).some(({ plan }) => plan.id === executingPlanId && plan.status === 'running');

    if (isSessionWorking({ run, messages, awaitedRunIds }) || isBetweenSegments) {
        placed.push({ key: 'thinking', node: <ThinkingIndicator text={run?.statusText} /> });
    }

    // A line not through yet goes with the agent's latest block, or opens the next after the user's turn.
    const moving = steps.filter(({ at }) => at === undefined).map(({ line }) => stepsItem(line));

    if (moving.length > 0) {
        const latestBlock = placed.at(-1)?.hasOwnSender
            ? -1
            : placed.findLastIndex((item, index) => !item.hasOwnSender && (index === 0 || placed[index - 1].hasOwnSender));

        placed.splice(latestBlock < 0 ? placed.length : latestBlock, 0, ...moving);
    }

    useLayoutEffect(() => {
        const element = scrollRef.current;

        if (element && stickRef.current) {
            element.scrollTop = element.scrollHeight;
        }
    });

    function handleScroll() {
        const element = scrollRef.current;

        if (element) {
            stickRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < STICK_THRESHOLD_PX;
        }
    }

    return (
        <div ref={scrollRef} className={styles.stream} onScroll={handleScroll}>
            {isLoading || history.isPending
                ? (
                    <div className={styles.loading} role="status" aria-label={t('chat.loading')}>
                        <span className={styles.skeletonUser} />
                        <span className={styles.skeletonAgent}>
                            <span className={styles.skeletonAvatar} />
                            <span className={styles.skeletonLine} />
                            <span className={styles.skeletonLine} />
                            <span className={styles.skeletonLine} />
                        </span>
                    </div>
                )
                : (
                    <ol className={styles.list}>
                        {withAgentSenders(placed).map(({ key, isDecorative, node }) => <li key={key} aria-hidden={isDecorative || undefined}>{node}</li>)}
                    </ol>
                )}
        </div>
    );
}
