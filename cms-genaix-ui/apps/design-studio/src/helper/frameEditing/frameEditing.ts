/** The words the frame labels elements with, in the UI language. */
export interface FrameEditingLabels {
    heading: string;
    image: string;
    link: string;
    text: string;
    section: string;
    navigation: string;
    header: string;
    footer: string;
    box: string;
    background: string;
    /** The quotation marks around a text's excerpt, e.g. `„` and `“`. */
    quoteOpen: string;
    quoteClose: string;
}

/** The Studio's token values the frame draws its outlines with (`libs/shared/src/index.css`), for the current theme. */
export interface FrameEditingColors {
    interactive: string;
    interactiveRgb: string;
    interactiveFill: string;
    onFill: string;
    fgPrimary: string;
    bgSurface: string;
    fgSecondaryRgb: string;
    fgSecondary: string;
    fgMuted: string;
    /** The stage around the page, the ring around a part's pin (mockup `.pc-pin`). */
    bgPreviewStage: string;
    font: string;
    /** The state change's duration and easing (`--duration-state`, `--easing`), for the pins. */
    durationState: string;
    easing: string;
    /** The tag types' frames by kind (mockup `--c-tag`, `--c-static`, `--c-int`). */
    tagContent: string;
    tagStatic: string;
    tagIntegration: string;
    /** The dot of a tag type to review (mockup `.gtag .tdot`: `--warning-bg`, ringed in `--warning`). */
    warning: string;
    warningBg: string;
}

/** What the Studio tells the frame: sent with the page (`editing`) and again on each change (`gx-frame-editing`). */
export interface FrameEditingSettings {
    isEditing: boolean;
    labels: FrameEditingLabels;
    colors: FrameEditingColors;
}

/** A place in the frame's viewport, in CSS pixels. */
export interface FrameRect {
    top: number;
    left: number;
    width: number;
    height: number;
}

/** What the frame reports after each change of the selection, and while the selection moves (`gx-frame-selection`). */
export interface FrameSelection {
    count: number;
    /** Whether "Select parent" changes anything: a selected element lies in another selectable element. */
    canSelectParent: boolean;
    /** The box around every selected element in the frame's viewport; `null` without a visible selection. */
    rect: FrameRect | null;
    /** The frame's viewport. */
    viewport: { width: number; height: number };
    /** The selected elements' ids (`FrameElement.id`). */
    ids: number[];
}

/** What an element of the page is, for the layers tree. `container`: it holds other selectable elements. */
export type FrameElementKind = 'container' | 'heading' | 'image' | 'link' | 'text';

/** A selectable element of the page, as the frame lists them in page order (`gx-frame-tree`). */
export interface FrameElement {
    /** The element's id while its page is shown; the same element keeps it. */
    id: number;
    /** The id of the selectable element it lies in; `null` at the top. */
    parentId: number | null;
    /** Its tag name, e.g. `nav`. */
    tag: string;
    kind: FrameElementKind;
    /** Its whole text (a part's sample is taken from it; `shortText` to list it); empty for a container or an image. */
    text: string;
    /** A container with a background image: content, selected alone, not with what lies in it. */
    hasBackground: boolean;
    /**
     * A CSS path from `<body>` to it, one step per element: `tag` when it is the only one of its tag among its siblings,
     * else `tag.class` when its first class tells it apart, else `tag:nth-of-type(n)`. The same while the page is
     * unchanged; what tag types name their areas and parts by.
     */
    selector: string;
    /** Its first class; empty without one. */
    className: string;
}

const SHORT_TEXT_LENGTH = 30;

/** An element's text as the panel lists it: at most 30 characters and `…`. */
export function shortText(text: string) {
    return text.length > SHORT_TEXT_LENGTH ? `${text.slice(0, SHORT_TEXT_LENGTH)}…` : text;
}

/**
 * A tag type's area on the page, or a look-alike area that could be linked to it (`isGhost`), as the frame draws it
 * (`gx-frame-groups`; mockup `hElBoxes`): a frame around the area with its label, the members' outlines in its colour.
 */
export interface FrameGroup {
    areaId: number;
    memberIds: number[];
    label: string;
    kind: 'content' | 'static' | 'integration';
    isGhost: boolean;
    /** Hovered in the panel's Tag types list: the frame glows (mockup `.grp.hov`). */
    isHovered: boolean;
    /**
     * A tag type not confirmed yet, as GenAIx proposes them: the label's title, e.g. "Card · Review", and the label gets
     * a warning dot (mockup `.gtag.todo`, `.tdot`); absent for a confirmed one.
     */
    reviewTitle?: string;
}

/** A part's pin in the focus (`FrameFocus`): its element, its number in the settings, and how it is shown. */
export interface FramePin {
    /** The part's position in the tag type's parts, which a click on it reports (`gx-frame-part`). */
    index: number;
    elementId: number;
    number: number;
    isFixed: boolean;
    /** Opened in the settings (mockup `hOpenPart`, `.pc.hot`). */
    isOpen: boolean;
    /** Hovered in the settings or in the page (mockup `.pc.hov`). */
    isHovered: boolean;
}

/**
 * The tag type whose settings are open, for the frame to show instead of the outlines (`gx-frame-focus`; mockup
 * construct view `hInCv`, `hDim`, `hSpots`): the page under a dark layer with a hole around each element of its open
 * place (`holeIds`), and a numbered pin for each of its parts there (`pins`).
 */
export interface FrameFocus {
    holeIds: number[];
    pins: FramePin[];
}

/** What the Studio asks the frame to do with its selection (`gx-frame-command`). */
export type FrameCommandName = 'parent' | 'all' | 'clear';

/**
 * A command for the frame. A new object for each, so that the same command is sent again. `toggle`: as a click on
 * the element; `hover`: outline the element as hovered, `null` for none; `area`: add every element lying completely
 * inside the area, given as fractions (0 to 1) of the frame's width and height, as a drag frame in the page does;
 * `select`: select exactly these elements.
 */
export type FrameCommand = { name: FrameCommandName } | { name: 'toggle'; id: number } | { name: 'hover'; id: number | null } | { name: 'area'; area: FrameRect }
    | { name: 'select'; ids: number[] };

/**
 * The keys the frame passes on to the Studio while editing (`gx-frame-key`), as the focus may be in the page: the
 * tag types' keys too (mockup: G group, Shift+G dissolve, Del take out, L link). Backspace comes as `Delete`.
 */
export type FrameKey = 'Escape' | 'ArrowLeft' | 'ArrowRight' | 'g' | 'G' | 'l' | 'Delete';

/**
 * Editing mode inside the template's frame (mockup "Decompose by hand": `hSetHover`, `hTogglePick`, `hBlockIds`,
 * `hSelParent`, `hSelAll`, the marquee). The frame is sandboxed without the Studio's origin, so the Studio cannot reach
 * the page; this runs in the frame and tells the Studio what is selected. `TemplateFrame` embeds it as text
 * (`toString()`) in the frame's bootstrap and calls it right after `document.open()`, before the page and its scripts,
 * so its listeners run first. It must therefore not use anything from outside its own body: no imports, no constants
 * of this module, only `win` and the language's built-ins.
 *
 * While editing:
 * - the page gets no clicks (links, its own handlers) and no text selection; every selectable element has a faint
 *   dashed outline;
 * - hovering outlines the innermost selectable element under the mouse, with its label; when it, or an element up to
 *   four levels around it, is one of several siblings built alike (same tag, first class and structure: mockup
 *   `hAlikeSibs`), the label says how many (`· Box ×3`) and the other ones get a dashed outline;
 * - a click, with or without Shift, toggles that element; a layout container (with selectable elements inside it and
 *   no background image) comes and goes with everything inside it; a click on nothing selectable clears the selection;
 * - dragging (from 5 px) draws a frame; on release every element lying completely inside it is added, and the click
 *   that ends the drag is ignored;
 * - `A` selects all, `Esc` clears the selection; without a selection, `Esc` and ← → go to the Studio (`gx-frame-key`).
 *
 * The tag types are the Studio's: it sends their areas (`gx-frame-groups`, `FrameGroup`), which the frame draws, and
 * selects their elements with `select`. The labels take clicks, which go to the Studio with their area's id: a tag
 * type's (`gx-frame-tag-type`, mockup `.gtag`: opens its settings), a look-alike's (`gx-frame-look-alike`). G,
 * Shift+G, Del (Backspace) and L go to the Studio.
 *
 * While the Studio shows a tag type's settings, it sends the focus (`gx-frame-focus`, `FrameFocus`; `null` ends it):
 * instead of the outlines the frame draws the page under a dark layer (mockup `hDim`) with a hole around each element
 * of the tag type's open place, and a box and a numbered pin for each of its parts there (mockup `hSpots`: the pin left
 * of its element at half its height with a leader line, small elements first, a pin moving up or down and then
 * further left to keep clear of the others; kept inside the viewport). Nothing is hovered, selected or dragged. A click
 * on a pin or its box reports the part (`gx-frame-part`), hovering one too (`gx-frame-part-hover`, `null` when it is
 * left); a click on an element of the place does nothing, one anywhere else ends the focus (`gx-frame-focus-close`).
 * Only Esc goes to the Studio.
 *
 * For the layers tree it lists the selectable elements (`gx-frame-tree`, `FrameElement`), each with an id and a CSS path, reports
 * the hovered element's id (`gx-frame-hover`) and the selected ones' (`FrameSelection.ids`), and takes the commands
 * `toggle` and `hover` by id. Each is posted only when it changes. The tree is built again only when the selectable
 * elements or the page changed; a change of the page also redraws the outlines.
 *
 * Selectable: every visible element in `<body>` but `script`, `style` and the like; a text element (`h1`, `p`, `a`, …)
 * and a media element (`svg`, `picture`, `video`, …) is one element, nothing inside it is selected on its own.
 * The outlines live in a closed shadow root on `<html>`, out of the page's CSS, at the elements' places in the viewport.
 */
export function startFrameEditing(win: Window & typeof globalThis, initial: FrameEditingSettings | undefined): void {
    // Message types, as `TemplateFrame` spells them.
    const EDITING = 'gx-frame-editing';
    const COMMAND = 'gx-frame-command';
    const SELECTION = 'gx-frame-selection';
    const KEY = 'gx-frame-key';
    const TREE = 'gx-frame-tree';
    const HOVER = 'gx-frame-hover';
    const GROUPS = 'gx-frame-groups';
    const LOOK_ALIKE = 'gx-frame-look-alike';
    const TAG_TYPE = 'gx-frame-tag-type';
    const FOCUS = 'gx-frame-focus';
    const PART = 'gx-frame-part';
    const PART_HOVER = 'gx-frame-part-hover';
    const FOCUS_CLOSE = 'gx-frame-focus-close';
    // The pins' size and the hole's padding around an element, in px (mockup `.pc-pin`, `hDim`).
    const PIN = 20;
    const HOLE_PADDING = 4;
    const SKIPPED = new Set(['head', 'title', 'base', 'script', 'style', 'link', 'meta', 'template', 'noscript', 'br', 'wbr']);
    // Selected as a whole: nothing inside them is selected on its own (mockup `H_LEAF`).
    const WHOLE = new Set([
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'a', 'button', 'label', 'small', 'b', 'strong', 'em', 'i',
        'svg', 'picture', 'video', 'audio', 'canvas', 'iframe', 'object', 'select', 'textarea',
    ]);
    const IMAGES = new Set(['img', 'picture', 'svg', 'video']);
    const LINKS = new Set(['a', 'button']);
    const DRAG_START = 5;
    const doc = win.document;

    let settings = initial ?? null;
    let selected = new Set<Element>();
    let hovered: Element | null = null;
    let drag: { x: number; y: number; moved: boolean; rect: FrameRect | null } | null = null;
    let isClickSwallowed = false;
    let lastPosted = '';
    let lastTree = '';
    let lastHover: number | null = null;
    // The selectable elements the last tree was built from, and whether the page changed since (`MutationObserver`).
    let treeList: Element[] = [];
    let listed = new Set<Element>();
    let isTreeOutdated = true;
    // The look-alike siblings of the hovered element (`alikeSiblings`), kept until the hover or the page changes.
    let alikeOf: Element | null = null;
    let alike: { element: Element; same: Element[] } | null = null;
    // The tag types' areas the Studio sent (`gx-frame-groups`).
    let groups: FrameGroup[] = [];
    // The tag type whose settings are open (`gx-frame-focus`), and the part hovered in it as last reported.
    let focus: FrameFocus | null = null;
    let lastPartHover: number | null = null;
    // Ids for the elements, given once each; the elements by id, for the Studio's commands.
    const ids = new Map<Element, number>();
    const elementsById = new Map<number, Element>();
    let frameRequest = 0;
    let host: HTMLElement | null = null;
    let style: HTMLStyleElement | null = null;
    let layer: HTMLDivElement | null = null;

    const isEditing = () => settings?.isEditing === true;

    function idOf(element: Element) {
        let id = ids.get(element);

        if (id === undefined) {
            id = ids.size + 1;
            ids.set(element, id);
            elementsById.set(id, element);
        }

        return id;
    }

    // A size is not enough: the content of a closed <details>, an element with `visibility: hidden` (and what inherits
    // it) or with `opacity: 0` (and what is inside it) has one but is not seen. `checkVisibility` knows, where the
    // browser has it.
    function isVisible(element: Element) {
        const rect = element.getBoundingClientRect();

        return rect.width > 0 && rect.height > 0
            && (typeof element.checkVisibility !== 'function' || element.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
    }

    function isSelectable(element: Element) {
        const body = doc.body;

        if (!body || element === body || !body.contains(element) || SKIPPED.has(element.localName)) {
            return false;
        }

        for (let parent = element.parentElement; parent && parent !== body; parent = parent.parentElement) {
            if (WHOLE.has(parent.localName) || SKIPPED.has(parent.localName)) {
                return false;
            }
        }

        return isVisible(element);
    }

    function selectableElements(within: Element | null = doc.body) {
        return within ? Array.from(within.querySelectorAll('*')).filter(isSelectable) : [];
    }

    // The element itself or its nearest ancestor that can be selected.
    function closestSelectable(node: Node | null) {
        let element = node && node.nodeType === 1 ? node as Element : node?.parentElement ?? null;

        while (element && element !== doc.body && !isSelectable(element)) {
            element = element.parentElement;
        }

        return element && element !== doc.body ? element : null;
    }

    function parentOf(element: Element) {
        return closestSelectable(element.parentElement);
    }

    function hasBackground(element: Element) {
        const image = win.getComputedStyle(element).backgroundImage;

        return Boolean(image) && image !== 'none';
    }

    function isContainer(element: Element) {
        return !WHOLE.has(element.localName) && selectableElements(element).length > 0;
    }

    // A layout container stands for everything inside it; one with a background image is content and stays alone.
    function withContents(element: Element) {
        return isContainer(element) && !hasBackground(element) ? [element, ...selectableElements(element)] : [element];
    }

    function textOf(element: Element) {
        return (element.textContent ?? '').trim().replace(/\s+/g, ' ');
    }

    // A container's name, else its kind's word: `Navigation`, `Heading`.
    function nameOf(element: Element) {
        const labels = settings!.labels;
        const name = element.localName;

        if (isContainer(element)) {
            return name === 'section' ? labels.section
                : name === 'nav' ? labels.navigation
                    : name === 'header' ? labels.header
                        : name === 'footer' ? labels.footer
                            : labels.box;
        }

        return /^h[1-6]$/.test(name) ? labels.heading
            : IMAGES.has(name) ? labels.image
                : LINKS.has(name) ? labels.link
                    : labels.text;
    }

    function describe(element: Element) {
        const labels = settings!.labels;
        const name = element.localName;

        if (isContainer(element)) {
            return hasBackground(element) ? `${nameOf(element)} · ${labels.background}` : nameOf(element);
        }

        const kind = nameOf(element);
        const text = textOf(element);

        if (IMAGES.has(name) || !text) {
            return kind;
        }

        return `${kind} ${labels.quoteOpen}${text.length > 22 ? `${text.slice(0, 22)}…` : text}${labels.quoteClose}`;
    }

    // For each element of `list`, the nearest element around it that is in `within`; `null` for none.
    function parentsWithin(list: Element[], within: Set<Element>) {
        return list.map((element) => {
            let parent = element.parentElement;

            while (parent && !within.has(parent)) {
                parent = parent.parentElement;
            }

            return parent;
        });
    }

    // An element's kind, `containers` being the elements other elements of its list lie in.
    function kindOf(element: Element, containers: Set<Element | null>) {
        const name = element.localName;

        return containers.has(element) ? 'container'
            : /^h[1-6]$/.test(name) ? 'heading'
                : IMAGES.has(name) ? 'image'
                    : LINKS.has(name) ? 'link'
                        : 'text';
    }

    // How an element is built (mockup `hSigOf`): it and the selectable elements inside it, in page order, each with its
    // depth among them, its tag, its first class and its kind.
    function signature(element: Element) {
        const list = [element, ...selectableElements(element)];
        const parents = parentsWithin(list, new Set(list));
        const containers = new Set<Element | null>(parents);
        const depths = new Map<Element, number>();

        return list.map((item, index) => {
            const parent = parents[index];
            const depth = parent ? (depths.get(parent) ?? 0) + 1 : 0;

            depths.set(item, depth);

            return `${depth}|${item.localName}|${item.classList[0] ?? ''}|${kindOf(item, containers)}`;
        }).join(';');
    }

    // The nearest element, the element itself or one up to four levels around it, with siblings built alike (mockup
    // `hAlikeSibs`): selectable, the same tag and first class, the same signature; at least two with it. Not among the
    // page's top level, the children of `<body>`.
    function alikeSiblings(element: Element) {
        const kindKey = (item: Element) => `${item.localName}.${item.classList[0] ?? ''}`;
        let current: Element | null = element;

        for (let level = 0; level < 4 && current; level++) {
            const item: Element = current;
            const parent = item.parentElement;

            if (!parent || parent === doc.body) {
                break;
            }

            const own = signature(item);
            const same = Array.from(parent.children).filter((child) => child === item
                || (kindKey(child) === kindKey(item) && isSelectable(child) && signature(child) === own));

            if (same.length >= 2) {
                return { element: item, same };
            }

            current = closestSelectable(parent);
        }

        return null;
    }

    function toggle(element: Element) {
        if (!selected.has(element)) {
            for (const item of withContents(element)) {
                selected.add(item);
            }

            return;
        }

        const inside = isContainer(element) && !hasBackground(element) ? selectableElements(element) : [];

        selected.delete(element);

        for (const item of inside) {
            selected.delete(item);
        }
    }

    function run(command: unknown, id?: unknown, area?: unknown, idList?: unknown) {
        if (command === 'select' && Array.isArray(idList)) {
            selected = new Set(idList.map((item) => elementsById.get(item)).filter((element): element is Element => Boolean(element && element.isConnected && isSelectable(element))));
        } else if (command === 'clear') {
            selected = new Set();
        } else if (command === 'all') {
            selected = new Set(selectableElements());
        } else if (command === 'toggle' || command === 'hover') {
            const element = typeof id === 'number' ? elementsById.get(id) : undefined;
            const target = element && element.isConnected && isSelectable(element) ? element : null;

            if (command === 'hover') {
                hovered = target;
            } else if (target) {
                toggle(target);
            }
        } else if (command === 'area' && typeof area === 'object' && area !== null) {
            const { left, top, width, height } = area as Record<string, unknown>;
            const isFraction = (value: unknown) => typeof value === 'number' && Number.isFinite(value);

            if (isFraction(left) && isFraction(top) && isFraction(width) && isFraction(height)) {
                const [x, y, w, h] = [left, top, width, height] as number[];

                addInside({ left: x * win.innerWidth, top: y * win.innerHeight, width: w * win.innerWidth, height: h * win.innerHeight });
            }
        } else if (command === 'parent') {
            const next = new Set<Element>();

            for (const element of selected) {
                const parent = parentOf(element);

                for (const item of parent ? withContents(parent) : [element]) {
                    next.add(item);
                }
            }

            selected = next;
        }
    }

    function escapeText(text: string) {
        return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function outline(kind: string, rect: DOMRect | FrameRect, label: string, areaId?: number, reviewTitle?: string) {
        const place = `left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px`;
        const area = areaId === undefined ? '' : ` data-area="${areaId}"`;
        const review = reviewTitle === undefined ? '' : ` title="${escapeText(reviewTitle)}"`;
        const dot = reviewTitle === undefined ? '' : '<i class="todo"></i>';
        const text = label ? `<span class="label${rect.top < 18 ? ' inside' : ''}"${area}${review}>${dot}${escapeText(label)}</span>` : '';

        return `<div class="${kind}" style="${place}">${text}</div>`;
    }

    function styleText(colors: FrameEditingColors) {
        return `div{position:absolute;box-sizing:border-box;border-radius:2px}
.all{border:1px dashed rgba(${colors.fgSecondaryRgb},.3)}
.hover{z-index:2;border:2px solid ${colors.interactive};background:rgba(${colors.interactiveRgb},.12);box-shadow:0 0 0 3px rgba(${colors.interactiveRgb},.2)}
.on{z-index:1;border:2px solid ${colors.interactive};background:rgba(${colors.interactiveRgb},.16);box-shadow:0 0 0 3px rgba(${colors.interactiveRgb},.18)}
.sib{border:1.5px dashed ${colors.interactive};background:rgba(${colors.interactiveRgb},.05)}
.grp{border:1.5px solid var(--tag)}
.grp.static{border-style:dashed}
.grp.ghost{border-style:dashed;opacity:.7}
.grp .label{pointer-events:auto;cursor:pointer}
.grp.hov{box-shadow:0 0 0 4px color-mix(in srgb,var(--tag) 22%,transparent)}
.mem{border:1px solid var(--tag)}
.grp .label{background:var(--tag);color:${colors.bgSurface}}
.content{--tag:${colors.tagContent}}
.static{--tag:${colors.tagStatic}}
.integration{--tag:${colors.tagIntegration}}
.marquee{z-index:3;border:1px solid ${colors.interactive};background:rgba(${colors.interactiveRgb},.1)}
.label{position:absolute;left:-2px;bottom:100%;margin-bottom:2px;padding:3px 5px;border-radius:3px;background:${colors.interactiveFill};color:${colors.onFill};font:500 10px/1 ${colors.font};white-space:nowrap}
.hover .label{background:${colors.fgPrimary};color:${colors.bgSurface}}
.dim{position:absolute;left:0;top:0;pointer-events:none}
.dim>rect{fill:rgba(0,0,0,.5)}
.pc-box{z-index:1;pointer-events:auto;cursor:pointer;border:1px solid rgba(${colors.interactiveRgb},.45);border-radius:3px;transition:background ${colors.durationState} ${colors.easing},box-shadow ${colors.durationState} ${colors.easing}}
.pc.fixed .pc-box{border:1px dashed rgba(${colors.fgSecondaryRgb},.6)}
.pc.hot .pc-box,.pc.hov .pc-box{background:rgba(${colors.interactiveRgb},.12);border:1.5px solid ${colors.interactive};box-shadow:0 0 0 3px rgba(${colors.interactiveRgb},.16)}
.pc-ln{position:absolute;z-index:2;left:0;top:0;overflow:visible;pointer-events:none}
.pc-ln line{stroke:rgba(${colors.interactiveRgb},.55);stroke-width:1.25}
.pc-ln circle{fill:${colors.interactive}}
.pc.fixed .pc-ln line{stroke:rgba(${colors.fgSecondaryRgb},.5);stroke-dasharray:3 3}
.pc.fixed .pc-ln circle{fill:${colors.fgMuted}}
.pc.hot .pc-ln line,.pc.hov .pc-ln line{stroke:${colors.interactive};stroke-width:2}
.pc-pin{position:absolute;z-index:3;box-sizing:border-box;width:${PIN}px;height:${PIN}px;border-radius:50%;display:grid;place-items:center;font:500 11px/1 ${colors.font};background:${colors.interactiveFill};color:${colors.onFill};pointer-events:auto;cursor:pointer;box-shadow:0 0 0 3px ${colors.bgPreviewStage};transition:transform ${colors.durationState} ${colors.easing}}
.pc.fixed .pc-pin{background:${colors.bgSurface};color:${colors.fgSecondary};border:1.5px dashed ${colors.fgMuted}}
.pc.hot .pc-pin,.pc.hov .pc-pin{transform:scale(1.15)}
.label.inside{top:2px;bottom:auto;left:2px;margin:0}
.grp>.label{top:-1.5px;right:-1.5px;bottom:auto;left:auto;margin:0;padding:4px 6px;border-radius:0 2px 0 3px;max-width:180px;overflow:hidden;text-overflow:ellipsis}
.todo{display:inline-block;width:6px;height:6px;margin-right:4px;border-radius:50%;background:${colors.warningBg};box-shadow:0 0 0 1.5px ${colors.warning};vertical-align:1px}`;
    }

    // The outlines' layer, made at first use and put back when the page removed it.
    function ensureLayer() {
        if (!host || !style || !layer) {
            host = doc.createElement('gx-editing');
            host.setAttribute('style', 'all:initial !important;position:fixed !important;inset:0 !important;z-index:2147483647 !important;pointer-events:none !important');

            const root = host.attachShadow({ mode: 'closed' });

            style = doc.createElement('style');
            layer = doc.createElement('div');
            root.append(style, layer);
        }

        if (!host.isConnected && doc.documentElement) {
            doc.documentElement.appendChild(host);
        }

        style.textContent = styleText(settings!.colors);

        return layer;
    }

    function postSelection() {
        const list = Array.from(selected);
        const visible = list.map((element) => element.getBoundingClientRect()).filter((bounds) => bounds.width > 0 && bounds.height > 0);
        let rect: FrameRect | null = null;

        if (visible.length > 0) {
            const left = Math.min(...visible.map((bounds) => bounds.left));
            const top = Math.min(...visible.map((bounds) => bounds.top));

            rect = {
                top,
                left,
                width: Math.max(...visible.map((bounds) => bounds.right)) - left,
                height: Math.max(...visible.map((bounds) => bounds.bottom)) - top,
            };
        }

        const message = {
            type: SELECTION,
            count: list.length,
            canSelectParent: list.some((element) => parentOf(element) !== null),
            rect,
            viewport: { width: win.innerWidth, height: win.innerHeight },
            ids: list.map(idOf),
        };
        const text = JSON.stringify(message);

        if (text !== lastPosted) {
            lastPosted = text;
            win.parent.postMessage(message, '*');
        }
    }

    // The tree of the selectable elements, `list` in page order: built again only when the list is not the one the last
    // tree was built from, or the page changed since (text, a class, a style), as a hover, a selection or a scroll changes
    // neither; posted only when it differs. A container is an element another listed element names as its nearest listed
    // ancestor, as `isContainer` would find, without searching each element's descendants again.
    function updateTree(list: Element[]) {
        if (!isTreeOutdated && list.length === treeList.length && list.every((element, index) => element === treeList[index])) {
            return;
        }

        isTreeOutdated = false;
        treeList = list;
        listed = new Set(list);

        const parents = parentsWithin(list, listed);
        const containers = new Set<Element | null>(parents);
        const paths = new Map<Element, string>();
        const elements: FrameElement[] = list.map((element, index) => {
            const parent = parents[index];
            const name = element.localName;
            const kind = kindOf(element, containers);

            return {
                id: idOf(element),
                parentId: parent ? idOf(parent) : null,
                tag: name,
                kind,
                text: kind === 'container' || kind === 'image' ? '' : textOf(element),
                hasBackground: kind === 'container' && hasBackground(element),
                selector: selectorOf(element, paths),
                className: element.classList[0] ?? '',
            };
        });
        const text = JSON.stringify(elements);

        if (text !== lastTree) {
            lastTree = text;
            win.parent.postMessage({ type: TREE, elements }, '*');
        }
    }

    // The element's CSS path from `<body>` (`FrameElement.selector`); `paths` keeps the ancestors' paths of one tree.
    function selectorOf(element: Element, paths: Map<Element, string>): string {
        if (element === doc.body || !element.parentElement) {
            return 'body';
        }

        const known = paths.get(element);

        if (known) {
            return known;
        }

        const name = element.localName;
        const same = Array.from(element.parentElement.children).filter((child) => child.localName === name);
        const first = element.classList[0];
        const step = same.length === 1 ? name
            : first && /^-?[_a-zA-Z][\w-]*$/.test(first) && same.filter((child) => child.classList.contains(first)).length === 1 ? `${name}.${first}`
                : `${name}:nth-of-type(${same.indexOf(element) + 1})`;
        const path = `${selectorOf(element.parentElement, paths)} > ${step}`;

        paths.set(element, path);

        return path;
    }

    function postHover() {
        const hoverId = hovered && listed.has(hovered) ? idOf(hovered) : null;

        if (hoverId !== lastHover) {
            lastHover = hoverId;
            win.parent.postMessage({ type: HOVER, id: hoverId }, '*');
        }
    }

    function draw() {
        if (frameRequest) {
            win.cancelAnimationFrame(frameRequest);
            frameRequest = 0;
        }

        selected = new Set(Array.from(selected).filter((element) => element.isConnected));

        if (!isEditing()) {
            host?.remove();
            postSelection();
            updateTree([]);
            postHover();

            return;
        }

        const target = ensureLayer();

        if (focus) {
            target.innerHTML = focusHtml(focus);
            postSelection();
            updateTree(selectableElements());
            postHover();

            return;
        }

        const showLabels = selected.size <= 3;
        const list = selectableElements();
        let html = list.map((element) => outline('all', element.getBoundingClientRect(), '')).join('');

        for (const group of groups) {
            const area = elementsById.get(group.areaId);

            if (!area || !area.isConnected || !isVisible(area)) {
                continue;
            }

            for (const memberId of group.isGhost ? [] : group.memberIds) {
                const member = elementsById.get(memberId);

                if (member && member !== area && member.isConnected && isVisible(member)) {
                    html += outline(`mem ${group.kind}`, member.getBoundingClientRect(), '');
                }
            }

            const bounds = area.getBoundingClientRect();

            html += outline(`grp ${group.kind}${group.isGhost ? ' ghost' : ''}${group.isHovered ? ' hov' : ''}`, { left: bounds.left - 3, top: bounds.top - 3, width: bounds.width + 6, height: bounds.height + 6 }, group.label, group.areaId, group.reviewTitle);
        }

        for (const element of selected) {
            if (isVisible(element)) {
                html += outline('on', element.getBoundingClientRect(), showLabels ? describe(element) : '');
            }
        }

        if (hovered && !selected.has(hovered) && isSelectable(hovered)) {
            if (alikeOf !== hovered) {
                alikeOf = hovered;
                alike = alikeSiblings(hovered);
            }

            const count = alike ? ` · ${alike.element === hovered ? '' : `${nameOf(alike.element)} `}×${alike.same.length}` : '';

            for (const sibling of alike?.same ?? []) {
                if (sibling !== hovered && isVisible(sibling)) {
                    html += outline('sib', sibling.getBoundingClientRect(), '');
                }
            }

            html += outline('hover', hovered.getBoundingClientRect(), describe(hovered) + count);
        }

        if (drag?.rect) {
            html += outline('marquee', drag.rect, '');
        }

        target.innerHTML = html;
        postSelection();
        updateTree(list);
        postHover();
    }

    // The focus (mockup `hDim` and the construct view of `hSpots`), in the viewport's coordinates.
    function focusHtml(shown: FrameFocus) {
        const rectOf = (id: number) => {
            const element = elementsById.get(id);

            return element && element.isConnected && isVisible(element) ? element.getBoundingClientRect() : null;
        };
        const holes = shown.holeIds.flatMap((id) => {
            const rect = rectOf(id);

            return rect ? [`<rect x="${rect.left - HOLE_PADDING}" y="${rect.top - HOLE_PADDING}" width="${rect.width + 2 * HOLE_PADDING}" height="${rect.height + 2 * HOLE_PADDING}" rx="6"/>`] : [];
        }).join('');
        const dim = `<svg class="dim" width="${win.innerWidth}" height="${win.innerHeight}" aria-hidden="true"><defs><mask id="gx-dim"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${holes}</g></mask></defs><rect width="100%" height="100%" mask="url(#gx-dim)"/></svg>`;
        const placed: { x: number; y: number; l: number }[] = [];
        const items = shown.pins.flatMap((pin) => {
            const rect = rectOf(pin.elementId);

            return rect ? [{ pin, t: rect.top, l: rect.left, w: rect.width, h: rect.height }] : [];
        }).sort((a, b) => a.w * a.h - b.w * b.h);

        const pins = items.map((item) => {
            // Taken: it touches a pin or a leader line placed already, or its own line would cross one.
            const isTaken = (px: number, py: number) => placed.some((other) => (Math.abs(other.x - px) < 22 && Math.abs(other.y - py) < 22)
                || (Math.abs(other.y - py) < 11 && px + 10 > other.x + 10 && px - 10 < other.l)
                || (Math.abs(other.y - py) < 11 && other.x + 10 > px + 10 && other.x - 10 < item.l));
            // Up or down first (beside the element), then further left; never out of the viewport.
            const middle = item.t + item.h / 2;
            const candidates: [number, number][] = [];

            for (let dx = 0; dx <= 96; dx += 24) {
                for (const dy of [0, -24, 24, -48, 48]) {
                    const py = middle + dy;

                    if (dy === 0 || (py > item.t + 6 && py < item.t + item.h - 6)) {
                        candidates.push([Math.max(PIN / 2 + 2, item.l - 22 - dx), py]);
                    }
                }
            }

            const [x, y] = candidates.find(([px, py]) => !isTaken(px, py)) ?? candidates[candidates.length - 1]!;
            const { pin } = item;
            const kind = `pc${pin.isFixed ? ' fixed' : ''}${pin.isOpen ? ' hot' : ''}${pin.isHovered ? ' hov' : ''}`;

            placed.push({ x, y, l: item.l });

            return `<div class="${kind}"><div class="pc-box" data-part="${pin.index}" style="left:${item.l}px;top:${item.t}px;width:${item.w}px;height:${item.h}px"></div>`
                + `<svg class="pc-ln" width="1" height="1" aria-hidden="true"><line x1="${x + PIN / 2}" y1="${y}" x2="${item.l}" y2="${y}"/><circle cx="${item.l}" cy="${y}" r="2.5"/></svg>`
                + `<span class="pc-pin" data-part="${pin.index}" style="left:${x - PIN / 2}px;top:${y - PIN / 2}px">${pin.number}</span></div>`;
        }).join('');

        return dim + pins;
    }

    // The part whose pin or box is at the point (a pin above a box), from the overlay's host the event comes from.
    function partAt(event: MouseEvent) {
        if (event.target !== host || !layer) {
            return null;
        }

        const under = Array.from(layer.querySelectorAll('[data-part]')).filter((item) => {
            const box = item.getBoundingClientRect();

            return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
        });
        const hit = under.find((item) => item.classList.contains('pc-pin')) ?? under.at(-1);

        return hit ? Number(hit.getAttribute('data-part')) : null;
    }

    function postPartHover(index: number | null) {
        if (index !== lastPartHover) {
            lastPartHover = index;
            win.parent.postMessage({ type: PART_HOVER, index }, '*');
        }
    }

    // For scrolling and resizing: once per frame.
    function scheduleDraw() {
        if (!frameRequest) {
            frameRequest = win.requestAnimationFrame(() => {
                frameRequest = 0;
                draw();
            });
        }
    }

    // Adds every selectable element lying completely inside `rect`, in the frame's viewport.
    function addInside(rect: FrameRect) {
        for (const element of selectableElements()) {
            const bounds = element.getBoundingClientRect();

            if (bounds.left >= rect.left && bounds.right <= rect.left + rect.width && bounds.top >= rect.top && bounds.bottom <= rect.top + rect.height) {
                selected.add(element);
            }
        }
    }

    function finishDrag() {
        const rect = drag?.rect;

        drag = null;

        if (rect) {
            addInside(rect);

            // The click that ends the drag; reset in case the mouse was released outside the frame, without a click.
            isClickSwallowed = true;
            win.setTimeout(() => {
                isClickSwallowed = false;
            });
        }

        draw();
    }

    function handleMove(event: MouseEvent) {
        if (!isEditing()) {
            return;
        }

        if (focus) {
            postPartHover(partAt(event));

            return;
        }

        if (drag) {
            // Released outside the frame, which does not see that mouseup.
            if ((event.buttons & 1) === 0) {
                finishDrag();

                return;
            }

            if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_START) {
                return;
            }

            const clampX = (value: number) => Math.max(0, Math.min(win.innerWidth, value));
            const clampY = (value: number) => Math.max(0, Math.min(win.innerHeight, value));
            const left = clampX(Math.min(drag.x, event.clientX));
            const top = clampY(Math.min(drag.y, event.clientY));

            drag.moved = true;
            drag.rect = { left, top, width: clampX(Math.max(drag.x, event.clientX)) - left, height: clampY(Math.max(drag.y, event.clientY)) - top };
            hovered = null;
            draw();

            return;
        }

        const element = closestSelectable(event.target as Node | null);

        if (element !== hovered) {
            hovered = element;
            draw();
        }
    }

    // Everything the page would do with a click while editing is stopped here, before any of its own listeners.
    function stop(event: Event) {
        if (!isEditing()) {
            return false;
        }

        event.stopImmediatePropagation();

        return true;
    }

    win.addEventListener('mousemove', handleMove, true);

    win.addEventListener('mousedown', (event) => {
        if (!stop(event)) {
            return;
        }

        // No text selection and no focus change in the page.
        event.preventDefault();

        if (event.button === 0 && !focus) {
            drag = { x: event.clientX, y: event.clientY, moved: false, rect: null };
        }
    }, true);

    win.addEventListener('mouseup', (event) => {
        if (stop(event) && drag) {
            if (drag.moved) {
                finishDrag();
            } else {
                drag = null;
            }
        }
    }, true);

    win.addEventListener('click', (event) => {
        if (!stop(event)) {
            return;
        }

        event.preventDefault();

        if (isClickSwallowed) {
            isClickSwallowed = false;

            return;
        }

        if (focus) {
            const part = partAt(event);
            const target = event.target as Node | null;

            if (part !== null) {
                win.parent.postMessage({ type: PART, index: part }, '*');
            } else if (!focus.holeIds.some((id) => target && elementsById.get(id)?.contains(target))) {
                win.parent.postMessage({ type: FOCUS_CLOSE }, '*');
            }

            return;
        }

        // A tag type's or a look-alike's label, the only parts of the outlines that take clicks: the click comes from
        // their host. Of labels on top of each other, the one drawn last, which is on top.
        if (event.target === host && layer) {
            const label = Array.from(layer.querySelectorAll('[data-area]')).findLast((item) => {
                const box = item.getBoundingClientRect();

                return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
            });

            if (label) {
                win.parent.postMessage({ type: label.parentElement?.classList.contains('ghost') ? LOOK_ALIKE : TAG_TYPE, id: Number(label.getAttribute('data-area')) }, '*');
            }

            return;
        }

        const element = closestSelectable(event.target as Node | null);

        if (element) {
            toggle(element);
        } else {
            selected = new Set();
        }

        hovered = null;
        draw();
    }, true);

    // Not `preventDefault()` on pointer events: it would suppress the mouse events the selection works with.
    for (const type of ['dblclick', 'auxclick', 'pointerdown', 'pointerup']) {
        win.addEventListener(type, (event) => {
            if (stop(event) && type !== 'pointerdown' && type !== 'pointerup') {
                event.preventDefault();
            }
        }, true);
    }

    win.addEventListener('keydown', (event) => {
        const target = event.target as Element | null;

        if (!isEditing() || event.metaKey || event.ctrlKey || event.altKey
            || (target && target.nodeType === 1 && target.closest('input, textarea, select, [contenteditable="true"]'))) {
            return;
        }

        if (focus) {
            if (event.key === 'Escape') {
                win.parent.postMessage({ type: KEY, key: event.key }, '*');
                event.preventDefault();
                event.stopImmediatePropagation();
            }

            return;
        }

        if (event.key === 'a' || event.key === 'A') {
            run('all');
        } else if (event.key === 'Escape' && selected.size > 0) {
            run('clear');
        } else if (event.key === 'Escape' || event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'g' || event.key === 'G') {
            win.parent.postMessage({ type: KEY, key: event.key }, '*');
        } else if (event.key === 'l' || event.key === 'L') {
            win.parent.postMessage({ type: KEY, key: 'l' }, '*');
        } else if (event.key === 'Delete' || event.key === 'Backspace') {
            win.parent.postMessage({ type: KEY, key: 'Delete' }, '*');
        } else {
            return;
        }

        event.preventDefault();
        event.stopImmediatePropagation();
        draw();
    }, true);

    win.addEventListener('message', (event) => {
        const data: unknown = event.data;

        if (event.source !== win.parent || typeof data !== 'object' || data === null || !('type' in data)) {
            return;
        }

        if (data.type === EDITING && 'settings' in data) {
            settings = data.settings as FrameEditingSettings;

            if (!isEditing()) {
                selected = new Set();
                hovered = null;
                drag = null;
            }

            draw();
        } else if (data.type === COMMAND && 'command' in data && isEditing()) {
            run(data.command, 'id' in data ? data.id : undefined, 'area' in data ? data.area : undefined, 'ids' in data ? data.ids : undefined);
            draw();
        } else if (data.type === GROUPS && 'groups' in data && Array.isArray(data.groups)) {
            groups = data.groups as FrameGroup[];
            draw();
        } else if (data.type === FOCUS && 'focus' in data) {
            focus = (data.focus as FrameFocus | null) ?? null;
            selected = new Set();
            hovered = null;
            drag = null;

            if (!focus) {
                postPartHover(null);
            }

            draw();
        }
    });

    // A change of the page (its scripts, a class, a text) outdates the tree and moves the outlines. The overlay is in a
    // closed shadow root, which the observer does not see, so drawing it does not count; putting its host in once does.
    new win.MutationObserver(() => {
        isTreeOutdated = true;
        alikeOf = null;

        if (isEditing()) {
            scheduleDraw();
        }
    }).observe(doc, { childList: true, subtree: true, characterData: true, attributes: true });

    win.addEventListener('scroll', scheduleDraw, true);
    win.addEventListener('resize', scheduleDraw);
    win.addEventListener('DOMContentLoaded', scheduleDraw);
    win.addEventListener('load', scheduleDraw);
    draw();
}
