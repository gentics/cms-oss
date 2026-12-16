import { PlusIcon, SearchIcon, TrashIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { useToast } from '@shared/components/ui/use-toast';

import { NewTemplateSetDialog } from '@/components/NewTemplateSetDialog/NewTemplateSetDialog';
import { TemplateCard } from '@/components/TemplateCard/TemplateCard';
import { TEMPLATE_IMPORT_MAX_BYTES } from '@/helper/templateImport/templateImport';
import { useMe } from '@/hooks/useGenaixQueries';
import { useDeleteTemplateSet, useImportTemplateSet, useTemplateSets } from '@/hooks/useTemplateSetQueries';
import type { TemplateSet } from '@/services/templateSetService/templateSetService';

import styles from './StartPage.module.css';

/**
 * The start view: the overview of the template sets (`useTemplateSets`), with a tile that starts a new one. The sets
 * are the branch directories of the CMS's `design-studio` devtools package with a `design.json` (`fetchTemplateSets`).
 * "Find a set" filters the cards by name as you type; Escape clears it. A card's delete button asks first, in a dialog
 * naming the set, its number of versions and that this cannot be undone, and only then deletes it
 * (`useDeleteTemplateSet`); a toast says when it is deleted.
 * The tile opens "New template set" (`NewTemplateSetDialog`): an import creates a set (`useImportTemplateSet`: a CMS
 * branch and its `design.json`), which goes to the top; the dialog closes only then, with a toast, and stays open when
 * it fails. "From a briefing" is disabled until a later ticket.
 */
export function StartPage() {
    const { t } = useTranslation();
    const newHintId = useId();
    const [search, setSearch] = useState('');
    const query = search.trim().toLowerCase();
    const { data: allTemplateSets = [], isSuccess } = useTemplateSets();
    const deleteSet = useDeleteTemplateSet();
    const importSet = useImportTemplateSet();
    const [isNewOpen, setIsNewOpen] = useState(false);
    const toast = useToast();
    // The upload limit GenAIx names for this user, read with the access check (`DesignAccessGate`).
    const maxBytes = useMe().data?.capabilities.upload_max_bytes ?? TEMPLATE_IMPORT_MAX_BYTES;
    // The set the delete dialog asks about; none while it is closed.
    const [setToDelete, setSetToDelete] = useState<TemplateSet | null>(null);
    const templateSets = allTemplateSets.filter((set) => set.name.toLowerCase().includes(query));

    return (
        <main className={styles.page}>
            <div className={styles.inner}>
                <div className={styles.head}>
                    <h1 className={styles.title}>{t('studio.templateSets.title')}</h1>
                    {/* All sets, not only those the search shows, as in the mockup. */}
                    {isSuccess && <span className={styles.count}>{allTemplateSets.length}</span>}

                    <label className={styles.search}>
                        <SearchIcon size={14} aria-hidden="true" />
                        <input
                            type="search"
                            value={search}
                            placeholder={t('studio.templateSets.find')}
                            aria-label={t('studio.templateSets.find')}
                            onChange={(event) => setSearch(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === 'Escape' && search) {
                                    event.stopPropagation();
                                    setSearch('');
                                }
                            }}
                        />
                    </label>
                </div>

                <div className={styles.grid}>
                    {/* Named by its label only; the hint is its description, so the two are not read as one word. */}
                    <Button variant="tile" aria-label={t('studio.templateSets.new')} aria-describedby={newHintId} onClick={() => setIsNewOpen(true)}>
                        <span className={styles.newIcon} aria-hidden="true">
                            <PlusIcon />
                        </span>
                        <span className={styles.newLabel}>{t('studio.templateSets.new')}</span>
                        <span className={styles.newHint} id={newHintId}>{t('studio.templateSets.newHint')}</span>
                    </Button>

                    {templateSets.map((set) => (
                        <TemplateCard
                            key={set.id}
                            name={set.name}
                            status={set.status}
                            pageCount={set.pageCount}
                            updatedAt={set.updatedAt}
                            onDelete={() => setSetToDelete(set)}
                        />
                    ))}

                    {isSuccess && allTemplateSets.length === 0 && <p className={styles.noMatch}>{t('studio.templateSets.empty')}</p>}
                    {allTemplateSets.length > 0 && templateSets.length === 0 && (
                        <p className={styles.noMatch}>{t('studio.templateSets.noMatch', { query: search.trim() })}</p>
                    )}
                </div>
            </div>

            <Dialog open={setToDelete !== null} onOpenChange={(isOpen) => !isOpen && setSetToDelete(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t('studio.templateSets.deleteDialog.title')}</DialogTitle>
                    </DialogHeader>
                    <DialogBody>
                        <DialogDescription>
                            {setToDelete && `${t('studio.templateSets.deleteDialog.body', { name: setToDelete.name, count: setToDelete.versionCount })} ${t('studio.templateSets.deleteDialog.irreversible')}`}
                        </DialogDescription>
                    </DialogBody>
                    <DialogFooter>
                        <Button variant="secondary" size="sm" onClick={() => setSetToDelete(null)}>{t('studio.templateSets.deleteDialog.cancel')}</Button>
                        <Button
                            variant="danger"
                            size="sm"
                            onClick={() => {
                                if (setToDelete) {
                                    deleteSet.mutate(setToDelete.id, {
                                        onSuccess: () => toast.add({ title: t('studio.templateSets.deleted', { name: setToDelete.name }), type: 'success' }),
                                    });
                                }

                                setSetToDelete(null);
                            }}
                        >
                            <TrashIcon size={14} />
                            {t('studio.templateSets.deleteDialog.confirm')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <NewTemplateSetDialog
                open={isNewOpen}
                onOpenChange={setIsNewOpen}
                maxBytes={maxBytes}
                onImport={async (name, templateImport) => {
                    await importSet.mutateAsync({ name, templateImport });
                    setIsNewOpen(false);
                    toast.add({ title: t('studio.newSet.imported'), type: 'success' });
                }}
            />
        </main>
    );
}
