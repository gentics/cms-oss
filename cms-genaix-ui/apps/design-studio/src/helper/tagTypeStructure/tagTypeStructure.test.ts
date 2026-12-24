import { describe, expect, it } from 'vitest';

import type { FrameElement } from '@/helper/frameEditing/frameEditing';

import {
    addTo, alsoAloneOn, blockedBy, combine, commonArea, dissolve, expandEverywhere, findRepeats, group, link, linkAll, linkCandidates, lookAlikes, makeRepeatList,
    type PageView, selectionInfo, type TagType, type TagTypeNames, tagTypesOn, takeOut,
} from './tagTypeStructure';

const names: TagTypeNames = {
    heading: 'heading', text: 'text', image: 'image', link: 'link', background: 'background',
    tagType: (n) => `Tag type ${n}`, list: (name) => `${name} list`,
};

let lastId = 0;

function element(selector: string, kind: FrameElement['kind'], parent: FrameElement | null, className = '', hasBackground = false): FrameElement {
    const step = selector.split(' > ').at(-1) ?? '';

    return { id: ++lastId, parentId: parent?.id ?? null, tag: step.split(/[.:]/)[0], kind, text: '', hasBackground, selector, className };
}

// A page with a heading, three cards (the third without its text) and a footer, as the frame lists it.
const main = element('body > main', 'container', null);
const title = element('body > main > h2', 'heading', main);
const grid = element('body > main > div.grid', 'container', main, 'grid');
const card = (n: number, withText: boolean) => {
    const box = element(`body > main > div.grid > article:nth-of-type(${n})`, 'container', grid, 'card');
    const heading = element(`${box.selector} > h3`, 'heading', box);
    const image = element(`${box.selector} > img`, 'image', box);
    const text = withText ? [element(`${box.selector} > p`, 'text', box)] : [];

    return [box, heading, image, ...text];
};
const card1 = card(1, true);
const card2 = card(2, true);
const card3 = card(3, false);
const footer = element('body > footer', 'container', null);
const note = element('body > footer > p', 'text', footer);
const home: PageView = { pageType: 'home', elements: [main, title, grid, ...card1, ...card2, ...card3, footer, note] };
const about: PageView = { pageType: 'about', elements: home.elements };

describe('tag types', () => {
    it('finds the innermost area holding selectors, the element itself when alone', () => {
        expect(commonArea([card1[1].selector, card1[3].selector])).toBe(card1[0].selector);
        expect(commonArea([card1[0].selector, card1[3].selector])).toBe(card1[0].selector);
        expect(commonArea([title.selector])).toBe(title.selector);
        expect(commonArea([title.selector, note.selector])).toBe('body');
    });

    it('groups the selection into a new tag type: its area, a part per element with content, the wrapper none', () => {
        const { tagTypes, id } = group([], home, card1, names);

        expect(id).toBe('tt-1');
        expect(tagTypes).toEqual([{
            id: 'tt-1', name: 'Tag type 1', kind: 'content', reusable: false, confirmed: false, source: 'hand',
            spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > main > div.grid > article:nth-of-type(1)' }],
            parts: [
                { id: 'p1', name: 'heading', element: 'h3', field_types: ['string', 'text'], editors: 'editable' },
                { id: 'p2', name: 'image', element: 'img@src', field_types: ['image'], editors: 'editable' },
                { id: 'p3', name: 'text', element: 'p', field_types: ['text', 'html'], editors: 'editable' },
            ],
        }]);

        // One element alone is its own area; a second tag type counts on, and names taken get a number.
        const next = group(tagTypes, home, [title, note], names);

        expect(next.id).toBe('tt-2');
        expect(next.tagTypes[1]).toMatchObject({
            name: 'Tag type 2', spots: [{ region_id: 'rg-2', selector: 'body' }],
            parts: [{ name: 'heading', element: 'main > h2' }, { name: 'text', element: 'footer > p' }],
        });
        expect(group([], home, [title], names).tagTypes[0].parts).toEqual([{ id: 'p1', name: 'heading', element: ':scope', field_types: ['string', 'text'], editors: 'editable' }]);
        expect(group([], home, [card1[1], card2[1]], names).tagTypes[0].parts?.map((part) => part.name)).toEqual(['heading', 'heading 2']);
    });

    it('gives each part the element\'s text as its sample, none to an element without text', () => {
        const heading = { ...title, text: '  Opening hours ' };

        expect(group([], { ...home, elements: home.elements.map((entry) => entry === title ? heading : entry) }, [heading], names).tagTypes[0].parts)
            .toEqual([{ id: 'p1', name: 'heading', element: ':scope', field_types: ['string', 'text'], editors: 'editable', value: 'Opening hours' }]);
    });

    it('makes plain wrappers a layout-only tag type, and a container with a background image a part', () => {
        expect(group([], home, [footer], names).tagTypes[0]).toMatchObject({ kind: 'layout_only', parts: [], spots: [{ selector: 'body > footer' }] });

        const hero = element('body > section', 'container', null, 'hero', true);

        expect(group([], { pageType: 'home', elements: [hero] }, [hero], names).tagTypes[0].parts).toEqual([
            { id: 'p1', name: 'background', element: ':scope', field_types: ['image'], editors: 'editable' },
        ]);
    });

    it('splits a tag type: grouping some of its elements takes them out of it; a selection that is one tag type changes nothing', () => {
        const first = group([], home, card1, names).tagTypes;
        const { tagTypes, id } = group(first, home, [card1[1]], names);

        expect(tagTypes.map((tagType) => [tagType.id, tagType.parts?.map((part) => part.element)])).toEqual([['tt-1', ['img@src', 'p']], ['tt-2', [':scope']]]);
        expect(id).toBe('tt-2');
        expect(group(first, home, card1, names)).toEqual({ tagTypes: first, id: 'tt-1' });
        // All of it but its wrapper is the whole tag type too.
        expect(group(first, home, card1.slice(1), names).id).toBe('tt-1');
    });

    it('tells what the selection holds: owners in page order, loose elements, whether it is one tag type', () => {
        const tagTypes = group(group([], home, card1, names).tagTypes, home, [title], names).tagTypes;

        expect(selectionInfo(tagTypes, home, [note, card1[1], title, card1[0]])).toMatchObject({
            owners: [{ id: 'tt-2', regionId: 'rg-2' }, { id: 'tt-1', regionId: 'rg-1' }], loose: [note], whole: null,
        });
        expect(selectionInfo(tagTypes, home, [card1[3], card1[2], card1[1]]).whole).toBe('tt-1');
        expect(selectionInfo(tagTypes, home, [card1[3]]).whole).toBeNull();
        // A wrapper in no tag type is not loose.
        expect(selectionInfo(tagTypes, home, [footer]).loose).toEqual([]);
    });

    it('takes elements out: a part goes, a tag type without parts goes; a tag type with spots elsewhere keeps the part, missing here', () => {
        const tagTypes = group([], home, card1, names).tagTypes;

        expect(takeOut(tagTypes, home, [card1[1].selector])[0].parts?.map((part) => part.id)).toEqual(['p2', 'p3']);
        expect(takeOut(tagTypes, home, card1.map((item) => item.selector))).toEqual([]);

        const shared: TagType[] = [{ ...tagTypes[0], spots: [...tagTypes[0].spots, { region_id: 'rg-9', page_type: 'about', selector: 'body > aside' }] }];
        const after = takeOut(shared, home, [card1[1].selector])[0];

        expect(after.parts).toHaveLength(3);
        expect(after.spots).toEqual([
            { region_id: 'rg-1', page_type: 'home', selector: card1[0].selector, missing_parts: ['p1'] },
            { region_id: 'rg-9', page_type: 'about', selector: 'body > aside' },
        ]);
        // Missing every part here: the spot goes, the tag type stays on its other page.
        expect(takeOut(shared, home, card1.map((item) => item.selector))[0].spots).toEqual([{ region_id: 'rg-9', page_type: 'about', selector: 'body > aside' }]);
    });

    it('adds loose elements to a tag type, growing its area; not outside the area of one with spots elsewhere', () => {
        const tagTypes = group([], home, [card1[1], card1[2]], names).tagTypes;
        const after = addTo(tagTypes, home, 'tt-1', 'rg-1', [title], names)[0];

        expect(after.spots[0].selector).toBe('body > main');
        expect(after.parts?.map((part) => [part.id, part.name, part.element])).toEqual([
            ['p1', 'heading', 'div.grid > article:nth-of-type(1) > h3'],
            ['p2', 'image', 'div.grid > article:nth-of-type(1) > img@src'],
            ['p3', 'heading 2', 'h2'],
        ]);

        const shared: TagType[] = [{ ...tagTypes[0], spots: [...tagTypes[0].spots, { region_id: 'rg-9', page_type: 'about', selector: card2[0].selector }] }];
        const info = selectionInfo(shared, home, [card1[1], title]);

        expect(blockedBy('addTo', shared, info)).toBe('outside');
        expect(blockedBy('addTo', shared, selectionInfo(shared, home, [card1[1], card1[3]]))).toBeNull();
        // Missing on the other spot.
        expect(addTo(shared, home, 'tt-1', 'rg-1', [card1[3]], names)[0].spots[1]).toMatchObject({ missing_parts: ['p3'] });
    });

    it('dissolves a tag type on this page; one with spots elsewhere stays there, a list\'s items stay', () => {
        const tagTypes = group([], home, card1, names).tagTypes;

        expect(dissolve(tagTypes, home, ['tt-1'])).toEqual([]);

        const shared: TagType[] = [{ ...tagTypes[0], spots: [...tagTypes[0].spots, { region_id: 'rg-9', page_type: 'about', selector: 'body > aside' }] }];

        expect(dissolve(shared, home, ['tt-1'])[0].spots.map((spot) => spot.region_id)).toEqual(['rg-9']);

        const items = findRepeats([], home, [...card1, ...card2]) as FrameElement[][];
        const list = makeRepeatList([], home, [...card1, ...card2], items, names);

        expect(dissolve(list.tagTypes, home, [list.id]).map((tagType) => tagType.id)).toEqual(['tt-1']);
    });

    it('combines tag types into one, its parts after each other, one spot around them', () => {
        const one = group([], home, [title], names).tagTypes;
        const two = group(one, home, card1, names).tagTypes;
        const info = selectionInfo(two, home, [title, ...card1]);
        const { tagTypes, id } = combine(two, home, info.owners, names);

        expect(tagTypes).toEqual([{
            id: 'tt-3', name: 'Tag type 1', kind: 'content', reusable: false, confirmed: false, source: 'hand',
            spots: [{ region_id: 'rg-3', page_type: 'home', selector: 'body > main' }],
            parts: [
                { id: 'p1', name: 'heading', element: 'h2', field_types: ['string', 'text'], editors: 'editable' },
                { id: 'p2', name: 'heading 2', element: 'div.grid > article:nth-of-type(1) > h3', field_types: ['string', 'text'], editors: 'editable' },
                { id: 'p3', name: 'image', element: 'div.grid > article:nth-of-type(1) > img@src', field_types: ['image'], editors: 'editable' },
                { id: 'p4', name: 'text', element: 'div.grid > article:nth-of-type(1) > p', field_types: ['text', 'html'], editors: 'editable' },
            ],
        }]);
        expect(id).toBe('tt-3');
    });

    it('combines on another page where the tag types lie alike; elsewhere they stay alone, which it tells', () => {
        const [heading, box] = group(group([], home, [title], names).tagTypes, home, card1, names).tagTypes;
        const tagTypes: TagType[] = [
            { ...heading, spots: [...heading.spots, { region_id: 'rg-5', page_type: 'about', selector: 'body > main > h2' }, { region_id: 'rg-6', page_type: 'news', selector: 'body > h2' }] },
            { ...box, spots: [...box.spots, { region_id: 'rg-7', page_type: 'about', selector: 'body > main > div.grid > article:nth-of-type(1)', missing_parts: ['p3'] }] },
        ];
        const { owners } = selectionInfo(tagTypes, home, [title, ...card1]);
        const after = combine(tagTypes, home, owners, names).tagTypes;

        expect(after.map((tagType) => [tagType.id, tagType.spots])).toEqual([
            ['tt-1', [{ region_id: 'rg-6', page_type: 'news', selector: 'body > h2' }]],
            ['tt-3', [
                { region_id: 'rg-8', page_type: 'home', selector: 'body > main' },
                { region_id: 'rg-9', page_type: 'about', selector: 'body > main', missing_parts: ['p4'] },
            ]],
        ]);
        expect(alsoAloneOn(tagTypes, home, owners, names)).toEqual([{ name: 'Tag type 1', pages: ['news'] }]);
        expect(alsoAloneOn(tagTypes, about, selectionInfo(tagTypes, about, [title, ...card1]).owners, names)).toEqual([{ name: 'Tag type 1', pages: ['news'] }]);
    });

    it('links a selection built like a tag type as one more spot, missing what it lacks; lists the tag types it is like', () => {
        const tagTypes = group([], home, card1, names).tagTypes;

        expect(linkCandidates(tagTypes, home, card2)).toEqual(['tt-1']);
        expect(linkCandidates(tagTypes, home, card1)).toEqual([]);
        expect(linkCandidates(tagTypes, home, [title])).toEqual([]);
        expect(link(tagTypes, home, card3, 'tt-1')[0].spots).toEqual([
            tagTypes[0].spots[0],
            { region_id: 'rg-2', page_type: 'home', selector: card3[0].selector, missing_parts: ['p3'] },
        ]);
        // Not like it: nothing changes.
        expect(link(tagTypes, home, [title], 'tt-1')).toBe(tagTypes);
    });

    it('finds areas built like a tag type that are no spot yet, as long as no tag type holds their elements', () => {
        const tagTypes = group([], home, card1, names).tagTypes;

        expect(lookAlikes(tagTypes, home).map(({ id, area }) => [id, area.selector])).toEqual([['tt-1', card2[0].selector]]);
        expect(lookAlikes(link(tagTypes, home, card2, 'tt-1'), home)).toEqual([]);
        // One heading alone, in an area without a class, is like every heading: none.
        expect(lookAlikes(group([], home, [card1[1]], names).tagTypes, home)).toEqual([]);
    });

    it('links every look-alike of a tag type on the page at once, not those of another tag type', () => {
        const card4 = card(4, true);
        const page: PageView = { pageType: 'home', elements: [...home.elements, ...card4] };
        const cards = group([], page, card1, names).tagTypes;
        // A second tag type, made of the footer's text: its look-alikes are not linked.
        const tagTypes = [...cards, ...group(cards, page, [note], names).tagTypes.filter((tagType) => tagType.id !== 'tt-1')];

        expect(lookAlikes(tagTypes, page).filter(({ id }) => id === 'tt-1').map(({ area }) => area.selector)).toEqual([card2[0].selector, card4[0].selector]);

        const linked = linkAll(tagTypes, page, 'tt-1');

        expect(linked[0].spots.map((entry) => entry.selector)).toEqual([card1[0].selector, card2[0].selector, card4[0].selector]);
        expect(lookAlikes(linked, page).filter(({ id }) => id === 'tt-1')).toEqual([]);
        expect(linked.slice(1)).toEqual(tagTypes.slice(1));
        // Nothing to link, or no such tag type: unchanged.
        expect(linkAll(linked, page, 'tt-1')).toEqual(linked);
        expect(linkAll(tagTypes, page, 'tt-9')).toBe(tagTypes);
    });

    it('finds repeated items in the selection and makes them a list around one tag type', () => {
        const selected = [title, grid, ...card1, ...card2, ...card3];
        const items = findRepeats([], home, selected);

        // The two cards built alike; the third lacks its text.
        expect(items?.map((item) => item.map((entry) => entry.id))).toEqual([card1.map((entry) => entry.id), card2.map((entry) => entry.id)]);
        expect(findRepeats([], home, [title])).toBeNull();
        expect(findRepeats(group([], home, card1, names).tagTypes, home, selected)).toBeNull();

        const { tagTypes, id } = makeRepeatList([], home, selected, items as FrameElement[][], names);

        expect(id).toBe('tt-2');
        expect(tagTypes.map((tagType) => [tagType.id, tagType.name, tagType.kind, tagType.item, tagType.spots.map((spot) => spot.selector), tagType.parts?.map((part) => part.element)])).toEqual([
            ['tt-1', 'Tag type 1', 'content', undefined, [card1[0].selector, card2[0].selector], ['h3', 'img@src', 'p']],
            ['tt-2', 'Tag type 1 list', 'list', 'tt-1', ['body > main'], ['h2', 'div.grid > article:nth-of-type(3) > h3', 'div.grid > article:nth-of-type(3) > img@src']],
        ]);
        // Dissolving the item leaves the list its own parts.
        expect(dissolve(tagTypes, home, ['tt-1'])).toEqual([expect.objectContaining({ id: 'tt-2', kind: 'content' })]);
        expect(dissolve(tagTypes, home, ['tt-1'])[0]).not.toHaveProperty('item');
    });

    it('refuses to change an integration tag type, and to combine or link plain markup', () => {
        const tagTypes: TagType[] = [
            { id: 'tt-1', name: 'Events', kind: 'integration', reusable: false, confirmed: true, source: 'ai', spots: [{ region_id: 'rg-1', page_type: 'home', selector: card1[0].selector }], parts: [{ id: 'p1', name: 'heading', element: 'h3', editors: 'editable' }] },
            { id: 'tt-2', name: 'Footer', kind: 'layout_only', reusable: false, confirmed: true, source: 'hand', spots: [{ region_id: 'rg-2', page_type: 'home', selector: 'body > footer' }] },
            ...group([], home, [title], names).tagTypes.map((tagType) => ({ ...tagType, id: 'tt-3' })),
        ];

        for (const operation of ['group', 'addTo', 'combine', 'link', 'takeOut', 'dissolve'] as const) {
            expect(blockedBy(operation, tagTypes, selectionInfo(tagTypes, home, [card1[1], title]))).toBe('integration');
        }

        // Its settings stay open to it.
        expect(blockedBy('edit', tagTypes, selectionInfo(tagTypes, home, [card1[1]]))).toBeNull();
        expect(blockedBy('combine', tagTypes, selectionInfo(tagTypes, home, [footer, title]))).toBe('static');
        expect(blockedBy('combine', tagTypes, selectionInfo(tagTypes, home, [note, title]))).toBe('static');
        expect(blockedBy('link', tagTypes, selectionInfo(tagTypes, home, [footer]))).toBe('static');
        expect(blockedBy('group', tagTypes, selectionInfo(tagTypes, home, [footer, title]))).toBeNull();
        expect(blockedBy('takeOut', tagTypes, selectionInfo(tagTypes, home, [title]))).toBeNull();
    });

    it('lists the tag types with a place on a template, also those on every template', () => {
        const spot = (pageType: string) => ({ region_id: `rg-${pageType}`, page_type: pageType, selector: 'body > main' });
        const tagType = (id: string, pageTypes: string[]): TagType => ({ id, name: id, kind: 'layout_only', reusable: false, confirmed: true, source: 'hand', spots: pageTypes.map(spot) });
        const tagTypes = [tagType('tt-hero', ['home', 'about']), tagType('tt-footer', ['*']), tagType('tt-form', ['contact'])];

        expect(tagTypesOn(tagTypes, 'home').map((entry) => entry.id)).toEqual(['tt-hero', 'tt-footer']);
        expect(tagTypesOn(tagTypes, 'contact').map((entry) => entry.id)).toEqual(['tt-footer', 'tt-form']);
        expect(tagTypesOn([], 'home')).toEqual([]);
    });

    it('creates tag types unconfirmed, also a repeat list and its item, for the designer to confirm', () => {
        const items = findRepeats([], home, [...card1, ...card2]) as FrameElement[][];
        const list = makeRepeatList([], home, [...card1, ...card2], items, names);

        expect(list.tagTypes.map(({ kind, confirmed }) => ({ kind, confirmed }))).toEqual([{ kind: 'content', confirmed: false }, { kind: 'list', confirmed: false }]);
        expect(group([], home, [footer], names).tagTypes[0].confirmed).toBe(false);
    });
});

describe('a tag type on every page (page_type *)', () => {
    const footerNote: TagType = {
        id: 'tt-2', name: 'Footer', kind: 'content', reusable: false, confirmed: true, source: 'ai',
        spots: [{ region_id: 'rg-2', page_type: '*', selector: 'body > footer', missing_parts: ['p2'] }],
        parts: [
            { id: 'p1', name: 'text', element: 'p', field_types: ['text'], editors: 'editable' },
            { id: 'p2', name: 'image', element: 'img@src', field_types: ['image'], editors: 'editable' },
        ],
    };

    it('gets one place per template, the first keeping its region id; other tag types stay as they are', () => {
        const [heading] = group([], home, [title], names).tagTypes;
        const expanded = expandEverywhere([heading, footerNote], ['about', 'home', 'news']);

        expect(expanded[0]).toBe(heading);
        expect(expanded[1].spots).toEqual([
            { region_id: 'rg-2', page_type: 'about', selector: 'body > footer', missing_parts: ['p2'] },
            { region_id: 'rg-3', page_type: 'home', selector: 'body > footer', missing_parts: ['p2'] },
            { region_id: 'rg-4', page_type: 'news', selector: 'body > footer', missing_parts: ['p2'] },
        ]);
        expect(expandEverywhere([footerNote], [])).toEqual([footerNote]);
    });

    it('is then combined on this page only, and stays on the other pages, which the notice tells', () => {
        const [heading] = group([], home, [title], names).tagTypes;
        const before = expandEverywhere([heading, footerNote], ['about', 'home', 'news']);
        const { owners } = selectionInfo(before, home, [title, footer, note]);

        expect(alsoAloneOn(before, home, owners, names)).toEqual([{ name: 'Footer', pages: ['about', 'news'] }]);
        expect(combine(before, home, owners, names).tagTypes.find((tagType) => tagType.id === 'tt-2')?.spots.map((entry) => entry.page_type)).toEqual(['about', 'news']);
    });
});
