/** A file in a ZIP: its path in the archive and whether the browser could unpack it. */
export interface ZipEntry {
    name: string;
    /** Stored (method 0) or deflated (method 8), what `DecompressionStream('deflate-raw')` unpacks; others are not. */
    isSupported: boolean;
}

/** A blob that is not a ZIP this reader understands (no end record, a broken directory, ZIP64). */
export class ZipReadError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ZipReadError';
    }
}

const END_SIGNATURE = 0x06054b50;
const ENTRY_SIGNATURE = 0x02014b50;
const END_SIZE = 22;
const MAX_COMMENT = 0xffff;

/**
 * The files of the ZIP `blob`, folders left out, from its central directory alone: only the end of the archive and
 * the directory are read, never the files' contents, so a large archive is not loaded whole.
 */
export async function listZipEntries(blob: Blob): Promise<ZipEntry[]> {
    const tailStart = Math.max(0, blob.size - END_SIZE - MAX_COMMENT);
    const tail = new DataView(await blob.slice(tailStart).arrayBuffer());
    let end = tail.byteLength - END_SIZE;

    while (end >= 0 && tail.getUint32(end, true) !== END_SIGNATURE) {
        end--;
    }

    if (end < 0) {
        throw new ZipReadError('No end of central directory record');
    }

    const count = tail.getUint16(end + 10, true);
    const directorySize = tail.getUint32(end + 12, true);
    const directoryOffset = tail.getUint32(end + 16, true);

    if (count === 0xffff || directoryOffset === 0xffffffff || directoryOffset + directorySize > tailStart + end) {
        throw new ZipReadError('Unsupported or broken central directory');
    }

    const directory = new DataView(await blob.slice(directoryOffset, directoryOffset + directorySize).arrayBuffer());
    const decoder = new TextDecoder();
    const entries: ZipEntry[] = [];
    let position = 0;

    for (let i = 0; i < count; i++) {
        if (position + 46 > directory.byteLength || directory.getUint32(position, true) !== ENTRY_SIGNATURE) {
            throw new ZipReadError(`Broken central directory entry ${i}`);
        }

        const method = directory.getUint16(position + 10, true);
        const nameLength = directory.getUint16(position + 28, true);
        const next = position + 46 + nameLength + directory.getUint16(position + 30, true) + directory.getUint16(position + 32, true);

        if (next > directory.byteLength) {
            throw new ZipReadError(`Broken central directory entry ${i}`);
        }

        const name = decoder.decode(new Uint8Array(directory.buffer, position + 46, nameLength));

        if (!name.endsWith('/')) {
            entries.push({ name, isSupported: method === 0 || method === 8 });
        }

        position = next;
    }

    return entries;
}
