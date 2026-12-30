import { describe, expect, it, vi } from 'vitest';

import { buildTemplateDocument, findPageReferences, findStylesheetReferences, pageInAnyRevision, replacePageReferences, replaceStylesheetReferences, resolveDesignPath, revisionRoot } from './designPage';

const root = 'design/revisions/r0002-7f3a/';
const page = `${root}pages/home.de.html`;

describe('resolveDesignPath', () => {
    it('resolves a relative reference against the file it is made in', () => {
        expect(resolveDesignPath(page, '../assets/site.css', root)).toEqual({ path: `${root}assets/site.css`, hash: '' });
        expect(resolveDesignPath(page, './logo.svg', root)).toEqual({ path: `${root}pages/logo.svg`, hash: '' });
        expect(resolveDesignPath(`${root}assets/css/site.css`, '../../fonts/a.woff2', root)).toEqual({ path: `${root}fonts/a.woff2`, hash: '' });
    });

    it('drops the query, keeps the fragment apart and decodes escapes', () => {
        expect(resolveDesignPath(page, '../assets/icons.svg?v=3#arrow', root)).toEqual({ path: `${root}assets/icons.svg`, hash: '#arrow' });
        expect(resolveDesignPath(page, '../assets/my%20logo.png', root)).toEqual({ path: `${root}assets/my logo.png`, hash: '' });
    });

    it('names no file for URLs with a scheme, absolute paths, bare fragments, nothing, or paths outside the revision', () => {
        for (const reference of ['https://fonts.example/a.css', '//cdn.example/a.js', 'data:image/png;base64,AA', 'blob:x', 'mailto:a@b.c', '/static/a.css', '#top', '', '  ', '../../base/a.css', '../../../../../x', '..']) {
            expect(resolveDesignPath(page, reference, root)).toBeNull();
        }
    });
});

describe('pageInAnyRevision', () => {
    it('names a page file in whatever revision, and leaves a path outside the revisions as it is', () => {
        expect(pageInAnyRevision('branches/12/design/revisions/r0003-cccc/variants/imported/pages/home.de.html')).toBe('branches/12/design/revisions/*/variants/imported/pages/home.de.html');
        expect(pageInAnyRevision('design/revisions/r0002-aaaa/pages/home.html')).toBe('design/revisions/*/pages/home.html');
        expect(pageInAnyRevision('pages/home.html')).toBe('pages/home.html');
    });
});

describe('revisionRoot', () => {
    it('is the revision\'s directory of a page file, else the page\'s directory', () => {
        expect(revisionRoot(page)).toBe(root);
        expect(revisionRoot(`branches/12/${page}`)).toBe(`branches/12/${root}`);
        expect(revisionRoot('design/base/pages/home.html')).toBe('design/base/pages/');
    });
});

describe('findStylesheetReferences', () => {
    it('finds each url() and then each @import "…" reference as written, nothing else', () => {
        const css = '@import "base.css"; @import url(\'print.css\') print; body { background: url(bg.png) } .a { color: red }';

        expect(findStylesheetReferences(css)).toEqual(['print.css', 'bg.png', 'base.css']);
        expect(findStylesheetReferences('body { color: red }')).toEqual([]);
    });
});

describe('replaceStylesheetReferences', () => {
    it('passes url() and @import references through the replace function, quotes kept, others left as they are', () => {
        const css = '@import "base.css"; @import url(\'print.css\') print; body { background: url(bg.png) } .a { background: url( "keep.png" ) }';

        expect(replaceStylesheetReferences(css, (reference) => reference === 'keep.png' ? undefined : `X-${reference}`))
            .toBe('@import "X-base.css"; @import url(\'X-print.css\') print; body { background: url(X-bg.png) } .a { background: url( "keep.png" ) }');
    });
});

describe('findPageReferences', () => {
    it('finds the references to files as written, repeats kept, not links to other pages', () => {
        const html = `<!DOCTYPE html><html><head><link rel="stylesheet" href="../assets/site.css"><script src="../assets/app.js"></script>
<style>.hero { background: url(../assets/bg.jpg) }</style></head>
<body><a href="kontakt.de.html">Kontakt</a><img src="../assets/a.png" srcset="../assets/a.png 1x, ../assets/a@2x.png 2x">
<video src="../assets/v.mp4" poster="../assets/p.jpg"></video><div style="background: url('../assets/d.png')"></div>
<svg><use href="../assets/icons.svg#arrow"></use></svg></body></html>`;

        expect(findPageReferences(html).sort()).toEqual(['../assets/a.png', '../assets/a.png', '../assets/a@2x.png', '../assets/app.js', '../assets/bg.jpg', '../assets/d.png', '../assets/icons.svg#arrow', '../assets/p.jpg', '../assets/site.css', '../assets/v.mp4']);
        expect(findPageReferences('<p>Hallo</p>')).toEqual([]);
    });
});

describe('replacePageReferences', () => {
    it('passes the references to files through the replace function, not links to other pages', () => {
        const html = `<!DOCTYPE html><html><head><link rel="stylesheet" href="../assets/site.css"><script src="../assets/app.js"></script>
<style>.hero { background: url(../assets/bg.jpg) }</style></head>
<body><a href="kontakt.de.html">Kontakt</a><img src="../assets/a.png" srcset="../assets/a.png 1x, ../assets/a@2x.png 2x">
<video src="../assets/v.mp4" poster="../assets/p.jpg"></video><div style="background: url('../assets/d.png')"></div>
<svg><use href="../assets/icons.svg#arrow"></use></svg></body></html>`;
        const seen: string[] = [];
        const rewritten = replacePageReferences(html, (reference) => {
            seen.push(reference);

            return `X(${reference})`;
        });

        expect(seen.sort()).toEqual(['../assets/a.png', '../assets/a.png', '../assets/a@2x.png', '../assets/app.js', '../assets/bg.jpg', '../assets/d.png', '../assets/icons.svg#arrow', '../assets/p.jpg', '../assets/site.css', '../assets/v.mp4']);
        expect(rewritten.startsWith('<!DOCTYPE html>\n<html>')).toBe(true);
        expect(rewritten).toContain('<link rel="stylesheet" href="X(../assets/site.css)">');
        expect(rewritten).toContain('srcset="X(../assets/a.png) 1x, X(../assets/a@2x.png) 2x"');
        expect(rewritten).toContain('<a href="kontakt.de.html">');
        expect(rewritten).toContain('background: url(\'X(../assets/d.png)\')');
        expect(rewritten).toContain('.hero { background: url(X(../assets/bg.jpg)) }');
        expect(rewritten).toContain('<use href="X(../assets/icons.svg#arrow)">');
    });

    it('leaves a page without a doctype without one', () => {
        expect(replacePageReferences('<p>Hallo</p>', () => undefined)).toBe('<html><head></head><body><p>Hallo</p></body></html>');
    });
});

describe('buildTemplateDocument', () => {
    function files(entries: Record<string, Blob>) {
        return vi.fn(async (path: string) => {
            const blob = entries[path];

            if (!blob) {
                throw new Error(`404 ${path}`);
            }

            return blob;
        });
    }

    it('loads the page\'s files and its stylesheets\' files, each once, those first, and puts placeholders in their place', async () => {
        const css = new Blob(['body { background: url(bg.png) } @import "more.css";'], { type: 'text/css' });
        const more = new Blob(['h1 { background: url(bg.png#x) }'], { type: 'text/css' });
        const png = new Blob(['png'], { type: 'image/png' });
        const loadFile = files({ [`${root}assets/site.css`]: css, [`${root}assets/more.css`]: more, [`${root}assets/bg.png`]: png });
        const html = '<!DOCTYPE html><html><head><link rel="stylesheet" href="../assets/site.css"><link rel="stylesheet" href="https://fonts.example/a.css"></head><body><img src="../assets/bg.png"></body></html>';

        const document = await buildTemplateDocument(html, page, loadFile);
        const id = (n: number) => `gx-file:${document.nonce}/${n}`;

        expect(loadFile).toHaveBeenCalledTimes(3);
        expect(document.files.map((file) => file.css ?? file.blob.type)).toEqual([
            'image/png',
            `h1 { background: url(${id(0)}#x) }`,
            `body { background: url(${id(0)}) } @import "${id(1)}";`,
        ]);
        expect(document.files[0]!.blob).toBe(png);
        expect(document.html).toContain(`<link rel="stylesheet" href="${id(2)}">`);
        expect(document.html).toContain('<link rel="stylesheet" href="https://fonts.example/a.css">');
        expect(document.html).toContain(`<img src="${id(0)}">`);
    });

    it('keeps the reference to a file that cannot be loaded, and to one that closes a loop of imports', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const a = new Blob(['@import "b.css";'], { type: 'text/css' });
        const b = new Blob(['@import "a.css";'], { type: 'text/css' });
        const loadFile = files({ [`${root}assets/a.css`]: a, [`${root}assets/b.css`]: b });

        const document = await buildTemplateDocument('<link rel="stylesheet" href="../assets/a.css"><img src="../assets/missing.png">', page, loadFile);

        expect(document.html).toContain('<img src="../assets/missing.png">');
        expect(document.files.map((file) => file.css)).toEqual(['@import "a.css";', `@import "gx-file:${document.nonce}/0";`]);
        expect(document.html).toContain(`href="gx-file:${document.nonce}/1"`);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining(`${root}assets/missing.png`), expect.any(Error));
        warn.mockRestore();
    });
});
