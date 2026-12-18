import { create } from 'zustand';

import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';

/**
 * The tag types of the open set's current revision while they are worked on (`helper/tagTypeStructure`), shared by the canvas
 * (the selection bar, the frames in the page) and the panel (the Tag types list, Save). Loaded from the revision's
 * `decomposition.json` (`useDecomposition`); every change keeps the tag types before it, so a toast can undo it.
 * Changed (`isDirty`) until they are saved (`saved`) or another revision is loaded. Unsaved changes are lost when the
 * page is left or reloaded.
 */
interface TagTypeState {
    /** The set and its revision the tag types were loaded from or last saved to; `null` before. */
    setId: string | null;
    revisionId: string | null;
    tagTypes: TagType[];
    /** The tag types as loaded or saved. */
    savedTagTypes: TagType[];
    /**
     * The tag types of a set's revision: taken unless the same revision is loaded already, so a fetch again does not
     * drop unsaved changes.
     */
    load: (setId: string, revisionId: string, tagTypes: TagType[]) => void;
    /** Changes them; the result undoes the change, as long as nothing changed since (`false` otherwise). */
    change: (tagTypes: TagType[]) => () => boolean;
    /** They were saved as the revision `revisionId`. */
    saved: (revisionId: string, tagTypes: TagType[]) => void;
    reset: () => void;
}

export const useTagTypeStore = create<TagTypeState>((set, get) => ({
    setId: null,
    revisionId: null,
    tagTypes: [],
    savedTagTypes: [],

    load: (setId, revisionId, tagTypes) => {
        if (get().setId !== setId || get().revisionId !== revisionId) {
            set({ setId, revisionId, tagTypes, savedTagTypes: tagTypes });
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

    reset: () => set({ setId: null, revisionId: null, tagTypes: [], savedTagTypes: [] }),
}));

/** Whether the tag types changed since they were loaded or saved. */
export function selectIsDirty(state: Pick<TagTypeState, 'tagTypes' | 'savedTagTypes'>) {
    return state.tagTypes !== state.savedTagTypes;
}
