import { afterEach, describe, expect, it, vi } from 'vitest';

import { type FrameEditingSettings, type FrameElement, type FrameSelection, startFrameEditing } from './frameEditing';

type FrameWindow = Window & typeof globalThis;

const labels = {
    heading: 'Heading', image: 'Image', link: 'Link', text: 'Text', section: 'Section', navigation: 'Navigation',
    header: 'Header bar', footer: 'Footer bar', box: 'Box', background: 'Background', quoteOpen: '“', quoteClose: '”',
};
const colors = {
    interactive: '#029ddd', interactiveRgb: '2, 157, 221', interactiveFill: '#1aa4de', onFill: '#fff',
    fgPrimary: '#004c77', bgSurface: '#fff', fgSecondaryRgb: '62, 72, 80', font: 'system-ui',
};

function settings(isEditing = true): FrameEditingSettings {
    return { isEditing, labels, colors };
}

// A page in its own window, as in the frame, below this test's window: jsdom's own window object, `win.parent`, which is
// not the test's `window`. Every element listed in `places` is
// laid out there ([left, top, width, height]); every other one has no size, as jsdom lays out nothing.
const page = `
<header id="header">
  <h1 id="title">Welcome to the region's <span id="inner">energy</span></h1>
  <nav id="nav"><a id="private" href="private.html">Private</a><a id="business" href="business.html">Business</a></nav>
</header>
<section id="teaser" style="background-image: url(teaser.jpg)"><p id="claim">Power</p></section>
<svg id="logo"><path id="path" d="M0 0"></path></svg>
<div id="empty"></div>
<br id="break"><script>var x = 1;</script>
<input id="search">`;
const places: Record<string, [number, number, number, number]> = {
    header: [0, 0, 800, 200], title: [10, 10, 500, 40], inner: [300, 10, 80, 40], nav: [10, 100, 300, 40],
    private: [10, 100, 100, 40], business: [120, 100, 100, 40], teaser: [0, 300, 800, 200], claim: [10, 310, 200, 30],
    logo: [700, 10, 50, 50], path: [700, 10, 50, 50], break: [0, 500, 1, 10], search: [0, 600, 200, 30],
};

// Three cards in a grid: the first two built alike, the third without its text.
const cards = `
<div id="grid">
  <article id="card1" class="card"><h3 id="head1">Tariffs</h3><p id="text1">For homes</p></article>
  <article id="card2" class="card"><h3 id="head2">Outages</h3><p id="text2">Report one</p></article>
  <article id="card3" class="card"><h3 id="head3">Careers</h3></article>
</div>`;
const cardPlaces: Record<string, [number, number, number, number]> = {
    grid: [0, 0, 900, 200], card1: [0, 0, 280, 200], head1: [10, 10, 200, 30], text1: [10, 50, 200, 20],
    card2: [300, 0, 280, 200], head2: [310, 10, 200, 30], text2: [310, 50, 200, 20], card3: [600, 0, 280, 200], head3: [610, 10, 200, 30],
};

let frames: HTMLIFrameElement[] = [];

function openFrame(html = page, layout = places) {
    const frame = document.createElement('iframe');

    document.body.append(frame);
    frames.push(frame);

    const win = frame.contentWindow as FrameWindow;

    win.document.body.innerHTML = html;
    vi.spyOn(win.Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const [left, top, width, height] = layout[this.id] ?? [0, 0, 0, 0];

        return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
    });

    // The outlines' shadow root is closed; the test keeps it to look inside.
    let shadow: ShadowRoot | null = null;
    const attachShadow = win.Element.prototype.attachShadow;

    vi.spyOn(win.Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init: ShadowRootInit) {
        shadow = attachShadow.call(this, init);

        return shadow;
    });

    return { win, outlines: (kind: string) => Array.from(shadow?.querySelectorAll(`.${kind}`) ?? []) };
}

function start(isEditing = true, html = page, layout = places) {
    const frame = openFrame(html, layout);
    const posted = vi.spyOn(frame.win.parent, 'postMessage').mockImplementation(() => {});

    startFrameEditing(frame.win, settings(isEditing));

    const element = (id: string) => frame.win.document.getElementById(id)!;
    const messages = () => posted.mock.calls.map(([message]) => message as { type: string } & Record<string, unknown>);

    return {
        ...frame,
        element,
        messages,
        // The selection the frame reported last.
        selection: () => messages().filter((message) => message.type === 'gx-frame-selection').at(-1) as unknown as FrameSelection,
        keys: () => messages().filter((message) => message.type === 'gx-frame-key').map((message) => message.key),
        click: (id: string, init: MouseEventInit = {}) => element(id).dispatchEvent(new frame.win.MouseEvent('click', { bubbles: true, cancelable: true, ...init })),
        hover: (id: string) => element(id).dispatchEvent(new frame.win.MouseEvent('mousemove', { bubbles: true })),
        press: (key: string, id = 'header') => element(id).dispatchEvent(new frame.win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })),
        // A message from the Studio, the frame's parent.
        send: (data: unknown) => frame.win.dispatchEvent(new frame.win.MessageEvent('message', { data, source: frame.win.parent })),
    };
}

describe('startFrameEditing', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        frames.forEach((frame) => frame.remove());
        frames = [];
    });

    it('outlines every selectable element: visible, in the body, nothing inside a text or media element, no script or line break', () => {
        const frame = start();

        // header, h1, nav, both links, the section, its paragraph, the svg and the input; not the span in the h1, the
        // svg's path, the empty div, the line break or the script.
        expect(frame.outlines('all')).toHaveLength(9);
        expect(frame.selection()).toEqual({ type: 'gx-frame-selection', count: 0, canSelectParent: false, rect: null, viewport: { width: expect.any(Number), height: expect.any(Number) }, ids: [] });

        frame.press('a');

        expect(frame.selection().count).toBe(9);
        expect(frame.selection().rect).toEqual({ top: 0, left: 0, width: 800, height: 630 });
    });

    it('outlines the innermost selectable element under the mouse with its label, but not one that is selected', () => {
        const frame = start();

        frame.hover('inner');
        expect(frame.outlines('hover').map((outline) => outline.textContent)).toEqual(['Heading “Welcome to the region\'…”']);

        // One of two links built alike (see the look-alike test).
        frame.hover('private');
        expect(frame.outlines('hover').map((outline) => outline.textContent)).toEqual(['Link “Private” · ×2']);

        frame.hover('nav');
        expect(frame.outlines('hover').map((outline) => outline.textContent)).toEqual(['Navigation']);

        frame.hover('teaser');
        expect(frame.outlines('hover').map((outline) => outline.textContent)).toEqual(['Section · Background']);

        frame.hover('path');
        expect(frame.outlines('hover').map((outline) => outline.textContent)).toEqual(['Image']);

        frame.click('path');
        frame.hover('path');
        expect(frame.outlines('hover')).toHaveLength(0);
        expect(frame.outlines('on').map((outline) => outline.textContent)).toEqual(['Image']);
    });

    it('toggles an element with a click, with or without Shift, and clears the selection with a click on nothing selectable', () => {
        const frame = start();

        frame.click('title');
        expect(frame.selection()).toMatchObject({ count: 1, canSelectParent: true, rect: { top: 10, left: 10, width: 500, height: 40 } });

        frame.click('claim', { shiftKey: true });
        expect(frame.selection().count).toBe(2);

        frame.click('inner');
        expect(frame.selection().count).toBe(1);

        frame.click('claim', { shiftKey: true });
        frame.click('logo');
        expect(frame.selection().count).toBe(1);

        frame.click('empty');
        expect(frame.selection()).toMatchObject({ count: 0, rect: null });
    });

    it('takes a layout container with everything inside it, and lets it go with them; one with a background image goes alone', () => {
        const frame = start();

        frame.click('header');
        // The header, its heading, its navigation and both links.
        expect(frame.selection().count).toBe(5);
        expect(frame.outlines('on').map((outline) => outline.textContent)).toEqual(['', '', '', '', '']);

        frame.click('header');
        expect(frame.selection().count).toBe(0);

        frame.click('teaser');
        expect(frame.selection()).toMatchObject({ count: 1, canSelectParent: false });
    });

    it('selects the parents of the selection, each with its contents, and all, and clears, as the Studio asks', () => {
        const frame = start();

        frame.click('private');
        frame.send({ type: 'gx-frame-command', command: 'parent' });
        // The navigation with both links.
        expect(frame.selection()).toMatchObject({ count: 3, canSelectParent: true });

        frame.send({ type: 'gx-frame-command', command: 'parent' });
        // The header with everything inside it; the header itself has no parent, but its contents do (mockup).
        expect(frame.selection()).toMatchObject({ count: 5, canSelectParent: true });

        frame.send({ type: 'gx-frame-command', command: 'parent' });
        expect(frame.selection().count).toBe(5);

        frame.send({ type: 'gx-frame-command', command: 'clear' });
        expect(frame.selection().count).toBe(0);

        frame.send({ type: 'gx-frame-command', command: 'all' });
        expect(frame.selection().count).toBe(9);
    });

    it('adds every element lying completely inside a dragged frame, and ignores the click that ends the drag', () => {
        const frame = start();
        const { win } = frame;

        frame.click('claim');
        frame.element('nav').dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: 95 }));
        frame.element('nav').dispatchEvent(new win.MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 250, clientY: 150 }));
        expect(frame.outlines('marquee')).toHaveLength(1);

        frame.element('business').dispatchEvent(new win.MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, clientX: 250, clientY: 150 }));
        frame.click('business');

        // The paragraph from before, and the two links; the navigation (300 px wide) sticks out.
        expect(frame.selection().count).toBe(3);
        expect(frame.outlines('marquee')).toHaveLength(0);
    });

    it('takes a press that moves less than 5 px for a click, not a drag', () => {
        const frame = start();
        const { win } = frame;

        frame.element('title').dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 20, clientY: 20 }));
        frame.element('title').dispatchEvent(new win.MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 23, clientY: 22 }));
        frame.element('title').dispatchEvent(new win.MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, clientX: 23, clientY: 22 }));
        frame.click('title');

        expect(frame.outlines('marquee')).toHaveLength(0);
        expect(frame.selection().count).toBe(1);
    });

    it('selects all with A and clears with Esc; without a selection Esc and ← → go to the Studio; not while typing', () => {
        const frame = start();

        frame.press('a');
        expect(frame.selection().count).toBe(9);

        frame.press('Escape');
        expect(frame.selection().count).toBe(0);
        expect(frame.keys()).toEqual([]);

        frame.press('Escape');
        frame.press('ArrowLeft');
        frame.press('ArrowRight');
        frame.press('a', 'search');
        expect(frame.keys()).toEqual(['Escape', 'ArrowLeft', 'ArrowRight']);
        expect(frame.selection().count).toBe(0);
    });

    it('keeps clicks from the page and its links while editing, and hands them back with no selection or outline when it ends', () => {
        const frame = start();
        const pageClick = vi.fn();

        frame.win.addEventListener('click', pageClick, true);
        frame.element('private').addEventListener('click', pageClick);

        expect(frame.click('private')).toBe(false);
        expect(pageClick).not.toHaveBeenCalled();
        expect(frame.selection().count).toBe(1);

        frame.send({ type: 'gx-frame-editing', settings: settings(false) });

        expect(frame.selection().count).toBe(0);
        expect(frame.win.document.querySelector('gx-editing')).toBeNull();
        expect(frame.click('private')).toBe(true);
        expect(pageClick).toHaveBeenCalledTimes(2);

        frame.press('a');
        expect(frame.selection().count).toBe(0);

        frame.send({ type: 'gx-frame-editing', settings: settings(true) });
        expect(frame.win.document.querySelector('gx-editing')).not.toBeNull();
    });

    it('lists the selectable elements in page order with an id each, again only when they change, and none when editing is off', () => {
        const frame = start();
        const trees = () => frame.messages().filter((message) => message.type === 'gx-frame-tree').map((message) => message.elements);
        const element = (id: number, parentId: number | null, tag: string, kind: string, text = '', hasBackground = false) => ({ id, parentId, tag, kind, text, hasBackground });

        expect(trees()).toEqual([[
            element(1, null, 'header', 'container'),
            element(2, 1, 'h1', 'heading', 'Welcome to the region\'s energy'),
            element(3, 1, 'nav', 'container'),
            element(4, 3, 'a', 'link', 'Private'),
            element(5, 3, 'a', 'link', 'Business'),
            element(6, null, 'section', 'container', '', true),
            element(7, 6, 'p', 'text', 'Power'),
            element(8, null, 'svg', 'image'),
            element(9, null, 'input', 'text'),
        ]]);

        frame.hover('title');
        expect(trees()).toHaveLength(1);

        // Longer than 30 characters: cut, with `…`. The elements keep their ids.
        frame.element('claim').textContent = 'Power for the whole region, from the region';
        frame.element('business').remove();
        frame.hover('private');
        expect(trees()).toHaveLength(2);
        expect(trees()[1]).toEqual([
            element(1, null, 'header', 'container'),
            element(2, 1, 'h1', 'heading', 'Welcome to the region\'s energy'),
            element(3, 1, 'nav', 'container'),
            element(4, 3, 'a', 'link', 'Private'),
            element(6, null, 'section', 'container', '', true),
            element(7, 6, 'p', 'text', 'Power for the whole region, fr…'),
            element(8, null, 'svg', 'image'),
            element(9, null, 'input', 'text'),
        ]);

        frame.send({ type: 'gx-frame-editing', settings: settings(false) });
        expect(trees().at(-1)).toEqual([]);
    });

    it('builds the tree again only when the page changed, not on a hover, and follows a change of the page without one', async () => {
        const frame = start();
        const trees = () => frame.messages().filter((message) => message.type === 'gx-frame-tree').map((message) => message.elements as FrameElement[]);
        const build = vi.spyOn(frame.win.Node.prototype, 'textContent', 'get');

        frame.hover('title');
        frame.hover('private');
        frame.hover('nav');
        // The hover labels read their element's text, the tree would read all of them.
        expect(build.mock.calls.length).toBeLessThan(3);
        expect(trees()).toHaveLength(1);

        // Only a text changes: the same elements, a new tree, without a hover or a scroll.
        frame.element('claim').firstChild!.nodeValue = 'More power';
        await vi.waitFor(() => expect(trees()).toHaveLength(2));
        expect(trees()[1]!.find((element) => element.tag === 'p')?.text).toBe('More power');

        // The section loses its place: no outline for it, and its paragraph moves to the top of the tree.
        frame.element('teaser').id = 'moved';
        await vi.waitFor(() => expect(trees()).toHaveLength(3));
        expect(frame.outlines('all')).toHaveLength(8);
        expect(trees()[2]!.find((element) => element.tag === 'p')).toMatchObject({ parentId: null, text: 'More power' });
    });

    it('reports the hovered element and the selected ones by id, each only when it changes', () => {
        const frame = start();
        const hovers = () => frame.messages().filter((message) => message.type === 'gx-frame-hover').map((message) => message.id);

        expect(hovers()).toEqual([]);

        frame.hover('inner');
        frame.hover('title');
        frame.hover('private');
        expect(hovers()).toEqual([2, 4]);

        frame.click('private');
        expect(frame.selection().ids).toEqual([4]);
        expect(hovers()).toEqual([2, 4, null]);

        frame.click('nav');
        expect(frame.selection().ids).toEqual([4, 3, 5]);
    });

    it('takes "toggle" and "hover" by id: an element, a layout container with its contents, a background container alone', () => {
        const frame = start();
        const toggle = (id: unknown) => frame.send({ type: 'gx-frame-command', command: 'toggle', id });
        const hovers = () => frame.messages().filter((message) => message.type === 'gx-frame-hover').map((message) => message.id);

        toggle(2);
        expect(frame.selection().ids).toEqual([2]);

        toggle(3);
        expect(frame.selection().ids).toEqual([2, 3, 4, 5]);

        toggle(3);
        expect(frame.selection().ids).toEqual([2]);

        toggle(6);
        expect(frame.selection().ids).toEqual([2, 6]);

        toggle(99);
        toggle('2');
        toggle(null);
        expect(frame.selection().ids).toEqual([2, 6]);

        frame.send({ type: 'gx-frame-command', command: 'hover', id: 7 });
        expect(frame.outlines('hover').map((outline) => outline.textContent)).toEqual(['Text “Power”']);
        expect(hovers()).toEqual([7]);

        frame.send({ type: 'gx-frame-command', command: 'hover', id: null });
        expect(frame.outlines('hover')).toHaveLength(0);
        expect(hovers()).toEqual([7, null]);
    });

    it('shows how many siblings are built alike as the hovered element, or as an element around it, and outlines the others', () => {
        const frame = start(true, cards, cardPlaces);
        const label = () => frame.outlines('hover').map((outline) => outline.textContent);
        const siblings = () => frame.outlines('sib').map((outline) => (outline as HTMLElement).style.left);

        // The heading's card is one of two alike: both cards are outlined, the hovered heading in its own.
        frame.hover('head1');
        expect(label()).toEqual(['Heading “Tariffs” · Box ×2']);
        expect(siblings()).toEqual(['0px', '300px']);

        frame.hover('card2');
        expect(label()).toEqual(['Box · ×2']);
        expect(siblings()).toEqual(['0px']);

        // Built otherwise, and its heading is alone in it: nothing alike.
        frame.hover('card3');
        expect(label()).toEqual(['Box']);
        expect(siblings()).toEqual([]);

        // From the tree too; a selected element has no hover outline and no siblings.
        frame.send({ type: 'gx-frame-command', command: 'hover', id: null });
        frame.click('head2');
        frame.hover('head2');
        expect(label()).toEqual([]);
        expect(siblings()).toEqual([]);
    });

    it('adds every element lying completely inside an area given in fractions of the frame, and ignores a malformed one', () => {
        const frame = start();
        const area = (value: unknown) => frame.send({ type: 'gx-frame-command', command: 'area', area: value });
        const { innerWidth, innerHeight } = frame.win;

        // The heading and the navigation with both links: from (0, 0) to (520, 150).
        area({ left: 0, top: 0, width: 520 / innerWidth, height: 150 / innerHeight });
        expect(frame.selection().count).toBe(4);

        area({ left: 0, top: 0, width: 1, height: '1' });
        area({ left: 0, top: 0, width: 1 });
        area(null);
        expect(frame.selection().count).toBe(4);

        area({ left: 0, top: 0, width: 1, height: 1 });
        expect(frame.selection().count).toBe(9);
    });

    it('leaves out what the browser does not draw, as the content of a closed <details>, though it has a size', () => {
        const html = `
<details id="list"><summary id="summary">Stories</summary><ul id="stories"><li id="story">Badge</li></ul></details>
<p id="after">After</p>`;
        const layout: Record<string, [number, number, number, number]> = {
            list: [0, 0, 400, 30], summary: [0, 0, 400, 30], stories: [0, 30, 400, 40], story: [0, 30, 400, 40], after: [0, 40, 400, 20],
        };
        const frame = start(true, html, layout);
        const listed = () => (frame.messages().filter((message) => message.type === 'gx-frame-tree').at(-1)?.elements as { tag: string }[]).map((element) => element.tag);
        const redraw = () => frame.send({ type: 'gx-frame-command', command: 'clear' });

        // jsdom draws nothing and has no checkVisibility: here as Chromium 153 answers it (measured), false inside a
        // closed <details> but for its summary.
        frame.win.Element.prototype.checkVisibility = function (this: Element) {
            const details = this.closest('details');

            return !details || details.open || this === details || Boolean(this.closest('summary'));
        };
        redraw();
        expect(listed()).toEqual(['details', 'summary', 'p']);
        expect(frame.outlines('all')).toHaveLength(3);

        // Opened, its content is there.
        frame.element('list').setAttribute('open', '');
        redraw();
        expect(listed()).toEqual(['details', 'summary', 'ul', 'li', 'p']);
        expect(frame.outlines('all')).toHaveLength(5);
    });

    it('leaves out what is hidden with visibility: hidden or opacity: 0, but not what is visible again inside it', () => {
        const html = `
<div id="hidden" style="visibility: hidden"><p id="inherits">Inherits it</p><p id="shown" style="visibility: visible">Shown</p></div>
<div id="faded" style="opacity: 0"><p id="inside">Inside</p></div>
<p id="plain">Plain</p>`;
        const layout: Record<string, [number, number, number, number]> = {
            hidden: [0, 0, 400, 60], inherits: [0, 0, 400, 30], shown: [0, 30, 400, 30], faded: [0, 60, 400, 30], inside: [0, 60, 400, 30], plain: [0, 90, 400, 30],
        };
        const frame = start(true, html, layout);
        const listed = () => (frame.messages().filter((message) => message.type === 'gx-frame-tree').at(-1)?.elements as { text: string }[]).map((element) => element.text);
        const style = (element: Element) => (element as HTMLElement).style;

        // jsdom draws nothing and has no checkVisibility: here as Chromium 153 answers it (measured), with the two
        // options only; visibility is inherited unless set again, opacity covers everything inside.
        frame.win.Element.prototype.checkVisibility = function (this: Element, options?: CheckVisibilityOptions) {
            const visibility = this.closest('[style*="visibility"]');

            if (options?.visibilityProperty && visibility && style(visibility).visibility === 'hidden') {
                return false;
            }

            return !(options?.opacityProperty && this.closest('[style*="opacity: 0"]'));
        };
        frame.send({ type: 'gx-frame-command', command: 'clear' });

        expect(listed()).toEqual(['Shown', 'Plain']);
        expect(frame.outlines('all')).toHaveLength(2);
    });

    it('listens only to its parent', () => {
        const frame = start();

        frame.win.dispatchEvent(new frame.win.MessageEvent('message', { data: { type: 'gx-frame-command', command: 'all' }, source: frame.win }));
        expect(frame.selection().count).toBe(0);
    });

    it('runs on its own when embedded as text, as the frame\'s bootstrap does, and has nothing that would end its script', () => {
        const source = startFrameEditing.toString();
        const { win } = openFrame();
        const posted = vi.spyOn(win.parent, 'postMessage').mockImplementation(() => {});
        const embedded = new Function(`return (${source});`)() as typeof startFrameEditing;

        embedded(win, settings());

        expect(posted).toHaveBeenCalledWith(expect.objectContaining({ type: 'gx-frame-selection', count: 0 }), '*');
        expect(source).not.toMatch(/<\/script|<!--/i);
    });
});
