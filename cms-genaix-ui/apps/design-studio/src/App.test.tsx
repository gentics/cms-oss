import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { UiProvider } from '@shared/components/ui/provider';

import i18n from '@/i18n';

import App from './App';

const cmsUser = { id: 3, login: 'designer', firstName: 'Dee', lastName: 'Signer' };

/** Answers like a CMS: `GET /rest/user/me` with `me` (`401` without), no Keycloak, a login. */
function stubCms({ me }: { me?: typeof cmsUser } = {}) {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input) => {
        const url = String(input);

        if (url === '/rest/user/me') {
            return Promise.resolve(me ? Response.json({ user: me }) : new Response('', { status: 401 }));
        }

        if (url === '/rest/keycloak') {
            return Promise.resolve(new Response('', { status: 404 }));
        }

        if (url === '/rest/auth/login') {
            return Promise.resolve(Response.json({ responseInfo: { responseCode: 'OK' }, user: cmsUser }));
        }

        return Promise.resolve(Response.json({ responseInfo: { responseCode: 'OK' } }));
    });

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
}

function renderApp() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    return render(
        <QueryClientProvider client={queryClient}>
            <UiProvider>
                <App />
            </UiProvider>
        </QueryClientProvider>,
    );
}

describe('App', () => {
    afterEach(async () => {
        vi.unstubAllGlobals();
        document.documentElement.lang = 'en';
        await i18n.changeLanguage('en');
    });

    // The router resolves the route asynchronously, so the page is awaited with findByRole.
    it('renders the start page at / with a CMS session', async () => {
        stubCms({ me: cmsUser });
        renderApp();

        expect(await screen.findByRole('heading', { level: 1, name: 'Design Studio' })).toBeInTheDocument();
    });

    it('shows the Studio login without a CMS session and the start page once logged in', async () => {
        const user = userEvent.setup();
        const fetchMock = stubCms();

        renderApp();

        expect(await screen.findByRole('heading', { level: 1, name: 'Gentics Design Studio' })).toBeInTheDocument();

        await user.type(screen.getByLabelText('User name'), 'designer');
        await user.type(screen.getByLabelText('Password'), 'secret');
        await user.click(screen.getByRole('button', { name: 'Log in' }));

        expect(await screen.findByRole('heading', { level: 1, name: 'Design Studio' })).toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledWith('/rest/auth/login', expect.objectContaining({ method: 'POST', body: JSON.stringify({ login: 'designer', password: 'secret' }) }));
    });
});
