import { BadgeCheckIcon, ChevronLeftIcon, ChevronRightIcon, ComponentIcon, ListChecksIcon, type LucideIcon, PanelLeftCloseIcon } from 'lucide-react';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Splitter } from '@shared/components/Splitter/Splitter';
import { Button } from '@shared/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@shared/components/ui/tabs';

import { LayerTree } from '@/components/LayerTree/LayerTree';
import { useIsPhone } from '@/hooks/useIsPhone';
import { useEditingStore } from '@/store/useEditingStore';

import styles from './SetPanel.module.css';

type PanelTab = 'tagTypes' | 'checks' | 'publishing';

const TABS: { id: PanelTab; Icon: LucideIcon }[] = [
    { id: 'tagTypes', Icon: ComponentIcon },
    { id: 'checks', Icon: ListChecksIcon },
    { id: 'publishing', Icon: BadgeCheckIcon },
];

// The mockup's limits (`clampWIn`): at least 260 px wide, and at least 320 px of the canvas stay beside it. The default
// width is the CSS's (SetPanel.module.css): 380 px.
const MIN_WIDTH = 260;
const CANVAS_MIN_WIDTH = 320;

function clamp(value: number, min: number, max: number) {
    return Math.round(Math.max(min, Math.min(value, Math.max(min, max))));
}

/**
 * The panel of a set's working area (mockup `#bsheet`), on the left of the canvas: tabs Tag types, Checks and
 * Publishing. A click on the active tab collapses it to a column of the tabs' icons; any tab or the chevron opens it
 * again. It is resized at its right edge with the Workspace's splitter (`@shared/components/Splitter`): drag, ← →,
 * Home or double-click to reset; its width holds until the page is left and is clamped to the element it is laid out
 * in (`SetPage`'s body). Until it is resized its width is the CSS's. On a phone (≤ 640 px) it takes the canvas's place
 * at full width when `SetPage` shows it, as the Workspace's left column: no splitter, and no collapsing; the button
 * at its far left hides it (`onHide`).
 *
 * While a template is open in editing mode, the Tag types tab shows its layers (`LayerTree`, `useEditingStore`).
 */
export function SetPanel({ onHide }: { onHide?: () => void }) {
    const { t } = useTranslation();
    const isPhone = useIsPhone();
    const ref = useRef<HTMLElement>(null);
    const [tab, setTab] = useState<PanelTab>('tagTypes');
    const layersKey = useEditingStore((state) => (state.isEditing ? state.templateKey : null));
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

    function openTab(next: PanelTab) {
        setTab(next);
        setIsOpen(true);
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
                ? (
                    // Collapsed beside the canvas: the tabs' icons in a column; each opens the panel on its tab.
                    <div className={styles.rail}>
                        {TABS.map(({ id, Icon }) => (
                            <Button key={id} variant="ghost" size="icon" aria-label={t(`studio.panel.tabs.${id}`)} title={t(`studio.panel.tabs.${id}`)} onClick={() => openTab(id)}>
                                <Icon size={16} />
                            </Button>
                        ))}
                        {toggle}
                    </div>
                )
                : (
                    <>
                        <div className={styles.head}>
                            {isPhone && onHide && (
                                <Button variant="ghost" size="icon" aria-label={t('studio.set.hidePanel')} title={t('studio.set.hidePanel')} onClick={onHide}>
                                    <PanelLeftCloseIcon size={20} />
                                </Button>
                            )}
                            <Tabs
                                value={tab}
                                onValueChange={(value) => {
                                    const picked = TABS.find((item) => item.id === value);

                                    if (picked) {
                                        openTab(picked.id);
                                    }
                                }}
                            >
                                <TabsList aria-label={t('studio.panel.label')}>
                                    {TABS.map(({ id, Icon }) => (
                                        <TabsTrigger
                                            key={id}
                                            value={id}
                                            aria-label={t(`studio.panel.tabs.${id}`)}
                                            title={t(`studio.panel.tabs.${id}`)}
                                            // The active tab collapses the panel, or opens it again; not on a phone.
                                            onClick={() => {
                                                if (id === tab && !isPhone) {
                                                    setIsOpen((open) => !open);
                                                }
                                            }}
                                        >
                                            <Icon size={16} />
                                            <span className={styles.tabLabel} data-active={id === tab}>{t(`studio.panel.tabs.${id}`)}</span>
                                        </TabsTrigger>
                                    ))}
                                </TabsList>
                            </Tabs>
                            <span className={styles.spacer} />
                            {toggle}
                        </div>

                        {isShownOpen && (
                            <section className={styles.body} aria-label={t(`studio.panel.tabs.${tab}`)}>
                                {tab === 'tagTypes' && layersKey !== null
                                    ? <LayerTree key={layersKey} />
                                    : <p className={styles.empty}>{t(`studio.panel.empty.${tab}`)}</p>}
                            </section>
                        )}
                    </>
                )}
        </aside>
    );
}
