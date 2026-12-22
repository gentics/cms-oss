import type { CmsConstructPart, CmsPagePreviewTag, CmsTemplateTag } from '@shared/services/cmsApiService/cmsApiService';

import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';

/** The property types whose value is text (`rest/model/Property.java`, `Type.get`): a sample goes only into these. */
const TEXT_TYPES = new Set(['STRING', 'RICHTEXT']);

// A construct's or part's name, also in every language the CMS keeps it in (`name` is in the session's language).
function names(entry: { name?: string; nameI18n?: Record<string, string> }): string[] {
    return [entry.name, ...Object.values(entry.nameI18n ?? {})].filter((name): name is string => Boolean(name));
}

// The sample as text in the page: the CMS's Handlebars part prints it unescaped (`{{{ gtx_edit … }}}`).
function escapeHtml(text: string) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// The construct part a sample goes into: the part named like the tag type's part, or for a part whose value is no text
// (a link, `PAGE`) its text in the part `<keyword>_text`.
function textPart(parts: CmsConstructPart[], name: string): CmsConstructPart | undefined {
    const part = parts.find((candidate) => candidate.editable !== false && names(candidate).includes(name));

    return part && !TEXT_TYPES.has(part.type) ? parts.find((candidate) => candidate.keyword === `${part.keyword}_text`) : part;
}

/**
 * The samples of the tag types' editable parts as a text, equal while they are: the preview is rendered again when it
 * changes (`useTemplateDocument`).
 */
export function sampleKey(tagTypes: TagType[]) {
    return JSON.stringify(tagTypes.flatMap((tagType) => (tagType.parts ?? [])
        .filter((part) => part.editors !== 'fixed' && part.value)
        .map((part) => [tagType.id, part.id, part.value])));
}

/**
 * The tags of an unsaved page that show the samples (`value`) of the tag types' editable parts in the CMS's preview of
 * the template of `pageType` (decided 2026-12-22), from the template's tags `templateTags`: so that the preview shows
 * the set's own content instead of empty tags (`15-design-studio-cms-and-si.md` §1).
 *
 * A STOPGAP until GenAIx writes back which construct and part keyword a tag type and part became (asked of ioflair): it
 * matches by name, as GenAIx built them on 2026-12-22. A tag type's construct has its name, a part its part's name;
 * a link became a `PAGE` part and its text in `<keyword>_text`. A tag type or part renamed in the CMS is not found
 * and shows empty, as before. Only text values (`STRING`, `RICHTEXT`); links' targets, images and fixed parts stay as
 * the template has them.
 */
export function previewTags(tagTypes: TagType[], pageType: string, templateTags: CmsTemplateTag[]): Record<string, CmsPagePreviewTag> {
    const tags: Record<string, CmsPagePreviewTag> = {};

    for (const tagType of tagTypes) {
        const samples = (tagType.parts ?? []).filter((part) => part.editors !== 'fixed' && part.value);

        if (samples.length === 0 || !tagType.spots.some((spot) => spot.page_type === pageType || spot.page_type === '*')) {
            continue;
        }

        for (const { name, constructId, construct } of templateTags) {
            if (!construct || !names(construct).includes(tagType.name)) {
                continue;
            }

            const properties: CmsPagePreviewTag['properties'] = {};

            for (const part of samples) {
                const target = textPart(construct.parts ?? [], part.name);

                if (target && TEXT_TYPES.has(target.type)) {
                    properties[target.keyword] = { type: target.type, stringValue: escapeHtml(part.value!) };
                }
            }

            if (Object.keys(properties).length > 0) {
                tags[name] = { name, constructId, active: true, properties };
            }
        }
    }

    return tags;
}
