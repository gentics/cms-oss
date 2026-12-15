import { createSession, listSessions, type PageParams } from '@shared/services/apiService/apiService';
import type { SessionCreateBody, SessionCreated, SessionPage } from '@shared/services/apiService/genaix/types';
import { type CmsBranch, type CmsPackageStorage, createCmsBranch, deleteCmsBranch, deleteCmsPackageFile, listCmsPackageFiles, loadCmsPackageFile, uploadCmsPackageFiles } from '@shared/services/cmsApiService/cmsApiService';
import { HttpError } from '@shared/services/httpService/httpService';

import type { TemplateImport } from '@/helper/templateImport/templateImport';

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
}

/**
 * A design target's `design.json` (`12-design-studio-files.md` §2): its current revision and an index of all of
 * them. The only design file that changes. A set the Design Studio imported starts without a revision and with
 * unknown nodes (`null`, user decision 2026-12-15), and adds the members after `revisions`, which the contract does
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
 * names are those of its entry in `design.json` (ASSUMED until the contract shows the file). A revision's
 * `mapping.json` is `DesignMapping` (`@shared/services/apiService/genaix/types`).
 */
export interface DesignRevisionFile {
    id: string;
    previous: string | null;
    by: string;
    at: string;
}

/** The devtools package that holds every template set, each in its own CMS branch's directory (`BRANCHES_DIR`). */
export const DESIGN_PACKAGE = 'design-studio';

/** The package storage of the design files: `files-private`, which no URL serves (`10-design-studio.md` §5, G1). */
export const DESIGN_STORAGE: CmsPackageStorage = 'files-private';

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
 * The template sets, last changed first: every directory under `BRANCHES_DIR` of `DESIGN_PACKAGE` with a `design.json` is a set, its pages counted in its current
 * revision. The directories are read at the same time. A directory without a `design.json` is no set; a `design.json`
 * this cannot read is left out with a warning, so it does not hide the other sets. A missing package or `branches`
 * directory means no sets; every other failure is thrown.
 */
export async function fetchTemplateSets(signal?: AbortSignal): Promise<TemplateSet[]> {
    const branches = (await listCmsPackageFiles(DESIGN_PACKAGE, DESIGN_STORAGE, BRANCHES_DIR, signal)).filter((entry) => entry.directory);
    const sets = await Promise.all(branches.map(({ name }) => readSet(name, signal)));
    const listed = sets
        .filter((set) => set !== null)
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

    return listed;
}

// The set of the branch `branchId`, or `null` if its directory has no `design.json` or one `readDesign` refuses. Its
// page count is the number of files in `revisions/<current>/pages/`: one per page and language (`home.de.html`); none
// without a revision.
async function readSet(branchId: string, signal?: AbortSignal): Promise<TemplateSet | null> {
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
        return { ...design.set, pageCount: 0 };
    }

    const pages = await listCmsPackageFiles(DESIGN_PACKAGE, DESIGN_STORAGE, `${designDir(branchId)}/revisions/${design.currentRevision}/pages`, signal);

    return { ...design.set, pageCount: pages.filter((entry) => !entry.directory).length };
}

// What the `design.json` `text` of the branch `branchId` says about its set, or `null` (with a warning) if it is not
// JSON or lacks what the overview needs: `target_id`, and the current revision with its `status` and `at`, or, with no
// revision yet (`current_revision: null`), `created_at`; such a set is a draft. Its name is `name`, else `target_id`.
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

    const { target_id: targetId, current_revision: currentId, revisions, name, created_at: createdAt } = (design ?? {}) as {
        target_id?: unknown;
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

    if (currentId === null) {
        const created = typeof createdAt === 'string' ? new Date(createdAt) : null;

        if (!created || Number.isNaN(created.getTime())) {
            console.warn(`Design Studio: ${path} has no revision and no valid created_at; the set is left out.`);

            return null;
        }

        return {
            set: { id: branchId, name: setName, status: 'draft', versionCount: Array.isArray(revisions) ? revisions.length : 0, updatedAt: created },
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
        },
        currentRevision: currentId,
    };
}

/**
 * Deletes the template set `id`: every file under its branch's directory (`deleteCmsPackageFile`; the CMS deletes no
 * directories, so they stay, empty), then its CMS branch (`deleteCmsBranch`), and its `design.json` last, so that a
 * delete that stops halfway leaves the set listed and can be repeated. A `404` counts as deleted, as the file or branch
 * is gone either way; every other error is thrown.
 */
export async function deleteTemplateSet(id: string): Promise<void> {
    const design = designFile(id);
    const files = (await listFilesUnder(`${BRANCHES_DIR}/${id}`)).filter((path) => path !== design);

    await Promise.all(files.map((path) => ignoreNotFound(deleteCmsPackageFile(DESIGN_PACKAGE, DESIGN_STORAGE, path))));
    await ignoreNotFound(deleteCmsBranch(id));
    await ignoreNotFound(deleteCmsPackageFile(DESIGN_PACKAGE, DESIGN_STORAGE, design));
}

// Every file under the directory `path` of `DESIGN_STORAGE`, at any depth, as paths from the storage's root.
async function listFilesUnder(path: string): Promise<string[]> {
    const entries = await listCmsPackageFiles(DESIGN_PACKAGE, DESIGN_STORAGE, path);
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

// A session label is at most 64 characters (`openapi.yaml`, `SessionCreate.labels` and `GET /sessions` `label`).
const LABEL_MAX_LENGTH = 64;

/**
 * The label every session of the set with the design target `targetId` carries: `design:<target_id>`. Throws a
 * `RangeError` for a target id too long for a label (more than 57 characters), before any request: a `target_id` may
 * have up to 128 (`DesignTarget`), a label only 64, and the label is not shortened (user decision 2026-12-15).
 */
export function designSessionLabel(targetId: string): string {
    const label = `design:${targetId}`;

    if (label.length > LABEL_MAX_LENGTH) {
        throw new RangeError(`Design Studio: the target id "${targetId}" is too long for a session label (${label.length} of at most ${LABEL_MAX_LENGTH} characters).`);
    }

    return label;
}

/**
 * Creates a session for the set with the design target `targetId` (`createSession`), always labelled with
 * `designSessionLabel`, besides the labels `body` names.
 */
export function createSetSession(targetId: string, body: SessionCreateBody = {}): Promise<SessionCreated> {
    const label = designSessionLabel(targetId);
    const labels = body.labels?.includes(label) ? body.labels : [...(body.labels ?? []), label];

    return createSession({ ...body, labels });
}

/**
 * The sessions of the set with the design target `targetId`, newest activity first, one page (`listSessions` with
 * the label `designSessionLabel`). Archived sessions are left out, as `GET /sessions` does without `status`.
 */
export function listSetSessions(targetId: string, page: PageParams = {}): Promise<SessionPage> {
    return listSessions({ label: [designSessionLabel(targetId)] }, page);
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
 * Creates the template set `name` from the import `templateImport` (read in the browser, `readTemplateImport`) and
 * resolves it: a CMS branch named `name` (`createCmsBranch`; a name another branch has throws a
 * `TemplateSetNameTakenError`), and in its directory under `BRANCHES_DIR` a `design.json` without a revision. The
 * imported file itself is not stored (user decision 2026-12-15). If the `design.json` cannot be written, the branch is
 * deleted again, as without it the branch is no set and would stay behind unseen; the upload's error is thrown.
 */
export async function importTemplateSet(name: string, templateImport: TemplateImport): Promise<TemplateSet> {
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
    const design: DesignFile = {
        target_id: branchId,
        source_node_id: null,
        node_id: null,
        base: null,
        current_revision: null,
        revisions: [],
        branch_id: branch.id,
        branch_name: branch.name,
        name,
        file_count: templateImport.templates.length,
        import_type: /\.zip$/i.test(templateImport.fileName) ? 'zip' : 'html',
        created_at: createdAt.toISOString(),
    };

    try {
        await uploadCmsPackageFiles(DESIGN_PACKAGE, DESIGN_STORAGE, designDir(branchId), [new File([JSON.stringify(design, null, 2)], 'design.json', { type: 'application/json' })]);
    } catch (error) {
        try {
            await deleteCmsBranch(branchId);
        } catch (deleteError) {
            console.warn(`Design Studio: the CMS branch ${branchId} of the set "${name}" could not be deleted after its design.json failed.`, deleteError);
        }

        throw error;
    }

    return { id: branchId, name, status: 'draft', versionCount: 0, pageCount: 0, updatedAt: createdAt };
}
