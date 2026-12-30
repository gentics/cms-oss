import { useSyncExternalStore } from 'react';

/** Phones: the breakpoint of the mockup's phone rules and of the Workspace (`AppShell`). */
export const PHONE_QUERY = '(max-width: 640px)';

function subscribe(onChange: () => void) {
    const query = window.matchMedia(PHONE_QUERY);

    query.addEventListener('change', onChange);

    return () => query.removeEventListener('change', onChange);
}

/** Whether the window is phone-sized (`PHONE_QUERY`), following changes. */
export function useIsPhone(): boolean {
    return useSyncExternalStore(subscribe, () => window.matchMedia(PHONE_QUERY).matches);
}
