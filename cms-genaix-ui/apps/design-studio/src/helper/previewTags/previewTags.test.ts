import { describe, expect, it } from 'vitest';

import type { CmsTemplateTag } from '@shared/services/cmsApiService/cmsApiService';

import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';

import { previewTags, sampleKey } from './previewTags';

// A hero as GenAIx built it on devtest on 2026-12-23 (template 24): `built` names its tag and the construct parts, two
// for a link. The construct's names differ from the tag type's here, as they no longer matter.
const part = (keyword: string, type: string) => ({ keyword, name: `CMS ${keyword}`, type, editable: true });
const hero: CmsTemplateTag = {
    name: 'new_hero',
    constructId: 47,
    construct: {
        id: 47,
        keyword: 'new_hero',
        name: 'Renamed in the CMS',
        parts: [
            { keyword: 'handlebars', name: 'Test', type: 'RICHTEXT', editable: false },
            part('text', 'RICHTEXT'),
            part('ueberschrift', 'STRING'),
            part('link_url', 'STRING'),
            part('link_text', 'STRING'),
            part('image', 'IMAGE'),
        ],
    },
};
const built: NonNullable<TagType['built']> = {
    construct_id: 47,
    keyword: 'new_hero',
    parts: { p1: ['text'], p2: ['ueberschrift'], p4: ['link_url', 'link_text'], p5: ['image'], p6: ['handlebars'] },
    spots: [{ region_id: 'rg-1', page_type: 'simple-modern-page', template_id: 24, tag: 'new_hero' }],
};
const tagType: TagType = {
    id: 'tt-1', name: 'new-hero', kind: 'content', reusable: false, confirmed: true, source: 'hand',
    spots: [{ region_id: 'rg-1', page_type: 'simple-modern-page', selector: 'body > main > section.hero > div' }],
    parts: [
        { id: 'p1', name: 'Text', element: 'span', field_types: ['text', 'html'], editors: 'editable', value: 'New & <fresh>' },
        { id: 'p2', name: 'Überschrift', element: 'h1', field_types: ['string', 'text'], editors: 'required', value: 'Tips & tricks' },
        { id: 'p4', name: 'Link', element: 'div > a:nth-of-type(1)', field_types: ['link'], editors: 'editable', value: 'Start free trial' },
    ],
    built,
};

describe('previewTags', () => {
    it('fills the template tag GenAIx built for each tag type with its parts\' samples, escaped only as HTML, a link\'s into its text, not its URL', () => {
        expect(previewTags([tagType], 24, [hero])).toEqual({
            new_hero: {
                name: 'new_hero',
                constructId: 47,
                active: true,
                properties: {
                    text: { type: 'RICHTEXT', stringValue: 'New &amp; &lt;fresh&gt;' },
                    ueberschrift: { type: 'STRING', stringValue: 'Tips & tricks' },
                    link_text: { type: 'STRING', stringValue: 'Start free trial' },
                },
            },
        });
    });

    it('fills every tag of a tag type in the template, those of other templates not', () => {
        const twice = { ...tagType, built: { ...built, spots: [...built.spots, { ...built.spots[0]!, region_id: 'rg-2', tag: 'new_hero_2' }, { ...built.spots[0]!, region_id: 'rg-3', template_id: 25, tag: 'new_hero_3' }] } };
        const templateTags = [hero, { ...hero, name: 'new_hero_2' }, { ...hero, name: 'new_hero_3' }];

        expect(Object.keys(previewTags([twice], 24, templateTags))).toEqual(['new_hero', 'new_hero_2']);
        expect(Object.keys(previewTags([twice], 25, templateTags))).toEqual(['new_hero_3']);
    });

    it('keys the samples of editable parts: equal while they are, whatever else changes', () => {
        const key = sampleKey([tagType]);

        expect(sampleKey([{ ...tagType, name: 'Renamed', confirmed: false }])).toBe(key);
        expect(sampleKey([{ ...tagType, parts: tagType.parts!.map((entry) => entry.id === 'p1' ? { ...entry, value: 'Other' } : entry) }])).not.toBe(key);
        expect(sampleKey([{ ...tagType, parts: tagType.parts!.map((entry) => ({ ...entry, editors: 'fixed' as const })) }])).toBe('[]');
    });

    it('keys where GenAIx built the tag types, too, so that the preview follows once that is known', () => {
        expect(sampleKey([{ ...tagType, built: undefined }])).not.toBe(sampleKey([tagType]));
    });

    it('fills nothing for a tag type not built, a tag the template lacks, fixed parts, parts without a sample or without a text part', () => {
        const unfilled: TagType = {
            ...tagType,
            parts: [
                { id: 'p1', name: 'Text', element: 'span', editors: 'fixed', value: 'Fixed' },
                { id: 'p2', name: 'Überschrift', element: 'h1', editors: 'editable' },
                { id: 'p5', name: 'Image', element: 'img@src', editors: 'editable', value: 'a.png' },
                { id: 'p6', name: 'Not editable', element: 'p', editors: 'editable', value: 'x' },
                { id: 'p7', name: 'Not built', element: 'p', editors: 'editable', value: 'x' },
            ],
        };

        expect(previewTags([{ ...tagType, built: undefined }], 24, [hero])).toEqual({});
        expect(previewTags([tagType], 24, [{ name: 'other', constructId: 9 }])).toEqual({});
        expect(previewTags([tagType], 24, [{ name: 'new_hero', constructId: 47 }])).toEqual({});
        expect(previewTags([unfilled], 24, [hero])).toEqual({});
    });
});
