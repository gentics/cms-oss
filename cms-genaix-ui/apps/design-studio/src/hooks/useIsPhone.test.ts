import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PHONE_QUERY, useIsPhone } from './useIsPhone';

/** A window whose width can change: `setPhone` changes it and tells the listeners of `PHONE_QUERY`. */
function stubWindow(isPhone: boolean) {
    let matches = isPhone;
    const listeners = new Set<() => void>();

    vi.stubGlobal('matchMedia', (query: string) => ({
        get matches() {
            return query === PHONE_QUERY && matches;
        },
        media: query,
        addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    }));

    return {
        listeners,
        setPhone(next: boolean) {
            matches = next;
            listeners.forEach((listener) => listener());
        },
    };
}

describe('useIsPhone', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('is true at most 640 px wide, false wider', () => {
        stubWindow(true);
        expect(renderHook(() => useIsPhone()).result.current).toBe(true);

        stubWindow(false);
        expect(renderHook(() => useIsPhone()).result.current).toBe(false);
    });

    it('follows the window when it gets wider or narrower, and stops listening when unmounted', () => {
        const screenSize = stubWindow(false);
        const { result, unmount } = renderHook(() => useIsPhone());

        act(() => screenSize.setPhone(true));
        expect(result.current).toBe(true);

        act(() => screenSize.setPhone(false));
        expect(result.current).toBe(false);

        unmount();
        expect(screenSize.listeners.size).toBe(0);
    });
});
