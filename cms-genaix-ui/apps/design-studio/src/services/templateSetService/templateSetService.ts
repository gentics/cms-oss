import i18n from '@shared/i18n';
import type { DesignMapping } from '@shared/services/apiService/genaix/types';
import { type CmsBranch, type CmsPackageStorage, createCmsBranch, deleteCmsBranch, deleteCmsPackageFile, listCmsBranches, listCmsPackageFiles, loadCmsPackageFile, loadCmsPackageFileBlob, uploadCmsPackageFiles } from '@shared/services/cmsApiService/cmsApiService';
import { HttpError } from '@shared/services/httpService/httpService';

import { resolveDesignPath } from '@/helper/designPage/designPage';
import { renameReferences, storedNames } from '@/helper/importNames/importNames';
import { type TemplateImport, zipRoot } from '@/helper/templateImport/templateImport';
import { readZipFiles } from '@/helper/zipEntries/zipEntries';

/**
 * Where a template set stands: the status of its current revision (`openapi.yaml`, `DesignRevisionPart.status`).
 * `draft` until the render check passes, `verified` after it, `approved` when the plan is released, `promoted` when
 * the promotion plan has written it to the live node.
 */
export type TemplateSetStatus = 'draft' | 'verified' | 'approved' | 'promoted';

const STATUSES: readonly string[] = ['draft', 'verified', 'approved', 'promoted'];

/** A template set of the Design Studio, as far as its overview needs it. */
export interface TemplateSet {
    /** The id of the CMS branch the set is worked on in: its directory under `BRANCHES_DIR`. */
    id: string;
    /** The set's name (`name` in its `design.json`), else its design target's id, e.g. `umdasch-2026-11`. */
    name: string;
    status: TemplateSetStatus;
    /** How many versions (revisions) the set has, all deleted with it. */
    versionCount: number;
    /** How many page files its current revision has: one per page and language. */
    pageCount: number;
    /** When the set last changed: when its current revision was written. */
    updatedAt: Date;
    /** The CMS node the set's templates are made for (`node_id` in its `design.json`); `null` for a set without one. */
    nodeId: number | null;
}

/** A template set as its working area needs it (`fetchTemplateSet`): the set, and its current revision. */
export interface OpenTemplateSet extends TemplateSet {
    /** The id of the current revision, e.g. `r0002-7f3a`; `null` before the first. */
    currentRevision: string | null;
    /**
     * The version of the current revision: the sequence number of its id, `4` for `r0004-7f3a` ("a sequence number
     * and four random hex digits", `12-design-studio-files.md` §2); `null` without a revision or such a number.
     */
    revision: number | null;
}

/**
 * A design target's `design.json` (`12-design-studio-files.md` §2): its current revision and an index of all of
 * them. The only design file that changes. A set the Design Studio imported starts without a revision, with the node
 * chosen on the overview as `node_id` and no `source_node_id` (`null`, user decision 2026-12-16), and adds the members after `revisions`, which the contract does
 * not have.
 */
export interface DesignFile {
    /** For an imported set its branch's id. */
    target_id: string;
    /** The live node an approved design is promoted to. */
    source_node_id: number | null;
    /** The node GenAIx writes to while designing. */
    node_id: number | null;
    /** The original package as it was when the target was created, e.g. `base/`. */
    base: string | null;
    /** The id of the current revision, e.g. `r0004-7f3a`; `null` before the first. */
    current_revision: string | null;
    revisions: DesignRevisionEntry[];
    /** The CMS branch the set is worked on in. */
    branch_id?: number;
    branch_name?: string;
    /** The set's name, as given at its import. */
    name?: string;
    /** How many HTML templates the import held. */
    file_count?: number;
    /** What was imported: a ZIP or one HTML file. */
    import_type?: 'zip' | 'html';
    /** When the set was created, ISO 8601: its last change while it has no revision. */
    created_at?: string;
}

/** A revision in the index of `design.json`. */
export interface DesignRevisionEntry {
    id: string;
    /** The revision it started from; `null` for the first (assumed: the contract shows only a later revision). */
    previous: string | null;
    status: TemplateSetStatus;
    /** Who wrote it, e.g. `genaix`. */
    by: string;
    /** When it was written, ISO 8601. */
    at: string;
}

/**
 * A revision's own `revision.json`, written once with its directory (`revisions/<id>/revision.json`): "id,
 * previous revision, writer, time" (`12-design-studio-files.md` §2). The contract gives no JSON for it; the field
 * names are those of its entry in `design.json` (ASSUMED until the contract shows the file).
 */
export interface DesignRevisionFile {
    id: string;
    previous: string | null;
    by: string;
    at: string;
}

/** The devtools package that holds every template set, each in its own CMS branch's directory (`BRANCHES_DIR`). */
const DESIGN_PACKAGE = 'design-studio';

/** The package storage of the design files: `files-private`, which no URL serves (`10-design-studio.md` §5, G1). */
const DESIGN_STORAGE: CmsPackageStorage = 'files-private';

/**
 * The directory of `DESIGN_STORAGE` with one directory per template set, named by the id of the CMS branch the set is
 * worked on in, so that working on it changes nothing in the production branch. Unlike `12-design-studio-files.md` §2
 * (one package per design target), all sets share `DESIGN_PACKAGE` (user decision 2026-12-15).
 */
const BRANCHES_DIR = 'branches';

// The design directory of the set of the branch `branchId`: `design/` of `12-design-studio-files.md` §2.
function designDir(branchId: string): string {
    return `${BRANCHES_DIR}/${branchId}/design`;
}

// Where the set's `design.json` lies in `DESIGN_STORAGE`.
function designFile(branchId: string): string {
    return `${designDir(branchId)}/design.json`;
}

/**
 * The template sets, last changed first: every directory under `BRANCHES_DIR` of `DESIGN_PACKAGE` with a `design.json`
 * whose CMS branch exists (`listCmsBranches`) is a set, its pages counted in its current revision. A deleted set's
 * directory stays behind, empty, as the CMS deletes no directories; its branch is gone, so it is skipped without a
 * request. Branch ids are not reused (user, 2026-12-16), so such a directory never comes back to life. The directories
 * are read at the same time. A directory without a `design.json` is no set; a `design.json` this cannot read is left
 * out with a warning, so it does not hide the other sets. A missing package or `branches` directory means no sets;
 * every other failure is thrown.
 */
export async function fetchTemplateSets(signal?: AbortSignal): Promise<TemplateSet[]> {
    const [entries, cmsBranches] = await Promise.all([
        listCmsPackageFiles(DESIGN_PACKAGE, DESIGN_STORAGE, BRANCHES_DIR, signal),
        listCmsBranches(signal),
    ]);
    const branchIds = new Set(cmsBranches.map((branch) => String(branch.id)));
    const branches = entries.filter((entry) => entry.directory && branchIds.has(entry.name));
    const sets = await Promise.all(branches.map(({ name }) => readSet(name, signal)));
    const listed = sets
        .filter((read) => read !== null)
        .map((read) => read.set)
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

    return listed;
}

/**
 * The template set of the branch `branchId`, with its current revision, or `null` if there is no such set: its
 * directory has no `design.json`, or one that cannot be read (with a warning, as in `fetchTemplateSets`). Every other
 * failure is thrown.
 */
export async function fetchTemplateSet(branchId: string, signal?: AbortSignal): Promise<OpenTemplateSet | null> {
    const read = await readSet(branchId, signal);

    if (!read) {
        return null;
    }

    const sequence = read.currentRevision === null ? null : /^r(\d+)-/.exec(read.currentRevision);

    return { ...read.set, currentRevision: read.currentRevision, revision: sequence ? Number(sequence[1]) : null };
}

// The set of the branch `branchId` and the id of its current revision, or `null` if its directory has no `design.json`
// or one `readDesign` refuses. Its page count is the number of page files in `revisions/<current>/pages/` (`PAGE_FILE`):
// one per page and language (`home.de.html`), as `fetchSetTemplates` lists them; none without a revision. Other files
// there, such as those an imported ZIP has beside its pages, are not counted.
async function readSet(branchId: string, signal?: AbortSignal): Promise<{ set: TemplateSet; currentRevision: string | null } | null> {
    let text: string;

    try {
        text = await loadCmsPackageFile(DESIGN_PACKAGE, DESIGN_STORAGE, designFile(branchId), signal);
    } catch (error) {
        if (error instanceof HttpError && error.status === 404) {
            return null;
        }

        throw error;
    }

    const design = readDesign(branchId, text);

    if (!design) {
        return null;
    }

    if (design.currentRevision === null) {
        return { set: { ...design.set, pageCount: 0 }, currentRevision: null };
    }

    const pages = await listCmsPackageFiles(DESIGN_PACKAGE, DESIGN_STORAGE, `${designDir(branchId)}/revisions/${design.currentRevision}/pages`, signal);

    return { set: { ...design.set, pageCount: pages.filter((entry) => !entry.directory && PAGE_FILE.test(entry.name)).length }, currentRevision: design.currentRevision };
}

// What the `design.json` `text` of the branch `branchId` says about its set, or `null` (with a warning) if it is not
// JSON or lacks what the overview needs: `target_id`, and the current revision with its `status` and `at`, or, with no
// revision yet (`current_revision: null`), `created_at`; such a set is a draft. Its name is `name`, else `target_id`;
// its node is `node_id` if that is a number.
// The text is not trusted to be a `DesignFile`, so only these members are read, each checked.
function readDesign(branchId: string, text: string): { set: Omit<TemplateSet, 'pageCount'>; currentRevision: string | null } | null {
    const path = `${DESIGN_PACKAGE}/${designFile(branchId)}`;
    let design: unknown;

    try {
        design = JSON.parse(text);
    } catch {
        console.warn(`Design Studio: ${path} is not JSON; the set is left out.`);

        return null;
    }

    const { target_id: targetId, node_id: nodeIdValue, current_revision: currentId, revisions, name, created_at: createdAt } = (design ?? {}) as {
        target_id?: unknown;
        node_id?: unknown;
        current_revision?: unknown;
        revisions?: unknown;
        name?: unknown;
        created_at?: unknown;
    };

    if (typeof targetId !== 'string') {
        console.warn(`Design Studio: ${path} has no target_id; the set is left out.`);

        return null;
    }

    const setName = typeof name === 'string' && name.trim() ? name : targetId;
    const nodeId = typeof nodeIdValue === 'number' ? nodeIdValue : null;

    if (currentId === null) {
        const created = typeof createdAt === 'string' ? new Date(createdAt) : null;

        if (!created || Number.isNaN(created.getTime())) {
            console.warn(`Design Studio: ${path} has no revision and no valid created_at; the set is left out.`);

            return null;
        }

        return {
            set: { id: branchId, name: setName, status: 'draft', versionCount: Array.isArray(revisions) ? revisions.length : 0, updatedAt: created, nodeId },
            currentRevision: null,
        };
    }

    const current = Array.isArray(revisions) && typeof currentId === 'string'
        ? (revisions as { id?: unknown; status?: unknown; at?: unknown }[]).find((revision) => revision?.id === currentId)
        : undefined;
    const updatedAt = typeof current?.at === 'string' ? new Date(current.at) : null;

    if (typeof currentId !== 'string' || !current || typeof current.status !== 'string' || !STATUSES.includes(current.status) || !updatedAt || Number.isNaN(updatedAt.getTime())) {
        console.warn(`Design Studio: ${path} has no current revision with a known status and time; the set is left out.`);

        return null;
    }

    return {
        set: {
            id: branchId,
            name: setName,
            status: current.status as TemplateSetStatus,
            versionCount: (revisions as unknown[]).length,
            updatedAt,
            nodeId,
        },
        currentRevision: currentId,
    };
}

/**
 * A template of a revision: its page key, e.g. `home`, and its page file in each language, e.g. `{ de:
 * 'branches/12/design/revisions/r0002-7f3a/pages/home.de.html' }`, paths in `DESIGN_STORAGE` of `DESIGN_PACKAGE`.
 */
export interface DesignTemplate {
    key: string;
    files: Record<string, string>;
}

// A page file of a revision: `<page_key>.<language>.html` ("one file per page and language, e.g. home.de.html",
// `12-design-studio-files.md` §2).
const PAGE_FILE = /^([^.]+)\.([^.]+)\.html$/;

/**
 * The templates of the revision `revisionId` of the set `setId`: its page files (`revisions/<id>/pages/` in the set's
 * design directory, `listCmsPackageFiles`) grouped by page key, sorted by key, as the format gives no order. Other
 * files are ignored. A revision without pages has none.
 */
export async function fetchSetTemplates(setId: string, revisionId: string, signal?: AbortSignal): Promise<DesignTemplate[]> {
    const directory = `${designDir(setId)}/revisions/${revisionId}/pages`;
    const files = await listCmsPackageFiles(DESIGN_PACKAGE, DESIGN_STORAGE, directory, signal);
    const templates = new Map<string, DesignTemplate>();

    for (const file of files) {
        const page = file.directory ? null : PAGE_FILE.exec(file.name);

        if (page) {
            // The pattern's two groups always match.
            const key = page[1]!;
            const language = page[2]!;
            const template = templates.get(key) ?? { key, files: {} };

            template.files[language] = `${directory}/${file.name}`;
            templates.set(key, template);
        }
    }

    return [...templates.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** The page file of `template` in `language`, else in its first language, alphabetically. */
export function templateFile(template: DesignTemplate, language: string): string {
    return template.files[language] ?? template.files[Object.keys(template.files).sort()[0]!]!;
}

/**
 * The template of `templates` the link `href` in the page file `from` leads to; `undefined` for any other target. An
 * import leads the links between its pages to the page files; a set imported before 2026-12-17 and a page that is not
 * UTF-8 still have the names before the import (`kontakt.html`), so those count too. `/` is the import's top level, and alone the template `index`, else `home`: the contract names no
 * start page (user decision 2026-12-17).
 */
export function linkedTemplate(templates: readonly DesignTemplate[], from: string, href: string): DesignTemplate | undefined {
    const target = href.trim();

    if (/^(\/|\.\/?)([?#]|$)/.test(target)) {
        return templates.find((template) => template.key === 'index') ?? templates.find((template) => template.key === 'home');
    }

    const pages = from.slice(0, from.lastIndexOf('/') + 1);
    const path = resolveDesignPath(from, /^\/[^/]/.test(target) ? target.slice(1) : target, pages)?.path;

    if (path === undefined) {
        return undefined;
    }

    return templates.find((template) => Object.values(template.files).includes(path))
        ?? templates.find((template) => template.key === pageKey(path.slice(pages.length)));
}

/** The HTML of the page file `path` (`loadCmsPackageFile`, `DESIGN_STORAGE` of `DESIGN_PACKAGE`). */
export function fetchTemplatePage(path: string, signal?: AbortSignal): Promise<string> {
    return loadCmsPackageFile(DESIGN_PACKAGE, DESIGN_STORAGE, path, signal);
}

/** Any design file `path` as it is, e.g. a page's stylesheet or image (`loadCmsPackageFileBlob`, `DESIGN_STORAGE` of `DESIGN_PACKAGE`). */
export function fetchTemplateFile(path: string, signal?: AbortSignal): Promise<Blob> {
    return loadCmsPackageFileBlob(DESIGN_PACKAGE, DESIGN_STORAGE, path, signal);
}

/**
 * Deletes the template set `id`: every file under its branch's directory (`deleteCmsPackageFile`; the CMS deletes no
 * directories, so they stay, empty), then its CMS branch (`deleteCmsBranch`), and its `design.json` last, so that a
 * delete that stops before the branch leaves the set listed and can be repeated; once the branch is gone, the set is
 * no longer listed (`fetchTemplateSets`). A `404` counts as deleted, as the file or branch is gone either way. Each
 * request that fails with a `502` or a network error is tried again (`retryFailedRequest`), as a set imported from a
 * ZIP takes hundreds of requests and one lost connection should not stop it; every other error is thrown.
 */
export async function deleteTemplateSet(id: string): Promise<void> {
    const design = designFile(id);
    const files = (await listFilesUnder(`${BRANCHES_DIR}/${id}`)).filter((path) => path !== design);

    await Promise.all(files.map((path) => ignoreNotFound(retryFailedRequest(() => deleteCmsPackageFile(DESIGN_PACKAGE, DESIGN_STORAGE, path)))));
    await ignoreNotFound(retryFailedRequest(() => deleteCmsBranch(id)));
    await ignoreNotFound(retryFailedRequest(() => deleteCmsPackageFile(DESIGN_PACKAGE, DESIGN_STORAGE, design)));
}

/** How often a failed request of `deleteTemplateSet` is tried again, and how long it waits before each try. */
const RETRIES = 2;
const RETRY_DELAY_MS = 500;

// Runs `request`, and again up to `RETRIES` times, `RETRY_DELAY_MS` apart, while it fails with a `502` (a proxy or
// gateway got no answer from the CMS, as the dev server's proxy answers a lost connection) or a network error (`fetch`
// rejects with a `TypeError`). Only for requests that may be repeated: listing, and deleting, whose repeat of a file
// already deleted answers `404`. The last failure, and every other one, is thrown.
async function retryFailedRequest<T>(request: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
        try {
            return await request();
        } catch (error) {
            const isRetryable = (error instanceof HttpError && error.status === 502) || error instanceof TypeError;

            if (!isRetryable || attempt === RETRIES) {
                throw error;
            }

            await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        }
    }
}

// Every file under the directory `path` of `DESIGN_STORAGE`, at any depth, as paths from the storage's root.
async function listFilesUnder(path: string): Promise<string[]> {
    const entries = await retryFailedRequest(() => listCmsPackageFiles(DESIGN_PACKAGE, DESIGN_STORAGE, path));
    const files = await Promise.all(entries.map((entry) => (entry.directory ? listFilesUnder(entry.path) : [entry.path])));

    return files.flat();
}

// Waits for the request `request`, taking a `404` as done.
async function ignoreNotFound(request: Promise<void>): Promise<void> {
    try {
        await request;
    } catch (error) {
        if (!(error instanceof HttpError && error.status === 404)) {
            throw error;
        }
    }
}

/** The name of a new template set is that of another set's CMS branch (`409` from `POST /rest/branch`). */
export class TemplateSetNameTakenError extends Error {
    readonly setName: string;

    constructor(setName: string) {
        super(`Design Studio: a CMS branch named "${setName}" exists already.`);
        this.name = 'TemplateSetNameTakenError';
        this.setName = setName;
    }
}

/**
 * Who writes the revision an import creates: `by` in its `revision.json` and `design.json` entry. ASSUMED: the contract
 * names only "writer" and shows `genaix` (`12-design-studio-files.md` §2).
 */
const IMPORT_WRITER = 'design-studio';

// The page key of an imported HTML file: its name without `.html` or `.htm`, each `.` a `-`, as a key has no dot, and
// `page` if that leaves nothing.
function pageKey(fileName: string): string {
    return fileName.replace(/\.html?$/i, '').replaceAll('.', '-') || 'page';
}

// The name an imported HTML file `fileName` is stored under in its revision's `pages/`: `<page_key>.<language>.html`
// (`PAGE_FILE`, `pageKey`). The language is the primary subtag of the page's `<html lang>`, else of the UI language.
async function importedPageName(content: Blob, fileName: string): Promise<string> {
    const declared = new DOMParser().parseFromString(await content.text(), 'text/html').documentElement.lang;
    const subtag = (tag: string) => tag.split('-')[0]!.toLowerCase();
    const language = /^[a-z]{2,3}$/.test(subtag(declared)) ? subtag(declared) : subtag(i18n.language);

    return `${pageKey(fileName)}.${language}.html`;
}

// A file of an import as it is stored: its directory in the revision's directory, e.g. `pages/css`, and the file.
interface ImportedFile {
    directory: string;
    file: File;
}

// The content `content` of the import's file `name` as it is stored: in an HTML or CSS file the references to files
// `stored` renames lead to their new names (`renameReferences`); any other content is returned as it is, and so is a
// file that is not UTF-8, as writing it back would change its characters.
async function importedContent(content: Blob, name: string, stored: ReadonlyMap<string, string>): Promise<Blob> {
    if (!/\.(html?|css)$/i.test(name) || [...stored].every(([original, path]) => original === path)) {
        return content;
    }

    const bytes = new Uint8Array(await content.arrayBuffer());
    let text: string;

    try {
        text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
        console.warn(`Design Studio: ${name} is not UTF-8; its references to renamed files are not changed.`);

        return content;
    }

    const renamed = renameReferences(text, name, stored);

    return renamed === text ? content : new Blob([renamed]);
}

// The files the import `templateImport` stores in its revision, under names GenAIx can read (`storedNames`). An HTML
// file: itself in `pages/` (`importedPageName`). A ZIP: every file `readTemplateImport` listed, its top level (below
// `zipRoot`) being `pages/`. A page at the top level is renamed as an HTML file is; every other file keeps its path
// but for characters not allowed. All new names are worked out first, so that the references to a renamed file, links
// to a page included, lead to the name it is stored under (`importedContent`). A page whose new name another page took
// keeps its own. Pages in folders are stored but are no templates of the revision (`fetchSetTemplates` lists `pages/`
// only).
async function importedFiles(templateImport: TemplateImport): Promise<ImportedFile[]> {
    const isZip = /\.zip$/i.test(templateImport.fileName);
    // The templates first: the pages at the top level take their new names in the ZIP's order.
    const names = isZip ? [...templateImport.templates, ...templateImport.shared, ...templateImport.unassignable] : [templateImport.file.name];
    const contents = isZip ? await readZipFiles(templateImport.file, names) : new Map<string, Blob>([[templateImport.file.name, templateImport.file]]);
    const stored = storedNames(names);
    // One folder with its slash, or `''`; renamed with its files.
    const hasRoot = zipRoot(names) !== '';
    const pages = new Set<string>();

    for (const [name, path] of stored) {
        const segments = path.split('/');

        if (segments.length === (hasRoot ? 2 : 1) && /\.html?$/i.test(path)) {
            // `split` gives at least one part.
            const page = [...segments.slice(0, -1), await importedPageName(contents.get(name)!, segments.at(-1)!)].join('/');

            if (!pages.has(page)) {
                pages.add(page);
                stored.set(name, page);
            }
        }
    }

    return Promise.all(names.map(async (name) => {
        const path = stored.get(name)!;
        const folders = path.split('/').slice(hasRoot ? 1 : 0);
        const fileName = folders.pop()!;
        const content = await importedContent(contents.get(name)!, name, stored);

        return { directory: ['pages', ...folders].join('/'), file: new File([content], fileName, pages.has(path) ? { type: 'text/html' } : undefined) };
    }));
}

/**
 * The file of a revision that says what its regions become and which files are frozen, beside its `revision.json`. The
 * contract rc.7 calls it `mapping.json` (`12-design-studio-files.md` §3); GenAIx's checks read `decomposition.json`
 * (ioflair, 2026-12-17). ASSUMED until the contract shows it: its format is still that of `DesignMapping`.
 */
const DECOMPOSITION_FILE = 'decomposition.json';

// The design lock of an import: the SHA-256 of each of its files as stored, by its path in the revision's directory, so
// that GenAIx's checks can prove them unchanged (`DesignMapping.locked_files`).
async function lockedFiles(files: readonly ImportedFile[]): Promise<NonNullable<DesignMapping['locked_files']>> {
    const entries = await Promise.all(files.map(async ({ directory, file }) => {
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
        const hex = [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');

        return [`${directory}/${file.name}`, `sha256:${hex}`] as const;
    }));

    return Object.fromEntries(entries);
}

/**
 * Creates the template set `name` for the CMS node `nodeId` from the import `templateImport` (read in the browser,
 * `readTemplateImport`) and resolves it: a CMS branch named `name` (`createCmsBranch`; a name another branch has throws
 * a `TemplateSetNameTakenError`), and in its directory under `BRANCHES_DIR` a `design.json` with `nodeId` as its
 * `node_id`.
 *
 * The imported file is stored as the set's first revision, a `draft` (user decisions 2026-12-16 for an HTML file,
 * 2026-12-17 for a ZIP): `revisions/r0001-<hex>/` with its `revision.json`, its `decomposition.json`, which locks every
 * imported file (`lockedFiles`) and has no regions yet, and its files (`importedFiles`), unchanged but for references to
 * renamed files and pages, one upload per directory; then the `design.json` naming that revision
 * as current (`12-design-studio-files.md` §4, steps 1 and 3; steps 2 and 4 guard against another writer, which a branch
 * just created has not). A ZIP is read, and the files are hashed, before the branch is created, so an import that fails
 * there creates nothing.
 *
 * If an upload fails, the branch is deleted again, as without its `design.json` the branch is no set and would stay
 * behind unseen; the upload's error is thrown. Files of the revision written before stay behind, unlisted.
 */
export async function importTemplateSet(name: string, nodeId: number, templateImport: TemplateImport): Promise<TemplateSet> {
    const files = await importedFiles(templateImport);
    const locked = await lockedFiles(files);
    let branch: CmsBranch;

    try {
        branch = await createCmsBranch(name);
    } catch (error) {
        if (error instanceof HttpError && error.status === 409) {
            throw new TemplateSetNameTakenError(name);
        }

        throw error;
    }

    const branchId = String(branch.id);
    const createdAt = new Date();
    const at = createdAt.toISOString();
    const revision: DesignRevisionFile = { id: `r0001-${crypto.randomUUID().slice(0, 4)}`, previous: null, by: IMPORT_WRITER, at };
    const decomposition: DesignMapping = { revision_id: revision.id, locked_files: locked, regions: [] };
    const design: DesignFile = {
        target_id: branchId,
        source_node_id: null,
        node_id: nodeId,
        base: null,
        current_revision: revision.id,
        revisions: [{ id: revision.id, previous: null, status: 'draft', by: IMPORT_WRITER, at }],
        branch_id: branch.id,
        branch_name: branch.name,
        name,
        file_count: templateImport.templates.length,
        import_type: /\.zip$/i.test(templateImport.fileName) ? 'zip' : 'html',
        created_at: at,
    };

    try {
        const revisionDir = `${designDir(branchId)}/revisions/${revision.id}`;
        const directories = new Map<string, File[]>();

        for (const { directory, file } of files) {
            directories.set(directory, [...directories.get(directory) ?? [], file]);
        }

        await uploadCmsPackageFiles(DESIGN_PACKAGE, DESIGN_STORAGE, revisionDir, [
            new File([JSON.stringify(revision, null, 2)], 'revision.json', { type: 'application/json' }),
            new File([JSON.stringify(decomposition, null, 2)], DECOMPOSITION_FILE, { type: 'application/json' }),
        ]);

        for (const [directory, directoryFiles] of directories) {
            await uploadCmsPackageFiles(DESIGN_PACKAGE, DESIGN_STORAGE, `${revisionDir}/${directory}`, directoryFiles);
        }

        await uploadCmsPackageFiles(DESIGN_PACKAGE, DESIGN_STORAGE, designDir(branchId), [new File([JSON.stringify(design, null, 2)], 'design.json', { type: 'application/json' })]);
    } catch (error) {
        try {
            await deleteCmsBranch(branchId);
        } catch (deleteError) {
            console.warn(`Design Studio: the CMS branch ${branchId} of the set "${name}" could not be deleted after an upload failed.`, deleteError);
        }

        throw error;
    }

    const pageCount = files.filter(({ directory, file }) => directory === 'pages' && PAGE_FILE.test(file.name)).length;

    return { id: branchId, name, status: 'draft', versionCount: 1, pageCount, updatedAt: createdAt, nodeId };
}
