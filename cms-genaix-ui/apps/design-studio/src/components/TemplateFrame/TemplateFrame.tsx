import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useTemplateDocument } from '@/hooks/useTemplateSetQueries';

import styles from './TemplateFrame.module.css';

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
}

const READY = 'gx-frame-ready';
const DOCUMENT = 'gx-frame-document';

// What the frame starts with. It tells the Studio it is ready, takes one document from it (`TemplateDocument`), makes a
// `blob:` URL of each file (a stylesheet's placeholders swapped first), swaps the page's placeholders and writes the
// page in its own place; the page's scripts then run as usual.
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
    document.open();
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
export function TemplateFrame({ setId, name, path, variant = 'page', isMobile = false }: TemplateFrameProps) {
    const { t } = useTranslation();
    const { data: templateDocument } = useTemplateDocument(setId, path);
    const frameRef = useRef<HTMLIFrameElement>(null);
    const isThumbnail = variant === 'thumbnail';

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
            frameWindow.postMessage({ type: DOCUMENT, ...templateDocument }, '*');
        }

        window.addEventListener('message', answer);

        return () => window.removeEventListener('message', answer);
    }, [templateDocument]);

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
