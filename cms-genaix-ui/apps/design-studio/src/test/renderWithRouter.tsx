import { QueryClient } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';

import { createWrapper } from '@shared/test/renderWithProviders';

import { routeTree } from '@/router';

/**
 * Renders `ui` with `queryClient`, `UiProvider` and a memory router at `/` that knows the Studio's paths, so `Link`s
 * work and `router.state.location` shows where one led. The router renders asynchronously: query with `findBy…` first.
 */
export function renderWithRouter(ui: ReactElement, { queryClient = new QueryClient() }: { queryClient?: QueryClient } = {}) {
    const rootRoute = createRootRoute({ component: () => <>{ui}<Outlet /></> });
    const tree = rootRoute.addChildren(['/', '/sets/$setId'].map((path) => (
        createRoute({ getParentRoute: () => rootRoute, path, component: () => null })
    )));
    const router = createRouter({ routeTree: tree, history: createMemoryHistory({ initialEntries: ['/'] }) });
    const Wrapper = createWrapper(queryClient);

    return { router, queryClient, ...render(<Wrapper><RouterProvider router={router} /></Wrapper>) };
}

/** Renders the Studio's own routes at `path`, as the app does, with a memory history. */
export function renderRoute(path: string, { queryClient = new QueryClient() }: { queryClient?: QueryClient } = {}) {
    const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [path] }) });
    const Wrapper = createWrapper(queryClient);

    return { router, queryClient, ...render(<Wrapper><RouterProvider router={router} /></Wrapper>) };
}
