import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createWrapper } from '@shared/test/renderWithProviders';

import type { FrameElement } from '@/helper/frameEditing/frameEditing';
import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';
import { useTagTypeActions } from '@/hooks/useTagTypeActions';
import { useEditingStore } from '@/store/useEditingStore';
import { useTagTypeStore } from '@/store/useTagTypeStore';

import { TagTypeTools } from './TagTypeTools';

import '@/i18n';

const element = (id: number, parentId: number | null, tag: string, kind: FrameElement['kind'], selector: string): FrameElement => ({ id, parentId, tag, kind, text: '', hasBackground: false, selector, className: '' });

// The home template: an intro box with a heading and a text, and a heading of its own.
const elements = [
    element(1, null, 'div', 'container', 'body > div'),
    element(2, 1, 'h2', 'heading', 'body > div > h2'),
    element(3, 1, 'p', 'text', 'body > div > p'),
    element(4, null, 'h1', 'heading', 'body > h1'),
];

function Tools() {
    return <TagTypeTools actions={useTagTypeActions()} />;
}

/** The bar's tools on the home template with `ids` selected and the set's tag types `tagTypes`. */
function renderTools(ids: number[], tagTypes: TagType[] = []) {
    useTagTypeStore.getState().load('12', 'r0002-7f3a', tagTypes);
    useEditingStore.getState().openTemplate('home');
    useEditingStore.getState().setElements(elements);
    useEditingStore.getState().setSelection({ count: ids.length, canSelectParent: false, rect: null, viewport: { width: 1000, height: 700 }, ids });

    return render(<Tools />, { wrapper: createWrapper() });
}

const labels = () => screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'));

describe('TagTypeTools', () => {
    beforeEach(() => {
        useEditingStore.getState().reset();
        useTagTypeStore.getState().reset();
    });

    it('offers nothing without a selection', () => {
        renderTools([]);

        expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });

    it('groups elements in no tag type into a new one, without a toast before Confirm, and clears the selection', async () => {
        const user = userEvent.setup();

        renderTools([2, 3]);
        expect(labels()).toEqual(['Create tag type (G)']);

        await user.click(screen.getByRole('button', { name: 'Create tag type (G)' }));

        await vi.waitFor(() => expect(useTagTypeStore.getState().openTagTypeId).toBe('tt-1'));
        expect(screen.queryByText('“Tag type 1” created')).not.toBeInTheDocument();
        expect(useTagTypeStore.getState().tagTypes.map(({ name, spots, parts }) => [name, spots.map((spot) => spot.selector), parts?.map((part) => part.element)])).toEqual([
            ['Tag type 1', ['body > div'], ['h2', 'p']],
        ]);
        expect(useEditingStore.getState().command).toEqual({ name: 'clear' });
    });

    it('offers to split off, take out, dissolve and open the settings for a part of a tag type, which opens them at its place', async () => {
        const intro: TagType = {
            id: 'tt-1', name: 'Intro', kind: 'content', reusable: false, confirmed: true, source: 'hand',
            spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > div' }],
            parts: [{ id: 'p1', name: 'heading', element: 'h2', field_types: ['heading'], editors: 'editable' }, { id: 'p2', name: 'text', element: 'p', field_types: ['text'], editors: 'editable' }],
        };

        const user = userEvent.setup();

        renderTools([2], [intro]);

        expect(labels()).toEqual([
            'Split off from “Intro” into a tag type of its own (G)', 'Take out of the tag type (Del)', 'Dissolve tag type (Shift+G)', "Open the tag type's settings",
        ]);

        await user.click(screen.getByRole('button', { name: "Open the tag type's settings" }));
        expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: 'tt-1', openRegionId: 'rg-1', draft: null });
    });

    it('offers combining two tag types and adding to one, and refuses static markup to combine with', () => {
        const heading = (id: string, name: string, selector: string): TagType => ({
            id, name, kind: 'content', reusable: false, confirmed: true, source: 'hand',
            spots: [{ region_id: `rg-${id}`, page_type: 'home', selector }],
            parts: [{ id: 'p1', name: 'heading', element: ':scope', field_types: ['heading'], editors: 'editable' }],
        });

        const { unmount } = renderTools([4, 2], [heading('tt-1', 'Hero', 'body > h1'), heading('tt-2', 'Intro', 'body > div > h2')]);

        expect(screen.getByRole('button', { name: 'Combine 2 tag types into one' })).toHaveTextContent('Combine');
        unmount();

        // A heading in a tag type and a text in none: add it, but not combine.
        renderTools([4, 3], [heading('tt-1', 'Hero', 'body > h1')]);
        expect(screen.getByRole('button', { name: 'Add to “Hero”' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: /^Combine/ })).not.toBeInTheDocument();
    });

    it('shows an operation a rule refuses as disabled, with the reason in its name and title, and does nothing on a click', async () => {
        const user = userEvent.setup();
        const events: TagType = {
            id: 'tt-1', name: 'Events', kind: 'integration', reusable: false, confirmed: true, source: 'ai',
            spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > h1' }],
            parts: [{ id: 'p1', name: 'title', element: ':scope', field_types: ['heading'], editors: 'editable' }],
        };

        renderTools([4], [events]);

        const takeOut = screen.getByRole('button', { name: 'Take out of the tag type (Del) · Integration block: its data model cannot be changed' });

        expect(takeOut).toHaveAttribute('aria-disabled', 'true');
        expect(takeOut).toHaveAttribute('title', 'Take out of the tag type (Del) · Integration block: its data model cannot be changed');
        await user.click(takeOut);
        expect(useTagTypeStore.getState().tagTypes).toEqual([events]);
    });

    it('opens a new tag type\'s settings as a draft; creating another discards the draft first, with a toast', async () => {
        const user = userEvent.setup();

        renderTools([2, 3]);
        await user.click(screen.getByRole('button', { name: 'Create tag type (G)' }));
        expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: 'tt-1', draft: { id: 'tt-1', before: [] } });
        expect(useTagTypeStore.getState().tagTypes[0]).toMatchObject({ id: 'tt-1', confirmed: false });

        act(() => useEditingStore.getState().setSelection({ count: 1, canSelectParent: false, rect: null, viewport: { width: 1000, height: 700 }, ids: [4] }));
        await user.click(screen.getByRole('button', { name: 'Create tag type (G)' }));
        expect(await screen.findByText('“Tag type 1” discarded – not confirmed')).toBeInTheDocument();
        expect(useTagTypeStore.getState().tagTypes.map(({ id, name }) => ({ id, name }))).toEqual([{ id: 'tt-1', name: 'Tag type 1' }]);
        expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: 'tt-1', draft: { id: 'tt-1', before: [] } });
        expect(useTagTypeStore.getState().tagTypes[0]?.spots[0]?.selector).toBe('body > h1');
    });

    it('keeps a draft the selection holds part of when creating from it: combining puts it into the new tag type', async () => {
        const user = userEvent.setup();
        const hero: TagType = {
            id: 'tt-1', name: 'Hero', kind: 'content', reusable: false, confirmed: true, source: 'hand',
            spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > h1' }],
            parts: [{ id: 'p1', name: 'heading', element: ':scope', field_types: ['string', 'text'], editors: 'editable' }],
        };

        renderTools([2, 3], [hero]);
        await user.click(screen.getByRole('button', { name: 'Create tag type (G)' }));
        expect(useTagTypeStore.getState().draft?.id).toBe('tt-2');

        act(() => useEditingStore.getState().setSelection({ count: 3, canSelectParent: false, rect: null, viewport: { width: 1000, height: 700 }, ids: [2, 3, 4] }));
        await user.click(screen.getByRole('button', { name: 'Combine 2 tag types into one' }));
        expect(screen.queryByText(/discarded/)).not.toBeInTheDocument();
        expect(useTagTypeStore.getState().tagTypes.map(({ id, confirmed, parts }) => ({ id, confirmed, parts: parts?.length }))).toEqual([{ id: 'tt-3', confirmed: false, parts: 3 }]);
        expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: 'tt-3', draft: null });
    });

    it('opens the settings of the one tag type the selection is with Edit (no draft), and combining opens the combined one\'s', async () => {
        const user = userEvent.setup();
        const tagType = (id: string, selector: string, element: string): TagType => ({
            id, name: id, kind: 'content', reusable: false, confirmed: true, source: 'hand',
            spots: [{ region_id: `rg-${id}`, page_type: 'home', selector }],
            parts: [{ id: 'p1', name: 'heading', element, field_types: ['string', 'text'], editors: 'editable' }],
        });

        const { unmount } = renderTools([4], [tagType('tt-1', 'body > h1', ':scope')]);

        await user.click(screen.getByRole('button', { name: "Open the tag type's settings" }));
        expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: 'tt-1', draft: null });
        expect(useEditingStore.getState().command).toEqual({ name: 'clear' });
        unmount();
        useTagTypeStore.getState().reset();

        renderTools([2, 4], [tagType('tt-1', 'body > h1', ':scope'), tagType('tt-2', 'body > div > h2', ':scope')]);
        expect(labels()).not.toContain("Open the tag type's settings");
        await user.click(screen.getByRole('button', { name: 'Combine 2 tag types into one' }));
        expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: 'tt-3', draft: null });
        expect(useTagTypeStore.getState().tagTypes.find((entry) => entry.id === 'tt-3')?.confirmed).toBe(false);
    });
});
