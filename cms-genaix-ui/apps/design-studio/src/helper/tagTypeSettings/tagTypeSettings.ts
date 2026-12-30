import { type TagType, type TagTypePart, tidy } from '@/helper/tagTypeStructure/tagTypeStructure';

/** The longest name `decomposition.json` takes (`tag_types[].name`, `maxLength`). */
export const NAME_MAX_LENGTH = 100;

/** The kinds the settings switch between (mockup "Typ": Nur Layout, Inhalt, Externe Daten); a list keeps its kind. */
export type SettableKind = 'layout_only' | 'content' | 'integration';

/**
 * The connection a tag type switched to external data gets (mockup `setcls`: its example system `kunde-events`, decided
 * 2026-12-21), as the Studio has no list of the integrations there are.
 */
export const EXAMPLE_INTEGRATION: NonNullable<TagType['target']> = { type: 'integration', integration: 'kunde-events', operation: 'list' };

/** The input types an input field of external data can have (mockup `INPUT_TYPES`). */
export const INPUT_TYPES = ['text', 'email', 'password', 'number', 'tel', 'url', 'date', 'time', 'checkbox', 'radio', 'file'] as const;

export type InputType = typeof INPUT_TYPES[number];

/**
 * What a part of external data is to the external service (mockup `hRole`): an input field of a type, which visitors
 * may have to fill (`isRequired`), its submit button, or a display. `decomposition.json` has no field for it, so it is
 * saved as the part's `field_types` (decided 2026-12-21): `['input:<type>']` (with `'required'`), `['button']`,
 * `['output']`.
 */
export type ExternalRole = { role: 'input'; inputType: InputType; isRequired: boolean } | { role: 'button' } | { role: 'output' };

/** A part's role; without one saved, a link is the button and anything else a display (mockup `hRole`). */
export function roleOf(part: TagTypePart): ExternalRole {
    const types = part.field_types ?? [];
    const input = types.find((type) => type.startsWith('input:'))?.slice('input:'.length);

    if (input && (INPUT_TYPES as readonly string[]).includes(input)) {
        return { role: 'input', inputType: input as InputType, isRequired: types.includes('required') };
    }

    if (types.includes('button')) {
        return { role: 'button' };
    }

    if (types.includes('output')) {
        return { role: 'output' };
    }

    return types.includes('link') ? { role: 'button' } : { role: 'output' };
}

/** The `field_types` a role is saved as. */
export function roleTypes(role: ExternalRole): string[] {
    if (role.role === 'input') {
        return role.isRequired ? [`input:${role.inputType}`, 'required'] : [`input:${role.inputType}`];
    }

    return [role.role];
}

/** Gives a part of external data its role; editors cannot change it (`fixed`, without a value). */
export function setPartRole(tagTypes: TagType[], id: string, partId: string, role: ExternalRole): TagType[] {
    return changePart(tagTypes, id, partId, ({ value: _value, ...part }) => ({ ...part, editors: 'fixed', field_types: roleTypes(role) }));
}

function changeTagType(tagTypes: TagType[], id: string, update: (tagType: TagType) => TagType) {
    return tagTypes.map((tagType) => tagType.id === id ? update(tagType) : tagType);
}

function changePart(tagTypes: TagType[], id: string, partId: string, update: (part: TagTypePart) => TagTypePart) {
    return changeTagType(tagTypes, id, (tagType) => ({ ...tagType, parts: (tagType.parts ?? []).map((part) => part.id === partId ? update(part) : part) }));
}

/** Renames the tag type; an empty name keeps the old one (mockup `bname`), a longer one is cut to the limit. */
export function rename(tagTypes: TagType[], id: string, name: string): TagType[] {
    const trimmed = name.trim().slice(0, NAME_MAX_LENGTH);

    return trimmed ? changeTagType(tagTypes, id, (tagType) => ({ ...tagType, name: trimmed })) : tagTypes;
}

/** Puts the tag type in the editors' toolkit (`true`) or builds it into its spot only (`reusable`). */
export function setReusable(tagTypes: TagType[], id: string, reusable: boolean): TagType[] {
    return changeTagType(tagTypes, id, (tagType) => ({ ...tagType, reusable }));
}

/** Whether the tag type's kind can be switched to `kind`: between layout only, content and external data; content needs parts. */
export function canSetKind(tagType: TagType, kind: SettableKind) {
    return tagType.kind !== 'list' && (kind !== 'content' || Boolean(tagType.parts?.length));
}

/**
 * Switches the kind (mockup `setcls`); the parts stay, so switching back brings them back. External data gets the
 * example connection unless it has one (`EXAMPLE_INTEGRATION`), and each part its role (`roleOf`), fixed for editors;
 * another kind drops the connection, as it describes only external data, and its parts become editable again, holding
 * what `fieldTypesOf` says (the defaults of the part's element on the page), else a link (a button) or text.
 */
export function setKind(tagTypes: TagType[], id: string, kind: SettableKind, fieldTypesOf: (part: TagTypePart) => string[] | undefined = () => undefined): TagType[] {
    return changeTagType(tagTypes, id, (tagType) => {
        if (!canSetKind(tagType, kind) || tagType.kind === kind) {
            return tagType;
        }

        const { target, ...rest } = tagType;

        if (kind === 'integration') {
            const parts = rest.parts?.map((part) => ({ ...withoutValue(part), editors: 'fixed' as const, field_types: roleTypes(roleOf(part)) }));

            return { ...rest, kind, ...(parts ? { parts } : {}), target: target?.type === 'integration' ? target : EXAMPLE_INTEGRATION };
        }

        const parts = tagType.kind === 'integration'
            ? rest.parts?.map((part) => ({ ...withoutValue(part), editors: 'editable' as const, field_types: fieldTypesOf(part) ?? (roleOf(part).role === 'button' ? ['link'] : ['text', 'html']) }))
            : rest.parts;
        const changed = { ...rest, kind, ...(parts ? { parts } : {}) };

        return target && target.type !== 'integration' ? { ...changed, target } : changed;
    });
}

function withoutValue({ value: _value, ...part }: TagTypePart): TagTypePart {
    return part;
}

// The tag types without their editable parts' samples, which only the preview shows.
function withoutSamples(tagTypes: TagType[]) {
    return tagTypes.map((tagType) => tagType.parts ? { ...tagType, parts: tagType.parts.map((part) => part.editors === 'fixed' ? part : withoutValue(part)) } : tagType);
}

/**
 * Whether `after` differs from `before` in the samples of editable parts only (`setPartValue`): what GenAIx builds is the
 * same, so a save of such a change needs no build (decided 2026-12-22).
 */
export function differsOnlySamples(before: TagType[], after: TagType[]) {
    return JSON.stringify(withoutSamples(before)) === JSON.stringify(withoutSamples(after));
}

/**
 * The tag types that GenAIx's record of its build (`built`, `12-design-studio-files.md` §3) does not have in the
 * templates: not built at all, or a place of theirs without a tag. Never one that is not meant to be: layout only, and
 * a placeholder for a missing integration; for a list's item only that it is built, as its places are in the list.
 */
export function missingInTemplates(tagTypes: TagType[]): TagType[] {
    const items = new Set(tagTypes.map((tagType) => tagType.item));

    return tagTypes.filter(({ id, kind, target, built, spots }) => {
        if (kind === 'layout_only' || target?.type === 'missing_integration') {
            return false;
        }

        return !built || (!items.has(id) && spots.some((spot) => !built.spots.some((entry) => entry.region_id === spot.region_id)));
    });
}

/** Renames a part; an empty name keeps the old one. */
export function renamePart(tagTypes: TagType[], id: string, partId: string, name: string): TagType[] {
    const trimmed = name.trim();

    return trimmed ? changePart(tagTypes, id, partId, (part) => ({ ...part, name: trimmed })) : tagTypes;
}

/**
 * Who may change a part (`editors`), with `text` the template's text at the part. `fixed` takes that text as its
 * `value`, whole (the mockup cut it to 60 characters), as it is the content on every page. `editable` and `required` (editors must fill it) keep their `value` as
 * the sample the preview shows (decided 2026-12-22; in the contract since rc.10):
 * a fixed part turned editable takes the whole text, else keeps its fixed value; between editable and required the
 * sample stays as it is.
 */
export function setPartEditors(tagTypes: TagType[], id: string, partId: string, editors: TagTypePart['editors'], text = ''): TagType[] {
    return changePart(tagTypes, id, partId, ({ value, ...part }) => {
        if (editors === 'fixed') {
            return { ...part, editors, value: text.trim() };
        }

        const sample = part.editors === 'fixed' ? text.trim() || value : value;

        return sample ? { ...part, editors, value: sample } : { ...part, editors };
    });
}

/** Sets the sample of an editable or required part (`value`); an empty one removes it. A fixed part keeps its value. */
export function setPartValue(tagTypes: TagType[], id: string, partId: string, value: string): TagType[] {
    const trimmed = value.trim();

    return changePart(tagTypes, id, partId, (part) => {
        if (part.editors === 'fixed') {
            return part;
        }

        return trimmed ? { ...part, value: trimmed } : withoutValue(part);
    });
}

/** Whether the part can be removed: not the last one, as a tag type with content but no parts goes (`tidy`). */
export function canRemovePart(tagType: TagType) {
    return (tagType.parts?.length ?? 0) > 1;
}

/** Removes a part from the tag type and from its spots' `missing_parts` (mockup `delf`); then tidied. */
export function removePart(tagTypes: TagType[], id: string, partId: string): TagType[] {
    const tagType = tagTypes.find((entry) => entry.id === id);

    if (!tagType || !canRemovePart(tagType)) {
        return tagTypes;
    }

    return tidy(changeTagType(tagTypes, id, (entry) => ({
        ...entry,
        parts: (entry.parts ?? []).filter((part) => part.id !== partId),
        spots: entry.spots.map(({ missing_parts: missing, ...spot }) => {
            const rest = (missing ?? []).filter((missingId) => missingId !== partId);

            return rest.length ? { ...spot, missing_parts: rest } : spot;
        }),
    })));
}

/** The designer confirms the tag type (`confirmed`). */
export function confirm(tagTypes: TagType[], id: string): TagType[] {
    return changeTagType(tagTypes, id, (tagType) => ({ ...tagType, confirmed: true }));
}
