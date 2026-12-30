import { create } from 'zustand';

import type { FrameCommand, FrameElement, FrameSelection } from '@/helper/frameEditing/frameEditing';

/**
 * Editing mode of a set's open template (`startFrameEditing`), shared by the canvas (the frame, the pencil, the
 * selection bar) and the set's panel (the layers tree, `LayerTree`), which sit side by side in `SetPage`. What the
 * frame reports (elements, selection, hover) is the page's, so untrusted; it is cleared whenever another template
 * opens or editing is turned off or on. `TemplateCanvas` resets the store when it goes, so the next set starts with
 * editing on. The canvas owns which template is open.
 */
interface EditingState {
    isEditing: boolean;
    /** The open template's key; `null` in the overview. */
    templateKey: string | null;
    /** The open template's selectable elements, in page order. */
    elements: FrameElement[];
    selection: FrameSelection | null;
    /** The element hovered in the page or in the tree. */
    hoveredId: number | null;
    /** The places of tag types (`region_id`) hovered in the Tag types list, whose frames glow in the page. */
    hoveredRegionIds: string[];
    /** The last command for the frame. */
    command: FrameCommand | null;
    setEditing: (isEditing: boolean) => void;
    openTemplate: (key: string | null) => void;
    setElements: (elements: FrameElement[]) => void;
    setSelection: (selection: FrameSelection | null) => void;
    setHovered: (id: number | null) => void;
    setHoveredRegions: (regionIds: string[]) => void;
    send: (command: FrameCommand) => void;
    reset: () => void;
}

const cleared = { elements: [], selection: null, hoveredId: null, hoveredRegionIds: [] };

export const useEditingStore = create<EditingState>((set) => ({
    isEditing: true,
    templateKey: null,
    ...cleared,
    command: null,

    setEditing: (isEditing) => set({ isEditing, ...cleared }),

    openTemplate: (templateKey) => set({ templateKey, ...cleared }),

    setElements: (elements) => set({ elements }),

    setSelection: (selection) => set({ selection }),

    setHovered: (hoveredId) => set({ hoveredId }),

    setHoveredRegions: (hoveredRegionIds) => set({ hoveredRegionIds }),

    send: (command) => set({ command }),

    reset: () => set({ isEditing: true, templateKey: null, ...cleared, command: null }),
}));
