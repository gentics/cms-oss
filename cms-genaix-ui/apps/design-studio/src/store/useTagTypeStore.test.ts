import { afterEach, describe, expect, it } from 'vitest';

import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';

import { selectIsDirty, useTagTypeStore } from './useTagTypeStore';

function tagType(id: string): TagType {
    return { id, name: id, kind: 'content', reusable: false, confirmed: true, source: 'hand', spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > h1' }] };
}

const loaded = [tagType('tt-1')];

afterEach(() => useTagTypeStore.getState().reset());

describe('useTagTypeStore', () => {
    it('loads a revision\'s tag types, not again for the same revision, so unsaved changes stay', () => {
        const { load, change } = useTagTypeStore.getState();

        load('12', 'r0001-ab12', loaded);
        expect(useTagTypeStore.getState()).toMatchObject({ setId: '12', revisionId: 'r0001-ab12', tagTypes: loaded });
        expect(selectIsDirty(useTagTypeStore.getState())).toBe(false);

        const changed = [tagType('tt-2')];

        change(changed);
        load('12', 'r0001-ab12', loaded);
        expect(useTagTypeStore.getState().tagTypes).toBe(changed);
        expect(selectIsDirty(useTagTypeStore.getState())).toBe(true);

        load('12', 'r0002-cd34', loaded);
        expect(useTagTypeStore.getState().tagTypes).toBe(loaded);
    });

    it('undoes a change only as long as nothing changed since', () => {
        const { load, change } = useTagTypeStore.getState();

        load('12', 'r0001-ab12', loaded);

        const first = [tagType('tt-2')];
        const undoFirst = change(first);
        const undoSecond = change([tagType('tt-3')]);

        expect(undoFirst()).toBe(false);
        expect(undoSecond()).toBe(true);
        expect(useTagTypeStore.getState().tagTypes).toBe(first);
        expect(undoFirst()).toBe(true);
        expect(useTagTypeStore.getState().tagTypes).toBe(loaded);
        expect(selectIsDirty(useTagTypeStore.getState())).toBe(false);
    });

    it('is no longer changed once saved, under the new revision', () => {
        const { load, change, saved } = useTagTypeStore.getState();
        const changed = [tagType('tt-2')];

        load('12', 'r0001-ab12', loaded);
        change(changed);
        saved('r0002-cd34', changed);
        expect(useTagTypeStore.getState().revisionId).toBe('r0002-cd34');
        expect(selectIsDirty(useTagTypeStore.getState())).toBe(false);
        // The set's revision read again after the save: nothing changes.
        load('12', 'r0002-cd34', loaded);
        expect(useTagTypeStore.getState().tagTypes).toBe(changed);
    });
});
