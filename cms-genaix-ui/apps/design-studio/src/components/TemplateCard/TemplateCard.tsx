import { Link } from '@tanstack/react-router';
import { BlocksIcon, CircleCheckIcon, EyeIcon, LayoutTemplateIcon, type LucideIcon, PencilIcon, RocketIcon, TrashIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';

import { formatRelativeTime } from '@/helper/relativeTime/relativeTime';
import type { TemplateSetStatus } from '@/services/templateSetService/templateSetService';

import styles from './TemplateCard.module.css';

// The badge of each status: its icon and its colour (design.md §3.3 status chips; `default` is the standard badge).
// Being worked on is the standard badge; live is a success.
const statusBadges: Record<TemplateSetStatus, { icon: LucideIcon; tone: 'default' | 'warning' | 'success' }> = {
    draft: { icon: PencilIcon, tone: 'default' },
    in_review: { icon: EyeIcon, tone: 'default' },
    reviewed: { icon: CircleCheckIcon, tone: 'default' },
    decomposed: { icon: BlocksIcon, tone: 'default' },
    published: { icon: RocketIcon, tone: 'success' },
};

interface TemplateCardProps {
    /** The set's id, the id of its CMS branch: the name links to the set's working area, `/sets/$setId`. */
    id: string;
    name: string;
    status: TemplateSetStatus;
    /** How many page files its current revision has. */
    pageCount: number;
    /** When the set last changed, shown relative to now ("2 hr. ago"). */
    updatedAt: Date;
    onDelete: () => void;
    /** It is being deleted: busy, covered by the loading skeleton (design.md "Läuft"), taking no clicks or focus. */
    isDeleting?: boolean;
    /** For tests. */
    now?: Date;
}

/**
 * A template set in the overview: a preview area, its name, its status, its number of pages and when it last changed.
 * A click anywhere on the card opens the set: the name is its link, and the link's area covers the card (CSS); the
 * delete button sits above. While it is being deleted (`isDeleting`), the loading skeleton covers it.
 */
export function TemplateCard({ id, name, status, pageCount, updatedAt, onDelete, isDeleting = false, now }: TemplateCardProps) {
    const { t, i18n } = useTranslation();
    const { icon: StatusIcon, tone } = statusBadges[status];

    return (
        <article className={styles.card} aria-label={name} aria-busy={isDeleting || undefined} data-deleting={isDeleting || undefined} inert={isDeleting}>
            {/* No preview of the set's pages yet: a neutral area of the same size. */}
            <div className={styles.thumb} aria-hidden="true">
                <LayoutTemplateIcon size={22} />
            </div>

            <div className={styles.body}>
                <h2 className={styles.name}>
                    <Link to="/sets/$setId" params={{ setId: id }} className={styles.open}>{name}</Link>
                </h2>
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

            {isDeleting && <span className={styles.deleting} aria-hidden="true" />}
        </article>
    );
}
