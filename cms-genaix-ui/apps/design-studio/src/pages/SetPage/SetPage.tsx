import { Link, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SetPanel } from '@/components/SetPanel/SetPanel';
import { SetTopbar } from '@/components/SetTopbar/SetTopbar';
import { TemplateCanvas } from '@/components/TemplateCanvas/TemplateCanvas';
import { useTemplateSet } from '@/hooks/useTemplateSetQueries';

import styles from './SetPage.module.css';

/**
 * A template set's working area (route `/sets/$setId`, below the Studio's topbar, `StudioLayout`): the set's bar
 * (`SetTopbar`) with its name and the version of its current revision, and below it the canvas with the templates of
 * that revision (`TemplateCanvas`; none for a set without a revision) beside the panel (`SetPanel`) on its left. On a
 * phone (≤ 640 px) one of them at a time, as the Workspace's left column: the canvas, or the panel at full width, shown
 * and hidden with the set bar's panel button. A set that does not exist gets a notice with a link back to all sets.
 */
export function SetPage() {
    const { t } = useTranslation();
    const { setId } = useParams({ from: '/sets/$setId' });
    const { data: set, isSuccess } = useTemplateSet(setId);
    // On a phone: the panel instead of the canvas (SetPage.module.css); wider, the panel is always beside the canvas.
    const [isPanelShown, setIsPanelShown] = useState(false);

    return (
        <div className={styles.page}>
            <SetTopbar
                name={set?.name}
                revision={set?.revision}
                updatedAt={set?.updatedAt}
                isPanelShown={isPanelShown}
                onTogglePanel={set ? () => setIsPanelShown((shown) => !shown) : undefined}
            />

            <main className={styles.body} data-panel={isPanelShown ? 'shown' : 'hidden'}>
                {set && (
                    <>
                        <div className={styles.canvas}>
                            <TemplateCanvas setId={set.id} revisionId={set.currentRevision} />
                        </div>
                        <SetPanel />
                    </>
                )}
                {isSuccess && set === null && (
                    <div className={styles.notFound}>
                        <p className={styles.notFoundText}>{t('studio.set.notFound')}</p>
                        <Link to="/" className={styles.back}>{t('studio.set.back')}</Link>
                    </div>
                )}
            </main>
        </div>
    );
}
