import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useTemplateDocument } from '@/hooks/useTemplateSetQueries';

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
    /** `page`: the template on the canvas. `thumbnail`: small, in the overview, hidden from the keyboard and screen readers. */
    variant?: 'page' | 'thumbnail';
    /** On the canvas: 390 px wide in a device frame (design.md §11 "Vorschau-Bühne"). */
    isMobile?: boolean;
    /** A link in the page was clicked: its `href` as written. The page is untrusted, so is the value. */
    onLink?: (href: string) => void;
    /** The place in the page to scroll to: once it has loaded, or at once when it changes. */
    anchor?: PageAnchor | null;
}

const READY = 'gx-frame-ready';
const DOCUMENT = 'gx-frame-document';
const LINK = 'gx-frame-link';
const SCROLL = 'gx-frame-scroll';

// What the frame starts with. It tells the Studio it is ready, takes one document from it (`TemplateDocument`), makes a
// `blob:` URL of each file (a stylesheet's placeholders swapped first), swaps the page's placeholders and writes the
// page in its own place; the page's scripts then run as usual.
// It also stops every link: the frame has no address of its own, so a link, even `#`, would load the Studio's address
// into it and leave it blank. `#id` scrolls, the rest is reported to the Studio. Captured at the window, so a page that
// stops the event cannot let one through, and added after `document.open()`, which removes the window's listeners.
// A link the page's own script handles (`preventDefault()`, `return false`) is the page's alone, which only shows once
// the page's listeners have run. Until then the link points to a new window, which the sandbox refuses to open.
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
 * The page and its files are loaded through the package file API (`useTemplateDocument`). Unlike 12 §6's wording, the
 * frame makes the `blob:` URLs itself: Chromium refuses a sandboxed frame the `blob:` URLs of the Studio's origin
 * ("Not allowed to load local resource", Chromium 153). The Studio posts the files once the frame says it is ready,
 * and answers only the first such message from its own frame, so a page that navigated its frame elsewhere gets
 * nothing. The URLs end with the frame's document. References to the internet stay as they are; what a page's script
 * fetches at run time is not rewritten.
 */
export function TemplateFrame({ setId, name, path, variant = 'page', isMobile = false, onLink, anchor = null }: TemplateFrameProps) {
    const { t } = useTranslation();
    const { data: templateDocument } = useTemplateDocument(setId, path);
    const frameRef = useRef<HTMLIFrameElement>(null);
    const isThumbnail = variant === 'thumbnail';
    // Sent with the page, which scrolls there once it has loaded; a later one is sent on its own.
    const [firstAnchor] = useState(anchor);

    // A layout effect, so the listener is there before the frame's script can post (a message is a task of its own).
    useLayoutEffect(() => {
        if (!templateDocument) {
            return;
        }

        let isAnswered = false;

        function answer(event: MessageEvent) {
            const frameWindow = frameRef.current?.contentWindow;
            const data: unknown = event.data;

            if (isAnswered || !frameWindow || event.source !== frameWindow || typeof data !== 'object' || data === null || !('type' in data) || data.type !== READY) {
                return;
            }

            isAnswered = true;
            // An opaque origin can only be addressed as `*`; the message goes to this frame's window only.
            frameWindow.postMessage({ type: DOCUMENT, ...templateDocument, hash: firstAnchor?.hash }, '*');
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
        </div>
    );
}
