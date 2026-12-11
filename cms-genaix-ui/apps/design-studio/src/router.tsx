import { createHashHistory, createRootRoute, createRoute, createRouter, Outlet } from '@tanstack/react-router';

import { StartPage } from '@/pages/StartPage/StartPage';

const rootRoute = createRootRoute({
    component: Outlet,
});

const startRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: StartPage,
});

export const routeTree = rootRoute.addChildren([startRoute]);

// Hash history, like the Workspace and the CMS's own UIs: the app works under whatever path the CMS
// serves it from (`/studio/`), and a reload never asks the CMS for a path it has no file for.
export const router = createRouter({ routeTree, history: createHashHistory() });

declare module '@tanstack/react-router' {
    interface Register {
        router: typeof router;
    }
}
