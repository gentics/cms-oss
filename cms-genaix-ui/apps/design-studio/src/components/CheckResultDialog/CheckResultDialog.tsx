import { LoaderCircleIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import type { Check } from '@shared/services/apiService/genaix/types';

import styles from './CheckResultDialog.module.css';

interface CheckResultDialogProps {
    /** The failing checks of a refused check (`failing_checks`); the dialog is open while there are some. */
    checks: Check[];
    /** The ids of the checks that may be acknowledged (`acknowledgeable_checks`): the warnings. */
    acknowledgeable: string[];
    /** The acknowledged check is running. */
    isPending: boolean;
    onAcknowledge: () => void;
    onClose: () => void;
}

/**
 * Why a set's check did not pass (`checkTemplateSet`): every failing check, the blocking ones first. A blocking finding
 * cannot be waived (`transitionPlan`, "Quality gates"); when only warnings are left, "Acknowledge warnings" checks again
 * with their ids, which passes. The dialog's own close button closes it; with only warnings "Cancel" does too.
 */
export function CheckResultDialog({ checks, acknowledgeable, isPending, onAcknowledge, onClose }: CheckResultDialogProps) {
    const { t } = useTranslation();
    const ordered = [...checks.filter((check) => !acknowledgeable.includes(check.id)), ...checks.filter((check) => acknowledgeable.includes(check.id))];
    const onlyWarnings = acknowledgeable.length > 0 && checks.every((check) => acknowledgeable.includes(check.id));

    return (
        <Dialog open={checks.length > 0} onOpenChange={(open) => !open && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t('studio.check.refused.title')}</DialogTitle>
                    <DialogDescription>{t(onlyWarnings ? 'studio.check.refused.onlyWarnings' : 'studio.check.refused.blocking')}</DialogDescription>
                </DialogHeader>
                <DialogBody>
                    <ul className={styles.checks}>
                        {ordered.map((check) => {
                            const isWarning = acknowledgeable.includes(check.id);

                            return (
                                <li key={check.id} className={styles.check}>
                                    <span className={isWarning ? styles.warning : styles.blocking}>{t(isWarning ? 'studio.check.refused.warning' : 'studio.check.refused.blockingBadge')}</span>
                                    <span className={styles.label}>{check.label}</span>
                                    <span className={styles.message}>{check.message}</span>
                                </li>
                            );
                        })}
                    </ul>
                </DialogBody>
                {onlyWarnings && (
                    <DialogFooter>
                        <Button variant="secondary" size="sm" onClick={onClose}>{t('studio.check.refused.cancel')}</Button>
                        <Button variant="primary" size="sm" aria-busy={isPending} disabled={isPending} onClick={onAcknowledge}>
                            {isPending && <LoaderCircleIcon size={14} className={styles.spinner} />}
                            {t('studio.check.refused.acknowledge')}
                        </Button>
                    </DialogFooter>
                )}
            </DialogContent>
        </Dialog>
    );
}
