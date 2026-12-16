import { QueryClient } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createWrapper } from '@shared/test/renderWithProviders';

import { TemplateFrame } from './TemplateFrame';

import '@/i18n';

const path = 'branches/12/design/revisions/r0002-7f3a/pages/home.de.html';
const html = '<link rel="stylesheet" href="../assets/site.css"><h1>Willkommen</h1><script>document.title = "x"</script>';

function stubPage() {
    const fetchMock = vi.fn<typeof fetch>(async (url) => String(url).endsWith('site.css')
        ? new Response('h1 { color: red }', { headers: { 'Content-Type': 'text/css' } })
        : new Response(html));

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
}

function renderFrame(variant?: 'page' | 'thumbnail') {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    return render(<TemplateFrame setId="12" name="home" path={path} variant={variant} />, { wrapper: createWrapper(queryClient) });
}

// As the frame's bootstrap script does once it runs.
function postReady(source: MessageEventSource | null) {
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'gx-frame-ready' }, source }));
}

describe('TemplateFrame', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('shows a frame sandboxed to scripts only, without the same origin, that starts with its bootstrap, not the page', async () => {
        const fetchMock = stubPage();

        renderFrame();

        const frame = await screen.findByTitle('Template home');

        expect(frame.tagName).toBe('IFRAME');
        expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
        expect(frame.getAttribute('srcdoc')).toContain('gx-frame-ready');
        expect(frame.getAttribute('srcdoc')).not.toContain('Willkommen');
        expect(frame).not.toHaveAttribute('src');
        expect(fetchMock).toHaveBeenCalledWith(`/rest/devtools/packages/design-studio/files-private/${path}`, expect.anything());
        expect(fetchMock).toHaveBeenCalledWith('/rest/devtools/packages/design-studio/files-private/branches/12/design/revisions/r0002-7f3a/assets/site.css', expect.anything());
    });

    it('posts the page with its files to its own frame once it is ready, once, and to no other window', async () => {
        stubPage();
        renderFrame();

        const frame = await screen.findByTitle<HTMLIFrameElement>('Template home');
        const frameWindow = frame.contentWindow!;
        const postMessage = vi.spyOn(frameWindow, 'postMessage').mockImplementation(() => {});

        postReady(window);
        expect(postMessage).not.toHaveBeenCalled();

        postReady(frameWindow);
        postReady(frameWindow);

        expect(postMessage).toHaveBeenCalledTimes(1);
        expect(postMessage).toHaveBeenCalledWith({
            type: 'gx-frame-document',
            nonce: expect.any(String),
            html: expect.stringMatching(/<link rel="stylesheet" href="gx-file:[0-9a-f-]+\/0"><\/head><body><h1>Willkommen<\/h1>/),
            // The stylesheet's file, by its type and size: on Node 22 `Response.blob()` gives Node's own `Blob`, not
            // the class jsdom puts in this test's global scope.
            files: [{ blob: expect.objectContaining({ type: 'text/css', size: 17 }), css: 'h1 { color: red }' }],
        }, '*');
    });

    it('keeps a thumbnail out of reach of the keyboard and screen readers', async () => {
        stubPage();

        const { container } = renderFrame('thumbnail');

        await vi.waitFor(() => expect(container.querySelector('iframe')).not.toBeNull());

        const frame = container.querySelector('iframe')!;

        expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
        expect(frame).toHaveAttribute('tabindex', '-1');
        expect(frame).toHaveAttribute('aria-hidden', 'true');
        expect(frame).toHaveAttribute('inert');
    });
});
