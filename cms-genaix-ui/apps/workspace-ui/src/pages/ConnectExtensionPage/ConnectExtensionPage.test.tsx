import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '@shared/test/renderWithProviders';

import { ConnectExtensionPage } from './ConnectExtensionPage';

import '@/i18n';

const ID = 'abcdefghijklmnopabcdefghijklmnop';

const ALLOWED = { responseInfo: { responseCode: 'OK' }, enabled: true, allowed: true, extensionIds: [ID], tokenLifetime: 30 * 86400 };

/** Stubs `fetch`: the frontend prompt settings answer `config`, `POST /rest/admin/token` creates "secret-token". */
function stubCms(config: object) {
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
        const url = new URL(String(input), 'http://localhost');

        if (url.pathname === '/rest/frontendprompt/config') {
            return Response.json(config);
        }

        if (url.pathname === '/rest/admin/token' && init?.method === 'POST') {
            return Response.json({ responseInfo: { responseCode: 'OK' }, token: 'secret-token', name: 'frontend-prompt' });
        }

        return new Response(null, { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
}

describe('ConnectExtensionPage', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('creates a token only on "Connect" and hands it to the extension', async () => {
        const user = userEvent.setup();
        const fetchMock = stubCms(ALLOWED);
        const leave = vi.fn();

        renderWithProviders(<ConnectExtensionPage extensionId={ID} leave={leave} />);

        const connect = await screen.findByRole('button', { name: 'Connect' });

        expect(screen.getByText(/valid for 30 days/)).toBeInTheDocument();
        expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/rest/admin/token'))).toBe(false);

        await user.click(connect);

        await vi.waitFor(() => expect(leave).toHaveBeenCalledOnce());

        const target = new URL(leave.mock.calls[0]![0] as string);

        expect(target.origin).toBe(`https://${ID}.chromiumapp.org`);
        expect(new URLSearchParams(target.hash.slice(1)).get('token')).toBe('secret-token');

        const tokenCall = fetchMock.mock.calls.find(([input]) => String(input).includes('/rest/admin/token'))!;
        const body = JSON.parse(String(tokenCall[1]!.body)) as { name: string; expires: number; pruneOnExpiry: boolean };

        expect(body.name).toMatch(/^frontend-prompt-\d{4}-\d{2}-\d{2}$/);
        expect(body.pruneOnExpiry).toBe(true);
        expect(body.expires - Math.floor(Date.now() / 1000)).toBeGreaterThan(29 * 86400);
    });

    it('refuses an extension the CMS does not allow', async () => {
        stubCms(ALLOWED);

        renderWithProviders(<ConnectExtensionPage extensionId="ponmlkjihgfedcbaponmlkjihgfedcba" leave={vi.fn()} />);

        expect(await screen.findByText('This browser extension may not be connected to this CMS.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Connect' })).not.toBeInTheDocument();
    });

    it('refuses a user without the permission', async () => {
        stubCms({ ...ALLOWED, allowed: false, extensionIds: [], tokenLifetime: 0 });

        renderWithProviders(<ConnectExtensionPage extensionId={ID} leave={vi.fn()} />);

        expect(await screen.findByText(/You may not use the browser extension/)).toBeInTheDocument();
    });

    it('says when the feature is not set up', async () => {
        stubCms({ responseInfo: { responseCode: 'OK' }, enabled: false, allowed: false });

        renderWithProviders(<ConnectExtensionPage extensionId={ID} leave={vi.fn()} />);

        expect(await screen.findByText(/not set up in this CMS/)).toBeInTheDocument();
    });
});
