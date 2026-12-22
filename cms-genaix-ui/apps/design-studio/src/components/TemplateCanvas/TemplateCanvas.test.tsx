import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWrapper } from '@shared/test/renderWithProviders';

import { useTemplateSet } from '@/hooks/useTemplateSetQueries';
import i18n from '@/i18n';
import { useEditingStore } from '@/store/useEditingStore';

import { TemplateCanvas } from './TemplateCanvas';

// The GenAIx session's CMS credential has tests of its own (`sessionAuthorization.test.ts`).
vi.mock('@shared/helper/sessionAuthorization/sessionAuthorization', () => ({
    ensureSessionCmsAuthorization: vi.fn(),
    newSessionCmsAuthorization: vi.fn(),
}));

// The check is a mock in the Studio (`checkTemplateSet`, 2 s, always passes, tested with the service); here it is the
// check with GenAIx it will be (`releaseDesignPlan`), so that the canvas's handling of a refusal is tested too.
vi.mock('@/services/templateSetService/templateSetService', async (importOriginal) => {
    const original = await importOriginal<typeof import('@/services/templateSetService/templateSetService')>();

    return { ...original, checkTemplateSet: original.releaseDesignPlan };
});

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

describe('TemplateCanvas saving', () => {
    const root = '/rest/devtools/packages/design-studio/files-private';
    const revisionDir = 'branches/12/design/revisions/r0002-7f3a';

    const repaired = { contentRepository: { id: 3, checkStatus: 'ok', checkResult: '' }, responseInfo: { responseCode: 'OK' } };
    const designPlan = { id: 'p1', workflows: ['design_create'], status: 'done', version: 1, summary: 'Design', created_at: '2026-12-22T08:00:00Z' };
    const released = () => Response.json({ ...designPlan, status: 'released' });
    const warning = { id: 'design_create/chk-accessibility', label: 'Accessibility', severity: 'warn', blocking: false, message: 'Contrast undecided on rg-hero', source: { type: 'gate' } };
    const blocking = { id: 'design_create/chk-tag_types', label: 'Tag types', severity: 'fail', blocking: true, message: 'Template home is missing', source: { type: 'gate' } };

    // GenAIx's refusal of a `release` by its quality gates: every failing check, the warnings acknowledgeable.
    function refused(checks: object[], acknowledgeable: string[]) {
        return Response.json(
            { type: 'about:blank', title: 'Quality gate failed', status: 409, genaix_code: 'quality_gate_failed', failing_checks: checks, failing_gates: [], acknowledgeable_checks: acknowledgeable },
            { status: 409 },
        );
    }

    /**
     * A CMS with set 12 (node 41, publishing into content repository 3) and its page files, whose revision's
     * `decomposition.json` has `pageTypes`, and `portals` assigned to node 41. Its package storage keeps what is
     * uploaded and lists and serves it. Every write succeeds; templates are created with ids from 88 up; the repair
     * answers `repair` once it resolves; the merge of branch 12 has `merge`'s conflicts (`409`) or succeeds. Behind its
     * GenAIx proxy the user has the design session `s1` of the set with the design plan `p1`, whose `release` (the check)
     * answers `release`, given the request's body. Returns the requests, as `METHOD url`.
     */
    function stubSaveCms({ pageTypes = [], portals = [{ id: 4, keyword: 'website', name: 'Website', type: 'Java' }], repair = Promise.resolve(repaired), merge = { conflicts: [] }, release = released }: { pageTypes?: object[]; portals?: object[]; repair?: Promise<object>; merge?: { conflicts: object[] }; release?: (body: unknown) => Response | Promise<Response> } = {}) {
        const requests: string[] = [];
        const stored = new Map<string, string>([
            ['branches/12/design/design.json', JSON.stringify({
                set_id: '12', name: 'Nordlicht', status: 'reviewed', variant: 'imported', branch_id: 12, node_id: 41, current_revision: 'r0002-7f3a',
                revisions: [{ id: 'r0002-7f3a', previous: null, label: 'Imported site.zip', by: 'ui', at: '2026-12-18T00:00:00Z' }],
            })],
            [`${revisionDir}/decomposition.json`, JSON.stringify({ revision_id: 'r0002-7f3a', page_types: pageTypes, tag_types: [] })],
            ...Object.entries(files).map(([name, text]) => [`${pages}/${name}`, text] as [string, string]),
        ]);
        const storagePath = (url: string) => url.slice(root.length + 1).split('/').map(decodeURIComponent).join('/');
        let templateId = 88;

        vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input, init) => {
            const url = String(input);

            requests.push(`${init?.method ?? 'GET'} ${url}`);

            if (url.startsWith(`${root}?`)) {
                const dir = new URL(url, 'http://cms').searchParams.get('path')!;
                const entries = new Map<string, boolean>();

                for (const path of [...stored.keys()].filter((key) => key.startsWith(`${dir}/`))) {
                    const [name, ...rest] = path.slice(dir.length + 1).split('/');

                    entries.set(name!, rest.length > 0 || entries.get(name!) === true);
                }

                return entries.size
                    ? Response.json({ items: [...entries].map(([name, directory]) => ({ path: `${dir}/${name}`, name, directory, size: 1, lastModified: 0 })) })
                    : Response.json({}, { status: 404 });
            }

            if (url.startsWith(`${root}/`) && url.endsWith('/') && init?.method === 'POST') {
                for (const file of (init.body as FormData).getAll('file') as File[]) {
                    stored.set(`${storagePath(url.slice(0, -1))}/${file.name}`, await file.text());
                }

                return new Response(null, { status: 201 });
            }

            if (url.startsWith(`${root}/`) && stored.has(storagePath(url))) {
                return new Response(stored.get(storagePath(url)));
            }

            const answers: Record<string, object> = {
                '/rest/node/41': { node: { id: 41, name: 'Website', folderId: 21, contentRepositoryId: 3 } },
                '/rest/node/41/portalimplementations': { items: portals },
                '/rest/objectproperty?type=template': { items: [{ id: 7, keyword: 'object.templateName', constructId: 5 }] },
                '/rest/markupLanguage': { items: [{ id: 1, name: 'HTML', extension: 'html' }] },
            };

            if (answers[url]) {
                return Response.json(answers[url]);
            }

            if (url.startsWith('/rest/portalimplementations/4/content/') && init?.method === 'PUT') {
                return Response.json({ file: { id: 1 } });
            }

            if (url === '/rest/template?branch=12' && init?.method === 'POST') {
                return Response.json({ template: { id: templateId++, name: 'x' } });
            }

            if (url === '/rest/branch/12/merge' && init?.method === 'POST') {
                return Response.json(merge.conflicts.length === 0 ? { conflicts: [], responseInfo: { responseCode: 'OK' } } : { conflicts: merge.conflicts, responseInfo: { responseCode: 'FAILURE' } }, { status: merge.conflicts.length === 0 ? 200 : 409 });
            }

            if (url === '/rest/contentrepositories/3/structure/repair?wait=0' && init?.method === 'PUT') {
                return Response.json(await repair);
            }

            if (url.startsWith('/rest/proxy/genaix/sessions?')) {
                return Response.json({ items: [{ id: 's1' }], next_cursor: null });
            }

            if (url === '/rest/proxy/genaix/sessions/s1/plans') {
                return Response.json({ items: [designPlan] });
            }

            if (url === '/rest/proxy/genaix/sessions/s1/plans/p1/transitions' && init?.method === 'POST') {
                return release(JSON.parse(String(init.body)));
            }

            if (url === '/rest/page/preview?branch=12' && init?.method === 'POST') {
                const { page } = JSON.parse(String(init.body)) as { page: { templateId: number } };

                return Response.json({ preview: `<html><body>Template ${page.templateId}</body></html>`, responseInfo: { responseCode: 'OK' } });
            }

            return Response.json({}, { status: 404 });
        }));

        return requests;
    }

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    // The canvas at the set's current revision, as the set's page shows it, so that it moves on with a save.
    function CanvasOfSet() {
        const { data: set } = useTemplateSet('12');

        return set ? <TemplateCanvas setId="12" revisionId={set.currentRevision} variant="imported" /> : null;
    }

    async function renderSet() {
        render(<CanvasOfSet />, { wrapper: createWrapper(new QueryClient({ defaultOptions: { queries: { retry: false } } })) });
        await screen.findAllByRole('tab');
    }

    it('saves the set to the CMS once, repairs the content repository while the button spins, then shows the CMS\'s rendering', async () => {
        let finishRepair!: (answer: object) => void;
        const requests = stubSaveCms({ repair: new Promise((resolve) => {
            finishRepair = resolve;
        }) });
        const user = userEvent.setup();

        await renderSet();

        const button = await screen.findByRole('button', { name: 'Save' });

        await waitFor(() => expect(button).toBeEnabled());
        await user.click(button);

        await waitFor(() => expect(requests).toContain('PUT /rest/contentrepositories/3/structure/repair?wait=0'));
        expect(screen.getByRole('button', { name: 'Saving …' })).toHaveAttribute('aria-busy', 'true');
        expect(screen.getByRole('button', { name: 'Saving …' })).toBeDisabled();
        expect(requests.findLastIndex((request) => request.startsWith('POST /rest/template?'))).toBeLessThan(requests.indexOf('PUT /rest/contentrepositories/3/structure/repair?wait=0'));
        expect(screen.queryByText('3 templates saved to the CMS')).not.toBeInTheDocument();

        act(() => finishRepair(repaired));

        expect(await screen.findByText('3 templates saved to the CMS')).toBeInTheDocument();
        expect(screen.getByText('The portal has been updated.')).toBeInTheDocument();
        expect(await screen.findByRole('button', { name: 'Check (mock)' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
        // The save is a new revision, made current in design.json once it is complete.
        expect(requests.findLastIndex((request) => /^POST .*\/revisions\/r0003-[0-9a-f]{4}\/$/.test(request))).toBeLessThan(requests.indexOf(`POST ${root}/branches/12/design/`));

        await user.click(screen.getByRole('button', { name: 'Open home' }));
        await waitFor(() => expect(requests).toContain('POST /rest/page/preview?branch=12'));
        await expectShownPage('Template 88');
    });

    it('keeps the save and says why when the repair fails', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        stubSaveCms({ repair: Promise.resolve({ contentRepository: { id: 3, checkStatus: 'error', checkResult: 'Mesh unreachable' }, responseInfo: { responseCode: 'OK' } }) });
        const user = userEvent.setup();

        await renderSet();

        const button = await screen.findByRole('button', { name: 'Save' });

        await waitFor(() => expect(button).toBeEnabled());
        await user.click(button);

        expect(await screen.findByText('3 templates saved to the CMS')).toBeInTheDocument();
        expect(screen.getByText('Saved, but the portal could not be updated.')).toBeInTheDocument();
        expect(screen.getByText('Mesh unreachable')).toBeInTheDocument();
        expect(await screen.findByRole('button', { name: 'Check (mock)' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
        warn.mockRestore();
    });

    it('shows the CMS\'s rendering of a saved set\'s template', async () => {
        const requests = stubSaveCms({ pageTypes: [{ page_type: 'home', template: { type: 'existing', template_id: 88 } }] });
        const user = userEvent.setup();

        await renderCanvas();
        await user.click(await screen.findByRole('button', { name: 'Open home' }));

        await expectShownPage('Template 88');
        expect(requests).toContain('POST /rest/page/preview?branch=12');
        expect(requests.filter((request) => request.startsWith(`GET ${root}/${pages}/home.`))).toEqual([]);
    });

    it('shows the one button the set can take next, as the primary button', async () => {
        stubSaveCms({ pageTypes: [{ page_type: 'home', template: { type: 'existing', template_id: 88 } }] });
        const user = userEvent.setup();

        await renderCanvas();
        expect(await screen.findByRole('button', { name: 'Check (mock)' })).toHaveAttribute('data-variant', 'primary');
        await passCheck(user);
        expect(screen.getByRole('button', { name: 'Publish' })).toHaveAttribute('data-variant', 'primary');
        expect(screen.queryByRole('button', { name: /^(Save|Check \(mock\))$/ })).not.toBeInTheDocument();
    });

    it('offers no save for a saved set, only its check', async () => {
        stubSaveCms({ pageTypes: [{ page_type: 'home', template: { type: 'existing', template_id: 88 } }] });

        await renderCanvas();

        expect(await screen.findByRole('button', { name: 'Check (mock)' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    });

    // Clicks "Check" and waits until it has passed (GenAIx's `release`, as `stubSaveCms` answers it).
    async function passCheck(user: ReturnType<typeof userEvent.setup>) {
        await user.click(await screen.findByRole('button', { name: 'Check (mock)' }));
        await screen.findByRole('button', { name: 'Publish' });
    }

    it('offers neither checking nor publishing before the set is saved', async () => {
        stubSaveCms();

        await renderCanvas();
        await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());

        expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('data-variant', 'primary');
        expect(screen.queryByRole('button', { name: 'Check (mock)' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
    });

    it('checks a saved set with the design plan\'s release in GenAIx, and only then lets it be published', async () => {
        let finishRelease!: (answer: Response) => void;
        const requests = stubSaveCms({
            pageTypes: [{ page_type: 'home', template: { type: 'existing', template_id: 88 } }],
            release: () => new Promise((resolve) => {
                finishRelease = resolve;
            }),
        });
        const user = userEvent.setup();

        await renderCanvas();
        expect(await screen.findByRole('button', { name: 'Check (mock)' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Check (mock)' }));
        await waitFor(() => expect(requests).toContain('POST /rest/proxy/genaix/sessions/s1/plans/p1/transitions'));
        expect(screen.getByRole('button', { name: 'Checking …' })).toHaveAttribute('aria-busy', 'true');
        expect(screen.getByRole('button', { name: 'Checking …' })).toBeDisabled();
        expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();

        act(() => finishRelease(released()));

        expect(await screen.findByText('Check passed (mock)')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Check (mock)' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled();
        // Nothing is merged or repaired for it.
        expect(requests.filter((request) => /\/merge|\/structure\/repair/.test(request))).toEqual([]);
    });

    it('lists the failing checks of a refused check, blocking first, and lets nothing be published', async () => {
        const releases: unknown[] = [];

        stubSaveCms({
            pageTypes: [{ page_type: 'home', template: { type: 'existing', template_id: 88 } }],
            release: (body) => {
                releases.push(body);

                return refused([warning, blocking], [warning.id]);
            },
        });
        const user = userEvent.setup();

        await renderCanvas();
        await user.click(await screen.findByRole('button', { name: 'Check (mock)' }));

        const dialog = await screen.findByRole('dialog', { name: 'Check not passed' });
        const rows = within(dialog).getAllByRole('listitem');

        expect(within(dialog).getByText('Blocking findings must be fixed before the set can be published; they cannot be acknowledged.')).toBeInTheDocument();
        expect(rows.map((row) => row.textContent)).toEqual(['BlockingTag typesTemplate home is missing', 'WarningAccessibilityContrast undecided on rg-hero']);
        expect(within(dialog).queryByRole('button', { name: 'Acknowledge warnings' })).not.toBeInTheDocument();

        await user.click(within(dialog).getByRole('button', { name: 'Close' }));

        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(screen.getByRole('button', { name: 'Check (mock)' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
        expect(releases).toEqual([{ action: 'release' }]);
    });

    it('passes a check refused only for warnings once they are acknowledged', async () => {
        const releases: unknown[] = [];

        stubSaveCms({
            pageTypes: [{ page_type: 'home', template: { type: 'existing', template_id: 88 } }],
            release: (body) => {
                releases.push(body);

                return releases.length === 1 ? refused([warning], [warning.id]) : released();
            },
        });
        const user = userEvent.setup();

        await renderCanvas();
        await user.click(await screen.findByRole('button', { name: 'Check (mock)' }));

        const dialog = await screen.findByRole('dialog', { name: 'Check not passed' });

        expect(within(dialog).getByText('Only warnings are left. Acknowledge them to pass the check.')).toBeInTheDocument();
        await user.click(within(dialog).getByRole('button', { name: 'Acknowledge warnings' }));

        expect(await screen.findByText('Check passed (mock)')).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled();
        expect(releases).toEqual([{ action: 'release' }, { action: 'release', acknowledge_checks: [warning.id] }]);
    });

    it('says so when the set cannot be checked', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        stubSaveCms({
            pageTypes: [{ page_type: 'home', template: { type: 'existing', template_id: 88 } }],
            release: () => Response.json({ type: 'about:blank', title: 'CMS request failed', status: 424, genaix_code: 'cms_request_failed' }, { status: 424 }),
        });
        const user = userEvent.setup();

        await renderCanvas();
        await user.click(await screen.findByRole('button', { name: 'Check (mock)' }));

        expect(await screen.findByText('The template set could not be checked.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Check (mock)' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
        warn.mockRestore();
    });

    it('publishes a checked set: merges its branch, then repairs the content repository, and asks for a new check', async () => {
        const requests = stubSaveCms({ pageTypes: [{ page_type: 'home', template: { type: 'existing', template_id: 88 } }] });
        const user = userEvent.setup();

        await renderCanvas();
        await passCheck(user);
        await user.click(screen.getByRole('button', { name: 'Publish' }));

        expect(await screen.findByText('Template set published')).toBeInTheDocument();
        expect(screen.getByText('The portal has been updated.')).toBeInTheDocument();
        expect(requests.indexOf('POST /rest/branch/12/merge')).toBeLessThan(requests.indexOf('PUT /rest/contentrepositories/3/structure/repair?wait=0'));
        expect(screen.getByRole('button', { name: 'Check (mock)' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
    });

    it('lists the conflicts when the branch cannot be merged, and repairs nothing', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const requests = stubSaveCms({
            pageTypes: [{ page_type: 'home', template: { type: 'existing', template_id: 88 } }],
            merge: { conflicts: [{ type: 'template', id: 88, keyword: 'Nordlicht · home', reason: 'duplicate' }] },
        });
        const user = userEvent.setup();

        await renderCanvas();
        await passCheck(user);
        await user.click(screen.getByRole('button', { name: 'Publish' }));

        expect(await screen.findByText('The template set could not be published.')).toBeInTheDocument();
        expect(screen.getByText('It conflicts with the CMS, nothing was published: template Nordlicht · home (duplicate)')).toBeInTheDocument();
        expect(requests).not.toContain('PUT /rest/contentrepositories/3/structure/repair?wait=0');
        warn.mockRestore();
    });

    it('saves with Ctrl+S, and does nothing on Ctrl+S once the set is saved', async () => {
        const requests = stubSaveCms();
        const user = userEvent.setup();

        await renderSet();
        await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
        await user.keyboard('{Control>}s{/Control}');

        expect(await screen.findByText('3 templates saved to the CMS')).toBeInTheDocument();
        expect(await screen.findByRole('button', { name: 'Check (mock)' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();

        const created = requests.filter((request) => request.startsWith('POST /rest/template?')).length;

        await user.keyboard('{Control>}s{/Control}');
        expect(requests.filter((request) => request.startsWith('POST /rest/template?'))).toHaveLength(created);
    });

    it('saves with ⌘S on a Mac and keeps the browser from saving the page', async () => {
        stubSaveCms();

        await renderSet();
        await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());

        const isNotPrevented = fireEvent.keyDown(document.body, { key: 's', metaKey: true });

        expect(isNotPrevented).toBe(false);
        expect(await screen.findByText('3 templates saved to the CMS')).toBeInTheDocument();
    });

    it('says so when another writer saved the set in the meantime, and writes nothing', async () => {
        const requests = stubSaveCms();
        const user = userEvent.setup();

        await renderSet();
        await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());

        // Another writer moves the set on after it was opened.
        const fetchMock = vi.mocked(fetch);
        const answer = fetchMock.getMockImplementation()!;

        fetchMock.mockImplementation((input, init) => (String(input) === `${root}/branches/12/design/design.json`
            ? Promise.resolve(Response.json({ set_id: '12', name: 'Nordlicht', status: 'reviewed', variant: 'imported', branch_id: 12, node_id: 41, current_revision: 'r0003-ffff', revisions: [{ id: 'r0003-ffff', previous: 'r0002-7f3a', label: 'x', by: 'genaix', at: '2026-12-18T01:00:00Z' }] }))
            : answer(input, init)));
        await user.click(screen.getByRole('button', { name: 'Save' }));

        expect(await screen.findByText('The template set could not be saved.')).toBeInTheDocument();
        expect(screen.getByText('Someone else has saved the set in the meantime. Reload the page and save again.')).toBeInTheDocument();
        expect(requests.filter((request) => request.startsWith('POST /rest/template') || request.startsWith('PUT /rest/portalimplementations'))).toEqual([]);
    });

    it('says what is missing when the set cannot be saved', async () => {
        stubSaveCms({ portals: [] });
        const user = userEvent.setup();

        await renderCanvas();

        const button = await screen.findByRole('button', { name: 'Save' });

        await waitFor(() => expect(button).toBeEnabled());
        await user.click(button);

        expect(await screen.findByText('The template set could not be saved.')).toBeInTheDocument();
        expect(screen.getByText('No portal implementation is assigned to the node.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    });
});
