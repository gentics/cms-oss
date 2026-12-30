import { LoaderCircleIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';

import styles from './LeaveSetDialog.module.css';

interface LeaveSetDialogProps {
    isOpen: boolean;
    /** The Studio still sends (a save before GenAIx has taken it, a publish): the user waits, or stays. */
    isSending: boolean;
    /** The changes can be saved now; not while an earlier save still runs. */
    canSave: boolean;
    onSave: () => void;
    onDiscard: () => void;
    onCancel: () => void;
}

/**
 * Asks before the set is left (decided 2026-12-22): with unsaved changes, discard them, stay, or save them and leave
 * once everything is sent; while the Studio still sends, wait for it, or stay. What GenAIx builds after it has taken a
 * save goes on without the Studio, so it does not keep anyone.
 */
export function LeaveSetDialog({ isOpen, isSending, canSave, onSave, onDiscard, onCancel }: LeaveSetDialogProps) {
    const { t } = useTranslation();

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onCancel()}>
            <DialogContent showCloseButton={false}>
                <DialogHeader>
                    <DialogTitle>{t(isSending ? 'studio.leave.sendingTitle' : 'studio.leave.title')}</DialogTitle>
                    <DialogDescription>
                        {t(isSending ? 'studio.leave.sendingDescription' : canSave ? 'studio.leave.description' : 'studio.leave.busyDescription')}
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    {!isSending && <Button variant="danger" size="sm" onClick={onDiscard}>{t('studio.leave.discard')}</Button>}
                    <Button variant="secondary" size="sm" onClick={onCancel}>{t('studio.leave.cancel')}</Button>
                    {isSending ? (
                        <Button variant="primary" size="sm" aria-busy disabled>
                            <LoaderCircleIcon size={14} className={styles.spinner} />
                            {t('studio.leave.sending')}
                        </Button>
                    ) : (
                        <Button variant="primary" size="sm" disabled={!canSave} onClick={onSave}>{t('studio.leave.save')}</Button>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
