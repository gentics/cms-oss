/**
 * A page of a design revision made ready for `TemplateFrame` (`12-design-studio-files.md` §6): the files it refers to
 * are loaded, and each reference to one becomes a placeholder the frame swaps for a `blob:` URL of its own.
 */

/** A file a page or stylesheet refers to: its path in the design storage, and the `#fragment` the reference had. */
export interface DesignReference {
    path: string;
    hash: string;
}

/** A file of a `TemplateDocument`. A stylesheet comes as text with placeholders for the files it refers to. */
export interface TemplateDocumentFile {
    blob: Blob;
    css?: string;
}

/**
 * A page with placeholders `gx-file:<nonce>/<n>` for its files, `n` the index in `files`. A file comes after the files
 * it refers to.
 */
export interface TemplateDocument {
    nonce: string;
    html: string;
    files: TemplateDocumentFile[];
}

// A reference with a scheme (`https:`, `data:`, `blob:`, `mailto:` …).
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Works out which file of the revision a reference in a page or stylesheet points to, the way a browser resolves a
 * relative URL.
 *
 * - `from`: the file the reference is written in; a relative reference is resolved against its folder.
 * - `reference`: the reference as written, e.g. `../assets/site.css`.
 * - `root`: the revision's folder, ending in `/` (see `revisionRoot`); nothing outside it is loaded.
 *
 * Returns the file's path in the design storage, `%` escapes decoded and a `?query` dropped, and the `#fragment`
 * separately (`hash`, empty without one). Example: `../assets/icons.svg#arrow` in `…/r0002-7f3a/pages/home.de.html`
 * gives the path `…/r0002-7f3a/assets/icons.svg` and the hash `#arrow`.
 *
 * Returns `null` for a reference that is no file of the revision: an empty one, a bare `#fragment`, a URL with a
 * scheme (`https:`, `data:`, …), one starting with `/` (also `//host/…`), and a path that leads outside `root` or to
 * `root` itself.
 */
export function resolveDesignPath(from: string, reference: string, root: string): DesignReference | null {
    const trimmed = reference.trim();

    if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('/') || SCHEME.test(trimmed)) {
        return null;
    }

    const hashAt = trimmed.indexOf('#');
    const hash = hashAt === -1 ? '' : trimmed.slice(hashAt);
    const relative = (hashAt === -1 ? trimmed : trimmed.slice(0, hashAt)).split('?')[0]!;
    const segments = from.split('/').slice(0, -1);

    for (const segment of relative.split('/')) {
        if (segment === '..') {
            if (segments.length === 0) {
                return null;
            }

            segments.pop();
        } else if (segment !== '.' && segment !== '') {
            segments.push(decodeSegment(segment));
        }
    }

    const path = segments.join('/');

    return path.startsWith(root) && path.length > root.length ? { path, hash } : null;
}

// `my%20logo.png` names `my logo.png`; a malformed escape stays as it is.
function decodeSegment(segment: string): string {
    try {
        return decodeURIComponent(segment);
    } catch {
        return segment;
    }
}

/**
 * The revision's directory of the page file `pagePath` (`design/revisions/<id>/`, also below the set's directory, e.g.
 * `branches/12/design/revisions/<id>/`), else the page's own directory.
 */
export function revisionRoot(pagePath: string): string {
    return /^(?:.*\/)?design\/revisions\/[^/]+\//.exec(pagePath)?.[0] ?? pagePath.slice(0, pagePath.lastIndexOf('/') + 1);
}

/**
 * The page file `pagePath` in whatever revision: its revision's id replaced by `*`. A save writes a new revision with
 * the same files under the same paths, so the canvas shows that page on without reloading it (`useTemplateDocument`).
 */
export function pageInAnyRevision(pagePath: string): string {
    return pagePath.replace(/^((?:.*\/)?design\/revisions\/)[^/]+\//, '$1*/');
}

/** For a reference: the text to put in its place, or `undefined` to leave it. */
export type ReferenceReplacer = (reference: string) => string | undefined;

const CSS_URL = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;
const CSS_IMPORT = /@import\s+(['"])(.*?)\1/gi;

/** The references in the stylesheet `css`: each `url(…)`, then each `@import "…"`, as written, repeats kept. */
export function findStylesheetReferences(css: string): string[] {
    return [
        // The patterns' second group always matches.
        ...[...css.matchAll(CSS_URL)].map((match) => match[2]!),
        ...[...css.matchAll(CSS_IMPORT)].map((match) => match[2]!),
    ];
}

/** The stylesheet `css` with each `url(…)` and `@import "…"` reference replaced by what `replace` returns for it. */
export function replaceStylesheetReferences(css: string, replace: ReferenceReplacer): string {
    return css
        .replace(CSS_URL, (match, quote: string, reference: string) => {
            const replacement = replace(reference);

            return replacement === undefined ? match : `url(${quote}${replacement}${quote})`;
        })
        .replace(CSS_IMPORT, (match, quote: string, reference: string) => {
            const replacement = replace(reference);

            return replacement === undefined ? match : `@import ${quote}${replacement}${quote}`;
        });
}

// The attributes of a page that load a file. `a[href]` is navigation, not a file of the page.
const URL_ATTRIBUTES: [selector: string, attributes: string[]][] = [
    ['link[href]', ['href']],
    ['script[src]', ['src']],
    ['img, source', ['src']],
    ['video', ['src', 'poster']],
    ['audio, track, input[type="image"]', ['src']],
    ['image, use', ['href', 'xlink:href']],
];

/**
 * The references to files in the page `html`, as written, repeats kept: the attributes in `URL_ATTRIBUTES`, each
 * `srcset` candidate, and `url(…)` and `@import` in `style` attributes and `<style>` elements.
 */
export function findPageReferences(html: string): string[] {
    const document = new DOMParser().parseFromString(html, 'text/html');
    const references: string[] = [];

    for (const [selector, attributes] of URL_ATTRIBUTES) {
        for (const element of document.querySelectorAll(selector)) {
            for (const attribute of attributes) {
                const value = element.getAttribute(attribute);

                if (value !== null) {
                    references.push(value);
                }
            }
        }
    }

    for (const element of document.querySelectorAll('[srcset]')) {
        references.push(...srcsetReferences(element.getAttribute('srcset')!));
    }

    for (const element of document.querySelectorAll('[style]')) {
        references.push(...findStylesheetReferences(element.getAttribute('style')!));
    }

    for (const element of document.querySelectorAll('style')) {
        references.push(...findStylesheetReferences(element.textContent ?? ''));
    }

    return references;
}

/**
 * The page `html` with each reference to a file (as `findPageReferences` finds them) replaced by what `replace` returns
 * for it. The page is serialized again, its doctype kept.
 */
export function replacePageReferences(html: string, replace: ReferenceReplacer): string {
    const document = new DOMParser().parseFromString(html, 'text/html');

    for (const [selector, attributes] of URL_ATTRIBUTES) {
        for (const element of document.querySelectorAll(selector)) {
            for (const attribute of attributes) {
                const value = element.getAttribute(attribute);
                const replacement = value === null ? undefined : replace(value);

                if (replacement !== undefined) {
                    element.setAttribute(attribute, replacement);
                }
            }
        }
    }

    for (const element of document.querySelectorAll('[srcset]')) {
        const value = element.getAttribute('srcset')!;
        const rewritten = replaceSrcsetReferences(value, replace);

        if (rewritten !== value) {
            element.setAttribute('srcset', rewritten);
        }
    }

    for (const element of document.querySelectorAll('[style]')) {
        const value = element.getAttribute('style')!;
        const rewritten = replaceStylesheetReferences(value, replace);

        if (rewritten !== value) {
            element.setAttribute('style', rewritten);
        }
    }

    for (const element of document.querySelectorAll('style')) {
        element.textContent = replaceStylesheetReferences(element.textContent ?? '', replace);
    }

    const doctype = document.doctype ? `${new XMLSerializer().serializeToString(document.doctype)}\n` : '';

    return doctype + document.documentElement.outerHTML;
}

// A candidate of a `srcset`, e.g. `a.png 1x`: its URL, which runs to the next space and may hold commas but not end with
// one, and what follows it.
const SRCSET_CANDIDATE = /([^\s,](?:\S*[^\s,])?)(,+|[^,]*)/g;

// `a.png 1x, b.png 2x`: each candidate's URL.
function srcsetReferences(srcset: string): string[] {
    return [...srcset.matchAll(SRCSET_CANDIDATE)].map((candidate) => candidate[1]!);
}

/** The `srcset` `a.png 1x, b.png 2x` with each candidate's URL replaced by what `replace` returns for it, its descriptor kept. */
function replaceSrcsetReferences(srcset: string, replace: ReferenceReplacer): string {
    return srcset.replace(SRCSET_CANDIDATE, (_candidate, reference: string, rest: string) => (replace(reference) ?? reference) + rest);
}

function isStylesheet(path: string, blob: Blob): boolean {
    return path.toLowerCase().endsWith('.css') || blob.type.startsWith('text/css');
}

interface LoadedFile {
    blob: Blob;
    css?: string;
}

/**
 * The page `html` (the file `pagePath`) with the files it refers to inside its revision, loaded with `loadFile`, and
 * those its stylesheets refer to. Every file is loaded once, all at the same time. A file that cannot be loaded keeps
 * its reference as it is (and loads nothing in the frame); so does a stylesheet's reference that closes a loop of
 * `@import`s.
 */
export async function buildTemplateDocument(html: string, pagePath: string, loadFile: (path: string) => Promise<Blob>): Promise<TemplateDocument> {
    const root = revisionRoot(pagePath);
    const loaded = new Map<string, Promise<LoadedFile | null>>();

    function load(path: string): void {
        if (loaded.has(path)) {
            return;
        }

        loaded.set(path, loadFile(path).then(async (blob) => {
            if (!isStylesheet(path, blob)) {
                return { blob };
            }

            const css = await blob.text();

            for (const reference of findStylesheetReferences(css)) {
                const file = resolveDesignPath(path, reference, root);

                if (file) {
                    load(file.path);
                }
            }

            return { blob, css };
        }, (error: unknown) => {
            console.warn(`The design file ${path} could not be loaded; the page shows without it.`, error);

            return null;
        }));
    }

    for (const reference of findPageReferences(html)) {
        const file = resolveDesignPath(pagePath, reference, root);

        if (file) {
            load(file.path);
        }
    }

    // Loading a stylesheet may start more loads.
    let count: number;

    do {
        count = loaded.size;
        await Promise.all(loaded.values());
    } while (loaded.size !== count);

    const results = new Map<string, LoadedFile | null>();

    for (const [path, promise] of loaded) {
        results.set(path, await promise);
    }

    const nonce = crypto.randomUUID();
    const files: TemplateDocumentFile[] = [];
    const indexes = new Map<string, number>();
    const placing = new Set<string>();

    // A file's index, its stylesheet's files placed first; `undefined` for a file not loaded or one already being placed.
    function place(path: string): number | undefined {
        const index = indexes.get(path);
        const file = results.get(path);

        if (index !== undefined || !file || placing.has(path)) {
            return index;
        }

        placing.add(path);

        const css = file.css === undefined ? undefined : replaceStylesheetReferences(file.css, (reference) => placeholderFor(path, reference));

        placing.delete(path);
        indexes.set(path, files.length);
        files.push(css === undefined ? { blob: file.blob } : { blob: file.blob, css });

        return files.length - 1;
    }

    function placeholderFor(from: string, reference: string): string | undefined {
        const file = resolveDesignPath(from, reference, root);

        if (!file) {
            return undefined;
        }

        const index = place(file.path);

        return index === undefined ? undefined : `gx-file:${nonce}/${index}${file.hash}`;
    }

    return { nonce, html: replacePageReferences(html, (reference) => placeholderFor(pagePath, reference)), files };
}
