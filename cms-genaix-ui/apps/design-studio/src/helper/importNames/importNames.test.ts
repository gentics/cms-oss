import { describe, expect, it } from 'vitest';

import { renameReferences, storedNames } from './importNames';

function stored(...names: string[]) {
    return [...storedNames(names).values()];
}

describe('storedNames', () => {
    it('keeps names of allowed characters', () => {
        expect(stored('index.html', 'css/main_v1.2-min.css')).toEqual(['index.html', 'css/main_v1.2-min.css']);
    });

    it('writes umlauts out, drops accents and replaces each run of other characters by a dash, in folders too', () => {
        expect(stored('Über uns.html', 'Bilder Öl/Größe (1).png', 'café & bar.css', 'Ærø.svg')).toEqual(['Ueber-uns.html', 'Bilder-Oel/Groesse-1.png', 'cafe-bar.css', 'Aero.svg']);
    });

    it('reads an umlaut written as a letter and a combining mark, as macOS does', () => {
        expect(stored('U\u0308ber.html')).toEqual(['Ueber.html']);
    });

    it('names a file "file" when nothing is left', () => {
        expect(stored('img/日本.png')).toEqual(['img/file.png']);
    });

    it('never names a folder only with dots, which would lead out of the set', () => {
        expect(stored('…/…/13/design.json', '../x.css', 'a/‥/y.css')).toEqual(['file/file/13/design.json', 'file/x.css', 'a/file/y.css']);
    });

    it('numbers a name another file has, and never renames the file that keeps its name', () => {
        expect(stored('ü.png', 'ue.png', 'a b.png', 'a  b.png')).toEqual(['ue-2.png', 'ue.png', 'a-b.png', 'a-b-2.png']);
    });
});

describe('renameReferences', () => {
    const names = storedNames(['Über uns.html', 'index.html', 'news/artikel.html', 'css/mein stil.css', 'Bilder Ü/Größe 1.png', 'img/logo.png']);

    it('changes the references to renamed files and nothing else in the page', () => {
        const page = `<!DOCTYPE html>
<HTML lang=de><head><LINK rel=stylesheet href='css/mein stil.css?v=1&amp;w=2'>
<style>body { background: url("Bilder%20%C3%9C/Gr%C3%B6%C3%9Fe%201.png") }</style></head>
<body><a href="&Uuml;ber uns.html#team">Über uns.html</a><a href="/Über uns.html">x</a><a href="https://example.com/Über uns.html">y</a>
<img alt='src="Über uns.html"' src="Bilder Ü/Größe 1.png" srcset="Bilder%20Ü/Größe%201.png 2x, img/logo.png 1x"><img src="img/logo.png" >
<p style="background: url('Bilder Ü/Größe 1.png')">a & b</p><script>load("Über uns.html")</script></body></HTML>
`;

        expect(renameReferences(page, 'index.html', names)).toBe(`<!DOCTYPE html>
<HTML lang=de><head><LINK rel=stylesheet href='css/mein-stil.css?v=1&amp;w=2'>
<style>body { background: url("Bilder-Ue/Groesse-1.png") }</style></head>
<body><a href="Ueber-uns.html#team">Über uns.html</a><a href="/Ueber-uns.html">x</a><a href="https://example.com/Über uns.html">y</a>
<img alt='src="Über uns.html"' src="Bilder-Ue/Groesse-1.png" srcset="Bilder-Ue/Groesse-1.png 2x, img/logo.png 1x"><img src="img/logo.png" >
<p style="background: url('Bilder-Ue/Groesse-1.png')">a & b</p><script>load("Über uns.html")</script></body></HTML>
`);
    });

    it('resolves a reference from the folder of the file it is in', () => {
        expect(renameReferences('<img src="../Bilder Ü/Größe 1.png">', 'news/artikel.html', names)).toBe('<img src="../Bilder-Ue/Groesse-1.png">');
        expect(renameReferences('a { background: url(../Bilder%20Ü/Größe%201.png) }', 'css/mein stil.css', names)).toBe('a { background: url(../Bilder-Ue/Groesse-1.png) }');
    });

    it('keeps the parameters of a link, also one that begins like an entity', () => {
        const pages = new Map([['kontakt.html', 'kontakt.de.html']]);

        expect(renameReferences('<a href="kontakt.html?a=1&param=2&amp;region=at">', 'index.html', pages)).toBe('<a href="kontakt.de.html?a=1&amp;param=2&amp;region=at">');
    });

    it('changes the references of forms, objects and images loaded later', () => {
        const files = new Map([['kontakt.html', 'kontakt.de.html'], ['a b.png', 'a-b.png']]);

        expect(renameReferences('<form action="kontakt.html"><button formaction="kontakt.html"></button></form><object data="a b.png"></object><img data-src="a b.png" data-srcset="a%20b.png 2x"><link imagesrcset="a%20b.png 1x">', 'index.html', files))
            .toBe('<form action="kontakt.de.html"><button formaction="kontakt.de.html"></button></form><object data="a-b.png"></object><img data-src="a-b.png" data-srcset="a-b.png 2x"><link imagesrcset="a-b.png 1x">');
    });

    it('finds an image in a srcset whose name has a comma', () => {
        expect(renameReferences('<img srcset="hero,w_800.png 800w, b.png 2x">', 'index.html', storedNames(['index.html', 'hero,w_800.png', 'b.png']))).toBe('<img srcset="hero-w_800.png 800w, b.png 2x">');
    });

    it('takes an umlaut in either Unicode form for the same', () => {
        expect(renameReferences('<img src="ü.png">', 'index.html', storedNames(['index.html', 'u\u0308.png']))).toBe('<img src="ue.png">');
    });

    it('leads to the file meant when two would have the same new name', () => {
        expect(renameReferences('<img src="ü.png"><img src="ue.png">', 'index.html', storedNames(['index.html', 'ü.png', 'ue.png']))).toBe('<img src="ue-2.png"><img src="ue.png">');
    });

    it('reads a path starting with / from the folder a ZIP was compressed in', () => {
        const zipped = storedNames(['Müller AG/index.html', 'Müller AG/img/mein logo.png']);

        expect(renameReferences('<img src="/img/mein logo.png"><img src="img/mein logo.png">', 'Müller AG/index.html', zipped)).toBe('<img src="/img/mein-logo.png"><img src="img/mein-logo.png">');
    });
});
