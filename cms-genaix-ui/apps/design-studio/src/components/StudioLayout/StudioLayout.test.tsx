import { QueryClient } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createWrapper } from '@shared/test/renderWithProviders';

import { StudioLayout } from './StudioLayout';

import '@/i18n';

// The layout as the root route, with a page at `/`.
function renderLayout() {
    const rootRoute = createRootRoute({ component: StudioLayout });
    const pageRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: () => <main>The page</main> });
    const router = createRouter({ routeTree: rootRoute.addChildren([pageRoute]), history: createMemoryHistory({ initialEntries: ['/'] }) });
    const Wrapper = createWrapper(new QueryClient());

    render(<Wrapper><RouterProvider router={router} /></Wrapper>);
}

describe('StudioLayout', () => {
    it('shows the topbar of the Design Studio above the page of the route', async () => {
        renderLayout();

        const home = await screen.findByRole('link', { name: 'Gentics Design Studio' });

        expect(screen.getByRole('banner')).toContainElement(home);
        expect(home).toHaveAttribute('title', 'Back to the overview');
        expect(screen.getByRole('main')).toHaveTextContent('The page');
    });
});
