import { keepPreviousData, type QueryClient, skipToken, useInfiniteQuery, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';

import { errorMessageKey } from '@shared/helper/errorMapper/errorMapper';
import {
    canPublishCmsPage,
    type CmsItem,
    type CmsItemType,
    type CmsNode,
    isCmsFeatureActive,
    listCmsAssignableGroups,
    listCmsExternalFormTypes,
    listCmsFolders,
    listCmsLanguages,
    listCmsNodePackages,
    listCmsNodes,
    listCmsPackageInternalFiles,
    listCmsTemplates,
    loadCmsFolderNodeId,
    loadCmsMasterNodeId,
    loadCmsPackageInternalFile,
    loadCmsPage,
    loadCmsPageTags,
    saveCmsPackageInternalFile,
    saveCmsPageTag,
    searchCmsItems,
} from '@shared/services/cmsApiService/cmsApiService';
import { HttpError } from '@shared/services/httpService/httpService';
import { useErrorNotificationStore } from '@shared/store/useErrorNotificationStore';

import { applyPlan, type EditPlan, type RefusalReason } from '@/helper/cmsEditable/cmsEditable';
import { type Guideline, guidelineFromFile, guidelinePath, GUIDELINES_DIR, sortGuidelines } from '@/helper/guidelines/guidelines';
import { guidelineDraftKey, useGuidelineDraftStore } from '@/store/useGuidelineDraftStore';

/** Query keys of the CMS server state. */
export const cmsKeys = {
    nodes: () => ['cms', 'nodes'] as const,
    feature: (name: string) => ['cms', 'features', name] as const,
    searches: (nodeId: number, type: CmsItemType) => ['cms', 'nodes', nodeId, 'search', type] as const,
    search: (nodeId: number, type: CmsItemType, query: string, elastic: boolean) => [...cmsKeys.searches(nodeId, type), query, elastic] as const,
    folderLevel: (nodeId: number, folderId: number) => ['cms', 'nodes', nodeId, 'folders', folderId] as const,
    folderSearch: (nodeId: number, folderId: number, query: string) => ['cms', 'nodes', nodeId, 'folder-search', folderId, query] as const,
    images: (node: CmsNode | undefined, query: string) => ['cms', 'nodes', node?.id, 'images', query] as const,
    forms: (node: CmsNode | undefined, query: string) => ['cms', 'nodes', node?.id, 'forms', query] as const,
    externalFormTypes: (nodeId: number) => ['cms', 'nodes', nodeId, 'form-types', 'external'] as const,
    folderPages: (node: CmsNode | undefined, folderId: number | undefined) => ['cms', 'nodes', node?.id, 'folder-pages', folderId] as const,
    page: (id: number, nodeId: number | undefined) => ['cms', 'pages', id, nodeId] as const,
    publishPermission: (id: number, nodeId: number | undefined) => ['cms', 'pages', id, nodeId, 'perm', 'publish'] as const,
    templates: (folderId: number | undefined, nodeId: number | undefined) => ['cms', 'folders', folderId, 'templates', nodeId] as const,
    languages: (nodeId: number) => ['cms', 'nodes', nodeId, 'languages'] as const,
    guidelines: (nodeId: number) => ['cms', 'nodes', nodeId, 'guidelines'] as const,
    folderNode: (folderId: number) => ['cms', 'folders', folderId, 'node'] as const,
    packageFile: (packageName: string, path: string) => ['cms', 'packages', packageName, 'files-internal', path] as const,
    packageGuidelines: (packageName: string) => ['cms', 'packages', packageName, 'guidelines'] as const,
    tasks: () => ['cms', 'tasks'] as const,
    // Under the tasks, so reading the tasks again also counts again.
    brokenLinkPages: () => [...cmsKeys.tasks(), 'broken-link-pages'] as const,
    users: () => ['cms', 'users'] as const,
    assignableGroups: () => ['cms', 'groups', 'assignable'] as const,
};

/**
 * Whether the CMS feature `name` is on (`isCmsFeatureActive`); it changes only with the CMS
 * configuration, so 5 minutes fresh. Not retried: a failed request counts as off.
 */
export function useCmsFeature(name: string) {
    return useQuery({ queryKey: cmsKeys.feature(name), queryFn: () => isCmsFeatureActive(name), staleTime: 5 * 60 * 1000, retry: false });
}

/**
 * The CMS nodes the user can see (`listCmsNodes`); they rarely change, so 5 minutes fresh. With `enabled: false`
 * nothing is requested (e.g. an image picker without a node).
 */
export function useCmsNodes({ enabled = true }: { enabled?: boolean } = {}) {
    return useQuery({ queryKey: cmsKeys.nodes(), queryFn: listCmsNodes, staleTime: 5 * 60 * 1000, enabled });
}

/**
 * The languages of the nodes `nodeIds` (`listCmsLanguages`), each code once, in the order the nodes list
 * them; like the nodes, 5 minutes fresh. `isPending` while any node's list is still loading.
 */
export function useCmsLanguages(nodeIds: number[]) {
    return useQueries({
        queries: nodeIds.map((nodeId) => ({
            queryKey: cmsKeys.languages(nodeId),
            queryFn: ({ signal }: { signal: AbortSignal }) => listCmsLanguages(nodeId, signal),
            staleTime: 5 * 60 * 1000,
        })),
        combine: (results) => ({
            languages: results
                .flatMap((result) => result.data ?? [])
                .filter((language, index, all) => all.findIndex(({ code }) => code === language.code) === index),
            isPending: results.some((result) => result.isPending),
        }),
    });
}

/**
 * Whether a form is external, by the external form types of the nodes `nodeIds` (`listCmsExternalFormTypes`); like the
 * nodes, 5 minutes fresh. `isExternal(nodeId, formType)` is `false` while a node's types are not known or could not be
 * loaded: the mark is informational (contract `ContextReference.external`), a write to an external form is refused by
 * the CMS whatever the UI says.
 */
export function useCmsExternalFormTypes(nodeIds: number[]) {
    return useQueries({
        queries: nodeIds.map((nodeId) => ({
            queryKey: cmsKeys.externalFormTypes(nodeId),
            queryFn: ({ signal }: { signal: AbortSignal }) => listCmsExternalFormTypes(nodeId, signal),
            staleTime: 5 * 60 * 1000,
        })),
        combine: (results) => {
            const byNode = new Map(nodeIds.map((nodeId, index) => [nodeId, results[index]?.data] as const));

            return {
                isExternal: (nodeId: number, formType: string | undefined) => formType !== undefined && byNode.get(nodeId)?.has(formType) === true,
            };
        },
    });
}

/** One node's search result: the node and what it found. */
export interface CmsNodeResult {
    node: CmsNode;
    items: CmsItem[];
}

// How long a node's root level counts as fresh; a search is asked anew every time.
const ROOT_LEVEL_STALE_MS = 60 * 1000;

// The objects of the last search for text answered in the node `nodeId` for `type`, if any.
// `useQueries` starts every new key without data, so the query client's cache is asked instead.
function lastSearchAnswer(queryClient: QueryClient, nodeId: number, type: CmsItemType): CmsItem[] | undefined {
    const [last] = queryClient.getQueryCache()
        .findAll({ queryKey: cmsKeys.searches(nodeId, type) })
        .filter((cached) => cached.queryKey[5] !== '' && cached.state.data !== undefined)
        .sort((first, second) => second.state.dataUpdatedAt - first.state.dataUpdatedAt);

    return last?.state.data as CmsItem[] | undefined;
}

/**
 * The objects of `types` in every node of `nodes` (`searchCmsItems`), one query per node and type:
 * for an empty `query` those on the node's root level, otherwise those that match it, with
 * Elasticsearch while the CMS feature `elasticsearch` is on; a query waits until that is known.
 * `results` holds the nodes answered so far, in the order of `nodes`, each with its objects in the
 * order of `types`. While a search for new text runs, the last answer for the same node and type
 * stands in (`isStale`); `isLoading` holds until every query has answered.
 */
export function useCmsSearch(nodes: CmsNode[], query: string, types: readonly CmsItemType[]) {
    const queryClient = useQueryClient();
    const elasticFeature = useCmsFeature('elasticsearch');
    const elastic = elasticFeature.data === true;
    const pairs = nodes.flatMap((node) => types.map((type) => ({ node, type })));

    return useQueries({
        queries: pairs.map(({ node, type }) => ({
            queryKey: cmsKeys.search(node.id, type, query, elastic),
            queryFn: ({ signal }: { signal: AbortSignal }) => searchCmsItems(node, type, query, { elastic, signal }),
            enabled: query === '' || !elasticFeature.isPending,
            staleTime: query === '' ? ROOT_LEVEL_STALE_MS : 0,
            placeholderData: () => (query === '' ? undefined : lastSearchAnswer(queryClient, node.id, type)),
        })),
        combine: (queries) => ({
            results: nodes.flatMap((node): CmsNodeResult[] => {
                const answered = pairs.flatMap((pair, index) => (pair.node === node ? [queries[index]?.data] : []));
                const items = answered.flatMap((found) => found ?? []);

                return answered.some(Boolean) ? [{ node, items }] : [];
            }),
            isLoading: (query !== '' && elasticFeature.isPending) || queries.some((result) => result.isLoading || result.isPlaceholderData),
            isStale: queries.some((result) => result.isPlaceholderData),
            isError: queries.some((result) => result.isError),
        }),
    });
}

/** How many folders of one level the folder search shows at a time. */
export const FOLDER_LEVEL_PAGE_SIZE = 60;

/** How many folders the folder search shows for a text. */
export const FOLDER_SEARCH_MAX_ITEMS = 50;

/**
 * The folders in the folder `folderId` of the node `nodeId` (`listCmsFolders`), `FOLDER_LEVEL_PAGE_SIZE`
 * at a time: `fetchNextPage` loads the next ones while `hasNextPage`. A minute fresh, like a node's
 * root level. Nothing is asked without both ids.
 */
export function useCmsFolderLevel(nodeId: number | undefined, folderId: number | undefined) {
    return useInfiniteQuery({
        queryKey: cmsKeys.folderLevel(nodeId ?? 0, folderId ?? 0),
        queryFn: nodeId === undefined || folderId === undefined
            ? skipToken
            : ({ pageParam, signal }) => listCmsFolders(nodeId, folderId, { skipCount: pageParam, maxItems: FOLDER_LEVEL_PAGE_SIZE, signal }),
        initialPageParam: 0,
        getNextPageParam: (last, pages) => (last.hasMore ? pages.length * FOLDER_LEVEL_PAGE_SIZE : undefined),
        staleTime: ROOT_LEVEL_STALE_MS,
    });
}

/**
 * The first `FOLDER_SEARCH_MAX_ITEMS` folders of `node` that `listCmsFolders` finds for `query`, and
 * how many it found in all; nothing is asked for an empty `query`. While a new text is searched, the
 * last answer stands in (`isPlaceholderData`).
 */
export function useCmsFolderSearch(node: CmsNode | undefined, query: string) {
    const nodeId = node?.id;
    const rootFolderId = node?.folderId;

    return useQuery({
        queryKey: cmsKeys.folderSearch(nodeId ?? 0, rootFolderId ?? 0, query),
        queryFn: nodeId === undefined || rootFolderId === undefined || query === ''
            ? skipToken
            : ({ signal }) => listCmsFolders(nodeId, rootFolderId, { search: query, maxItems: FOLDER_SEARCH_MAX_ITEMS, signal }),
        placeholderData: keepPreviousData,
    });
}

/**
 * The images in `node` that match `query` (`searchCmsItems`, images only); an empty query lists all
 * of the node's images, also those below its root folder (`recursive`). Off while there is no node.
 */
export function useCmsImages(node: CmsNode | undefined, query: string) {
    return useQuery({
        queryKey: cmsKeys.images(node, query),
        queryFn: node ? ({ signal }) => searchCmsItems(node, 'image', query, { recursive: true, signal }) : skipToken,
    });
}

/**
 * The forms in `node` that match `query` (`searchCmsItems`, forms only); an empty query lists all of the node's forms,
 * also those below its root folder (`recursive`), as `useCmsImages` does. Off while there is no node.
 */
export function useCmsForms(node: CmsNode | undefined, query: string) {
    return useQuery({
        queryKey: cmsKeys.forms(node, query),
        queryFn: node ? ({ signal }) => searchCmsItems(node, 'form', query, { recursive: true, signal }) : skipToken,
    });
}

/**
 * The pages directly in the folder `folderId` of `node` (`searchCmsItems` with that folder, pages only,
 * not recursive). Off while the node or the folder is not known.
 */
export function useCmsFolderPages(node: CmsNode | undefined, folderId: number | undefined) {
    return useQuery({
        queryKey: cmsKeys.folderPages(node, folderId),
        queryFn: node && folderId !== undefined ? ({ signal }) => searchCmsItems(node, 'page', '', { folderId, signal }) : skipToken,
    });
}

/** The page `id` as the CMS has it now (`loadCmsPage`); each mount loads it again, so the page settings show its current values. */
export function useCmsPage(id: number, nodeId: number | undefined) {
    return useQuery({
        queryKey: cmsKeys.page(id, nodeId),
        queryFn: ({ signal }) => loadCmsPage(id, nodeId, signal),
    });
}

/** How a direct edit ended: saved in the CMS, nothing to save, or why it could not be saved. */
export type CmsEditResult = 'saved' | 'unchanged' | { refused: RefusalReason };

/**
 * Saves an edit made in the preview directly in the CMS, without GenAIx: loads the page's tags as the CMS
 * has them now (`loadCmsPageTags`), applies the edit's plan to them (`applyPlan`) and saves the one tag
 * it changes (`saveCmsPageTag`). A refused plan loads nothing; an unchanged value saves nothing. A failed
 * request is the mutation's error and shows an error notification naming the CMS's reason.
 */
export function useSaveCmsEdit() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: async ({ pageId, nodeId, plan }: { pageId: number; nodeId: number | undefined; plan: EditPlan }): Promise<CmsEditResult> => {
            if (plan.kind === 'refused') {
                return { refused: plan.reason };
            }

            const result = applyPlan(await loadCmsPageTags(pageId, nodeId), plan);

            if ('tag' in result) {
                await saveCmsPageTag(pageId, result.tag);

                return 'saved';
            }

            return 'unchanged' in result ? 'unchanged' : result;
        },
        onSuccess: (result, { pageId, nodeId }) => {
            if (result === 'saved') {
                void queryClient.invalidateQueries({ queryKey: cmsKeys.page(pageId, nodeId) });
            }
        },
        onError: (error) => {
            useErrorNotificationStore.getState().addError({ messageKey: 'preview.save.failed', detailKey: errorMessageKey(error) });
        },
    });
}

/**
 * Whether the current CMS user may publish every one of `pages` (`canPublishCmsPage`, one query per
 * page). `false` while a permission is still loading or could not be read, so nothing is offered that
 * the user may not do; `true` for no pages.
 */
export function useCanPublishCmsPages(pages: readonly { id: number; node_id?: number }[]): boolean {
    return useQueries({
        queries: pages.map(({ id, node_id: nodeId }) => ({
            queryKey: cmsKeys.publishPermission(id, nodeId),
            queryFn: ({ signal }: { signal: AbortSignal }) => canPublishCmsPage(id, nodeId, signal),
        })),
        combine: (results) => results.every(({ data }) => data === true),
    });
}

/**
 * Whether the current CMS user may publish `page` (`canPublishCmsPage`, the query `useCanPublishCmsPages`
 * shares); `undefined` while it loads, when it could not be read, and without a page.
 */
export function useCanPublishCmsPage(page: { id: number; node_id?: number } | undefined): boolean | undefined {
    return useQuery({
        queryKey: cmsKeys.publishPermission(page?.id ?? 0, page?.node_id),
        queryFn: page ? ({ signal }) => canPublishCmsPage(page.id, page.node_id, signal) : skipToken,
    }).data;
}

/** The templates linked to the folder `folderId` (`listCmsTemplates`); off while the folder is not known. */
export function useCmsTemplates(folderId: number | undefined, nodeId: number | undefined) {
    return useQuery({
        queryKey: cmsKeys.templates(folderId, nodeId),
        queryFn: folderId === undefined ? skipToken : ({ signal }) => listCmsTemplates(folderId, nodeId, signal),
    });
}

// The packages of the node `nodeId`; a channel has none of its own (`405`), its master node's apply.
async function listGuidelinePackages(nodeId: number, signal: AbortSignal) {
    try {
        return await listCmsNodePackages(nodeId, signal);
    } catch (error) {
        if (error instanceof HttpError && error.status === 405) {
            return listCmsNodePackages(await loadCmsMasterNodeId(nodeId, signal), signal);
        }

        throw error;
    }
}

// The guidelines of the package `packageName`: the files in its `files-internal/guidelines/` that are
// named as guidelines (`guidelineFromFile`), unsorted.
async function listCmsPackageGuidelines(packageName: string, signal: AbortSignal): Promise<Guideline[]> {
    const files = await listCmsPackageInternalFiles(packageName, GUIDELINES_DIR, signal);

    return files.flatMap((file) => (file.directory ? [] : guidelineFromFile(packageName, file.name) ?? []));
}

// Every guideline of the node `nodeId` (of its master node for a channel): those of each of its
// packages (`listCmsPackageGuidelines`), by priority.
async function listCmsGuidelines(nodeId: number, signal: AbortSignal): Promise<Guideline[]> {
    const packages = await listGuidelinePackages(nodeId, signal);
    const perPackage = await Promise.all(packages.map(({ name }) => listCmsPackageGuidelines(name, signal)));

    return sortGuidelines(perPackage.flat());
}

/**
 * The guidelines of the node `nodeId`, default and available ones, by priority (`listCmsGuidelines`).
 * Asked anew on every mount, as a Chief Content Creator may have added or renamed one meanwhile. Off
 * without a node.
 */
export function useCmsGuidelines(nodeId: number | undefined) {
    return useQuery({
        queryKey: cmsKeys.guidelines(nodeId ?? 0),
        queryFn: nodeId === undefined ? skipToken : ({ signal }) => listCmsGuidelines(nodeId, signal),
    });
}

/**
 * The guidelines of the package `packageName` (`listCmsPackageGuidelines`), by priority: enough to find
 * one guideline, whose id names its package, without the session's node. Asked anew on every mount, as
 * the agent may have written one meanwhile. Off without a package.
 */
export function useCmsPackageGuidelines(packageName: string | undefined) {
    return useQuery({
        queryKey: cmsKeys.packageGuidelines(packageName ?? ''),
        queryFn: packageName === undefined ? skipToken : async ({ signal }) => sortGuidelines(await listCmsPackageGuidelines(packageName, signal)),
    });
}

/** The node of the folder `folderId` (`loadCmsFolderNodeId`); a folder stays in its node. Off without a folder. */
export function useCmsFolderNodeId(folderId: number | undefined) {
    return useQuery({
        queryKey: cmsKeys.folderNode(folderId ?? 0),
        queryFn: folderId === undefined ? skipToken : ({ signal }) => loadCmsFolderNodeId(folderId, signal),
        staleTime: Infinity,
    });
}

/**
 * The text of the guideline `guideline` (`loadCmsPackageInternalFile`). Asked anew on every mount and
 * whenever `invalidate`d, as the agent may have written it meanwhile. Off without a guideline.
 */
export function useCmsGuidelineText(guideline: Guideline | undefined) {
    return useQuery({
        queryKey: cmsKeys.packageFile(guideline?.package ?? '', guideline ? guidelinePath(guideline) : ''),
        queryFn: guideline === undefined ? skipToken : ({ signal }) => loadCmsPackageInternalFile(guideline.package, guidelinePath(guideline), signal),
    });
}

/**
 * Writes the text of a guideline (`saveCmsPackageInternalFile`), directly through the CMS, not through
 * the agent; the saved text goes into the cache that `useCmsGuidelineText` reads, and its draft
 * (`useGuidelineDraftStore`) is dropped, also when the editor is gone by then. A failure is an error
 * notification and keeps the draft. Not retried: the user saves again.
 */
export function useSaveCmsGuideline() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ guideline, text }: { guideline: Guideline; text: string }) => saveCmsPackageInternalFile(guideline.package, guidelinePath(guideline), text),
        onSuccess: (_result, { guideline, text }) => {
            queryClient.setQueryData(cmsKeys.packageFile(guideline.package, guidelinePath(guideline)), text);
            useGuidelineDraftStore.getState().setDraft(guidelineDraftKey(guideline.package, guidelinePath(guideline)), undefined);
        },
        onError: (error) => {
            useErrorNotificationStore.getState().addError({ messageKey: 'guidelineEditor.saveFailed', detailKey: errorMessageKey(error) });
        },
        retry: false,
    });
}

/** The groups the user may add users to (`listCmsAssignableGroups`); not retried, since it fails without permission. */
export function useCmsAssignableGroups(enabled: boolean) {
    return useQuery({ queryKey: cmsKeys.assignableGroups(), queryFn: ({ signal }) => listCmsAssignableGroups(signal), enabled, retry: false });
}
