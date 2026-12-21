import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createWrapper } from '@shared/test/renderWithProviders';

import { TagTypeTools } from '@/components/TagTypeTools/TagTypeTools';
import type { FrameElement } from '@/helper/frameEditing/frameEditing';
import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';
import { useTagTypeActions } from '@/hooks/useTagTypeActions';
import { useEditingStore } from '@/store/useEditingStore';
import { useTagTypeStore } from '@/store/useTagTypeStore';

import { TagTypeChoice } from './TagTypeChoice';

import '@/i18n';

const element = (id: number, parentId: number | null, tag: string, kind: FrameElement['kind'], selector: string): FrameElement => ({ id, parentId, tag, kind, text: '', hasBackground: false, selector, className: '' });

// The home template: a hero heading and text, and a list of two links.
const elements = [
    element(1, null, 'h1', 'heading', 'body > h1'),
    element(2, null, 'p', 'text', 'body > p'),
    element(3, null, 'ul', 'container', 'body > ul'),
    element(4, 3, 'li', 'container', 'body > ul > li:nth-of-type(1)'),
    element(5, 4, 'a', 'link', 'body > ul > li:nth-of-type(1) > a'),
    element(6, 3, 'li', 'container', 'body > ul > li:nth-of-type(2)'),
    element(7, 6, 'a', 'link', 'body > ul > li:nth-of-type(2) > a'),
];

// The selection bar as the canvas shows it: the choice in place of the tools.
function Bar() {
    const actions = useTagTypeActions();

    return actions.choice ? <TagTypeChoice actions={actions} /> : <div role="toolbar"><TagTypeTools actions={actions} /></div>;
}

function renderBar(ids: number[], tagTypes: TagType[] = []) {
    useTagTypeStore.getState().load('12', 'r0002-7f3a', tagTypes);
    useEditingStore.getState().openTemplate('home');
    useEditingStore.getState().setElements(elements);
    useEditingStore.getState().setSelection({ count: ids.length, canSelectParent: false, rect: null, viewport: { width: 1000, height: 700 }, ids });

    return render(<Bar />, { wrapper: createWrapper() });
}

const summary = () => useTagTypeStore.getState().tagTypes.map(({ name, kind, item, spots }) => ({ name, kind, item, spots: spots.map((spot) => spot.selector) }));

describe('TagTypeChoice', () => {
    beforeEach(() => {
        useEditingStore.getState().reset();
        useTagTypeStore.getState().reset();
    });

    it('asks before grouping repeated items, "Save as repetition" in focus, which makes a list around one tag type', async () => {
        const user = userEvent.setup();

        renderBar([3, 4, 5, 6, 7]);
        await user.click(screen.getByRole('button', { name: 'Create tag type (G)' }));

        const question = screen.getByRole('group', { name: 'Repetition detected' });

        expect(question).toHaveTextContent('One tag type for all 2 items – extendable as a list.');
        expect(screen.getByRole('button', { name: 'Save as repetition' })).toHaveFocus();

        await user.click(screen.getByRole('button', { name: 'Save as repetition' }));
        await vi.waitFor(() => expect(useTagTypeStore.getState().openTagTypeId).toBe('tt-2'));
        expect(screen.queryByText('“Tag type 1 list” created')).not.toBeInTheDocument();
        expect(summary()).toEqual([
            { name: 'Tag type 1', kind: 'content', item: undefined, spots: ['body > ul > li:nth-of-type(1)', 'body > ul > li:nth-of-type(2)'] },
            { name: 'Tag type 1 list', kind: 'list', item: 'tt-1', spots: ['body > ul'] },
        ]);
    });

    it('groups repeated items statically into one tag type when asked to, and goes back to the bar on Cancel', async () => {
        const user = userEvent.setup();

        renderBar([3, 4, 5, 6, 7]);
        await user.click(screen.getByRole('button', { name: 'Create tag type (G)' }));
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(screen.queryByRole('group')).not.toBeInTheDocument();
        expect(useTagTypeStore.getState().tagTypes).toEqual([]);

        await user.click(screen.getByRole('button', { name: 'Create tag type (G)' }));
        await user.click(screen.getByRole('button', { name: 'Group statically' }));
        await vi.waitFor(() => expect(useTagTypeStore.getState().openTagTypeId).toBe('tt-1'));
        expect(screen.queryByText('“Tag type 1” created')).not.toBeInTheDocument();
        expect(summary()).toEqual([{ name: 'Tag type 1', kind: 'content', item: undefined, spots: ['body > ul'] }]);
    });

    it('says which tag types stay alone on other pages before combining them', async () => {
        const user = userEvent.setup();
        const hero: TagType = {
            id: 'tt-1', name: 'Hero', kind: 'content', reusable: false, confirmed: true, source: 'hand',
            spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > h1' }, { region_id: 'rg-2', page_type: 'news', selector: 'body > h1' }],
            parts: [{ id: 'p1', name: 'heading', element: ':scope', field_types: ['heading'], editors: 'editable' }],
        };
        const intro: TagType = {
            id: 'tt-2', name: 'Intro', kind: 'content', reusable: false, confirmed: true, source: 'hand',
            spots: [{ region_id: 'rg-3', page_type: 'home', selector: 'body > p' }],
            parts: [{ id: 'p1', name: 'text', element: ':scope', field_types: ['text'], editors: 'editable' }],
        };

        renderBar([1, 2], [hero, intro]);
        await user.click(screen.getByRole('button', { name: 'Combine 2 tag types into one' }));

        const question = screen.getByRole('group', { name: 'Combine 2 tag types into one' });

        expect(question).toHaveTextContent('Hero also appears alone on news – it stays a tag type of its own there');
        expect(useTagTypeStore.getState().tagTypes).toEqual([hero, intro]);

        await user.click(screen.getByRole('button', { name: 'Combine' }));
        expect(await screen.findByText('2 tag types combined into “Hero”')).toBeInTheDocument();
        expect(useTagTypeStore.getState().tagTypes.filter((tagType) => tagType.spots.some((spot) => spot.page_type === 'home')).map((tagType) => tagType.spots)).toEqual([
            [{ region_id: expect.any(String), page_type: 'home', selector: 'body' }],
        ]);
        // On news Hero stays on its own.
        expect(useTagTypeStore.getState().tagTypes.find((tagType) => tagType.id === 'tt-1')?.spots).toEqual([hero.spots[1]]);
    });
});
