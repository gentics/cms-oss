import { create } from 'zustand';

import { missingInTemplates } from '@/helper/tagTypeSettings/tagTypeSettings';
import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';

/**
 * The tag types of the open set's current revision while they are worked on (`helper/tagTypeStructure`), shared by the canvas
 * (the selection bar, the frames in the page) and the panel (the Tag types list, Save). Loaded from the revision's
 * `decomposition.json` (`useDecomposition`); every change keeps the tag types before it, so a toast can undo it.
 * Changed (`isDirty`) until they are saved (`saved`), discarded (`discard`) or another revision is loaded. Leaving the
 * set with unsaved changes asks first (`LeaveSetDialog`); a reload or closing the tab gets the browser's own question.
 *
 * It also holds the tag type whose settings the panel shows (`openTagTypeId`) and, for one just created, the draft: the tag
 * types before it was created (mockup `hDraft`). Closing the settings of a draft without confirming it discards it,
 * which restores those tag types (`closeSettings`); `reopen` undoes that. With the settings go the place of the tag
 * type they were opened at (`openRegionId`), which the page shows (`FrameFocus`), and the part opened or hovered in
 * the settings or on the page.
 */
interface TagTypeState {
    /** The set and its revision the tag types were loaded from or last saved to; `null` before. */
    setId: string | null;
    revisionId: string | null;
    tagTypes: TagType[];
    /** The tag types as loaded or saved. */
    savedTagTypes: TagType[];
    /**
     * Whether GenAIx has yet to build the tag types saved: `true` after a failed build, or a save without one before a
     * decomposition; `false` once built; `null` when only the tag types themselves tell (`selectNeedsBuild`).
     */
    needsBuild: boolean | null;
    /** The tag type whose settings are open; `null` when none is. */
    openTagTypeId: string | null;
    /** The tag type just created whose settings are open, and the tag types before it was created. */
    draft: TagTypeDraft | null;
    /** The place (`region_id`) the settings were opened at; `null`: its first place on the open template. */
    openRegionId: string | null;
    /** The part opened by a click on its pin in the page (mockup `hOpenPart`), and the one hovered there or in the settings. */
    openPartId: string | null;
    hoveredPartId: string | null;
    /** "Link all" in the settings is on: Confirm links the look-alikes (mockup `hLinkDraft`); dropped with the settings. */
    isLinkAllOn: boolean;
    /**
     * The tag types of a set's revision: taken unless the same revision is loaded already, so a fetch again does not
     * drop unsaved changes.
     */
    load: (setId: string, revisionId: string, tagTypes: TagType[]) => void;
    /** Changes them; the result undoes the change, as long as nothing changed since (`false` otherwise). */
    change: (tagTypes: TagType[]) => () => boolean;
    /** They were saved as the revision `revisionId`. */
    saved: (revisionId: string, tagTypes: TagType[]) => void;
    setNeedsBuild: (needsBuild: boolean | null) => void;
    /** Drops the unsaved changes: the tag types as last loaded or saved, the settings closed. */
    discard: () => void;
    /**
     * Opens the settings of the tag type `id`, at its place `regionId`; with `before`, as a draft created from those
     * tag types (split off from the tag type named `from`).
     */
    openSettings: (id: string, options?: { before?: TagType[]; from?: string; regionId?: string }) => void;
    setOpenPart: (partId: string | null) => void;
    setHoveredPart: (partId: string | null) => void;
    setLinkAllOn: (isOn: boolean) => void;
    /**
     * Closes the settings. A draft is discarded: the tag types before it come back, unless it is gone already; the
     * result says what was discarded, for `reopen`, else `null`.
     */
    closeSettings: () => DiscardedDraft | null;
    /** Closes the settings and ends the draft without discarding it (it was confirmed or dissolved). */
    finishSettings: () => void;
    /** Undoes a discard: the draft and its settings come back, as long as nothing changed since (`false` otherwise). */
    reopen: (discarded: DiscardedDraft) => boolean;
    reset: () => void;
}

export interface TagTypeDraft {
    id: string;
    before: TagType[];
    /** The name of the tag type it was split off from. */
    from?: string;
}

/** A discarded draft: its name, and the tag types with it (`after`) and without it (`before`). */
export interface DiscardedDraft extends TagTypeDraft {
    name: string;
    after: TagType[];
}

const closed = { openTagTypeId: null, draft: null, openRegionId: null, openPartId: null, hoveredPartId: null, isLinkAllOn: false };

export const useTagTypeStore = create<TagTypeState>((set, get) => ({
    setId: null,
    revisionId: null,
    tagTypes: [],
    savedTagTypes: [],
    needsBuild: null,
    ...closed,

    load: (setId, revisionId, tagTypes) => {
        if (get().setId !== setId || get().revisionId !== revisionId) {
            set({ setId, revisionId, tagTypes, savedTagTypes: tagTypes, ...closed });
        }
    },

    change: (tagTypes) => {
        const before = get().tagTypes;

        set({ tagTypes });

        return () => {
            if (get().tagTypes !== tagTypes) {
                return false;
            }

            set({ tagTypes: before });

            return true;
        };
    },

    saved: (revisionId, tagTypes) => set({ revisionId, savedTagTypes: tagTypes }),

    setNeedsBuild: (needsBuild) => set({ needsBuild }),

    discard: () => set((state) => ({ tagTypes: state.savedTagTypes, ...closed })),

    openSettings: (id, { before, from, regionId } = {}) => set({
        ...closed,
        openTagTypeId: id,
        draft: before ? { id, before, ...(from ? { from } : {}) } : null,
        openRegionId: regionId ?? null,
    }),

    setOpenPart: (openPartId) => set({ openPartId }),

    setHoveredPart: (hoveredPartId) => set({ hoveredPartId }),
    setLinkAllOn: (isLinkAllOn) => set({ isLinkAllOn }),

    closeSettings: () => {
        const { draft, tagTypes } = get();
        const tagType = draft && tagTypes.find((entry) => entry.id === draft.id);

        if (!draft || !tagType) {
            set(closed);

            return null;
        }

        set({ tagTypes: draft.before, ...closed });

        return { ...draft, name: tagType.name, after: tagTypes };
    },

    finishSettings: () => set(closed),

    reopen: (discarded) => {
        if (get().tagTypes !== discarded.before) {
            return false;
        }

        const { name: _name, after, ...draft } = discarded;

        set({ tagTypes: after, openTagTypeId: discarded.id, draft });

        return true;
    },

    reset: () => set({ setId: null, revisionId: null, tagTypes: [], savedTagTypes: [], needsBuild: null, ...closed }),
}));

/** Whether the tag types changed since they were loaded or saved. */
export function selectIsDirty(state: Pick<TagTypeState, 'tagTypes' | 'savedTagTypes'>) {
    return state.tagTypes !== state.savedTagTypes;
}

/**
 * Whether GenAIx has yet to build tag types that are saved (`needsBuild`). Where the Studio does not know, e.g. after a
 * reload, GenAIx's record of its build tells (`missingInTemplates`; "A tag type without `built` is not built",
 * `12-design-studio-files.md` §3), for tag types made by hand and proposed alike: a decomposition only writes a
 * revision, and a build may have failed after the save. Not told by the record: a failed build of a change to, or the
 * removal of, a tag type built before.
 */
export function selectNeedsBuild({ needsBuild, tagTypes }: Pick<TagTypeState, 'needsBuild' | 'tagTypes'>) {
    return needsBuild ?? missingInTemplates(tagTypes).length > 0;
}
