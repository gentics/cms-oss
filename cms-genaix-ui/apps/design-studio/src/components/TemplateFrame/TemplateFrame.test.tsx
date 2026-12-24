import { QueryClient } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createWrapper } from '@shared/test/renderWithProviders';

import type { FrameCommand, FrameFocus, FrameGroup } from '@/helper/frameEditing/frameEditing';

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

function renderFrame(variant?: 'page' | 'thumbnail', onLink?: (href: string) => void) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    return render(<TemplateFrame setId="12" name="home" path={path} variant={variant} onLink={onLink} />, { wrapper: createWrapper(queryClient) });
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
            editing: expect.objectContaining({ isEditing: false }),
        }, '*');
    });

    it('reports a link clicked in its own frame, and nothing from another window or of another shape', async () => {
        const onLink = vi.fn();

        stubPage();
        renderFrame('page', onLink);

        const { contentWindow } = await screen.findByTitle<HTMLIFrameElement>('Template home');
        const post = (data: unknown, source: MessageEventSource | null) => window.dispatchEvent(new MessageEvent('message', { data, source }));

        post({ type: 'gx-frame-link', href: 'kontakt.html' }, window);
        post({ type: 'gx-frame-link', href: 7 }, contentWindow);
        post({ type: 'other', href: 'kontakt.html' }, contentWindow);
        post(null, contentWindow);
        expect(onLink).not.toHaveBeenCalled();

        post({ type: 'gx-frame-link', href: 'kontakt.html' }, contentWindow);
        expect(onLink).toHaveBeenCalledExactlyOnceWith('kontakt.html');
    });

    it('sends the place to scroll to with the page, and a later one on its own, also the same place again', async () => {
        stubPage();

        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const at = (hash: string) => <TemplateFrame setId="12" name="home" path={path} anchor={{ hash }} />;
        const { rerender } = render(at('#form'), { wrapper: createWrapper(queryClient) });
        const frameWindow = (await screen.findByTitle<HTMLIFrameElement>('Template home')).contentWindow!;
        const postMessage = vi.spyOn(frameWindow, 'postMessage').mockImplementation(() => {});

        postReady(frameWindow);
        expect(postMessage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'gx-frame-document', hash: '#form' }), '*');

        postMessage.mockClear();
        rerender(at('#team'));
        rerender(at('#team'));
        expect(postMessage.mock.calls).toEqual([[{ type: 'gx-frame-scroll', hash: '#team' }, '*'], [{ type: 'gx-frame-scroll', hash: '#team' }, '*']]);
    });

    it('runs editing mode in the frame, before it stops links', async () => {
        stubPage();
        renderFrame();

        const bootstrap = (await screen.findByTitle('Template home')).getAttribute('srcdoc')!;

        expect(bootstrap).toMatch(/document\.open\(\);\s*\(function startFrameEditing\(/);
        expect(bootstrap.indexOf('gx-frame-selection')).toBeLessThan(bootstrap.indexOf('gx-frame-link'));
    });

    it('sends the editing settings with the page, and again when they change, and the commands for its selection', async () => {
        stubPage();

        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const frame = (isEditing: boolean, command: FrameCommand | null = null) => (
            <TemplateFrame setId="12" name="home" path={path} isEditing={isEditing} command={command}>
                <span>Selection bar</span>
            </TemplateFrame>
        );
        const { rerender } = render(frame(true), { wrapper: createWrapper(queryClient) });
        const frameWindow = (await screen.findByTitle<HTMLIFrameElement>('Template home')).contentWindow!;
        const postMessage = vi.spyOn(frameWindow, 'postMessage').mockImplementation(() => {});

        expect(screen.getByText('Selection bar')).toBeInTheDocument();

        // Nothing before the frame has its page.
        rerender(frame(true, { name: 'all' }));
        expect(postMessage).not.toHaveBeenCalled();

        postReady(frameWindow);
        expect(postMessage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
            type: 'gx-frame-document',
            editing: {
                isEditing: true,
                labels: expect.objectContaining({ heading: 'Heading', box: 'Box', quoteOpen: '“', quoteClose: '”' }),
                // jsdom loads no stylesheet, so the tokens are empty here.
                colors: expect.objectContaining({ interactive: expect.any(String), font: expect.any(String) }),
            },
        }), '*');

        postMessage.mockClear();
        rerender(frame(false));
        rerender(frame(false, { name: 'parent' }));
        rerender(frame(false, { name: 'parent' }));
        expect(postMessage.mock.calls).toEqual([
            [{ type: 'gx-frame-editing', settings: expect.objectContaining({ isEditing: false }) }, '*'],
            [{ type: 'gx-frame-command', command: 'parent' }, '*'],
            [{ type: 'gx-frame-command', command: 'parent' }, '*'],
        ]);
    });

    it('reports the selection and the keys from its own frame, and nothing from another window or of another shape', async () => {
        const onSelection = vi.fn();
        const onKey = vi.fn();

        stubPage();

        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

        render(<TemplateFrame setId="12" name="home" path={path} isEditing onSelection={onSelection} onKey={onKey} />, { wrapper: createWrapper(queryClient) });

        const { contentWindow } = await screen.findByTitle<HTMLIFrameElement>('Template home');
        const post = (data: unknown, source: MessageEventSource | null) => window.dispatchEvent(new MessageEvent('message', { data, source }));
        const selection = { count: 2, canSelectParent: true, rect: { top: 10, left: 20, width: 300, height: 40 }, viewport: { width: 1000, height: 700 }, ids: [3, 7] };

        post({ type: 'gx-frame-selection', ...selection }, window);
        post({ type: 'gx-frame-selection', ...selection, count: -1 }, contentWindow);
        post({ type: 'gx-frame-selection', ...selection, count: '2' }, contentWindow);
        post({ type: 'gx-frame-selection', ...selection, rect: { top: 10 } }, contentWindow);
        post({ type: 'gx-frame-selection', ...selection, viewport: null }, contentWindow);
        post({ type: 'gx-frame-key', key: 'Escape' }, window);
        post({ type: 'gx-frame-key', key: 'Enter' }, contentWindow);
        expect(onSelection).not.toHaveBeenCalled();
        expect(onKey).not.toHaveBeenCalled();

        post({ type: 'gx-frame-selection', ...selection, extra: 'ignored' }, contentWindow);
        post({ type: 'gx-frame-selection', ...selection, count: 0, rect: null }, contentWindow);
        post({ type: 'gx-frame-key', key: 'ArrowLeft' }, contentWindow);
        expect(onSelection.mock.calls).toEqual([[selection], [{ ...selection, count: 0, rect: null }]]);
        expect(onKey).toHaveBeenCalledExactlyOnceWith('ArrowLeft');
    });

    it('reports the elements, the hovered one and the selected ids from its own frame only in their shape, and sends "toggle" and "hover" by id', async () => {
        const onSelection = vi.fn();
        const onElements = vi.fn();
        const onHover = vi.fn();

        stubPage();

        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const frame = (command: FrameCommand | null = null) => (
            <TemplateFrame setId="12" name="home" path={path} isEditing onSelection={onSelection} onElements={onElements} onHover={onHover} command={command} />
        );
        const { rerender } = render(frame(), { wrapper: createWrapper(queryClient) });
        const { contentWindow } = await screen.findByTitle<HTMLIFrameElement>('Template home');
        const post = (data: unknown, source: MessageEventSource | null) => window.dispatchEvent(new MessageEvent('message', { data, source }));
        const nav = { id: 3, parentId: null, tag: 'nav', kind: 'container', text: '', hasBackground: false, selector: 'body > nav', className: 'menu' };
        const link = { id: 4, parentId: 3, tag: 'a', kind: 'link', text: 'Private', hasBackground: false, selector: 'body > nav > a', className: '' };
        const selection = { count: 1, canSelectParent: true, rect: null, viewport: { width: 1000, height: 700 } };

        post({ type: 'gx-frame-tree', elements: [nav, link] }, window);
        post({ type: 'gx-frame-tree', elements: [nav, { ...link, kind: 'video' }] }, contentWindow);
        post({ type: 'gx-frame-tree', elements: [nav, { ...link, id: 0 }] }, contentWindow);
        post({ type: 'gx-frame-tree', elements: [nav, { ...link, parentId: '3' }] }, contentWindow);
        post({ type: 'gx-frame-tree', elements: [nav, { ...link, text: null }] }, contentWindow);
        post({ type: 'gx-frame-tree', elements: 'nav' }, contentWindow);
        post({ type: 'gx-frame-hover', id: 4 }, window);
        post({ type: 'gx-frame-hover', id: 1.5 }, contentWindow);
        post({ type: 'gx-frame-hover' }, contentWindow);
        post({ type: 'gx-frame-selection', ...selection }, contentWindow);
        post({ type: 'gx-frame-selection', ...selection, ids: ['4'] }, contentWindow);
        expect(onElements).not.toHaveBeenCalled();
        expect(onHover).not.toHaveBeenCalled();
        expect(onSelection).not.toHaveBeenCalled();

        post({ type: 'gx-frame-tree', elements: [nav, { ...link, extra: 'ignored' }] }, contentWindow);
        post({ type: 'gx-frame-hover', id: 4 }, contentWindow);
        post({ type: 'gx-frame-hover', id: null }, contentWindow);
        post({ type: 'gx-frame-selection', ...selection, ids: [4] }, contentWindow);
        expect(onElements).toHaveBeenCalledExactlyOnceWith([nav, link]);
        expect(onHover.mock.calls).toEqual([[4], [null]]);
        expect(onSelection).toHaveBeenCalledExactlyOnceWith({ ...selection, ids: [4] });

        const postMessage = vi.spyOn(contentWindow!, 'postMessage').mockImplementation(() => {});

        postReady(contentWindow!);
        postMessage.mockClear();
        rerender(frame({ name: 'toggle', id: 4 }));
        rerender(frame({ name: 'hover', id: null }));
        expect(postMessage.mock.calls).toEqual([
            [{ type: 'gx-frame-command', command: 'toggle', id: 4 }, '*'],
            [{ type: 'gx-frame-command', command: 'hover', id: null }, '*'],
        ]);
    });

    it('sends the tag types\' areas once the frame has its page, only when they change, and again to a new page', async () => {
        stubPage();

        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const card: FrameGroup = { areaId: 3, memberIds: [4, 5], label: 'Card', kind: 'content', isGhost: false, isHovered: false };
        const ghost: FrameGroup = { areaId: 6, memberIds: [], label: 'Same as Card · click to link', kind: 'content', isGhost: true, isHovered: false };
        const frame = (groups: FrameGroup[], command: FrameCommand | null = null, pagePath = path) => (
            <TemplateFrame setId="12" name="home" path={pagePath} isEditing groups={groups} command={command} />
        );
        const { rerender } = render(frame([card]), { wrapper: createWrapper(queryClient) });
        const { contentWindow } = await screen.findByTitle<HTMLIFrameElement>('Template home');
        const postMessage = vi.spyOn(contentWindow!, 'postMessage').mockImplementation(() => {});
        const groupsSent = () => postMessage.mock.calls.filter(([message]) => (message as { type: string }).type === 'gx-frame-groups');

        // Nothing before the frame has its page; then the ones it has, as soon as they change.
        rerender(frame([{ ...card }]));
        expect(groupsSent()).toHaveLength(0);
        postReady(contentWindow);
        rerender(frame([{ ...card }]));
        expect(groupsSent()).toEqual([[{ type: 'gx-frame-groups', groups: [card] }, '*']]);

        // The same areas in a new array: not again.
        rerender(frame([{ ...card }]));
        rerender(frame([card, ghost]));
        rerender(frame([]));
        expect(groupsSent().map(([message]) => message)).toEqual([
            { type: 'gx-frame-groups', groups: [card] },
            { type: 'gx-frame-groups', groups: [card, ghost] },
            { type: 'gx-frame-groups', groups: [] },
        ]);

        // The elements to select, by id.
        postMessage.mockClear();
        rerender(frame([], { name: 'select', ids: [4, 5] }));
        expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'gx-frame-command', command: 'select', ids: [4, 5] }, '*');

        // A new page (another template, a new frame) starts without any: the next ones go to it, also the same as the
        // last ones sent to the old page.
        rerender(frame([card]));
        expect(groupsSent().at(-1)?.[0]).toEqual({ type: 'gx-frame-groups', groups: [card] });

        const otherPath = path.replace('home.de', 'kontakt.de');

        rerender(frame([card], null, otherPath));
        await vi.waitFor(() => expect(screen.getByTitle<HTMLIFrameElement>('Template home').contentWindow).not.toBe(contentWindow));

        const newWindow = screen.getByTitle<HTMLIFrameElement>('Template home').contentWindow!;
        const newPostMessage = vi.spyOn(newWindow, 'postMessage').mockImplementation(() => {});

        postReady(newWindow);
        rerender(frame([{ ...card }], null, otherPath));
        expect(newPostMessage.mock.calls.filter(([message]) => (message as { type: string }).type === 'gx-frame-groups')).toEqual([[{ type: 'gx-frame-groups', groups: [card] }, '*']]);
    });

    it('selects the same elements again when the same page loads again in another revision, not on another page', async () => {
        stubPage();

        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const frame = (pagePath: string) => <TemplateFrame setId="12" name="home" path={pagePath} isEditing onSelection={vi.fn()} onElements={vi.fn()} />;
        const { rerender } = render(frame(path), { wrapper: createWrapper(queryClient) });
        const title = 'Template home';
        const post = (data: unknown, source: MessageEventSource | null) => window.dispatchEvent(new MessageEvent('message', { data, source }));
        const element = (id: number, selector: string) => ({ id, parentId: null, tag: 'h1', kind: 'heading', text: '', hasBackground: false, selector, className: '' });
        const selection = (ids: number[]) => ({ type: 'gx-frame-selection', count: ids.length, canSelectParent: false, rect: null, viewport: { width: 1000, height: 700 }, ids });
        // Loads `pagePath` in a new frame, which reports its elements with new ids; the commands it gets.
        const reload = async (pagePath: string, before: Window) => {
            rerender(frame(pagePath));
            await vi.waitFor(() => expect(screen.getByTitle<HTMLIFrameElement>(title).contentWindow).not.toBe(before));

            const next = screen.getByTitle<HTMLIFrameElement>(title).contentWindow!;
            const postMessage = vi.spyOn(next, 'postMessage').mockImplementation(() => {});

            postReady(next);
            post(selection([]), next);
            post({ type: 'gx-frame-tree', elements: [element(11, 'body > h1'), element(12, 'body > p')] }, next);

            return { next, commands: postMessage.mock.calls.filter(([message]) => (message as { type: string }).type === 'gx-frame-command') };
        };
        const first = await screen.findByTitle<HTMLIFrameElement>(title);

        postReady(first.contentWindow);
        post({ type: 'gx-frame-tree', elements: [element(1, 'body > h1'), element(2, 'body > p')] }, first.contentWindow);
        post(selection([2]), first.contentWindow);

        const saved = await reload(path.replace('r0002-7f3a', 'r0003-cccc'), first.contentWindow!);

        expect(saved.commands).toEqual([[{ type: 'gx-frame-command', command: 'select', ids: [12] }, '*']]);

        post(selection([12]), saved.next);

        const other = await reload(path.replace('r0002-7f3a', 'r0003-cccc').replace('home.de', 'kontakt.de'), saved.next);

        expect(other.commands).toEqual([]);
    });

    it('reports the tag type keys and a click on a look-alike\'s label from its own frame only, in their shape', async () => {
        const onKey = vi.fn();
        const onLookAlikeClick = vi.fn();
        const onElements = vi.fn();

        stubPage();

        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

        render(<TemplateFrame setId="12" name="home" path={path} isEditing onKey={onKey} onLookAlikeClick={onLookAlikeClick} onElements={onElements} />, { wrapper: createWrapper(queryClient) });

        const { contentWindow } = await screen.findByTitle<HTMLIFrameElement>('Template home');
        const post = (data: unknown, source: MessageEventSource | null) => window.dispatchEvent(new MessageEvent('message', { data, source }));
        const nav = { id: 3, parentId: null, tag: 'nav', kind: 'container', text: '', hasBackground: false, selector: 'body > nav', className: 'menu' };

        post({ type: 'gx-frame-look-alike', id: 6 }, window);
        post({ type: 'gx-frame-look-alike', id: 0 }, contentWindow);
        post({ type: 'gx-frame-look-alike', id: '6' }, contentWindow);
        post({ type: 'gx-frame-look-alike' }, contentWindow);
        post({ type: 'gx-frame-key', key: 'g' }, window);
        post({ type: 'gx-frame-key', key: 'L' }, contentWindow);
        post({ type: 'gx-frame-key', key: 'Backspace' }, contentWindow);
        post({ type: 'gx-frame-tree', elements: [{ ...nav, selector: null }] }, contentWindow);
        post({ type: 'gx-frame-tree', elements: [{ ...nav, className: undefined }] }, contentWindow);
        expect(onLookAlikeClick).not.toHaveBeenCalled();
        expect(onKey).not.toHaveBeenCalled();
        expect(onElements).not.toHaveBeenCalled();

        post({ type: 'gx-frame-look-alike', id: 6 }, contentWindow);
        ['g', 'G', 'l', 'Delete'].forEach((key) => post({ type: 'gx-frame-key', key }, contentWindow));
        expect(onLookAlikeClick).toHaveBeenCalledExactlyOnceWith(6);
        expect(onKey.mock.calls).toEqual([['g'], ['G'], ['l'], ['Delete']]);
    });

    it('reports a click on a tag type\'s label from its own frame only, with a valid area id', async () => {
        const onTagTypeClick = vi.fn();

        stubPage();
        render(<TemplateFrame setId="12" name="home" path={path} isEditing onTagTypeClick={onTagTypeClick} />, { wrapper: createWrapper(new QueryClient({ defaultOptions: { queries: { retry: false } } })) });

        const { contentWindow } = await screen.findByTitle<HTMLIFrameElement>('Template home');
        const post = (data: unknown, source: MessageEventSource | null) => window.dispatchEvent(new MessageEvent('message', { data, source }));

        post({ type: 'gx-frame-tag-type', id: 6 }, window);
        post({ type: 'gx-frame-tag-type', id: 0 }, contentWindow);
        post({ type: 'gx-frame-tag-type', id: '6' }, contentWindow);
        post({ type: 'gx-frame-tag-type' }, contentWindow);
        expect(onTagTypeClick).not.toHaveBeenCalled();

        post({ type: 'gx-frame-tag-type', id: 6 }, contentWindow);
        expect(onTagTypeClick).toHaveBeenCalledExactlyOnceWith(6);
    });

    it('sends the focus once the frame has its page and only when it changes, and reports its parts and a click beside it from its own frame only', async () => {
        stubPage();

        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const focus: FrameFocus = { holeIds: [4, 5], pins: [{ index: 0, elementId: 4, number: 1, isFixed: false, isOpen: false, isHovered: false }] };
        const onPartClick = vi.fn();
        const onPartHover = vi.fn();
        const onFocusClose = vi.fn();
        const frame = (shown: FrameFocus | null) => (
            <TemplateFrame setId="12" name="home" path={path} isEditing focus={shown} onPartClick={onPartClick} onPartHover={onPartHover} onFocusClose={onFocusClose} />
        );
        const { rerender } = render(frame(focus), { wrapper: createWrapper(queryClient) });
        const { contentWindow } = await screen.findByTitle<HTMLIFrameElement>('Template home');
        const postMessage = vi.spyOn(contentWindow!, 'postMessage').mockImplementation(() => {});
        const focusSent = () => postMessage.mock.calls.filter(([message]) => (message as { type: string }).type === 'gx-frame-focus').map(([message]) => message);
        const post = (data: unknown, source: MessageEventSource | null) => window.dispatchEvent(new MessageEvent('message', { data, source }));

        rerender(frame({ ...focus }));
        expect(focusSent()).toEqual([]);
        postReady(contentWindow);
        rerender(frame({ ...focus }));
        rerender(frame({ ...focus }));
        rerender(frame(null));
        expect(focusSent()).toEqual([{ type: 'gx-frame-focus', focus }, { type: 'gx-frame-focus', focus: null }]);

        post({ type: 'gx-frame-part', index: 1 }, window);
        post({ type: 'gx-frame-part', index: -1 }, contentWindow);
        post({ type: 'gx-frame-part', index: '1' }, contentWindow);
        post({ type: 'gx-frame-part-hover', index: 1.5 }, contentWindow);
        post({ type: 'gx-frame-focus-close' }, window);
        expect(onPartClick).not.toHaveBeenCalled();
        expect(onPartHover).not.toHaveBeenCalled();
        expect(onFocusClose).not.toHaveBeenCalled();

        post({ type: 'gx-frame-part', index: 0 }, contentWindow);
        post({ type: 'gx-frame-part-hover', index: 1 }, contentWindow);
        post({ type: 'gx-frame-part-hover', index: null }, contentWindow);
        post({ type: 'gx-frame-focus-close' }, contentWindow);
        expect(onPartClick).toHaveBeenCalledExactlyOnceWith(0);
        expect(onPartHover.mock.calls).toEqual([[1], [null]]);
        expect(onFocusClose).toHaveBeenCalledOnce();
    });

    it('sends an area for the selection with its place in the frame', async () => {
        stubPage();

        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const frame = (command: FrameCommand | null = null) => <TemplateFrame setId="12" name="home" path={path} isEditing command={command} />;
        const { rerender } = render(frame(), { wrapper: createWrapper(queryClient) });
        const { contentWindow } = await screen.findByTitle<HTMLIFrameElement>('Template home');
        const postMessage = vi.spyOn(contentWindow!, 'postMessage').mockImplementation(() => {});

        postReady(contentWindow);
        postMessage.mockClear();
        rerender(frame({ name: 'area', area: { left: 0.1, top: 0, width: 0.5, height: 0.25 } }));
        expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'gx-frame-command', command: 'area', area: { left: 0.1, top: 0, width: 0.5, height: 0.25 } }, '*');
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
