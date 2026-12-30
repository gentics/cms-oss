import { listZipEntries } from '@/helper/zipEntries/zipEntries';

/** What a chosen file holds for a template set import, read in the browser only (Design Studio mockup, `stepImport`). */
export interface TemplateImport {
    /** The chosen file itself: an HTML file is stored as the new set's first revision (`importTemplateSet`). */
    file: File;
    fileName: string;
    /** The HTML files, the templates of the set. At least one. */
    templates: string[];
    /** Stylesheets, scripts, images and fonts the templates share. */
    shared: string[];
    /** Every other file. */
    unassignable: string[];
    /** Files of the ZIP the browser cannot unpack (another method, or password-protected), left out of the lists above. */
    unsupported: number;
}

/**
 * Why a file cannot be imported: not a ZIP or HTML file, not readable as a ZIP, no HTML in it, or file or folder names
 * with characters not allowed (`ALLOWED_NAME`).
 */
export type TemplateImportProblem = 'type' | 'unreadable' | 'noHtml' | 'names';

export class TemplateImportError extends Error {
    readonly problem: TemplateImportProblem;
    /** For `names`: the files whose path is not allowed, below the ZIP's shared folder (`zipRoot`). */
    readonly names: readonly string[];

    constructor(problem: TemplateImportProblem, names: readonly string[] = []) {
        super(`Template import: ${problem}`);
        this.name = 'TemplateImportError';
        this.problem = problem;
        this.names = names;
    }
}

/**
 * The largest file an import takes, in bytes, until `GET /me` has answered with `capabilities.upload_max_bytes`, which
 * then counts: 25 MB, the default of `Capabilities.upload_max_bytes` (`openapi.yaml`) and the mockup's `UPLOAD_MAX`.
 */
export const TEMPLATE_IMPORT_MAX_BYTES = 26_214_400;

/** What the file picker offers: the file types `readTemplateImport` takes. */
export const TEMPLATE_IMPORT_ACCEPT = '.zip,.html,.htm,application/zip,text/html';

const HTML = /\.html?$/i;
const SHARED = /\.(css|m?js|png|jpe?g|gif|svg|webp|avif|woff2?|ttf|otf)$/i;
// A file in a hidden folder or a hidden file, and what macOS adds to a ZIP (`__MACOSX/`).
const IGNORED = /(^|\/)(__MACOSX\/|\.)/;
// A file or folder name GenAIx's design file tools take (`mcp-tools.json`, `write_design_files`). Others are refused, not
// renamed, as an import is stored byte-identical (`12-design-studio-files.md` §2) and a new name would break the
// references to it (user decision 2026-12-17).
const ALLOWED_NAME = /^[A-Za-z0-9._-]+$/;

/**
 * The folder every one of the files `names` lies in, e.g. `agentur/` for a ZIP made by compressing that folder, or `''`
 * when they do not share one. The files below it are the import's top level (`importTemplateSet`).
 */
export function zipRoot(names: readonly string[]): string {
    const firstName = names[0];

    // No files: no shared folder.
    if (firstName === undefined) {
        return '';
    }

    const slashAt = firstName.indexOf('/');

    // The first file lies at the top (no "/"), or its path starts with "/": no shared folder.
    if (slashAt <= 0) {
        return '';
    }

    // Its first folder, the slash included, e.g. "agentur/" of "agentur/index.html".
    const folder = firstName.slice(0, slashAt + 1);

    return names.every((name) => name.startsWith(folder)) ? folder : '';
}

/**
 * Reads `file` (one HTML file, or a ZIP of templates and their resources) and sorts its files. A ZIP is read only as
 * far as its directory (`listZipEntries`). Throws a `TemplateImportError` naming the problem. The name of the ZIP and of
 * the folder all its files share may have any characters, as neither is stored in a path.
 */
export async function readTemplateImport(file: File): Promise<TemplateImport> {
    if (HTML.test(file.name)) {
        refuseNames([file.name]);

        return { file, fileName: file.name, templates: [file.name], shared: [], unassignable: [], unsupported: 0 };
    }

    if (!/\.zip$/i.test(file.name)) {
        throw new TemplateImportError('type');
    }

    let entries;

    try {
        entries = await listZipEntries(file);
    } catch {
        throw new TemplateImportError('unreadable');
    }

    const files = entries.filter((entry) => !IGNORED.test(entry.name));
    const supported = files.filter((entry) => entry.isSupported).map((entry) => entry.name);
    const templates = supported.filter((name) => HTML.test(name));

    if (templates.length === 0) {
        throw new TemplateImportError('noHtml');
    }

    const root = zipRoot(supported);

    refuseNames(supported.map((name) => name.slice(root.length)));

    return {
        file,
        fileName: file.name,
        templates,
        shared: supported.filter((name) => SHARED.test(name)),
        unassignable: supported.filter((name) => !HTML.test(name) && !SHARED.test(name)),
        unsupported: files.length - supported.length,
    };
}

// Throws a `TemplateImportError` if a file or folder name in the paths `names` is not allowed (`ALLOWED_NAME`).
function refuseNames(names: readonly string[]): void {
    const refused = names.filter((name) => !name.split('/').every((part) => ALLOWED_NAME.test(part)));

    if (refused.length > 0) {
        throw new TemplateImportError('names', refused);
    }
}

/** The file types among `names`, lower case, each once, in order: `css, js, png`. */
export function fileTypes(names: string[]): string[] {
    return [...new Set(names.map((name) => name.slice(name.lastIndexOf('.') + 1).toLowerCase()))];
}
