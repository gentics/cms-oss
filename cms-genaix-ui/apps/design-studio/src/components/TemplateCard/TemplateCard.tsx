import { BadgeCheckIcon, CircleCheckIcon, LayoutTemplateIcon, type LucideIcon, PencilIcon, RocketIcon, TrashIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';

import { formatRelativeTime } from '@/helper/relativeTime/relativeTime';
import type { TemplateSetStatus } from '@/services/templateSetService/templateSetService';

import styles from './TemplateCard.module.css';

// The badge of each status: its icon and its colour (design.md §3.3 status chips; `default` is the standard badge).
// Being worked on (draft, render check passed) is the standard badge; released or live is a success.
const statusBadges: Record<TemplateSetStatus, { icon: LucideIcon; tone: 'default' | 'warning' | 'success' }> = {
    draft: { icon: PencilIcon, tone: 'default' },
    verified: { icon: CircleCheckIcon, tone: 'default' },
    approved: { icon: BadgeCheckIcon, tone: 'success' },
    promoted: { icon: RocketIcon, tone: 'success' },
};

interface TemplateCardProps {
    name: string;
    status: TemplateSetStatus;
    /** How many page files its current revision has. */
    pageCount: number;
    /** When the set last changed, shown relative to now ("2 hr. ago"). */
    updatedAt: Date;
    onDelete: () => void;
    /** For tests. */
    now?: Date;
}

/** A template set in the overview: a preview area, its name, its status, its number of pages and when it last changed. */
export function TemplateCard({ name, status, pageCount, updatedAt, onDelete, now }: TemplateCardProps) {
    const { t, i18n } = useTranslation();
    const { icon: StatusIcon, tone } = statusBadges[status];

    return (
        <article className={styles.card} aria-label={name}>
            {/* No preview of the set's pages yet: a neutral area of the same size. */}
            <div className={styles.thumb} aria-hidden="true">
                <LayoutTemplateIcon size={22} />
            </div>

            <div className={styles.body}>
                <h2 className={styles.name}>{name}</h2>
                <div className={styles.meta}>
                    <span className={styles.badge} data-tone={tone}>
                        <StatusIcon size={11} aria-hidden="true" />
                        {t(`studio.status.${status}`)}
                    </span>
                    <span className={styles.details}>
                        <span>{t('studio.templateSets.pages', { count: pageCount })}</span>
                        {' · '}
                        <span>{formatRelativeTime(updatedAt, i18n.language, now)}</span>
                    </span>
                </div>
            </div>

            <span className={styles.delete}>
                <Button variant="ghost-danger" size="icon" aria-label={t('studio.templateSets.delete', { name })} onClick={onDelete}>
                    <TrashIcon size={16} />
                </Button>
            </span>
        </article>
    );
}
