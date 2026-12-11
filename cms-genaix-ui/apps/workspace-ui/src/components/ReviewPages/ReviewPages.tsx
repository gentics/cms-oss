import { Link } from '@tanstack/react-router';
import { CircleAlertIcon, CircleCheckIcon, CircleDashedIcon, ExternalLinkIcon, type LucideIcon, SendIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';
import type { Check, Publication } from '@shared/services/apiService/genaix/types';

import { isCheckOnPage, isFailingCheck, isGateCheck } from '@/helper/pageChecks/pageChecks';
import { usePublishedUrls } from '@/hooks/usePublishedUrls';

import styles from './ReviewPages.module.css';

type Status = Publication['status'];

const ICONS: Record<Status, LucideIcon> = { pending: CircleDashedIcon, published: CircleCheckIcon, review_requested: SendIcon, failed: CircleAlertIcon };

// A status outside the contract's enum shows as pending (client rule: tolerate unknown enum values).
function statusOf({ status }: Publication): Status {
    return Object.hasOwn(ICONS, status) ? status : 'pending';
}

interface ReviewPagesProps {
    sessionId: string;
    /** The plan's pages, one publication each, in the order the plan wrote them. */
    publications: Publication[];
    /** The forms the plan publishes too (rc.6), each with its publication; they go online before the pages. */
    forms?: Publication[];
    /** The plan's checks, to count each page's open ones. */
    checks: Check[];
    /** The id of the page shown. */
    selectedId: number;
}

/**
 * The pages of a plan that wrote several, on the left of the review page: each with its publish status
 * and the number of its gate checks that found something (warnings and failures naming it as `target`).
 * Picking one puts it in the URL (`?page=`), and the review page shows it: its preview, its checks and
 * whether it can be published. A published page also has a button that opens it on the website, in a new tab
 * (`usePublishedUrls`). The forms the plan publishes follow, each with its status only: a form has no preview, and one
 * that failed holds the pages back (03-genaix-api.md §4.2, "Forms").
 */
export function ReviewPages({ sessionId, publications, forms = [], checks, selectedId }: ReviewPagesProps) {
    const { t } = useTranslation();
    const publishedUrls = usePublishedUrls(publications, publications.map(({ cms_ref: page }) => page));

    return (
        <nav className={styles.pages} aria-label={t('review.publications')}>
            <h2 className={styles.overline}>{t('review.publications')}</h2>
            <ul className={styles.list}>
                {publications.map((publication, index) => {
                    const { cms_ref: page } = publication;
                    const status = statusOf(publication);
                    const Icon = ICONS[status];
                    const issues = checks.filter((check) => isGateCheck(check) && isCheckOnPage(check, page) && isFailingCheck(check)).length;
                    const name = page.name || t('preview.pages.unnamed', { id: page.id });
                    const publishedUrl = publishedUrls[index];

                    return (
                        <li key={page.id} className={styles.item}>
                            <Link
                                to="/sessions/$id/review"
                                params={{ id: sessionId }}
                                search={(previous) => ({ ...previous, page: page.id })}
                                className={`${styles.row} ${publishedUrl ? styles.withOpen : ''}`}
                                aria-current={page.id === selectedId ? 'page' : undefined}
                            >
                                <span className={styles.name}>{name}</span>
                                <span className={styles.meta}>
                                    <span className={styles.status} data-status={status}>
                                        <Icon size={12} aria-hidden="true" />
                                        {t(`review.publication.${status}`)}
                                    </span>
                                    {issues > 0 && <span className={styles.issues}>{t('review.page.issues', { count: issues })}</span>}
                                </span>
                            </Link>
                            {/* Beside the row's link, not in it: a link holds no other one. */}
                            {publishedUrl && (
                                <span className={styles.open}>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        nativeButton={false}
                                        role={undefined}
                                        aria-label={t('review.openPublished', { name })}
                                        title={t('review.openPublished', { name })}
                                        render={<a href={publishedUrl.href} target="_blank" rel="noreferrer" />}
                                    >
                                        <ExternalLinkIcon size={16} aria-hidden />
                                    </Button>
                                </span>
                            )}
                        </li>
                    );
                })}
            </ul>
            {forms.length > 0 && (
                <>
                    <h2 className={styles.overline}>{t('review.forms')}</h2>
                    <ul className={styles.list}>
                        {forms.map((form) => {
                            const status = statusOf(form);
                            const Icon = ICONS[status];
                            const name = form.cms_ref.name || t('review.unnamedForm', { id: form.cms_ref.id });

                            return (
                                <li key={form.cms_ref.id} className={styles.item}>
                                    <span className={`${styles.row} ${styles.static}`}>
                                        <span className={styles.name}>{name}</span>
                                        <span className={styles.meta}>
                                            <span className={styles.status} data-status={status}>
                                                <Icon size={12} aria-hidden="true" />
                                                {t(`review.publication.${status}`)}
                                            </span>
                                        </span>
                                    </span>
                                    {status === 'failed' && form.error && <span className={styles.error}>{form.error.detail ?? form.error.title}</span>}
                                </li>
                            );
                        })}
                    </ul>
                </>
            )}
        </nav>
    );
}
