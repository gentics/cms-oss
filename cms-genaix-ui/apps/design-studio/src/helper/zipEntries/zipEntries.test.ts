import { describe, expect, it } from 'vitest';

import { listZipEntries, ZipReadError } from './zipEntries';

const encoder = new TextEncoder();

// A ZIP with empty files: a local header per file, then the central directory and its end record.
function zip(files: { name: string; method?: number }[], comment = ''): Blob {
    const locals: Uint8Array[] = [];
    const directory: Uint8Array[] = [];
    let offset = 0;

    for (const { name, method = 0 } of files) {
        const nameBytes = encoder.encode(name);
        const local = new Uint8Array(30 + nameBytes.length);
        const localView = new DataView(local.buffer);

        localView.setUint32(0, 0x04034b50, true);
        localView.setUint16(8, method, true);
        localView.setUint16(26, nameBytes.length, true);
        local.set(nameBytes, 30);

        const entry = new Uint8Array(46 + nameBytes.length);
        const entryView = new DataView(entry.buffer);

        entryView.setUint32(0, 0x02014b50, true);
        entryView.setUint16(10, method, true);
        entryView.setUint16(28, nameBytes.length, true);
        entryView.setUint32(42, offset, true);
        entry.set(nameBytes, 46);

        locals.push(local);
        directory.push(entry);
        offset += local.length;
    }

    const directorySize = directory.reduce((size, entry) => size + entry.length, 0);
    const commentBytes = encoder.encode(comment);
    const end = new Uint8Array(22 + commentBytes.length);
    const endView = new DataView(end.buffer);

    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(8, files.length, true);
    endView.setUint16(10, files.length, true);
    endView.setUint32(12, directorySize, true);
    endView.setUint32(16, offset, true);
    endView.setUint16(20, commentBytes.length, true);
    end.set(commentBytes, 22);

    return new Blob([...locals, ...directory, end].map((part) => part.slice().buffer));
}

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
