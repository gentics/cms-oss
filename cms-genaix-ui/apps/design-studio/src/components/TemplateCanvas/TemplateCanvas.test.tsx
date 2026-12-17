import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWrapper } from '@shared/test/renderWithProviders';

import i18n from '@/i18n';
import { useEditingStore } from '@/store/useEditingStore';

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

/**
 * The open template's frame with its page, as `TemplateFrame`'s script has it: `sent` lists what the canvas posts to it
 * from then on, `report` posts to the canvas as the frame's script does.
 */
async function answeredFrame() {
    const frameWindow = (await frame()).contentWindow!;
    const postMessage = vi.spyOn(frameWindow, 'postMessage').mockImplementation(() => {});
    const report = (data: unknown) => act(() => {
        window.dispatchEvent(new MessageEvent('message', { data, source: frameWindow }));
    });

    report({ type: 'gx-frame-ready' });

    return {
        report,
        sent: () => postMessage.mock.calls.map(([message]) => message as { type: string } & Record<string, unknown>),
        commands: () => postMessage.mock.calls.map(([message]) => message as Record<string, unknown>).filter((message) => message.type === 'gx-frame-command').map((message) => message.command),
    };
}

const viewport = { width: 1000, height: 700 };

describe('TemplateCanvas', () => {
    // jsdom has no pointer capture, which a press on the stage starts while editing (the drag frame).
    beforeEach(() => {
        HTMLElement.prototype.setPointerCapture = vi.fn();
    });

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

    it('starts a template in editing mode; the pencil beside the widths turns it off and on, also for the next template', async () => {
        const user = userEvent.setup();

        stubCms();
        await renderCanvas();
        expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Open home' }));

        const pencil = screen.getByRole('button', { name: 'Edit' });
        let page = await answeredFrame();

        expect(pencil).toHaveAttribute('aria-pressed', 'true');
        expect(pencil).toHaveAttribute('title', 'Stop editing');
        expect(page.sent()[0]).toMatchObject({ type: 'gx-frame-document', editing: { isEditing: true } });

        await user.click(pencil);
        expect(pencil).toHaveAttribute('aria-pressed', 'false');
        expect(pencil).toHaveAttribute('title', 'Edit');
        expect(page.sent().at(-1)).toMatchObject({ type: 'gx-frame-editing', settings: { isEditing: false } });

        await user.click(screen.getByRole('button', { name: 'Next template (→)' }));
        page = await answeredFrame();
        expect(screen.getByRole('button', { name: 'Edit' })).toHaveAttribute('aria-pressed', 'false');
        expect(page.sent()[0]).toMatchObject({ type: 'gx-frame-document', editing: { isEditing: false } });

        await user.click(screen.getByRole('button', { name: 'Edit' }));
        expect(page.sent().at(-1)).toMatchObject({ type: 'gx-frame-editing', settings: { isEditing: true } });
    });

    it('shows a bar over the selection the frame reports, with "Select parent" when there is one, and sends its commands', async () => {
        const user = userEvent.setup();

        stubCms();
        await renderCanvas();
        await user.click(screen.getByRole('button', { name: 'Open home' }));

        const page = await answeredFrame();

        page.report({ type: 'gx-frame-selection', count: 0, canSelectParent: false, rect: null, viewport, ids: [] });
        expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();

        // Room above the selection, in the left half: above it, at its left edge.
        page.report({ type: 'gx-frame-selection', count: 2, canSelectParent: true, rect: { top: 200, left: 40, width: 300, height: 80 }, viewport, ids: [1, 2] });

        const bar = screen.getByRole('toolbar', { name: '2 selected' });

        expect(bar).toHaveStyle({ top: '148px', left: '40px' });

        await user.click(within(bar).getByRole('button', { name: 'Select parent' }));
        await user.click(within(bar).getByRole('button', { name: 'Clear selection' }));
        expect(page.commands()).toEqual(['parent', 'clear']);

        // No room above, in the right half: below it, at its right edge; no parent to select.
        page.report({ type: 'gx-frame-selection', count: 1, canSelectParent: false, rect: { top: 10, left: 700, width: 200, height: 40 }, viewport, ids: [1] });
        expect(screen.getByRole('toolbar', { name: '1 selected' })).toHaveStyle({ top: '58px', right: '100px' });
        expect(screen.queryByRole('button', { name: 'Select parent' })).not.toBeInTheDocument();
    });

    it('clears the selection with Esc before it goes to the overview, with a click beside the page, and selects all with A', async () => {
        const user = userEvent.setup();

        stubCms();
        const { container } = await renderCanvas();

        await user.click(screen.getByRole('button', { name: 'Open home' }));

        const page = await answeredFrame();

        await user.keyboard('a');
        page.report({ type: 'gx-frame-selection', count: 4, canSelectParent: false, rect: { top: 100, left: 0, width: 800, height: 400 }, viewport, ids: [1, 2, 3, 4] });

        await user.keyboard('{Escape}');
        expect(screen.getByText('1/3')).toBeInTheDocument();

        page.report({ type: 'gx-frame-selection', count: 4, canSelectParent: false, rect: { top: 100, left: 0, width: 800, height: 400 }, viewport, ids: [1, 2, 3, 4] });
        await user.click(container.querySelector('[data-view="template"]')!);
        expect(page.commands()).toEqual(['all', 'clear', 'clear']);

        page.report({ type: 'gx-frame-selection', count: 0, canSelectParent: false, rect: null, viewport, ids: [] });
        await user.keyboard('{Escape}');
        expect(screen.queryByText('1/3')).not.toBeInTheDocument();
    });

    it('steps and goes back to the overview with the keys the page passes on while it has the focus', async () => {
        const user = userEvent.setup();

        stubCms();
        await renderCanvas();
        await user.click(screen.getByRole('button', { name: 'Open home' }));

        let page = await answeredFrame();

        page.report({ type: 'gx-frame-key', key: 'ArrowLeft' });
        expect(screen.getByText('3/3')).toBeInTheDocument();

        page = await answeredFrame();
        page.report({ type: 'gx-frame-key', key: 'Escape' });
        expect(screen.queryByText('3/3')).not.toBeInTheDocument();
    });

    it('drops the selection and its bar when editing is turned off, and selects nothing with A then', async () => {
        const user = userEvent.setup();

        stubCms();
        await renderCanvas();
        await user.click(screen.getByRole('button', { name: 'Open home' }));

        const page = await answeredFrame();

        page.report({ type: 'gx-frame-selection', count: 1, canSelectParent: true, rect: { top: 100, left: 40, width: 100, height: 40 }, viewport, ids: [1] });
        expect(screen.getByRole('toolbar', { name: '1 selected' })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Edit' }));
        expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();

        await user.keyboard('a');
        expect(page.commands()).toEqual([]);
    });

    it('shares the open template, its elements, the hovered one and the commands with the panel, and starts over when it goes', async () => {
        const user = userEvent.setup();

        stubCms();
        const { unmount } = await renderCanvas();

        expect(useEditingStore.getState().templateKey).toBeNull();
        await user.click(screen.getByRole('button', { name: 'Open home' }));
        expect(useEditingStore.getState().templateKey).toBe('home');

        const page = await answeredFrame();
        const elements = [{ id: 1, parentId: null, tag: 'h1', kind: 'heading', text: 'Startseite', hasBackground: false }];

        page.report({ type: 'gx-frame-tree', elements });
        page.report({ type: 'gx-frame-hover', id: 1 });
        expect(useEditingStore.getState()).toMatchObject({ elements, hoveredId: 1 });

        act(() => useEditingStore.getState().send({ name: 'toggle', id: 1 }));
        expect(page.sent().at(-1)).toEqual({ type: 'gx-frame-command', command: 'toggle', id: 1 });

        await user.click(screen.getByRole('tab', { name: 'news' }));
        expect(useEditingStore.getState()).toMatchObject({ templateKey: 'news', elements: [], hoveredId: null });

        await user.click(screen.getByRole('button', { name: 'Edit' }));
        expect(useEditingStore.getState().isEditing).toBe(false);

        unmount();
        expect(useEditingStore.getState()).toMatchObject({ isEditing: true, templateKey: null, command: null });
    });

    it('adds what a drag frame begun beside the page covers of it, without clearing the selection on its click', async () => {
        const user = userEvent.setup();

        stubCms();
        const { container } = await renderCanvas();
        await user.click(screen.getByRole('button', { name: 'Open home' }));

        const page = await answeredFrame();
        const stage = container.querySelector<HTMLElement>('[data-view]')!;
        const areas = () => page.sent().filter((message) => message.command === 'area').map((message) => message.area);

        // The stage at the window's top left, 1000 × 800; the page's frame 800 × 700 in it, at (100, 60).
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            return this.tagName === 'IFRAME' ? DOMRect.fromRect({ x: 100, y: 60, width: 800, height: 700 })
                : this === stage ? DOMRect.fromRect({ x: 0, y: 0, width: 1000, height: 800 }) : DOMRect.fromRect();
        });
        page.report({ type: 'gx-frame-selection', count: 1, canSelectParent: false, rect: { top: 10, left: 10, width: 100, height: 40 }, viewport, ids: [1] });

        const drag = (from: [number, number], to: [number, number], init: PointerEventInit = {}, target: Element = stage) => {
            fireEvent.pointerDown(target, { pointerId: 1, button: 0, pointerType: 'mouse', clientX: from[0], clientY: from[1], ...init });
            fireEvent.pointerMove(stage, { pointerId: 1, clientX: to[0], clientY: to[1] });
        };
        const marquee = () => container.querySelector<HTMLElement>('[class*="marquee"]');

        // From beside the page, left of it, to the middle of the page: from the page's left edge.
        drag([50, 100], [500, 450]);
        expect(marquee()).toHaveStyle({ left: '50px', top: '100px', width: '450px', height: '350px' });
        fireEvent.pointerUp(stage, { pointerId: 1, clientX: 500, clientY: 450 });
        fireEvent.click(stage);
        expect(marquee()).toBeNull();
        expect(areas()).toEqual([{ left: 0, top: expect.closeTo(40 / 700), width: 0.5, height: expect.closeTo(350 / 700) }]);
        expect(page.commands()).toEqual(['area']);

        // Less than 5 px, beside the page only, from a button, by touch: no area.
        drag([50, 100], [53, 103]);
        fireEvent.pointerUp(stage, { pointerId: 1 });
        drag([10, 10], [90, 50]);
        fireEvent.pointerUp(stage, { pointerId: 1 });
        drag([50, 100], [500, 450], {}, screen.getByRole('button', { name: 'Desktop' }));
        fireEvent.pointerUp(stage, { pointerId: 1 });
        drag([50, 100], [500, 450], { pointerType: 'touch' });
        fireEvent.pointerUp(stage, { pointerId: 1 });
        expect(areas()).toHaveLength(1);

        // Not with editing off.
        await user.click(screen.getByRole('button', { name: 'Edit' }));
        drag([50, 100], [500, 450]);
        expect(marquee()).toBeNull();
        fireEvent.pointerUp(stage, { pointerId: 1 });
        expect(areas()).toHaveLength(1);
    });

    it('keeps the selection bar\'s size on a phone, where a desktop page is zoomed, and places it in the screen\'s pixels', async () => {
        const user = userEvent.setup();
        const callbacks: ((entries: ResizeObserverEntry[]) => void)[] = [];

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
        const stage = container.querySelector<HTMLElement>('[data-view]')!;

        // A stage 374 px wide inside: the desktop page at 374 / 1100.
        Object.defineProperty(stage, 'clientWidth', { value: 390 });
        stage.style.padding = '8px';
        act(() => callbacks.forEach((callback) => callback([])));
        await user.click(screen.getByRole('button', { name: 'Desktop' }));

        const zoom = 374 / 1100;
        const page = await answeredFrame();

        // In the page 200 px from its top, 40 px from its left: 68 and 13.6 px on the screen; the bar 8 + 44 px above.
        page.report({ type: 'gx-frame-selection', count: 1, canSelectParent: false, rect: { top: 200, left: 40, width: 300, height: 80 }, viewport: { width: 1100, height: 800 }, ids: [1] });

        const bar = screen.getByRole('toolbar', { name: '1 selected' });

        expect(bar.style.top).toBe(`${200 * zoom - 8 - 44}px`);
        expect(bar.style.left).toBe(`${40 * zoom}px`);
        expect(bar.style.getPropertyValue('zoom')).toBe(String(1 / zoom));

        // Mobile is not zoomed: the bar as on a desktop.
        await user.click(screen.getByRole('button', { name: 'Mobile' }));
        page.report({ type: 'gx-frame-selection', count: 1, canSelectParent: false, rect: { top: 200, left: 40, width: 300, height: 80 }, viewport: { width: 374, height: 700 }, ids: [1] });
        expect(screen.getByRole('toolbar', { name: '1 selected' }).style.top).toBe(`${200 - 8 - 44}px`);
        expect(screen.getByRole('toolbar', { name: '1 selected' }).style.getPropertyValue('zoom')).toBe('');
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
