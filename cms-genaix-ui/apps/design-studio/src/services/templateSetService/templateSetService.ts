import i18n from '@shared/i18n';
import type { DesignDecomposition, DesignRevisionPart } from '@shared/services/apiService/genaix/types';
import { type CmsBranch, type CmsPackageStorage, createCmsBranch, deleteCmsBranch, deleteCmsPackageFile, listCmsBranches, listCmsPackageFiles, loadCmsPackageFile, loadCmsPackageFileBlob, uploadCmsPackageFiles } from '@shared/services/cmsApiService/cmsApiService';
import { HttpError } from '@shared/services/httpService/httpService';

import { resolveDesignPath } from '@/helper/designPage/designPage';
import { type TemplateImport, zipRoot } from '@/helper/templateImport/templateImport';
import { readZipFiles } from '@/helper/zipEntries/zipEntries';

/**
 * Where a template set stands (`status` in its `design.json`, `12-design-studio-files.md` §2): `draft` while variants
 * are iterated, `in_review` once sent to review, `reviewed` when frozen (an import at once), `decomposed` once a
 * decomposition exists, `published` when its branch is merged.
 */
export type TemplateSetStatus = DesignRevisionPart['status'];

const STATUSES: readonly string[] = ['draft', 'in_review', 'reviewed', 'decomposed', 'published'] satisfies TemplateSetStatus[];

/** A template set of the Design Studio, as far as its overview needs it. */
export interface TemplateSet {
    /** The id of the CMS branch the set is worked on in: its directory under `BRANCHES_DIR`. */
    id: string;
    /** The set's name (`name` in its `design.json`), else its `set_id`. */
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

/** A template set as its working area needs it (`fetchTemplateSet`): the set, and where its current pages lie. */
export interface OpenTemplateSet extends TemplateSet {
    /** The id of the current revision, e.g. `r0002-7f3a`. */
    currentRevision: string;
    /** The variant shown, e.g. `imported`; `null` while a briefing's variants are iterated, with none signed off yet. */
    variant: string | null;
}

/**
 * A set's `design.json` (`12-design-studio-files.md` §2), the only design file that changes: its status, its current
 * revision and an index of all of them. The contract gives an example and no schema.
 */
export interface DesignFile {
    /** For an imported set its branch's id (ASSUMED: the contract shows a name, `umdasch-2026-12`). */
    set_id: string;
    /** The set's name, as given at its import. */
    name: string;
    status: TemplateSetStatus;
    /** The signed-off variant, the directory of its files in a revision's `variants/`. */
    variant: string | null;
    /** The CMS branch the set is worked on in. */
    branch_id: number;
    /** The node the design is for. */
    node_id: number;
    /** The id of the current revision, e.g. `r0004-7f3a`. */
    current_revision: string;
    /** All revisions, oldest first. */
    revisions: DesignRevisionEntry[];
}

/**
 * A revision in the index of `design.json`, and its own `revision.json`, written once with its directory
 * (`revisions/<id>/revision.json`): "id, previous revision, label, writer, time" (`12-design-studio-files.md` §2). The
 * contract gives no JSON for `revision.json`; its field names are ASSUMED to be those of the entry.
 */
export interface DesignRevisionEntry {
    id: string;
    /** The revision it started from; `null` for the first. */
    previous: string | null;
    /** What made it, e.g. `Imported site.zip`. */
    label: string;
    /** Who wrote it: `ui` or `genaix`. */
    by: string;
    /** When it was written, ISO 8601. */
    at: string;
}

/** The devtools package that holds every template set, each in its own CMS branch's directory (`BRANCHES_DIR`). */
const DESIGN_PACKAGE = 'design-studio';

/** The package storage of the design files: `files-private`, which no URL serves (`10-design-studio.md` §5, G1). */
const DESIGN_STORAGE: CmsPackageStorage = 'files-private';

/**
 * The directory of `DESIGN_STORAGE` with one directory per template set, named by the id of the CMS branch the set is
 * worked on in, so that working on it changes nothing in the production branch (`12-design-studio-files.md` §1).
 */
const BRANCHES_DIR = 'branches';

// The design directory of the set of the branch `branchId`: `design/` of `12-design-studio-files.md` §2.
function designDir(branchId: string): string {
    return `${BRANCHES_DIR}/${branchId}/design`;
}

// The directory of the pages of the variant `variant` in a revision's directory (`12-design-studio-files.md` §2).
function pagesDir(variant: string): string {
    return `variants/${variant}/pages`;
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
 * The template set of the branch `branchId`, with its current revision and variant, or `null` if there is no such set:
 * its directory has no `design.json`, or one that cannot be read (with a warning, as in `fetchTemplateSets`). Every other
 * failure is thrown.
 */
export async function fetchTemplateSet(branchId: string, signal?: AbortSignal): Promise<OpenTemplateSet | null> {
    const read = await readSet(branchId, signal);

    return read && { ...read.set, currentRevision: read.currentRevision, variant: read.variant };
}

// The set of the branch `branchId`, the id of its current revision and its variant, or `null` if its directory has no
// `design.json` or one `readDesign` refuses. Its page count is the number of page files in the current revision's
// `pagesDir` (`PAGE_FILE`): one per page and language (`home.de.html`), as `fetchSetTemplates` lists them; none without
// a variant. Other files there, such as those an imported ZIP has beside its pages, are not counted.
async function readSet(branchId: string, signal?: AbortSignal): Promise<{ set: TemplateSet; currentRevision: string; variant: string | null } | null> {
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

    const { currentRevision, variant } = design;
    const pages = variant === null
        ? []
        : await listCmsPackageFiles(DESIGN_PACKAGE, DESIGN_STORAGE, `${designDir(branchId)}/revisions/${currentRevision}/${pagesDir(variant)}`, signal);

    return { set: { ...design.set, pageCount: pages.filter((entry) => !entry.directory && PAGE_FILE.test(entry.name)).length }, currentRevision, variant };
}

// What the `design.json` `text` of the branch `branchId` says about its set, or `null` (with a warning) if it is not
// JSON or lacks what the overview needs: `set_id`, a known `status`, and the current revision with its `at`. So a set
// imported before contract rc.8, which has no `set_id`, is left out (user decision 2026-12-17). Its name is `name`, else
// `set_id`; its node is `node_id` if that is a number.
// The text is not trusted to be a `DesignFile`, so only these members are read, each checked.
function readDesign(branchId: string, text: string): { set: Omit<TemplateSet, 'pageCount'>; currentRevision: string; variant: string | null } | null {
    const path = `${DESIGN_PACKAGE}/${designFile(branchId)}`;
    let design: unknown;

    try {
        design = JSON.parse(text);
    } catch {
        console.warn(`Design Studio: ${path} is not JSON; the set is left out.`);

        return null;
    }

    const { set_id: setId, name, status, variant, node_id: nodeId, current_revision: currentId, revisions } = (design ?? {}) as Partial<Record<keyof DesignFile, unknown>>;

    if (typeof setId !== 'string') {
        console.warn(`Design Studio: ${path} has no set_id; the set is left out.`);

        return null;
    }

    if (typeof status !== 'string' || !STATUSES.includes(status)) {
        console.warn(`Design Studio: ${path} has no known status; the set is left out.`);

        return null;
    }

    const current = Array.isArray(revisions) && typeof currentId === 'string'
        ? (revisions as { id?: unknown; at?: unknown }[]).find((revision) => revision?.id === currentId)
        : undefined;
    const updatedAt = typeof current?.at === 'string' ? new Date(current.at) : null;

    if (typeof currentId !== 'string' || !updatedAt || Number.isNaN(updatedAt.getTime())) {
        console.warn(`Design Studio: ${path} has no current revision with a valid time; the set is left out.`);

        return null;
    }

    return {
        set: {
            id: branchId,
            name: typeof name === 'string' && name.trim() ? name : setId,
            status: status as TemplateSetStatus,
            versionCount: (revisions as unknown[]).length,
            updatedAt,
            nodeId: typeof nodeId === 'number' ? nodeId : null,
        },
        currentRevision: currentId,
        variant: typeof variant === 'string' && variant ? variant : null,
    };
}

/**
 * A template of a revision: its key, the page type, e.g. `home`, and its page file in each language, e.g. `{ de:
 * 'branches/12/design/revisions/r0002-7f3a/variants/imported/pages/home.de.html' }`, paths in `DESIGN_STORAGE` of
 * `DESIGN_PACKAGE`.
 */
export interface DesignTemplate {
    key: string;
    files: Record<string, string>;
}

// A page file of a revision: `<page_type>.<language>.html`, e.g. `home.de.html` (`12-design-studio-files.md` §2).
const PAGE_FILE = /^([^.]+)\.([^.]+)\.html$/;

/**
 * The templates of the variant `variant` in the revision `revisionId` of the set `setId`: its page files
 * (`revisions/<id>/variants/<variant>/pages/` in the set's design directory, `listCmsPackageFiles`) grouped by page
 * type, sorted by it, as the format gives no order. Other files are ignored. A revision without pages has none.
 */
export async function fetchSetTemplates(setId: string, revisionId: string, variant: string, signal?: AbortSignal): Promise<DesignTemplate[]> {
    const directory = `${designDir(setId)}/revisions/${revisionId}/${pagesDir(variant)}`;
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
 * The template of `templates` the link `href` in the page file `from` leads to; `undefined` for any other target. The
 * pages of an import link to each other by the names before the import (`kontakt.html`), as their content is not changed,
 * so those count too. `/` is the import's top level, and alone the template `index`, else `home`: the contract names no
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
 * Who writes the revision an import creates: `by` in its `revision.json` and `design.json` entry, as the contract's
 * example names the Design Studio (`12-design-studio-files.md` §2).
 */
const IMPORT_WRITER = 'ui';

/** The one variant of an import (`12-design-studio-files.md` §2). */
const IMPORT_VARIANT = 'imported';

// The page key of an imported HTML file: its name without `.html` or `.htm`, each `.` a `-`, as a key has no dot, and
// `page` if that leaves nothing.
function pageKey(fileName: string): string {
    return fileName.replace(/\.html?$/i, '').replaceAll('.', '-') || 'page';
}

// The name an imported HTML file `fileName` is stored under in its variant's `pages/`: `<page_type>.<language>.html`
// (`PAGE_FILE`, `pageKey`). The language is the primary subtag of the page's `<html lang>`, else of the UI language.
async function importedPageName(content: Blob, fileName: string): Promise<string> {
    const declared = new DOMParser().parseFromString(await content.text(), 'text/html').documentElement.lang;
    const subtag = (tag: string) => tag.split('-')[0]!.toLowerCase();
    const language = /^[a-z]{2,3}$/.test(subtag(declared)) ? subtag(declared) : subtag(i18n.language);

    return `${pageKey(fileName)}.${language}.html`;
}

// A file of an import as it is stored: its directory in the revision's directory, e.g.
// `variants/imported/pages/css`, and the file.
interface ImportedFile {
    directory: string;
    file: File;
}

// The files the import `templateImport` stores in its revision, byte-identical (`12-design-studio-files.md` §2). An HTML
// file: itself in `pages/` of `IMPORT_VARIANT` (`importedPageName`). A ZIP: every file `readTemplateImport` listed, its
// top level (below `zipRoot`) being `pages/`. A page at the top level is named as an HTML file is; every other file keeps
// its path. Links between the pages still name `kontakt.html`, not `kontakt.de.html`; `linkedTemplate` follows them. A
// page whose new name another page took keeps its own. Pages in folders are stored but are no templates of the revision
// (`fetchSetTemplates` lists `pages/` only).
async function importedFiles(templateImport: TemplateImport): Promise<ImportedFile[]> {
    const isZip = /\.zip$/i.test(templateImport.fileName);
    // The templates first: the pages at the top level take their new names in the ZIP's order.
    const names = isZip ? [...templateImport.templates, ...templateImport.shared, ...templateImport.unassignable] : [templateImport.file.name];
    const contents = isZip ? await readZipFiles(templateImport.file, names) : new Map<string, Blob>([[templateImport.file.name, templateImport.file]]);
    const root = zipRoot(names);
    const pages = new Set<string>();
    const files: ImportedFile[] = [];

    for (const name of names) {
        const content = contents.get(name)!;
        const folders = name.slice(root.length).split('/');
        // `split` gives at least one part.
        const fileName = folders.pop()!;
        const directory = [pagesDir(IMPORT_VARIANT), ...folders].join('/');
        const page = folders.length === 0 && /\.html?$/i.test(fileName) ? await importedPageName(content, fileName) : null;

        if (page !== null && !pages.has(page)) {
            pages.add(page);
            files.push({ directory, file: new File([content], page, { type: 'text/html' }) });
        } else {
            files.push({ directory, file: new File([content], fileName) });
        }
    }

    return files;
}

/**
 * The file of a revision that says what its tag types and page types become and which files are frozen, beside its
 * `revision.json` (`DesignDecomposition`, `12-design-studio-files.md` §3).
 */
const DECOMPOSITION_FILE = 'decomposition.json';

// The design lock of an import: the SHA-256 of each of its files as stored, by its path in the revision's directory, so
// that GenAIx's checks can prove them unchanged (`DesignDecomposition.locked_files`).
async function lockedFiles(files: readonly ImportedFile[]): Promise<NonNullable<DesignDecomposition['locked_files']>> {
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
 * `node_id`. The set is `reviewed` at once: an import is frozen.
 *
 * The imported file is stored as the set's first revision: `revisions/r0001-<hex>/` with its `revision.json`, its
 * `decomposition.json`, which locks every imported file (`lockedFiles`) and has no tag types yet, and its files,
 * byte-identical (`importedFiles`), one upload per directory; then the `design.json` naming that revision as current
 * (`12-design-studio-files.md` §4, steps 1 and 3; steps 2 and 4 guard against another writer, which a branch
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
    const revision: DesignRevisionEntry = {
        id: `r0001-${crypto.randomUUID().slice(0, 4)}`,
        previous: null,
        label: `Imported ${templateImport.fileName}`,
        by: IMPORT_WRITER,
        at: createdAt.toISOString(),
    };
    const decomposition: DesignDecomposition = { revision_id: revision.id, page_types: [], locked_files: locked, tag_types: [] };
    const design: DesignFile = {
        set_id: branchId,
        name,
        status: 'reviewed',
        variant: IMPORT_VARIANT,
        branch_id: branch.id,
        node_id: nodeId,
        current_revision: revision.id,
        revisions: [revision],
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

    const pageCount = files.filter(({ directory, file }) => directory === pagesDir(IMPORT_VARIANT) && PAGE_FILE.test(file.name)).length;

    return { id: branchId, name, status: design.status, versionCount: 1, pageCount, updatedAt: createdAt, nodeId };
}

/**
 * The `decomposition.json` of the revision `revisionId` of the set `setId` (`12-design-studio-files.md` §3); one
 * without tag types for a revision without it (`404`), such as a briefing's. Thrown if it is no JSON or not built like
 * a `DesignDecomposition` as far as the Studio reads it: `tag_types` a list, each with an id, a name, a kind and spots
 * with a selector each, parts with an element each. Its other members are kept as they are; nothing of it runs in the
 * page, as the frame gets element ids only.
 */
export async function fetchDecomposition(setId: string, revisionId: string, signal?: AbortSignal): Promise<DesignDecomposition> {
    const path = `${designDir(setId)}/revisions/${revisionId}/${DECOMPOSITION_FILE}`;
    let text: string;

    try {
        text = await loadCmsPackageFile(DESIGN_PACKAGE, DESIGN_STORAGE, path, signal);
    } catch (error) {
        if (error instanceof HttpError && error.status === 404) {
            return { revision_id: revisionId, page_types: [], tag_types: [] };
        }

        throw error;
    }

    const decomposition: unknown = JSON.parse(text);

    if (!isDecomposition(decomposition)) {
        throw new Error(`Design Studio: ${DESIGN_PACKAGE}/${path} is no decomposition.`);
    }

    return decomposition;
}

function isDecomposition(value: unknown): value is DesignDecomposition {
    const isString = (item: unknown) => typeof item === 'string';
    const isObject = (item: unknown): item is Record<string, unknown> => typeof item === 'object' && item !== null;

    return isObject(value) && Array.isArray(value.tag_types) && value.tag_types.every((tagType: unknown) => isObject(tagType)
        && isString(tagType.id) && isString(tagType.name) && isString(tagType.kind)
        && Array.isArray(tagType.spots) && tagType.spots.every((spot: unknown) => isObject(spot) && isString(spot.selector) && isString(spot.page_type) && isString(spot.region_id))
        && (tagType.parts === undefined || (Array.isArray(tagType.parts) && tagType.parts.every((part: unknown) => isObject(part) && isString(part.id) && isString(part.element)))));
}

/**
 * The set changed since it was opened: its `design.json` names another current revision than the one the save started
 * from. The revision written stays in `revisions/`, unlisted (`12-design-studio-files.md` §4).
 */
export class TemplateSetChangedError extends Error {
    constructor(setId: string) {
        super(`Design Studio: the set ${setId} has a new current revision.`);
        this.name = 'TemplateSetChangedError';
    }
}

/** The label of a revision with tag types saved in the Studio (mockup `he.version`). */
const TAG_TYPES_LABEL = 'Decomposed by hand';

/**
 * Saves `tagTypes` as a new revision of the set `set`, started from its current revision `set.currentRevision`
 * (`12-design-studio-files.md` §4), and resolves its id:
 *
 * 1. A complete new revision directory under a fresh id (`r<n + 1>-<4 hex>`): every file of the current revision
 *    copied as it is (`listFilesUnder`, `loadCmsPackageFileBlob`, all at once), so its `locked_files` hold, one upload
 *    per directory; but its `evidence/`, which is the checks' of that revision (13). Then its `revision.json`, naming the
 *    current revision as `previous`, and its `decomposition.json`: the current one's with the new `revision_id` and
 *    `tag_types`.
 * 2. The `design.json` read again: if it names another current revision, a `TemplateSetChangedError` is thrown and the
 *    pointer stays. Else it is written with the new revision as current, in its index, and `status: decomposed`.
 *
 * The storage has no conditional write yet (G3, §1), so a writer between that read and the write is not noticed: the
 * later write wins. Only for a set whose current revision has a decomposition.
 */
export async function saveTagTypes(set: OpenTemplateSet, tagTypes: DesignDecomposition['tag_types']): Promise<string> {
    const base = `${designDir(set.id)}/revisions/${set.currentRevision}`;
    const [designText, decomposition, files] = await Promise.all([
        loadCmsPackageFile(DESIGN_PACKAGE, DESIGN_STORAGE, designFile(set.id)),
        fetchDecomposition(set.id, set.currentRevision),
        listFilesUnder(base),
    ]);
    const design = JSON.parse(designText) as DesignFile;
    const sequence = Math.max(0, ...design.revisions.map((entry) => Number(/^r(\d+)-/.exec(entry.id)?.[1] ?? 0)));
    const revision: DesignRevisionEntry = {
        id: `r${String(sequence + 1).padStart(4, '0')}-${crypto.randomUUID().slice(0, 4)}`,
        previous: set.currentRevision,
        label: TAG_TYPES_LABEL,
        by: IMPORT_WRITER,
        at: new Date().toISOString(),
    };
    const revisionDir = `${designDir(set.id)}/revisions/${revision.id}`;
    const copied = files.map((path) => path.slice(base.length + 1))
        .filter((relative) => relative !== 'revision.json' && relative !== DECOMPOSITION_FILE && !relative.startsWith('evidence/'));
    const blobs = await Promise.all(copied.map((relative) => fetchTemplateFile(`${base}/${relative}`)));
    const directories = new Map<string, File[]>();

    copied.forEach((relative, index) => {
        const slash = relative.lastIndexOf('/');
        const directory = slash < 0 ? revisionDir : `${revisionDir}/${relative.slice(0, slash)}`;
        const blob = blobs[index]!;

        directories.set(directory, [...directories.get(directory) ?? [], new File([blob], relative.slice(slash + 1), { type: blob.type })]);
    });

    for (const [directory, directoryFiles] of directories) {
        await uploadCmsPackageFiles(DESIGN_PACKAGE, DESIGN_STORAGE, directory, directoryFiles);
    }

    await uploadCmsPackageFiles(DESIGN_PACKAGE, DESIGN_STORAGE, revisionDir, [
        new File([JSON.stringify(revision, null, 2)], 'revision.json', { type: 'application/json' }),
        new File([JSON.stringify({ ...decomposition, revision_id: revision.id, tag_types: tagTypes }, null, 2)], DECOMPOSITION_FILE, { type: 'application/json' }),
    ]);

    const current = JSON.parse(await loadCmsPackageFile(DESIGN_PACKAGE, DESIGN_STORAGE, designFile(set.id))) as DesignFile;

    if (current.current_revision !== set.currentRevision) {
        throw new TemplateSetChangedError(set.id);
    }

    const next: DesignFile = { ...current, status: 'decomposed', current_revision: revision.id, revisions: [...current.revisions, revision] };

    await uploadCmsPackageFiles(DESIGN_PACKAGE, DESIGN_STORAGE, designDir(set.id), [new File([JSON.stringify(next, null, 2)], 'design.json', { type: 'application/json' })]);

    return revision.id;
}
