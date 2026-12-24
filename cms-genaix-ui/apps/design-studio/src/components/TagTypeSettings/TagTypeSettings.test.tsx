import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createWrapper } from '@shared/test/renderWithProviders';

import type { FrameElement } from '@/helper/frameEditing/frameEditing';
import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';
import { useTagTypeSettings } from '@/hooks/useTagTypeSettings';
import { useEditingStore } from '@/store/useEditingStore';
import { useTagTypeStore } from '@/store/useTagTypeStore';

import { TagTypeSettings } from './TagTypeSettings';

import '@/i18n';

const element = (id: number, tag: string, kind: FrameElement['kind'], selector: string, text = ''): FrameElement => ({ id, parentId: null, tag, kind, text, hasBackground: false, selector, className: '' });

// The home template: a teaser with a heading and a text.
const elements = [
    element(1, 'article', 'container', 'body > article'),
    element(2, 'h3', 'heading', 'body > article > h3', 'New in our shop'),
    element(3, 'p', 'text', 'body > article > p', 'All about it'),
];
const teaser: TagType = {
    id: 'tt-1', name: 'Teaser', kind: 'content', reusable: false, confirmed: false, source: 'hand',
    spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > article' }],
    parts: [
        { id: 'p1', name: 'heading', element: 'h3', field_types: ['string', 'text'], editors: 'editable' },
        { id: 'p2', name: 'text', element: 'p', field_types: ['text', 'html'], editors: 'editable' },
    ],
};

// The panel's body as `SetPanel` shows it: the settings while a tag type's are open, else nothing.
function Panel() {
    const settings = useTagTypeSettings();
    const { tagType } = settings;

    return tagType ? <TagTypeSettings settings={{ ...settings, tagType }} /> : <p>layers</p>;
}

/** Opens the teaser's settings; `before`: as a draft created from those tag types. */
function renderSettings(tagTypes: TagType[] = [teaser], before?: TagType[]) {
    useTagTypeStore.getState().load('12', 'r0002-7f3a', before ?? tagTypes);
    useTagTypeStore.getState().change(tagTypes);
    useTagTypeStore.getState().openSettings(tagTypes[0]!.id, { before });
    useEditingStore.getState().openTemplate('home');
    useEditingStore.getState().setElements(elements);

    return { user: userEvent.setup(), ...render(<Panel />, { wrapper: createWrapper() }) };
}

const stored = () => useTagTypeStore.getState().tagTypes[0];
const parts = () => within(screen.getByRole('list', { name: 'Parts' })).getAllByRole('listitem');

describe('TagTypeSettings', () => {
    beforeEach(() => {
        useEditingStore.getState().reset();
        useTagTypeStore.getState().reset();
    });

    it('shows the tag type: its name, Reusable, its type, its parts with what they may hold; a draft offers only Confirm', () => {
        renderSettings([teaser], []);

        expect(screen.getByRole('region', { name: 'Settings of “Teaser”' })).toBeInTheDocument();
        expect(screen.getByRole('textbox', { name: 'Tag type name' })).toHaveValue('Teaser');
        expect(screen.getByRole('button', { name: 'Reusable' })).toHaveAttribute('aria-pressed', 'false');
        expect(screen.getByRole('button', { name: 'Content' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: 'Layout only' })).toHaveAttribute('aria-pressed', 'false');
        expect(parts().map((row) => row.textContent)).toEqual(['1Short text, Text', '2Text, Formatted text']);
        expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Dissolve “Teaser”' })).not.toBeInTheDocument();
    });

    it('renames the tag type on Enter and keeps the old name for an empty one; renames a part when leaving its field', async () => {
        const { user } = renderSettings();
        const name = screen.getByRole('textbox', { name: 'Tag type name' });

        await user.clear(name);
        await user.type(name, 'Hero{Enter}');
        expect(stored().name).toBe('Hero');
        expect(screen.getByRole('region', { name: 'Settings of “Hero”' })).toBeInTheDocument();

        await user.clear(screen.getByRole('textbox', { name: 'Tag type name' }));
        await user.tab();
        expect(stored().name).toBe('Hero');
        expect(screen.getByRole('textbox', { name: 'Tag type name' })).toHaveValue('Hero');

        const [heading] = within(screen.getByRole('list', { name: 'Parts' })).getAllByRole('textbox', { name: 'Name' });

        await user.clear(heading!);
        await user.type(heading!, 'Headline');
        await user.tab();
        expect(stored().parts?.[0].name).toBe('Headline');
    });

    it('makes it reusable, and switches to Layout only and back, keeping the parts', async () => {
        const { user } = renderSettings();

        await user.click(screen.getByRole('button', { name: 'Reusable' }));
        expect(stored().reusable).toBe(true);
        expect(screen.getByRole('button', { name: 'Reusable' })).toHaveAttribute('aria-pressed', 'true');

        await user.click(screen.getByRole('button', { name: 'Layout only' }));
        expect(stored()).toMatchObject({ kind: 'layout_only', parts: teaser.parts });
        expect(screen.getByText('Stays exactly as it is in the template. Editors can’t change anything here.')).toBeInTheDocument();
        expect(screen.queryByRole('list', { name: 'Parts' })).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Content' }));
        expect(stored().kind).toBe('content');
        expect(parts()).toHaveLength(2);
    });

    it('switches to External data, saving the mockup\'s example connection; its fields have a role editors cannot change, Required only for an input field', async () => {
        const { user } = renderSettings();

        await user.click(screen.getByRole('button', { name: 'External data' }));
        expect(stored()).toMatchObject({ kind: 'integration', target: { type: 'integration', integration: 'kunde-events', operation: 'list' } });
        expect(screen.getByRole('button', { name: 'External data' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: 'External data' })).toHaveAttribute('title', 'Filled from another system.');
        expect(stored().parts!.map((part) => [part.editors, part.field_types])).toEqual([['fixed', ['output']], ['fixed', ['output']]]);
        expect(screen.queryByRole('button', { name: 'Reusable' })).not.toBeInTheDocument();

        const first = () => parts()[0]!;

        expect(within(first()).getByRole('combobox', { name: 'Role' })).toHaveTextContent('Display');
        expect(within(first()).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Remove part']);

        await user.click(within(first()).getByRole('combobox', { name: 'Role' }));
        await user.click(await screen.findByRole('option', { name: 'Input field · Email' }));
        expect(stored().parts![0]).toMatchObject({ editors: 'fixed', field_types: ['input:email'] });
        expect(within(first()).getByRole('combobox', { name: 'Role' })).toHaveTextContent('Input field · Email');

        await user.click(within(first()).getByRole('button', { name: 'Required' }));
        expect(stored().parts![0]!.field_types).toEqual(['input:email', 'required']);
        expect(within(first()).getByRole('button', { name: 'Required' })).toHaveAttribute('aria-pressed', 'true');

        // Another input type keeps Required; the button drops it.
        await user.click(within(first()).getByRole('combobox', { name: 'Role' }));
        await user.click(await screen.findByRole('option', { name: 'Input field · Date' }));
        expect(stored().parts![0]!.field_types).toEqual(['input:date', 'required']);
        await user.click(within(first()).getByRole('combobox', { name: 'Role' }));
        await user.click(await screen.findByRole('option', { name: 'Button · Submit' }));
        expect(stored().parts![0]!.field_types).toEqual(['button']);
        expect(within(first()).queryByRole('button', { name: 'Required' })).not.toBeInTheDocument();

        // Back to Content: the connection goes, the parts are editable again with what their elements hold by default.
        await user.click(screen.getByRole('button', { name: 'Content' }));
        expect(stored()).not.toHaveProperty('target');
        expect(stored().parts).toEqual(teaser.parts);
    });

    it('explains the type with an (i) beside the switch: content and external data, not layout only', async () => {
        const { user } = renderSettings();

        await user.hover(screen.getByRole('button', { name: 'Explanations' }));
        expect(await screen.findByText('What can editors change?: Numbers match the spots in the preview. Click one to see details.')).toBeInTheDocument();
        expect(screen.getByText(/^Reusable: Goes into the toolkit/)).toBeInTheDocument();
        await user.unhover(screen.getByRole('button', { name: 'Explanations' }));

        await user.click(screen.getByRole('button', { name: 'External data' }));
        await user.hover(screen.getByRole('button', { name: 'Explanations' }));
        expect(await screen.findByText(/^What does the external service need\?: The connection to the service is already in the HTML/)).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Layout only' }));
        expect(screen.queryByRole('button', { name: 'Explanations' })).not.toBeInTheDocument();
    });

    it('links every look-alike on the template when confirmed while Link all is on, a toggle that shows only while there are some', async () => {
        const { user } = renderSettings([{ ...teaser, confirmed: true }]);
        const lookAlikes = [
            ...elements,
            element(4, 'article', 'container', 'body > section > article:nth-of-type(1)'),
            element(5, 'h3', 'heading', 'body > section > article:nth-of-type(1) > h3', 'Opening hours'),
            element(6, 'p', 'text', 'body > section > article:nth-of-type(1) > p', 'From Monday'),
            element(7, 'article', 'container', 'body > section > article:nth-of-type(2)'),
            element(8, 'h3', 'heading', 'body > section > article:nth-of-type(2) > h3', 'Summer party'),
            element(9, 'p', 'text', 'body > section > article:nth-of-type(2) > p', 'In the park'),
        ];

        // Without look-alikes: no button; a confirmed tag type has no Confirm.
        expect(screen.queryByRole('button', { name: 'Link all' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();

        act(() => {
            useEditingStore.getState().setElements(lookAlikes);
        });

        const linkAll = screen.getByRole('button', { name: 'Link all' });

        expect(linkAll).toHaveAttribute('title', '+2 alike · home ×2');
        expect(linkAll).toHaveAttribute('aria-pressed', 'false');

        // On: nothing linked yet, Confirm shows; off again: Confirm goes.
        await user.click(linkAll);
        expect(linkAll).toHaveAttribute('aria-pressed', 'true');
        expect(stored().spots).toHaveLength(1);
        await user.click(linkAll);
        expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();

        await user.click(linkAll);
        await user.click(screen.getByRole('button', { name: 'Confirm' }));
        expect(stored().spots.map((entry) => entry.selector)).toEqual(['body > article', 'body > section > article:nth-of-type(1)', 'body > section > article:nth-of-type(2)']);
        expect(screen.getByText('layers')).toBeInTheDocument();
        expect(await screen.findByText('Linked with “Teaser”')).toBeInTheDocument();
    });

    it('drops Link all when the settings are left without Confirm', async () => {
        const { user } = renderSettings();

        act(() => {
            useEditingStore.getState().setElements([
                ...elements,
                element(4, 'article', 'container', 'body > section > article'),
                element(5, 'h3', 'heading', 'body > section > article > h3', 'Opening hours'),
                element(6, 'p', 'text', 'body > section > article > p', 'From Monday'),
            ]);
        });
        await user.click(screen.getByRole('button', { name: 'Link all' }));
        await user.click(screen.getByRole('button', { name: 'All tag types' }));
        expect(stored().spots).toHaveLength(1);

        act(() => {
            useTagTypeStore.getState().openSettings('tt-1');
        });
        expect(screen.getByRole('button', { name: 'Link all' })).toHaveAttribute('aria-pressed', 'false');
    });

    it('offers no Content for a layout-only tag type without parts, and shows a list\'s type without a switch', () => {
        const footer: TagType = { id: 'tt-2', name: 'Footer', kind: 'layout_only', reusable: false, confirmed: true, source: 'hand', spots: [{ region_id: 'rg-2', page_type: 'home', selector: 'body > footer' }] };
        const { unmount } = renderSettings([footer]);

        expect(screen.getByRole('button', { name: 'Content' })).toHaveAttribute('aria-disabled', 'true');
        expect(screen.getByRole('button', { name: 'Content' })).toHaveAttribute('title', 'Editors fill it in. Add parts with “Add to” first.');
        unmount();

        renderSettings([{ ...teaser, kind: 'list', item: 'tt-9' }]);
        expect(screen.queryByRole('group', { name: 'Type' })).not.toBeInTheDocument();
        expect(screen.getByText('Repeats')).toBeInTheDocument();
    });

    it('makes a part fixed with the template\'s text, required only while editable, and removes parts but the last', async () => {
        const { user } = renderSettings();
        const [heading] = parts();

        await user.click(within(heading!).getByRole('button', { name: 'Editable' }));
        expect(stored().parts?.[0]).toMatchObject({ editors: 'fixed', value: 'New in our shop' });
        expect(parts()[0]).toHaveTextContent('“New in our shop”');
        expect(within(parts()[0]!).getByRole('button', { name: 'Required' })).toHaveAttribute('aria-disabled', 'true');

        await user.click(within(parts()[0]!).getByRole('button', { name: 'Editable' }));
        await user.click(within(parts()[0]!).getByRole('button', { name: 'Required' }));
        // Editable again, the template's text is its sample.
        expect(stored().parts?.[0]).toEqual({ id: 'p1', name: 'heading', element: 'h3', field_types: ['string', 'text'], editors: 'required', value: 'New in our shop' });

        await user.click(within(parts()[1]!).getByRole('button', { name: 'Remove part' }));
        expect(stored().parts?.map((part) => part.id)).toEqual(['p1']);
        expect(within(parts()[0]!).getByRole('button', { name: 'The last part can’t be removed. Switch to Layout only instead.' })).toHaveAttribute('aria-disabled', 'true');
    });

    it('shows an editable part\'s sample, the template\'s text at first, applies a change when leaving the field, and has none for a fixed part', async () => {
        const { user } = renderSettings([{ ...teaser, parts: teaser.parts?.map((part) => part.id === 'p1' ? { ...part, value: 'New in our shop' } : part) }]);
        const sample = within(parts()[0]!).getByRole('textbox', { name: 'Sample value' });

        expect(sample).toHaveValue('New in our shop');
        await user.clear(sample);
        await user.type(sample, 'Opening hours{Enter}');
        expect(stored().parts?.[0]).toMatchObject({ editors: 'editable', value: 'Opening hours' });

        await user.click(within(parts()[0]!).getByRole('button', { name: 'Editable' }));
        expect(within(parts()[0]!).queryByRole('textbox', { name: 'Sample value' })).not.toBeInTheDocument();
    });

    it('confirms and closes; an existing tag type is dissolved on the template, with Undo', async () => {
        const { user, unmount } = renderSettings([teaser], []);

        await user.click(screen.getByRole('button', { name: 'Confirm' }));
        expect(stored().confirmed).toBe(true);
        expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: null, draft: null });
        expect(screen.getByText('layers')).toBeInTheDocument();
        unmount();

        renderSettings([{ ...teaser, confirmed: true }]);
        expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Dissolve “Teaser”' }));
        expect(useTagTypeStore.getState()).toMatchObject({ tagTypes: [], openTagTypeId: null });

        await user.click(await screen.findByRole('button', { name: 'Undo' }));
        expect(useTagTypeStore.getState().tagTypes).toHaveLength(1);
    });

    it('says "created" only when a draft is confirmed, under its name then, with Undo back to before; "split off" for one split off', async () => {
        const { user, unmount } = renderSettings([teaser], []);
        const name = screen.getByRole('textbox', { name: 'Tag type name' });

        expect(screen.queryByText(/created/)).not.toBeInTheDocument();
        await user.clear(name);
        await user.type(name, 'Hero{Enter}');
        await user.click(screen.getByRole('button', { name: 'Confirm' }));
        expect(await screen.findByText('“Hero” created')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Undo' }));
        expect(useTagTypeStore.getState().tagTypes).toEqual([]);
        unmount();
        useTagTypeStore.getState().reset();

        renderSettings([teaser], []);
        act(() => useTagTypeStore.getState().openSettings('tt-1', { before: [], from: 'Card' }));
        await user.click(screen.getByRole('button', { name: 'Confirm' }));
        expect(await screen.findByText('“Teaser” split off from “Card”')).toBeInTheDocument();
    });

    it('says nothing when confirming a tag type that is no draft', async () => {
        const { user } = renderSettings();

        await user.click(screen.getByRole('button', { name: 'Confirm' }));
        expect(stored().confirmed).toBe(true);
        expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    });

    it('says "Tag type updated" for a moment after a change of a confirmed tag type, not for a name left as it was, a draft or an unconfirmed one', async () => {
        const { user, unmount } = renderSettings([{ ...teaser, confirmed: true }]);
        const name = screen.getByRole('textbox', { name: 'Tag type name' });
        const before = useTagTypeStore.getState().tagTypes;

        // Left as it was: no change.
        await user.click(name);
        await user.tab();
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
        expect(useTagTypeStore.getState().tagTypes).toBe(before);

        vi.useFakeTimers({ shouldAdvanceTime: true });
        await user.click(screen.getByRole('button', { name: 'Reusable' }));
        expect(screen.getByRole('status')).toHaveTextContent('Tag type updated');
        act(() => vi.advanceTimersByTime(2200));
        expect(screen.getByRole('status')).toHaveAttribute('data-leaving');
        act(() => vi.advanceTimersByTime(200));
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
        vi.useRealTimers();
        unmount();
        useTagTypeStore.getState().reset();

        // Unconfirmed, or a draft: "Confirm" stands there instead.
        const second = renderSettings();

        await second.user.click(screen.getByRole('button', { name: 'Reusable' }));
        expect(useTagTypeStore.getState().tagTypes[0]!.reusable).toBe(true);
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('marks the part whose pin is hovered or opened in the page, and hovers or opens it from its row', async () => {
        const { user } = renderSettings();
        const rows = within(screen.getByRole('list', { name: 'Parts' })).getAllByRole('listitem');

        act(() => {
            useTagTypeStore.getState().setOpenPart('p2');
            useTagTypeStore.getState().setHoveredPart('p1');
        });
        expect(rows.map((row) => [row.hasAttribute('data-open'), row.hasAttribute('data-hovered')])).toEqual([[false, true], [true, false]]);

        await user.hover(rows[1]!);
        expect(useTagTypeStore.getState().hoveredPartId).toBe('p2');
        await user.unhover(rows[1]!);
        expect(useTagTypeStore.getState().hoveredPartId).toBeNull();

        await user.click(within(rows[0]!).getByRole('textbox', { name: 'Name' }));
        expect(useTagTypeStore.getState().openPartId).toBe('p1');
        expect(rows[0]).toHaveAttribute('data-open');
    });

    it('discards a draft when going back without confirming, with Undo, which brings it back with its settings', async () => {
        const { user } = renderSettings([teaser], []);

        await user.click(screen.getByRole('button', { name: 'All tag types' }));
        expect(useTagTypeStore.getState()).toMatchObject({ tagTypes: [], openTagTypeId: null, draft: null });
        expect(await screen.findByText('“Teaser” discarded – not confirmed')).toBeInTheDocument();
        expect(screen.getByText('layers')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Undo' }));
        expect(useTagTypeStore.getState()).toMatchObject({ tagTypes: [teaser], openTagTypeId: 'tt-1', draft: { id: 'tt-1', before: [] } });
        expect(screen.getByRole('region', { name: 'Settings of “Teaser”' })).toBeInTheDocument();
    });
});
