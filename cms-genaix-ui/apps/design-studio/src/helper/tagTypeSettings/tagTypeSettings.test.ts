import { describe, expect, it } from 'vitest';

import type { TagType, TagTypePart } from '@/helper/tagTypeStructure/tagTypeStructure';

import { canRemovePart, canSetKind, confirm, EXAMPLE_INTEGRATION, removePart, rename, renamePart, roleOf, setKind, setPartEditors, setPartRole, setReusable } from './tagTypeSettings';

// A teaser on two pages: heading and image; the image is missing on the news page.
const teaser: TagType = {
    id: 'tt-1', name: 'Teaser', kind: 'content', reusable: false, confirmed: false, source: 'hand',
    spots: [
        { region_id: 'rg-1', page_type: 'home', selector: 'body > article' },
        { region_id: 'rg-2', page_type: 'news', selector: 'body > div > article', missing_parts: ['p2'] },
    ],
    parts: [
        { id: 'p1', name: 'heading', element: 'h3', field_types: ['string', 'text'], editors: 'editable' },
        { id: 'p2', name: 'image', element: 'img@src', field_types: ['image'], editors: 'editable' },
    ],
};
const footer: TagType = { id: 'tt-2', name: 'Footer', kind: 'layout_only', reusable: false, confirmed: true, source: 'hand', spots: [{ region_id: 'rg-3', page_type: 'home', selector: 'body > footer' }] };
const tagTypes = [teaser, footer];

describe('tag type settings', () => {
    it('renames a tag type, keeps the old name for an empty one and cuts a long one to 100 characters', () => {
        expect(rename(tagTypes, 'tt-1', '  Hero  ')[0].name).toBe('Hero');
        expect(rename(tagTypes, 'tt-1', '   ')).toBe(tagTypes);
        expect(rename(tagTypes, 'tt-1', 'x'.repeat(120))[0].name).toHaveLength(100);
        expect(rename(tagTypes, 'tt-1', 'Hero')[1]).toBe(footer);
    });

    it('makes a tag type reusable and back', () => {
        expect(setReusable(tagTypes, 'tt-1', true)[0].reusable).toBe(true);
        expect(setReusable(setReusable(tagTypes, 'tt-1', true), 'tt-1', false)[0].reusable).toBe(false);
    });

    it('switches to external data with the mockup\'s example connection and back, keeping the parts and an integration\'s own connection', () => {
        const external = setKind(tagTypes, 'tt-1', 'integration');

        expect(external[0]).toMatchObject({ kind: 'integration', target: EXAMPLE_INTEGRATION });
        expect(EXAMPLE_INTEGRATION).toEqual({ type: 'integration', integration: 'kunde-events', operation: 'list' });
        // Its fields: a display each (no link), fixed for editors.
        expect(external[0]!.parts).toEqual(teaser.parts!.map((part) => ({ ...part, editors: 'fixed', field_types: ['output'] })));
        // Back: the connection goes, as it describes only external data; the parts are editable again, holding what the
        // lookup says (the defaults of their elements), else text, or a link for a button.
        const original = (part: TagTypePart) => teaser.parts!.find((entry) => entry.id === part.id)!.field_types;

        expect(setKind(external, 'tt-1', 'content', original)[0]).toEqual(teaser);
        expect(setKind(external, 'tt-1', 'content')[0]!.parts!.map((part) => part.field_types)).toEqual([['text', 'html'], ['text', 'html']]);

        const withButton = setPartRole(external, 'tt-1', 'p1', { role: 'button' });

        expect(setKind(withButton, 'tt-1', 'content')[0]!.parts!.map((part) => part.field_types)).toEqual([['link'], ['text', 'html']]);
        expect(canSetKind(footer, 'integration')).toBe(true);

        const own: TagType = { ...teaser, kind: 'integration', target: { type: 'integration', integration: 'shop', version: 2, operation: 'get' } };

        expect(setKind([own], 'tt-1', 'integration')[0]).toBe(own);
        expect(setKind(setKind([own], 'tt-1', 'layout_only'), 'tt-1', 'integration')[0]!.target).toEqual(EXAMPLE_INTEGRATION);

        const proposed: TagType = { ...teaser, target: { type: 'new' } };

        expect(setKind(setKind([proposed], 'tt-1', 'layout_only'), 'tt-1', 'content')[0]).toEqual(proposed);

        const list: TagType = { ...teaser, id: 'tt-3', kind: 'list', item: 'tt-1' };

        expect(canSetKind(list, 'integration')).toBe(false);
    });

    it('reads and saves a field\'s role in its field types: an input field of a type, maybe required, a submit button or a display', () => {
        const part = teaser.parts![0]!;
        const withTypes = (field_types: string[]) => ({ ...part, field_types });

        expect(roleOf(withTypes(['input:email', 'required']))).toEqual({ role: 'input', inputType: 'email', isRequired: true });
        expect(roleOf(withTypes(['input:file']))).toEqual({ role: 'input', inputType: 'file', isRequired: false });
        expect(roleOf(withTypes(['button']))).toEqual({ role: 'button' });
        expect(roleOf(withTypes(['output']))).toEqual({ role: 'output' });
        // Without one saved: a link is the button, anything else a display (mockup `hRole`); an unknown input type too.
        expect(roleOf(withTypes(['link']))).toEqual({ role: 'button' });
        expect(roleOf(withTypes(['string', 'text']))).toEqual({ role: 'output' });
        expect(roleOf(withTypes(['input:colour']))).toEqual({ role: 'output' });

        const fixedValue: TagType = { ...teaser, kind: 'integration', parts: [{ ...part, editors: 'fixed', value: 'Hello' }] };
        const saved = setPartRole([fixedValue], 'tt-1', 'p1', { role: 'input', inputType: 'tel', isRequired: true })[0]!.parts![0];

        expect(saved).toEqual({ id: 'p1', name: 'heading', element: 'h3', editors: 'fixed', field_types: ['input:tel', 'required'] });
        expect(setPartRole([fixedValue], 'tt-1', 'p1', { role: 'button' })[0]!.parts![0]!.field_types).toEqual(['button']);
    });

    it('switches between content and layout only, keeping the parts; content needs parts, a list keeps its kind', () => {
        const layout = setKind(tagTypes, 'tt-1', 'layout_only');

        expect(layout[0]).toMatchObject({ kind: 'layout_only', parts: teaser.parts });
        expect(setKind(layout, 'tt-1', 'content')[0]).toMatchObject({ kind: 'content', parts: teaser.parts });

        expect(canSetKind(footer, 'content')).toBe(false);
        expect(setKind(tagTypes, 'tt-2', 'content')[1]).toEqual(footer);

        const list: TagType = { ...teaser, id: 'tt-3', kind: 'list', item: 'tt-1' };

        expect(canSetKind(list, 'layout_only')).toBe(false);
        expect(setKind([list], 'tt-3', 'layout_only')[0].kind).toBe('list');
    });

    it('renames a part, keeping the old name for an empty one', () => {
        expect(renamePart(tagTypes, 'tt-1', 'p1', 'Headline')[0].parts?.[0].name).toBe('Headline');
        expect(renamePart(tagTypes, 'tt-1', 'p1', ' ')).toBe(tagTypes);
    });

    it('sets who may change a part: fixed keeps the template\'s text (60 characters at most), editable and required drop it', () => {
        const fixed = setPartEditors(tagTypes, 'tt-1', 'p1', 'fixed', `  ${'New '.repeat(20)}`);

        expect(fixed[0].parts?.[0]).toEqual({ id: 'p1', name: 'heading', element: 'h3', field_types: ['string', 'text'], editors: 'fixed', value: 'New '.repeat(15).trim() });
        expect(setPartEditors(fixed, 'tt-1', 'p1', 'required')[0].parts?.[0]).toEqual({ id: 'p1', name: 'heading', element: 'h3', field_types: ['string', 'text'], editors: 'required' });
        expect(setPartEditors(fixed, 'tt-1', 'p1', 'editable')[0].parts?.[0]).not.toHaveProperty('value');
    });

    it('removes a part from the tag type and from its places\' missing parts, but not the last one', () => {
        const removed = removePart(tagTypes, 'tt-1', 'p2');

        expect(removed[0].parts?.map((part) => part.id)).toEqual(['p1']);
        expect(removed[0].spots).toEqual([
            { region_id: 'rg-1', page_type: 'home', selector: 'body > article' },
            { region_id: 'rg-2', page_type: 'news', selector: 'body > div > article' },
        ]);
        expect(canRemovePart(removed[0])).toBe(false);
        expect(removePart(removed, 'tt-1', 'p1')).toBe(removed);
    });

    it('confirms a tag type', () => {
        expect(confirm(tagTypes, 'tt-1')[0].confirmed).toBe(true);
    });
});
