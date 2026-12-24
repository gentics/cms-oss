import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useToast } from '@shared/components/ui/use-toast';

import { confirm, type ExternalRole, removePart, rename, renamePart, setKind, setPartEditors, setPartRole, setPartValue, setReusable, type SettableKind } from '@/helper/tagTypeSettings/tagTypeSettings';
import { absolute, defaultFieldTypes, dissolve, isOnPage, linkAll, lookAlikes, type TagType, type TagTypePart } from '@/helper/tagTypeStructure/tagTypeStructure';
import { useEditingStore } from '@/store/useEditingStore';
import { useTagTypeStore } from '@/store/useTagTypeStore';

/** How long "Tag type updated" shows after a change (mockup `H_UPD_MS`), and its fade out at the end (`--duration-card`), in ms. */
const UPDATED_MS = 2400;
const UPDATED_FADE_MS = 250;

/**
 * Closes the open tag type's settings (`useTagTypeStore.closeSettings`). A draft closed without confirming is discarded,
 * with a toast and "Undo", which brings it back with its settings (mockup `hDiscardDraft`, `he.discarded`).
 */
export function useCloseTagTypeSettings() {
    const { t } = useTranslation();
    const toast = useToast();

    return useCallback(() => {
        const { closeSettings, reopen } = useTagTypeStore.getState();
        const discarded = closeSettings();

        if (!discarded) {
            return;
        }

        const toastId = toast.add({
            title: t('studio.tagTypes.toast.discarded', { name: discarded.name }),
            actionProps: {
                children: t('studio.tagTypes.undo'),
                onClick: () => {
                    toast.close(toastId);
                    reopen(discarded);
                },
            },
        });
    }, [t, toast]);
}

/**
 * The settings of the tag type the panel shows (`useTagTypeStore.openTagTypeId`; mockup `hInspHTML`), for `TagTypeSettings`:
 * the tag type, whether it is a draft, and its changes (`helper/tagTypeSettings`), each through
 * `useTagTypeStore.change`, so "Save" writes them. A part made fixed takes the open template's text at it as its value;
 * one made editable again takes it as its sample (`setPartEditors`).
 * Confirm confirms it and closes the settings; confirming a draft says "created" (or "split off") in a toast with
 * "Undo", which takes the tag types back to before it was created. Dissolve dissolves it on the open template, with
 * a toast and "Undo". It also has the part opened by a click on its pin in the page and the one hovered there or in
 * the settings (`openPartId`, `hoveredPartId`). A change that changes the tag type shows "Tag type updated" for a
 * moment (`updated`, mockup `hBump`, `hUpdMsg`); one that changes nothing (a name left as it was) is no change.
 */
export function useTagTypeSettings() {
    const { t } = useTranslation();
    const toast = useToast();
    const openTagTypeId = useTagTypeStore((state) => state.openTagTypeId);
    const draft = useTagTypeStore((state) => state.draft);
    const tagTypes = useTagTypeStore((state) => state.tagTypes);
    const change = useTagTypeStore((state) => state.change);
    const finishSettings = useTagTypeStore((state) => state.finishSettings);
    const openPartId = useTagTypeStore((state) => state.openPartId);
    const hoveredPartId = useTagTypeStore((state) => state.hoveredPartId);
    const openPart = useTagTypeStore((state) => state.setOpenPart);
    const hoverPart = useTagTypeStore((state) => state.setHoveredPart);
    const isLinkAllOn = useTagTypeStore((state) => state.isLinkAllOn);
    const setLinkAllOn = useTagTypeStore((state) => state.setLinkAllOn);
    const templateKey = useEditingStore((state) => state.templateKey);
    const elements = useEditingStore((state) => state.elements);
    const close = useCloseTagTypeSettings();
    const tagType: TagType | null = tagTypes.find((entry) => entry.id === openTagTypeId) ?? null;
    const view = { pageType: templateKey ?? '', elements };
    // The last change: of which tag type, a number that changes with each (so the message starts again), and whether it is fading out.
    const [updated, setUpdated] = useState<{ id: string; count: number; isLeaving: boolean } | null>(null);
    const timersRef = useRef<number[]>([]);

    useEffect(() => () => timersRef.current.forEach((timer) => window.clearTimeout(timer)), []);

    function showUpdated(id: string) {
        timersRef.current.forEach((timer) => window.clearTimeout(timer));
        setUpdated((last) => ({ id, count: (last?.count ?? 0) + 1, isLeaving: false }));
        timersRef.current = [
            window.setTimeout(() => setUpdated((last) => last && { ...last, isLeaving: true }), UPDATED_MS - UPDATED_FADE_MS),
            window.setTimeout(() => setUpdated(null), UPDATED_MS),
        ];
    }

    /** The open template's element at the part, from the first place here that has it. */
    function elementAt(entry: TagType, part: TagTypePart) {
        const spot = entry.spots.find((candidate) => isOnPage(candidate, view) && !candidate.missing_parts?.includes(part.id));
        const selector = spot && absolute(spot.selector, part.element);

        return elements.find((element) => element.selector === selector);
    }

    /** The open template's text at the part. */
    function textAt(entry: TagType, part: TagTypePart) {
        return elementAt(entry, part)?.text ?? '';
    }

    function update(next: (current: TagType[], id: string) => TagType[]) {
        if (!tagType) {
            return;
        }

        const result = next(tagTypes, tagType.id);
        const after = result.find((entry) => entry.id === tagType.id);

        if (JSON.stringify(after) !== JSON.stringify(tagType) || result.length !== tagTypes.length) {
            change(result);
            showUpdated(tagType.id);
        }
    }

    // The look-alikes of the open tag type on the open template, which "Link all" links.
    const lookAlikeCount = tagType ? lookAlikes(tagTypes, view).filter((found) => found.id === tagType.id).length : 0;

    return {
        tagType,
        /** How many look-alikes "Link all" links, and on which template (mockup `he.alike`). */
        lookAlikes: { count: lookAlikeCount, template: templateKey ?? '' },
        isDraft: Boolean(tagType && draft?.id === tagType.id),
        openPartId,
        hoveredPartId,
        openPart,
        hoverPart,
        /** "Tag type updated" shows (its `count` changes with each change); `null` when it does not. */
        updated: updated && updated.id === tagType?.id ? { count: updated.count, isLeaving: updated.isLeaving } : null,
        close,
        rename: (name: string) => update((current, id) => rename(current, id, name)),
        /** "Link all" on or off; Confirm links the look-alikes while it is on. */
        isLinkAllOn,
        toggleLinkAll: () => setLinkAllOn(!isLinkAllOn),
        setReusable: (reusable: boolean) => update((current, id) => setReusable(current, id, reusable)),
        setKind: (kind: SettableKind) => update((current, id) => {
            const entry = current.find((candidate) => candidate.id === id);

            return setKind(current, id, kind, (part) => {
                const element = entry && elementAt(entry, part);

                return element && defaultFieldTypes(element);
            });
        }),
        renamePart: (partId: string, name: string) => update((current, id) => renamePart(current, id, partId, name)),
        setPartEditors: (part: TagTypePart, editors: TagTypePart['editors']) => update((current, id) => {
            const entry = current.find((candidate) => candidate.id === id);

            return setPartEditors(current, id, part.id, editors, entry ? textAt(entry, part) : '');
        }),
        /** The sample of an editable part, which the preview shows (`value`); empty removes it. */
        setPartValue: (partId: string, value: string) => update((current, id) => setPartValue(current, id, partId, value)),
        setPartRole: (partId: string, role: ExternalRole) => update((current, id) => setPartRole(current, id, partId, role)),
        removePart: (partId: string) => update((current, id) => removePart(current, id, partId)),
        confirm: () => {
            if (!tagType) {
                return;
            }

            // "Link all" takes effect now (mockup `confirm`: `hLinkAllAlike`).
            const confirmed = confirm(isLinkAllOn ? linkAll(tagTypes, view, tagType.id) : tagTypes, tagType.id);
            const created = draft?.id === tagType.id ? draft : null;

            const undo = change(confirmed);

            finishSettings();

            if (!created) {
                if (isLinkAllOn) {
                    const toastId = toast.add({
                        title: t('studio.tagTypes.toast.linked', { name: tagType.name }),
                        actionProps: {
                            children: t('studio.tagTypes.undo'),
                            onClick: () => {
                                toast.close(toastId);
                                undo();
                            },
                        },
                    });
                }

                return;
            }

            const toastId = toast.add({
                title: created.from
                    ? t('studio.tagTypes.toast.splitOff', { name: tagType.name, from: created.from })
                    : t('studio.tagTypes.toast.created', { name: tagType.name }),
                actionProps: {
                    children: t('studio.tagTypes.undo'),
                    onClick: () => {
                        toast.close(toastId);

                        // As long as nothing changed since.
                        if (useTagTypeStore.getState().tagTypes === confirmed) {
                            change(created.before);
                        }
                    },
                },
            });
        },
        dissolve: () => {
            if (!tagType) {
                return;
            }

            const undo = change(dissolve(tagTypes, view, [tagType.id]));

            finishSettings();

            const toastId = toast.add({
                title: t('studio.tagTypes.toast.dissolved', { name: tagType.name }),
                actionProps: {
                    children: t('studio.tagTypes.undo'),
                    onClick: () => {
                        toast.close(toastId);
                        undo();
                    },
                },
            });
        },
    };
}
