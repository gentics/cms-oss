import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useToast } from '@shared/components/ui/use-toast';

import type { FrameElement, FrameGroup } from '@/helper/frameEditing/frameEditing';
import {
    addTo, alsoAloneOn, blockedBy, type BlockReason, combine, dissolve, findRepeats, group, link, linkCandidates, lookAlikeElements, lookAlikes, makeRepeatList,
    type PageView, placedOn, selectionInfo, type TagType, type TagTypeNames, type TagTypeOperation, takeOut,
} from '@/helper/tagTypeStructure/tagTypeStructure';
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
 */
export function useTagTypeActions() {
    const { t } = useTranslation();
    const toast = useToast();
    const templateKey = useEditingStore((state) => state.templateKey);
    const elements = useEditingStore((state) => state.elements);
    const selectedIds = useEditingStore((state) => state.selection?.ids);
    const send = useEditingStore((state) => state.send);
    const hoveredRegionIds = useEditingStore((state) => state.hoveredRegionIds);
    const tagTypes = useTagTypeStore((state) => state.tagTypes);
    const change = useTagTypeStore((state) => state.change);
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

    function apply(next: TagType[], message: string) {
        const undo = change(next);

        setChoice(null);
        send({ name: 'clear' });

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

        const result = group(tagTypes, view, selected, names);
        const name = result.tagTypes.find((tagType) => tagType.id === result.id)?.name ?? '';

        apply(result.tagTypes, offers.group?.name ? t('studio.tagTypes.toast.splitOff', { name, from: offers.group.name }) : t('studio.tagTypes.toast.created', { name }));
    }

    function makeList() {
        if (shownChoice?.kind !== 'repeat') {
            return;
        }

        const result = makeRepeatList(tagTypes, view, selected, shownChoice.items, names);

        apply(result.tagTypes, t('studio.tagTypes.toast.created', { name: result.tagTypes.find((tagType) => tagType.id === result.id)?.name ?? '' }));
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

        const result = combine(tagTypes, view, info.owners, names);

        apply(result.tagTypes, t('studio.tagTypes.toast.combined', { count: info.owners.length, name: result.tagTypes.find((tagType) => tagType.id === result.id)?.name ?? '' }));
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
        const kindOf = (tagType: TagType): FrameGroup['kind'] => tagType.kind === 'integration' ? 'integration' : tagType.kind === 'layout_only' ? 'static' : 'content';

        return [
            ...tagTypes.flatMap((tagType) => tagType.spots.flatMap((spot) => {
                const area = (spot.page_type === view.pageType || spot.page_type === '*') ? bySelector.get(spot.selector) : undefined;
                const memberIds = Array.from(placed).filter(([, owner]) => owner.regionId === spot.region_id).flatMap(([selector]) => bySelector.get(selector)?.id ?? []);

                return area ? [{ areaId: area.id, memberIds, label: tagType.name, kind: kindOf(tagType), isGhost: false, isHovered: hoveredRegionIds.includes(spot.region_id) }] : [];
            })),
            ...lookAlikes(tagTypes, view).map(({ id, area }) => ({
                areaId: area.id,
                memberIds: [],
                label: t('studio.tagTypes.sameAsLink', { name: tagTypes.find((tagType) => tagType.id === id)?.name ?? '' }),
                kind: 'content' as const,
                isGhost: true,
                isHovered: false,
            })),
        ];
    }, [tagTypes, view, elements, hoveredRegionIds, t]);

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
        cancelChoice: () => setChoice(null),
    };
}
