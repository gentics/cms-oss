import { create } from 'zustand';

/**
 * GenAIx decomposing the open set (mockup `decompose`, `hProposeRest`, `revealing`), shared by the panel (its button
 * and progress, `DecomposeAi`) and the page and Tag types list (which leave out the tag types not revealed yet):
 * `running` while GenAIx works (the run's latest `status` text), then `revealing` the tag types it proposed one by one
 * (mockup `revealComponents`), then `idle` again. It also holds what stops it: the run's ids for "Cancel", the event
 * stream's controller and the reveal's timers.
 */
interface DecomposeState {
    phase: 'idle' | 'running' | 'revealing';
    /** The run's latest `status` text; `null` before the first one. */
    statusText: string | null;
    sessionId: string | null;
    runId: string | null;
    /** The tag types proposed, in the order they appear, and how many have appeared. */
    reveal: { ids: string[]; shown: number } | null;
    /** Stops following the run's events; once the run has completed, waiting for its new revision. */
    controller: AbortController | null;
    timers: number[];
    /** GenAIx was asked; its events are followed with `controller`. */
    running: (controller: AbortController) => void;
    /** The run GenAIx started, for "Cancel". */
    setRun: (sessionId: string, runId: string) => void;
    setStatusText: (text: string) => void;
    /** Reveals `ids` one by one, from none. */
    revealing: (ids: string[]) => void;
    showNext: () => void;
    addTimer: (timer: number) => void;
    /** Stops everything (the stream, the reveal) and is idle again. */
    reset: () => void;
}

const idle = { phase: 'idle' as const, statusText: null, sessionId: null, runId: null, reveal: null, controller: null, timers: [] };

export const useDecomposeStore = create<DecomposeState>((set, get) => ({
    ...idle,

    running: (controller) => set({ ...idle, phase: 'running', controller }),
    setRun: (sessionId, runId) => set({ sessionId, runId }),
    setStatusText: (statusText) => set({ statusText }),
    revealing: (ids) => set({ phase: 'revealing', statusText: null, reveal: { ids, shown: 0 } }),
    showNext: () => set(({ reveal }) => (reveal ? { reveal: { ...reveal, shown: Math.min(reveal.shown + 1, reveal.ids.length) } } : {})),
    addTimer: (timer) => set(({ timers }) => ({ timers: [...timers, timer] })),
    reset: () => {
        const { controller, timers } = get();

        controller?.abort();
        timers.forEach((timer) => window.clearTimeout(timer));
        set(idle);
    },
}));

/**
 * The tag types proposed that have not appeared yet (mockup `hRevealed`), of the store's `reveal`; none unless revealing.
 * Select `reveal` and pass it here: a new array as a selector's result would render on every change.
 */
export function hiddenIds(reveal: DecomposeState['reveal']): string[] {
    return reveal ? reveal.ids.slice(reveal.shown) : [];
}
