import { type ShouldBlockFn, useBlocker } from '@tanstack/react-router';
import { ArrowLeftIcon, ArrowUpIcon, ChevronLeftIcon, ChevronRightIcon, CircleCheckIcon, FileTextIcon, GitMergeIcon, LayoutGridIcon, LoaderCircleIcon, Maximize2Icon, MonitorIcon, PanelLeftOpenIcon, PencilIcon, SaveIcon, SmartphoneIcon, XIcon } from 'lucide-react';
import { type CSSProperties, type PointerEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@shared/components/ui/tabs';
import { useToast } from '@shared/components/ui/use-toast';
import { errorMessageKey } from '@shared/helper/errorMapper/errorMapper';
import { CmsBranchMergeConflictError } from '@shared/services/cmsApiService/cmsApiService';

import { CheckResultDialog } from '@/components/CheckResultDialog/CheckResultDialog';
import { LeaveSetDialog } from '@/components/LeaveSetDialog/LeaveSetDialog';
import { SavingOverlay } from '@/components/SavingOverlay/SavingOverlay';
import { TagTypeChoice } from '@/components/TagTypeChoice/TagTypeChoice';
import { TagTypeTools } from '@/components/TagTypeTools/TagTypeTools';
import { type PageAnchor, TemplateFrame } from '@/components/TemplateFrame/TemplateFrame';
import type { FrameCommandName, FrameKey, FrameRect, FrameSelection } from '@/helper/frameEditing/frameEditing';
import { differsOnlySamples } from '@/helper/tagTypeSettings/tagTypeSettings';
import { expandEverywhere, tagTypesOn } from '@/helper/tagTypeStructure/tagTypeStructure';
import { useIsPhone } from '@/hooks/useIsPhone';
import { useTagTypeActions } from '@/hooks/useTagTypeActions';
import { useCloseTagTypeSettings } from '@/hooks/useTagTypeSettings';
import { useCheckTemplateSet, useDecomposition, usePublishTemplateSet, useSavedPageTypes, useSaveTemplateSet, useSavingTemplateSet, useSetTemplates, useTemplateSet } from '@/hooks/useTemplateSetQueries';
import { ContentRepositoryRepairError, linkedTemplate, templateFile, TemplateSetBuildError, TemplateSetChangedError, TemplateSetCheckError, type TemplateSetCheckResult, TemplateSetConflictError, TemplateSetSaveError } from '@/services/templateSetService/templateSetService';
import { useDecomposeStore } from '@/store/useDecomposeStore';
import { useEditingStore } from '@/store/useEditingStore';
import { selectIsDirty, selectNeedsBuild, useTagTypeStore } from '@/store/useTagTypeStore';

import styles from './TemplateCanvas.module.css';

/** The width a desktop page is laid out at on a phone, zoomed to the stage (mockup `PV_W`). */
const DESKTOP_WIDTH = 1100;

/** The selection bar's height (`.selection`: 36 px, with its padding and border 44 px) and its distance from the selection and the frame's edges, in px. */
const BAR_HEIGHT = 44;
const BAR_GAP = 8;

/** How far the mouse moves before a press on the stage becomes a drag frame, in px (as in the frame). */
const DRAG_START = 5;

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
 *
 * Editing mode (mockup "Decompose by hand", `hRenderSeg`, `hRenderSelBar`): on when a template opens, as every set is
 * imported; the pencil beside Desktop/Mobile turns it off, which clears the selection, and on again. While editing,
 * the page's elements are selected instead of used (`startFrameEditing`), and a bar floats over the selection: how
 * many are selected, "Select parent" (when there is one) and "Clear". `A` selects all, Esc clears the selection
 * before it goes to the overview, and a click on the stage beside the page clears it too. Esc and ← → also work with
 * the focus in the page. A drag that starts on the stage beside the page (mockup: the marquee on `#stage`) draws a
 * frame over the stage and adds every element of the page lying completely inside it (`area`); one that starts in the
 * page is the frame's own. On a phone, where a desktop page is zoomed to the stage, the bar keeps its size. The editing state is shared with the set's panel, whose layers tree shows the page's elements
 * (`useEditingStore`); it is reset when the canvas goes.
 *
 * In the overview each card names how many tag types have a place on its template
 * (`tagTypesOn`; none while there are none) and has a dot while one of them is not confirmed yet (mockup
 * `renderOverview`).
 *
 * Tag types (mockup "Decompose by hand", `useTagTypeActions`): the revision's tag types are loaded from its
 * `decomposition.json` (`useDecomposition`, `useTagTypeStore`, reset when the canvas goes), once the templates are
 * known, a tag type on every page with a place per template (`expandEverywhere`), and drawn on the page
 * (`groups`), with the areas built like one as look-alikes to link with a click; a click on a tag type's label opens its
 * settings. The selection bar offers what can be
 * done with the selection (`TagTypeTools`), and offers a choice in its place when there is one (`TagTypeChoice`). Keys,
 * also from the page: G groups, Shift+G dissolves, L links, Del or Backspace takes out; Esc cancels a choice first.
 * Another template or leaving editing mode closes the tag type settings the panel shows (`useCloseTagTypeSettings`).
 *
 * While the panel shows a tag type's settings and it has a place on the open template, the page shows that place
 * (mockup construct view `hInCv`, `actions.focus`): the rest of the page under a dark layer, a pin for each part, a
 * click on one opens it in the settings. The floating navigation becomes "← <template>" (back to the template: closes
 * the settings, a draft is discarded) and the tag type with its colour and, with more than one, its number of places;
 * no arrows, no selection bar, no drag frame. Esc, also from the page, and a click beside the place close it too; no
 * other key does anything.
 */
export function TemplateCanvas({ setId, revisionId, variant, onShowPanel }: TemplateCanvasProps) {
    const { t, i18n } = useTranslation();
    const { data: templates = [], isSuccess } = useSetTemplates(setId, revisionId, variant);
    const { data: set } = useTemplateSet(setId);
    const { data: savedPageTypes, isFetched: isSavedKnown } = useSavedPageTypes(setId, revisionId);
    const saveSet = useSaveTemplateSet();
    // The save under way, whose overlay locks the canvas; `useSavingTemplateSet` also knows one started before the page was left.
    const saving = useSavingTemplateSet(setId);
    const isSaving = saving !== undefined;
    const checkSet = useCheckTemplateSet();
    const publishSet = usePublishTemplateSet();
    // The flow is save, check, publish (`10-design-studio.md` §2.1): publishing needs a passed check, and a publish uses it up.
    const isChecked = checkSet.data?.passed === true;
    // A refused check, shown in a dialog until it is closed or its warnings are acknowledged; kept here, as checking
    // again clears the mutation's data.
    const [refusal, setRefusal] = useState<Extract<TemplateSetCheckResult, { passed: false }> | null>(null);
    const toast = useToast();
    // Saved once: the Studio's first save is done; later saves are the tag types' (`useSaveTemplateSet`).
    const isSaved = (savedPageTypes?.length ?? 0) > 0;
    // The tag types changed since loaded or saved, and the revision they were loaded from or last saved to.
    const isDirty = useTagTypeStore(selectIsDirty);
    const tagTypeRevision = useTagTypeStore((state) => state.revisionId);
    // Saved, but not built by GenAIx (its build failed, or it only proposed the tag types): "Save" has GenAIx build them.
    const needsBuild = useTagTypeStore(selectNeedsBuild);
    const setNeedsBuild = useTagTypeStore((state) => state.setNeedsBuild);
    // GenAIx decomposes the set (`useDecompose`), or what it proposed is still appearing.
    const decomposing = useDecomposeStore((state) => state.phase);
    // Nothing can be edited, saved, checked or published meanwhile: the new revision replaces the tag types worked on.
    const isLocked = isSaving || decomposing !== 'idle';
    // The page type's CMS template once the set is saved: the canvas then shows the CMS's rendering of it (decided
    // 2026-12-17), until then the imported page. Pages are shown only once it is known whether the set is saved.
    const cmsTemplate = (key: string) => savedPageTypes?.find((entry) => entry.pageType === key);
    // The open template's key; `null`: the overview.
    const [openKey, setKey] = useState<string | null>(null);
    // The place in the open template the link that led to it names; none when it was opened another way.
    const [anchor, setAnchor] = useState<PageAnchor | null>(null);
    const isEditing = useEditingStore((state) => state.isEditing);
    // As the open template's frame reports it.
    const selection = useEditingStore((state) => state.selection);
    const command = useEditingStore((state) => state.command);
    const setEditing = useEditingStore((state) => state.setEditing);
    const openTemplate = useEditingStore((state) => state.openTemplate);
    const setElements = useEditingStore((state) => state.setElements);
    const setSelection = useEditingStore((state) => state.setSelection);
    const setHovered = useEditingStore((state) => state.setHovered);
    const setCommand = useEditingStore((state) => state.send);
    const reset = useEditingStore((state) => state.reset);
    const actions = useTagTypeActions();
    // The tag type whose place the page shows (`actions.focus`).
    const focused = actions.focused;
    const hasSelection = isEditing && !focused && (selection?.count ?? 0) > 0;
    const { data: decomposition } = useDecomposition(setId, revisionId, variant);
    const loadTagTypes = useTagTypeStore((state) => state.load);
    const resetTagTypes = useTagTypeStore((state) => state.reset);
    const tagTypes = useTagTypeStore((state) => state.tagTypes);
    const closeTagTypeSettings = useCloseTagTypeSettings();
    // Another template closes the open tag type's settings (a draft is discarded).
    const setOpenKey = useCallback((key: string | null, hash = '') => {
        if (key !== useEditingStore.getState().templateKey) {
            closeTagTypeSettings();
        }

        setKey(key);
        setAnchor(hash ? { hash } : null);
    }, [closeTagTypeSettings]);
    const isPhone = useIsPhone();
    const [isMobile, setIsMobile] = useState(isPhone);
    // On a phone: the zoom that fits a desktop page into the stage, measured whenever the stage changes size.
    const stageRef = useRef<HTMLDivElement>(null);
    const [pageZoom, setPageZoom] = useState(1);
    const index = templates.findIndex((template) => template.key === openKey);
    const open = templates[index];
    const shownKey = open?.key ?? null;

    // Another template, or the overview: what the frame reported is gone with its page. Before the new one is painted,
    // so the old selection's bar does not show on it.
    useLayoutEffect(() => {
        openTemplate(shownKey);
    }, [shownKey, openTemplate]);

    useEffect(() => reset, [reset]);

    // Once the templates are known too: a tag type on every page gets a place per template (a template's key is its page type).
    useEffect(() => {
        if (decomposition && isSuccess) {
            loadTagTypes(setId, revisionId, expandEverywhere(decomposition.tag_types, templates.map((template) => template.key)));
        }
    }, [decomposition, isSuccess, templates, setId, revisionId, loadTagTypes]);

    useEffect(() => resetTagTypes, [resetTagTypes]);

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

    function send(name: FrameCommandName) {
        setCommand({ name });
    }

    function toggleEditing() {
        closeTagTypeSettings();
        setEditing(!isEditing);
    }

    // A tag type key (G, Shift+G, L, Del), from the page or the Studio, with a selection; `false` for any other key.
    function handleTagTypeKey(key: string) {
        if (!hasSelection || actions.choice) {
            return false;
        }

        if (key === 'g') {
            actions.groupSelection();
        } else if (key === 'G') {
            actions.dissolveSelection();
        } else if (key === 'l' || key === 'L') {
            actions.linkSelection();
        } else if (key === 'Delete' || key === 'Backspace') {
            actions.takeOutSelection();
        } else {
            return false;
        }

        return true;
    }

    // The one "Save" (decided with ioflair 2026-12-21; `useSaveTemplateSet`): the changed tag types as a new revision,
    // the Studio's first save of the set into the CMS with the repair of the content repository, and GenAIx's build of
    // the tag types in the branch, each where needed; an overlay locks the canvas until all are done
    // (`SavingOverlay`). Then the canvas shows the CMS's rendering of the templates. Also Ctrl+S (⌘S), see below.
    const needsSave = !isSaved || isDirty || needsBuild;
    const canSave = Boolean(set && savedPageTypes && needsSave && !isLocked);
    // The flow's buttons (decided 2026-12-22): one that cannot be clicked is not shown; one that is running stays, turning
    // its icon. They take turns, so one is shown at a time, always as the primary button. Whatever is not saved, or not
    // built, is saved before it is checked; nothing while a save, GenAIx's build included, is still running.
    const canCheck = Boolean(set && isSaved && !needsSave && !isChecked && !isLocked && !publishSet.isPending);
    const canPublish = Boolean(set && isSaved && !needsSave && isChecked && !isLocked);
    // While a save runs, the overlay covers the bar, so no button of the flow is shown.
    const showCheck = canCheck || checkSet.isPending;
    const showPublish = canPublish || publishSet.isPending;

    // Leaving the set (another page, back, a reload, closing the tab) asks first while tag types are unsaved or the
    // Studio still sends, which leaving would cut off (`LeaveSetDialog`, decided 2026-12-22); a reload or closing the
    // tab gets only the browser's own question. Once GenAIx has taken a save, nothing holds the user any more.
    const isSending = saveSet.isSending || publishSet.isPending;
    const leaveHolds = useRef({ isDirty, isSending });

    useEffect(() => {
        leaveHolds.current = { isDirty, isSending };
    });

    const holdsLeaving = useCallback(() => leaveHolds.current.isDirty || leaveHolds.current.isSending, []);
    // Only leaving the set's page: its own tabs and widths are no navigation.
    const shouldBlockLeaving = useCallback<ShouldBlockFn>(({ current, next }) => current.pathname !== next.pathname && holdsLeaving(), [holdsLeaving]);
    const leaving = useBlocker({ shouldBlockFn: shouldBlockLeaving, enableBeforeUnload: holdsLeaving, withResolver: true });

    // Goes on once nothing holds the user any more: the changes are saved and sent, or discarded.
    useEffect(() => {
        if (leaving.status === 'blocked' && !isDirty && !isSending) {
            leaving.proceed();
        }
    }, [leaving, isDirty, isSending]);

    function save() {
        if (!set || !canSave) {
            return;
        }

        const { tagTypes: current, savedTagTypes } = useTagTypeStore.getState();
        const isFirstSave = !isSaved;
        // GenAIx builds changed tag types, those it has not built yet, and those a set has before its first save; not
        // a change of samples only, which only the preview shows (decided 2026-12-22).
        const build = (isDirty && !differsOnlySamples(savedTagTypes, current)) || needsBuild || (isFirstSave && current.length > 0);

        // An "Undo" still open would change the tag types while they are locked.
        toast.close();
        saveSet.mutate({ set: { ...set, currentRevision: tagTypeRevision ?? revisionId }, tagTypes: isDirty ? current : null, isFirstSave, build }, {
            onSuccess: ({ saved, repairError, buildError, missing = [] }) => {
                // What was checked has changed.
                checkSet.reset();

                if (build) {
                    setNeedsBuild(Boolean(buildError));
                }

                toast.add({
                    title: saved ? t('studio.save.done', { count: saved.length }) : t('studio.save.savedTitle'),
                    description: [saved && !repairError ? t('studio.save.repaired') : '', build && !buildError && missing.length === 0 ? t('studio.save.built') : ''].filter(Boolean).join(' ') || undefined,
                    type: 'success',
                });

                if (repairError) {
                    console.warn('Design Studio: the content repository could not be repaired after the save.', repairError);
                    toast.add({ title: t('studio.save.repairFailed'), description: repairProblem(repairError), type: 'error' });
                }

                if (buildError) {
                    console.warn('Design Studio: GenAIx did not build the saved template set.', buildError);
                    toast.add({ title: t('studio.save.buildFailed'), description: buildProblem(buildError), type: 'error' });
                }

                if (missing.length > 0) {
                    toast.add({ title: t('studio.save.notInTemplates'), description: missing.join(', '), type: 'error' });
                }
            },
            onError: (error) => toast.add({
                title: t('studio.save.failed'),
                description: error instanceof TemplateSetConflictError
                    ? t(error.revisionId === null ? 'studio.save.conflict' : 'studio.save.conflictWritten', { revision: error.revisionId })
                    : t(error instanceof TemplateSetChangedError ? 'studio.save.conflict' : error instanceof TemplateSetSaveError ? `studio.save.problems.${error.problem}` : errorMessageKey(error)),
                type: 'error',
            }),
        });
    }

    // The check before publishing (GenAIx's checks, `checkTemplateSet`); the button spins until it is done. A refusal
    // opens the dialog with the failing checks; `acknowledge` checks again with the warnings acknowledged.
    function check(acknowledge?: string[]) {
        if (!set) {
            return;
        }

        checkSet.mutate({ set, acknowledge }, {
            onSuccess: (result) => {
                setRefusal(result.passed ? null : result);

                if (result.passed) {
                    toast.add({ title: t('studio.check.done'), description: t('studio.check.doneHint'), type: 'success' });
                } else if (result.checks.length === 0) {
                    // Refused without naming a check, so the dialog has nothing to show.
                    toast.add({ title: t('studio.check.refused.title'), type: 'error' });
                }
            },
            onError: (error) => {
                console.warn('Design Studio: the template set could not be checked.', error);
                setRefusal(null);
                toast.add({
                    title: t('studio.check.failed'),
                    description: t(error instanceof TemplateSetCheckError ? `studio.check.problems.${error.problem}` : errorMessageKey(error)),
                    type: 'error',
                });
            },
        });
    }

    // Publishes the set (the Studio's task, agreed with ioflair 2026-12-21): merges its branch into the default branch, so
    // that its templates are in the CMS, then repairs the content repository; the button spins until both are done. Conflicts are listed in the toast.
    // Once merged, the set must be checked again before the next publish.
    function publish() {
        if (!set) {
            return;
        }

        publishSet.mutate(set, {
            onSuccess: ({ repairError }) => {
                checkSet.reset();
                toast.add({ title: t('studio.publish.done'), description: repairError ? undefined : t('studio.save.repaired'), type: 'success' });

                if (repairError) {
                    console.warn('Design Studio: the content repository could not be repaired after the merge.', repairError);
                    toast.add({ title: t('studio.publish.repairFailed'), description: repairProblem(repairError), type: 'error' });
                }
            },
            onError: (error) => {
                console.warn('Design Studio: the branch could not be merged.', error);
                toast.add({
                    title: t('studio.publish.failed'),
                    description: error instanceof CmsBranchMergeConflictError
                        ? t('studio.publish.conflicts', { conflicts: error.conflicts.map((conflict) => `${conflict.type ?? '?'} ${conflict.keyword ?? conflict.id ?? ''} (${conflict.reason ?? '?'})`).join(', ') })
                        : t(errorMessageKey(error)),
                    type: 'error',
                });
            },
        });
    }

    // What went wrong with the repair: the start of the check's log, what is missing, or the request's error.
    function repairProblem(error: unknown): string {
        if (error instanceof ContentRepositoryRepairError) {
            return error.result.length > REPAIR_RESULT_MAX_LENGTH ? `${error.result.slice(0, REPAIR_RESULT_MAX_LENGTH)}…` : error.result || t('studio.save.repairNoResult');
        }

        return t(error instanceof TemplateSetSaveError ? `studio.save.problems.${error.problem}` : errorMessageKey(error));
    }

    // Why GenAIx did not build a saved set: its own reason, else how its run ended; a set without a node or design plan
    // has no design session (`TemplateSetCheckError`).
    function buildProblem(error: unknown): string {
        if (error instanceof TemplateSetBuildError) {
            return error.problem?.detail ?? t(`studio.save.buildEnded.${error.status === 'cancelled' || error.status === 'waiting_for_input' ? error.status : 'failed'}`);
        }

        return t(error instanceof TemplateSetCheckError ? `studio.check.problems.${error.problem}` : errorMessageKey(error));
    }

    // Ctrl+S (⌘S on a Mac) saves, wherever the focus is in the Studio, and never opens the browser's "Save page"; it
    // does nothing while the set cannot be saved. A key pressed in a template's frame stays in the frame.
    const saveRef = useRef(save);

    useEffect(() => {
        saveRef.current = save;
    });

    useEffect(() => {
        function handleSaveKey(event: KeyboardEvent) {
            if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') {
                event.preventDefault();
                // The settings' fields take their value over once left: before the save, as the panel is locked during it.
                flushSync(() => {
                    if (document.activeElement instanceof HTMLInputElement) {
                        document.activeElement.blur();
                    }
                });
                saveRef.current();
            }
        }

        document.addEventListener('keydown', handleSaveKey);

        return () => document.removeEventListener('keydown', handleSaveKey);
    }, []);

    // A key the page passed on, as its frame has the focus.
    function handleFrameKey(key: FrameKey) {
        if (isLocked) {
            return;
        }

        if (focused) {
            if (key === 'Escape') {
                closeTagTypeSettings();
            }

            return;
        }

        if (handleTagTypeKey(key)) {
            return;
        }

        if (key === 'Escape' && actions.choice) {
            actions.cancelChoice();
        } else if (key === 'Escape') {
            setOpenKey(null);
        } else if ((key === 'ArrowLeft' || key === 'ArrowRight') && templates.length > 1) {
            step(key === 'ArrowLeft' ? -1 : 1);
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
    // The page's zoom on the stage: a desktop page on a phone (TemplateFrame.module.css); else none.
    const shownZoom = isPhone && !isMobile ? pageZoom : 1;

    // A drag frame begun on the stage beside the page: where it started, and where it is, in the window's coordinates.
    const dragRef = useRef<{ x: number; y: number; rect: FrameRect | null } | null>(null);
    // The frame drawn over the stage, in the stage's coordinates.
    const [marquee, setMarquee] = useState<FrameRect | null>(null);
    // The click that ends a drag, which would clear the selection otherwise.
    const isDragClickRef = useRef(false);

    function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
        const target = event.target instanceof Element ? event.target : null;

        if (!open || !isEditing || focused || event.button !== 0 || event.pointerType !== 'mouse'
            || target?.closest('button, a, input, [role="toolbar"], [role="tablist"]')) {
            return;
        }

        // No text selection on the stage.
        event.preventDefault();
        dragRef.current = { x: event.clientX, y: event.clientY, rect: null };
        // So that the drag keeps coming here over the page's frame, as the splitter's does.
        event.currentTarget.setPointerCapture(event.pointerId);
    }

    function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
        const drag = dragRef.current;
        const stage = stageRef.current;

        if (!drag || !stage || (!drag.rect && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_START)) {
            return;
        }

        // Within the stage, as the mockup keeps it within the preview.
        const box = stage.getBoundingClientRect();
        const clampX = (value: number) => Math.max(box.left, Math.min(box.right, value));
        const clampY = (value: number) => Math.max(box.top, Math.min(box.bottom, value));
        const left = clampX(Math.min(drag.x, event.clientX));
        const top = clampY(Math.min(drag.y, event.clientY));

        drag.rect = { left, top, width: clampX(Math.max(drag.x, event.clientX)) - left, height: clampY(Math.max(drag.y, event.clientY)) - top };
        setMarquee({ left: left - box.left + stage.scrollLeft, top: top - box.top + stage.scrollTop, width: drag.rect.width, height: drag.rect.height });
    }

    // The frame, as fractions of the page's frame (whatever its zoom), clamped to it; nothing when it misses the page.
    function handlePointerUp() {
        const rect = dragRef.current?.rect;
        const box = stageRef.current?.querySelector('iframe')?.getBoundingClientRect();

        dragRef.current = null;
        setMarquee(null);

        if (!rect) {
            return;
        }

        isDragClickRef.current = true;
        setTimeout(() => {
            isDragClickRef.current = false;
        });

        if (!box || box.width <= 0 || box.height <= 0) {
            return;
        }

        const fraction = (value: number) => Math.max(0, Math.min(1, value));
        const left = fraction((rect.left - box.left) / box.width);
        const top = fraction((rect.top - box.top) / box.height);
        const right = fraction((rect.left + rect.width - box.left) / box.width);
        const bottom = fraction((rect.top + rect.height - box.top) / box.height);

        if (right > left && bottom > top) {
            setCommand({ name: 'area', area: { left, top, width: right - left, height: bottom - top } });
        }
    }

    function cancelDrag() {
        dragRef.current = null;
        setMarquee(null);
    }

    // Esc → the overview, ← → the previous or next template, while one is open. Not while typing, with a modifier or
    // while a dialog or menu is open (a toast, which Base UI makes a dialog too, does not count), nor in the set's panel
    // (`aside`) or on a splitter, whose arrows resize; the arrows
    // not in the tabs either, which move the focus with them. The tag type keys work in the panel too, which has no use
    // for them and keeps the focus when the page is clicked. A layout effect, so the listener knows a cleared selection
    // as soon as the bar is gone: Esc right after it goes to the overview.
    useLayoutEffect(() => {
        if (!open) {
            return;
        }

        function handleKeyDown(event: KeyboardEvent) {
            const target = event.target instanceof Element ? event.target : null;

            // `inert` keeps the focus out of the canvas, but not a key from this listener.
            if (isLocked || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey
                || target?.closest('input, textarea, select, [contenteditable="true"]')
                || document.querySelector('[role="dialog"]:not([data-slot="toast"]), [role="alertdialog"]:not([data-slot="toast"]), [role="menu"]')) {
                return;
            }

            if (focused) {
                if (event.key === 'Escape') {
                    closeTagTypeSettings();
                }

                return;
            }

            if (isEditing && handleTagTypeKey(event.key)) {
                event.preventDefault();
            } else if (target?.closest('aside, [role="separator"]')) {
                return;
            } else if (event.key === 'Escape' && actions.choice) {
                actions.cancelChoice();
            } else if (event.key === 'Escape' && hasSelection) {
                setCommand({ name: 'clear' });
            } else if (event.key === 'Escape') {
                setOpenKey(null);
            } else if (isEditing && (event.key === 'a' || event.key === 'A')) {
                event.preventDefault();
                setCommand({ name: 'all' });
            } else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && templates.length > 1 && !target?.closest('[role="tablist"]')) {
                event.preventDefault();
                const next = templates[(index + (event.key === 'ArrowLeft' ? -1 : 1) + templates.length) % templates.length];

                setOpenKey(next?.key ?? null);
            }
        }

        document.addEventListener('keydown', handleKeyDown);

        return () => document.removeEventListener('keydown', handleKeyDown);
        // `handleTagTypeKey` and `actions` change with the selection and the tag types, as `hasSelection` does.
        // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
    }, [open, index, templates, setOpenKey, hasSelection, isEditing, setCommand, actions, focused, closeTagTypeSettings, isLocked]);

    // Editing, Desktop and Mobile: in the floating title of an open template on a desktop (decided 2026-12-22), else
    // floating on their own, top right (on a phone bottom right), also while a tag type's settings replace the title.
    const viewsInTitle = Boolean(open) && !focused && !isPhone;
    const viewButtons = (
        <>
            {open && (
                <Button variant="ghost" size="icon" aria-label={t('studio.canvas.editOn')} title={t(isEditing ? 'studio.canvas.editOff' : 'studio.canvas.editOn')} aria-pressed={isEditing} onClick={toggleEditing}>
                    <PencilIcon size={16} />
                </Button>
            )}
            <Button variant="ghost" size="icon" aria-label={t('studio.canvas.desktop')} title={t('studio.canvas.desktop')} aria-pressed={!isMobile} onClick={() => showWidth(false)}>
                <MonitorIcon size={16} />
            </Button>
            <Button variant="ghost" size="icon" aria-label={t('studio.canvas.mobile')} title={t('studio.canvas.mobile')} aria-pressed={isMobile} onClick={() => showWidth(true)}>
                <SmartphoneIcon size={16} />
            </Button>
        </>
    );

    return (
        <div className={styles.canvas}>
            <div className={styles.bar} inert={isLocked}>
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
                {/* Save sits with the templates, right (mockup `.pv-acts`, `#saveBtn`): icon and label, the icon alone on a phone. */}
                {templates.length > 0 && (
                    <div className={styles.actions}>
                        {showCheck && (
                            <Button
                                variant="primary"
                                size={isPhone ? 'icon-lg' : 'default'}
                                aria-label={isPhone ? t(checkSet.isPending ? 'studio.check.checking' : 'studio.check.action') : undefined}
                                title={t('studio.check.actionTitle')}
                                aria-busy={checkSet.isPending}
                                disabled={checkSet.isPending}
                                onClick={() => check()}
                            >
                                {checkSet.isPending ? <LoaderCircleIcon size={14} className={styles.spinner} /> : <CircleCheckIcon size={14} />}
                                {!isPhone && t(checkSet.isPending ? 'studio.check.checking' : 'studio.check.action')}
                            </Button>
                        )}
                        {showPublish && (
                            <Button
                                variant="primary"
                                size={isPhone ? 'icon-lg' : 'default'}
                                aria-label={isPhone ? t(publishSet.isPending ? 'studio.publish.publishing' : 'studio.publish.action') : undefined}
                                title={t('studio.publish.actionTitle')}
                                aria-busy={publishSet.isPending}
                                disabled={publishSet.isPending}
                                onClick={publish}
                            >
                                {publishSet.isPending ? <LoaderCircleIcon size={14} className={styles.spinner} /> : <GitMergeIcon size={14} />}
                                {!isPhone && t(publishSet.isPending ? 'studio.publish.publishing' : 'studio.publish.action')}
                            </Button>
                        )}
                        {canSave && (
                            <Button
                                variant="primary"
                                size={isPhone ? 'icon-lg' : 'default'}
                                aria-label={isPhone ? t('studio.save.action') : undefined}
                                title={t('studio.save.actionTitle')}
                                onClick={save}
                            >
                                <SaveIcon size={14} />
                                {!isPhone && t('studio.save.action')}
                            </Button>
                        )}
                    </div>
                )}
            </div>

            {/* Not while the proposed tag types appear, which are to be seen. */}
            {(saving || decomposing === 'running') && <SavingOverlay isBuilding={saving?.build ?? false} isDecomposing={decomposing === 'running'} />}

            {/* A click beside the page clears the selection (mockup: a click in the preview on no element), or closes the tag type's place. */}
            <div
                ref={stageRef}
                className={styles.stage}
                data-view={open ? 'template' : 'overview'}
                inert={isLocked}
                style={stageStyle}
                onClick={(event) => {
                    if (isDragClickRef.current) {
                        isDragClickRef.current = false;
                    } else if (event.target === event.currentTarget && focused) {
                        closeTagTypeSettings();
                    } else if (event.target === event.currentTarget && hasSelection) {
                        send('clear');
                    }
                }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={cancelDrag}
            >
                {isSuccess && templates.length === 0 && <p className={styles.empty}>{t('studio.canvas.empty')}</p>}

                {!open && templates.length > 0 && (
                    <div className={styles.grid}>
                        {templates.map((template) => {
                            const path = templateFile(template, i18n.language);
                            const placed = tagTypesOn(tagTypes, template.key);

                            return (
                                // A click anywhere on the card opens the template; keyboard and screen readers use its button.
                                <div key={template.key} className={styles.card} onClick={() => setOpenKey(template.key)}>
                                    <div className={styles.label}>
                                        <span className={styles.cardName}>{template.key}</span>
                                        <span className={styles.file}>{path.split('/').pop()}</span>
                                        <span className={styles.spacer} />
                                        {placed.length > 0 && <span className={styles.tagTypeCount}>{t('studio.canvas.tagTypeCount', { count: placed.length })}</span>}
                                        {placed.some((tagType) => !tagType.confirmed) && <span className={styles.review} role="img" aria-label={t('studio.canvas.review')} title={t('studio.canvas.review')} />}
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
                                        {isSavedKnown && <TemplateFrame setId={setId} name={template.key} path={path} cmsTemplate={cmsTemplate(template.key)} variant="thumbnail" />}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {open && focused && (
                    <>
                        <span className={styles.back}>
                            <Button variant="secondary" size="sm" aria-label={t('studio.canvas.backToTemplate', { name: open.key })} title={t('studio.canvas.backToTemplateTitle')} onClick={closeTagTypeSettings}>
                                <ArrowLeftIcon size={14} />
                                <span className={styles.backLabel}>{open.key}</span>
                            </Button>
                        </span>
                        <div className={styles.current}>
                            <span className={styles.swatch} data-kind={focused.tagType.kind === 'layout_only' ? 'static' : 'content'} aria-hidden="true" />
                            {focused.tagType.name}
                            {focused.tagType.spots.length > 1 && <span className={styles.position}>×{focused.tagType.spots.length}</span>}
                        </div>
                    </>
                )}

                {open && (
                    <>
                        {!focused && (
                            <>
                                <span className={styles.back}>
                                    <Button variant="secondary" size="sm" aria-label={t('studio.canvas.allTemplates')} title={t('studio.canvas.allTemplatesTitle')} onClick={() => setOpenKey(null)}>
                                        <LayoutGridIcon size={14} />
                                        <span className={styles.backLabel}>{t('studio.canvas.allTemplates')}</span>
                                    </Button>
                                </span>
                                <div className={viewsInTitle ? `${styles.current} ${styles.currentWithViews}` : styles.current}>
                                    <FileTextIcon size={16} className={styles.currentIcon} aria-hidden="true" />
                                    {open.key}
                                    <span className={styles.position}>{index + 1}/{templates.length}</span>
                                    {viewsInTitle && (
                                        <>
                                            <span className={styles.divider} aria-hidden="true" />
                                            {viewButtons}
                                        </>
                                    )}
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
                            </>
                        )}
                        {isSavedKnown && (
                            <TemplateFrame
                                key={open.key}
                                setId={setId}
                                name={open.key}
                                path={templateFile(open, i18n.language)}
                                cmsTemplate={cmsTemplate(open.key)}
                                isMobile={isMobile}
                                onLink={followLink}
                                anchor={anchor}
                                isEditing={isEditing}
                                onSelection={setSelection}
                                onKey={handleFrameKey}
                                onElements={setElements}
                                onHover={setHovered}
                                command={command}
                                groups={actions.groups}
                                onLookAlikeClick={actions.linkLookAlike}
                                onTagTypeClick={actions.openSettingsAt}
                                focus={actions.focus}
                                onPartClick={actions.openPart}
                                onPartHover={actions.hoverPart}
                                onFocusClose={closeTagTypeSettings}
                            >
                                {hasSelection && selection?.rect && actions.choice && (
                                    <TagTypeChoice actions={actions} style={selectionBarPlace(selection.rect, selection.viewport, shownZoom, true)} />
                                )}
                                {hasSelection && selection?.rect && !actions.choice && (
                                    <div role="toolbar" aria-label={t('studio.selection.count', { count: selection.count })} className={styles.selection} style={selectionBarPlace(selection.rect, selection.viewport, shownZoom)}>
                                        <span className={styles.selectionCount} aria-hidden="true">{selection.count}</span>
                                        <TagTypeTools actions={actions} />
                                        {selection.canSelectParent && (
                                            <Button variant="ghost" size="icon" aria-label={t('studio.selection.parent')} title={t('studio.selection.parent')} onClick={() => send('parent')}>
                                                <ArrowUpIcon size={16} />
                                            </Button>
                                        )}
                                        <Button variant="ghost" size="icon" aria-label={t('studio.selection.clear')} title={t('studio.selection.clear')} onClick={() => send('clear')}>
                                            <XIcon size={16} />
                                        </Button>
                                    </div>
                                )}
                            </TemplateFrame>
                        )}
                    </>
                )}

                {marquee && <div className={styles.marquee} style={marquee} />}

                {templates.length > 0 && !viewsInTitle && <div className={styles.widths}>{viewButtons}</div>}
            </div>
            <CheckResultDialog
                checks={refusal?.checks ?? []}
                acknowledgeable={refusal?.acknowledgeable ?? []}
                isPending={checkSet.isPending}
                onAcknowledge={() => check(refusal?.acknowledgeable)}
                onClose={() => setRefusal(null)}
            />
            <LeaveSetDialog
                isOpen={leaving.status === 'blocked' && (isDirty || isSending)}
                isSending={isSending}
                canSave={canSave}
                onSave={save}
                onDiscard={() => useTagTypeStore.getState().discard()}
                onCancel={() => leaving.reset?.()}
            />
        </div>
    );
}

// How much of the repair's log a toast shows; the console gets all of it.
const REPAIR_RESULT_MAX_LENGTH = 300;

// Where the selection bar floats in the frame (mockup `hPlaceSelBar`): above the selection, below it when there is no
// room above, inside the frame's edges; at the selection's left edge, or at its right edge when it lies in the right
// half. The bar sits on the page (`TemplateFrame`'s children), in the frame's coordinates. When the page is zoomed
// (`zoom`, a desktop page on a phone), the bar undoes the zoom to keep its size; its place then counts in the
// screen's pixels, so the selection and the frame are measured in them too. A choice (`isTall`, taller than the bar)
// above the selection grows upwards from the bar's lower edge.
function selectionBarPlace(frameRect: FrameSelection['rect'] & object, frameViewport: FrameSelection['viewport'], zoom: number, isTall = false): CSSProperties {
    const rect = { top: frameRect.top * zoom, left: frameRect.left * zoom, width: frameRect.width * zoom, height: frameRect.height * zoom };
    const viewport = { width: frameViewport.width * zoom, height: frameViewport.height * zoom };
    const keepInside = (value: number) => Math.max(BAR_GAP, Math.min(viewport.height - BAR_HEIGHT - BAR_GAP, value));
    const isAbove = rect.top >= BAR_HEIGHT + 2 * BAR_GAP;
    const top = keepInside(isAbove ? rect.top - BAR_GAP - BAR_HEIGHT : rect.top + rect.height + BAR_GAP);
    const vertical = isAbove && isTall ? { bottom: viewport.height - top - BAR_HEIGHT } : { top };
    const horizontal = rect.left + rect.width / 2 <= viewport.width / 2
        ? { left: Math.max(BAR_GAP, rect.left) }
        : { right: Math.max(BAR_GAP, viewport.width - rect.left - rect.width) };

    return zoom === 1 ? { ...vertical, ...horizontal } : { ...vertical, ...horizontal, zoom: 1 / zoom };
}
