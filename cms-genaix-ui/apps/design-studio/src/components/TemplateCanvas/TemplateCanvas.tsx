import { ChevronLeftIcon, ChevronRightIcon, FileTextIcon, LayoutGridIcon, Maximize2Icon, MonitorIcon, PanelLeftOpenIcon, SmartphoneIcon } from 'lucide-react';
import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@shared/components/ui/tabs';

import { type PageAnchor, TemplateFrame } from '@/components/TemplateFrame/TemplateFrame';
import { useIsPhone } from '@/hooks/useIsPhone';
import { useSetTemplates } from '@/hooks/useTemplateSetQueries';
import { linkedTemplate, templateFile } from '@/services/templateSetService/templateSetService';

import styles from './TemplateCanvas.module.css';

/** The width a desktop page is laid out at on a phone, zoomed to the stage (mockup `PV_W`). */
const DESKTOP_WIDTH = 1100;

interface TemplateCanvasProps {
    /** The set, the id of its CMS branch. */
    setId: string;
    /** The revision whose templates are shown: the set's current one. */
    revisionId: string;
    /** The variant whose templates are shown; `null` for a set without one, which has none. */
    variant: string | null;
    /** On a phone: shows the set's panel instead of the canvas; without it there is no panel button. */
    onShowPanel?: () => void;
}

/**
 * The canvas of a set (mockup `renderPreview`, `renderOverview`): a tab per template above it, and on it the overview
 * of all templates, where the set opens, or one template. In a template, floating on the canvas: "All templates" (also
 * Esc), its name with its position, and the previous and next template (also ← →, wrapping around). Desktop/Mobile
 * floats top right; in the overview it opens the first template, as a width is shown on a template. Each template
 * shows its page file in the UI language, else its first language (`templateFile`). On a phone (≤ 640 px) it starts
 * at Mobile, which fills the stage, and Desktop lays the page out 1100 px wide, zoomed to the stage (mockup
 * `fitPreview`); "All templates" is only its icon, and the navigation sits in one row on top. A link in a template
 * opens the template it leads to (`linkedTemplate`), at the place its `#fragment` names; any other link does nothing.
 */
export function TemplateCanvas({ setId, revisionId, variant, onShowPanel }: TemplateCanvasProps) {
    const { t, i18n } = useTranslation();
    const { data: templates = [], isSuccess } = useSetTemplates(setId, revisionId, variant);
    // The open template's key; `null`: the overview.
    const [openKey, setKey] = useState<string | null>(null);
    // The place in the open template the link that led to it names; none when it was opened another way.
    const [anchor, setAnchor] = useState<PageAnchor | null>(null);
    const setOpenKey = useCallback((key: string | null, hash = '') => {
        setKey(key);
        setAnchor(hash ? { hash } : null);
    }, []);
    const isPhone = useIsPhone();
    const [isMobile, setIsMobile] = useState(isPhone);
    // On a phone: the zoom that fits a desktop page into the stage, measured whenever the stage changes size.
    const stageRef = useRef<HTMLDivElement>(null);
    const [pageZoom, setPageZoom] = useState(1);
    const index = templates.findIndex((template) => template.key === openKey);
    const open = templates[index];

    function step(by: number) {
        const next = templates[(index + by + templates.length) % templates.length];

        if (next) {
            setOpenKey(next.key);
        }
    }

    function followLink(href: string) {
        const linked = open && linkedTemplate(templates, templateFile(open, i18n.language), href);

        if (linked) {
            setOpenKey(linked.key, /#.+$/s.exec(href.trim())?.[0]);
        }
    }

    function showWidth(mobile: boolean) {
        setIsMobile(mobile);
        setKey((key) => key ?? templates[0]?.key ?? null);
    }

    useEffect(() => {
        const stage = stageRef.current;

        if (!isPhone || !stage) {
            return;
        }

        const observer = new ResizeObserver(() => {
            const style = getComputedStyle(stage);
            const width = stage.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);

            setPageZoom(Math.min(1, width / DESKTOP_WIDTH));
        });

        observer.observe(stage);

        return () => observer.disconnect();
    }, [isPhone]);

    const stageStyle: CSSProperties & Record<'--page-zoom', number> = { '--page-zoom': pageZoom };

    // Esc → the overview, ← → the previous or next template, while one is open. Not while typing, with a modifier or
    // while a dialog or menu is open, nor in the set's panel (`aside`) or on a splitter, whose arrows resize; the arrows
    // not in the tabs either, which move the focus with them.
    useEffect(() => {
        if (!open) {
            return;
        }

        function handleKeyDown(event: KeyboardEvent) {
            const target = event.target instanceof Element ? event.target : null;

            if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey
                || target?.closest('input, textarea, select, [contenteditable="true"], aside, [role="separator"]')
                || document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) {
                return;
            }

            if (event.key === 'Escape') {
                setOpenKey(null);
            } else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && templates.length > 1 && !target?.closest('[role="tablist"]')) {
                event.preventDefault();
                const next = templates[(index + (event.key === 'ArrowLeft' ? -1 : 1) + templates.length) % templates.length];

                setOpenKey(next?.key ?? null);
            }
        }

        document.addEventListener('keydown', handleKeyDown);

        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [open, index, templates, setOpenKey]);

    return (
        <div className={styles.canvas}>
            <div className={styles.bar}>
                {isPhone && onShowPanel && (
                    <Button variant="ghost" size="icon" aria-label={t('studio.set.showPanel')} title={t('studio.set.showPanel')} onClick={onShowPanel}>
                        <PanelLeftOpenIcon size={20} />
                    </Button>
                )}
                <Tabs value={open?.key ?? null} onValueChange={(key) => setOpenKey(String(key))}>
                    <TabsList aria-label={t('studio.canvas.templates')}>
                        {templates.map((template) => (
                            <TabsTrigger key={template.key} value={template.key}>{template.key}</TabsTrigger>
                        ))}
                    </TabsList>
                </Tabs>
            </div>

            <div ref={stageRef} className={styles.stage} data-view={open ? 'template' : 'overview'} style={stageStyle}>
                {isSuccess && templates.length === 0 && <p className={styles.empty}>{t('studio.canvas.empty')}</p>}

                {!open && templates.length > 0 && (
                    <div className={styles.grid}>
                        {templates.map((template) => {
                            const path = templateFile(template, i18n.language);

                            return (
                                // A click anywhere on the card opens the template; keyboard and screen readers use its button.
                                <div key={template.key} className={styles.card} onClick={() => setOpenKey(template.key)}>
                                    <div className={styles.label}>
                                        <span className={styles.cardName}>{template.key}</span>
                                        <span className={styles.file}>{path.split('/').pop()}</span>
                                        <span className={styles.spacer} />
                                        <Button
                                            variant="secondary"
                                            size="sm"
                                            aria-label={t('studio.canvas.open', { name: template.key })}
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                setOpenKey(template.key);
                                            }}
                                        >
                                            <Maximize2Icon size={14} />
                                            {t('studio.canvas.openShort')}
                                        </Button>
                                    </div>
                                    <div className={styles.thumb}>
                                        <TemplateFrame setId={setId} name={template.key} path={path} variant="thumbnail" />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {open && (
                    <>
                        <span className={styles.back}>
                            <Button variant="secondary" size="sm" aria-label={t('studio.canvas.allTemplates')} title={t('studio.canvas.allTemplatesTitle')} onClick={() => setOpenKey(null)}>
                                <LayoutGridIcon size={14} />
                                <span className={styles.backLabel}>{t('studio.canvas.allTemplates')}</span>
                            </Button>
                        </span>
                        <div className={styles.current}>
                            <FileTextIcon size={16} className={styles.currentIcon} aria-hidden="true" />
                            {open.key}
                            <span className={styles.position}>{index + 1}/{templates.length}</span>
                        </div>
                        {templates.length > 1 && (
                            <>
                                <span className={`${styles.arrow} ${styles.previous}`}>
                                    <Button variant="secondary" size={isPhone ? 'icon-lg' : 'icon'} aria-label={t('studio.canvas.previous')} title={t('studio.canvas.previous')} onClick={() => step(-1)}>
                                        <ChevronLeftIcon size={16} />
                                    </Button>
                                </span>
                                <span className={`${styles.arrow} ${styles.next}`}>
                                    <Button variant="secondary" size={isPhone ? 'icon-lg' : 'icon'} aria-label={t('studio.canvas.next')} title={t('studio.canvas.next')} onClick={() => step(1)}>
                                        <ChevronRightIcon size={16} />
                                    </Button>
                                </span>
                            </>
                        )}
                        <TemplateFrame key={open.key} setId={setId} name={open.key} path={templateFile(open, i18n.language)} isMobile={isMobile} onLink={followLink} anchor={anchor} />
                    </>
                )}

                {templates.length > 0 && (
                    <div className={styles.widths}>
                        <Button variant="ghost" size="icon" aria-label={t('studio.canvas.desktop')} title={t('studio.canvas.desktop')} aria-pressed={!isMobile} onClick={() => showWidth(false)}>
                            <MonitorIcon size={16} />
                        </Button>
                        <Button variant="ghost" size="icon" aria-label={t('studio.canvas.mobile')} title={t('studio.canvas.mobile')} aria-pressed={isMobile} onClick={() => showWidth(true)}>
                            <SmartphoneIcon size={16} />
                        </Button>
                    </div>
                )}
            </div>
        </div>
    );
}
