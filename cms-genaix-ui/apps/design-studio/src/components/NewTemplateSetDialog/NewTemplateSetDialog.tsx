import { ArrowLeftIcon, CircleAlertIcon, FileArchiveIcon, LockIcon, SparklesIcon, UploadIcon } from 'lucide-react';
import { type DragEvent, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import { useToast } from '@shared/components/ui/use-toast';

import {
    fileTypes,
    readTemplateImport,
    TEMPLATE_IMPORT_ACCEPT,
    type TemplateImport,
    TemplateImportError,
    type TemplateImportProblem,
    zipRoot,
} from '@/helper/templateImport/templateImport';
import { TemplateSetNameTakenError } from '@/services/templateSetService/templateSetService';

import styles from './NewTemplateSetDialog.module.css';

export interface NewTemplateSetDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The largest file it takes, in bytes: `capabilities.upload_max_bytes` of `GET /me`. */
    maxBytes: number;
    /**
     * "Import & lock": the name given and what the chosen file holds. While it runs, "Import & lock" is disabled; a
     * `TemplateSetNameTakenError` marks the name as taken, every other failure leaves the dialog as it is.
     */
    onImport: (name: string, templateImport: TemplateImport) => Promise<void>;
}

/**
 * "New template set" (Design Studio mockup, `stepChoose` and `stepImport`): first the way to start, "From a briefing"
 * or "Import templates". "From a briefing" is shown but disabled: creating a set from a briefing comes in a later
 * ticket. The import: a name and one HTML file or a ZIP, dropped or chosen, read in the browser
 * (`readTemplateImport`) and shown as an overview before "Import & lock". Every opening starts at the first step.
 */
export function NewTemplateSetDialog({ open, onOpenChange, maxBytes, onImport }: NewTemplateSetDialogProps) {
    const { t } = useTranslation();

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t('studio.newSet.title')}</DialogTitle>
                </DialogHeader>
                {/* Inside the content, so its state goes when the dialog closes. */}
                <Steps maxBytes={maxBytes} onCancel={() => onOpenChange(false)} onImport={onImport} />
            </DialogContent>
        </Dialog>
    );
}

function Steps({ maxBytes, onCancel, onImport }: { maxBytes: number; onCancel: () => void; onImport: NewTemplateSetDialogProps['onImport'] }) {
    const [step, setStep] = useState<'choose' | 'import'>('choose');

    return step === 'choose'
        ? <ChooseStep onCancel={onCancel} onImport={() => setStep('import')} />
        : <ImportStep maxBytes={maxBytes} onBack={() => setStep('choose')} onCancel={onCancel} onImport={onImport} />;
}

function ChooseStep({ onCancel, onImport }: { onCancel: () => void; onImport: () => void }) {
    const { t } = useTranslation();
    const intentHintId = useId();
    const importHintId = useId();

    return (
        <>
            <DialogBody>
                <div className={styles.paths}>
                    {/* Not yet: creating a set from a briefing comes in a later ticket. */}
                    <Button variant="tile" aria-label={t('studio.newSet.intent')} aria-describedby={intentHintId} disabled>
                        <span className={styles.chip}><SparklesIcon size={16} /></span>
                        <span className={styles.pathLabel}>{t('studio.newSet.intent')}</span>
                        <span id={intentHintId} className={styles.hint}>{t('studio.newSet.intentHint')}</span>
                    </Button>
                    <Button variant="tile" aria-label={t('studio.newSet.import')} aria-describedby={importHintId} onClick={onImport}>
                        <span className={styles.chip}><FileArchiveIcon size={16} /></span>
                        <span className={styles.pathLabel}>{t('studio.newSet.import')}</span>
                        <span id={importHintId} className={styles.hint}>{t('studio.newSet.importHint')}</span>
                    </Button>
                </div>
            </DialogBody>
            <DialogFooter>
                <Button variant="secondary" size="sm" onClick={onCancel}>{t('studio.newSet.cancel')}</Button>
            </DialogFooter>
        </>
    );
}

/** How many of the file names not allowed are listed; a ZIP may have hundreds. */
const LISTED_NAMES = 5;

type Reading =
    | { state: 'none' }
    | { state: 'reading'; fileName: string }
    | { state: 'read'; result: TemplateImport }
    | { state: 'failed'; problem: Exclude<TemplateImportProblem, 'type'>; names: readonly string[] };

function ImportStep({ maxBytes, onBack, onCancel, onImport }: { maxBytes: number; onBack: () => void; onCancel: () => void; onImport: NewTemplateSetDialogProps['onImport'] }) {
    const { t, i18n } = useTranslation();
    const toast = useToast();
    const nameId = useId();
    const nameTakenId = useId();
    const dropHintId = useId();
    const nameRef = useRef<HTMLInputElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    // Counts the files taken, so only the last one's result is shown.
    const takenRef = useRef(0);
    const [name, setName] = useState('');
    const [isNameInvalid, setIsNameInvalid] = useState(false);
    // Another set's CMS branch has the name; until it is changed.
    const [isNameTaken, setIsNameTaken] = useState(false);
    const [isImporting, setIsImporting] = useState(false);
    const [reading, setReading] = useState<Reading>({ state: 'none' });
    const [isDragging, setIsDragging] = useState(false);

    async function take(file: File | undefined) {
        if (!file) {
            return;
        }

        const IMPORT_FILE = /\.(zip|html?)$/i;

        // Another file type leaves what was read as it is, as in the mockup.
        if (!IMPORT_FILE.test(file.name)) {
            toast.add({ title: t('studio.newSet.notAdded', { name: file.name }), description: t('studio.newSet.type'), type: 'error' });

            return;
        }

        // So does a file above the upload limit, as in the mockup: its size and the limit in MB (2^20 bytes).
        if (file.size > maxBytes) {
            const megabytes = (bytes: number, digits: number) => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(bytes / 1_048_576);

            toast.add({
                title: t('studio.newSet.notAdded', { name: file.name }),
                description: t('studio.newSet.tooLarge', { size: megabytes(file.size, 1), max: megabytes(maxBytes, 0) }),
                type: 'error',
            });

            return;
        }

        const taken = ++takenRef.current;

        setReading({ state: 'reading', fileName: file.name });

        try {
            const result = await readTemplateImport(file);

            if (taken === takenRef.current) {
                setReading({ state: 'read', result });
                setName((current) => current.trim() ? current : file.name.replace(IMPORT_FILE, ''));
            }
        } catch (error) {
            if (taken === takenRef.current) {
                const isKnown = error instanceof TemplateImportError && error.problem !== 'type';

                setReading({ state: 'failed', problem: isKnown ? error.problem as Exclude<TemplateImportProblem, 'type'> : 'unreadable', names: isKnown ? error.names : [] });
            }
        }
    }

    // Only files are dropped here.
    function dragsFiles(event: DragEvent) {
        return Array.from(event.dataTransfer.types).includes('Files');
    }

    async function submit() {
        if (!name.trim()) {
            setIsNameInvalid(true);
            nameRef.current?.focus();

            return;
        }

        if (reading.state !== 'read') {
            return;
        }

        setIsImporting(true);

        try {
            await onImport(name.trim(), reading.result);
        } catch (error) {
            // Every other failure is notified by the caller; the dialog stays as it is, to try again.
            if (error instanceof TemplateSetNameTakenError) {
                setIsNameTaken(true);
                nameRef.current?.focus();
            }
        } finally {
            setIsImporting(false);
        }
    }

    const dropZone = (
        <Button variant="tile" aria-label={t('studio.newSet.drop')} aria-describedby={dropHintId} onClick={() => fileInputRef.current?.click()}>
            <span className={styles.drop} data-dragging={isDragging || undefined}>
                <UploadIcon size={22} className={styles.dropIcon} />
                <span className={styles.pathLabel}>{t('studio.newSet.drop')}</span>
                <span id={dropHintId} className={styles.hint}>{t('studio.newSet.dropHint')}</span>
            </span>
        </Button>
    );

    return (
        <>
            <DialogBody>
                <div className={styles.import}>
                    <div className={styles.field}>
                        <Label htmlFor={nameId}>{t('studio.newSet.name')}</Label>
                        <Input
                            ref={nameRef}
                            id={nameId}
                            value={name}
                            placeholder={t('studio.newSet.namePlaceholder')}
                            aria-invalid={isNameInvalid || isNameTaken || undefined}
                            aria-describedby={isNameTaken ? nameTakenId : undefined}
                            onChange={(event) => {
                                setName(event.target.value);
                                setIsNameInvalid(false);
                                setIsNameTaken(false);
                            }}
                        />
                        {isNameTaken && (
                            <p id={nameTakenId} className={styles.problem}>
                                <CircleAlertIcon size={14} />
                                {t('studio.newSet.nameTaken')}
                            </p>
                        )}
                    </div>
                    <div
                        className={styles.zone}
                        onDragOver={(event) => {
                            if (dragsFiles(event)) {
                                event.preventDefault();
                                event.dataTransfer.dropEffect = 'copy';
                                setIsDragging(true);
                            }
                        }}
                        onDragLeave={(event) => {
                        // Moving onto a child is not leaving.
                            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                                setIsDragging(false);
                            }
                        }}
                        onDrop={(event) => {
                            if (dragsFiles(event)) {
                                event.preventDefault();
                                setIsDragging(false);
                                void take(event.dataTransfer.files[0]);
                            }
                        }}
                    >
                        {reading.state === 'none' && dropZone}
                        {reading.state === 'failed' && (
                            <>
                                <div role="alert">
                                    <p className={styles.problem}>
                                        <CircleAlertIcon size={14} />
                                        {t(`studio.newSet.${reading.problem}`, { count: reading.names.length })}
                                    </p>
                                    {reading.names.length > 0 && (
                                        <ul className={styles.names}>
                                            {reading.names.slice(0, LISTED_NAMES).map((fileName) => <li key={fileName}><code>{fileName}</code></li>)}
                                            {reading.names.length > LISTED_NAMES && <li>{t('studio.newSet.moreNames', { count: reading.names.length - LISTED_NAMES })}</li>}
                                        </ul>
                                    )}
                                </div>
                                {dropZone}
                            </>
                        )}
                        {reading.state === 'reading' && (
                            <section className={styles.part} aria-busy="true" aria-label={t('studio.newSet.analysing', { file: reading.fileName })}>
                                <div className={styles.partHead}>
                                    <FileArchiveIcon size={14} />
                                    <span className={styles.overline}>{t('studio.newSet.analysing', { file: reading.fileName })}</span>
                                </div>
                                <div className={styles.partBody}>
                                    <div className={styles.skeleton} />
                                    <div className={styles.skeleton} data-short />
                                </div>
                            </section>
                        )}
                        {reading.state === 'read' && <Overview result={reading.result} />}
                    </div>
                    <input
                        ref={fileInputRef}
                        className={styles.fileInput}
                        type="file"
                        accept={TEMPLATE_IMPORT_ACCEPT}
                        tabIndex={-1}
                        aria-label={t('studio.newSet.file')}
                        onChange={(event) => {
                            void take(event.target.files?.[0]);
                            // The same file chosen again is read again.
                            event.target.value = '';
                        }}
                    />
                    <p className={styles.note}>
                        <LockIcon size={14} />
                        {t('studio.newSet.local')}
                    </p>
                </div>
            </DialogBody>
            <DialogFooter>
                <Button variant="ghost" size="sm" onClick={onBack}>
                    <ArrowLeftIcon size={14} />
                    {t('studio.newSet.back')}
                </Button>
                {/* Back on the left, the others on the right, as in the mockup. */}
                <span className={styles.spacer} />
                <Button variant="secondary" size="sm" onClick={onCancel}>{t('studio.newSet.cancel')}</Button>
                <Button variant="primary" size="sm" disabled={reading.state !== 'read' || isImporting} onClick={() => void submit()}>
                    <LockIcon size={14} />
                    {t('studio.newSet.submit')}
                </Button>
            </DialogFooter>
        </>
    );
}

// What the file holds: the templates, the shared resources and their file types, the files that fit neither. A page in a
// folder below the import's top level is stored, but is no template (`importTemplateSet`).
function Overview({ result }: { result: TemplateImport }) {
    const { t } = useTranslation();
    const types = fileTypes(result.shared);
    const root = zipRoot([...result.templates, ...result.shared, ...result.unassignable]);
    const title = t('studio.newSet.overview', { file: result.fileName });

    return (
        <section className={styles.part} aria-label={title}>
            <div className={styles.partHead}>
                <FileArchiveIcon size={14} />
                <span className={styles.overline}>{title}</span>
            </div>
            <dl className={styles.partBody}>
                <div className={styles.row}>
                    <dt>{t('studio.newSet.templates')}</dt>
                    <dd>{result.templates.length}</dd>
                </div>
                {result.templates.map((template) => (
                    <div key={template} className={styles.row}>
                        <dt><code>{template}</code></dt>
                        <dd>{template.slice(root.length).includes('/') ? t('studio.newSet.notShown') : t('studio.newSet.template')}</dd>
                    </div>
                ))}
                <div className={styles.row}>
                    <dt>{t('studio.newSet.shared')}</dt>
                    <dd>{[result.shared.length, types.join(', ')].filter(Boolean).join(' · ')}</dd>
                </div>
                <div className={styles.row}>
                    <dt>{t('studio.newSet.unassignable')}</dt>
                    <dd>
                        {result.unassignable.length}
                        {result.unassignable.length > 0 && (
                            <>
                                {' · '}
                                <code>{result.unassignable[0]}</code>
                                {result.unassignable.length > 1 && ' …'}
                            </>
                        )}
                    </dd>
                </div>
            </dl>
            {result.unsupported > 0 && <p className={styles.partFoot}>{t('studio.newSet.unsupported', { count: result.unsupported })}</p>}
        </section>
    );
}
