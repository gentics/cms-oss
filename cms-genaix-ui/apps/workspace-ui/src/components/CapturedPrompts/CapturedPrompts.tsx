import { GlobeIcon } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { SessionList } from '@/components/SessionList/SessionList';
import { FRONTEND_PROMPT_LABEL } from '@/helper/frontendPrompt/frontendPrompt';
import { useSessions } from '@/hooks/useGenaixQueries';
import { useSessionArchiveStore } from '@/store/useSessionArchiveStore';

import styles from './CapturedPrompts.module.css';

// Sessions the browser extension started (`FRONTEND_PROMPT_LABEL`) whose plan waits for the user.
const FILTERS = { label: [FRONTEND_PROMPT_LABEL], plan_status: ['proposed' as const] };

/**
 * "Captured on the portal" on the dashboard (GPU-2792): the sessions started from prompts captured with the
 * browser extension whose plan is proposed and waits for approval. Each row opens the session, where the plan
 * is approved, adjusted or discarded. Shown only while there is at least one.
 */
export function CapturedPrompts() {
    const { t } = useTranslation();
    const headingId = useId();
    const sessions = useSessions(FILTERS);
    const hiddenIds = useSessionArchiveStore((state) => state.hiddenIds);
    const count = sessions.data?.pages.flatMap((page) => page.items).filter((session) => !hiddenIds.includes(session.id)).length ?? 0;

    if (count === 0) {
        return null;
    }

    return (
        <section className={styles.captured} aria-labelledby={headingId}>
            <h2 id={headingId} className={styles.heading}>
                <GlobeIcon size={16} aria-hidden="true" />
                {t('capturedPrompts.title', { count })}
            </h2>
            <p className={styles.hint}>{t('capturedPrompts.hint')}</p>
            <SessionList sessions={sessions} />
        </section>
    );
}
