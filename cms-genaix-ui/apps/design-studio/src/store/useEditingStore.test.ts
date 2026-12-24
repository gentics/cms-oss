import { afterEach, describe, expect, it } from 'vitest';

import { useEditingStore } from './useEditingStore';

const elements = [{ id: 1, parentId: null, tag: 'h1', kind: 'heading' as const, text: 'Welcome', hasBackground: false, selector: 'body > h1', className: '' }];
const selection = { count: 1, canSelectParent: false, rect: null, viewport: { width: 1000, height: 700 }, ids: [1] };

// What the frame of the open template reported.
function report() {
    const { setElements, setSelection, setHovered } = useEditingStore.getState();

    setElements(elements);
    setSelection(selection);
    setHovered(1);
}

const reported = () => {
    const { elements: listed, selection: selected, hoveredId } = useEditingStore.getState();

    return { elements: listed, selection: selected, hoveredId };
};

describe('useEditingStore', () => {
    afterEach(() => useEditingStore.getState().reset());

    it('starts editing, in the overview, with nothing reported', () => {
        expect(useEditingStore.getState()).toMatchObject({ isEditing: true, templateKey: null, elements: [], selection: null, hoveredId: null, command: null });
    });

    it('forgets what the frame reported when another template opens, and keeps editing as it is', () => {
        useEditingStore.getState().setEditing(false);
        useEditingStore.getState().openTemplate('home');
        useEditingStore.getState().setEditing(true);
        report();
        expect(reported()).toEqual({ elements, selection, hoveredId: 1 });

        useEditingStore.getState().openTemplate('news');
        expect(useEditingStore.getState()).toMatchObject({ isEditing: true, templateKey: 'news' });
        expect(reported()).toEqual({ elements: [], selection: null, hoveredId: null });
    });

    it('forgets what the frame reported when editing is turned off or on, and keeps the template', () => {
        useEditingStore.getState().openTemplate('home');
        report();
        useEditingStore.getState().setEditing(false);
        expect(useEditingStore.getState()).toMatchObject({ isEditing: false, templateKey: 'home' });
        expect(reported()).toEqual({ elements: [], selection: null, hoveredId: null });

        report();
        useEditingStore.getState().setEditing(true);
        expect(reported()).toEqual({ elements: [], selection: null, hoveredId: null });
    });

    it('keeps the last command and starts over with reset', () => {
        useEditingStore.getState().openTemplate('home');
        useEditingStore.getState().setEditing(false);
        report();
        useEditingStore.getState().send({ name: 'toggle', id: 1 });
        expect(useEditingStore.getState().command).toEqual({ name: 'toggle', id: 1 });

        useEditingStore.getState().reset();
        expect(useEditingStore.getState()).toMatchObject({ isEditing: true, templateKey: null, elements: [], selection: null, hoveredId: null, command: null });
    });
});
