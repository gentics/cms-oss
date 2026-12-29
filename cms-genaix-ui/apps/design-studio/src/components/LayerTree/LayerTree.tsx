import { ChevronDownIcon, ChevronRightIcon, ComponentIcon, HeadingIcon, ImageIcon, LinkIcon, ListTreeIcon, type LucideIcon, TextIcon } from 'lucide-react';
import { type CSSProperties, type KeyboardEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@shared/components/ui/tabs';

import { TagTypeList } from '@/components/TagTypeList/TagTypeList';
import { type FrameElement, shortText } from '@/helper/frameEditing/frameEditing';
import { tagTypesOn } from '@/helper/tagTypeStructure/tagTypeStructure';
import { hiddenIds, useDecomposeStore } from '@/store/useDecomposeStore';
import { useEditingStore } from '@/store/useEditingStore';
import { useTagTypeStore } from '@/store/useTagTypeStore';

import styles from './LayerTree.module.css';

type View = 'tagTypes' | 'elements';

/** The icon of an element that is not a container. */
const ICONS = { heading: HeadingIcon, image: ImageIcon, link: LinkIcon, text: TextIcon };

/** A container's name by its tag (`studio.element.*`); any other tag is a box, as in the preview's labels. */
const CONTAINERS: Record<string, string> = { section: 'section', nav: 'navigation', header: 'header', footer: 'footer' };

interface Row {
    element: FrameElement;
    depth: number;
    isOpen: boolean;
}

/**
 * The layers of the open template in editing mode (mockup `hRenderTree`), in the panel's "Tag types" tab: two lists,
 * Tag types (`TagTypeList`), shown first once the open template has any, and Elements.
 *
 * Elements is the page's selectable elements as a tree (as the frame lists them, `useEditingStore`), one line each:
 * a chevron for a container, an icon for its kind (none for a layout container), its text or name, and its kind on
 * the right unless the text is the kind. Containers start closed; a click opens or closes one, Shift+click selects it
 * (with its contents, as in the preview); a click on any other row selects its element or takes it out. Hovering a row
 * outlines its element in the preview, and the element hovered in the preview marks its row; the selected elements'
 * rows are marked, wherever they were selected. Keyboard: the tree is one tab stop; ↑ ↓ Home End move, → opens (then
 * goes to the first child), ← closes (or goes to the parent), Enter or Space acts as a click, with Shift as Shift+click.
 *
 * `SetPanel` keys it by the open template, so another template starts with every container closed.
 */
export function LayerTree() {
    const { t } = useTranslation();
    const elements = useEditingStore((state) => state.elements);
    const selectedIds = useEditingStore((state) => state.selection?.ids);
    const hoveredId = useEditingStore((state) => state.hoveredId);
    const send = useEditingStore((state) => state.send);
    const templateKey = useEditingStore((state) => state.templateKey);
    const tagTypes = useTagTypeStore((state) => state.tagTypes);
    const reveal = useDecomposeStore((state) => state.reveal);
    // The tag types with a place on the open template, as the list shows them (mockup `ord.length`): GenAIx's proposals
    // only as they appear (`useDecompose`).
    const hiddenTagTypeIds = new Set(hiddenIds(reveal));
    const tagTypeCount = tagTypesOn(tagTypes, templateKey ?? '').filter((tagType) => !hiddenTagTypeIds.has(tagType.id)).length;
    // Elements while there are no tag types (mockup `hTreeTab`: "Tagtypen" once there is one).
    const [view, setView] = useState<View>(tagTypeCount > 0 ? 'tagTypes' : 'elements');
    const [openIds, setOpenIds] = useState<ReadonlySet<number>>(new Set());
    const [focusedId, setFocusedId] = useState<number | null>(null);
    const rowRefs = useRef(new Map<number, HTMLDivElement>());
    const rows = visibleRows(elements, openIds);
    const selected = new Set(selectedIds ?? []);
    // The row the tree's tab stop is on: the one last focused while it is shown, else the first.
    const tabStopId = rows.some((row) => row.element.id === focusedId) ? focusedId : rows[0]?.element.id ?? null;

    function setOpen(id: number, isOpen: boolean) {
        setOpenIds((ids) => {
            const next = new Set(ids);

            if (isOpen) {
                next.add(id);
            } else {
                next.delete(id);
            }

            return next;
        });
    }

    function activate(row: Row, isShift: boolean) {
        if (row.element.kind === 'container' && !isShift) {
            setOpen(row.element.id, !row.isOpen);
        } else {
            send({ name: 'toggle', id: row.element.id });
        }
    }

    function focusRow(row: Row | undefined) {
        if (row) {
            setFocusedId(row.element.id);
            rowRefs.current.get(row.element.id)?.focus();
        }
    }

    function handleKeyDown(event: KeyboardEvent, index: number) {
        const row = rows[index]!;
        const isContainer = row.element.kind === 'container';

        if (event.key === 'ArrowDown') {
            focusRow(rows[index + 1]);
        } else if (event.key === 'ArrowUp') {
            focusRow(rows[index - 1]);
        } else if (event.key === 'Home') {
            focusRow(rows[0]);
        } else if (event.key === 'End') {
            focusRow(rows.at(-1));
        } else if (event.key === 'ArrowRight' && isContainer && !row.isOpen) {
            setOpen(row.element.id, true);
        } else if (event.key === 'ArrowRight' && isContainer) {
            focusRow(rows[index + 1]?.element.parentId === row.element.id ? rows[index + 1] : undefined);
        } else if (event.key === 'ArrowLeft' && isContainer && row.isOpen) {
            setOpen(row.element.id, false);
        } else if (event.key === 'ArrowLeft') {
            focusRow(rows.find((other) => other.element.id === row.element.parentId));
        } else if (event.key === 'Enter' || event.key === ' ') {
            activate(row, event.shiftKey);
        } else {
            return;
        }

        event.preventDefault();
    }

    function label(element: FrameElement) {
        if (element.kind !== 'container') {
            return shortText(element.text) || t(`studio.element.${element.kind}`);
        }

        const name = t(`studio.element.${CONTAINERS[element.tag] ?? 'box'}`);

        return element.hasBackground ? `${name} · ${t('studio.element.background')}` : name;
    }

    return (
        <Tabs value={view} onValueChange={(value) => setView(value === 'tagTypes' ? 'tagTypes' : 'elements')}>
            <TabsList aria-label={t('studio.layers.views')}>
                <TabsTrigger value="tagTypes">
                    <ComponentIcon size={14} />
                    {t('studio.layers.tagTypes')}
                    <span className={styles.count} aria-hidden="true">{tagTypeCount}</span>
                </TabsTrigger>
                <TabsTrigger value="elements">
                    <ListTreeIcon size={14} />
                    {t('studio.layers.elements')}
                    <span className={styles.count} aria-hidden="true">{elements.length}</span>
                </TabsTrigger>
            </TabsList>

            <TabsContent value="tagTypes">
                <TagTypeList />
            </TabsContent>

            <TabsContent value="elements">
                {rows.length === 0
                    ? <p className={styles.empty}>{t('studio.layers.empty')}</p>
                    : (
                        <div
                            role="tree"
                            aria-label={t('studio.layers.tree')}
                            aria-multiselectable="true"
                            className={styles.tree}
                            onMouseLeave={() => send({ name: 'hover', id: null })}
                        >
                            {rows.map((row, index) => {
                                const { element, depth, isOpen } = row;
                                const isContainer = element.kind === 'container';
                                const Icon: LucideIcon | null = element.kind === 'container' ? (element.hasBackground ? ImageIcon : null) : ICONS[element.kind];
                                const text = label(element);
                                const kind = isContainer ? '' : t(`studio.element.${element.kind}`);
                                const ChevronIcon = isOpen ? ChevronDownIcon : ChevronRightIcon;
                                const style: CSSProperties & Record<'--depth', number> = { '--depth': depth };

                                return (
                                    <div
                                        key={element.id}
                                        ref={(node) => {
                                            if (node) {
                                                rowRefs.current.set(element.id, node);
                                            } else {
                                                rowRefs.current.delete(element.id);
                                            }
                                        }}
                                        role="treeitem"
                                        aria-label={kind && kind !== text ? `${text}, ${kind}` : text}
                                        aria-level={depth + 1}
                                        aria-selected={selected.has(element.id)}
                                        aria-expanded={isContainer ? isOpen : undefined}
                                        tabIndex={element.id === tabStopId ? 0 : -1}
                                        title={isContainer ? t('studio.layers.shiftPick') : undefined}
                                        className={styles.row}
                                        data-hovered={element.id === hoveredId}
                                        style={style}
                                        onClick={(event) => {
                                            setFocusedId(element.id);
                                            activate(row, event.shiftKey);
                                        }}
                                        onMouseEnter={() => send({ name: 'hover', id: element.id })}
                                        onKeyDown={(event) => handleKeyDown(event, index)}
                                    >
                                        <span className={styles.chevron} aria-hidden="true">{isContainer && <ChevronIcon size={16} />}</span>
                                        {Icon && <Icon size={14} className={styles.icon} aria-hidden="true" />}
                                        <span className={styles.label}>{text}</span>
                                        {kind && kind !== text && <span className={styles.kind}>{kind}</span>}
                                    </div>
                                );
                            })}
                        </div>
                    )}
            </TabsContent>
        </Tabs>
    );
}

// The rows shown: every element whose containers are all open, with its depth. The elements are in page order, so
// each one's container comes before it.
function visibleRows(elements: FrameElement[], openIds: ReadonlySet<number>) {
    const depths = new Map<number, number>();
    const rows: Row[] = [];

    for (const element of elements) {
        const parentDepth = element.parentId === null ? -1 : depths.get(element.parentId);

        if (parentDepth === undefined || (element.parentId !== null && !openIds.has(element.parentId))) {
            continue;
        }

        depths.set(element.id, parentDepth + 1);
        rows.push({ element, depth: parentDepth + 1, isOpen: openIds.has(element.id) });
    }

    return rows;
}
