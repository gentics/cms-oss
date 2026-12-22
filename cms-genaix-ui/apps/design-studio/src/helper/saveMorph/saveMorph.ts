import { flushSync } from 'react-dom';

/**
 * The view transition name the flow's button and the saving glow share (`SavingGlow`, design.md §12
 * "Speichern-Glow"), so that one morphs into the other; only one of them carries it at a time.
 */
export const SAVE_MORPH_NAME = 'studio-save';

/**
 * Makes the change `update` (a state update) as a view transition, so that the element named `SAVE_MORPH_NAME`
 * before it morphs into the one named so after it; at once without view transitions or with reduced motion.
 */
export function morph(update: () => void) {
    if (typeof document.startViewTransition !== 'function' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        update();

        return;
    }

    document.startViewTransition(() => flushSync(update));
}
