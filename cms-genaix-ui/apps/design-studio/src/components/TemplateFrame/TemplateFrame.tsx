import type { TFunction } from 'i18next';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useThemeStore } from '@shared/store/useThemeStore';

import { pageInAnyRevision } from '@/helper/designPage/designPage';
import { type FrameCommand, type FrameEditingSettings, type FrameElement, type FrameFocus, type FrameGroup, type FrameKey, type FrameSelection, startFrameEditing } from '@/helper/frameEditing/frameEditing';
import { useTemplateDocument } from '@/hooks/useTemplateSetQueries';
import type { SavedPageType } from '@/services/templateSetService/templateSetService';

import styles from './TemplateFrame.module.css';

/** A place in a page a link leads to. A new object for each click, so that the same place is shown again. */
export interface PageAnchor {
    /** The link's fragment, e.g. `#form`. */
    hash: string;
}

interface TemplateFrameProps {
    /** The set the page file belongs to. */
    setId: string;
    /** The template's name (its page key), for the frame's title. */
    name: string;
    /** The page file, in the set's design storage. */
    path: string;
    /** Once the set is saved: the page type's CMS template, whose rendering by the CMS is shown instead (`useTemplateDocument`). */
    cmsTemplate?: SavedPageType;
    /** `page`: the template on the canvas. `thumbnail`: small, in the overview, hidden from the keyboard and screen readers. */
    variant?: 'page' | 'thumbnail';
    /** On the canvas: 390 px wide in a device frame (design.md §11 "Vorschau-Bühne"). */
    isMobile?: boolean;
    /** A link in the page was clicked: its `href` as written. The page is untrusted, so is the value. */
    onLink?: (href: string) => void;
    /** The place in the page to scroll to: once it has loaded, or at once when it changes. */
    anchor?: PageAnchor | null;
    /** Editing mode (`startFrameEditing`): the page's elements are selected instead of used. */
    isEditing?: boolean;
    /** The selection changed or moved, as the frame reports it. The page is untrusted, so are the values. */
    onSelection?: (selection: FrameSelection) => void;
    /** Esc, ← or → was pressed in the page while editing, without a selection to clear; or a tag type key (`FrameKey`). */
    onKey?: (key: FrameKey) => void;
    /** The page's selectable elements changed, as the frame lists them; empty when not editing. Untrusted, too. */
    onElements?: (elements: FrameElement[]) => void;
    /** Another element, or none (`null`), is hovered in the page, by its id. */
    onHover?: (id: number | null) => void;
    /** What to do with the selection: sent when it changes. */
    command?: FrameCommand | null;
    /** The tag types' areas to draw on the page while editing: sent when they change. */
    groups?: FrameGroup[];
    /** The label of a look-alike area (`FrameGroup.isGhost`) was clicked: the area's id. Untrusted, too. */
    onLookAlikeClick?: (id: number) => void;
    /** The label of a tag type's area was clicked: the area's id. Untrusted, too. */
    onTagTypeClick?: (id: number) => void;
    /** The tag type whose settings are open, shown instead of the outlines (`FrameFocus`): sent when it changes. */
    focus?: FrameFocus | null;
    /** A part's pin or box was clicked in the focus: the part's position. Untrusted, too. */
    onPartClick?: (index: number) => void;
    /** A part's pin or box is hovered in the focus, or none (`null`). Untrusted, too. */
    onPartHover?: (index: number | null) => void;
    /** A click in the focus outside the tag type's place. */
    onFocusClose?: () => void;
    /** Shown on the page, above the frame, at the frame's coordinates (e.g. the selection bar). */
    children?: ReactNode;
}

const READY = 'gx-frame-ready';
const DOCUMENT = 'gx-frame-document';
const LINK = 'gx-frame-link';
const SCROLL = 'gx-frame-scroll';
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

// What the frame starts with. It tells the Studio it is ready, takes one document from it (`TemplateDocument`), makes a
// `blob:` URL of each file (a stylesheet's placeholders swapped first), swaps the page's placeholders and writes the
// page in its own place; the page's scripts then run as usual.
// It also stops every link: the frame has no address of its own, so a link, even `#`, would load the Studio's address
// into it and leave it blank. `#id` scrolls, the rest is reported to the Studio. Captured at the window, so a page that
// stops the event cannot let one through, and added after `document.open()`, which removes the window's listeners.
// A link the page's own script handles (`preventDefault()`, `return false`) is the page's alone, which only shows once
// the page's listeners have run. Until then the link points to a new window, which the sandbox refuses to open.
// Editing mode (`startFrameEditing`) starts before that listener, so that it can keep clicks from the page and links.
const BOOTSTRAP = `<!DOCTYPE html><html><head><meta charset="utf-8"><script>
(function () {
  var done = false;
  addEventListener('message', function (event) {
    var data = event.data;
    if (done || event.source !== parent || !data || data.type !== '${DOCUMENT}') return;
    done = true;
    var urls = [];
    var pattern = new RegExp('gx-file:' + data.nonce + '/([0-9]+)', 'g');
    function swap(text) { return text.replace(pattern, function (match, n) { return urls[n] || match; }); }
    data.files.forEach(function (file) {
      urls.push(URL.createObjectURL(file.css === undefined ? file.blob : new Blob([swap(file.css)], { type: 'text/css' })));
    });
    function jumpTo(hash) {
      var id = hash.slice(1);
      try { id = decodeURIComponent(id); } catch (error) { /* a malformed escape stays as it is */ }
      var anchor = id && (document.getElementById(id) || document.getElementsByName(id)[0]);
      if (anchor) anchor.scrollIntoView();
    }
    document.open();
    (${startFrameEditing.toString()})(window, data.editing);
    if (data.hash) addEventListener('load', function () { jumpTo(data.hash); });
    addEventListener('message', function (event) {
      if (event.source === parent && event.data && event.data.type === '${SCROLL}') jumpTo(event.data.hash);
    });
    addEventListener('click', function (event) {
      var link = event.target.closest && event.target.closest('a, area');
      var href = link && (link.getAttribute('href') || link.getAttribute('xlink:href') || '').trim();
      if (!link || /^javascript:/i.test(href)) return;
      var target = link.getAttribute('target');
      link.setAttribute('target', '_blank');
      setTimeout(function () {
        if (target === null) link.removeAttribute('target');
        else link.setAttribute('target', target);
        if (event.defaultPrevented || !href) return;
        if (href[0] === '#') jumpTo(href);
        else parent.postMessage({ type: '${LINK}', href: href }, '*');
      });
    }, true);
    document.write(swap(data.html));
    document.close();
  });
  parent.postMessage({ type: '${READY}' }, '*');
})();
</script></head><body></body></html>`;

/**
 * One template's page on a white sheet, with its stylesheets, images, fonts and scripts (`12-design-studio-files.md`
 * §6). Design files may hold imported HTML and JavaScript, so the page is shown only in an
 * `<iframe sandbox="allow-scripts">` without `allow-same-origin`: it runs with an opaque origin and cannot reach the
 * Studio, the CMS's cookies or its REST API.
 *
 * The page and its files are loaded through the package file API (`useTemplateDocument`); once the set is saved
 * (`cmsTemplate`), the page is the CMS's rendering of its template, with the files of the portal implementation. Unlike 12 §6's wording, the
 * frame makes the `blob:` URLs itself: Chromium refuses a sandboxed frame the `blob:` URLs of the Studio's origin
 * ("Not allowed to load local resource", Chromium 153). The Studio posts the files once the frame says it is ready,
 * and answers only the first such message from its own frame, so a page that navigated its frame elsewhere gets
 * nothing. The URLs end with the frame's document. References to the internet stay as they are; what a page's script
 * fetches at run time is not rewritten.
 *
 * Editing mode (`isEditing`) runs in the frame too (`startFrameEditing`): the frame gets the editing settings with the
 * page and again whenever they change (on or off, the language, the theme's colours), `command`s for its
 * selection and the tag types' areas to draw (`groups`); it reports the selection (`onSelection`), the keys it passes on (`onKey`), its elements (`onElements`),
 * the hovered one (`onHover`) and a click on a look-alike's label (`onLookAlikeClick`) or a tag type's (`onTagTypeClick`). While a
 * tag type's settings are open it gets the `focus` to show and reports a part's pin clicked (`onPartClick`) or hovered
 * (`onPartHover`) and a click beside the place (`onFocusClose`). Nothing else of the Studio goes into the frame.
 */
export function TemplateFrame({ setId, name, path, cmsTemplate, variant = 'page', isMobile = false, onLink, anchor = null, isEditing = false, onSelection, onKey, onElements, onHover, command = null, groups, onLookAlikeClick, onTagTypeClick, focus = null, onPartClick, onPartHover, onFocusClose, children }: TemplateFrameProps) {
    const { t } = useTranslation();
    const theme = useThemeStore((state) => state.theme);
    const { data: templateDocument } = useTemplateDocument(setId, path, cmsTemplate);
    const frameRef = useRef<HTMLIFrameElement>(null);
    const isThumbnail = variant === 'thumbnail';
    // Sent with the page, which scrolls there once it has loaded; a later one is sent on its own.
    const [firstAnchor] = useState(anchor);
    // Whether this frame has its page, so that it listens to editing settings and commands.
    const isAnsweredRef = useRef(false);
    const editing = useMemo(() => editingSettings(isEditing, t, theme), [isEditing, t, theme]);
    // The settings the page is sent with, kept apart from the effect that answers the frame (see below).
    const editingRef = useRef(editing);

    useLayoutEffect(() => {
        editingRef.current = editing;

        if (isAnsweredRef.current) {
            frameRef.current?.contentWindow?.postMessage({ type: EDITING, settings: editing }, '*');
        }
    }, [editing]);

    // Hands a command from outside the page (selection bar, keys, layers tree, a drag frame begun beside the page) to the
    // frame's editing script, which runs it and reports the result back. The sandbox lets the Studio reach the page only
    // by message. Only once the frame has its page, as its script does not listen before; a command sent earlier is
    // dropped, not queued.
    useEffect(() => {
        if (command && isAnsweredRef.current) {
            frameRef.current?.contentWindow?.postMessage({
                type: COMMAND,
                command: command.name,
                id: 'id' in command ? command.id : undefined,
                area: 'area' in command ? command.area : undefined,
                ids: 'ids' in command ? command.ids : undefined,
            }, '*');
        }
    }, [command]);

    // The tag types' areas, for the frame to draw. Their ids are the frame's own, so they come from this page's tree
    // (`onElements`) and are sent only once the frame has its page; only when they differ from the last ones sent to
    // this page, which starts without any.
    const sentGroupsRef = useRef('[]');

    useEffect(() => {
        const text = JSON.stringify(groups ?? []);

        if (isAnsweredRef.current && text !== sentGroupsRef.current) {
            sentGroupsRef.current = text;
            frameRef.current?.contentWindow?.postMessage({ type: GROUPS, groups }, '*');
        }
    }, [groups]);

    // The focus, likewise: only once the frame has its page, and only when it differs from the last one sent to it.
    const sentFocusRef = useRef('null');

    useEffect(() => {
        const text = JSON.stringify(focus);

        if (isAnsweredRef.current && text !== sentFocusRef.current) {
            sentFocusRef.current = text;
            frameRef.current?.contentWindow?.postMessage({ type: FOCUS, focus }, '*');
        }
    }, [focus]);

    // The selection by the elements' selectors, which a page loaded again keeps (its ids are new): when the same page
    // loads again (after a save, `pageInAnyRevision`), its elements of the same selectors are selected once it reports
    // them. Not on another page.
    const elementsRef = useRef<FrameElement[]>([]);
    const selectedRef = useRef<string[]>([]);
    const restoreRef = useRef<string[]>([]);
    const shownRef = useRef<{ document: unknown; page: string } | null>(null);

    useLayoutEffect(() => {
        // Only for a new page; the path alone changes while the page before is kept (`useTemplateDocument`).
        if (!templateDocument || templateDocument === shownRef.current?.document) {
            return;
        }

        const page = pageInAnyRevision(path);

        restoreRef.current = page === shownRef.current?.page ? selectedRef.current : [];
        shownRef.current = { document: templateDocument, page };
    }, [templateDocument, path]);

    // A layout effect, so the listener is there before the frame's script can post (a message is a task of its own).
    useLayoutEffect(() => {
        if (!templateDocument) {
            return;
        }

        let isAnswered = false;

        isAnsweredRef.current = false;

        function answer(event: MessageEvent) {
            const frameWindow = frameRef.current?.contentWindow;
            const data: unknown = event.data;

            if (isAnswered || !frameWindow || event.source !== frameWindow || typeof data !== 'object' || data === null || !('type' in data) || data.type !== READY) {
                return;
            }

            isAnswered = true;
            isAnsweredRef.current = true;
            sentGroupsRef.current = '[]';
            sentFocusRef.current = 'null';
            // An opaque origin can only be addressed as `*`; the message goes to this frame's window only.
            frameWindow.postMessage({ type: DOCUMENT, ...templateDocument, hash: firstAnchor?.hash, editing: editingRef.current }, '*');
        }

        window.addEventListener('message', answer);

        return () => window.removeEventListener('message', answer);
    }, [templateDocument, firstAnchor]);

    useEffect(() => {
        if (anchor && anchor !== firstAnchor) {
            frameRef.current?.contentWindow?.postMessage({ type: SCROLL, hash: anchor.hash }, '*');
        }
    }, [anchor, firstAnchor]);

    // Apart from the effect above, which would answer the frame again whenever `onLink` changes.
    useEffect(() => {
        if (!onLink) {
            return;
        }

        function report(event: MessageEvent) {
            const frameWindow = frameRef.current?.contentWindow;
            const data: unknown = event.data;

            if (frameWindow && event.source === frameWindow && typeof data === 'object' && data !== null
                && 'type' in data && data.type === LINK && 'href' in data && typeof data.href === 'string') {
                onLink?.(data.href);
            }
        }

        window.addEventListener('message', report);

        return () => window.removeEventListener('message', report);
    }, [onLink]);

    useEffect(() => {
        if (!onSelection && !onKey && !onElements && !onHover && !onLookAlikeClick && !onTagTypeClick && !onPartClick && !onPartHover && !onFocusClose) {
            return;
        }

        function report(event: MessageEvent) {
            const frameWindow = frameRef.current?.contentWindow;
            const data: unknown = event.data;

            if (!frameWindow || event.source !== frameWindow) {
                return;
            }

            if (isSelectionMessage(data)) {
                selectedRef.current = data.ids.flatMap((id) => elementsRef.current.find((element) => element.id === id)?.selector ?? []);
                onSelection?.({ count: data.count, canSelectParent: data.canSelectParent, rect: data.rect, viewport: data.viewport, ids: data.ids });
            } else if (typeof data !== 'object' || data === null || !('type' in data)) {
                return;
            } else if (data.type === KEY && 'key' in data && isFrameKey(data.key)) {
                onKey?.(data.key);
            } else if (data.type === TREE && 'elements' in data && Array.isArray(data.elements) && data.elements.every(isFrameElement)) {
                const elements = data.elements.map(({ id, parentId, tag, kind, text, hasBackground, selector, className }: FrameElement) => ({ id, parentId, tag, kind, text, hasBackground, selector, className }));
                const restore = restoreRef.current.flatMap((selector) => elements.find((element) => element.selector === selector)?.id ?? []);

                elementsRef.current = elements;
                restoreRef.current = [];
                onElements?.(elements);

                if (restore.length > 0) {
                    frameWindow.postMessage({ type: COMMAND, command: 'select', ids: restore }, '*');
                }
            } else if (data.type === HOVER && 'id' in data && (data.id === null || isId(data.id))) {
                onHover?.(data.id);
            } else if (data.type === LOOK_ALIKE && 'id' in data && isId(data.id)) {
                onLookAlikeClick?.(data.id);
            } else if (data.type === TAG_TYPE && 'id' in data && isId(data.id)) {
                onTagTypeClick?.(data.id);
            } else if (data.type === PART && 'index' in data && isIndex(data.index)) {
                onPartClick?.(data.index);
            } else if (data.type === PART_HOVER && 'index' in data && (data.index === null || isIndex(data.index))) {
                onPartHover?.(data.index);
            } else if (data.type === FOCUS_CLOSE) {
                onFocusClose?.();
            }
        }

        window.addEventListener('message', report);

        return () => window.removeEventListener('message', report);
    }, [onSelection, onKey, onElements, onHover, onLookAlikeClick, onTagTypeClick, onPartClick, onPartHover, onFocusClose]);

    return (
        <div className={isThumbnail ? styles.thumbnail : `${styles.page} ${isMobile ? styles.mobile : ''}`}>
            {templateDocument && (
                <iframe
                    key={templateDocument.nonce}
                    ref={frameRef}
                    className={styles.frame}
                    sandbox="allow-scripts"
                    srcDoc={BOOTSTRAP}
                    {...(isThumbnail ? { tabIndex: -1, inert: true, 'aria-hidden': true } : { title: t('studio.canvas.frameTitle', { name }) })}
                />
            )}
            {!isThumbnail && children}
        </div>
    );
}

// The labels in the UI language and the colours of the current theme (`libs/shared/src/index.css`), read from the
// Studio's root: the frame has neither. `theme` only makes them read again when it changes.
function editingSettings(isEditing: boolean, t: TFunction, _theme: string): FrameEditingSettings {
    const style = getComputedStyle(document.documentElement);
    const token = (name: string) => style.getPropertyValue(name).trim();

    return {
        isEditing,
        labels: {
            heading: t('studio.element.heading'),
            image: t('studio.element.image'),
            link: t('studio.element.link'),
            text: t('studio.element.text'),
            section: t('studio.element.section'),
            navigation: t('studio.element.navigation'),
            header: t('studio.element.header'),
            footer: t('studio.element.footer'),
            box: t('studio.element.box'),
            background: t('studio.element.background'),
            quoteOpen: t('studio.element.quoteOpen'),
            quoteClose: t('studio.element.quoteClose'),
        },
        colors: {
            interactive: token('--interactive'),
            interactiveRgb: token('--interactive-rgb'),
            interactiveFill: token('--interactive-fill'),
            onFill: token('--fg-on-solid'),
            fgPrimary: token('--fg-primary'),
            bgSurface: token('--bg-surface'),
            fgSecondaryRgb: token('--fg-secondary-rgb'),
            fgSecondary: token('--fg-secondary'),
            fgMuted: token('--fg-muted'),
            bgPreviewStage: token('--bg-preview-stage'),
            font: token('--font-sans'),
            durationState: token('--duration-state'),
            easing: token('--easing'),
            // Mockup `--c-tag` and `--c-static` are these tokens; its `--c-int` has none.
            tagContent: token('--success'),
            tagStatic: token('--fg-muted'),
            tagIntegration: token('--fg-primary'),
            warning: token('--warning'),
            warningBg: token('--warning-bg'),
        },
    };
}

function isFrameKey(value: unknown): value is FrameKey {
    return value === 'Escape' || value === 'ArrowLeft' || value === 'ArrowRight' || value === 'g' || value === 'G' || value === 'l' || value === 'Delete';
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function isId(value: unknown): value is number {
    return Number.isSafeInteger(value) && (value as number) > 0;
}

function isIndex(value: unknown): value is number {
    return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isFrameElement(value: unknown): value is FrameElement {
    if (typeof value !== 'object' || value === null) {
        return false;
    }

    const { id, parentId, tag, kind, text, hasBackground, selector, className } = value as Partial<Record<keyof FrameElement, unknown>>;

    return isId(id) && (parentId === null || isId(parentId)) && typeof tag === 'string' && typeof text === 'string'
        && (kind === 'container' || kind === 'heading' || kind === 'image' || kind === 'link' || kind === 'text')
        && typeof hasBackground === 'boolean' && typeof selector === 'string' && typeof className === 'string';
}

// A selection as the frame posts it; the page could post anything under that name.
function isSelectionMessage(data: unknown): data is FrameSelection & { type: string } {
    if (typeof data !== 'object' || data === null || !('type' in data) || data.type !== SELECTION) {
        return false;
    }

    const { count, canSelectParent, rect, viewport, ids } = data as Partial<Record<keyof FrameSelection, unknown>>;
    const isRect = (value: unknown) => typeof value === 'object' && value !== null
        && ['top', 'left', 'width', 'height'].every((key) => isFiniteNumber((value as Record<string, unknown>)[key]));
    const isViewport = (value: unknown) => typeof value === 'object' && value !== null
        && isFiniteNumber((value as Record<string, unknown>).width) && isFiniteNumber((value as Record<string, unknown>).height);

    return isFiniteNumber(count) && count >= 0 && typeof canSelectParent === 'boolean' && (rect === null || isRect(rect)) && isViewport(viewport)
        && Array.isArray(ids) && ids.every(isId);
}
