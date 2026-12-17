/** A file in a ZIP: its path in the archive and whether the browser could unpack it. */
export interface ZipEntry {
    name: string;
    /**
     * Stored (method 0) or deflated (method 8), what `DecompressionStream('deflate-raw')` unpacks, and not encrypted (a
     * password-protected file); others are not.
     */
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
const LOCAL_SIGNATURE = 0x04034b50;
const END_SIZE = 22;
const LOCAL_SIZE = 30;
const MAX_COMMENT = 0xffff;

// A file as the central directory describes it: how it is packed, whether it is encrypted, its packed size, and where
// its local header starts.
interface DirectoryEntry {
    name: string;
    method: number;
    isEncrypted: boolean;
    compressedSize: number;
    localOffset: number;
}

/**
 * The files of the ZIP `blob`, folders left out, from its central directory alone: only the end of the archive and
 * the directory are read, never the files' contents, so a large archive is not loaded whole.
 */
export async function listZipEntries(blob: Blob): Promise<ZipEntry[]> {
    const entries = await readDirectory(blob);

    return entries.map((entry) => ({ name: entry.name, isSupported: canUnpack(entry) }));
}

// Whether the browser can unpack the file: stored or deflated, and not encrypted.
function canUnpack(entry: DirectoryEntry): boolean {
    return (entry.method === 0 || entry.method === 8) && !entry.isEncrypted;
}

/**
 * The contents of the files `names` of the ZIP `blob` (paths as `listZipEntries` gives them), by name: a stored file
 * as it is, a deflated one unpacked (`DecompressionStream('deflate-raw')`). Only the directory and these files are
 * read. Throws a `ZipReadError` for a name the ZIP does not have, one it cannot unpack (`isSupported: false`) or a
 * broken local header.
 */
export async function readZipFiles(blob: Blob, names: readonly string[]): Promise<Map<string, Blob>> {
    const entries = new Map((await readDirectory(blob)).map((entry) => [entry.name, entry]));
    const files = await Promise.all(names.map(async (name): Promise<[string, Blob]> => {
        const entry = entries.get(name);

        if (!entry || !canUnpack(entry)) {
            throw new ZipReadError(`Cannot unpack ${name}`);
        }

        const header = new DataView(await blob.slice(entry.localOffset, entry.localOffset + LOCAL_SIZE).arrayBuffer());

        if (header.byteLength < LOCAL_SIZE || header.getUint32(0, true) !== LOCAL_SIGNATURE) {
            throw new ZipReadError(`Broken local header of ${name}`);
        }

        // The local header's own name and extra field lengths, which may differ from the directory's.
        const start = entry.localOffset + LOCAL_SIZE + header.getUint16(26, true) + header.getUint16(28, true);
        const packed = await blob.slice(start, start + entry.compressedSize).arrayBuffer();

        if (entry.method === 0) {
            return [name, new Blob([packed])];
        }

        const unpacked = new Response(packed).body!.pipeThrough(new DecompressionStream('deflate-raw'));

        return [name, new Blob([await new Response(unpacked).arrayBuffer()])];
    }));

    return new Map(files);
}

// Every entry of the central directory of the ZIP `blob`, folders left out.
async function readDirectory(blob: Blob): Promise<DirectoryEntry[]> {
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
    const entries: DirectoryEntry[] = [];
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
            // Bit 0 of the general purpose bit flag: the file is encrypted.
            entries.push({ name, method, isEncrypted: (directory.getUint16(position + 8, true) & 1) === 1, compressedSize: directory.getUint32(position + 20, true), localOffset: directory.getUint32(position + 42, true) });
        }

        position = next;
    }

    return entries;
}
