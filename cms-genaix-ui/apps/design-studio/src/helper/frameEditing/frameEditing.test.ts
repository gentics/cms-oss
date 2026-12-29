import { afterEach, describe, expect, it, vi } from 'vitest';

import { pathOf } from '@/helper/mapGenaixSelectors/mapGenaixSelectors';

import { type FrameEditingSettings, type FrameElement, type FrameSelection, startFrameEditing } from './frameEditing';

type FrameWindow = Window & typeof globalThis;

const labels = {
    heading: 'Heading', image: 'Image', link: 'Link', text: 'Text', section: 'Section', navigation: 'Navigation',
    header: 'Header bar', footer: 'Footer bar', box: 'Box', background: 'Background', quoteOpen: '“', quoteClose: '”',
};
const colors = {
    interactive: '#029ddd', interactiveRgb: '2, 157, 221', interactiveFill: '#1aa4de', onFill: '#fff',
    fgPrimary: '#004c77', bgSurface: '#fff', fgSecondaryRgb: '62, 72, 80', fgSecondary: '#3e4850', fgMuted: '#697278',
    bgPreviewStage: '#eaf4fc', font: 'system-ui', durationState: '.13s', easing: 'ease',
    tagContent: '#1b6b4a', tagStatic: '#697278', tagIntegration: '#004c77', warning: '#8a5a00', warningBg: '#fff6e5',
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
        const element = (id: number, parentId: number | null, tag: string, kind: string, selector: string, text = '', hasBackground = false) => ({ id, parentId, tag, kind, text, hasBackground, selector, className: '' });

        expect(trees()).toEqual([[
            element(1, null, 'header', 'container', 'body > header'),
            element(2, 1, 'h1', 'heading', 'body > header > h1', 'Welcome to the region\'s energy'),
            element(3, 1, 'nav', 'container', 'body > header > nav'),
            element(4, 3, 'a', 'link', 'body > header > nav > a:nth-of-type(1)', 'Private'),
            element(5, 3, 'a', 'link', 'body > header > nav > a:nth-of-type(2)', 'Business'),
            element(6, null, 'section', 'container', 'body > section', '', true),
            element(7, 6, 'p', 'text', 'body > section > p', 'Power'),
            element(8, null, 'svg', 'image', 'body > svg'),
            element(9, null, 'input', 'text', 'body > input'),
        ]]);

        frame.hover('title');
        expect(trees()).toHaveLength(1);

        // A long text comes whole, as a part's sample is taken from it. The elements keep their ids.
        frame.element('claim').textContent = 'Power for the whole region, from the region';
        frame.element('business').remove();
        frame.hover('private');
        expect(trees()).toHaveLength(2);
        // The link left alone in the navigation: its path no longer needs its place among the links.
        expect(trees()[1]).toEqual([
            element(1, null, 'header', 'container', 'body > header'),
            element(2, 1, 'h1', 'heading', 'body > header > h1', 'Welcome to the region\'s energy'),
            element(3, 1, 'nav', 'container', 'body > header > nav'),
            element(4, 3, 'a', 'link', 'body > header > nav > a', 'Private'),
            element(6, null, 'section', 'container', 'body > section', '', true),
            element(7, 6, 'p', 'text', 'body > section > p', 'Power for the whole region, from the region'),
            element(8, null, 'svg', 'image', 'body > svg'),
            element(9, null, 'input', 'text', 'body > input'),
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

    it('gives every element a path from <body>: its tag, its first class when that tells it apart, else its place', () => {
        const html = `
<main id="main">
  <div id="intro" class="intro"><p id="lead">Lead</p></div>
  <div id="grid" class="grid">
    <article id="card1" class="card"><h3 id="head1">Tariffs</h3></article>
    <article id="card2" class="card"><h3 id="head2">Outages</h3></article>
  </div>
</main>`;
        const layout: Record<string, [number, number, number, number]> = {
            main: [0, 0, 900, 400], intro: [0, 0, 900, 100], lead: [0, 0, 300, 20], grid: [0, 100, 900, 300],
            card1: [0, 100, 400, 300], head1: [0, 100, 300, 30], card2: [450, 100, 400, 300], head2: [450, 100, 300, 30],
        };
        const frame = start(true, html, layout);
        const tree = frame.messages().filter((message) => message.type === 'gx-frame-tree').at(-1)?.elements as FrameElement[];

        expect(tree.map(({ selector, className }) => [selector, className])).toEqual([
            ['body > main', ''],
            ['body > main > div.intro', 'intro'],
            ['body > main > div.intro > p', ''],
            ['body > main > div.grid', 'grid'],
            ['body > main > div.grid > article:nth-of-type(1)', 'card'],
            ['body > main > div.grid > article:nth-of-type(1) > h3', ''],
            ['body > main > div.grid > article:nth-of-type(2)', 'card'],
            ['body > main > div.grid > article:nth-of-type(2) > h3', ''],
        ]);

        // Each path finds its element.
        for (const { id, selector } of tree) {
            expect(frame.win.document.querySelectorAll(selector)).toHaveLength(1);
            expect(frame.win.document.querySelector(selector)).toBe(frame.element(['main', 'intro', 'lead', 'grid', 'card1', 'head1', 'card2', 'head2'][id - 1]));
            // The tag types GenAIx proposed are given the same paths.
            expect(pathOf(frame.win.document.querySelector(selector)!)).toBe(selector);
        }
    });

    it('selects exactly the elements the Studio names, and draws the tag types\' areas it sends', () => {
        const frame = start(true, cards, cardPlaces);
        const tree = frame.messages().filter((message) => message.type === 'gx-frame-tree').at(-1)?.elements as FrameElement[];
        const idOf = (name: string) => tree.find((element) => element.selector.endsWith(name))!.id;
        const card1 = idOf('article:nth-of-type(1)');
        const head1 = idOf('article:nth-of-type(1) > h3');
        const text1 = idOf('article:nth-of-type(1) > p');
        const card2 = idOf('article:nth-of-type(2)');

        frame.send({ type: 'gx-frame-command', command: 'select', ids: [head1, text1, 999] });
        expect(frame.selection()).toMatchObject({ count: 2, ids: [head1, text1] });
        frame.send({ type: 'gx-frame-command', command: 'select', ids: 'all' });
        expect(frame.selection().count).toBe(2);

        frame.send({ type: 'gx-frame-groups', groups: [
            { areaId: card1, memberIds: [card1, head1, text1], label: 'Tag type 1', kind: 'content', isGhost: false, isHovered: false },
            { areaId: card2, memberIds: [], label: '+ Tag type 1', kind: 'content', isGhost: true, isHovered: false },
        ] });

        const frames = frame.outlines('grp') as HTMLElement[];

        expect(frames.map((outline) => [outline.className, outline.textContent, outline.style.left, outline.style.width])).toEqual([
            ['grp content', 'Tag type 1', '-3px', '286px'],
            ['grp content ghost', '+ Tag type 1', '297px', '286px'],
        ]);
        // The members in the tag type's colour, not the area itself.
        expect(frame.outlines('mem').map((outline) => (outline as HTMLElement).style.top)).toEqual(['10px', '50px']);

        frame.send({ type: 'gx-frame-groups', groups: [] });
        expect(frame.outlines('grp')).toHaveLength(0);
    });

    it('marks the label of a tag type to review with a warning dot and its title (mockup `.gtag.todo`), not a confirmed one', () => {
        const frame = start(true, cards, cardPlaces);
        const tree = frame.messages().filter((message) => message.type === 'gx-frame-tree').at(-1)?.elements as FrameElement[];
        const idOf = (name: string) => tree.find((element) => element.selector.endsWith(name))!.id;

        frame.send({ type: 'gx-frame-groups', groups: [
            { areaId: idOf('article:nth-of-type(1)'), memberIds: [], label: 'Card <b>', kind: 'content', isGhost: false, isHovered: false, reviewTitle: 'Card <b> · Review' },
            { areaId: idOf('article:nth-of-type(2)'), memberIds: [], label: 'Teaser', kind: 'content', isGhost: false, isHovered: false },
        ] });

        const [toReview, confirmed] = frame.outlines('grp').map((outline) => outline.querySelector('.label')!);

        expect(toReview!.getAttribute('title')).toBe('Card <b> · Review');
        expect(toReview!.querySelectorAll('.todo')).toHaveLength(1);
        expect(toReview!.textContent).toBe('Card <b>');
        expect(confirmed!.hasAttribute('title')).toBe(false);
        expect(confirmed!.querySelector('.todo')).toBeNull();
    });

    it('puts a tag type\'s label in the top right corner of its frame (mockup `.gtag`), even near the top of the page', () => {
        const frame = start(true, cards, cardPlaces);
        const tree = frame.messages().filter((message) => message.type === 'gx-frame-tree').at(-1)?.elements as FrameElement[];

        frame.send({ type: 'gx-frame-groups', groups: [
            { areaId: tree.find((element) => element.selector.endsWith('article:nth-of-type(1)'))!.id, memberIds: [], label: 'Card', kind: 'content', isGhost: false, isHovered: false },
        ] });

        const label = frame.outlines('grp')[0]!.querySelector('.label')!;
        const place = frame.win.getComputedStyle(label);

        expect([place.top, place.right, place.bottom, place.left]).toEqual(['-1.5px', '-1.5px', 'auto', 'auto']);
    });

    it('lets a hovered tag type\'s frame glow, in its colour', () => {
        const frame = start(true, cards, cardPlaces);
        const tree = frame.messages().filter((message) => message.type === 'gx-frame-tree').at(-1)?.elements as FrameElement[];
        const idOf = (name: string) => tree.find((element) => element.selector.endsWith(name))!.id;

        frame.send({ type: 'gx-frame-groups', groups: [
            { areaId: idOf('article:nth-of-type(1)'), memberIds: [], label: 'Card', kind: 'content', isGhost: false, isHovered: true },
            { areaId: idOf('article:nth-of-type(2)'), memberIds: [], label: 'Card', kind: 'content', isGhost: false, isHovered: false },
        ] });

        expect(frame.outlines('grp').map((outline) => outline.className)).toEqual(['grp content hov', 'grp content']);
    });

    it('passes a click on a look-alike\'s label on to the Studio with its area\'s id; the rest of the outlines takes none', () => {
        const frame = start(true, cards, cardPlaces);
        const tree = frame.messages().filter((message) => message.type === 'gx-frame-tree').at(-1)?.elements as FrameElement[];
        const idOf = (name: string) => tree.find((element) => element.selector.endsWith(name))!.id;
        const head2 = idOf('article:nth-of-type(2) > h3');
        const lookAlikes = () => frame.messages().filter((message) => message.type === 'gx-frame-look-alike');

        frame.send({ type: 'gx-frame-groups', groups: [
            { areaId: idOf('article:nth-of-type(1)'), memberIds: [], label: 'Card', kind: 'content', isGhost: false, isHovered: false },
            { areaId: idOf('article:nth-of-type(2)'), memberIds: [], label: 'Same as Card', kind: 'content', isGhost: true, isHovered: false },
        ] });
        frame.send({ type: 'gx-frame-command', command: 'select', ids: [head2] });

        // The click lands on the outlines' host; jsdom lays out nothing, so the label's box is at 0, 0.
        const host = frame.win.document.documentElement.querySelector('gx-editing')!;
        const click = (x: number) => host.dispatchEvent(new frame.win.MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: x }));

        click(0);
        expect(lookAlikes()).toEqual([{ type: 'gx-frame-look-alike', id: idOf('article:nth-of-type(2)') }]);
        click(400);
        expect(lookAlikes()).toHaveLength(1);
        // Neither changes the selection.
        expect(frame.selection().ids).toEqual([head2]);
    });

    it('passes a click on a tag type\'s label on to the Studio with its area\'s id (mockup `.gtag`), without selecting', () => {
        const frame = start(true, cards, cardPlaces);
        const tree = frame.messages().filter((message) => message.type === 'gx-frame-tree').at(-1)?.elements as FrameElement[];
        const idOf = (name: string) => tree.find((element) => element.selector.endsWith(name))!.id;
        const clicks = () => frame.messages().filter((message) => message.type === 'gx-frame-tag-type' || message.type === 'gx-frame-look-alike');

        frame.send({ type: 'gx-frame-groups', groups: [
            { areaId: idOf('article:nth-of-type(1)'), memberIds: [], label: 'Card', kind: 'content', isGhost: false, isHovered: false },
        ] });

        const host = frame.win.document.documentElement.querySelector('gx-editing')!;
        const label = frame.outlines('grp')[0]!.querySelector('.label')!;

        expect(frame.win.getComputedStyle(label).pointerEvents).toBe('auto');
        // jsdom lays out nothing, so the label's box is at 0, 0.
        host.dispatchEvent(new frame.win.MouseEvent('click', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 }));
        expect(clicks()).toEqual([{ type: 'gx-frame-tag-type', id: idOf('article:nth-of-type(1)') }]);
        expect(frame.selection().ids).toEqual([]);
    });

    describe('with a tag type\'s settings open (focus)', () => {
        function focused() {
            const frame = start(true, cards, cardPlaces);
            const tree = frame.messages().filter((message) => message.type === 'gx-frame-tree').at(-1)?.elements as FrameElement[];
            const idOf = (name: string) => tree.find((element) => element.selector.endsWith(name))!.id;
            const pin = (index: number, name: string, isFixed = false) => ({ index, elementId: idOf(name), number: index + 1, isFixed, isOpen: false, isHovered: false });

            frame.send({ type: 'gx-frame-groups', groups: [
                { areaId: idOf('article:nth-of-type(2)'), memberIds: [], label: 'Card', kind: 'content', isGhost: false, isHovered: false },
            ] });
            frame.send({ type: 'gx-frame-focus', focus: {
                holeIds: [idOf('article:nth-of-type(2) > h3'), idOf('article:nth-of-type(2) > p')],
                pins: [pin(0, 'article:nth-of-type(2) > h3'), pin(1, 'article:nth-of-type(2) > p', true)],
            } });

            const host = frame.win.document.documentElement.querySelector('gx-editing')!;
            // On the outlines' host; jsdom lays out nothing, so every pin and box is at 0, 0.
            const onHost = (type: string, x = 0) => host.dispatchEvent(new frame.win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: x }));

            return { ...frame, idOf, pin, onHost };
        }

        it('draws the page under a dark layer with a hole around each element of the place, and a numbered pin left of each part, instead of the outlines', () => {
            const frame = focused();
            const holes = frame.outlines('dim')[0]!.querySelectorAll('mask g rect');

            expect(frame.outlines('all')).toEqual([]);
            expect(frame.outlines('grp')).toEqual([]);
            // 4 px around each element (mockup `hDim`).
            expect(Array.from(holes).map((hole) => ['x', 'y', 'width', 'height'].map((name) => hole.getAttribute(name)))).toEqual([
                ['306', '6', '208', '38'],
                ['306', '46', '208', '28'],
            ]);
            // The smaller element first; each pin 22 px left of its element at half its height; a fixed part dashed.
            expect(frame.outlines('pc').map((part) => part.className)).toEqual(['pc fixed', 'pc']);
            expect(frame.outlines('pc-pin').map((pin) => [pin.textContent, (pin as HTMLElement).style.left, (pin as HTMLElement).style.top])).toEqual([
                ['2', '278px', '50px'],
                ['1', '278px', '15px'],
            ]);
            expect(frame.outlines('pc-box').map((box) => (box as HTMLElement).style.cssText)).toEqual([
                'left: 310px; top: 50px; width: 200px; height: 20px;',
                'left: 310px; top: 10px; width: 200px; height: 30px;',
            ]);
        });

        it('moves a pin up or down, then further left, when its place is taken', () => {
            const frame = focused();

            frame.send({ type: 'gx-frame-focus', focus: {
                holeIds: [],
                // Two parts on one tall element: the second pin goes 24 px up, still beside it.
                pins: [frame.pin(0, 'article:nth-of-type(2)'), frame.pin(1, 'article:nth-of-type(2)')],
            } });

            expect(frame.outlines('pc-pin').map((pin) => [(pin as HTMLElement).style.left, (pin as HTMLElement).style.top])).toEqual([
                ['268px', '90px'],
                ['268px', '66px'],
            ]);

            // On a short element there is no room up or down, and the line would cross the first pin anywhere left of
            // it: the last place, 96 px further left (mockup `hSpots`).
            frame.send({ type: 'gx-frame-focus', focus: {
                holeIds: [],
                pins: [frame.pin(0, 'article:nth-of-type(2) > h3'), frame.pin(1, 'article:nth-of-type(2) > h3')],
            } });

            expect(frame.outlines('pc-pin').map((pin) => [(pin as HTMLElement).style.left, (pin as HTMLElement).style.top])).toEqual([
                ['278px', '15px'],
                ['182px', '15px'],
            ]);
        });

        it('marks the open and the hovered part', () => {
            const frame = focused();

            frame.send({ type: 'gx-frame-focus', focus: {
                holeIds: [],
                pins: [{ ...frame.pin(0, 'article:nth-of-type(2) > h3'), isOpen: true }, { ...frame.pin(1, 'article:nth-of-type(2) > p'), isHovered: true }],
            } });

            expect(frame.outlines('pc').map((part) => part.className)).toEqual(['pc hov', 'pc hot']);
        });

        it('reports a click on a pin and its hover; a click in the place does nothing, one beside it ends the focus', () => {
            const frame = focused();
            const sent = (type: string) => frame.messages().filter((message) => message.type === type);

            frame.onHost('mousemove');
            expect(sent('gx-frame-part-hover')).toEqual([{ type: 'gx-frame-part-hover', index: 1 }]);
            frame.onHost('click');
            expect(sent('gx-frame-part')).toEqual([{ type: 'gx-frame-part', index: 1 }]);

            frame.hover('head2');
            expect(sent('gx-frame-part-hover').at(-1)).toEqual({ type: 'gx-frame-part-hover', index: null });
            frame.click('head2');
            expect(sent('gx-frame-focus-close')).toEqual([]);
            frame.click('head1');
            expect(sent('gx-frame-focus-close')).toEqual([{ type: 'gx-frame-focus-close' }]);
            // Nothing selected or hovered on the way.
            expect(frame.selection().ids).toEqual([]);
            expect(frame.outlines('hover')).toEqual([]);
        });

        it('passes on only Esc, and draws the outlines again when it ends', () => {
            const frame = focused();

            for (const key of ['g', 'a', 'ArrowLeft', 'Escape']) {
                frame.press(key, 'head2');
            }

            expect(frame.keys()).toEqual(['Escape']);
            expect(frame.selection().ids).toEqual([]);

            frame.send({ type: 'gx-frame-focus', focus: null });
            expect(frame.outlines('dim')).toEqual([]);
            expect(frame.outlines('grp')).toHaveLength(1);
        });
    });

    it('passes the tag types\' keys on to the Studio: G, Shift+G, L, Delete and Backspace', () => {
        const frame = start();

        for (const key of ['g', 'G', 'l', 'L', 'Delete', 'Backspace', 'x']) {
            frame.press(key);
        }

        expect(frame.keys()).toEqual(['g', 'G', 'l', 'l', 'Delete', 'Delete']);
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
