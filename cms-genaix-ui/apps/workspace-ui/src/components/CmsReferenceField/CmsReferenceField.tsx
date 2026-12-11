import { AtSignIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import { Radio, RadioGroup } from '@shared/components/ui/radio-group';
import { Tabs, TabsList, TabsTrigger } from '@shared/components/ui/tabs';
import type { ContextReference } from '@shared/services/apiService/genaix/types';
import { CMS_SEARCH_MAX_ITEMS, type CmsFolder, type CmsItemType, type CmsNode } from '@shared/services/cmsApiService/cmsApiService';

import { FolderSearchDialog } from '@/components/FolderSearchDialog/FolderSearchDialog';
import { REF_ICONS, referenceLabel } from '@/components/MessageParts/contextReference';
import { useCmsAssignableGroups, useCmsLanguages, useCmsNodes, useCmsSearch, useCmsTemplates } from '@/hooks/useCmsQueries';
import { useCmsUsers } from '@/hooks/useCmsTasks';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useSession } from '@/hooks/useGenaixQueries';

import styles from './CmsReferenceField.module.css';

// How long the search text has to stay the same before the CMS is searched, as in `ReferenceMenu`.
const SEARCH_DELAY_MS = 250;

// The CMS object types the search finds.
const OBJECT_TYPES: readonly CmsItemType[] = ['page', 'folder', 'file', 'image'];

/** What a reference field of a question may name that this field offers (its `x-reference-types`, as far as the CMS is concerned). */
export type CmsReferenceType = CmsItemType | 'node' | 'template' | 'language' | 'group' | 'user';

/** One list of the field: the searched CMS objects, the session's nodes, templates or languages, or the CMS groups or users. */
type Kind = 'objects' | 'node' | 'template' | 'language' | 'group' | 'user';

// The lists after the CMS objects, in the order of their tabs.
const LIST_KINDS = ['node', 'template', 'language', 'group', 'user'] as const;

// The label of the search field of the lists that have one.
const SEARCH_LABELS: Partial<Record<Kind, string>> = { objects: 'search', group: 'searchGroup', user: 'searchUser' };

/** One row of a list: the reference it answers with, and where the object lies. */
interface Row {
    key: string;
    ref: ContextReference;
    detail?: string;
}

interface CmsReferenceFieldProps {
    sessionId: string;
    /** What may be picked: the field's `x-reference-types` that this field offers. */
    types: readonly CmsReferenceType[];
    /** Called with the picked object's reference. */
    onChange: (reference: ContextReference | undefined) => void;
    /** The id of the field's label. */
    labelledBy: string;
    disabled?: boolean;
}

// The key of a reference in the lists: type, node and id, since ids are node-scoped.
function keyOf(ref: ContextReference): string {
    return `${ref.type}\u0000${ref.node_id ?? ''}\u0000${ref.id}`;
}

// Whether `filter` (lower case) is empty or part of one of `values`: how the search field narrows the groups and users.
function matches(filter: string, values: (string | number | undefined)[]): boolean {
    return filter === '' || values.some((value) => value !== undefined && String(value).toLowerCase().includes(filter));
}

/** A row of a list: a radio, the type's icon, the name and where it lies. */
function RowItem({ row }: { row: Row }) {
    const Icon = REF_ICONS[row.ref.type] ?? AtSignIcon;

    return (
        <label className={styles.row}>
            <Radio value={row.key} />
            <Icon className={styles.rowIcon} size={16} aria-hidden />
            <span className={styles.rowName}>{row.ref.label}</span>
            {row.detail && <span className={styles.rowDetail}>{row.detail}</span>}
        </label>
    );
}

/**
 * A question's field that asks for a CMS object (`InteractionCard`, `form`, or beside a `choice`'s options): a
 * reference field (contract `1.0.0-rc.6`, `format: context-reference`) whose `x-reference-types` name pages, folders,
 * files, images, nodes, templates, languages, groups or users. Each kind it may name is one list, and with more than
 * one there are tabs to switch between them:
 * - CMS objects (page, folder, file, image): a search over the session's node (`Session.context.node_id`), else over
 *   every node, as the composer's @-menu searches (`useCmsSearch`); without text the node's root level. Where a folder
 *   may be named, "Search all folders" opens the advanced folder search (`FolderSearchDialog`).
 * - Nodes: the nodes the user can see. Templates: those of the session's folder (`Session.context.folder_id`), else
 *   of its node's root folder. Languages: those of the session's node, else of every node.
 * - Groups (rc.7, e.g. the group `admin_user` puts a new user in): those the user may add users to. Users: those the
 *   user can see. Both are loaded once and narrowed by the search field, at most `CMS_SEARCH_MAX_ITEMS` rows.
 * The picked object is answered as a `ContextReference`; a CMS object carries its `node_id`, which rc.6 requires. A
 * group or user lies in no node, so it carries none.
 */
export function CmsReferenceField({ sessionId, types, onChange, labelledBy, disabled = false }: CmsReferenceFieldProps) {
    const { t } = useTranslation();
    const searchId = useId();
    const session = useSession(sessionId);
    const nodes = useCmsNodes();
    const sessionNodeId = session.data?.context?.node_id;
    const sessionNode = sessionNodeId === undefined ? undefined : nodes.data?.find(({ id }) => id === sessionNodeId);
    const objectTypes = OBJECT_TYPES.filter((type) => types.includes(type));
    const kinds: Kind[] = [
        ...(objectTypes.length > 0 ? ['objects' as const] : []),
        ...LIST_KINDS.filter((kind) => types.includes(kind)),
    ];
    const [kind, setKind] = useState<Kind>(kinds[0] ?? 'objects');
    const [picked, setPicked] = useState<ContextReference | null>(null);
    const [isFolderSearchOpen, setIsFolderSearchOpen] = useState(false);
    const [search, setSearch] = useState('');
    const query = useDebouncedValue(search.trim(), SEARCH_DELAY_MS);

    // Searched in the session's node once it is known, in every node where the session has none.
    const searchedNodes: CmsNode[] = session.isPending || kind !== 'objects'
        ? []
        : (sessionNodeId === undefined ? (nodes.data ?? []) : (sessionNode ? [sessionNode] : []));
    const objects = useCmsSearch(searchedNodes, query, objectTypes);
    const templateFolderId = kind === 'template' ? (session.data?.context?.folder_id ?? sessionNode?.folderId) : undefined;
    const templates = useCmsTemplates(templateFolderId, sessionNodeId);
    const languageNodeIds = kind !== 'language' || session.isPending
        ? []
        : (sessionNodeId === undefined ? (nodes.data ?? []).map(({ id }) => id) : [sessionNodeId]);
    const languages = useCmsLanguages(languageNodeIds);
    const groups = useCmsAssignableGroups(kind === 'group');
    const users = useCmsUsers(kind === 'user');
    const filter = search.trim().toLowerCase();

    const rows = rowsOf();
    const status = statusOf();
    const pickedKey = picked ? keyOf(picked) : null;
    // A folder picked in the folder search stays on top while the list does not hold it.
    const isPickedListed = pickedKey === null || rows.some(({ key }) => key === pickedKey);

    function rowsOf(): Row[] {
        switch (kind) {
            case 'objects':
                return objects.results.flatMap(({ node, items }) => items.map((item): Row => {
                    const ref: ContextReference = { type: item.type, id: String(item.id), node_id: node.id, label: referenceLabel(item.name), ...(item.path && { path: item.path }) };

                    return { key: keyOf(ref), ref, detail: item.path ?? node.name };
                }));
            case 'node':
                return (nodes.data ?? []).map((node): Row => {
                    const ref: ContextReference = { type: 'node', id: String(node.id), node_id: node.id, label: referenceLabel(node.name) };

                    return { key: keyOf(ref), ref };
                });
            case 'template':
                return sessionNodeId === undefined
                    ? []
                    : (templates.data ?? []).map((template): Row => {
                        const ref: ContextReference = { type: 'template', id: String(template.id), node_id: sessionNodeId, label: referenceLabel(template.name) };

                        return { key: keyOf(ref), ref };
                    });
            case 'language':
                return languages.languages.map((language): Row => {
                    const ref: ContextReference = { type: 'language', id: language.code, label: referenceLabel(language.name) };

                    return { key: keyOf(ref), ref, detail: language.code };
                });
            case 'group':
                return (groups.data ?? [])
                    .filter((group) => matches(filter, [group.id, group.name, group.description]))
                    .slice(0, CMS_SEARCH_MAX_ITEMS)
                    .map((group): Row => {
                        const ref: ContextReference = { type: 'group', id: String(group.id), label: referenceLabel(group.name) };

                        return { key: keyOf(ref), ref, detail: group.description };
                    });
            case 'user':
                return (users.data ?? [])
                    .filter((user) => matches(filter, [user.id, user.firstName, user.lastName, user.login, [user.firstName, user.lastName].filter(Boolean).join(' ')]))
                    .slice(0, CMS_SEARCH_MAX_ITEMS)
                    .map((user): Row => {
                        const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.login || String(user.id);
                        const ref: ContextReference = { type: 'user', id: String(user.id), label: referenceLabel(name) };

                        return { key: keyOf(ref), ref, detail: user.login };
                    });
        }
    }

    function statusOf(): string {
        if (kind === 'template' && !session.isPending && sessionNodeId === undefined) {
            return t('chat.interaction.reference.noNode');
        }

        const isFailed = session.isError || nodes.isError || (kind === 'objects' && objects.isError) || (kind === 'template' && templates.isError)
            || (kind === 'group' && groups.isError) || (kind === 'user' && users.isError);
        const isLoading = session.isPending || nodes.isPending
            || (kind === 'objects' && objects.isLoading)
            || (kind === 'template' && templates.isPending)
            || (kind === 'language' && languages.isPending)
            || (kind === 'group' && groups.isPending)
            || (kind === 'user' && users.isPending);

        if (isFailed) {
            return t('chat.interaction.reference.failed');
        }

        if (isLoading) {
            return t('chat.interaction.reference.loading');
        }

        return rows.length === 0 ? t('chat.interaction.reference.empty') : '';
    }

    function pick(ref: ContextReference) {
        setPicked(ref);
        onChange(ref);
    }

    function pickFolder(node: CmsNode, folder: CmsFolder) {
        setIsFolderSearchOpen(false);
        pick({ type: 'folder', id: String(folder.id), node_id: node.id, label: referenceLabel(folder.name), ...(folder.path && { path: folder.path }) });
    }

    const searchLabel = SEARCH_LABELS[kind];
    const list = (
        <>
            {searchLabel && (
                <>
                    <Label htmlFor={searchId}>{t(`chat.interaction.reference.${searchLabel}`)}</Label>
                    <Input
                        id={searchId}
                        type="search"
                        placeholder={t('chat.interaction.reference.searchPlaceholder')}
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        disabled={disabled}
                    />
                </>
            )}
            <RadioGroup
                aria-label={t(`chat.interaction.reference.${kind}`)}
                value={pickedKey}
                disabled={disabled}
                onValueChange={(key) => {
                    const row = [...rows, ...(picked ? [{ key: keyOf(picked), ref: picked }] : [])].find((found) => found.key === key);

                    if (row) {
                        pick(row.ref);
                    }
                }}
            >
                <div className={styles.rows}>
                    {picked && !isPickedListed && belongsTo(kind, picked) && <RowItem row={{ key: keyOf(picked), ref: picked, detail: picked.path }} />}
                    {!status && rows.map((row) => <RowItem key={row.key} row={row} />)}
                </div>
            </RadioGroup>
            {status && <p className={styles.status} role="status">{status}</p>}
            {kind === 'objects' && objectTypes.includes('folder') && (
                <div className={styles.actions}>
                    <Button variant="ghost" size="sm" disabled={disabled} onClick={() => setIsFolderSearchOpen(true)}>
                        {t('chat.interaction.reference.searchAllFolders')}
                    </Button>
                </div>
            )}
        </>
    );

    return (
        // `disabled` goes to the controls: Base UI's radios do not take it from a disabled fieldset.
        <fieldset className={styles.field} aria-labelledby={labelledBy}>
            {kinds.length > 1
                ? (
                    <Tabs value={kind} onValueChange={(value) => setKind(kinds.find((each) => each === value) ?? kind)}>
                        <TabsList>
                            {kinds.map((each) => <TabsTrigger key={each} value={each}>{t(`chat.interaction.reference.${each}`)}</TabsTrigger>)}
                        </TabsList>
                        <div className={styles.list}>{list}</div>
                    </Tabs>
                )
                : <div className={styles.list}>{list}</div>}
            {isFolderSearchOpen && <FolderSearchDialog initialQuery={search.trim()} onPick={pickFolder} onCancel={() => setIsFolderSearchOpen(false)} />}
        </fieldset>
    );
}

// Whether `ref` belongs to the list of `kind`: CMS objects to the search, the others to their own list.
function belongsTo(kind: Kind, ref: ContextReference): boolean {
    return kind === 'objects' ? OBJECT_TYPES.some((type) => type === ref.type) : kind === ref.type;
}
