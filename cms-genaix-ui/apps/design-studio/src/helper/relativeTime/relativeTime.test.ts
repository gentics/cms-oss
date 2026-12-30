import { describe, expect, it } from 'vitest';

import { formatRelativeTime } from './relativeTime';

const now = new Date('2026-12-14T12:00:00Z');
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

describe('formatRelativeTime', () => {
    it('says now under a minute', () => {
        expect(formatRelativeTime(ago(0.4), 'en', now)).toBe('now');
        expect(formatRelativeTime(ago(0.4), 'de', now)).toBe('jetzt');
    });

    it('counts minutes below an hour', () => {
        expect(formatRelativeTime(ago(5), 'en', now)).toBe('5 min. ago');
        expect(formatRelativeTime(ago(59), 'de', now)).toBe('vor 59 Min.');
    });

    it('counts hours below a day', () => {
        expect(formatRelativeTime(ago(120), 'en', now)).toBe('2 hr. ago');
        expect(formatRelativeTime(ago(23 * 60), 'de', now)).toBe('vor 23 Std.');
    });

    it('counts days beyond, with yesterday for one', () => {
        expect(formatRelativeTime(ago(24 * 60), 'en', now)).toBe('yesterday');
        expect(formatRelativeTime(ago(3 * 24 * 60), 'en', now)).toBe('3 days ago');
        expect(formatRelativeTime(ago(3 * 24 * 60), 'de', now)).toBe('vor 3 Tagen');
    });
});
