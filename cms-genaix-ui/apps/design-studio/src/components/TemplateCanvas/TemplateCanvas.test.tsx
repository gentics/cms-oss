import { QueryClient } from '@tanstack/react-query';
import { createHashHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useToast } from '@shared/components/ui/use-toast';
import { createWrapper } from '@shared/test/renderWithProviders';

import type { FrameElement, FrameGroup } from '@/helper/frameEditing/frameEditing';
import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';
import { useTemplateSet } from '@/hooks/useTemplateSetQueries';
import i18n from '@/i18n';
import { useDecomposeStore } from '@/store/useDecomposeStore';
import { useEditingStore } from '@/store/useEditingStore';
import { selectIsDirty, useTagTypeStore } from '@/store/useTagTypeStore';
import { renderWithRouter } from '@/test/renderWithRouter';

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

/**
 * A CMS with the page files `names` in the revision's `pages` directory, and the revision's `decomposition` if given;
 * `contents` replaces page files' HTML.
 */
function stubCms(names = Object.keys(files), decomposition?: object, contents: Record<string, string> = {}) {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input) => {
        const url = String(input);

        if (decomposition && url.endsWith('/revisions/r0002-7f3a/decomposition.json')) {
            return Response.json(decomposition);
        }

        if (url === `/rest/devtools/packages/design-studio/files-private?path=${encodeURIComponent(pages)}`) {
            return Response.json({ items: names.map((name) => ({ path: `${pages}/${name}`, name, directory: false, size: 1, lastModified: 0 })) });
        }

        const name = url.split('/').pop()!;

        return url.startsWith(`/rest/devtools/packages/design-studio/files-private/${pages}/`) && files[name]
            ? new Response(contents[name] ?? files[name])
            : Response.json({}, { status: 404 });
    }));
}

async function renderCanvas() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const result = renderWithRouter(<TemplateCanvas setId="12" revisionId="r0002-7f3a" variant="imported" />, { queryClient });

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
        renderWithRouter(
            <>
                <TemplateCanvas setId="12" revisionId="r0002-7f3a" variant="imported" />
                <aside aria-label="Panel">
                    <a href="#tag-types">Tag types</a>
                    <div role="separator" aria-label="Resize" aria-valuenow={380} tabIndex={0} />
                </aside>
            </>,
            { queryClient },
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
        const elements = [{ id: 1, parentId: null, tag: 'h1', kind: 'heading', text: 'Startseite', hasBackground: false, selector: 'body > h1', className: '' }];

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

        renderWithRouter(<TemplateCanvas setId="12" revisionId="r0002-7f3a" variant="imported" />, { queryClient });

        expect(await screen.findByText('This version has no templates yet.')).toBeInTheDocument();
        expect(screen.queryByRole('tab')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Mobile' })).not.toBeInTheDocument();
    });

    describe('tag types', () => {
        const element = (id: number, parentId: number | null, tag: string, kind: FrameElement['kind'], selector: string, className = ''): FrameElement => ({ id, parentId, tag, kind, text: '', hasBackground: false, selector, className });
        const rect = { top: 300, left: 100, width: 200, height: 40 };

        // The open home template with the elements `elements`, `selectedIds` of them selected.
        async function openHome(elements: FrameElement[], selectedIds: number[]) {
            const user = userEvent.setup();

            await user.click(screen.getByRole('button', { name: 'Open home' }));

            const page = await answeredFrame();

            page.report({ type: 'gx-frame-tree', elements });
            page.report({ type: 'gx-frame-selection', count: selectedIds.length, canSelectParent: false, rect, viewport, ids: selectedIds });

            return { user, page, select: (ids: number[]) => page.report({ type: 'gx-frame-selection', count: ids.length, canSelectParent: false, rect, viewport, ids }) };
        }

        const heading = element(1, null, 'h1', 'heading', 'body > h1');
        const text = element(2, null, 'p', 'text', 'body > p');
        const groupsSent = (sent: Record<string, unknown>[]) => sent.filter((message) => message.type === 'gx-frame-groups').map((message) => message.groups);
        const focusSent = (sent: Record<string, unknown>[]) => sent.filter((message) => message.type === 'gx-frame-focus').map((message) => message.focus);

        it('groups the selection with G into a tag type drawn on the page, without a toast before Confirm', async () => {
            stubCms();
            await renderCanvas();

            const intro = [
                element(1, null, 'div', 'container', 'body > div'),
                element(2, 1, 'h2', 'heading', 'body > div > h2'),
                element(3, 1, 'p', 'text', 'body > div > p'),
            ];
            const { page, select } = await openHome(intro, [2, 3]);
            const bar = screen.getByRole('toolbar', { name: '2 selected' });

            expect(within(bar).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Create tag type (G)', 'Clear selection']);

            fireEvent.keyDown(document, { key: 'g' });

            await vi.waitFor(() => expect(useTagTypeStore.getState().openTagTypeId).toBe('tt-1'));
            expect(screen.queryByText('“Tag type 1” created')).not.toBeInTheDocument();
            expect(page.commands().at(-1)).toBe('clear');
            // Its area is the box around them.
            // Unconfirmed until Confirm: to review (mockup `.gtag.todo`).
            expect(groupsSent(page.sent()).at(-1)).toEqual([{ areaId: 1, memberIds: [2, 3], label: 'Tag type 1', kind: 'content', isGhost: false, isHovered: false, reviewTitle: 'Tag type 1 · Review' }]);

            // Confirmed, its settings closed: the page is selectable again.
            act(() => {
                useTagTypeStore.getState().finishSettings();
            });
            select([2, 3]);
            expect(within(screen.getByRole('toolbar', { name: '2 selected' })).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
                'Take out of the tag type (Del)', 'Dissolve tag type (Shift+G)', "Open the tag type's settings", 'Clear selection',
            ]);
        });

        it('shows a tag type\'s place while its settings are open: dimmed around it, a pin per part, no selection bar, keys or arrows; back discards a draft', async () => {
            stubCms();
            await renderCanvas();

            const intro = [
                element(1, null, 'div', 'container', 'body > div'),
                element(2, 1, 'h2', 'heading', 'body > div > h2'),
                element(3, 1, 'p', 'text', 'body > div > p'),
            ];
            const { page } = await openHome(intro, [2, 3]);
            const pin = (index: number, elementId: number) => ({ index, elementId, number: index + 1, isFixed: false, isOpen: false, isHovered: false });

            fireEvent.keyDown(document, { key: 'g' });
            // The whole area lit, not only its parts.
            await vi.waitFor(() => expect(focusSent(page.sent()).at(-1)).toEqual({ holeIds: [1], pins: [pin(0, 2), pin(1, 3)] }));
            expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
            expect(screen.queryByRole('button', { name: 'All templates' })).not.toBeInTheDocument();
            expect(screen.queryByRole('button', { name: 'Next template' })).not.toBeInTheDocument();
            expect(screen.getByText('Tag type 1')).toBeInTheDocument();

            fireEvent.keyDown(document, { key: 'ArrowRight' });
            fireEvent.keyDown(document, { key: 'G' });
            page.report({ type: 'gx-frame-key', key: 'ArrowRight' });
            expect(screen.getByRole('tab', { name: 'home' })).toHaveAttribute('aria-selected', 'true');
            expect(useTagTypeStore.getState().tagTypes).toHaveLength(1);

            const back = screen.getByRole('button', { name: 'Back to the template home' });

            expect(back).toHaveAttribute('title', 'Back to the template (Esc)');
            fireEvent.click(back);
            expect(await screen.findByText('“Tag type 1” discarded – not confirmed')).toBeInTheDocument();
            expect(useTagTypeStore.getState()).toMatchObject({ tagTypes: [], openTagTypeId: null });
            expect(focusSent(page.sent()).at(-1)).toBeNull();
            expect(groupsSent(page.sent()).at(-1)).toEqual([]);
            expect(screen.getByRole('button', { name: 'All templates' })).toBeInTheDocument();
        });

        it('opens and hovers a part from its pin, and closes a tag type\'s place with Esc, from the page too, or a click beside it', async () => {
            const tagTypes = [
                { id: 'tt-1', name: 'Card', kind: 'content', reusable: false, confirmed: true, source: 'hand', spots: [
                    { region_id: 'rg-1', page_type: 'home', selector: 'body > div' },
                    { region_id: 'rg-2', page_type: 'kontakt', selector: 'body > div' },
                ], parts: [
                    { id: 'p1', name: 'heading', element: 'h2', field_types: ['string', 'text'], editors: 'fixed', value: 'Hello' },
                    { id: 'p2', name: 'text', element: 'p', field_types: ['text', 'html'], editors: 'editable' },
                ] },
            ];

            stubCms(undefined, { revision_id: 'r0002-7f3a', page_types: [], tag_types: tagTypes });
            await renderCanvas();

            const intro = [
                element(1, null, 'div', 'container', 'body > div'),
                element(2, 1, 'h2', 'heading', 'body > div > h2'),
                element(3, 1, 'p', 'text', 'body > div > p'),
            ];
            const { page } = await openHome(intro, []);
            const open = () => act(() => useTagTypeStore.getState().openSettings('tt-1'));

            await vi.waitFor(() => expect(useTagTypeStore.getState().tagTypes).toHaveLength(1));
            open();
            // Its number of places beside its name.
            expect(screen.getByText('×2')).toBeInTheDocument();
            page.report({ type: 'gx-frame-part', index: 1 });
            page.report({ type: 'gx-frame-part-hover', index: 0 });
            expect(useTagTypeStore.getState()).toMatchObject({ openPartId: 'p2', hoveredPartId: 'p1' });
            expect(focusSent(page.sent()).at(-1)).toEqual({ holeIds: [1], pins: [
                { index: 0, elementId: 2, number: 1, isFixed: true, isOpen: false, isHovered: true },
                { index: 1, elementId: 3, number: 2, isFixed: false, isOpen: true, isHovered: false },
            ] });

            fireEvent.keyDown(document, { key: 'Escape' });
            expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: null, openPartId: null, hoveredPartId: null });
            // Not a draft: kept.
            expect(useTagTypeStore.getState().tagTypes).toHaveLength(1);

            open();
            page.report({ type: 'gx-frame-key', key: 'Escape' });
            expect(useTagTypeStore.getState().openTagTypeId).toBeNull();

            open();
            page.report({ type: 'gx-frame-focus-close' });
            expect(useTagTypeStore.getState().openTagTypeId).toBeNull();

            open();
            fireEvent.click(document.querySelector('[data-view="template"]')!);
            expect(useTagTypeStore.getState().openTagTypeId).toBeNull();
        });

        it('takes the keys while a toast is shown', async () => {
            stubCms();
            await renderCanvas();

            const { select } = await openHome([heading, text], [1]);

            fireEvent.keyDown(document, { key: 'g' });
            await vi.waitFor(() => expect(useTagTypeStore.getState().openTagTypeId).toBe('tt-1'));
            expect(screen.queryByText('“Tag type 1” created')).not.toBeInTheDocument();
            // Confirmed, its settings closed: the page takes the keys again.
            act(() => {
                useTagTypeStore.getState().finishSettings();
            });

            select([1]);
            fireEvent.keyDown(document, { key: 'Delete' });
            expect(await screen.findByText('1 element taken out')).toBeInTheDocument();

            fireEvent.keyDown(document, { key: 'ArrowRight' });
            expect(screen.getByRole('tab', { name: 'kontakt' })).toHaveAttribute('aria-selected', 'true');
        });

        it('takes the tag type keys also from the set\'s panel, whose arrows stay its own', async () => {
            stubCms();
            await renderCanvas();
            await openHome([heading, text], [1]);

            // The panel, where a click in the page leaves the focus.
            const panel = document.body.appendChild(document.createElement('aside'));
            const tab = panel.appendChild(document.createElement('span'));

            tab.tabIndex = 0;
            tab.focus();
            fireEvent.keyDown(tab, { key: 'g' });
            await vi.waitFor(() => expect(useTagTypeStore.getState().openTagTypeId).toBe('tt-1'));
            expect(screen.queryByText('“Tag type 1” created')).not.toBeInTheDocument();
            fireEvent.keyDown(tab, { key: 'ArrowRight' });
            expect(screen.getByRole('tab', { name: 'home' })).toHaveAttribute('aria-selected', 'true');
            panel.remove();
        });

        it('asks before grouping repeated items: statically, or as a list around one tag type', async () => {
            stubCms();
            await renderCanvas();

            const items = [
                element(1, null, 'ul', 'container', 'body > ul'),
                element(2, 1, 'li', 'container', 'body > ul > li:nth-of-type(1)'),
                element(3, 2, 'a', 'link', 'body > ul > li:nth-of-type(1) > a'),
                element(4, 1, 'li', 'container', 'body > ul > li:nth-of-type(2)'),
                element(5, 4, 'a', 'link', 'body > ul > li:nth-of-type(2) > a'),
            ];
            const { user, page } = await openHome(items, [1, 2, 3, 4, 5]);

            await user.click(screen.getByRole('button', { name: 'Create tag type (G)' }));

            const question = screen.getByRole('group', { name: 'Repetition detected' });

            expect(question).toHaveTextContent('One tag type for all 2 items – extendable as a list.');
            expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
            // Esc goes back to the bar.
            fireEvent.keyDown(document, { key: 'Escape' });
            expect(screen.queryByRole('group', { name: 'Repetition detected' })).not.toBeInTheDocument();
            expect(screen.getByRole('toolbar', { name: '5 selected' })).toBeInTheDocument();

            fireEvent.keyDown(document, { key: 'g' });
            await user.click(screen.getByRole('button', { name: 'Save as repetition' }));
            await vi.waitFor(() => expect(useTagTypeStore.getState().openTagTypeId).toBe('tt-2'));
            expect(screen.queryByText('“Tag type 1 list” created')).not.toBeInTheDocument();
            expect(groupsSent(page.sent()).at(-1)).toEqual([
                { areaId: 2, memberIds: [3], label: 'Tag type 1', kind: 'content', isGhost: false, isHovered: false, reviewTitle: 'Tag type 1 · Review' },
                { areaId: 4, memberIds: [5], label: 'Tag type 1', kind: 'content', isGhost: false, isHovered: false, reviewTitle: 'Tag type 1 · Review' },
                { areaId: 1, memberIds: [], label: 'Tag type 1 list', kind: 'content', isGhost: false, isHovered: false, reviewTitle: 'Tag type 1 list · Review' },
            ]);
        });

        it('opens a new tag type\'s settings as a draft, which another template discards with a toast', async () => {
            stubCms();
            await renderCanvas();

            const { user } = await openHome([heading, text], [1]);

            fireEvent.keyDown(document, { key: 'g' });
            await vi.waitFor(() => expect(useTagTypeStore.getState().openTagTypeId).toBe('tt-1'));
            expect(screen.queryByText('“Tag type 1” created')).not.toBeInTheDocument();
            expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: 'tt-1', draft: { id: 'tt-1', before: [] } });

            await user.click(screen.getByRole('tab', { name: 'kontakt' }));
            expect(await screen.findByText('“Tag type 1” discarded – not confirmed')).toBeInTheDocument();
            expect(useTagTypeStore.getState()).toMatchObject({ tagTypes: [], openTagTypeId: null, draft: null });
        });

        it('discards a draft when editing is stopped', async () => {
            stubCms();
            await renderCanvas();

            const { user } = await openHome([heading, text], [1]);

            fireEvent.keyDown(document, { key: 'g' });
            expect(useTagTypeStore.getState().openTagTypeId).toBe('tt-1');
            await user.click(screen.getByRole('button', { name: 'Edit' }));
            expect(await screen.findByText('“Tag type 1” discarded – not confirmed')).toBeInTheDocument();
            expect(useTagTypeStore.getState()).toMatchObject({ tagTypes: [], openTagTypeId: null, draft: null });
        });

        it('opens a tag type\'s settings with a click on its label in the page, an integration\'s too, without pins', async () => {
            const tagTypes = [
                { id: 'tt-1', name: 'Events', kind: 'integration', reusable: false, confirmed: true, source: 'ai', spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > h1' }], parts: [{ id: 'p1', name: 'title', element: ':scope', field_types: ['string', 'text'], editors: 'editable' }] },
                { id: 'tt-2', name: 'Intro', kind: 'content', reusable: false, confirmed: true, source: 'hand', spots: [{ region_id: 'rg-2', page_type: 'home', selector: 'body > p' }], parts: [{ id: 'p1', name: 'text', element: ':scope', field_types: ['text', 'html'], editors: 'editable' }] },
            ];

            stubCms(undefined, { revision_id: 'r0002-7f3a', page_types: [], tag_types: tagTypes });
            await renderCanvas();

            const { page } = await openHome([heading, text], [1]);

            await vi.waitFor(() => expect(useTagTypeStore.getState().tagTypes).toHaveLength(2));
            page.report({ type: 'gx-frame-tag-type', id: 1 });
            await vi.waitFor(() => expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: 'tt-1', openRegionId: 'rg-1' }));
            // External data has no pins (mockup `hSpots`: only content).
            await vi.waitFor(() => expect(focusSent(page.sent()).at(-1)).toEqual({ holeIds: [1], pins: [] }));
            act(() => {
                useTagTypeStore.getState().closeSettings();
            });

            page.report({ type: 'gx-frame-tag-type', id: 2 });
            await vi.waitFor(() => expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: 'tt-2', draft: null, openRegionId: 'rg-2' }));
            expect(page.commands().at(-1)).toBe('clear');
        });

        it('draws GenAIx\'s proposals only as they appear (`useDecompose`), each to review', async () => {
            const heading = element(1, null, 'h1', 'heading', 'body > h1');
            const text = element(2, null, 'p', 'text', 'body > p');
            const tagTypes = [
                { id: 'tt-1', name: 'Title', kind: 'content', reusable: false, confirmed: true, source: 'hand', spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > h1' }], parts: [] },
                { id: 'tt-2', name: 'Intro', kind: 'content', reusable: false, confirmed: false, source: 'ai', spots: [{ region_id: 'rg-2', page_type: 'home', selector: 'body > p' }], parts: [] },
            ];

            act(() => {
                useDecomposeStore.getState().running(new AbortController());
                useDecomposeStore.getState().revealing(['tt-2']);
            });
            stubCms(undefined, { revision_id: 'r0002-7f3a', page_types: [], tag_types: tagTypes });
            await renderCanvas();

            const { page } = await openHome([heading, text], [1]);

            await vi.waitFor(() => expect(groupsSent(page.sent()).at(-1)).toEqual([
                { areaId: 1, memberIds: [], label: 'Title', kind: 'content', isGhost: false, isHovered: false },
            ]));

            act(() => useDecomposeStore.getState().showNext());
            await vi.waitFor(() => expect(groupsSent(page.sent()).at(-1)).toEqual([
                { areaId: 1, memberIds: [], label: 'Title', kind: 'content', isGhost: false, isHovered: false },
                { areaId: 2, memberIds: [], label: 'Intro', kind: 'content', isGhost: false, isHovered: false, reviewTitle: 'Intro · Review' },
            ]));
            act(() => useDecomposeStore.getState().reset());
        });

        it('refuses to change an integration tag type, saying why, and links a look-alike area with a click on its label', async () => {
            const card = (n: number) => [
                element(10 * n, null, 'article', 'container', `body > article:nth-of-type(${n})`, 'card'),
                element(10 * n + 1, 10 * n, 'h3', 'heading', `body > article:nth-of-type(${n}) > h3`),
                element(10 * n + 2, 10 * n, 'p', 'text', `body > article:nth-of-type(${n}) > p`),
            ];
            const tagTypes = [
                { id: 'tt-1', name: 'Events', kind: 'integration', reusable: false, confirmed: true, source: 'ai', spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > h1' }], parts: [{ id: 'p1', name: 'title', element: ':scope', field_types: ['heading'], editors: 'editable' }] },
                { id: 'tt-2', name: 'Card', kind: 'content', reusable: false, confirmed: true, source: 'hand', spots: [{ region_id: 'rg-2', page_type: 'home', selector: 'body > article:nth-of-type(1)' }], parts: [{ id: 'p1', name: 'heading', element: 'h3', field_types: ['string', 'text'], editors: 'editable' }, { id: 'p2', name: 'text', element: 'p', field_types: ['text', 'html'], editors: 'editable' }] },
            ];

            stubCms(undefined, { revision_id: 'r0002-7f3a', page_types: [], tag_types: tagTypes });
            await renderCanvas();

            const { page, select } = await openHome([heading, ...card(1), ...card(2)], [1]);

            await vi.waitFor(() => expect(groupsSent(page.sent()).at(-1)).toEqual([
                { areaId: 1, memberIds: [1], label: 'Events', kind: 'integration', isGhost: false, isHovered: false },
                { areaId: 10, memberIds: [11, 12], label: 'Card', kind: 'content', isGhost: false, isHovered: false },
                { areaId: 20, memberIds: [], label: 'Same as Card · click to link', kind: 'content', isGhost: true, isHovered: false },
            ]));

            select([1]);

            const takeOut = screen.getByRole('button', { name: 'Take out of the tag type (Del) · Integration block: its data model cannot be changed' });

            expect(takeOut).toHaveAttribute('aria-disabled', 'true');
            fireEvent.keyDown(document, { key: 'Delete' });
            expect(screen.queryByText(/taken out/)).not.toBeInTheDocument();

            page.report({ type: 'gx-frame-look-alike', id: 20 });
            expect(await screen.findByText('Linked with “Card”')).toBeInTheDocument();
            expect(groupsSent(page.sent()).at(-1)).toEqual([
                { areaId: 1, memberIds: [1], label: 'Events', kind: 'integration', isGhost: false, isHovered: false },
                { areaId: 10, memberIds: [11, 12], label: 'Card', kind: 'content', isGhost: false, isHovered: false },
                { areaId: 20, memberIds: [21, 22], label: 'Card', kind: 'content', isGhost: false, isHovered: false },
            ]);
        });

        it('gives a tag type on every page (page_type *) one place per template when it loads them', async () => {
            const footer = { id: 'tt-1', name: 'Footer', kind: 'layout_only', reusable: false, confirmed: true, source: 'ai', spots: [{ region_id: 'rg-1', page_type: '*', selector: 'body > footer' }] };

            stubCms(undefined, { revision_id: 'r0002-7f3a', page_types: [], tag_types: [footer] });
            await renderCanvas();

            await vi.waitFor(() => expect(useTagTypeStore.getState().tagTypes).toEqual([{ ...footer, spots: [
                { region_id: 'rg-1', page_type: 'home', selector: 'body > footer' },
                { region_id: 'rg-2', page_type: 'kontakt', selector: 'body > footer' },
                { region_id: 'rg-3', page_type: 'news', selector: 'body > footer' },
            ] }]));
        });

        it('draws a tag type GenAIx proposed with selectors of its own, and shows its place and parts when it is opened', async () => {
            const proposed = {
                id: 'tt-intro', name: 'Intro', kind: 'content', confirmed: false, source: 'ai',
                spots: [{ region_id: 'rg-intro', page_type: 'home', selector: 'section.intro' }],
                parts: [{ id: 'headline', name: 'Headline', element: '.intro h1', editors: 'editable' }],
            };
            const area = { ...heading, id: 5, tag: 'section', kind: 'container', text: '', selector: 'body > main > section.intro', className: 'intro' } as FrameElement;
            const headline = { ...heading, id: 6, parentId: 5, selector: 'body > main > section.intro > div > h1' } as FrameElement;

            stubCms(undefined, { revision_id: 'r0002-7f3a', page_types: [], tag_types: [proposed] }, {
                'home.en.html': '<main><section class="intro"><div><h1>Home page</h1></div></section><section></section></main>',
                'home.de.html': '<main><section class="intro"><div><h1>Startseite</h1></div></section><section></section></main>',
            });
            await renderCanvas();

            const { page } = await openHome([area, headline], []);

            await vi.waitFor(() => expect(groupsSent(page.sent()).at(-1)).toEqual([expect.objectContaining({ areaId: 5, memberIds: [6], label: 'Intro' })]));

            act(() => useTagTypeStore.getState().openSettings('tt-intro'));
            await vi.waitFor(() => expect(page.sent().filter((message) => message.type === 'gx-frame-focus').at(-1)?.focus)
                .toMatchObject({ holeIds: [5], pins: [{ elementId: 6, number: 1 }] }));
            // Only read differently: nothing to save.
            expect(selectIsDirty(useTagTypeStore.getState())).toBe(false);
        });

        it('lets the places hovered in the Tag types list glow in the page, and none once they are left', async () => {
            const tagTypes = [
                { id: 'tt-1', name: 'Intro', kind: 'content', reusable: false, confirmed: true, source: 'hand', spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > h1' }, { region_id: 'rg-2', page_type: 'home', selector: 'body > p' }], parts: [{ id: 'p1', name: 'text', element: ':scope', field_types: ['text'], editors: 'editable' }] },
            ];

            stubCms(undefined, { revision_id: 'r0002-7f3a', page_types: [], tag_types: tagTypes });
            await renderCanvas();

            const { page } = await openHome([heading, text], []);
            const hovered = () => (groupsSent(page.sent()).at(-1) as FrameGroup[]).map((group) => [group.label, group.isHovered]);

            await vi.waitFor(() => expect(hovered()).toEqual([['Intro', false], ['Intro', false]]));

            act(() => useEditingStore.getState().setHoveredRegions(['rg-2']));
            expect(hovered()).toEqual([['Intro', false], ['Intro', true]]);

            act(() => useEditingStore.getState().setHoveredRegions([]));
            expect(hovered()).toEqual([['Intro', false], ['Intro', false]]);
        });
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
     * `decomposition.json` has `pageTypes` and `tagTypes`, and `portals` assigned to node 41. Its package storage keeps what is
     * uploaded and lists and serves it. Every write succeeds; templates are created with ids from 88 up; the repair
     * answers `repair` once it resolves; the merge of branch 12 has `merge`'s conflicts (`409`) or succeeds. Behind its
     * GenAIx proxy the user has the design session `s1` of the set with the design plan `p1`, whose `release` (the check)
     * answers `release`, given the request's body; a message there (the build, `design_action: save`) is passed to
     * `message` and starts the run `run1`, which has ended as `run` says. Returns the requests, as `METHOD url`.
     */
    function stubSaveCms({ pageTypes = [], tagTypes = [], portals = [{ id: 4, keyword: 'website', name: 'Website', type: 'Java' }], repair = Promise.resolve(repaired), merge = { conflicts: [] }, release = released, message = () => {}, run = () => ({ status: 'completed' }) }: { pageTypes?: object[]; tagTypes?: TagType[]; portals?: object[]; repair?: Promise<object>; merge?: { conflicts: object[] }; release?: (body: unknown) => Response | Promise<Response>; message?: (body: unknown) => unknown; run?: () => object } = {}) {
        const requests: string[] = [];
        const stored = new Map<string, string>([
            ['branches/12/design/design.json', JSON.stringify({
                set_id: '12', name: 'Nordlicht', status: 'reviewed', variant: 'imported', branch_id: 12, node_id: 41, current_revision: 'r0002-7f3a',
                revisions: [{ id: 'r0002-7f3a', previous: null, label: 'Imported site.zip', by: 'ui', at: '2026-12-18T00:00:00Z' }],
            })],
            [`${revisionDir}/decomposition.json`, JSON.stringify({ revision_id: 'r0002-7f3a', page_types: pageTypes, tag_types: tagTypes })],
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

            if (url === '/rest/proxy/genaix/sessions/s1/messages' && init?.method === 'POST') {
                await message(JSON.parse(String(init.body)));

                return Response.json({ message_id: 'm1', run_id: 'run1', session_id: 's1' }, { status: 202 });
            }

            if (url === '/rest/proxy/genaix/sessions/s1/runs/run1') {
                return Response.json({ id: 'run1', started_at: '2026-12-22T08:00:00Z', step_count: 1, ...run() });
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
        const result = renderWithRouter(<CanvasOfSet />, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) });

        await screen.findAllByRole('tab');

        return result;
    }

    it('saves the set to the CMS once, repairs the content repository under the saving overlay, then shows the CMS\'s rendering', async () => {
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
        // The overlay covers the canvas (decided 2026-12-23); GenAIx builds nothing here.
        expect(screen.getByRole('status')).toHaveTextContent('Saving your changesPlease wait a moment.');
        expect(screen.queryByRole('button', { name: /^Sav/ })).not.toBeInTheDocument();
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

    // A tag type on home, as the page's operations make one.
    const intro: TagType = {
        id: 'tt-1', name: 'Intro', kind: 'content', reusable: false, confirmed: true, source: 'hand',
        spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > h1' }], parts: [],
    };
    const savedHome = [{ page_type: 'home', template: { type: 'existing', template_id: 88 } }];

    // Changes the tag types once they are loaded, as an operation in the page does.
    async function changeTagTypes(tagTypes: TagType[]) {
        await waitFor(() => expect(useTagTypeStore.getState().revisionId).not.toBeNull());
        act(() => {
            useTagTypeStore.getState().change(tagTypes);
        });
    }

    it('saves changed tag types with the one Save above the canvas: a new revision, which GenAIx then builds; then the check', async () => {
        const messages: unknown[] = [];
        const requests = stubSaveCms({ pageTypes: savedHome, message: (body) => messages.push(body) });
        const user = userEvent.setup();

        await renderSet();
        await screen.findByRole('button', { name: 'Check (mock)' });
        await changeTagTypes([intro]);

        expect(await screen.findByRole('button', { name: 'Save' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Check (mock)' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Save' }));

        expect(await screen.findByText('Template set saved')).toBeInTheDocument();
        expect(screen.getByText('GenAIx has built the tag types in the CMS.')).toBeInTheDocument();
        expect(await screen.findByRole('button', { name: 'Check (mock)' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();

        const revision = useTagTypeStore.getState().revisionId!;
        const decomposition = JSON.parse(await (await fetch(`${root}/branches/12/design/revisions/${revision}/decomposition.json`)).text()) as { tag_types: unknown; page_types: unknown };

        expect(revision).toMatch(/^r0003-[0-9a-f]{4}$/);
        expect(decomposition).toMatchObject({ tag_types: [intro], page_types: savedHome });
        expect(messages).toEqual([{ parts: [{ type: 'design_action', action: 'save', revision_id: revision }] }]);
        // Saved before GenAIx is asked to build it; the Studio's own first save is not repeated.
        expect(requests.findLastIndex((request) => request === `POST ${root}/branches/12/design/`)).toBeLessThan(requests.indexOf('POST /rest/proxy/genaix/sessions/s1/messages'));
        expect(requests.some((request) => request.startsWith('POST /rest/template'))).toBe(false);
    });

    it('has GenAIx build the tag types it proposed with Save, unchanged, before they can be checked', async () => {
        const messages: unknown[] = [];

        stubSaveCms({ pageTypes: savedHome, tagTypes: [{ ...intro, source: 'ai', confirmed: false }], message: (body) => messages.push(body) });
        const user = userEvent.setup();

        await renderSet();
        const save = await screen.findByRole('button', { name: 'Save' });

        expect(save).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Check (mock)' })).not.toBeInTheDocument();
        await user.click(save);

        // Built, though this GenAIx wrote no record of it (`built`): Save does not stay.
        expect(await screen.findByRole('button', { name: 'Check (mock)' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
        expect(messages).toEqual([{ parts: [{ type: 'design_action', action: 'save', revision_id: 'r0002-7f3a' }] }]);
    });

    it('offers no save for proposed tag types that GenAIx has built, or never builds', async () => {
        const built = { construct_id: 41, keyword: 'intro', parts: {}, spots: [{ region_id: 'rg-1', page_type: 'home', template_id: 88, tag: 'intro' }] };

        stubSaveCms({ pageTypes: savedHome, tagTypes: [{ ...intro, source: 'ai', built }, { ...intro, id: 'tt-2', source: 'ai', kind: 'layout_only', spots: [] }] });
        await renderSet();

        expect(await screen.findByRole('button', { name: 'Check (mock)' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    });

    it.each([
        ['a hand-made tag type that GenAIx has not built, e.g. as its build failed before a reload', undefined],
        ['a place GenAIx has not built of a hand-made tag type it has', { construct_id: 41, keyword: 'intro', parts: {}, spots: [] }],
    ])('offers Save, not Check, for %s', async (_case, built) => {
        const messages: unknown[] = [];

        stubSaveCms({ pageTypes: savedHome, tagTypes: [{ ...intro, source: 'hand', built }], message: (body) => messages.push(body) });
        const user = userEvent.setup();

        await renderSet();
        const save = await screen.findByRole('button', { name: 'Save' });

        expect(screen.queryByRole('button', { name: 'Check (mock)' })).not.toBeInTheDocument();
        await user.click(save);

        expect(await screen.findByRole('button', { name: 'Check (mock)' })).toBeEnabled();
        expect(messages).toEqual([{ parts: [{ type: 'design_action', action: 'save', revision_id: 'r0002-7f3a' }] }]);
    });

    it('offers neither Save nor Check while GenAIx decomposes the set', async () => {
        stubSaveCms({ pageTypes: savedHome });
        await renderSet();
        await screen.findByRole('button', { name: 'Check (mock)' });

        act(() => useDecomposeStore.getState().running(new AbortController()));
        expect(screen.queryByRole('button', { name: /^(Save|Check \(mock\))$/ })).not.toBeInTheDocument();
        await changeTagTypes([intro]);
        expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();

        act(() => useDecomposeStore.getState().reset());
        expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    });

    it('offers no check while GenAIx still builds what was saved', async () => {
        let status = 'running';
        let polls = 0;

        stubSaveCms({
            pageTypes: savedHome,
            run: () => {
                polls += 1;

                return { status };
            },
        });
        const user = userEvent.setup();

        await renderSet();
        await screen.findByRole('button', { name: 'Check (mock)' });
        await changeTagTypes([intro]);
        await user.click(await screen.findByRole('button', { name: 'Save' }));

        await waitFor(() => expect(polls).toBe(1));
        // Saved, but not built yet: the overlay says GenAIx is at work, and there is nothing to check.
        expect(screen.getByRole('status')).toHaveTextContent('GenAIx is saving and making changes');
        expect(screen.queryByRole('button', { name: 'Check (mock)' })).not.toBeInTheDocument();

        status = 'completed';
        expect(await screen.findByRole('button', { name: 'Check (mock)' }, { timeout: 4000 })).toBeEnabled();
        expect(screen.queryByText('GenAIx is saving and making changes')).not.toBeInTheDocument();
    });

    it('locks the canvas under the overlay until a save is done: no clicks, no keys, no "Undo" of an open toast', async () => {
        let status = 'running';

        function ToastWithUndo() {
            const toast = useToast();

            return <button type="button" onClick={() => toast.add({ title: 'Tag type created', actionProps: { children: 'Undo' } })}>Add toast</button>; // eslint-disable-line no-restricted-syntax -- a test's own trigger
        }

        stubSaveCms({ pageTypes: savedHome, run: () => ({ status }) });
        const user = userEvent.setup();

        renderWithRouter(<><CanvasOfSet /><ToastWithUndo /></>, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) });
        await user.click(await screen.findByRole('button', { name: 'Open home' }));
        await screen.findByRole('button', { name: 'Check (mock)' });
        await changeTagTypes([intro]);
        await user.click(screen.getByRole('button', { name: 'Add toast' }));
        await screen.findByText('Tag type created');
        await user.click(await screen.findByRole('button', { name: 'Save' }));

        const overlay = await screen.findByRole('status');
        const tab = () => screen.getByRole('tab', { name: 'home' });

        expect(overlay.closest('[inert]')).toBeNull();
        expect(tab().closest('[inert]')).not.toBeNull();
        expect(screen.getByRole('button', { name: 'Edit' }).closest('[inert]')).not.toBeNull();
        await waitFor(() => expect(screen.queryByText('Tag type created')).not.toBeInTheDocument());

        fireEvent.keyDown(document, { key: 'Escape' });
        expect(tab()).toHaveAttribute('aria-selected', 'true');

        status = 'completed';
        await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument(), { timeout: 4000 });
        expect(tab().closest('[inert]')).toBeNull();

        fireEvent.keyDown(document, { key: 'Escape' });
        await waitFor(() => expect(tab()).toHaveAttribute('aria-selected', 'false'));
    });

    it('locks the canvas while GenAIx decomposes the set, under the overlay until its tag types appear', async () => {
        stubSaveCms({ pageTypes: savedHome });
        const user = userEvent.setup();

        await renderSet();
        await user.click(await screen.findByRole('button', { name: 'Open home' }));
        const tab = () => screen.getByRole('tab', { name: 'home' });

        act(() => useDecomposeStore.getState().running(new AbortController()));
        expect(screen.getByRole('status')).toHaveTextContent('GenAIx is decomposing …');
        expect(tab().closest('[inert]')).not.toBeNull();
        expect(screen.getByRole('button', { name: 'Edit' }).closest('[inert]')).not.toBeNull();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(tab()).toHaveAttribute('aria-selected', 'true');

        act(() => useDecomposeStore.getState().revealing(['tt-1']));
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
        expect(tab().closest('[inert]')).not.toBeNull();

        act(() => useDecomposeStore.getState().reset());
        expect(tab().closest('[inert]')).toBeNull();
        fireEvent.keyDown(document, { key: 'Escape' });
        await waitFor(() => expect(tab()).toHaveAttribute('aria-selected', 'false'));
    });

    it('names the tag types that are not in the templates by GenAIx\'s record of the build, instead of saying they are built', async () => {
        const upload = async (dir: string, name: string, content: string) => {
            const body = new FormData();

            body.append('file', new File([content], name));
            await fetch(`${root}/${dir}/`, { method: 'POST', body });
        };
        const design = 'branches/12/design';
        const recorded = 'r0004-bbbb';
        const spots = [{ region_id: 'rg-1', page_type: 'home', template_id: 88, tag: 'intro' }];
        const outro: TagType = { ...intro, id: 'tt-2', name: 'Outro', spots: [{ region_id: 'rg-2', page_type: 'home', selector: 'body > p' }] };

        stubSaveCms({
            pageTypes: savedHome,
            // GenAIx's revision after the build: the intro is in the template, the outro was not built.
            message: async () => {
                const current = JSON.parse(await (await fetch(`${root}/${design}/design.json`)).text()) as { revisions: object[] };
                const tagTypes = [{ ...intro, built: { construct_id: 44, keyword: 'intro', parts: {}, spots } }, outro];

                for (const [name, content] of Object.entries(files)) {
                    await upload(`${design}/revisions/${recorded}/variants/imported/pages`, name, content);
                }

                await upload(`${design}/revisions/${recorded}`, 'decomposition.json', JSON.stringify({ revision_id: recorded, page_types: savedHome, tag_types: tagTypes }));
                await upload(design, 'design.json', JSON.stringify({ ...current, current_revision: recorded, revisions: [...current.revisions, { id: recorded, previous: null, label: 'Saved', by: 'genaix', at: '2026-12-23T00:00:00Z' }] }));
            },
        });
        const user = userEvent.setup();

        await renderSet();
        await screen.findByRole('button', { name: 'Check (mock)' });
        await changeTagTypes([intro, outro]);
        await user.click(await screen.findByRole('button', { name: 'Save' }));

        expect(await screen.findByText('GenAIx has not placed these tag types in the templates completely:')).toBeInTheDocument();
        expect(screen.getByText('Outro')).toBeInTheDocument();
        expect(screen.queryByText('GenAIx has built the tag types in the CMS.')).not.toBeInTheDocument();
        await waitFor(() => expect(useTagTypeStore.getState().revisionId).toBe(recorded));
    });

    it('saves a change of samples only without GenAIx: a new revision, nothing built', async () => {
        const messages: unknown[] = [];
        const heading = { id: 'p1', name: 'Heading', element: ':scope', editors: 'editable' as const };

        stubSaveCms({ pageTypes: savedHome, message: (body) => messages.push(body) });
        const user = userEvent.setup();

        await renderSet();
        await screen.findByRole('button', { name: 'Check (mock)' });
        await changeTagTypes([{ ...intro, parts: [heading] }]);
        await user.click(await screen.findByRole('button', { name: 'Save' }));
        await screen.findByRole('button', { name: 'Check (mock)' });
        expect(messages).toHaveLength(1);

        await changeTagTypes([{ ...intro, parts: [{ ...heading, value: 'Welcome' }] }]);
        await user.click(await screen.findByRole('button', { name: 'Save' }));

        expect(await screen.findByRole('button', { name: 'Check (mock)' })).toBeEnabled();
        expect(messages).toHaveLength(1);

        const revision = useTagTypeStore.getState().revisionId!;
        const decomposition = JSON.parse(await (await fetch(`${root}/branches/12/design/revisions/${revision}/decomposition.json`)).text()) as { tag_types: TagType[] };

        expect(revision).toMatch(/^r0004-[0-9a-f]{4}$/);
        expect(decomposition.tag_types[0]!.parts).toEqual([{ ...heading, value: 'Welcome' }]);
    });

    it('keeps the tag types saved when GenAIx does not build them, and has GenAIx build the same revision with the next Save', async () => {
        const messages: unknown[] = [];
        let status = 'failed';
        const requests = stubSaveCms({
            pageTypes: savedHome,
            message: (body) => messages.push(body),
            run: () => (status === 'failed' ? { status, error: { type: 'about:blank', title: 'Failed', status: 409, detail: 'Template home is locked.' } } : { status }),
        });
        const user = userEvent.setup();

        await renderSet();
        await screen.findByRole('button', { name: 'Check (mock)' });
        await changeTagTypes([intro]);
        await user.click(await screen.findByRole('button', { name: 'Save' }));

        expect(await screen.findByText('Saved, but GenAIx could not build the tag types in the CMS. Save again to retry.')).toBeInTheDocument();
        expect(screen.getByText('Template home is locked.')).toBeInTheDocument();
        expect(await screen.findByRole('button', { name: 'Save' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Check (mock)' })).not.toBeInTheDocument();

        const revision = useTagTypeStore.getState().revisionId!;
        const uploads = requests.filter((request) => request === `POST ${root}/branches/12/design/`).length;

        status = 'completed';
        await user.click(screen.getByRole('button', { name: 'Save' }));

        expect(await screen.findByText('GenAIx has built the tag types in the CMS.')).toBeInTheDocument();
        expect(await screen.findByRole('button', { name: 'Check (mock)' })).toBeEnabled();
        expect(messages).toEqual([
            { parts: [{ type: 'design_action', action: 'save', revision_id: revision }] },
            { parts: [{ type: 'design_action', action: 'save', revision_id: revision }] },
        ]);
        // No new revision for the second try.
        expect(requests.filter((request) => request === `POST ${root}/branches/12/design/`)).toHaveLength(uploads);
    });

    it('saves changed tag types of a set not in the CMS yet first, then the set into the CMS, then has GenAIx build them', async () => {
        const messages: { parts: { revision_id: string }[] }[] = [];
        const requests = stubSaveCms({ message: (body) => messages.push(body as { parts: { revision_id: string }[] }) });
        const user = userEvent.setup();

        await renderSet();
        await changeTagTypes([intro]);
        await user.click(await screen.findByRole('button', { name: 'Save' }));

        expect(await screen.findByText('3 templates saved to the CMS')).toBeInTheDocument();
        expect(await screen.findByRole('button', { name: 'Check (mock)' })).toBeEnabled();

        const revision = messages[0]!.parts[0]!.revision_id;
        const decomposition = JSON.parse(await (await fetch(`${root}/branches/12/design/revisions/${revision}/decomposition.json`)).text()) as { tag_types: unknown; page_types: unknown[] };

        // The tag types' revision r0003, the first save's r0004 on top of it, which GenAIx builds.
        expect(revision).toMatch(/^r0004-[0-9a-f]{4}$/);
        expect(useTagTypeStore.getState().revisionId).toBe(revision);
        expect(decomposition.tag_types).toEqual([intro]);
        expect(decomposition.page_types).toHaveLength(3);
        expect(requests.some((request) => /^POST .*\/revisions\/r0003-[0-9a-f]{4}\/$/.test(request))).toBe(true);
        expect(requests.findLastIndex((request) => request.startsWith('POST /rest/template'))).toBeLessThan(requests.indexOf('POST /rest/proxy/genaix/sessions/s1/messages'));
    });

    it('has GenAIx build nothing on a first save without tag types', async () => {
        const requests = stubSaveCms();
        const user = userEvent.setup();

        await renderSet();
        await user.click(await screen.findByRole('button', { name: 'Save' }));

        expect(await screen.findByText('3 templates saved to the CMS')).toBeInTheDocument();
        expect(screen.queryByText('GenAIx has built the tag types in the CMS.')).not.toBeInTheDocument();
        expect(requests.some((request) => request.includes('/rest/proxy/genaix/'))).toBe(false);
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

        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Check not passed' })).not.toBeInTheDocument());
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
        // By its name: Base UI makes the toast a dialog too.
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Check not passed' })).not.toBeInTheDocument());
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

    it('takes over what is typed in a field, which is only done once it is left, before it saves with Ctrl+S', async () => {
        const messages: unknown[] = [];

        stubSaveCms({ pageTypes: savedHome, message: (body) => messages.push(body) });
        const user = userEvent.setup();

        renderWithRouter(<><CanvasOfSet /><input aria-label="Name" onBlur={() => useTagTypeStore.getState().change([intro])} /></>, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) });
        await screen.findByRole('button', { name: 'Check (mock)' });
        await waitFor(() => expect(useTagTypeStore.getState().revisionId).not.toBeNull());
        await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Intro');
        await user.keyboard('{Control>}s{/Control}');

        await waitFor(() => expect(messages).toHaveLength(1));
        expect(useTagTypeStore.getState().savedTagTypes).toEqual([intro]);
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

    describe('leaving the set', () => {
        // The canvas stays mounted at the root, so leaving is a way to another set's page.
        const leave = (router: ReturnType<typeof renderWithRouter>['router']) => act(() => {
            void router.navigate({ to: '/sets/$setId', params: { setId: '13' } });
        });

        it('lets the set be left without a question when nothing is unsaved', async () => {
            stubSaveCms({ pageTypes: savedHome });
            const { router } = await renderSet();

            await screen.findByRole('button', { name: 'Check (mock)' });
            leave(router);

            await waitFor(() => expect(router.state.location.pathname).toBe('/sets/13'));
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        });

        it('asks before the set is left with unsaved tag types: Cancel stays with them, Discard leaves without them', async () => {
            const requests = stubSaveCms({ pageTypes: savedHome });
            const user = userEvent.setup();
            const { router } = await renderSet();

            await screen.findByRole('button', { name: 'Check (mock)' });
            await changeTagTypes([intro]);
            leave(router);
            await user.click(within(await screen.findByRole('dialog', { name: 'Unsaved changes' })).getByRole('button', { name: 'Cancel' }));

            await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
            expect(router.state.location.pathname).toBe('/');
            expect(useTagTypeStore.getState().tagTypes).toEqual([intro]);

            leave(router);
            await user.click(within(await screen.findByRole('dialog', { name: 'Unsaved changes' })).getByRole('button', { name: 'Discard changes' }));

            await waitFor(() => expect(router.state.location.pathname).toBe('/sets/13'));
            expect(useTagTypeStore.getState().tagTypes).toEqual([]);
            expect(requests.some((request) => request.startsWith('POST') && request.includes('/revisions/r0003-'))).toBe(false);
        });

        it('saves from the question and leaves once everything is sent', async () => {
            const messages: unknown[] = [];
            const user = userEvent.setup();

            stubSaveCms({ pageTypes: savedHome, message: (body) => {
                messages.push(body);
            } });
            const { router } = await renderSet();
            const sentWhenLeft: number[] = [];

            router.history.subscribe(() => sentWhenLeft.push(messages.length));
            await screen.findByRole('button', { name: 'Check (mock)' });
            await changeTagTypes([intro]);
            leave(router);
            await user.click(within(await screen.findByRole('dialog', { name: 'Unsaved changes' })).getByRole('button', { name: 'Save' }));

            await waitFor(() => expect(router.state.location.pathname).toBe('/sets/13'));
            // Left only once GenAIx had taken the build.
            expect(sentWhenLeft).toEqual([1]);
            expect(useTagTypeStore.getState().revisionId).toMatch(/^r0003-[0-9a-f]{4}$/);
        });

        it('waits for a save still sending, and lets the user go once GenAIx has taken it, while it still builds', async () => {
            let take!: () => void;
            const taken = new Promise<void>((resolve) => {
                take = resolve;
            });
            let status = 'running';
            const requests = stubSaveCms({ pageTypes: savedHome, message: () => taken, run: () => ({ status }) });
            const user = userEvent.setup();
            const { router } = await renderSet();

            await screen.findByRole('button', { name: 'Check (mock)' });
            await changeTagTypes([intro]);
            await user.click(await screen.findByRole('button', { name: 'Save' }));
            await waitFor(() => expect(requests).toContain('POST /rest/proxy/genaix/sessions/s1/messages'));
            leave(router);

            const dialog = await screen.findByRole('dialog', { name: 'Still sending' });

            expect(within(dialog).getByRole('button', { name: 'Sending …' })).toBeDisabled();
            expect(within(dialog).queryByRole('button', { name: 'Discard changes' })).not.toBeInTheDocument();
            expect(router.state.location.pathname).toBe('/');

            act(() => take());

            await waitFor(() => expect(router.state.location.pathname).toBe('/sets/13'));
            expect(screen.getByRole('status')).toHaveTextContent('GenAIx is saving and making changes');

            status = 'completed';
            await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument(), { timeout: 4000 });
        });

        it('lets the browser ask before a reload or closing the tab while tag types are unsaved', async () => {
            stubSaveCms({ pageTypes: savedHome });
            const rootRoute = createRootRoute({ component: () => <><CanvasOfSet /><Outlet /></> });
            const router = createRouter({ routeTree: rootRoute.addChildren([createRoute({ getParentRoute: () => rootRoute, path: '/', component: () => null })]), history: createHashHistory() });
            const Wrapper = createWrapper(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
            const unload = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

            render(<Wrapper><RouterProvider router={router} /></Wrapper>);
            await screen.findByRole('button', { name: 'Check (mock)' });
            expect(unload()).toBe(false);

            await changeTagTypes([intro]);
            await waitFor(() => expect(unload()).toBe(true));

            act(() => useTagTypeStore.getState().discard());
            await waitFor(() => expect(unload()).toBe(false));
        });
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
