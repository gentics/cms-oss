import type { Plan } from '@shared/services/apiService/genaix/types';

/** The folder of a devtools package's `files-internal` storage that holds its guidelines. */
export const GUIDELINES_DIR = 'guidelines';

// An optional priority: digits and the first `_`, before the name.
const PRIO = /^(\d+)_(.*)$/;

// `<name>.md` or `<name>.default.md`. A name never starts with `.`, so `10_.default.md` is no guideline
// named `.default`.
const FILE_NAME = /^([^.].*?)(\.default)?\.md$/;

const DEFAULT_SUFFIX = '.default';

/** One guideline: a Markdown file in `files-internal/guidelines/` of a devtools package. */
export interface Guideline {
    /** `<package>/<name>`, plus `.default` for a default guideline: the id in `SessionContext.guidelines`. */
    slug: string;
    package: string;
    name: string;
    /** The number before the first `_`, if the file name has one; not part of the slug. */
    prio?: number;
    /** A default guideline applies to every session of the package's nodes; any other is added by the user. */
    isDefault: boolean;
    /** The file in the package's `files-internal/guidelines/`, e.g. `tone-of-voice.default.md` or `10_tone-of-voice.default.md`. */
    fileName: string;
}

/** The slug of the guideline `name` of `packageName`. */
export function guidelineSlug(packageName: string, name: string, isDefault: boolean): string {
    return `${packageName}/${name}${isDefault ? DEFAULT_SUFFIX : ''}`;
}

/**
 * The guideline that the file `fileName` (the last path segment, e.g. `tone-of-voice.default.md`) of
 * `packageName` is, or `undefined` for a file whose name does not follow `[<prio>_]<name>[.default].md`.
 * With a priority, the name is what follows it: `10_tone-of-voice.md` is `tone-of-voice`.
 */
export function guidelineFromFile(packageName: string, fileName: string): Guideline | undefined {
    const [, prio, rest] = PRIO.exec(fileName) ?? [undefined, undefined, fileName];
    const match = FILE_NAME.exec(rest!);

    if (!match) {
        return undefined;
    }

    const [, name, defaultSuffix] = match;
    const isDefault = defaultSuffix !== undefined;

    return {
        slug: guidelineSlug(packageName, name!, isDefault),
        package: packageName,
        name: name!,
        ...(prio !== undefined && { prio: Number(prio) }),
        isDefault,
        fileName,
    };
}

/** The path of a guideline's file in its package's `files-internal` storage. */
export function guidelinePath({ fileName }: Pick<Guideline, 'fileName'>): string {
    return `${GUIDELINES_DIR}/${fileName}`;
}

/**
 * What a slug says by itself: its package (up to the first `/`), its name and whether it is a default
 * guideline. Enough to name a guideline whose file no longer exists. `undefined` for an id that is no
 * `<package>/<name>` slug.
 */
export function parseGuidelineSlug(slug: string): Pick<Guideline, 'package' | 'name' | 'isDefault'> | undefined {
    const separator = slug.indexOf('/');

    if (separator <= 0 || separator === slug.length - 1) {
        return undefined;
    }

    const rest = slug.slice(separator + 1);
    const isDefault = rest.endsWith(DEFAULT_SUFFIX) && rest.length > DEFAULT_SUFFIX.length;

    return { package: slug.slice(0, separator), name: isDefault ? rest.slice(0, -DEFAULT_SUFFIX.length) : rest, isDefault };
}

/** The name of the guideline `slug` names (`corporate/seo-basics` → `seo-basics`), else the slug itself. */
export function guidelineName(slug: string): string {
    return parseGuidelineSlug(slug)?.name ?? slug;
}

/**
 * The guidelines by `prio`, lowest first, those without one after them, then by slug; of guidelines with
 * the same slug (`10_seo.md` and `seo.md` in one package) the first only.
 */
export function sortGuidelines(guidelines: Guideline[]): Guideline[] {
    const byPrio = (guideline: Guideline) => guideline.prio ?? Number.POSITIVE_INFINITY;
    const sorted = [...guidelines].sort((a, b) => byPrio(a) - byPrio(b) || a.slug.localeCompare(b.slug));

    return sorted.filter((guideline, index) => sorted.findIndex(({ slug }) => slug === guideline.slug) === index);
}

/** The ids of `guidelines` that name no guideline in `known`: guidelines removed or renamed since. */
export function unknownGuidelines(guidelines: string[], known: Guideline[]): string[] {
    const slugs = new Set(known.map(({ slug }) => slug));

    return guidelines.filter((slug) => !slugs.has(slug));
}

/** The guideline a plan works on (`planGuideline`). */
export interface PlanGuideline {
    /** Its id, `<package>/<name>[.default]`. */
    slug: string;
    /** The plan created it (a `create` item whose write completed), rather than edits one that was there. */
    isCreated: boolean;
}

/**
 * The guideline `plan` works on: the first of its top-level items (no `parent`, not `removed`) whose
 * object is a guideline, the one it created (`created`) or acts on (`target`), as a `ContextReference`
 * of type `guideline`. A guideline the plan is still to create (`creates` of type `guideline`, rc.6)
 * has no id yet, so it counts once written. None for a plan on other objects.
 */
export function planGuideline(plan: Plan): PlanGuideline | undefined {
    for (const item of plan.items) {
        if (item.parent !== undefined || item.status === 'removed') {
            continue;
        }

        const ref = [item.created, item.target].find((candidate) => candidate?.type === 'guideline');

        if (ref) {
            return { slug: String(ref.id), isCreated: item.kind === 'create' && ref === item.created };
        }
    }

    return undefined;
}
