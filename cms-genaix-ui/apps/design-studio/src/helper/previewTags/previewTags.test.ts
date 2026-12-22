import { describe, expect, it } from 'vitest';

import type { CmsTemplateTag } from '@shared/services/cmsApiService/cmsApiService';

import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';

import { previewTags, sampleKey } from './previewTags';

// The hero of the template GenAIx built on devtest on 2026-12-22 (template 13): the construct is named like the tag
// type, its parts like the tag type's parts, a link became a PAGE part and its text.
const part = (keyword: string, name: string, type: string, nameI18n?: Record<string, string>) => ({ keyword, name, type, editable: true, ...(nameI18n ? { nameI18n } : {}) });
const hero: CmsTemplateTag = {
    name: 'tagtyp_1',
    constructId: 44,
    construct: {
        id: 44,
        keyword: 'tagtyp_1',
        name: 'Tagtyp 1',
        parts: [
            { keyword: 'handlebars', name: 'Test', type: 'RICHTEXT', editable: false },
            part('text', 'Text', 'STRING'),
            part('ueberschrift', 'Heading', 'STRING', { de: 'Überschrift', en: 'Heading' }),
            part('link', 'Link', 'PAGE'),
            part('link_text', 'Link-Text', 'STRING'),
        ],
    },
};
const tagType: TagType = {
    id: 'tt-1', name: 'Tagtyp 1', kind: 'content', reusable: false, confirmed: true, source: 'hand',
    spots: [{ region_id: 'rg-1', page_type: 'simple-modern-page', selector: 'body > main > section.hero > div' }],
    parts: [
        { id: 'p1', name: 'Text', element: 'span', field_types: ['text', 'html'], editors: 'editable', value: 'New & <fresh>' },
        { id: 'p2', name: 'Überschrift', element: 'h1', field_types: ['string', 'text'], editors: 'required', value: 'Build faster' },
        { id: 'p4', name: 'Link', element: 'div > a:nth-of-type(1)', field_types: ['link'], editors: 'editable', value: 'Get started' },
    ],
};

describe('previewTags', () => {
    it('fills the template tag of each tag type\'s construct with its parts\' samples, escaped, a link\'s into its text part', () => {
        expect(previewTags([tagType], 'simple-modern-page', [hero])).toEqual({
            tagtyp_1: {
                name: 'tagtyp_1',
                constructId: 44,
                active: true,
                properties: {
                    text: { type: 'STRING', stringValue: 'New &amp; &lt;fresh&gt;' },
                    // Found by its German name, though the CMS answered in English.
                    ueberschrift: { type: 'STRING', stringValue: 'Build faster' },
                    link_text: { type: 'STRING', stringValue: 'Get started' },
                },
            },
        });
    });

    it('keys the samples of editable parts: equal while they are, whatever else changes', () => {
        const key = sampleKey([tagType]);

        expect(sampleKey([{ ...tagType, name: 'Renamed', confirmed: false }])).toBe(key);
        expect(sampleKey([{ ...tagType, parts: tagType.parts!.map((entry) => entry.id === 'p1' ? { ...entry, value: 'Other' } : entry) }])).not.toBe(key);
        expect(sampleKey([{ ...tagType, parts: tagType.parts!.map((entry) => ({ ...entry, editors: 'fixed' as const })) }])).toBe('[]');
    });

    it('fills a tag type placed on every page type, too', () => {
        const everywhere = { ...tagType, spots: [{ ...tagType.spots[0]!, page_type: '*' }] };

        expect(Object.keys(previewTags([everywhere], 'other', [hero]))).toEqual(['tagtyp_1']);
    });

    it('fills nothing for another page type, a construct of another name, fixed parts, parts without a sample or without a text part', () => {
        const unfilled: TagType = {
            ...tagType,
            parts: [
                { id: 'p1', name: 'Text', element: 'span', editors: 'fixed', value: 'Fixed' },
                { id: 'p2', name: 'Überschrift', element: 'h1', editors: 'editable' },
                { id: 'p5', name: 'Image', element: 'img@src', editors: 'editable', value: 'a.png' },
            ],
        };
        const withoutText = { ...hero, construct: { ...hero.construct!, parts: hero.construct!.parts!.filter((entry) => entry.keyword !== 'link_text') } };

        expect(previewTags([tagType], 'other', [hero])).toEqual({});
        expect(previewTags([{ ...tagType, name: 'Renamed' }], 'simple-modern-page', [hero])).toEqual({});
        expect(previewTags([unfilled], 'simple-modern-page', [hero])).toEqual({});
        expect(previewTags([{ ...tagType, parts: [tagType.parts![2]!] }], 'simple-modern-page', [withoutText])).toEqual({});
        expect(previewTags([tagType], 'simple-modern-page', [{ name: 'other', constructId: 9 }])).toEqual({});
    });
});
