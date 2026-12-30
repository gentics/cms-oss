import { QueryClient } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { UiProvider } from '@shared/components/ui/provider';
import { createWrapper } from '@shared/test/renderWithProviders';

import type { FrameElement } from '@/helper/frameEditing/frameEditing';
import { useDecomposeStore } from '@/store/useDecomposeStore';
import { useEditingStore } from '@/store/useEditingStore';
import { useTagTypeStore } from '@/store/useTagTypeStore';

import { LayerTree } from './LayerTree';

import '@/i18n';

function element(id: number, parentId: number | null, tag: string, kind: FrameElement['kind'], text = '', hasBackground = false): FrameElement {
    return { id, parentId, tag, kind, text, hasBackground, selector: `#e${id}`, className: '' };
}

// As the frame lists them, in page order.
const elements = [
    element(1, null, 'header', 'container'),
    element(2, 1, 'h1', 'heading', 'Welcome'),
    element(3, 1, 'nav', 'container'),
    element(4, 3, 'a', 'link', 'Private'),
    element(5, 3, 'a', 'link', 'Business'),
    element(6, null, 'section', 'container', '', true),
    element(7, 6, 'p', 'text', 'Power'),
    element(8, null, 'svg', 'image'),
];

function renderTree() {
    act(() => {
        useEditingStore.getState().openTemplate('home');
        useEditingStore.getState().setElements(elements);
    });

    return render(<LayerTree />, { wrapper: UiProvider });
}

const tree = () => screen.getByRole('tree', { name: 'Elements of the template' });
const rows = () => within(tree()).getAllByRole('treeitem');
const row = (name: string) => within(tree()).getByRole('treeitem', { name });
const command = () => useEditingStore.getState().command;

describe('LayerTree', () => {
    beforeEach(() => useEditingStore.getState().reset());
    afterEach(() => {
        useEditingStore.getState().reset();
        useTagTypeStore.getState().reset();
        vi.unstubAllGlobals();
    });

    it('cuts an element\'s long text to 30 characters', () => {
        renderTree();
        act(() => useEditingStore.getState().setElements([element(1, null, 'h1', 'heading', 'Build faster with tools that stay out of your way')]));

        expect(row('Build faster with tools that s…, Heading')).toBeInTheDocument();
    });

    it('shows Elements first, at the top level, each row with its text or name and its kind; Tag types has none yet', async () => {
        const user = userEvent.setup();

        renderTree();

        const tabs = within(screen.getByRole('tablist', { name: 'Tag types or elements' })).getAllByRole('tab');

        expect(tabs.map((tab) => tab.textContent)).toEqual(['Tag types0', 'Elements8']);
        expect(screen.getByRole('tab', { name: 'Elements' })).toHaveAttribute('aria-selected', 'true');
        expect(rows().map((item) => item.getAttribute('aria-label'))).toEqual(['Header bar', 'Section · Background', 'Image']);
        expect(rows().map((item) => item.getAttribute('aria-level'))).toEqual(['1', '1', '1']);
        expect(row('Header bar')).toHaveAttribute('aria-expanded', 'false');
        expect(row('Image')).not.toHaveAttribute('aria-expanded');
        expect(row('Header bar')).toHaveAttribute('title', 'Click opens or closes it, Shift+click selects it');

        await user.click(row('Header bar'));
        expect(rows().map((item) => item.getAttribute('aria-label'))).toEqual(['Header bar', 'Welcome, Heading', 'Navigation', 'Section · Background', 'Image']);
        expect(row('Welcome, Heading')).toHaveAttribute('aria-level', '2');
        expect(within(row('Welcome, Heading')).getByText('Heading')).toBeInTheDocument();

        await user.click(screen.getByRole('tab', { name: 'Tag types' }));
        expect(screen.getByText('No tag types yet.')).toBeInTheDocument();
        expect(screen.queryByRole('tree')).not.toBeInTheDocument();
    });

    it('opens and closes a container with a click and selects it with Shift+click; a click on another row selects that one', async () => {
        const user = userEvent.setup();

        renderTree();

        // Entering the row outlines its element in the preview; the click only opens it.
        await user.click(row('Header bar'));
        expect(row('Header bar')).toHaveAttribute('aria-expanded', 'true');
        expect(command()).toEqual({ name: 'hover', id: 1 });

        await user.keyboard('{Shift>}');
        await user.click(row('Header bar'));
        await user.keyboard('{/Shift}');
        expect(command()).toEqual({ name: 'toggle', id: 1 });
        expect(row('Header bar')).toHaveAttribute('aria-expanded', 'true');

        await user.click(row('Welcome, Heading'));
        expect(command()).toEqual({ name: 'toggle', id: 2 });

        await user.click(row('Navigation'));
        await user.click(row('Private, Link'));
        expect(command()).toEqual({ name: 'toggle', id: 4 });

        // Closing the header hides everything inside it, the open navigation too.
        await user.click(row('Header bar'));
        expect(rows().map((item) => item.getAttribute('aria-label'))).toEqual(['Header bar', 'Section · Background', 'Image']);
    });

    it('marks the selected rows and the one hovered in the preview; hovering a row and leaving the tree outline in the preview', async () => {
        const user = userEvent.setup();

        renderTree();
        act(() => {
            useEditingStore.getState().setSelection({ count: 2, canSelectParent: false, rect: null, viewport: { width: 1000, height: 700 }, ids: [6, 8] });
            useEditingStore.getState().setHovered(1);
        });

        expect(rows().map((item) => item.getAttribute('aria-selected'))).toEqual(['false', 'true', 'true']);
        expect(rows().map((item) => item.dataset.hovered)).toEqual(['true', 'false', 'false']);

        await user.hover(row('Image'));
        expect(command()).toEqual({ name: 'hover', id: 8 });

        await user.unhover(tree());
        expect(command()).toEqual({ name: 'hover', id: null });
    });

    it('is one tab stop, moved with ↑ ↓ Home End, opened with →, closed with ←, and acts with Enter, Space and Shift+Enter', async () => {
        const user = userEvent.setup();

        renderTree();

        expect(rows().map((item) => item.tabIndex)).toEqual([0, -1, -1]);
        act(() => row('Header bar').focus());

        await user.keyboard('{ArrowRight}');
        expect(row('Header bar')).toHaveAttribute('aria-expanded', 'true');
        expect(row('Header bar')).toHaveFocus();

        await user.keyboard('{ArrowRight}');
        expect(row('Welcome, Heading')).toHaveFocus();

        await user.keyboard('{ArrowDown}{Enter}');
        expect(row('Navigation')).toHaveAttribute('aria-expanded', 'true');
        expect(command()).toBeNull();

        await user.keyboard('{ArrowRight}');
        expect(row('Private, Link')).toHaveFocus();

        await user.keyboard('[Space]');
        expect(command()).toEqual({ name: 'toggle', id: 4 });

        await user.keyboard('{ArrowLeft}');
        expect(row('Navigation')).toHaveFocus();

        await user.keyboard('{ArrowLeft}');
        expect(row('Navigation')).toHaveAttribute('aria-expanded', 'false');

        await user.keyboard('{Shift>}{Enter}{/Shift}');
        expect(command()).toEqual({ name: 'toggle', id: 3 });

        await user.keyboard('{End}');
        expect(row('Image')).toHaveFocus();
        expect(rows().map((item) => item.tabIndex)).toEqual([-1, -1, -1, -1, 0]);

        await user.keyboard('{Home}{ArrowUp}');
        expect(row('Header bar')).toHaveFocus();
    });

    it('opens on Tag types, with the count of those on the open template, once it has some', () => {
        // Loading the set for "Save" is not answered here.
        vi.stubGlobal('fetch', vi.fn<typeof fetch>(() => new Promise(() => {})));
        useTagTypeStore.getState().load('12', 'r0002-7f3a', [{
            id: 'tt-1', name: 'Header', kind: 'content', reusable: false, confirmed: true, source: 'hand',
            spots: [{ region_id: 'rg-1', page_type: 'home', selector: '#e1' }],
            parts: [{ id: 'p1', name: 'heading', element: 'h1', field_types: ['heading'], editors: 'editable' }],
        }, {
            id: 'tt-2', name: 'Events', kind: 'integration', reusable: false, confirmed: true, source: 'ai',
            spots: [{ region_id: 'rg-2', page_type: 'news', selector: 'body > section' }],
            parts: [],
        }]);
        act(() => {
            useEditingStore.getState().openTemplate('home');
            useEditingStore.getState().setElements(elements);
        });
        render(<LayerTree />, { wrapper: createWrapper(new QueryClient({ defaultOptions: { queries: { retry: false } } })) });

        expect(within(screen.getByRole('tablist', { name: 'Tag types or elements' })).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Tag types1', 'Elements8']);
        expect(screen.getByRole('tab', { name: 'Tag types' })).toHaveAttribute('aria-selected', 'true');
        expect(within(screen.getByRole('list', { name: 'Tag types of the set' })).getAllByRole('button').filter((button) => button.hasAttribute('aria-expanded')).map((button) => button.getAttribute('aria-label'))).toEqual(['Header · 1 place · Content · Confirmed']);
    });

    it('counts GenAIx\'s proposals only as they appear (`useDecompose`)', () => {
        vi.stubGlobal('fetch', vi.fn<typeof fetch>(() => new Promise(() => {})));
        useTagTypeStore.getState().load('12', 'r0003-aaaa', [
            { id: 'tt-1', name: 'Header', kind: 'layout_only', reusable: false, confirmed: false, source: 'ai', spots: [{ region_id: 'rg-1', page_type: '*', selector: '#e1' }], parts: [] },
            { id: 'tt-2', name: 'Intro', kind: 'content', reusable: false, confirmed: false, source: 'ai', spots: [{ region_id: 'rg-2', page_type: 'home', selector: '#e2' }], parts: [] },
        ]);
        act(() => {
            useDecomposeStore.getState().running(new AbortController());
            useDecomposeStore.getState().revealing(['tt-1', 'tt-2']);
            useEditingStore.getState().openTemplate('home');
            useEditingStore.getState().setElements(elements);
        });
        render(<LayerTree />, { wrapper: createWrapper(new QueryClient({ defaultOptions: { queries: { retry: false } } })) });

        const tagTypesTab = () => screen.getByRole('tab', { name: 'Tag types' });

        expect(tagTypesTab()).toHaveTextContent('Tag types0');
        act(() => useDecomposeStore.getState().showNext());
        expect(tagTypesTab()).toHaveTextContent('Tag types1');
        act(() => useDecomposeStore.getState().reset());
        expect(tagTypesTab()).toHaveTextContent('Tag types2');
    });

    it('says when the template has no elements yet', () => {
        act(() => useEditingStore.getState().openTemplate('home'));
        render(<LayerTree />, { wrapper: UiProvider });

        expect(screen.getByText('No elements.')).toBeInTheDocument();
        expect(screen.queryByRole('tree')).not.toBeInTheDocument();
    });
});
