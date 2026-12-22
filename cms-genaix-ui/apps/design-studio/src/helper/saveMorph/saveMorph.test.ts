import { afterEach, describe, expect, it, vi } from 'vitest';

import { morph } from './saveMorph';

describe('morph', () => {
    afterEach(() => {
        Reflect.deleteProperty(document, 'startViewTransition');
        vi.unstubAllGlobals();
    });

    it('makes the change at once without view transitions', () => {
        const update = vi.fn();

        morph(update);
        expect(update).toHaveBeenCalledOnce();
    });

    it('makes the change in a view transition, and at once with reduced motion', () => {
        const startViewTransition = vi.fn((callback: () => void) => callback());
        const update = vi.fn();

        Object.defineProperty(document, 'startViewTransition', { value: startViewTransition, configurable: true });
        vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query }));
        morph(update);
        expect(startViewTransition).toHaveBeenCalledOnce();
        expect(update).toHaveBeenCalledOnce();

        vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)', media: query }));
        morph(update);
        expect(startViewTransition).toHaveBeenCalledOnce();
        expect(update).toHaveBeenCalledTimes(2);
    });
});
