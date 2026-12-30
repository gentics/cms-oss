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

    it('discards unsaved changes: the tag types as last saved, the settings closed', () => {
        const { load, change, saved, openSettings, discard } = useTagTypeStore.getState();
        const savedOnes = [tagType('tt-2')];

        load('12', 'r0001-ab12', loaded);
        change(savedOnes);
        saved('r0002-cd34', savedOnes);
        change([tagType('tt-3')]);
        openSettings('tt-3');
        discard();

        expect(useTagTypeStore.getState()).toMatchObject({ setId: '12', revisionId: 'r0002-cd34', tagTypes: savedOnes, openTagTypeId: null });
        expect(selectIsDirty(useTagTypeStore.getState())).toBe(false);
    });

    it('opens a tag type\'s settings; closing a draft discards it, which reopen undoes, as long as nothing changed since', () => {
        const { load, change, openSettings, closeSettings, reopen } = useTagTypeStore.getState();
        const created = [...loaded, { ...tagType('tt-2'), name: 'Hero', confirmed: false }];

        load('12', 'r0001-ab12', loaded);
        change(created);
        openSettings('tt-2', { before: loaded });
        expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: 'tt-2', draft: { id: 'tt-2', before: loaded } });

        const discarded = closeSettings();

        expect(discarded).toEqual({ id: 'tt-2', name: 'Hero', before: loaded, after: created });
        expect(useTagTypeStore.getState()).toMatchObject({ tagTypes: loaded, openTagTypeId: null, draft: null });

        expect(reopen(discarded!)).toBe(true);
        expect(useTagTypeStore.getState()).toMatchObject({ tagTypes: created, openTagTypeId: 'tt-2', draft: { id: 'tt-2', before: loaded } });

        // Changed since: no undo.
        closeSettings();
        change([tagType('tt-3')]);
        expect(reopen(discarded!)).toBe(false);
        expect(useTagTypeStore.getState().openTagTypeId).toBeNull();
    });

    it('closes the settings of a tag type that is no draft, or whose draft is gone, without discarding anything', () => {
        const { load, change, openSettings, closeSettings, finishSettings } = useTagTypeStore.getState();
        const created = [...loaded, tagType('tt-2')];

        load('12', 'r0001-ab12', loaded);
        openSettings('tt-1');
        expect(useTagTypeStore.getState().draft).toBeNull();
        expect(closeSettings()).toBeNull();
        expect(useTagTypeStore.getState()).toMatchObject({ tagTypes: loaded, openTagTypeId: null });

        change(created);
        openSettings('tt-2', { before: loaded });
        change(loaded);
        expect(closeSettings()).toBeNull();

        change(created);
        openSettings('tt-2', { before: loaded });
        finishSettings();
        expect(useTagTypeStore.getState()).toMatchObject({ tagTypes: created, openTagTypeId: null, draft: null });
    });

    it('keeps the tag type a draft was split off from, also through a discard and its undo', () => {
        const { load, change, openSettings, closeSettings, reopen } = useTagTypeStore.getState();
        const created = [...loaded, tagType('tt-2')];

        load('12', 'r0001-ab12', loaded);
        change(created);
        openSettings('tt-2', { before: loaded, from: 'Card' });
        expect(useTagTypeStore.getState().draft).toEqual({ id: 'tt-2', before: loaded, from: 'Card' });

        reopen(closeSettings()!);
        expect(useTagTypeStore.getState().draft).toEqual({ id: 'tt-2', before: loaded, from: 'Card' });
    });

    it('opens the settings at a place; the place and the open and hovered part go with them', () => {
        const { load, openSettings, setOpenPart, setHoveredPart, finishSettings } = useTagTypeStore.getState();

        load('12', 'r0001-ab12', loaded);
        openSettings('tt-1', { regionId: 'rg-2' });
        setOpenPart('p1');
        setHoveredPart('p2');
        expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: 'tt-1', openRegionId: 'rg-2', openPartId: 'p1', hoveredPartId: 'p2' });

        // Another tag type's settings start without them.
        openSettings('tt-2');
        expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: 'tt-2', openRegionId: null, openPartId: null, hoveredPartId: null });

        openSettings('tt-1', { regionId: 'rg-2' });
        setOpenPart('p1');
        finishSettings();
        expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: null, openRegionId: null, openPartId: null });
    });

    it('keeps "Link all" on until the settings close, finish or open for another tag type', () => {
        const { load, openSettings, setLinkAllOn, closeSettings, finishSettings } = useTagTypeStore.getState();

        load('12', 'r0001-ab12', loaded);
        openSettings('tt-1');
        expect(useTagTypeStore.getState().isLinkAllOn).toBe(false);
        setLinkAllOn(true);
        expect(useTagTypeStore.getState().isLinkAllOn).toBe(true);
        openSettings('tt-2');
        expect(useTagTypeStore.getState().isLinkAllOn).toBe(false);

        setLinkAllOn(true);
        closeSettings();
        expect(useTagTypeStore.getState().isLinkAllOn).toBe(false);

        openSettings('tt-1');
        setLinkAllOn(true);
        finishSettings();
        expect(useTagTypeStore.getState().isLinkAllOn).toBe(false);
    });

    it('closes the settings when another revision is loaded or it is reset', () => {
        const { load, openSettings, reset } = useTagTypeStore.getState();

        load('12', 'r0001-ab12', loaded);
        openSettings('tt-1', { before: [] });
        load('12', 'r0002-cd34', loaded);
        expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: null, draft: null });

        openSettings('tt-1', { before: [] });
        reset();
        expect(useTagTypeStore.getState()).toMatchObject({ openTagTypeId: null, draft: null });
    });
});
