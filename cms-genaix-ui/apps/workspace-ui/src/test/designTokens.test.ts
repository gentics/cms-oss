import { describe, expect, it } from 'vitest';

import { findViolations } from '@shared/test/designTokens';

// The Workspace's own CSS Modules; the rules and their test live in libs/shared/src/test.
const modules = import.meta.glob<string>('/src/**/*.module.css', { query: '?raw', import: 'default', eager: true });

describe('Design tokens in CSS Modules', () => {
    it('finds CSS Modules to check', () => {
        expect(Object.keys(modules).length).toBeGreaterThan(0);
    });

    it.each(Object.entries(modules))('%s uses only tokens', (_path, css) => {
        expect(findViolations(css)).toEqual([]);
    });
});
