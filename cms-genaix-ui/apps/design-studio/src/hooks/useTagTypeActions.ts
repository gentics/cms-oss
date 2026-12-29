import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useToast } from '@shared/components/ui/use-toast';

import type { FrameElement, FrameFocus, FrameGroup } from '@/helper/frameEditing/frameEditing';
import {
    absolute, addTo, alsoAloneOn, blockedBy, type BlockReason, combine, dissolve, findRepeats, group, isOnPage, link, linkCandidates, lookAlikeElements, lookAlikes, makeRepeatList,
    type PageView, placedOn, selectionInfo, type TagType, type TagTypeNames, type TagTypeOperation, takeOut,
} from '@/helper/tagTypeStructure/tagTypeStructure';
import { useCloseTagTypeSettings } from '@/hooks/useTagTypeSettings';
import { hiddenIds, useDecomposeStore } from '@/store/useDecomposeStore';
import { useEditingStore } from '@/store/useEditingStore';
import { useTagTypeStore } from '@/store/useTagTypeStore';

/**
 * A choice the selection bar offers in its place before the operation, for the selection it was asked for: `repeat`, the selection
 * holds repeated items (mockup `he.repTitle`); `combine`, tag types to combine stay alone on other pages (`gr.alsoOn`).
 */
export type TagTypeChoice =
    | { kind: 'repeat'; selection: string; items: FrameElement[][] }
    | { kind: 'combine'; selection: string; notices: { name: string; pages: string[] }[] };

/** An operation the selection bar offers, or `null` when the selection does not allow it; `blocked` says why not. */
export interface TagTypeOffer {
    blocked: BlockReason | null;
    /** The tag type it concerns, for the label: the one to split, add to or link with. */
    name?: string;
}

/**
 * The tag types of the open template in editing mode (`helper/tagTypeStructure`, `useTagTypeStore`), for the canvas (the
 * selection bar, its keys, the frames in the page) and the panel's list. The open template is the page type
 * (`useEditingStore.templateKey`), its elements and selection as the frame reports them.
 *
 * Every operation changes the tag types in the store, clears the selection and says what it did in a toast with
 * "Undo" (mockup `toast`), which undoes it as long as nothing changed since. Grouping a selection with repeated items
 * (`findRepeats`) first asks whether to make them a list, combining tag types that stay alone on other pages first
 * says so (`choice`); either choice is gone once the selection changes. Integration tag types and plain markup are
 * refused (`blockedBy`).
 *
 * Creating a tag type or a repeat list opens its settings in the panel as a draft (mockup `hDraftStart`, `hSelect`),
 * without a toast: "created" comes with its Confirm;
 * combining opens the combined tag type's (no draft, mockup `hMergePicked`), "Edit" those of the one tag type the
 * selection lies in, all of it or a part (mockup `editPick`, `allIn`) and a click on a tag type's label in the page those of that tag type. A draft whose settings are open is discarded first (`useCloseTagTypeSettings`),
 * so a new one is created from the tag types without it, unless the selection holds part of it: then it is kept,
 * unconfirmed, and goes into the new one.
 *
 * While editing with a tag type's settings open, the page shows its place on this template instead of the outlines
 * (`focus`, mockup construct view `hInCv`): the place it was opened at, else its first here; its area there as the hole
 * in a dark layer (the mockup cuts holes around the parts only, decided 2026-12-21) and a pin for each part there, numbered as
 * in the settings, but none for a layout-only one or external data (mockup `hSpots`: only a tag type with content). A click on a pin
 * opens its part, hovering one hovers it in the settings (`openPart`, `hoverPart`).
 */
export function useTagTypeActions() {
    const { t } = useTranslation();
    const toast = useToast();
    const templateKey = useEditingStore((state) => state.templateKey);
    const elements = useEditingStore((state) => state.elements);
    const selectedIds = useEditingStore((state) => state.selection?.ids);
    const send = useEditingStore((state) => state.send);
    const hoveredRegionIds = useEditingStore((state) => state.hoveredRegionIds);
    // GenAIx's proposals not revealed yet (`useDecompose`) have no frame yet.
    const reveal = useDecomposeStore((state) => state.reveal);
    const isEditing = useEditingStore((state) => state.isEditing);
    const tagTypes = useTagTypeStore((state) => state.tagTypes);
    const change = useTagTypeStore((state) => state.change);
    const openSettings = useTagTypeStore((state) => state.openSettings);
    const openTagTypeId = useTagTypeStore((state) => state.openTagTypeId);
    const openRegionId = useTagTypeStore((state) => state.openRegionId);
    const openPartId = useTagTypeStore((state) => state.openPartId);
    const hoveredPartId = useTagTypeStore((state) => state.hoveredPartId);
    const setOpenPart = useTagTypeStore((state) => state.setOpenPart);
    const setHoveredPart = useTagTypeStore((state) => state.setHoveredPart);
    const closeSettings = useCloseTagTypeSettings();
    const [choice, setChoice] = useState<TagTypeChoice | null>(null);

    const view: PageView = useMemo(() => ({ pageType: templateKey ?? '', elements }), [templateKey, elements]);
    const selected = useMemo(() => {
        const ids = new Set(selectedIds ?? []);

        return elements.filter((element) => ids.has(element.id));
    }, [elements, selectedIds]);
    const info = useMemo(() => selectionInfo(tagTypes, view, selected), [tagTypes, view, selected]);
    const selectionKey = selected.map((element) => element.id).join(',');
    const shownChoice = choice?.selection === selectionKey ? choice : null;
    const nameOf = (id: string) => tagTypes.find((tagType) => tagType.id === id)?.name ?? '';
    const names: TagTypeNames = {
        heading: t('studio.tagTypes.part.heading'),
        text: t('studio.tagTypes.part.text'),
        image: t('studio.tagTypes.part.image'),
        link: t('studio.tagTypes.part.link'),
        background: t('studio.tagTypes.part.background'),
        tagType: (n) => t('studio.tagTypes.newName', { n }),
        list: (name) => t('studio.tagTypes.listName', { name }),
    };

    /** Applies a change and clears the selection; with `message`, says so in a toast with "Undo". */
    function apply(next: TagType[], message?: string) {
        const undo = change(next);

        setChoice(null);
        send({ name: 'clear' });

        if (!message) {
            return;
        }

        const toastId = toast.add({
            title: message,
            actionProps: {
                children: t('studio.tagTypes.undo'),
                onClick: () => {
                    toast.close(toastId);
                    undo();
                },
            },
        });
    }

    /**
     * The tag types to create from. A draft whose settings are open is kept (unconfirmed) when the selection holds part
     * of it, as it goes into the new tag type; otherwise it is discarded.
     */
    function withoutDraft() {
        const { draft, finishSettings } = useTagTypeStore.getState();

        if (draft && info.owners.some((owner) => owner.id === draft.id)) {
            finishSettings();
        } else if (draft) {
            closeSettings();
        }

        return useTagTypeStore.getState().tagTypes;
    }

    function offer(operation: TagTypeOperation, isOffered: boolean, name?: string): TagTypeOffer | null {
        return isOffered ? { blocked: blockedBy(operation, tagTypes, info), name } : null;
    }

    const one = info.owners.length === 1 ? info.owners[0]! : null;
    const candidates = useMemo(() => linkCandidates(tagTypes, view, selected), [tagTypes, view, selected]);
    const offers = {
        // Split off when all of it lies in one tag type; nothing to create when it is exactly one.
        group: offer('group', selected.length > 0 && !info.whole, one && info.loose.length === 0 ? nameOf(one.id) : undefined),
        combine: offer('combine', info.owners.length >= 2),
        addTo: offer('addTo', Boolean(one) && info.loose.length > 0, one ? nameOf(one.id) : undefined),
        link: offer('link', candidates.length > 0, candidates[0] ? nameOf(candidates[0]) : undefined),
        takeOut: offer('takeOut', info.owners.length > 0),
        dissolve: offer('dissolve', info.owners.length > 0),
        // All of it in one tag type: the whole or a part of it.
        edit: offer('edit', Boolean(one) && info.loose.length === 0, one ? nameOf(one.id) : undefined),
    };

    const isAllowed = (entry: TagTypeOffer | null) => entry !== null && entry.blocked === null;

    /** Groups the selection (G); asks first when it holds repeated items, unless `isPlain`. */
    function groupSelection(isPlain = false) {
        if (!isAllowed(offers.group)) {
            return;
        }

        const items = isPlain ? null : findRepeats(tagTypes, view, selected);

        if (items) {
            setChoice({ kind: 'repeat', selection: selectionKey, items });

            return;
        }

        const before = withoutDraft();
        const result = group(before, view, selected, names);

        // No toast yet: "created" (or "split off") comes with Confirm (`useTagTypeSettings`).
        apply(result.tagTypes);
        openSettings(result.id, { before, from: offers.group?.name });
    }

    function makeList() {
        if (shownChoice?.kind !== 'repeat') {
            return;
        }

        const before = withoutDraft();
        const result = makeRepeatList(before, view, selected, shownChoice.items, names);

        apply(result.tagTypes);
        openSettings(result.id, { before });
    }

    /** Combines the selection's tag types; says first which stay alone on other pages, unless `isConfirmed`. */
    function combineSelection(isConfirmed = false) {
        if (!isAllowed(offers.combine)) {
            return;
        }

        const notices = alsoAloneOn(tagTypes, view, info.owners, names);

        if (notices.length && !isConfirmed) {
            setChoice({ kind: 'combine', selection: selectionKey, notices });

            return;
        }

        const result = combine(withoutDraft(), view, info.owners, names);

        apply(result.tagTypes, t('studio.tagTypes.toast.combined', { count: info.owners.length, name: result.tagTypes.find((tagType) => tagType.id === result.id)?.name ?? '' }));
        openSettings(result.id);
    }

    /** Opens the settings of the one tag type the selection lies in, at its place here. */
    function editSelection() {
        if (isAllowed(offers.edit) && one) {
            openTagType(one.id, one.regionId);
        }
    }

    /**
     * Opens the settings of the tag type whose area on this template is the element `areaId` (a click on its label in
     * the page, mockup `.gtag`), also an integration's.
     */
    function openSettingsAt(areaId: number) {
        const area = elements.find((element) => element.id === areaId);
        const isArea = (spot: TagType['spots'][number]) => isOnPage(spot, view) && spot.selector === area?.selector;
        const tagType = area && tagTypes.find((entry) => entry.spots.some(isArea));

        if (tagType) {
            openTagType(tagType.id, tagType.spots.find(isArea)?.region_id);
        }
    }

    /** Opens a tag type's settings (at its place `regionId`) and clears the selection; another tag type's draft is discarded, its own kept. */
    function openTagType(id: string, regionId?: string) {
        const { draft } = useTagTypeStore.getState();

        if (draft && draft.id !== id) {
            closeSettings();
        }

        send({ name: 'clear' });
        openSettings(id, draft?.id === id ? { before: draft.before, from: draft.from, regionId } : { regionId });
    }

    function addToSelection() {
        if (isAllowed(offers.addTo) && one) {
            apply(addTo(tagTypes, view, one.id, one.regionId, info.loose, names), t('studio.tagTypes.toast.added', { name: nameOf(one.id) }));
        }
    }

    /** Makes the selection one more spot of the tag type `id` (L: the first it is like). */
    function linkSelection(id = candidates[0]) {
        if (isAllowed(offers.link) && id) {
            apply(link(tagTypes, view, selected, id), t('studio.tagTypes.toast.linked', { name: nameOf(id) }));
        }
    }

    /** Links the look-alike area with the frame's id `areaId` (`lookAlikes`) to its tag type. */
    function linkLookAlike(areaId: number) {
        const found = lookAlikes(tagTypes, view).find(({ area }) => area.id === areaId);
        const tagType = found && tagTypes.find((entry) => entry.id === found.id);

        if (found && tagType) {
            apply(link(tagTypes, view, lookAlikeElements(tagType, view, found.area), found.id), t('studio.tagTypes.toast.linked', { name: tagType.name }));
        }
    }

    function takeOutSelection() {
        if (isAllowed(offers.takeOut)) {
            apply(takeOut(tagTypes, view, info.elements.map((element) => element.selector)), t('studio.tagTypes.toast.takenOut', { count: info.elements.length }));
        }
    }

    function dissolveSelection() {
        if (isAllowed(offers.dissolve)) {
            apply(dissolve(tagTypes, view, info.owners.map((owner) => owner.id)), t('studio.tagTypes.toast.dissolved', { name: info.owners.map((owner) => nameOf(owner.id)).join(', ') }));
        }
    }

    /** The tag types' areas on this page and the look-alikes to link, for the frame to draw (`FrameGroup`). */
    const groups = useMemo((): FrameGroup[] => {
        const bySelector = new Map(elements.map((element) => [element.selector, element]));
        const placed = placedOn(tagTypes, view);
        const hiddenTagTypeIds = new Set(hiddenIds(reveal));
        const visibleTagTypes = tagTypes.filter((tagType) => !hiddenTagTypeIds.has(tagType.id));
        const kindOf = (tagType: TagType): FrameGroup['kind'] => tagType.kind === 'integration' ? 'integration' : tagType.kind === 'layout_only' ? 'static' : 'content';

        return [
            ...visibleTagTypes.flatMap((tagType) => tagType.spots.flatMap((spot) => {
                const area = (spot.page_type === view.pageType || spot.page_type === '*') ? bySelector.get(spot.selector) : undefined;
                const memberIds = Array.from(placed).filter(([, owner]) => owner.regionId === spot.region_id).flatMap(([selector]) => bySelector.get(selector)?.id ?? []);

                const reviewTitle = tagType.confirmed ? undefined : t('studio.tagTypes.reviewTitle', { name: tagType.name });

                return area ? [{ areaId: area.id, memberIds, label: tagType.name, kind: kindOf(tagType), isGhost: false, isHovered: hoveredRegionIds.includes(spot.region_id), reviewTitle }] : [];
            })),
            ...lookAlikes(tagTypes, view).filter(({ id }) => !hiddenTagTypeIds.has(id)).map(({ id, area }) => ({
                areaId: area.id,
                memberIds: [],
                label: t('studio.tagTypes.sameAsLink', { name: tagTypes.find((tagType) => tagType.id === id)?.name ?? '' }),
                kind: 'content' as const,
                isGhost: true,
                isHovered: false,
            })),
        ];
    }, [tagTypes, view, elements, hoveredRegionIds, reveal, t]);

    /** The tag type whose settings are open, and its place on this template; `null` without one here, or when not editing. */
    const focused = useMemo(() => {
        const tagType = isEditing && openTagTypeId ? tagTypes.find((entry) => entry.id === openTagTypeId) : undefined;
        const spot = tagType && (tagType.spots.find((entry) => entry.region_id === openRegionId && isOnPage(entry, view))
            ?? tagType.spots.find((entry) => isOnPage(entry, view)));

        return tagType && spot ? { tagType, spot } : null;
    }, [isEditing, openTagTypeId, openRegionId, tagTypes, view]);

    /** What the page shows of it (`FrameFocus`). */
    const focus = useMemo((): FrameFocus | null => {
        if (!focused) {
            return null;
        }

        const { tagType, spot } = focused;
        const bySelector = new Map(elements.map((element) => [element.selector, element]));
        const area = bySelector.get(spot.selector);
        const pins = tagType.kind === 'layout_only' || tagType.kind === 'integration' ? [] : (tagType.parts ?? []).flatMap((part, index) => {
            const element = spot.missing_parts?.includes(part.id) ? undefined : bySelector.get(absolute(spot.selector, part.element));

            return element
                ? [{ index, elementId: element.id, number: index + 1, isFixed: part.editors === 'fixed', isOpen: part.id === openPartId, isHovered: part.id === hoveredPartId }]
                : [];
        });

        return { holeIds: area ? [area.id] : [], pins };
    }, [focused, elements, openPartId, hoveredPartId]);

    const partId = (index: number | null) => (index === null ? null : focused?.tagType.parts?.[index]?.id ?? null);

    return {
        view,
        tagTypes,
        info,
        offers,
        choice: shownChoice,
        groups,
        groupSelection,
        makeList,
        combineSelection,
        addToSelection,
        linkSelection,
        linkLookAlike,
        takeOutSelection,
        dissolveSelection,
        editSelection,
        openSettingsAt,
        openTagType,
        focused,
        focus,
        /** Opens the part at `index` of the focused tag type's parts (a click on its pin). */
        openPart: (index: number) => setOpenPart(partId(index)),
        /** Hovers the part at `index`, or none. */
        hoverPart: (index: number | null) => setHoveredPart(partId(index)),
        cancelChoice: () => setChoice(null),
    };
}
