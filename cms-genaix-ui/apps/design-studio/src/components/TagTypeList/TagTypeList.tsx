import { ChevronDownIcon, ChevronRightIcon, CircleAlertIcon, CircleCheckIcon, ComponentIcon, DatabaseIcon, type LucideIcon, SaveIcon, SquareDashedIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';
import { useToast } from '@shared/components/ui/use-toast';

import { absolute, isOnPage, type PageView, type TagType, type TagTypeSpot } from '@/helper/tagTypeStructure/tagTypeStructure';
import { useSaveTagTypes, useTemplateSet } from '@/hooks/useTemplateSetQueries';
import { useEditingStore } from '@/store/useEditingStore';
import { selectIsDirty, useTagTypeStore } from '@/store/useTagTypeStore';

import styles from './TagTypeList.module.css';

/** A tag type's icon by its kind (mockup `hIc`); a list is content. */
const ICONS: Record<TagType['kind'], LucideIcon> = { content: ComponentIcon, layout_only: SquareDashedIcon, integration: DatabaseIcon, list: ComponentIcon };

/**
 * The tag types of the open template (mockup `hRenderTree`, "Tagtypen", `gRow`), in the layers tree's Tag types list:
 * those with a place on it, a list followed by its item's tag type, unconfirmed ones first. A tag type's row: chevron,
 * its kind's icon in its kind's colour, its name, how many places it has on the template, its kind and whether it is
 * confirmed; a click opens or closes it (open at first). Below it each place on the template, named after its content
 * (its heading, else its first text or link, else "<tag type> <n>"); a click selects the place's elements.
 * Hovering a tag type's row lets all its places glow in the page, hovering a place only that one (mockup `.grp.hov`,
 * `useEditingStore.hoveredRegionIds`); so does the focus. Above them "Save", while they changed since loaded or saved
 * (`SaveTagTypes`).
 */
export function TagTypeList() {
    const { t } = useTranslation();
    const templateKey = useEditingStore((state) => state.templateKey);
    const elements = useEditingStore((state) => state.elements);
    const send = useEditingStore((state) => state.send);
    const setHoveredRegions = useEditingStore((state) => state.setHoveredRegions);
    const tagTypes = useTagTypeStore((state) => state.tagTypes);
    const setId = useTagTypeStore((state) => state.setId);
    const [closedIds, setClosedIds] = useState<ReadonlySet<string>>(new Set());
    const view: PageView = { pageType: templateKey ?? '', elements };
    const listed = listedTagTypes(tagTypes, view);

    function toggle(id: string) {
        setClosedIds((ids) => {
            const next = new Set(ids);

            if (!next.delete(id)) {
                next.add(id);
            }

            return next;
        });
    }

    // The frame's ids of a place's elements: its area and its parts' elements.
    function elementIds(tagType: TagType, spot: TagTypeSpot) {
        const selectors = [spot.selector, ...partSelectors(tagType, spot)];

        return elements.filter((element) => selectors.includes(element.selector)).map((element) => element.id);
    }

    // A place's name (mockup `tagLabel`): its heading, else its first text or link, else "<tag type> <n>".
    function placeName(tagType: TagType, spot: TagTypeSpot, index: number) {
        const selectors = partSelectors(tagType, spot);
        const own = elements.filter((element) => selectors.includes(element.selector) && element.text !== '');
        const named = (['heading', 'text', 'link'] as const).map((kind) => own.find((element) => element.kind === kind)).find(Boolean);

        return named ? named.text : t('studio.tagTypes.placeName', { name: tagType.name, n: index + 1 });
    }

    function hoverProps(regionIds: string[]) {
        return {
            onMouseEnter: () => setHoveredRegions(regionIds),
            onMouseLeave: () => setHoveredRegions([]),
            onFocus: () => setHoveredRegions(regionIds),
            onBlur: () => setHoveredRegions([]),
        };
    }

    function row(tagType: TagType) {
        const Icon = ICONS[tagType.kind];
        const isOpen = !closedIds.has(tagType.id);
        const ChevronIcon = isOpen ? ChevronDownIcon : ChevronRightIcon;
        const spots = tagType.spots.filter((spot) => isOnPage(spot, view));
        const kind = tagType.kind === 'list'
            ? `${t('studio.tagTypes.kind.content')} · ${t('studio.tagTypes.kind.list')}`
            : t(`studio.tagTypes.kind.${tagType.kind}`);
        const status = tagType.confirmed ? t('studio.tagTypes.confirmed') : t('studio.tagTypes.review');
        const StatusIcon = tagType.confirmed ? CircleCheckIcon : CircleAlertIcon;

        return (
            <li key={tagType.id} className={styles.item} data-kind={tagType.kind}>
                <Button
                    variant="row"
                    size="row"
                    aria-expanded={isOpen}
                    aria-label={[tagType.name, t('studio.tagTypes.spots', { count: spots.length }), kind, status].join(' · ')}
                    title={kind}
                    onClick={() => toggle(tagType.id)}
                    {...hoverProps(spots.map((spot) => spot.region_id))}
                >
                    <ChevronIcon size={16} className={styles.chevron} aria-hidden="true" />
                    <Icon size={16} className={styles.icon} aria-hidden="true" />
                    <span className={styles.name}>{tagType.name}</span>
                    <span className={styles.count}>{spots.length}</span>
                    <span className={styles.kind}>{kind}</span>
                    <span className={tagType.confirmed ? styles.confirmed : styles.review} title={status} role="img" aria-label={status}>
                        <StatusIcon size={14} aria-hidden="true" />
                    </span>
                </Button>
                {isOpen && (
                    <ul className={styles.places} aria-label={tagType.name}>
                        {spots.map((spot, index) => (
                            <li key={spot.region_id}>
                                <Button
                                    variant="row"
                                    size="row"
                                    onClick={() => send({ name: 'select', ids: elementIds(tagType, spot) })}
                                    {...hoverProps([spot.region_id])}
                                >
                                    <span className={styles.dot} aria-hidden="true" />
                                    <span className={styles.placeName}>{placeName(tagType, spot, index)}</span>
                                </Button>
                            </li>
                        ))}
                    </ul>
                )}
            </li>
        );
    }

    return (
        <div className={styles.list}>
            {setId !== null && <SaveTagTypes setId={setId} />}
            {listed.length === 0
                ? <p className={styles.empty}>{t('studio.panel.empty.tagTypes')}</p>
                : <ul className={styles.items} aria-label={t('studio.tagTypes.list')}>{listed.map(row)}</ul>}
        </div>
    );
}

/** The selectors of a place's part elements, but those it lacks (`missing_parts`). */
function partSelectors(tagType: TagType, spot: TagTypeSpot) {
    return (tagType.parts ?? []).filter((part) => !spot.missing_parts?.includes(part.id)).map((part) => absolute(spot.selector, part.element));
}

/**
 * The tag types with a place on the template, in the mockup's order (`add`, then the `isOk` sort): each list followed by
 * its item's tag type, the others as they are; then the unconfirmed ones before the confirmed ones.
 */
function listedTagTypes(tagTypes: TagType[], view: PageView) {
    const here = tagTypes.filter((tagType) => tagType.spots.some((spot) => isOnPage(spot, view)));
    const itemIds = new Set(here.filter((tagType) => tagType.kind === 'list').map((tagType) => tagType.item));
    const ordered = here.filter((tagType) => !itemIds.has(tagType.id)).flatMap((tagType) => [
        tagType,
        ...here.filter((item) => item.id === tagType.item),
    ]);

    return [...ordered.filter((tagType) => !tagType.confirmed), ...ordered.filter((tagType) => tagType.confirmed)];
}

/**
 * "Save" while the tag types changed (`selectIsDirty`): saves them as a new revision of the set, started from the
 * revision they were loaded from or last saved to (`useSaveTagTypes`); then a toast. A failure is a notification.
 */
function SaveTagTypes({ setId }: { setId: string }) {
    const { t } = useTranslation();
    const toast = useToast();
    const { data: set } = useTemplateSet(setId);
    const isDirty = useTagTypeStore(selectIsDirty);
    const revisionId = useTagTypeStore((state) => state.revisionId);
    const save = useSaveTagTypes();

    if (!isDirty || !set || revisionId === null) {
        return null;
    }

    function handleSave() {
        const { tagTypes, saved } = useTagTypeStore.getState();

        if (set && revisionId !== null) {
            save.mutate({ set: { ...set, currentRevision: revisionId }, tagTypes }, {
                onSuccess: (newRevision) => {
                    saved(newRevision, tagTypes);
                    toast.add({ title: t('studio.tagTypes.toast.saved'), type: 'success' });
                },
            });
        }
    }

    return (
        <div className={styles.save}>
            <span className={styles.meta}>{t('studio.tagTypes.unsaved')}</span>
            <Button variant="primary" size="sm" title={t('studio.tagTypes.saveTitle')} disabled={save.isPending} onClick={handleSave}>
                <SaveIcon size={14} />
                {t('studio.tagTypes.save')}
            </Button>
        </div>
    );
}
