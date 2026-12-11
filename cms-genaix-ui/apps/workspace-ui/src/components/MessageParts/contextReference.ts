import {
    ClipboardListIcon,
    FileIcon,
    FileTextIcon,
    FolderIcon,
    GlobeIcon,
    ImageIcon,
    LanguagesIcon,
    LayersIcon,
    LinkIcon,
    type LucideIcon,
    PuzzleIcon,
    ScrollTextIcon,
    UserIcon,
    UsersIcon,
} from 'lucide-react';

import type { ContextReference } from '@shared/services/apiService/genaix/types';

/** The icon of a reference's type (design.md §9; the nearest Lucide icon for the types it does not name); `@` for none. */
export const REF_ICONS: Partial<Record<ContextReference['type'], LucideIcon>> = {
    node: GlobeIcon,
    folder: FolderIcon,
    page: FileTextIcon,
    document: FileTextIcon,
    file: FileIcon,
    session_file: FileIcon,
    image: ImageIcon,
    template: LayersIcon,
    construct: PuzzleIcon,
    guideline: ScrollTextIcon,
    form: ClipboardListIcon,
    user: UserIcon,
    group: UsersIcon,
    language: LanguagesIcon,
    url: LinkIcon,
};

/** The longest label a `ContextReference` takes (`openapi.yaml`, `ContextReference.label`, `maxLength`). */
const LABEL_MAX_LENGTH = 512;

/** `name` as a reference's label: cut to `LABEL_MAX_LENGTH`, ending with "…" where it was cut. */
export function referenceLabel(name: string): string {
    return name.length > LABEL_MAX_LENGTH ? `${name.slice(0, LABEL_MAX_LENGTH - 1)}…` : name;
}

/** The wording of a reference: its `label`, else its type and id. */
export function refText(ref: ContextReference): string {
    return ref.label || `${ref.type} ${ref.id}`;
}

/** Whether `value` has the shape of a `ContextReference` (a `type` and an `id`). */
export function isContextReference(value: unknown): value is ContextReference {
    return typeof value === 'object' && value !== null
        && typeof (value as { type?: unknown }).type === 'string'
        && (typeof (value as { id?: unknown }).id === 'string' || typeof (value as { id?: unknown }).id === 'number');
}
