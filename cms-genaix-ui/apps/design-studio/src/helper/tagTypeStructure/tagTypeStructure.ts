import type { DesignDecomposition } from '@shared/services/apiService/genaix/types';

import type { FrameElement } from '@/helper/frameEditing/frameEditing';

/** A tag type as `decomposition.json` holds it (`12-design-studio-files.md` §3). */
export type TagType = DesignDecomposition['tag_types'][number];
export type TagTypeSpot = TagType['spots'][number];
export type TagTypePart = NonNullable<TagType['parts']>[number];

/** The open template: its page type and its selectable elements in page order, as the frame lists them. */
export interface PageView {
    pageType: string;
    elements: FrameElement[];
}

/** The names new tag types and parts get, in the UI language. */
export interface TagTypeNames {
    heading: string;
    text: string;
    image: string;
    link: string;
    background: string;
    /** A new tag type, e.g. "Tag type 3". */
    tagType: (n: number) => string;
    /** A repeat list around the items of `name`, e.g. "Card list". */
    list: (name: string) => string;
}

/**
 * Why an operation is not possible (mockup `gr.noInt`, `gr.whyStatic`): `integration`, its data model comes from
 * another system; `static`, plain markup or a layout-only tag type, which must be made a tag type first; `outside`,
 * the elements lie outside the area of a tag type that has spots elsewhere too.
 */
export type BlockReason = 'integration' | 'static' | 'outside';

/** What the selection on the open page holds (mockup `hPickInfo`). */
export interface SelectionInfo {
    /** The selected elements in page order. */
    elements: FrameElement[];
    /** The tag types holding a selected element, in page order, with the spot on this page that holds it. */
    owners: { id: string; regionId: string }[];
    /** Selected elements with content (not a plain wrapper) in no tag type. */
    loose: FrameElement[];
    /** The one tag type the selection is exactly (all its elements of one spot, nothing else); else `null`. */
    whole: string | null;
}

/** A part's place for the area itself, as `element` (the area is the part, e.g. a heading grouped on its own). */
const SCOPE = ':scope';
const STEP = ' > ';

type PartKind = 'heading' | 'text' | 'image' | 'link' | 'background';

/** What an element is as a part; `null` for a plain wrapper, which only holds the parts. */
function partKind(element: FrameElement): PartKind | null {
    if (element.kind === 'container') {
        return element.hasBackground ? 'background' : null;
    }

    return element.kind;
}

/**
 * What a part of the kind may hold (`field_types`), the mockup's defaults (`SEM_ALLOWED`, decided 2026-12-21): its
 * first entry tells the kinds apart when parts are compared.
 */
const FIELD_TYPES: Record<PartKind, string[]> = {
    heading: ['string', 'text'],
    text: ['text', 'html'],
    image: ['image'],
    background: ['image'],
    link: ['link'],
};

/** What a part at the element may hold by default (`FIELD_TYPES`); a plain wrapper's as text. */
export function defaultFieldTypes(element: FrameElement): string[] {
    return [...FIELD_TYPES[partKind(element) ?? 'text']];
}

function fieldType(kind: PartKind) {
    return FIELD_TYPES[kind][0];
}

/** The innermost selector holding all of them: their paths' common steps (the paths are `FrameElement.selector`). */
export function commonArea(selectors: string[]): string {
    const [first = ['body'], ...rest] = selectors.map((selector) => selector.split(STEP));
    let length = first.length;

    for (const other of rest) {
        let index = 0;

        while (index < length && index < other.length && other[index] === first[index]) {
            index++;
        }

        length = index;
    }

    return first.slice(0, length).join(STEP) || 'body';
}

/** `selector` relative to `area`, which holds it, as a part's `element`. */
function relative(area: string, selector: string) {
    return selector === area ? SCOPE : selector.slice(area.length + STEP.length);
}

/** The full selector of a part's `element` in `area`, without its attribute (`img@src`). */
export function absolute(area: string, element: string) {
    const [path] = element.split('@');

    return path === SCOPE ? area : `${area}${STEP}${path}`;
}

function partElement(area: string, element: FrameElement) {
    return relative(area, element.selector) + (element.tag === 'img' ? '@src' : '');
}

export function isOnPage(spot: TagTypeSpot, view: PageView) {
    return spot.page_type === view.pageType || spot.page_type === '*';
}

/** The tag types with a place on a template (its page type), as the layers tree and the overview count them. */
export function tagTypesOn(tagTypes: TagType[], pageType: string) {
    return tagTypes.filter((tagType) => tagType.spots.some((entry) => isOnPage(entry, { pageType, elements: [] })));
}

function nextNumber(ids: string[], prefix: string) {
    let max = 0;

    for (const id of ids) {
        const number = id.startsWith(prefix) ? Number(id.slice(prefix.length)) : Number.NaN;

        if (Number.isSafeInteger(number)) {
            max = Math.max(max, number);
        }
    }

    return max + 1;
}

function nextRegion(tagTypes: TagType[]) {
    return `rg-${nextNumber(tagTypes.flatMap((tagType) => tagType.spots.map((spot) => spot.region_id)), 'rg-')}`;
}

function spot(regionId: string, pageType: string, selector: string, missing: string[] = []): TagTypeSpot {
    return missing.length ? { region_id: regionId, page_type: pageType, selector, missing_parts: missing } : { region_id: regionId, page_type: pageType, selector };
}

/**
 * The tag types with each spot on every page (`page_type: '*'`) replaced by one spot per page type of `pageTypes`
 * (the set's templates), the first keeping its region id, as the mockup has a place per template only (decided
 * 2026-12-18). The operations, which change a tag type on the open page, then never meet such a spot. Unchanged
 * without page types.
 */
export function expandEverywhere(tagTypes: TagType[], pageTypes: string[]): TagType[] {
    if (!pageTypes.length) {
        return tagTypes;
    }

    let region = nextNumber(tagTypes.flatMap((tagType) => tagType.spots.map((entry) => entry.region_id)), 'rg-');

    return tagTypes.map((tagType) => !tagType.spots.some((entry) => entry.page_type === '*') ? tagType : {
        ...tagType,
        spots: tagType.spots.flatMap((entry) => entry.page_type !== '*' ? [entry] : pageTypes.map((pageType, index) => (
            spot(index === 0 ? entry.region_id : `rg-${region++}`, pageType, entry.selector, entry.missing_parts)
        ))),
    });
}

/** `name`, or with " 2", " 3" … when a part has it already. */
function freeName(name: string, taken: Set<string>) {
    let result = name;

    for (let n = 2; taken.has(result); n++) {
        result = `${name} ${n}`;
    }

    taken.add(result);

    return result;
}

/**
 * One part per element with content, in page order; ids and names go on from `existing`. Each is editable, with the
 * element's text as its `value`: the sample the preview shows until GenAIx renders editors' content (decided 2026-12-22).
 */
function partsFor(area: string, elements: FrameElement[], names: TagTypeNames, existing: TagTypePart[]): TagTypePart[] {
    const taken = new Set(existing.map((part) => part.name));
    let number = nextNumber(existing.map((part) => part.id), 'p');

    return elements.flatMap((element) => {
        const kind = partKind(element);

        return kind ? [{
            id: `p${number++}`,
            name: freeName(names[kind], taken),
            element: partElement(area, element),
            field_types: [...FIELD_TYPES[kind]],
            editors: 'editable' as const,
            ...(element.text.trim() ? { value: element.text.trim() } : {}),
        }] : [];
    });
}

export function inPageOrder(view: PageView, elements: FrameElement[]) {
    const order = new Map(view.elements.map((element, index) => [element.selector, index]));

    return elements.slice().sort((a, b) => (order.get(a.selector) ?? 0) - (order.get(b.selector) ?? 0));
}

/**
 * Which tag type holds each element of the open page, by selector: the elements of its parts on its spots here, or
 * the area of a layout-only tag type (which has no parts).
 */
export function placedOn(tagTypes: TagType[], view: PageView) {
    const placed = new Map<string, { id: string; regionId: string; partId: string | null }>();

    for (const tagType of tagTypes) {
        for (const item of tagType.spots.filter((entry) => isOnPage(entry, view))) {
            if (tagType.kind === 'layout_only') {
                placed.set(item.selector, { id: tagType.id, regionId: item.region_id, partId: null });
            }

            for (const part of tagType.parts ?? []) {
                if (!item.missing_parts?.includes(part.id)) {
                    placed.set(absolute(item.selector, part.element), { id: tagType.id, regionId: item.region_id, partId: part.id });
                }
            }
        }
    }

    return placed;
}

export function selectionInfo(tagTypes: TagType[], view: PageView, selected: FrameElement[]): SelectionInfo {
    const elements = inPageOrder(view, selected);
    const placed = placedOn(tagTypes, view);
    const owners: SelectionInfo['owners'] = [];
    const loose: FrameElement[] = [];

    for (const element of elements) {
        const owner = placed.get(element.selector);

        if (owner && !owners.some((entry) => entry.id === owner.id)) {
            owners.push({ id: owner.id, regionId: owner.regionId });
        } else if (!owner && partKind(element)) {
            loose.push(element);
        }
    }

    let whole: string | null = null;

    if (owners.length === 1 && loose.length === 0) {
        const [{ id, regionId }] = owners;
        const ownSelectors = Array.from(placed).filter(([, owner]) => owner.id === id && owner.regionId === regionId).map(([selector]) => selector);
        const chosen = new Set(elements.map((element) => element.selector));

        whole = ownSelectors.every((selector) => chosen.has(selector)) ? id : null;
    }

    return { elements, owners, loose, whole };
}

/**
 * The tag types tidied after a change (mockup `hTidy`): a part no spot has any more goes, a spot that has none of the
 * parts goes, a tag type with content but no parts left or without spots goes, and a list whose item went keeps its
 * own parts as a tag type of its own.
 */
export function tidy(tagTypes: TagType[]): TagType[] {
    const kept = tagTypes.flatMap((tagType) => {
        const parts = tagType.parts ?? [];
        const keptParts = parts.filter((part) => tagType.spots.some((entry) => !entry.missing_parts?.includes(part.id)));
        const ids = new Set(keptParts.map((part) => part.id));

        if (parts.length > 0 && keptParts.length === 0 && tagType.kind !== 'list') {
            return [];
        }

        const spots = tagType.spots
            .map((entry) => spot(entry.region_id, entry.page_type, entry.selector, (entry.missing_parts ?? []).filter((id) => ids.has(id))))
            .filter((entry) => keptParts.length === 0 || (entry.missing_parts?.length ?? 0) < keptParts.length);

        return spots.length ? [{ ...tagType, parts: keptParts, spots }] : [];
    });
    const ids = new Set(kept.map((tagType) => tagType.id));

    return kept.map((tagType) => {
        if (tagType.kind !== 'list' || (tagType.item && ids.has(tagType.item))) {
            return tagType;
        }

        const { item: _item, ...rest } = tagType;

        return { ...rest, kind: rest.parts?.length ? 'content' : 'layout_only' };
    });
}

/**
 * Takes the elements out of their tag types on this page (mockup `hDetach`). A tag type with spots elsewhere keeps
 * the part, which this spot then misses (`missing_parts`); otherwise the part goes.
 */
export function takeOut(tagTypes: TagType[], view: PageView, selectors: string[]): TagType[] {
    const taken = new Set(selectors);

    return tidy(tagTypes.map((tagType) => ({
        ...tagType,
        spots: tagType.spots.flatMap((entry) => {
            if (!isOnPage(entry, view)) {
                return [entry];
            }

            if (tagType.kind === 'layout_only') {
                return taken.has(entry.selector) ? [] : [entry];
            }

            const missing = (tagType.parts ?? []).filter((part) => entry.missing_parts?.includes(part.id) || taken.has(absolute(entry.selector, part.element)));

            return [spot(entry.region_id, entry.page_type, entry.selector, missing.map((part) => part.id))];
        }),
    })));
}

/**
 * A new tag type from the selection (mockup `hMakeGroup`, key G): its area is the innermost element holding all of
 * them, a part for each element with content; without any, it is layout only. The elements leave the tag types they
 * were in, which splits those. A selection that is exactly one tag type changes nothing. The new tag type is
 * unconfirmed (mockup `ok: false`) until the designer confirms it in its settings.
 */
export function group(tagTypes: TagType[], view: PageView, selected: FrameElement[], names: TagTypeNames): { tagTypes: TagType[]; id: string } {
    const info = selectionInfo(tagTypes, view, selected);

    if (info.whole) {
        return { tagTypes, id: info.whole };
    }

    const rest = takeOut(tagTypes, view, info.elements.map((element) => element.selector));
    const number = nextNumber(tagTypes.map((tagType) => tagType.id), 'tt-');
    const area = commonArea(info.elements.map((element) => element.selector));
    const parts = partsFor(area, info.elements, names, []);
    const tagType: TagType = {
        id: `tt-${number}`,
        name: names.tagType(number),
        kind: parts.length ? 'content' : 'layout_only',
        reusable: false,
        confirmed: false,
        source: 'hand',
        spots: [spot(nextRegion(tagTypes), view.pageType, area)],
        parts,
    };

    return { tagTypes: [...rest, tagType], id: tagType.id };
}

/**
 * Adds the loose elements to the tag type (mockup `hAddTo`). Its area on this page grows to hold them, which only a
 * tag type without spots elsewhere may (`outside`); on its other spots the new parts are missing.
 */
export function addTo(tagTypes: TagType[], view: PageView, id: string, regionId: string, loose: FrameElement[], names: TagTypeNames): TagType[] {
    return tagTypes.map((tagType) => {
        const own = tagType.spots.find((entry) => entry.region_id === regionId);

        if (tagType.id !== id || !own) {
            return tagType;
        }

        const elements = inPageOrder(view, loose);
        const area = commonArea([own.selector, ...elements.map((element) => element.selector)]);
        const parts = (tagType.parts ?? []).map((part) => ({ ...part, element: area === own.selector ? part.element : relative(area, absolute(own.selector, part.element)) + (part.element.includes('@') ? `@${part.element.split('@')[1]}` : '') }));
        const added = partsFor(area, elements, names, parts);

        return {
            ...tagType,
            kind: tagType.kind === 'layout_only' && added.length ? 'content' : tagType.kind,
            parts: [...parts, ...added],
            spots: tagType.spots.map((entry) => entry === own ? spot(entry.region_id, entry.page_type, area, entry.missing_parts)
                : spot(entry.region_id, entry.page_type, entry.selector, [...(entry.missing_parts ?? []), ...added.map((part) => part.id)])),
        };
    });
}

/** Whether `addTo` would move the area of a tag type that has spots elsewhere too. */
function movesSharedArea(tagTypes: TagType[], id: string, regionId: string, loose: FrameElement[]) {
    const tagType = tagTypes.find((entry) => entry.id === id);
    const own = tagType?.spots.find((entry) => entry.region_id === regionId);

    return Boolean(tagType && own && tagType.spots.length > 1 && commonArea([own.selector, ...loose.map((element) => element.selector)]) !== own.selector);
}

/**
 * Dissolves the tag types on this page (mockup `hDissolve`, Shift+G): their spots here go; one with spots elsewhere
 * stays there. The items of a dissolved list stay tag types of their own.
 */
export function dissolve(tagTypes: TagType[], view: PageView, ids: string[]): TagType[] {
    return tidy(tagTypes.map((tagType) => ids.includes(tagType.id) ? { ...tagType, spots: tagType.spots.filter((entry) => !isOnPage(entry, view)) } : tagType));
}

/**
 * Combines tag types into a new one (mockup `hMergePicked`): their parts one after the other (a name taken gets " 2"),
 * named after the first. On this page their spots become one, the innermost area holding them. On another page they
 * become one too when each has one spot there, placed alike; otherwise they stay tag types of their own there
 * (`alsoAloneOn`), as a part's `element` is the same on every spot. The combined tag type is unconfirmed.
 */
export function combine(tagTypes: TagType[], view: PageView, owners: SelectionInfo['owners'], names: TagTypeNames): { tagTypes: TagType[]; id: string } {
    const members = owners.flatMap(({ id, regionId }) => {
        const tagType = tagTypes.find((entry) => entry.id === id);
        const own = tagType?.spots.find((entry) => entry.region_id === regionId);

        return tagType && own ? [{ tagType, own }] : [];
    });
    const area = commonArea(members.map(({ own }) => own.selector));
    const taken = new Set<string>();
    // The new part of each member's part.
    const partIds = new Map<string, string>();
    let number = 1;
    const parts: TagTypePart[] = members.flatMap(({ tagType, own }) => (tagType.parts ?? []).map((part) => {
        const id = `p${number++}`;
        const [, attribute] = part.element.split('@');

        partIds.set(`${tagType.id}/${part.id}`, id);

        return { ...part, id, name: freeName(part.name, taken), element: relative(area, absolute(own.selector, part.element)) + (attribute ? `@${attribute}` : '') };
    }));
    const missingOf = (tagType: TagType, entry: TagTypeSpot) => (entry.missing_parts ?? []).map((partId) => partIds.get(`${tagType.id}/${partId}`) ?? '');
    const consumed = new Set(members.map(({ own }) => own));
    const isEverywhere = members.every(({ own }) => own.page_type === '*');
    let region = nextNumber(tagTypes.flatMap((tagType) => tagType.spots.map((entry) => entry.region_id)), 'rg-');
    const spots = [spot(`rg-${region++}`, isEverywhere ? '*' : view.pageType, area, members.flatMap(({ tagType, own }) => missingOf(tagType, own)))];

    // The other pages where each member has one spot, placed as here.
    const pages = isEverywhere ? [] : Array.from(new Set(members.flatMap(({ tagType }) => tagType.spots.map((entry) => entry.page_type))))
        .filter((pageType) => pageType !== view.pageType && pageType !== '*');

    for (const pageType of pages) {
        const there = members.map(({ tagType }) => tagType.spots.filter((entry) => entry.page_type === pageType));

        if (there.every((list) => list.length === 1)) {
            const thereArea = commonArea(there.map(([entry]) => entry.selector));

            if (members.every(({ own }, index) => relative(thereArea, there[index][0].selector) === relative(area, own.selector))) {
                there.forEach(([entry]) => consumed.add(entry));
                spots.push(spot(`rg-${region++}`, pageType, thereArea, members.flatMap(({ tagType }, index) => missingOf(tagType, there[index][0]))));
            }
        }
    }

    const id = `tt-${nextNumber(tagTypes.map((tagType) => tagType.id), 'tt-')}`;
    const combined: TagType = {
        id,
        name: members[0]?.tagType.name ?? names.tagType(1),
        kind: parts.length ? 'content' : 'layout_only',
        reusable: false,
        confirmed: false,
        source: 'hand',
        spots,
        parts,
    };
    const rest = tidy(tagTypes.map((tagType) => ({ ...tagType, spots: tagType.spots.filter((entry) => !consumed.has(entry)) })));

    return { tagTypes: [...rest, combined], id };
}

/** The tag types to combine that would stay on their own on other pages (mockup `gr.alsoOn`), with those pages. */
export function alsoAloneOn(tagTypes: TagType[], view: PageView, owners: SelectionInfo['owners'], names: TagTypeNames) {
    const after = combine(tagTypes, view, owners, names).tagTypes;

    return owners.flatMap(({ id }) => {
        const tagType = after.find((entry) => entry.id === id);

        return tagType ? [{ name: tagType.name, pages: Array.from(new Set(tagType.spots.map((entry) => entry.page_type))) }] : [];
    });
}

/** The tag and first class of the area of a tag type's spot: from the open page when it is there, else its selector. */
function areaShape(tagType: TagType, view: PageView) {
    const bySelector = new Map(view.elements.map((element) => [element.selector, element]));
    const here = tagType.spots.map((entry) => bySelector.get(entry.selector)).find(Boolean);

    if (here) {
        return { tag: here.tag, className: here.className as string | null };
    }

    const step = tagType.spots[0]?.selector.split(STEP).at(-1) ?? '';
    const [tag] = step.split(/[.:]/);
    const className = /^[^.:]+\.([^.:]+)$/.exec(step)?.[1] ?? null;

    return { tag, className };
}

/**
 * How the selection would be one more spot of `tagType` (mockup `hLinkCore`): its area, built like the tag type's
 * (same tag, same first class where known), and each element with content one of its parts, of the same kind; at
 * least one part. The parts it lacks are its `missing_parts`.
 */
function linkMatch(tagType: TagType, view: PageView, elements: FrameElement[]) {
    const content = elements.filter((element) => partKind(element));
    const parts = tagType.parts ?? [];

    if (tagType.kind !== 'content' || !content.length || !parts.length) {
        return null;
    }

    const area = commonArea(elements.map((element) => element.selector));
    const areaElement = view.elements.find((element) => element.selector === area);
    const shape = areaShape(tagType, view);

    if (!areaElement || areaElement.tag !== shape.tag || (shape.className !== null && areaElement.className !== shape.className)) {
        return null;
    }

    if (tagType.spots.some((entry) => isOnPage(entry, view) && entry.selector === area)) {
        return null;
    }

    const found = new Set<string>();

    for (const element of content) {
        const part = parts.find((entry) => entry.element === partElement(area, element) && entry.field_types?.[0] === fieldType(partKind(element) as PartKind));

        if (!part) {
            return null;
        }

        found.add(part.id);
    }

    return { area, missing: parts.filter((part) => !found.has(part.id)).map((part) => part.id) };
}

/** The tag types the selection is built like, to link it to ("Same as …", key L). */
export function linkCandidates(tagTypes: TagType[], view: PageView, selected: FrameElement[]): string[] {
    const info = selectionInfo(tagTypes, view, selected);

    return tagTypes.filter((tagType) => !info.owners.some((owner) => owner.id === tagType.id) && linkMatch(tagType, view, info.elements)).map((tagType) => tagType.id);
}

/** Makes the selection one more spot of the tag type; its elements leave the tag types they were in. */
export function link(tagTypes: TagType[], view: PageView, selected: FrameElement[], id: string): TagType[] {
    const target = tagTypes.find((tagType) => tagType.id === id);
    const elements = inPageOrder(view, selected);
    const match = target && linkMatch(target, view, elements);

    if (!match) {
        return tagTypes;
    }

    const region = nextRegion(tagTypes);
    const rest = takeOut(tagTypes, view, elements.map((element) => element.selector));

    return rest.map((tagType) => tagType.id === id ? { ...tagType, spots: [...tagType.spots, spot(region, view.pageType, match.area, match.missing)] } : tagType);
}

/**
 * Areas on this page built like a tag type that are no spot yet, to link with a click (mockup `hFindAlike`, ghost
 * frames): every part found, of its kind, in no tag type. Only for a tag type whose area has a first class or that has
 * two parts or more, as one heading alone is like every other heading.
 */
export function lookAlikes(tagTypes: TagType[], view: PageView): { id: string; area: FrameElement }[] {
    const placed = placedOn(tagTypes, view);
    const bySelector = new Map(view.elements.map((element) => [element.selector, element]));
    const found: { id: string; area: FrameElement }[] = [];
    const claimed = new Set<string>();

    for (const tagType of tagTypes) {
        const parts = tagType.parts ?? [];
        const shape = areaShape(tagType, view);

        if (tagType.kind !== 'content' || !parts.length || (!shape.className && parts.length < 2)) {
            continue;
        }

        for (const area of view.elements) {
            if (area.tag !== shape.tag || (shape.className !== null && area.className !== shape.className) || placed.has(area.selector) || claimed.has(area.selector)
                || tagType.spots.some((entry) => isOnPage(entry, view) && entry.selector === area.selector)) {
                continue;
            }

            const elements = parts.map((part) => bySelector.get(absolute(area.selector, part.element)));

            if (elements.every((element, index) => element && !placed.has(element.selector) && !claimed.has(element.selector) && partKind(element) && fieldType(partKind(element) as PartKind) === parts[index].field_types?.[0])) {
                found.push({ id: tagType.id, area });
                claimed.add(area.selector);
                elements.forEach((element) => claimed.add((element as FrameElement).selector));
            }
        }
    }

    return found;
}

/**
 * Links every look-alike of the tag type on this page (`lookAlikes`) as one more place of it, in one step (mockup
 * `hLinkAllAlike`, which also searches the other templates; here only the open one).
 */
export function linkAll(tagTypes: TagType[], view: PageView, id: string): TagType[] {
    const tagType = tagTypes.find((candidate) => candidate.id === id);

    if (!tagType) {
        return tagTypes;
    }

    return lookAlikes(tagTypes, view)
        .filter((found) => found.id === id)
        .reduce((next, found) => link(next, view, lookAlikeElements(tagType, view, found.area), id), tagTypes);
}

/**
 * The elements of `area` (it and what lies in it) that a link of the area to the tag type takes: its parts' elements
 * and the area itself.
 */
export function lookAlikeElements(tagType: TagType, view: PageView, area: FrameElement): FrameElement[] {
    const bySelector = new Map(view.elements.map((element) => [element.selector, element]));

    return [area, ...(tagType.parts ?? []).flatMap((part) => {
        const element = bySelector.get(absolute(area.selector, part.element));

        return element && element !== area ? [element] : [];
    })];
}

/**
 * Repeated items in the selection (mockup `hFindRepeats`): the most siblings of one tag and first class, built alike
 * (the same elements below them, of the same kinds), each selected itself or with everything in it, in no tag type.
 * Each item with what lies in it, in page order; `null` without two.
 */
export function findRepeats(tagTypes: TagType[], view: PageView, selected: FrameElement[]): FrameElement[][] | null {
    if (selected.length < 2) {
        return null;
    }

    const chosen = new Set(selected.map((element) => element.selector));
    const placed = placedOn(tagTypes, view);
    const inside = (item: FrameElement) => view.elements.filter((element) => element.selector.startsWith(item.selector + STEP));
    const isPicked = (item: FrameElement) => {
        const below = inside(item);

        return chosen.has(item.selector) || (below.length > 0 && below.every((element) => chosen.has(element.selector)));
    };
    const shapeOf = (item: FrameElement) => inside(item).map((element) => `${relative(item.selector, element.selector)}|${element.kind}`).join(';');
    const siblings = new Map<string, FrameElement[]>();

    for (const element of view.elements) {
        const key = `${element.parentId ?? ''}/${element.tag}.${element.className}`;

        siblings.set(key, [...(siblings.get(key) ?? []), element]);
    }

    let best: FrameElement[] = [];

    for (const list of siblings.values()) {
        const byShape = new Map<string, FrameElement[]>();

        for (const item of list.filter(isPicked)) {
            const key = shapeOf(item);

            byShape.set(key, [...(byShape.get(key) ?? []), item]);
        }

        for (const same of byShape.values()) {
            if (same.length >= 2 && same.length > best.length) {
                best = same;
            }
        }
    }

    const items = best.map((item) => [item, ...inside(item)]);

    return items.length >= 2 && !items.flat().some((element) => placed.has(element.selector)) ? items : null;
}

/**
 * The repeated items as a list (mockup `hMakeRepeatList`): the first item becomes a tag type, the others its spots,
 * and a `list` tag type repeating it holds them, with a part for each other selected element with content (e.g. the
 * heading above them). Both are unconfirmed.
 */
export function makeRepeatList(tagTypes: TagType[], view: PageView, selected: FrameElement[], items: FrameElement[][], names: TagTypeNames): { tagTypes: TagType[]; id: string } {
    const first = group(tagTypes, view, items[0], names);
    let next = first.tagTypes;

    for (const item of items.slice(1)) {
        next = link(next, view, item, first.id);
    }

    const inItems = new Set(items.flat().map((element) => element.selector));
    const extras = inPageOrder(view, selected.filter((element) => !inItems.has(element.selector)));
    const area = commonArea([...items.flat(), ...extras].map((element) => element.selector));
    const number = nextNumber(next.map((tagType) => tagType.id), 'tt-');
    const itemName = next.find((tagType) => tagType.id === first.id)?.name ?? '';
    const list: TagType = {
        id: `tt-${number}`,
        name: names.list(itemName),
        kind: 'list',
        item: first.id,
        reusable: false,
        confirmed: false,
        source: 'hand',
        spots: [spot(nextRegion(next), view.pageType, area)],
        parts: partsFor(area, extras, names, []),
    };

    return { tagTypes: [...takeOut(next, view, extras.map((element) => element.selector)), list], id: list.id };
}

/** The operations on a selection; `edit` opens a tag type's settings. */
export type TagTypeOperation = 'group' | 'addTo' | 'combine' | 'link' | 'takeOut' | 'dissolve' | 'edit';

/** Why the operation is not possible on the selection (mockup `gr.noInt`, `gr.whyStatic`); `null` when it is. */
export function blockedBy(operation: TagTypeOperation, tagTypes: TagType[], info: SelectionInfo): BlockReason | null {
    const kinds = info.owners.map(({ id }) => tagTypes.find((tagType) => tagType.id === id)?.kind);

    // Its settings stay open to it (decided 2026-12-21).
    if (kinds.includes('integration') && operation !== 'edit') {
        return 'integration';
    }

    if ((operation === 'combine' || operation === 'link') && (kinds.includes('layout_only') || (operation === 'combine' && info.loose.length > 0))) {
        return 'static';
    }

    if (operation === 'addTo' && info.owners.length === 1 && movesSharedArea(tagTypes, info.owners[0].id, info.owners[0].regionId, info.loose)) {
        return 'outside';
    }

    return null;
}
