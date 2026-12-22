import { useNavigate } from '@tanstack/react-router';
import { BoxIcon, ChevronDownIcon, PlusIcon, SearchIcon, TrashIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@shared/components/ui/dropdown-menu';
import { useToast } from '@shared/components/ui/use-toast';

import { NewTemplateSetDialog } from '@/components/NewTemplateSetDialog/NewTemplateSetDialog';
import { TemplateCard } from '@/components/TemplateCard/TemplateCard';
import { TEMPLATE_IMPORT_MAX_BYTES } from '@/helper/templateImport/templateImport';
import { useCmsMasterNodes } from '@/hooks/useCmsQueries';
import { useMe } from '@/hooks/useGenaixQueries';
import { useDeleteTemplateSet, useDeletingTemplateSetIds, useImportTemplateSet, useTemplateSets } from '@/hooks/useTemplateSetQueries';
import type { TemplateSet } from '@/services/templateSetService/templateSetService';

import styles from './StartPage.module.css';

/**
 * The start view: the overview of the template sets (`useTemplateSets`), with a tile that starts a new one. The sets
 * are the branch directories of the CMS's `design-studio` devtools package with a `design.json` (`fetchTemplateSets`).
 * Its head names the overview and its number of sets, with the node and the search below: the node as its name with
 * a box, which opens a menu of the nodes, and on the right the search field. "Node" picks the CMS master node
 * (`useCmsMasterNodes`, the first one at the start): only its sets are shown, and the sets without a node; a new set
 * is made for it, so the tile is disabled while no node is picked. Without a set of the node, the outline of a card
 * says there is none yet. "Find a set" filters the cards by name as you type; Escape clears it. A card's delete button
 * asks first, in a dialog naming the set, its number of versions and that this cannot be undone, and only then
 * deletes it (`useDeleteTemplateSet`, which also says when it is deleted, in a toast): until it is gone, its card is covered by the loading skeleton and takes no
 * clicks (`useDeletingTemplateSetIds`).
 * The tile opens "New template set" (`NewTemplateSetDialog`): an import creates a set for the picked node
 * (`useImportTemplateSet`: a CMS branch and its `design.json`), which goes to the top; the dialog closes only then,
 * with a toast, and the new set opens in its editor (`/sets/$setId`); the dialog stays open when it fails. "From a briefing" is disabled until a later ticket.
 */
export function StartPage() {
    const { t } = useTranslation();
    const newHintId = useId();
    const nodes = useCmsMasterNodes();
    const [pickedNodeId, setPickedNodeId] = useState<number | null>(null);
    // The node picked, else the first one; none while the nodes are not loaded or there are none.
    const nodeId = pickedNodeId ?? nodes.data?.[0]?.id ?? null;
    const nodeName = nodes.data?.find((node) => node.id === nodeId)?.name;
    const [search, setSearch] = useState('');
    const query = search.trim().toLowerCase();
    const { data: everyTemplateSet = [], isSuccess } = useTemplateSets();
    // The node's sets, and those that belong to no node (user decision 2026-12-16).
    const allTemplateSets = everyTemplateSet.filter((set) => set.nodeId === null || set.nodeId === nodeId);
    const deleteSet = useDeleteTemplateSet();
    const deletingIds = useDeletingTemplateSetIds();
    const importSet = useImportTemplateSet();
    const [isNewOpen, setIsNewOpen] = useState(false);
    const toast = useToast();
    const navigate = useNavigate();
    // The upload limit GenAIx names for this user, read with the access check (`DesignAccessGate`).
    const maxBytes = useMe().data?.capabilities.upload_max_bytes ?? TEMPLATE_IMPORT_MAX_BYTES;
    // The set the delete dialog asks about; none while it is closed.
    const [setToDelete, setSetToDelete] = useState<TemplateSet | null>(null);
    const templateSets = allTemplateSets.filter((set) => set.name.toLowerCase().includes(query));

    return (
        <main className={styles.page}>
            <div className={styles.inner}>
                <div className={styles.head}>
                    <div className={styles.heading}>
                        <h1 className={styles.title}>{t('studio.templateSets.title')}</h1>
                        {/* All of the node's sets, not only those the search shows, as in the mockup. */}
                        {isSuccess && <span className={styles.count}>{allTemplateSets.length}</span>}
                    </div>

                    <div className={styles.tools}>
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                disabled={!nodes.data?.length}
                                aria-label={nodeName ? t('studio.templateSets.nodeButton', { name: nodeName }) : t('studio.templateSets.node')}
                                render={<Button variant="ghost" size="brand" />}
                            >
                                <span className={styles.nodeIcon} aria-hidden="true">
                                    <BoxIcon size={14} />
                                </span>
                                <span className={styles.nodeName}>{nodeName ?? t('studio.templateSets.node')}</span>
                                <ChevronDownIcon className={styles.nodeChevron} size={14} aria-hidden="true" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start">
                                <DropdownMenuGroup>
                                    <DropdownMenuLabel>{t('studio.templateSets.node')}</DropdownMenuLabel>
                                    <DropdownMenuRadioGroup value={nodeId === null ? undefined : String(nodeId)}>
                                        {nodes.data?.map((node) => (
                                            <DropdownMenuRadioItem key={node.id} value={String(node.id)} closeOnClick onClick={() => setPickedNodeId(node.id)}>
                                                {node.name}
                                            </DropdownMenuRadioItem>
                                        ))}
                                    </DropdownMenuRadioGroup>
                                </DropdownMenuGroup>
                            </DropdownMenuContent>
                        </DropdownMenu>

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
                </div>

                <div className={styles.grid}>
                    {/* Named by its label only; the hint is its description, so the two are not read as one word. */}
                    <Button variant="tile" aria-label={t('studio.templateSets.new')} aria-describedby={newHintId} disabled={nodeId === null} onClick={() => setIsNewOpen(true)}>
                        <span className={styles.newIcon} aria-hidden="true">
                            <PlusIcon />
                        </span>
                        <span className={styles.newLabel}>{t('studio.templateSets.new')}</span>
                        <span className={styles.newHint} id={newHintId}>{t('studio.templateSets.newHint')}</span>
                    </Button>

                    {templateSets.map((set) => (
                        <TemplateCard
                            key={set.id}
                            id={set.id}
                            name={set.name}
                            status={set.status}
                            pageCount={set.pageCount}
                            updatedAt={set.updatedAt}
                            onDelete={() => setSetToDelete(set)}
                            isDeleting={deletingIds.includes(set.id)}
                        />
                    ))}

                    {isSuccess && allTemplateSets.length === 0 && (
                        // Only the outline of a card, in the size of a set's, that says there are none yet.
                        <div className={styles.emptyCard}>
                            <p className={styles.emptyText}>{t('studio.templateSets.empty')}</p>
                        </div>
                    )}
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
                                    deleteSet.mutate(setToDelete.id);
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
                    if (nodeId === null) {
                        return;
                    }

                    const set = await importSet.mutateAsync({ name, nodeId, templateImport });

                    setIsNewOpen(false);
                    toast.add({ title: t('studio.newSet.imported'), type: 'success' });
                    void navigate({ to: '/sets/$setId', params: { setId: set.id } });
                }}
            />
        </main>
    );
}
