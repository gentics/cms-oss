import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { errorMessageKey } from '@shared/helper/errorMapper/errorMapper';

import { useMe } from '@/hooks/useGenaixQueries';

import styles from './DesignAccessGate.module.css';

/** The workflow module a user must be able to start to use the Studio (`11-design-studio-use-cases.md`). */
export const DESIGN_WORKFLOW = 'design_create';

/**
 * Shows `children` only to a user who may start `design_create`: its id is in `capabilities.workflows` of `GET /me`,
 * which GenAIx narrows per user; the contract says to offer exactly those ids and never work the decision out in the
 * client. Everyone else sees a notice. While `GET /me` is asked, an empty canvas; if it fails, the error instead of the
 * notice, since the user's rights are then unknown.
 */
export function DesignAccessGate({ children }: { children: ReactNode }) {
    const { t } = useTranslation();
    const me = useMe();

    if (me.data?.capabilities.workflows.includes(DESIGN_WORKFLOW)) {
        return children;
    }

    if (me.isSuccess) {
        return (
            <main className={styles.page}>
                <div className={styles.notice}>
                    <h1 className={styles.title}>{t('studio.access.title')}</h1>
                    <p className={styles.body}>{t('studio.access.body')}</p>
                </div>
            </main>
        );
    }

    if (me.isError) {
        return (
            <main className={styles.page}>
                <div className={styles.notice} role="alert">
                    <h1 className={styles.title}>{t('studio.access.checkFailed')}</h1>
                    <p className={styles.body}>{t(errorMessageKey(me.error))}</p>
                </div>
            </main>
        );
    }

    return <div className={styles.page} aria-busy="true" />;
}
