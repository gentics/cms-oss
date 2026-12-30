import { describe, expect, it } from 'vitest';

import { deflate, zip } from '@/test/zip';

import { listZipEntries, readZipFiles, ZipReadError } from './zipEntries';

describe('listZipEntries', () => {
    it('lists the files with their paths, folders left out', async () => {
        const entries = await listZipEntries(zip([{ name: 'site/' }, { name: 'site/index.html', method: 8 }, { name: 'site/css/main.css' }, { name: 'Über uns.html' }]));

        expect(entries).toEqual([
            { name: 'site/index.html', isSupported: true },
            { name: 'site/css/main.css', isSupported: true },
            { name: 'Über uns.html', isSupported: true },
        ]);
    });

    it('marks files packed with another method than stored or deflate as unsupported', async () => {
        expect(await listZipEntries(zip([{ name: 'a.html', method: 12 }, { name: 'b.html', method: 8 }]))).toEqual([
            { name: 'a.html', isSupported: false },
            { name: 'b.html', isSupported: true },
        ]);
    });

    it('marks a password-protected file as unsupported, stored or deflated', async () => {
        expect(await listZipEntries(zip([{ name: 'secret.html', flags: 1 }, { name: 'secret.css', method: 8, flags: 1 }, { name: 'open.html', flags: 8 }]))).toEqual([
            { name: 'secret.html', isSupported: false },
            { name: 'secret.css', isSupported: false },
            { name: 'open.html', isSupported: true },
        ]);
    });

    it('finds the end record behind an archive comment', async () => {
        expect(await listZipEntries(zip([{ name: 'index.html' }], 'exported by a tool'))).toEqual([{ name: 'index.html', isSupported: true }]);
    });

    it('reads an empty archive as no files', async () => {
        expect(await listZipEntries(zip([]))).toEqual([]);
    });

    it('rejects what is no ZIP', async () => {
        await expect(listZipEntries(new Blob(['<html></html>']))).rejects.toThrow(ZipReadError);
        await expect(listZipEntries(new Blob([]))).rejects.toThrow(ZipReadError);
    });

    it('rejects a ZIP whose directory is cut off', async () => {
        const bytes = new Uint8Array(await zip([{ name: 'index.html' }]).arrayBuffer());
        const view = new DataView(bytes.buffer);

        // The end record now claims a directory larger than the archive holds before it.
        view.setUint32(bytes.length - 22 + 12, 5000, true);

        await expect(listZipEntries(new Blob([bytes]))).rejects.toThrow(ZipReadError);
    });
});

describe('readZipFiles', () => {
    it('reads stored and deflated files byte for byte, only those asked for', async () => {
        const page = '<!DOCTYPE html><html lang="de"><body>Grüße aus der Agentur</body></html>';
        const css = 'body { background: url(../img/bg.jpg) }';
        const archive = zip([
            { name: 'agentur/index.html', method: 8, data: await deflate(page) },
            { name: 'agentur/css/style.css', data: css },
            { name: 'agentur/img/logo.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255]) },
        ]);

        const files = await readZipFiles(archive, ['agentur/index.html', 'agentur/img/logo.png']);

        expect([...files.keys()]).toEqual(['agentur/index.html', 'agentur/img/logo.png']);
        expect(await files.get('agentur/index.html')!.text()).toBe(page);
        expect(new Uint8Array(await files.get('agentur/img/logo.png')!.arrayBuffer())).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255]));
        expect(await (await readZipFiles(archive, ['agentur/css/style.css'])).get('agentur/css/style.css')!.text()).toBe(css);
    });

    it('rejects a name the ZIP does not have, and a file packed another way', async () => {
        const archive = zip([{ name: 'index.html', data: 'x' }, { name: 'packed.html', method: 12, data: 'x' }]);

        await expect(readZipFiles(archive, ['missing.html'])).rejects.toThrow(ZipReadError);
        await expect(readZipFiles(archive, ['packed.html'])).rejects.toThrow(ZipReadError);
    });

    it('rejects a password-protected file instead of returning its encrypted bytes', async () => {
        await expect(readZipFiles(zip([{ name: 'secret.html', data: 'encrypted bytes', flags: 1 }]), ['secret.html'])).rejects.toThrow(ZipReadError);
    });
});
