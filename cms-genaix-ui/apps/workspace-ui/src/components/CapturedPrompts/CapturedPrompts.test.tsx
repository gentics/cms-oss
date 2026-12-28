import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '@shared/test/renderWithProviders';

import { useSessionArchiveStore } from '@/store/useSessionArchiveStore';
import { sessionFixture, stubSessionRoutes } from '@/test/genaixSessions';

import { CapturedPrompts } from './CapturedPrompts';

import '@/i18n';

describe('CapturedPrompts', () => {
    beforeEach(() => {
        useSessionArchiveStore.setState({ hiddenIds: [] });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('lists the sessions of captured prompts whose plan waits for approval', async () => {
        const fetchMock = stubSessionRoutes(() => ({
            items: [sessionFixture({ id: 's-1', title: 'Fix the opening hours' }), sessionFixture({ id: 's-2', title: 'New claim' })],
            next_cursor: null,
        }));

        renderWithProviders(<CapturedPrompts />);

        expect(await screen.findByRole('heading', { name: 'Captured on the portal (2)' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Fix the opening hours/ })).toHaveAttribute('href', '/sessions/s-1');

        const url = new URL(String(fetchMock.mock.calls[0]![0]), 'http://localhost');

        expect(url.searchParams.getAll('label')).toEqual(['frontend-prompt']);
        expect(url.searchParams.getAll('plan_status')).toEqual(['proposed']);
    });

    it('shows nothing without such sessions', async () => {
        const fetchMock = stubSessionRoutes(() => ({ items: [], next_cursor: null }));

        const { container } = renderWithProviders(<CapturedPrompts />);

        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
        expect(container.querySelector('section')).toBeNull();
    });
});
