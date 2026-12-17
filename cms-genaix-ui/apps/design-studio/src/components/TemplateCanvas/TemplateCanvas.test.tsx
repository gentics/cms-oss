import { QueryClient } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createWrapper } from '@shared/test/renderWithProviders';

import i18n from '@/i18n';

import { TemplateCanvas } from './TemplateCanvas';

const pages = 'branches/12/design/revisions/r0002-7f3a/variants/imported/pages';
// The page files of the revision: home in German and English, kontakt and news in German only.
const files: Record<string, string> = {
    'home.de.html': '<h1>Startseite</h1>',
    'home.en.html': '<h1>Home page</h1>',
    'kontakt.de.html': '<h1>Kontakt</h1>',
    'news.de.html': '<h1>Neuigkeiten</h1>',
};

/** A CMS with the page files `names` in the revision's `pages` directory. */
function stubCms(names = Object.keys(files)) {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input) => {
        const url = String(input);

        if (url === `/rest/devtools/packages/design-studio/files-private?path=${encodeURIComponent(pages)}`) {
            return Response.json({ items: names.map((name) => ({ path: `${pages}/${name}`, name, directory: false, size: 1, lastModified: 0 })) });
        }

        const name = url.split('/').pop()!;

        return url.startsWith(`/rest/devtools/packages/design-studio/files-private/${pages}/`) && files[name]
            ? new Response(files[name])
            : Response.json({}, { status: 404 });
    }));
}

async function renderCanvas() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const result = render(<TemplateCanvas setId="12" revisionId="r0002-7f3a" variant="imported" />, { wrapper: createWrapper(queryClient) });

    await screen.findAllByRole('tab');

    return result;
}

/** The open template's frame: the only one with a title. */
const frame = () => screen.findByTitle<HTMLIFrameElement>(/^Template /);

/**
 * That the open template's frame is given the page `body`: once its bootstrap says it is ready (as `TemplateFrame`'s
 * script does), the canvas posts the page to it.
 */
async function expectShownPage(body: string) {
    const frameWindow = (await frame()).contentWindow!;
    const postMessage = vi.spyOn(frameWindow, 'postMessage').mockImplementation(() => {});

    window.dispatchEvent(new MessageEvent('message', { data: { type: 'gx-frame-ready' }, source: frameWindow }));

    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ html: `<html><head></head><body>${body}</body></html>` }), '*');
}

describe('TemplateCanvas', () => {
    afterEach(async () => {
        vi.unstubAllGlobals();
        await i18n.changeLanguage('en');
    });

    it('opens on the overview of all templates, a tab per template and none of them selected', async () => {
        stubCms();
        const { container } = await renderCanvas();

        const tabs = within(screen.getByRole('tablist', { name: 'Templates' })).getAllByRole('tab');

        expect(tabs.map((tab) => tab.textContent)).toEqual(['home', 'kontakt', 'news']);
        expect(tabs.every((tab) => tab.getAttribute('aria-selected') === 'false')).toBe(true);
        expect(screen.getAllByRole('button', { name: /^Open / }).map((button) => button.getAttribute('aria-label'))).toEqual(['Open home', 'Open kontakt', 'Open news']);
        // The thumbnails: one frame each, none named or reachable.
        await vi.waitFor(() => expect(container.querySelectorAll('iframe')).toHaveLength(3));
        expect(screen.queryByTitle(/^Template /)).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'All templates' })).not.toBeInTheDocument();
    });

    it('opens a template from its tab, its card or its button, and shows it with its position', async () => {
        const user = userEvent.setup();

        stubCms();
        const { container } = await renderCanvas();

        await user.click(screen.getByRole('tab', { name: 'kontakt' }));

        expect(screen.getByRole('tab', { name: 'kontakt' })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByText('2/3')).toBeInTheDocument();
        await expectShownPage('<h1>Kontakt</h1>');
        expect(await frame()).toHaveAttribute('sandbox', 'allow-scripts');

        await user.click(screen.getByRole('button', { name: 'All templates' }));
        await user.click(screen.getByRole('button', { name: 'Open news' }));

        expect(screen.getByText('3/3')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'All templates' }));
        await user.click(container.querySelectorAll('iframe')[0]!.parentElement!);

        expect(screen.getByText('1/3')).toBeInTheDocument();
    });

    it('opens the template a link in the page leads to, and stays where it is for any other link', async () => {
        const user = userEvent.setup();

        stubCms();
        await renderCanvas();
        await user.click(screen.getByRole('tab', { name: 'home' }));

        // As `TemplateFrame`'s script reports a click on a link.
        const clickLink = async (href: string) => {
            const source = (await frame()).contentWindow;

            act(() => {
                window.dispatchEvent(new MessageEvent('message', { data: { type: 'gx-frame-link', href }, source }));
            });
        };

        await clickLink('kontakt.html');
        expect(screen.getByRole('tab', { name: 'kontakt' })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByText('2/3')).toBeInTheDocument();

        await clickLink('https://example.com/');
        await clickLink('impressum.html');
        expect(screen.getByText('2/3')).toBeInTheDocument();

        await clickLink('/');
        expect(screen.getByText('1/3')).toBeInTheDocument();
    });

    it('opens a template at the place a link names, scrolls in the open one, and forgets the place when it is opened otherwise', async () => {
        const user = userEvent.setup();

        stubCms();
        await renderCanvas();
        await user.click(screen.getByRole('tab', { name: 'home' }));

        const clickLink = (source: Window, href: string) => act(() => {
            window.dispatchEvent(new MessageEvent('message', { data: { type: 'gx-frame-link', href }, source }));
        });
        // What the open template's frame is sent once it is ready.
        const ready = async () => {
            const frameWindow = (await frame()).contentWindow!;
            const postMessage = vi.spyOn(frameWindow, 'postMessage').mockImplementation(() => {});

            window.dispatchEvent(new MessageEvent('message', { data: { type: 'gx-frame-ready' }, source: frameWindow }));

            return { frameWindow, postMessage };
        };

        clickLink((await frame()).contentWindow!, 'kontakt.html?a=1#form');

        const kontakt = await ready();

        expect(screen.getByText('2/3')).toBeInTheDocument();
        expect(kontakt.postMessage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'gx-frame-document', hash: '#form' }), '*');

        clickLink(kontakt.frameWindow, 'kontakt.html#map');
        expect(kontakt.postMessage).toHaveBeenLastCalledWith({ type: 'gx-frame-scroll', hash: '#map' }, '*');

        await user.click(screen.getByRole('tab', { name: 'home' }));
        await user.click(screen.getByRole('tab', { name: 'kontakt' }));
        expect((await ready()).postMessage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'gx-frame-document', hash: undefined }), '*');
    });

    it('steps to the previous and next template with the arrows, wrapping around', async () => {
        const user = userEvent.setup();

        stubCms();
        await renderCanvas();
        await user.click(screen.getByRole('tab', { name: 'home' }));

        await user.click(screen.getByRole('button', { name: 'Previous template (←)' }));
        expect(screen.getByRole('tab', { name: 'news' })).toHaveAttribute('aria-selected', 'true');

        await user.click(screen.getByRole('button', { name: 'Next template (→)' }));
        expect(screen.getByRole('tab', { name: 'home' })).toHaveAttribute('aria-selected', 'true');
    });

    it('steps with ← → and goes back to the overview with Esc, but not while the tabs have the keys', async () => {
        const user = userEvent.setup();

        stubCms();
        await renderCanvas();
        await user.click(screen.getByRole('button', { name: 'Open home' }));

        await user.keyboard('{ArrowRight}');
        expect(screen.getByText('2/3')).toBeInTheDocument();

        await user.keyboard('{ArrowLeft}{ArrowLeft}');
        expect(screen.getByText('3/3')).toBeInTheDocument();

        // In the tab list the arrows move the focus between the tabs, which is the tabs' own business.
        screen.getByRole('tab', { name: 'news' }).focus();
        await user.keyboard('{ArrowRight}');
        expect(screen.getByText('3/3')).toBeInTheDocument();

        await user.keyboard('{Escape}');
        expect(screen.queryByText('3/3')).not.toBeInTheDocument();
        expect(screen.getAllByRole('button', { name: /^Open / })).toHaveLength(3);
    });

    it('leaves the keys to the set\'s panel and its splitter: arrows and Esc there change nothing on the canvas', async () => {
        const user = userEvent.setup();
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

        stubCms();
        render(
            <>
                <TemplateCanvas setId="12" revisionId="r0002-7f3a" variant="imported" />
                <aside aria-label="Panel">
                    <a href="#tag-types">Tag types</a>
                    <div role="separator" aria-label="Resize" aria-valuenow={380} tabIndex={0} />
                </aside>
            </>,
            { wrapper: createWrapper(queryClient) },
        );
        await user.click(await screen.findByRole('button', { name: 'Open home' }));

        screen.getByRole('separator', { name: 'Resize' }).focus();
        await user.keyboard('{ArrowRight}{Escape}');
        screen.getByRole('link', { name: 'Tag types' }).focus();
        await user.keyboard('{ArrowLeft}{Escape}');

        expect(screen.getByText('1/3')).toBeInTheDocument();
    });

    it('switches between desktop and mobile; in the overview the switch opens the first template', async () => {
        const user = userEvent.setup();

        stubCms();
        await renderCanvas();

        expect(screen.getByRole('button', { name: 'Desktop' })).toHaveAttribute('aria-pressed', 'true');

        await user.click(screen.getByRole('button', { name: 'Mobile' }));

        expect(screen.getByRole('button', { name: 'Mobile' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: 'Desktop' })).toHaveAttribute('aria-pressed', 'false');
        expect(screen.getByText('1/3')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Desktop' }));

        expect(screen.getByRole('button', { name: 'Desktop' })).toHaveAttribute('aria-pressed', 'true');
    });

    it('on a phone starts at Mobile and zooms a desktop page to the stage\'s width', async () => {
        const user = userEvent.setup();
        // Every observer's callback (the tabs observe too); `measure` plays the browser reporting new sizes.
        const callbacks: ((entries: ResizeObserverEntry[]) => void)[] = [];
        const measure = () => callbacks.forEach((callback) => callback([]));

        vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 640px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
        vi.stubGlobal('ResizeObserver', class {
            constructor(callback: (entries: ResizeObserverEntry[]) => void) {
                callbacks.push(callback);
            }

            observe() {}

            disconnect() {}
        });
        stubCms();
        const { container } = await renderCanvas();

        expect(screen.getByRole('button', { name: 'Mobile' })).toHaveAttribute('aria-pressed', 'true');

        // A phone 390 px wide: the stage's content is 374 px wide, 374 / 1100 of a desktop page.
        const stage = container.querySelector<HTMLElement>('[data-view]')!;

        Object.defineProperty(stage, 'clientWidth', { value: 390 });
        stage.style.padding = '8px';
        act(() => measure());
        await user.click(screen.getByRole('button', { name: 'Desktop' }));

        expect(screen.getByRole('button', { name: 'Desktop' })).toHaveAttribute('aria-pressed', 'true');
        expect(stage.style.getPropertyValue('--page-zoom')).toBe(String(374 / 1100));
    });

    it('shows each template in the UI language, else in its first language', async () => {
        const user = userEvent.setup();

        stubCms();
        await renderCanvas();
        await user.click(screen.getByRole('tab', { name: 'home' }));

        await expectShownPage('<h1>Home page</h1>');

        await user.click(screen.getByRole('tab', { name: 'kontakt' }));

        await expectShownPage('<h1>Kontakt</h1>');
    });

    it('shows the German file of a template in German', async () => {
        const user = userEvent.setup();

        await i18n.changeLanguage('de');
        stubCms();
        await renderCanvas();
        await user.click(screen.getByRole('tab', { name: 'home' }));

        await expectShownPage('<h1>Startseite</h1>');
        expect(screen.getByRole('button', { name: 'Alle Templates' })).toBeInTheDocument();
    });

    it('says when the revision has no templates, without tabs or widths', async () => {
        stubCms([]);
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

        render(<TemplateCanvas setId="12" revisionId="r0002-7f3a" variant="imported" />, { wrapper: createWrapper(queryClient) });

        expect(await screen.findByText('This version has no templates yet.')).toBeInTheDocument();
        expect(screen.queryByRole('tab')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Mobile' })).not.toBeInTheDocument();
    });
});
