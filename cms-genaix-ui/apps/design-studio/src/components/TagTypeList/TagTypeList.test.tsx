import { QueryClient } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWrapper } from '@shared/test/renderWithProviders';

import type { FrameElement } from '@/helper/frameEditing/frameEditing';
import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';
import { templateSetKeys } from '@/hooks/useTemplateSetQueries';
import { type OpenTemplateSet, saveTagTypes } from '@/services/templateSetService/templateSetService';
import { useEditingStore } from '@/store/useEditingStore';
import { useTagTypeStore } from '@/store/useTagTypeStore';

import { TagTypeList } from './TagTypeList';

import '@/i18n';

// The real service, its saving replaced per test.
vi.mock('@/services/templateSetService/templateSetService', async (importOriginal) => {
    const original = await importOriginal<typeof import('@/services/templateSetService/templateSetService')>();

    return { ...original, saveTagTypes: vi.fn() };
});

const element = (id: number, parentId: number | null, tag: string, kind: FrameElement['kind'], selector: string, text = ''): FrameElement => ({ id, parentId, tag, kind, text, hasBackground: false, selector, className: '' });

// The home template: two intro boxes (the second with an empty heading), a banner and two cards.
const elements = [
    element(1, null, 'div', 'container', 'body > div:nth-of-type(1)'),
    element(2, 1, 'h2', 'heading', 'body > div:nth-of-type(1) > h2', 'Welcome'),
    element(3, 1, 'p', 'text', 'body > div:nth-of-type(1) > p', 'Our services'),
    element(4, null, 'div', 'container', 'body > div:nth-of-type(2)'),
    element(5, 4, 'h2', 'heading', 'body > div:nth-of-type(2) > h2'),
    element(6, 4, 'p', 'text', 'body > div:nth-of-type(2) > p', 'Opening hours'),
    element(7, null, 'section', 'container', 'body > section'),
    element(8, null, 'ul', 'container', 'body > ul'),
    element(9, 8, 'li', 'container', 'body > ul > li:nth-of-type(1)'),
    element(10, 9, 'a', 'link', 'body > ul > li:nth-of-type(1) > a', 'Contact'),
];
const intro: TagType = {
    id: 'tt-1', name: 'Intro', kind: 'content', reusable: false, confirmed: true, source: 'hand',
    spots: [
        { region_id: 'rg-1', page_type: 'home', selector: 'body > div:nth-of-type(1)' },
        { region_id: 'rg-2', page_type: 'home', selector: 'body > div:nth-of-type(2)' },
        { region_id: 'rg-3', page_type: 'news', selector: 'body > div' },
    ],
    parts: [{ id: 'p1', name: 'heading', element: 'h2', field_types: ['heading'], editors: 'editable' }, { id: 'p2', name: 'text', element: 'p', field_types: ['text'], editors: 'editable' }],
};
const banner: TagType = {
    id: 'tt-2', name: 'Banner', kind: 'layout_only', reusable: false, confirmed: false, source: 'ai',
    spots: [{ region_id: 'rg-4', page_type: 'home', selector: 'body > section' }],
    parts: [],
};
const events: TagType = {
    id: 'tt-3', name: 'Events', kind: 'integration', reusable: false, confirmed: true, source: 'ai',
    spots: [{ region_id: 'rg-5', page_type: 'news', selector: 'body > section' }],
    parts: [],
};
const card: TagType = {
    id: 'tt-4', name: 'Card', kind: 'content', reusable: false, confirmed: true, source: 'hand',
    spots: [{ region_id: 'rg-6', page_type: 'home', selector: 'body > ul > li:nth-of-type(1)' }],
    parts: [{ id: 'p1', name: 'link', element: 'a', field_types: ['link'], editors: 'editable' }],
};
const cards: TagType = {
    id: 'tt-5', name: 'Card list', kind: 'list', item: 'tt-4', reusable: false, confirmed: true, source: 'hand',
    spots: [{ region_id: 'rg-7', page_type: 'home', selector: 'body > ul' }],
    parts: [],
};
const set: OpenTemplateSet = { id: '12', name: 'Stadtwerke', status: 'draft', versionCount: 2, pageCount: 4, updatedAt: new Date(0), nodeId: null, currentRevision: 'r0002-7f3a', variant: 'imported' };

/** The list for the home template of set 12, its tag types `tagTypes` loaded from its current revision. */
function renderList(tagTypes: TagType[]) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });

    queryClient.setQueryData(templateSetKeys.set('12'), set);
    useTagTypeStore.getState().load('12', 'r0002-7f3a', tagTypes);
    useEditingStore.getState().openTemplate('home');
    useEditingStore.getState().setElements(elements);

    return render(<TagTypeList />, { wrapper: createWrapper(queryClient) });
}

const list = () => screen.getByRole('list', { name: 'Tag types of the set' });
// The tag types' rows, which open and close; their places' rows do not.
const rows = () => within(list()).getAllByRole('button').filter((button) => button.hasAttribute('aria-expanded'));
const places = (name: string) => within(screen.getByRole('list', { name })).getAllByRole('button').map((button) => button.textContent);

describe('TagTypeList', () => {
    beforeEach(() => {
        useEditingStore.getState().reset();
        useTagTypeStore.getState().reset();
        vi.mocked(saveTagTypes).mockReset();
        // Nothing else is loaded; the set is in the cache.
        vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => Response.json({}, { status: 404 })));
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('says so when the open template has no tag types, also while other templates have some', () => {
        renderList([events]);

        expect(screen.getByText('No tag types yet.')).toBeInTheDocument();
        expect(screen.queryByRole('list')).not.toBeInTheDocument();
    });

    it('lists only the open template\'s tag types, unconfirmed first, a list before its item, each with its places there, kind and status', () => {
        renderList([card, intro, events, cards, banner]);

        expect(rows().map((row) => row.getAttribute('aria-label'))).toEqual([
            'Banner · 1 place · Layout only · Review',
            'Intro · 2 places · Content · Confirmed',
            'Card list · 1 place · Content · Repeats · Confirmed',
            'Card · 1 place · Content · Confirmed',
        ]);
        // What the row shows: name, the count right behind it, kind, the status as an icon with its name.
        expect(rows()[1]).toHaveTextContent(/^Intro2Content$/);
        expect(within(rows()[1]).getByRole('img', { name: 'Confirmed' })).toHaveAttribute('title', 'Confirmed');
        expect(within(rows()[0]).getByRole('img', { name: 'Review' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Events/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    });

    it('shows a tag type\'s places below it, named after their heading, else their text or link, else "<tag type> <n>"; its row opens and closes them', async () => {
        const user = userEvent.setup();

        renderList([intro, banner, card, cards]);

        expect(places('Intro')).toEqual(['Welcome', 'Opening hours']);
        expect(places('Banner')).toEqual(['Banner 1']);
        expect(places('Card')).toEqual(['Contact']);

        const row = screen.getByRole('button', { name: /^Intro ·/ });

        await user.click(row);
        expect(row).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByRole('list', { name: 'Intro' })).not.toBeInTheDocument();
        await user.click(row);
        expect(row).toHaveAttribute('aria-expanded', 'true');
        expect(places('Intro')).toEqual(['Welcome', 'Opening hours']);
    });

    it('opens the tag type\'s settings at a place with a click on it, clearing the selection', async () => {
        const user = userEvent.setup();

        renderList([intro]);

        await user.click(within(screen.getByRole('list', { name: 'Intro' })).getByRole('button', { name: 'Opening hours' }));
        expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: 'tt-1', openRegionId: 'rg-2' });
        expect(useEditingStore.getState().command).toEqual({ name: 'clear' });
    });

    it('lets a tag type\'s places on the template glow in the page while its row is hovered or focused, a single place while its own is', async () => {
        const user = userEvent.setup();

        renderList([intro]);

        const hovered = () => useEditingStore.getState().hoveredRegionIds;
        const row = screen.getByRole('button', { name: /^Intro ·/ });
        const place = within(screen.getByRole('list', { name: 'Intro' })).getByRole('button', { name: 'Opening hours' });

        await user.hover(row);
        expect(hovered()).toEqual(['rg-1', 'rg-2']);
        await user.unhover(row);
        expect(hovered()).toEqual([]);

        await user.hover(place);
        expect(hovered()).toEqual(['rg-2']);
        await user.unhover(place);
        expect(hovered()).toEqual([]);

        act(() => row.focus());
        expect(hovered()).toEqual(['rg-1', 'rg-2']);
        act(() => row.blur());
        expect(hovered()).toEqual([]);
    });

    it('saves changed tag types as a new revision of the one they were loaded from, then shows no Save', async () => {
        const user = userEvent.setup();

        vi.mocked(saveTagTypes).mockResolvedValue('r0003-1a2b');
        renderList([intro]);
        // Changed, as an operation in the page does it.
        act(() => {
            useTagTypeStore.getState().change([{ ...intro, name: 'Intro 2' }]);
        });
        expect(screen.getByText('Not saved')).toBeInTheDocument();

        const changed = useTagTypeStore.getState().tagTypes;

        await user.click(screen.getByRole('button', { name: 'Save' }));

        expect(await screen.findByText('Tag types saved')).toBeInTheDocument();
        expect(vi.mocked(saveTagTypes)).toHaveBeenCalledExactlyOnceWith({ ...set, currentRevision: 'r0002-7f3a' }, changed);
        expect(useTagTypeStore.getState().revisionId).toBe('r0003-1a2b');
        expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    });

    it('keeps the changes and Save when saving fails', async () => {
        const user = userEvent.setup();

        vi.mocked(saveTagTypes).mockRejectedValue(new Error('500'));
        renderList([intro]);
        act(() => {
            useTagTypeStore.getState().change([{ ...intro, name: 'Intro 2' }]);
        });
        await user.click(screen.getByRole('button', { name: 'Save' }));

        await vi.waitFor(() => expect(vi.mocked(saveTagTypes)).toHaveBeenCalledOnce());
        expect(await screen.findByRole('button', { name: 'Save' })).toBeEnabled();
        expect(useTagTypeStore.getState().revisionId).toBe('r0002-7f3a');
        expect(screen.queryByText('Tag types saved')).not.toBeInTheDocument();
    });
});
