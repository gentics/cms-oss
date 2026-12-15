import { createSession, listSessions, type PageParams } from '@shared/services/apiService/apiService';
import type { SessionCreateBody, SessionCreated, SessionPage } from '@shared/services/apiService/genaix/types';
import { type CmsPackageStorage, deleteCmsPackage, listCmsPackages, loadCmsPackageFile } from '@shared/services/cmsApiService/cmsApiService';
import { HttpError } from '@shared/services/httpService/httpService';

/**
 * Where a template set stands: the status of its current revision (`openapi.yaml`, `DesignRevisionPart.status`).
 * `draft` until the render check passes, `verified` after it, `approved` when the plan is released, `promoted` when
 * the promotion plan has written it to the live node.
 */
export type TemplateSetStatus = 'draft' | 'verified' | 'approved' | 'promoted';

const STATUSES: readonly string[] = ['draft', 'verified', 'approved', 'promoted'];

/** A template set of the Design Studio, as far as its overview needs it. */
export interface TemplateSet {
    /** The design target's devtools package, e.g. `design-umdasch-2026-11`. */
    id: string;
    /** The design target's id, e.g. `umdasch-2026-11`. */
    name: string;
    status: TemplateSetStatus;
    /** How many versions (revisions) the set has, all deleted with it. */
    versionCount: number;
    /** When the set last changed: when its current revision was written. */
    updatedAt: Date;
}

/**
 * A design target's `design.json` (`12-design-studio-files.md` §2): its current revision and an index of all of
 * them. The only design file that changes.
 */
export interface DesignFile {
    target_id: string;
    /** The live node an approved design is promoted to. */
    source_node_id: number;
    /** The node GenAIx writes to while designing. */
    node_id: number;
    /** The original package as it was when the target was created, e.g. `base/`. */
    base: string;
    /** The id of the current revision, e.g. `r0004-7f3a`. */
    current_revision: string;
    revisions: DesignRevisionEntry[];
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

/**
 * The package storage of the design files. TEMPORARY: `files-internal` until the CMS has the private storage
 * `files-private` (Gentics TODO G1, `10-design-studio.md` §5), then that.
 */
export const DESIGN_STORAGE: CmsPackageStorage = 'files-internal';

/** Where a set's `design.json` lies in its package's `DESIGN_STORAGE` (`12-design-studio-files.md` §2). */
const DESIGN_FILE = 'design/design.json';

/**
 * The template sets, last changed first, with the sets imported in this page first (`importTemplateSet`): every
 * devtools package of the CMS (`listCmsPackages`) with a `design.json` (`DESIGN_FILE`) is a set. The files are read
 * at the same time. A package without one is no set; a `design.json` this cannot read is left out with a warning, so
 * it does not hide the other sets. Every other failure is thrown.
 */
export async function fetchTemplateSets(signal?: AbortSignal): Promise<TemplateSet[]> {
    const packages = await listCmsPackages(signal);
    const sets = await Promise.all(packages.map(async ({ name }) => {
        try {
            return readDesign(name, await loadCmsPackageFile(name, DESIGN_STORAGE, DESIGN_FILE, signal));
        } catch (error) {
            if (error instanceof HttpError && error.status === 404) {
                return null;
            }

            throw error;
        }
    }));
    const listed = sets
        .filter((set) => set !== null)
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

    return [...importedSets, ...listed];
}

// The set that the `design.json` `text` of the package `packageName` describes, or `null` (with a warning) if it is
// not JSON or lacks what the overview needs: `target_id`, and the current revision with its `status` and `at`.
// The text is not trusted to be a `DesignFile`, so only these members are read, each checked.
function readDesign(packageName: string, text: string): TemplateSet | null {
    let design: unknown;

    try {
        design = JSON.parse(text);
    } catch {
        console.warn(`Design Studio: ${packageName}/${DESIGN_FILE} is not JSON; the set is left out.`);

        return null;
    }

    const { target_id: targetId, current_revision: currentId, revisions } = (design ?? {}) as { target_id?: unknown; current_revision?: unknown; revisions?: unknown };
    const current = Array.isArray(revisions)
        ? (revisions as { id?: unknown; status?: unknown; at?: unknown }[]).find((revision) => revision?.id === currentId)
        : undefined;
    const updatedAt = typeof current?.at === 'string' ? new Date(current.at) : null;

    if (typeof targetId !== 'string' || !current || typeof current.status !== 'string' || !STATUSES.includes(current.status) || !updatedAt || Number.isNaN(updatedAt.getTime())) {
        console.warn(`Design Studio: ${packageName}/${DESIGN_FILE} has no target_id or no current revision with a known status and time; the set is left out.`);

        return null;
    }

    return {
        id: packageName,
        name: targetId,
        status: current.status as TemplateSetStatus,
        versionCount: (revisions as unknown[]).length,
        updatedAt,
    };
}

/**
 * Deletes the template set `id`: its devtools package, with every file in it (`deleteCmsPackage`). A `404` counts as
 * deleted, as the package is gone either way; every other error is thrown. A set imported in this page is only kept
 * here (`importTemplateSet`), so it is forgotten without a request.
 */
export async function deleteTemplateSet(id: string): Promise<void> {
    const imported = importedSets.findIndex((set) => set.id === id);

    if (imported >= 0) {
        importedSets.splice(imported, 1);

        return;
    }

    try {
        await deleteCmsPackage(id);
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

/**
 * Creates the template set `name` from an import of `file` (one HTML file or a ZIP, as chosen), with its first
 * version, a `draft` until its render check. Resolves the new set.
 *
 * TODO: NOT SAVED. Where an import goes is not defined yet (a CMS endpoint, or GenAIx: `POST /sessions/{id}/files`
 * with the ZIP and a message in a session with a design target, `11-design-studio-use-cases.md` §2, not implemented
 * by GenAIx yet). Until then no request is sent and `file` is not used, nor kept: the set is only kept in this page
 * (`fetchTemplateSets` lists it first) and is gone after a reload. Then: send `file` here, resolve the set the
 * answer names, and keep nothing here.
 */
export async function importTemplateSet(name: string, _file: File): Promise<TemplateSet> {
    const set: TemplateSet = {
        id: `import-${++importCount}`,
        name,
        status: 'draft',
        versionCount: 1,
        updatedAt: new Date(),
    };

    importedSets.unshift(set);

    return set;
}

// TODO: NOT SAVED (`importTemplateSet`): the sets imported since the page was loaded, last first.
const importedSets: TemplateSet[] = [];

// How many sets were imported since the page was loaded: their ids stay unique when one is deleted.
let importCount = 0;

/** TEMPORARY, for tests: forgets the sets imported in this page. */
export function resetLocalTemplateSets(): void {
    importedSets.length = 0;
    importCount = 0;
}
