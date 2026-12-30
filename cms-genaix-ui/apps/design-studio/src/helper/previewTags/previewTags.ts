import type { CmsPagePreviewTag, CmsTemplateTag } from '@shared/services/cmsApiService/cmsApiService';

import type { TagType, TagTypePart } from '@/helper/tagTypeStructure/tagTypeStructure';

/** The property types whose value is text (`rest/model/Property.java`, `Type.get`): a sample goes only into these. */
const TEXT_TYPES = new Set(['STRING', 'RICHTEXT']);

// A sample as the HTML a `RICHTEXT` part holds, which a construct prints as it is (`{{{ … }}}`). A `STRING` part holds
// plain text, which Handlebars escapes itself (`{{ … }}`); escaped here, too, it would show `&amp;`.
function escapeHtml(text: string) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// The keyword of the construct part a sample goes into: a link was built as two, its URL, then its text.
function sampleKeyword(part: TagTypePart, keywords: string[] = []) {
    return part.field_types?.includes('link') ? keywords[1] : keywords[0];
}

/**
 * What the preview shows of the tag types, as a text, equal while it is: the samples of their editable parts and where
 * GenAIx built them. The preview is rendered again when it changes (`useTemplateDocument`), so also once `built` has
 * arrived after a save.
 */
export function sampleKey(tagTypes: TagType[]) {
    return JSON.stringify(tagTypes.flatMap((tagType) => (tagType.parts ?? [])
        .filter((part) => part.editors !== 'fixed' && part.value)
        .map((part) => [tagType.id, part.id, part.value, tagType.built])));
}

/**
 * The tags of an unsaved page that show the samples (`value`) of the tag types' editable parts in the CMS's preview of
 * the template `templateId` (decided 2026-12-22), so that the preview shows the set's own content instead of empty tags
 * (`15-design-studio-cms-and-si.md` §1). Which tag and which construct part a sample goes into says the tag type's
 * `built`, GenAIx's record of its last save (`12-design-studio-files.md` §3); a tag type without it is in no template
 * yet. `templateTags`, the template's tags, add the parts' types, which `built` does not have: only text values
 * (`STRING`, `RICHTEXT`) are filled; links' targets, images and fixed parts stay as the template has them.
 */
export function previewTags(tagTypes: TagType[], templateId: number, templateTags: CmsTemplateTag[]): Record<string, CmsPagePreviewTag> {
    const tags: Record<string, CmsPagePreviewTag> = {};

    for (const { built, parts = [] } of tagTypes) {
        const samples = parts.filter((part) => part.editors !== 'fixed' && part.value);

        for (const { tag: name } of built?.spots.filter((spot) => spot.template_id === templateId) ?? []) {
            const templateTag = templateTags.find((candidate) => candidate.name === name);
            const properties: CmsPagePreviewTag['properties'] = {};

            for (const part of samples) {
                const keyword = sampleKeyword(part, built?.parts[part.id]);
                const target = templateTag?.construct?.parts?.find((candidate) => candidate.keyword === keyword && candidate.editable !== false);

                if (target && TEXT_TYPES.has(target.type)) {
                    properties[target.keyword] = { type: target.type, stringValue: target.type === 'RICHTEXT' ? escapeHtml(part.value!) : part.value! };
                }
            }

            if (templateTag && Object.keys(properties).length > 0) {
                tags[name] = { name, constructId: templateTag.constructId, active: true, properties };
            }
        }
    }

    return tags;
}
