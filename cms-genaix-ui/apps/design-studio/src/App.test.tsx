import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { UiProvider } from '@shared/components/ui/provider';

import i18n from '@/i18n';

import App from './App';

const cmsUser = { id: 3, login: 'designer', firstName: 'Dee', lastName: 'Signer' };

/** Answers like a CMS: `GET /rest/user/me` with `me` (`401` without), no Keycloak, a login; GenAIx's `GET /me`. */
function stubCms({ me }: { me?: typeof cmsUser } = {}) {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input) => {
        const url = String(input);

        if (url === '/rest/user/me') {
            return Promise.resolve(me ? Response.json({ user: me }) : new Response('', { status: 401 }));
        }

        // GenAIx: a user who may start the design workflow (DesignAccessGate).
        if (url === '/rest/proxy/genaix/me') {
            return Promise.resolve(Response.json({
                installation: { id: '7c1f0a52-6b84-4e3d-9a77-2f5e8c1b40d9', name: 'test', cms_base_url: 'https://cms.example.com' },
                user: { subject: 'sub_test' },
                mcp_connections: [],
                capabilities: { workflows: ['design_create'], upload_max_bytes: 26214400, models: [] },
            }));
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

        expect(await screen.findByRole('heading', { level: 1, name: 'Template sets' })).toBeInTheDocument();
    });

    it('shows the Studio login without a CMS session and the start page once logged in', async () => {
        const user = userEvent.setup();
        const fetchMock = stubCms();

        renderApp();

        expect(await screen.findByRole('heading', { level: 1, name: 'Gentics Design Studio' })).toBeInTheDocument();

        await user.type(screen.getByLabelText('User name'), 'designer');
        await user.type(screen.getByLabelText('Password'), 'secret');
        await user.click(screen.getByRole('button', { name: 'Log in' }));

        expect(await screen.findByRole('heading', { level: 1, name: 'Template sets' })).toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledWith('/rest/auth/login', expect.objectContaining({ method: 'POST', body: JSON.stringify({ login: 'designer', password: 'secret' }) }));
    });
});
