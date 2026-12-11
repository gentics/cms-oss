import { useQueryClient } from '@tanstack/react-query';
import { SaveIcon, Undo2Icon } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';
import type { Plan, PlanStatus } from '@shared/services/apiService/genaix/types';

import { GuidelineEditor } from '@/components/GuidelineEditor/GuidelineEditor';
import { MissingGuidelineToken } from '@/components/MessageParts/RefToken';
import { guidelineName, guidelinePath, parseGuidelineSlug } from '@/helper/guidelines/guidelines';
import { cmsKeys, useCmsGuidelineText, useCmsPackageGuidelines, useSaveCmsGuideline } from '@/hooks/useCmsQueries';
import { useSessionNodeId } from '@/hooks/useSessionNodeId';
import { guidelineDraftKey, useGuidelineDraftStore } from '@/store/useGuidelineDraftStore';

import styles from './GuidelineColumn.module.css';

// Editable once the agent has written the file. While the plan is drafted, proposed or carried out, its
// run may still write it, and a proposal once accepted writes the plan's own text over any edit. A
// closed plan's file may be gone (a discarded create).
const EDITABLE: PlanStatus[] = ['done', 'released', 'published', 'review_requested'];

interface GuidelineColumnProps {
    sessionId: string;
    /** The plan that works on the guideline. */
    plan: Plan;
    /** The guideline's id, `<package>/<name>[.default]` (`planGuideline`). */
    slug: string;
}

/**
 * The right column of a session whose plan works on a guideline, in place of the page preview (ticket:
 * no preview, a plain text editor): the guideline's Markdown as the agent wrote it, for a Chief Content
 * Creator to read and edit (`GuidelineEditor`). Saving writes the file directly through the CMS
 * (`useSaveCmsGuideline`), not through the agent. The file is found by its slug among the guidelines
 * of the package the slug names (`useCmsPackageGuidelines`), not of the session's node: a session
 * started from the dashboard has no `context.node_id`: the UI sets none, and the contract has GenAIx
 * derive only folder, language and template (`SessionContext`).
 * One that is not there any more, or a slug that names no package, is named as removed or renamed.
 *
 * The text is read again whenever the plan moves on (its status, version or a finished item), as its
 * run may have written the file; changes not saved yet stay. The editor is read-only until the agent
 * has written it, and again while a revision is proposed or carried out (`EDITABLE`).
 *
 * Changes not saved yet are kept in `useGuidelineDraftStore`, so a change of session or of the plan
 * shown loses none: back at the guideline, they are there again. While the editor shows such changes,
 * the browser asks before the page is reloaded or closed (`beforeunload`).
 */
export function GuidelineColumn({ sessionId, plan, slug }: GuidelineColumnProps) {
    const { t } = useTranslation();
    const titleId = useId();
    const queryClient = useQueryClient();
    const nodeId = useSessionNodeId(sessionId);
    const packageName = parseGuidelineSlug(slug)?.package;
    const guidelines = useCmsPackageGuidelines(packageName);
    const guideline = guidelines.data?.find((candidate) => candidate.slug === slug);
    const text = useCmsGuidelineText(guideline);
    const save = useSaveCmsGuideline();
    // The user's text not saved yet, kept beyond this column (`useGuidelineDraftStore`).
    const draftKey = guideline && guidelineDraftKey(guideline.package, guidelinePath(guideline));
    const draft = useGuidelineDraftStore((state) => (draftKey ? state.drafts[draftKey] : undefined));
    const isEditable = EDITABLE.includes(plan.status) && text.data !== undefined && !save.isPending;
    const isChanged = draft !== undefined && draft !== text.data;
    // What the plan has done so far: when it changes, its run may have written the file.
    const progress = `${plan.status}:${plan.version}:${plan.items.filter(({ status }) => status === 'done').length}`;
    const seenProgress = useRef(progress);

    // Changes not saved yet: the browser asks before the page goes.
    useEffect(() => {
        if (!isChanged) {
            return;
        }

        const warn = (event: BeforeUnloadEvent) => event.preventDefault();

        window.addEventListener('beforeunload', warn);

        return () => window.removeEventListener('beforeunload', warn);
    }, [isChanged]);

    useEffect(() => {
        if (seenProgress.current === progress) {
            return;
        }

        seenProgress.current = progress;

        if (packageName !== undefined) {
            void queryClient.invalidateQueries({ queryKey: cmsKeys.packageGuidelines(packageName) });
        }

        // The node's guidelines too, which the plan card offers to add (`PlanGuidelines`).
        if (nodeId !== undefined) {
            void queryClient.invalidateQueries({ queryKey: cmsKeys.guidelines(nodeId) });
        }

        if (guideline) {
            void queryClient.invalidateQueries({ queryKey: cmsKeys.packageFile(guideline.package, guidelinePath(guideline)) });
        }
    }, [guideline, nodeId, packageName, progress, queryClient]);

    function setDraft(text: string | undefined) {
        if (draftKey) {
            useGuidelineDraftStore.getState().setDraft(draftKey, text);
        }
    }

    function body() {
        if (packageName === undefined || (guidelines.data && !guideline)) {
            return <p><MissingGuidelineToken name={guidelineName(slug)} /></p>;
        }

        if (text.isError || guidelines.isError) {
            return <p className={styles.empty}>{t('guidelineColumn.loadFailed')}</p>;
        }

        if (!guideline || text.data === undefined) {
            return <p className={styles.empty}>{t('guidelineColumn.loading')}</p>;
        }

        return (
            <GuidelineEditor
                fileName={guideline.fileName}
                value={draft ?? text.data}
                onChange={setDraft}
                disabled={!isEditable}
            />
        );
    }

    return (
        <section className={styles.column} aria-labelledby={titleId}>
            <header className={styles.head}>
                <h2 id={titleId} className={styles.title}>{guidelineName(slug)}</h2>
                <div className={styles.actions}>
                    <Button variant="ghost" size="sm" disabled={!isChanged || save.isPending} onClick={() => setDraft(undefined)}>
                        <Undo2Icon size={14} />
                        {t('guidelineColumn.revert')}
                    </Button>
                    <Button
                        variant="primary"
                        size="sm"
                        disabled={!isChanged || !isEditable || !guideline}
                        onClick={() => {
                            if (guideline && draft !== undefined) {
                                save.mutate({ guideline, text: draft });
                            }
                        }}
                    >
                        <SaveIcon size={14} />
                        {t('guidelineColumn.save')}
                    </Button>
                </div>
            </header>
            <div className={styles.body}>{body()}</div>
        </section>
    );
}
