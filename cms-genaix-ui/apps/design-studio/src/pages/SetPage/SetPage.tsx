import { Link, useParams } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SetPanel } from '@/components/SetPanel/SetPanel';
import { TemplateCanvas } from '@/components/TemplateCanvas/TemplateCanvas';
import { useTemplateSet } from '@/hooks/useTemplateSetQueries';
import { useDecomposeStore } from '@/store/useDecomposeStore';

import styles from './SetPage.module.css';

/**
 * A template set's working area (route `/sets/$setId`, below the Studio's topbar, `StudioLayout`): the canvas with the
 * templates of its current revision (`TemplateCanvas`; none for a set without a variant) beside the panel (`SetPanel`)
 * on its left. The set's name is only the area's accessible name. On a phone (≤ 640 px) one of them at a time, as the
 * Workspace's left column: the canvas, or the panel at full width, each with the button that switches to the other. A
 * set that does not exist gets a notice with a link back to all sets. Leaving it stops showing a decomposition by GenAIx.
 */
export function SetPage() {
    const { t } = useTranslation();
    const { setId } = useParams({ from: '/sets/$setId' });
    const { data: set, isSuccess } = useTemplateSet(setId);
    // On a phone: the panel instead of the canvas (SetPage.module.css); wider, the panel is always beside the canvas.
    const [isPanelShown, setIsPanelShown] = useState(false);

    // Leaving the set stops following GenAIx's decomposition of it (`useDecompose`); the run itself goes on.
    useEffect(() => {
        // Returned, so that React runs it on leaving, not on opening.
        return () => useDecomposeStore.getState().reset();
    }, [setId]);

    return (
        <main className={styles.page} aria-label={set?.name} data-panel={isPanelShown ? 'shown' : 'hidden'}>
            {set && (
                <>
                    <div className={styles.canvas}>
                        <TemplateCanvas setId={set.id} revisionId={set.currentRevision} variant={set.variant} onShowPanel={() => setIsPanelShown(true)} />
                    </div>
                    <SetPanel setId={set.id} revisionId={set.currentRevision} variant={set.variant} onHide={() => setIsPanelShown(false)} />
                </>
            )}
            {isSuccess && set === null && (
                <div className={styles.notFound}>
                    <p className={styles.notFoundText}>{t('studio.set.notFound')}</p>
                    <Link to="/" className={styles.back}>{t('studio.set.back')}</Link>
                </div>
            )}
        </main>
    );
}
