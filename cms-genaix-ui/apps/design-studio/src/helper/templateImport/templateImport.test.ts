import { afterEach, describe, expect, it, vi } from 'vitest';

import { listZipEntries, ZipReadError } from '@/helper/zipEntries/zipEntries';

import { fileTypes, readTemplateImport, zipRoot } from './templateImport';

vi.mock('@/helper/zipEntries/zipEntries', async (importOriginal) => ({
    ...await importOriginal<typeof import('@/helper/zipEntries/zipEntries')>(),
    listZipEntries: vi.fn(),
}));

function zipWith(...names: string[]) {
    vi.mocked(listZipEntries).mockResolvedValue(names.map((name) => ({ name, isSupported: !name.startsWith('packed/') })));

    return new File(['zip'], 'nordlicht-release.zip', { type: 'application/zip' });
}

describe('readTemplateImport', () => {
    afterEach(() => {
        vi.mocked(listZipEntries).mockReset();
    });

    it('sorts a ZIP into templates, shared resources and the rest', async () => {
        const file = zipWith('index.html', 'news/detail.HTM', 'css/main.css', 'js/app.mjs', 'img/logo.svg', 'fonts/a.woff2', 'README.md', 'data.json');

        expect(await readTemplateImport(file)).toEqual({
            file,
            fileName: 'nordlicht-release.zip',
            templates: ['index.html', 'news/detail.HTM'],
            shared: ['css/main.css', 'js/app.mjs', 'img/logo.svg', 'fonts/a.woff2'],
            unassignable: ['README.md', 'data.json'],
            unsupported: 0,
        });
    });

    it('leaves out hidden files, hidden folders and what macOS adds', async () => {
        const file = zipWith('index.html', '.DS_Store', 'css/.keep', '.git/config', '__MACOSX/._index.html');

        expect(await readTemplateImport(file)).toMatchObject({ templates: ['index.html'], shared: [], unassignable: [] });
    });

    it('counts the files it cannot unpack and lists them nowhere', async () => {
        const file = zipWith('index.html', 'packed/a.html', 'packed/b.css');

        expect(await readTemplateImport(file)).toMatchObject({ templates: ['index.html'], shared: [], unsupported: 2 });
    });

    it('takes one HTML file as one template, without reading it as a ZIP', async () => {
        const file = new File(['<html></html>'], 'Start.HTM');

        expect(await readTemplateImport(file)).toEqual({
            file, fileName: 'Start.HTM', templates: ['Start.HTM'], shared: [], unassignable: [], unsupported: 0,
        });
        expect(listZipEntries).not.toHaveBeenCalled();
    });

    it('refuses another file type', async () => {
        await expect(readTemplateImport(new File([''], 'styleguide.pdf'))).rejects.toMatchObject({ name: 'TemplateImportError', problem: 'type' });
    });

    it('refuses a ZIP it cannot read', async () => {
        vi.mocked(listZipEntries).mockRejectedValue(new ZipReadError('broken'));

        await expect(readTemplateImport(new File(['x'], 'broken.zip'))).rejects.toMatchObject({ name: 'TemplateImportError', problem: 'unreadable' });
    });

    it('refuses a ZIP without HTML', async () => {
        await expect(readTemplateImport(zipWith('css/main.css', '.hidden.html'))).rejects.toMatchObject({ name: 'TemplateImportError', problem: 'noHtml' });
    });
});

describe('fileTypes', () => {
    it('names each file type once, in lower case, in order', () => {
        expect(fileTypes(['a.css', 'b.CSS', 'c.js', 'd.png', 'e.min.js'])).toEqual(['css', 'js', 'png']);
    });
});

describe('zipRoot', () => {
    it('is the one folder all files lie in, as when a folder was compressed', () => {
        expect(zipRoot(['agentur/index.html', 'agentur/css/style.css', 'agentur/news/artikel.html'])).toBe('agentur/');
    });

    it('is empty when the files lie at the top or in different folders', () => {
        expect(zipRoot(['index.html', 'css/style.css'])).toBe('');
        expect(zipRoot(['site/index.html', 'assets/style.css'])).toBe('');
        expect(zipRoot(['Startseite.html'])).toBe('');
        expect(zipRoot([])).toBe('');
    });
});
