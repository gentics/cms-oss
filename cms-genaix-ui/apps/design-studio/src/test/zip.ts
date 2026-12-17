const encoder = new TextEncoder();

/** A file of a test ZIP: its path, how it is packed (0 stored, 8 deflated) and its bytes as packed (`data`). */
export interface ZipTestFile {
    name: string;
    method?: number;
    /** The file's bytes as they lie in the ZIP: for a deflated file already packed (`CompressionStream('deflate-raw')`). */
    data?: Uint8Array | string;
    /** The general purpose bit flag: bit 0 marks an encrypted file. */
    flags?: number;
}

/**
 * A ZIP of `files`: a local header and the bytes per file, then the central directory and its end record with the
 * archive `comment`. Checksums and unpacked sizes are left 0: the Studio's reader does not use them.
 */
export function zip(files: ZipTestFile[], comment = ''): Blob {
    const locals: Uint8Array[] = [];
    const directory: Uint8Array[] = [];
    let offset = 0;

    for (const { name, method = 0, data = '', flags = 0 } of files) {
        const nameBytes = encoder.encode(name);
        const bytes = typeof data === 'string' ? encoder.encode(data) : data;
        const local = new Uint8Array(30 + nameBytes.length + bytes.length);
        const localView = new DataView(local.buffer);

        localView.setUint32(0, 0x04034b50, true);
        localView.setUint16(6, flags, true);
        localView.setUint16(8, method, true);
        localView.setUint32(18, bytes.length, true);
        localView.setUint16(26, nameBytes.length, true);
        local.set(nameBytes, 30);
        local.set(bytes, 30 + nameBytes.length);

        const entry = new Uint8Array(46 + nameBytes.length);
        const entryView = new DataView(entry.buffer);

        entryView.setUint32(0, 0x02014b50, true);
        entryView.setUint16(8, flags, true);
        entryView.setUint16(10, method, true);
        entryView.setUint32(20, bytes.length, true);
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

/** `text` packed as a ZIP's deflated file data (`CompressionStream('deflate-raw')`). */
export async function deflate(text: string): Promise<Uint8Array> {
    const packed = new Response(encoder.encode(text)).body!.pipeThrough(new CompressionStream('deflate-raw'));

    return new Uint8Array(await new Response(packed).arrayBuffer());
}
