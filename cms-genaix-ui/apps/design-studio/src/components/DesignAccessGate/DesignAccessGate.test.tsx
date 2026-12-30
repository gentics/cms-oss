import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { UiProvider } from '@shared/components/ui/provider';

import i18n from '@/i18n';

import { DesignAccessGate } from './DesignAccessGate';

/** A `Me` of the contract whose `capabilities.workflows` is `workflows`. */
function me(workflows: string[]) {
    return {
        installation: { id: '7c1f0a52-6b84-4e3d-9a77-2f5e8c1b40d9', name: 'test', cms_base_url: 'https://cms.example.com' },
        user: { subject: 'sub_test' },
        mcp_connections: [],
        capabilities: { workflows, upload_max_bytes: 26214400, models: [] },
    };
}

function stubMe(response: Response) {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response);

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
}

function renderGate() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    return render(
        <QueryClientProvider client={queryClient}>
            <UiProvider>
                <DesignAccessGate>
                    <p>The Studio</p>
                </DesignAccessGate>
            </UiProvider>
        </QueryClientProvider>,
    );
}

describe('DesignAccessGate', () => {
    afterEach(async () => {
        vi.unstubAllGlobals();
        await i18n.changeLanguage('en');
    });

    it('shows the Studio to a user who may start design_create, asking GET /me', async () => {
        const fetchMock = stubMe(Response.json(me(['content_create', 'design_create'])));

        renderGate();

        expect(await screen.findByText('The Studio')).toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledWith('/rest/proxy/genaix/me', expect.anything());
    });

    it('shows a notice instead of the Studio to a user who may not start design_create', async () => {
        stubMe(Response.json(me(['content_create', 'design_promote'])));

        renderGate();

        expect(await screen.findByRole('heading', { level: 1, name: 'You can’t use the Design Studio' })).toBeInTheDocument();
        expect(screen.getByText('The Design Studio is only for users with template rights. Ask your administrator if you need access.')).toBeInTheDocument();
        expect(screen.queryByText('The Studio')).not.toBeInTheDocument();
    });

    it('shows the notice in German', async () => {
        await i18n.changeLanguage('de');
        stubMe(Response.json(me([])));

        renderGate();

        expect(await screen.findByRole('heading', { level: 1, name: 'Sie können das Design Studio nicht nutzen' })).toBeInTheDocument();
    });

    it('says that the access could not be checked when GET /me fails, not that the user has no access', async () => {
        stubMe(Response.json(
            { type: 'about:blank', title: 'Forbidden', status: 403, code: 'forbidden' },
            { status: 403, headers: { 'Content-Type': 'application/problem+json' } },
        ));

        renderGate();

        expect(await screen.findByRole('alert')).toHaveTextContent('Your access to the Design Studio could not be checked.');
        expect(screen.queryByText('You can’t use the Design Studio')).not.toBeInTheDocument();
        expect(screen.queryByText('The Studio')).not.toBeInTheDocument();
    });
});
