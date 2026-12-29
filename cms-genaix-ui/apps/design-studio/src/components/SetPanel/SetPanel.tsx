import { ChevronLeftIcon, ChevronRightIcon, PanelLeftCloseIcon } from 'lucide-react';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Splitter } from '@shared/components/Splitter/Splitter';
import { Button } from '@shared/components/ui/button';

import { DecomposeAi } from '@/components/DecomposeAi/DecomposeAi';
import { LayerTree } from '@/components/LayerTree/LayerTree';
import { TagTypeSettings } from '@/components/TagTypeSettings/TagTypeSettings';
import { useIsPhone } from '@/hooks/useIsPhone';
import { useTagTypeSettings } from '@/hooks/useTagTypeSettings';
import { useSavingTemplateSet, useSetTemplates } from '@/hooks/useTemplateSetQueries';
import { useDecomposeStore } from '@/store/useDecomposeStore';
import { useEditingStore } from '@/store/useEditingStore';

import styles from './SetPanel.module.css';

interface SetPanelProps {
    /** The set, its current revision and variant, whose templates the canvas shows: their number is the overview's title. */
    setId: string;
    revisionId: string;
    variant: string | null;
    /** On a phone: hides the panel again. */
    onHide?: () => void;
}

// The mockup's limits (`clampWIn`): at least 260 px wide, and at least 320 px of the canvas stay beside it. The default
// width is the CSS's (SetPanel.module.css): 380 px.
const MIN_WIDTH = 260;
const CANVAS_MIN_WIDTH = 320;

function clamp(value: number, min: number, max: number) {
    return Math.round(Math.max(min, Math.min(value, Math.max(min, max))));
}

/**
 * The panel of a set's working area (mockup `#bsheet`), on the left of the canvas. Its head has no tabs while there is
 * nothing to switch to (mockup: "'Tagtypen' only as a tab when there is something to switch to (checks, approval)"),
 * as long as there are no checks and nothing to publish, only a title as the mockup's `applyFoot`: "Templates" with
 * their number in the overview, the open template's name in a template. The chevron collapses it to a 48 px column
 * with only the chevron, which opens it again. It is resized at its right edge with the Workspace's splitter (`@shared/components/Splitter`): drag, ← →,
 * Home or double-click to reset; its width holds until the page is left and is clamped to the element it is laid out
 * in (`SetPage`'s body). Until it is resized its width is the CSS's. On a phone (≤ 640 px) it takes the canvas's place
 * at full width when `SetPage` shows it, as the Workspace's left column: no splitter, and no collapsing; the button
 * at its far left hides it (`onHide`).
 *
 * While a template is open in editing mode, it shows its layers (`LayerTree`, `useEditingStore`), else that there are no
 * tag types yet; above them the AI decomposition (`DecomposeAi`, mockup `hHeadHTML`). While a tag type's settings are open (`useTagTypeSettings`; e.g. right after creating it), they take
 * the layers' place (`TagTypeSettings`, mockup: drill-down in the "Tagtypen" tab, back with "← Alle Tagtypen").
 *
 * While the set is saved it is `inert`, as the canvas is under its overlay (`SavingOverlay`): nothing is edited meanwhile.
 * While GenAIx decomposes it, only the layers are, so that "Cancel" works; on a phone the panel stays shown for it.
 */
export function SetPanel({ setId, revisionId, variant, onHide }: SetPanelProps) {
    const { t } = useTranslation();
    const isPhone = useIsPhone();
    const ref = useRef<HTMLElement>(null);
    const { data: templates = [] } = useSetTemplates(setId, revisionId, variant);
    const isSaving = useSavingTemplateSet(setId) !== undefined;
    const templateKey = useEditingStore((state) => state.templateKey);
    const layersKey = useEditingStore((state) => (state.isEditing ? state.templateKey : null));
    const settings = useTagTypeSettings();
    const isDecomposing = useDecomposeStore((state) => state.phase !== 'idle');
    const { tagType } = settings;
    const [isOpen, setIsOpen] = useState(true);
    // On a phone it does not collapse, also when it was collapsed in a wider window.
    const isShownOpen = isOpen || isPhone;
    // The width asked for by resizing; `null`: the CSS's.
    const [width, setWidth] = useState<number | null>(null);
    const [isDragging, setIsDragging] = useState(false);
    // The widths of the element the panel is laid out in and of the panel, measured whenever one changes (window
    // resize, the CSS's width after a reset).
    const [bodyWidth, setBodyWidth] = useState(0);
    const [shownWidth, setShownWidth] = useState(0);

    useEffect(() => {
        const panel = ref.current;
        const parent = panel?.parentElement;

        if (!panel || !parent) {
            return;
        }

        const observer = new ResizeObserver(() => {
            setBodyWidth(parent.getBoundingClientRect().width);
            setShownWidth(panel.getBoundingClientRect().width);
        });

        observer.observe(parent);
        observer.observe(panel);

        return () => observer.disconnect();
    }, []);

    const max = bodyWidth - CANVAS_MIN_WIDTH;
    // The width asked for, kept within the limits when the window shrinks; else the CSS's, as measured.
    const size = width !== null && bodyWidth > 0 ? clamp(width, MIN_WIDTH, max) : Math.round(shownWidth);
    const style: CSSProperties | undefined = isOpen && !isPhone && width !== null && bodyWidth > 0 ? { width: size } : undefined;

    function resize(next: number | null) {
        setWidth(next === null ? null : clamp(next, MIN_WIDTH, max));
    }

    function handleDrag(clientX: number) {
        const box = ref.current?.parentElement?.getBoundingClientRect();

        if (box) {
            resize(clientX - box.left);
        }
    }

    const ToggleIcon = isOpen ? ChevronLeftIcon : ChevronRightIcon;

    const toggle = !isPhone && (
        <Button variant="ghost" size="icon" aria-label={t('studio.panel.toggle')} title={t('studio.panel.toggle')} aria-expanded={isOpen} onClick={() => setIsOpen((open) => !open)}>
            <ToggleIcon size={16} />
        </Button>
    );

    return (
        <aside
            ref={ref}
            className={[styles.panel, isDragging ? styles.resizing : ''].filter(Boolean).join(' ')}
            data-open={isShownOpen}
            inert={isSaving}
            style={style}
            aria-label={t('studio.panel.label')}
        >
            {isOpen && !isPhone && (
                <div className={styles.edge}>
                    <Splitter
                        className={styles.splitter}
                        label={t('studio.panel.resize')}
                        isDragging={isDragging}
                        value={size}
                        min={MIN_WIDTH}
                        max={Math.max(MIN_WIDTH, Math.round(max))}
                        onDragChange={setIsDragging}
                        onDrag={handleDrag}
                        onStep={(delta) => resize(size + delta)}
                        onReset={() => resize(null)}
                    />
                </div>
            )}

            {!isOpen && !isPhone
                // Collapsed beside the canvas: only the chevron, which opens it again.
                ? <div className={styles.rail}>{toggle}</div>
                : (
                    <>
                        <div className={styles.head}>
                            {isPhone && onHide && (
                                <Button variant="ghost" size="icon" aria-label={t('studio.set.hidePanel')} title={t('studio.set.hidePanel')} disabled={isDecomposing} onClick={onHide}>
                                    <PanelLeftCloseIcon size={20} />
                                </Button>
                            )}
                            <h2 className={styles.title}>
                                {templateKey ?? (
                                    <>
                                        {t('studio.panel.templates')}
                                        <span className={styles.count}>{templates.length}</span>
                                    </>
                                )}
                            </h2>
                            <span className={styles.spacer} />
                            {toggle}
                        </div>

                        {isShownOpen && (
                            <div className={styles.body}>
                                {layersKey !== null && tagType
                                    ? <TagTypeSettings key={tagType.id} settings={{ ...settings, tagType }} />
                                    : (
                                        <>
                                            <DecomposeAi setId={setId} />
                                            <div className={styles.layers} inert={isDecomposing}>
                                                {layersKey !== null
                                                    ? <LayerTree key={layersKey} />
                                                    : <p className={styles.empty}>{t('studio.panel.empty.tagTypes')}</p>}
                                            </div>
                                        </>
                                    )}
                            </div>
                        )}
                    </>
                )}
        </aside>
    );
}
