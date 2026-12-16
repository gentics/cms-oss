import { PanelLeftCloseIcon, PanelLeftOpenIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';

import { formatRelativeTime } from '@/helper/relativeTime/relativeTime';

import styles from './SetTopbar.module.css';

interface SetTopbarProps {
    /** The set's name; none while it loads. */
    name?: string;
    /** The version of the set's current revision, shown with `updatedAt` as the save state; none without one. */
    revision?: number | null;
    /** When the current revision was written. */
    updatedAt?: Date;
    /** Instead of the version: "Unsaved changes", with a dot. Nothing on the page reports changes yet. */
    hasUnsavedChanges?: boolean;
    /** On a phone: whether the panel is shown instead of the canvas (`SetPage`). */
    isPanelShown?: boolean;
    /** On a phone: shows or hides the panel; without it there is no panel button. */
    onTogglePanel?: () => void;
    /** For tests. */
    now?: Date;
}

/**
 * The set's bar, below the Studio's topbar (`Topbar` in `StudioLayout`, with the brand, language, theme and profile):
 * the set's name and its save state (mockup `.set-title`, `.save-state`), the version of its current revision and when
 * it was written, or "Unsaved changes". The name is read-only: there is no way to rename a set yet. On a phone
 * (≤ 640 px) a button at its far left shows and hides the set's panel, as the Workspace's `Topbar` does its left
 * column, and the save state keeps only the unsaved dot.
 */
export function SetTopbar({ name, revision, updatedAt, hasUnsavedChanges = false, isPanelShown = false, onTogglePanel, now }: SetTopbarProps) {
    const { t, i18n } = useTranslation();
    const panelLabel = t(isPanelShown ? 'studio.set.hidePanel' : 'studio.set.showPanel');

    return (
        <div className={styles.bar}>
            {onTogglePanel && (
                <span className={styles.phone}>
                    <Button variant="ghost" size="icon" aria-label={panelLabel} title={panelLabel} onClick={onTogglePanel}>
                        {isPanelShown ? <PanelLeftCloseIcon size={20} /> : <PanelLeftOpenIcon size={20} />}
                    </Button>
                </span>
            )}

            {name !== undefined && (
                <div className={styles.setTitle}>
                    <h1 className={styles.name} title={name}>{name}</h1>
                    {hasUnsavedChanges
                        ? (
                            <span className={styles.saveState}>
                                <span className={styles.dot} aria-hidden="true" />
                                <span className={styles.saveText}>{t('studio.set.unsavedChanges')}</span>
                            </span>
                        )
                        : typeof revision === 'number' && updatedAt && (
                            <span className={styles.saveState}>
                                <span className={styles.saveText}>
                                    {t('studio.set.version', { version: revision, when: formatRelativeTime(updatedAt, i18n.language, now) })}
                                </span>
                            </span>
                        )}
                </div>
            )}
        </div>
    );
}
