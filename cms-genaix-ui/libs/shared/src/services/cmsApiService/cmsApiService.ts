import { HttpError, httpRequest, toHttpError } from '@shared/services/httpService/httpService';

/**
 * `responseInfo.responseCode` of a CMS REST response, which CMS REST responses carry alongside the
 * HTTP status (`.claude/contracts/genaix-docs/04-mcp-scope.md`, §2.5).
 */
export type CmsResponseCode =
    | 'AUTHREQUIRED'
    | 'PERMISSION'
    | 'NOTFOUND'
    | 'INVALIDDATA'
    | 'LOCKED'
    | 'MAINTENANCEMODE'
    | 'NOTLICENSED'
    | 'FAILURE';

/** A CMS API token of the current CMS user, as returned by `POST /rest/admin/token`: the token plus its metadata. */
export interface CmsTokenInfo {
    token: string;
    id: number;
    userId: number;
    name: string;
    /** Creation time, Unix timestamp in seconds. */
    cdate: number;
    /** Unix timestamp in seconds; `0` means never. */
    expires: number;
    /** Unix timestamp in seconds; `0` means never used. */
    lastUsed: number;
    valid: boolean;
}

// How long a CMS API token is valid: 24 hours, the guide's default for a session token
// (09-integration-guide.md, "Creating the CMS API token for a session").
const CMS_TOKEN_LIFETIME_S = 24 * 60 * 60;

/**
 * Requests a CMS API token for the current CMS user, authenticated by the browser's own CMS session
 * cookie: `POST /rest/admin/token` with `{ name, expires, pruneOnExpiry: true }`, valid for 24 hours;
 * with `pruneOnExpiry` the CMS deletes the token itself once it has expired (09-integration-guide.md,
 * "Creating the CMS API token for a session"). Returns the token and its metadata, `expires` being
 * the value sent (a Unix timestamp in seconds), so a caller can register the token until exactly then.
 */
export async function createCmsToken(name: string): Promise<CmsTokenInfo> {
    // Relative, so it is same-origin on whichever CMS host serves the UI. In development the Vite dev
    // server forwards it (see `vite.config.ts`).
    const CMS_TOKEN_URL = '/rest/admin/token';
    // The CMS takes `expires` as a Unix timestamp in seconds, the clock gives milliseconds.
    const expires = Math.floor(Date.now() / 1000) + CMS_TOKEN_LIFETIME_S;
    const created = await httpRequest<CmsTokenInfo>(CMS_TOKEN_URL, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, expires, pruneOnExpiry: true }),
    });

    return { ...created, expires };
}

// The same-origin request the CMS REST API answers with the browser's own CMS session cookie.
const CMS_GET: RequestInit = { credentials: 'same-origin', headers: { Accept: 'application/json' } };

/** The logged-in CMS user (`GET /rest/user/me`), as far as the workspace needs it. */
export interface CmsUser {
    id: number;
    login: string;
    firstName: string;
    lastName: string;
}

/**
 * A CMS login that did not succeed: `POST /rest/auth/login` answered with a `responseInfo.responseCode`
 * other than `OK` (`NOTFOUND` for wrong credentials, `MAINTENANCEMODE`, `FAILURE`), or
 * `GET /rest/auth/ssologin` answered with such a code instead of a session id.
 */
export class CmsLoginError extends Error {
    readonly responseCode: string;

    constructor(responseCode: string) {
        super(`CMS login failed: ${responseCode}`);
        this.name = 'CmsLoginError';
        this.responseCode = responseCode;
    }
}

/**
 * The CMS user of the browser's CMS session cookie: `GET /rest/user/me`. `null` while there is no
 * valid session: the CMS answers `401` for a missing or expired cookie.
 */
export async function getCmsUser(): Promise<CmsUser | null> {
    try {
        const { user } = await httpRequest<{ user?: CmsUser }>('/rest/user/me', CMS_GET);

        return user ?? null;
    } catch (error) {
        if (error instanceof HttpError && error.status === 401) {
            return null;
        }

        throw error;
    }
}

/** A CMS group, as far as the workspace needs it. In the CMS a user's role is the groups they are in. */
export interface CmsGroup {
    id: number;
    name: string;
    description?: string;
}

/**
 * The groups of the logged-in CMS user: `GET /rest/user/me?groups=true` (without `groups` the CMS leaves
 * them out). An answer with a `responseInfo.responseCode` other than `OK` is thrown as an `HttpError`.
 */
export async function getCmsUserGroups(): Promise<CmsGroup[]> {
    const url = '/rest/user/me?groups=true';
    const response = await httpRequest<{ responseInfo?: { responseCode?: string }; user?: { groups?: CmsGroup[] } }>(url, CMS_GET);

    if (response.responseInfo?.responseCode !== 'OK') {
        throw new HttpError(url, 200, response);
    }

    return response.user?.groups ?? [];
}

/**
 * The groups the logged-in CMS user may add users to: `GET /rest/group?permitted=userassignment`. The CMS lists only
 * the user's own groups and those below them, the only ones `create_user` and `assign_user_to_group` can use.
 */
export async function listCmsAssignableGroups(signal?: AbortSignal): Promise<CmsGroup[]> {
    const params = new URLSearchParams({ permitted: 'userassignment' });
    const { items } = await httpRequest<{ items?: CmsGroup[] }>(`/rest/group?${params}`, { ...CMS_GET, signal });

    return items ?? [];
}

/**
 * Logs in with user name and password, as the editor and admin UI do: `POST /rest/auth/login`. The
 * CMS sets the session cookie itself. It answers `200` for a refused login too, with the reason in
 * `responseInfo.responseCode`, which is thrown as a `CmsLoginError`.
 */
export async function loginToCms(login: string, password: string): Promise<CmsUser> {
    const response = await httpRequest<{ responseInfo?: { responseCode?: string }; user?: CmsUser }>('/rest/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ login, password }),
    });
    const responseCode = response.responseInfo?.responseCode ?? 'FAILURE';

    if (responseCode !== 'OK' || !response.user) {
        throw new CmsLoginError(responseCode);
    }

    return response.user;
}

/** Ends the CMS session: `POST /rest/auth/logout`, which also deletes the session cookie. */
export async function logoutFromCms(): Promise<void> {
    await httpRequest<unknown>('/rest/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json' } });
}

/**
 * The UI language of the CMS session, e.g. `de`: `GET /rest/i18n/get`. A new session starts with the
 * language the user chose last in the CMS's own UI. An answer with a `responseInfo.responseCode` other
 * than `OK`, or without a language, is thrown as an `HttpError`.
 */
export async function getCmsUiLanguage(): Promise<string> {
    const url = '/rest/i18n/get';
    const response = await httpRequest<{ responseInfo?: { responseCode?: string }; code?: string }>(url, CMS_GET);

    if (response.responseInfo?.responseCode !== 'OK' || !response.code) {
        throw new HttpError(url, 200, response);
    }

    return response.code;
}

/** The Keycloak settings the CMS offers its UIs (`GET /rest/keycloak`, the `cms-keycloak` module). */
export interface CmsKeycloakConfig {
    'auth-server-url': string;
    realm: string;
    resource: string;
    /** `keycloak.show_sso_button`: offer SSO as a button next to the login form instead of redirecting at once. */
    showSSOButton?: boolean;
}

/** The CMS's Keycloak settings, or `null` when it has none: `404` while the feature is off or not installed. */
export async function getCmsKeycloakConfig(): Promise<CmsKeycloakConfig | null> {
    try {
        return await httpRequest<CmsKeycloakConfig>('/rest/keycloak', CMS_GET);
    } catch (error) {
        if (error instanceof HttpError && error.status === 404) {
            return null;
        }

        throw error;
    }
}

/**
 * Turns a Keycloak access token into a CMS session, as the editor and admin UI do:
 * `GET /rest/auth/ssologin` with `Authorization: Bearer`. The CMS sets the session cookie and answers
 * the session id as plain text; anything else is the response code of a refused login, thrown as a
 * `CmsLoginError`.
 */
export async function ssoLoginToCms(accessToken: string): Promise<void> {
    const url = '/rest/auth/ssologin';
    const response = await fetch(url, {
        credentials: 'same-origin',
        headers: { Accept: 'text/plain', Authorization: `Bearer ${accessToken}` },
    });

    if (!response.ok) {
        throw await toHttpError(url, response);
    }

    const result = (await response.text()).trim();

    if (!/^\d+$/.test(result)) {
        throw new CmsLoginError(result || 'FAILURE');
    }
}

/**
 * A CMS node (`GET /rest/node`), as far as the composer needs it. `folderId` is its root folder. A
 * channel (`type: 'channel'`) names the node or channel it inherits from in `inheritedFromName`.
 */
export interface CmsNode {
    id: number;
    name: string;
    folderId: number;
    type?: 'node' | 'channel';
    inheritedFromName?: string;
    /** The node's website, with its protocol, e.g. `https://www.example.com` (the CMS adds `http(s)://` to the host name). */
    host?: string;
    /** The content repository the node publishes into; `0` or absent for none. */
    contentRepositoryId?: number;
}

/** The CMS object types `searchCmsItems` finds. */
export type CmsItemType = 'page' | 'folder' | 'file' | 'image' | 'form';

/** The CMS object types the composer's @-menu searches. */
export const CMS_ITEM_TYPES: readonly CmsItemType[] = ['page', 'folder', 'image', 'form'];

/** A page, folder, image, file or form listed by `searchCmsItems`, as far as the composer and the reference fields need it. */
export interface CmsItem {
    id: number;
    name: string;
    type: CmsItemType;
    /** The folder path, e.g. `/Campaigns/`; not every type carries it. */
    path?: string;
    /** A form's type, which says whether it is external (`listCmsExternalFormTypes`). */
    formType?: string;
}

/** The nodes the current CMS user can see: `GET /rest/node`. */
export async function listCmsNodes(): Promise<CmsNode[]> {
    const { items } = await httpRequest<{ items?: CmsNode[] }>('/rest/node', CMS_GET);

    return items ?? [];
}

/**
 * Whether the CMS feature `name` is on: `GET /rest/admin/features/{name}`, as the editor UI asks for
 * `elasticsearch`. The CMS answers every user, and `activated: false` for a feature it does not know.
 */
export async function isCmsFeatureActive(name: string): Promise<boolean> {
    const { activated } = await httpRequest<{ activated?: boolean }>(`/rest/admin/features/${encodeURIComponent(name)}`, CMS_GET);

    return activated === true;
}

/** How many objects one node returns for one search. */
export const CMS_SEARCH_MAX_ITEMS = 20;

// The fields `*query*` is looked for in, per type, as in the editor UI's search (`allFilterAdd` in
// `cms-ui/apps/editor-ui/.../query-assembler-elasticsearch.service.ts`).
const ELASTIC_WILDCARD_FIELDS: Record<CmsItemType, readonly string[]> = {
    page: ['niceUrl', 'filename', 'name.raw'],
    folder: ['name.raw'],
    image: ['filename', 'name.raw'],
    file: ['filename', 'name.raw'],
    form: ['name.raw'],
};

// The Elasticsearch query of the editor UI's search: `query` in name (weighted twice), path,
// description and content, or as part of the names and file names. Unlike there, the words also
// match with a typo (`fuzziness`), and a number also finds the object of that id, as `getItems` does.
function elasticQuery(type: CmsItemType, query: string) {
    const part = `*${query.toLowerCase().replace(/[\\*?]/g, '\\$&')}*`;
    const should: unknown[] = [
        { multi_match: { fields: ['name^2', 'path', 'description', 'content'], query, fuzziness: 'AUTO' } },
        ...ELASTIC_WILDCARD_FIELDS[type].map((field) => ({ wildcard: { [field]: { value: part, boost: field === 'niceUrl' ? 1 : 2 } } })),
    ];

    if (/^\d+$/.test(query)) {
        should.push({ term: { id: Number(query) } });
    }

    return { query: { bool: { must: [{ bool: { should } }] } }, from: 0, size: CMS_SEARCH_MAX_ITEMS, _source: false };
}

/**
 * The objects of `type` below the root folder of `node` that Elasticsearch finds for `query`, best
 * first: `POST /rest/elastic/{type}/_search` with `nodeId`, `folderId` and `recursive`, as the editor
 * UI searches (feature `elasticsearch`). The CMS answers the objects in `hits.hits[]._object`.
 */
export async function elasticSearchCmsItems(node: CmsNode, type: CmsItemType, query: string, signal?: AbortSignal): Promise<CmsItem[]> {
    const params = new URLSearchParams({ nodeId: String(node.id), folderId: String(node.folderId), recursive: 'true' });
    const { hits } = await httpRequest<{ hits?: { hits?: { _object?: CmsItem }[] } }>(`/rest/elastic/${type}/_search?${params}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(elasticQuery(type, query)),
        signal,
    });

    return (hits?.hits ?? []).flatMap(({ _object: item }) => (item ? [item] : []));
}

/**
 * The objects of `type` in `node`: for an empty `query` those directly in its root folder, otherwise
 * those below it that match `query` (recursive). At most `CMS_SEARCH_MAX_ITEMS`. With `elastic`, a
 * query goes to Elasticsearch (`elasticSearchCmsItems`), and only if that fails to the search below,
 * which matches id, name or description: folders from `GET /rest/folder/getFolders/{root folder}`,
 * pages, images and files from `GET /rest/folder/getItems/{root folder}`, which leaves out folders. With
 * `recursive`, an empty `query` lists the objects below the root folder too, not only those in it.
 * With `folderId`, that folder of the node takes the root folder's place.
 */
export async function searchCmsItems(
    node: CmsNode,
    type: CmsItemType,
    query: string,
    { elastic = false, recursive = false, folderId = node.folderId, signal }: { elastic?: boolean; recursive?: boolean; folderId?: number; signal?: AbortSignal } = {},
): Promise<CmsItem[]> {
    if (type === 'form') {
        return searchCmsForms(node, query, { elastic, recursive, folderId, signal });
    }

    if (elastic && query !== '') {
        try {
            return await elasticSearchCmsItems(node, type, query, signal);
        } catch (error) {
            if (signal?.aborted) {
                throw error;
            }

            console.warn('Elasticsearch search failed, searching without it.', error);
        }
    }

    const params = new URLSearchParams({ nodeId: String(node.id), maxItems: String(CMS_SEARCH_MAX_ITEMS) });

    if (query !== '') {
        params.set('search', query);
    }

    if (query !== '' || recursive) {
        params.set('recursive', 'true');
    }

    if (type === 'folder') {
        const { folders } = await httpRequest<{ folders?: CmsItem[] }>(`/rest/folder/getFolders/${folderId}?${params}`, { ...CMS_GET, signal });

        return folders ?? [];
    }

    params.set('type', type);

    const { items } = await httpRequest<{ items?: CmsItem[] }>(`/rest/folder/getItems/${folderId}?${params}`, { ...CMS_GET, signal });

    return items ?? [];
}

/**
 * The forms of `node`, as `searchCmsItems` lists the other types: `GET /rest/form` in `folderId` (the root folder by
 * default; `recursive` for a query or on request), its query in `q`, or Elasticsearch where it is on. A `FormModel`
 * carries no `type`, so every hit gets `form`. A node without the Forms feature answers `405`
 * (`FeatureRequiredException`), which means it has no forms rather than that the search failed.
 */
async function searchCmsForms(
    node: CmsNode,
    query: string,
    { elastic, recursive, folderId, signal }: { elastic: boolean; recursive: boolean; folderId: number; signal?: AbortSignal },
): Promise<CmsItem[]> {
    const asForms = (items: CmsItem[]) => items.map((item): CmsItem => ({ ...item, type: 'form' }));

    if (elastic && query !== '') {
        try {
            return asForms(await elasticSearchCmsItems(node, 'form', query, signal));
        } catch (error) {
            if (signal?.aborted) {
                throw error;
            }

            console.warn('Elasticsearch search failed, searching without it.', error);
        }
    }

    const params = new URLSearchParams({ folderId: String(folderId), pageSize: String(CMS_SEARCH_MAX_ITEMS) });

    if (query !== '') {
        params.set('q', query);
    }

    if (query !== '' || recursive) {
        params.set('recursive', 'true');
    }

    try {
        const { items } = await httpRequest<{ items?: CmsItem[] }>(`/rest/form?${params}`, { ...CMS_GET, signal });

        return asForms(items ?? []);
    } catch (error) {
        if (error instanceof HttpError && error.status === 405) {
            return [];
        }

        throw error;
    }
}

/**
 * The form types of the node `nodeId` that are external (`GET /rest/form/types?external=true`): a form of one of them
 * was made in the CMS by an external system (`FormTypeConfigurationModel.external`, as the CMS MCP reads it).
 */
export async function listCmsExternalFormTypes(nodeId: number, signal?: AbortSignal): Promise<Set<string>> {
    const params = new URLSearchParams({ nodeId: String(nodeId), external: 'true' });
    const { items } = await httpRequest<{ items?: { type?: string }[] }>(`/rest/form/types?${params}`, { ...CMS_GET, signal });

    return new Set((items ?? []).flatMap(({ type }) => (type ? [type] : [])));
}

/**
 * A folder as `GET /rest/folder/getFolders` lists it, as far as the folder search needs it. `path`
 * runs from the node's root folder to the folder itself, e.g. `/Website/Products/Cloud/`; `inherited`
 * is `false` for a folder of the node itself, in a channel for one local to the channel.
 */
export interface CmsFolder {
    id: number;
    name: string;
    path?: string;
    hasSubfolders: boolean;
    inherited: boolean;
}

/** A page of folders and how many there are in all. */
export interface CmsFolderPage {
    folders: CmsFolder[];
    /** All folders listed or found, not only those on this page. */
    total: number;
    hasMore: boolean;
}

/**
 * The folders in the folder `folderId` of the node `nodeId`, sorted by name: `GET /rest/folder/getFolders/{folderId}`
 * with `nodeId` (multichannelling), `skipCount` and `maxItems`. With `search`, those below it whose id,
 * name or description contains `search` (`recursive`). The CMS leaves out folders the user may not
 * view, and answers how many there are in all (`numItems`) and whether more follow (`hasMoreItems`).
 */
export async function listCmsFolders(
    nodeId: number,
    folderId: number,
    { search = '', skipCount = 0, maxItems, signal }: { search?: string; skipCount?: number; maxItems: number; signal?: AbortSignal },
): Promise<CmsFolderPage> {
    const params = new URLSearchParams({ nodeId: String(nodeId), skipCount: String(skipCount), maxItems: String(maxItems) });

    if (search !== '') {
        params.set('search', search);
        params.set('recursive', 'true');
    }

    const response = await httpRequest<{ folders?: CmsFolder[]; numItems?: number; hasMoreItems?: boolean }>(
        `/rest/folder/getFolders/${folderId}?${params}`,
        { ...CMS_GET, signal },
    );
    const folders = response.folders ?? [];

    return { folders, total: response.numItems ?? folders.length, hasMore: response.hasMoreItems === true };
}

/**
 * A page's properties as `GET /rest/page/load/{id}` returns them (`rest/model/Page.java`), as far as the
 * page settings need them. `cdate` and `edate` are unix seconds.
 */
export interface CmsPage {
    id: number;
    name: string;
    fileName?: string;
    description?: string;
    niceUrl?: string;
    priority?: number;
    templateId?: number;
    folderId: number;
    language?: string;
    cdate: number;
    edate: number;
    /** Where the page lies on the node's website, e.g. `/Content.Node/news/page.html`; filled whatever the CMS's features. */
    publishPath?: string;
}

/** The page `id`, in `nodeId` if given: `GET /rest/page/load/{id}`, read only (no `update`, so it is not locked). */
export async function loadCmsPage(id: number, nodeId?: number, signal?: AbortSignal): Promise<CmsPage> {
    const params = nodeId === undefined ? '' : `?${new URLSearchParams({ nodeId: String(nodeId) })}`;
    const { page } = await httpRequest<{ page: CmsPage }>(`/rest/page/load/${id}${params}`, { ...CMS_GET, signal });

    return page;
}

/**
 * The node of the folder `id`: `GET /rest/folder/load/{id}`, its `nodeId` (`rest/model/Folder.java`).
 */
export async function loadCmsFolderNodeId(id: number, signal?: AbortSignal): Promise<number> {
    const { folder } = await httpRequest<{ folder: { nodeId: number } }>(`/rest/folder/load/${id}`, { ...CMS_GET, signal });

    return folder.nodeId;
}

/**
 * A part's value of a tag, as `GET /rest/page/load` lists it, as far as a direct edit needs it. `id` is the
 * id of the stored value, the one an editable in the preview carries (`GENTICS_EDITABLE_<id>`); `type` is
 * e.g. `STRING`, `RICHTEXT`, `PAGE` or `IMAGE`.
 */
export interface CmsProperty {
    id?: number;
    type: string;
    stringValue?: string;
    pageId?: number;
    imageId?: number;
    nodeId?: number;
}

/** A tag of a page with its parts' values (`properties`, by part keyword). */
export interface CmsTag {
    id: number;
    name: string;
    constructId?: number;
    active?: boolean;
    properties?: Record<string, CmsProperty>;
}

// Throws a CMS answer whose `responseInfo.responseCode` is not `OK` as an `HttpError`, which `errorMessageKey`
// names by that code (`errors.cms.LOCKED`, …).
function checkCmsResponse(url: string, response: { responseInfo?: { responseCode?: string } }) {
    if (response.responseInfo?.responseCode !== 'OK') {
        throw new HttpError(url, 200, response);
    }
}

/** The tags of the page `id`, by name, in `nodeId` if given: `GET /rest/page/load/{id}`, read only. */
export async function loadCmsPageTags(id: number, nodeId?: number, signal?: AbortSignal): Promise<Record<string, CmsTag>> {
    const params = nodeId === undefined ? '' : `?${new URLSearchParams({ nodeId: String(nodeId) })}`;
    const url = `/rest/page/load/${id}${params}`;
    const response = await httpRequest<{ responseInfo?: { responseCode?: string }; page?: { tags?: Record<string, CmsTag> } }>(url, { ...CMS_GET, signal });

    checkCmsResponse(url, response);

    return response.page?.tags ?? {};
}

/**
 * Saves one tag of the page `id`: `POST /rest/page/save/{id}` with only that tag and `unlock: true`. The CMS
 * locks the page for the save itself and needs the `edit` permission; it changes only the tags sent, and in
 * them only the parts sent. A tag without `active` would be switched on, so `tag` carries the one it was
 * loaded with. The CMS keeps a new version of the page.
 */
export async function saveCmsPageTag(id: number, tag: CmsTag): Promise<void> {
    const url = `/rest/page/save/${id}`;
    const response = await httpRequest<{ responseInfo?: { responseCode?: string } }>(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ page: { tags: { [tag.name]: tag } }, unlock: true }),
    });

    checkCmsResponse(url, response);
}

/**
 * Whether the current CMS user may publish the page `id`: `GET /rest/perm/publish/page/{id}`, in
 * `nodeId` if given. The CMS checks `publishpages` on the page's folder and the role permission for its
 * language (`PermHandler.canPublish`), the permission that decides between publishing a page and
 * sending it to review.
 */
export async function canPublishCmsPage(id: number, nodeId?: number, signal?: AbortSignal): Promise<boolean> {
    const params = nodeId === undefined ? '' : `?${new URLSearchParams({ nodeId: String(nodeId) })}`;
    const { granted } = await httpRequest<{ granted?: boolean }>(`/rest/perm/publish/page/${id}${params}`, { ...CMS_GET, signal });

    return granted === true;
}

/** A template (`rest/model/Template.java`), as far as the page settings need it. */
export interface CmsTemplate {
    id: number;
    name: string;
}

/** The templates linked to the folder `folderId`, in `nodeId` if given: `GET /rest/folder/getTemplates/{folderId}`. */
export async function listCmsTemplates(folderId: number, nodeId?: number, signal?: AbortSignal): Promise<CmsTemplate[]> {
    const params = nodeId === undefined ? '' : `?${new URLSearchParams({ folderNodeId: String(nodeId) })}`;
    const { templates } = await httpRequest<{ templates?: CmsTemplate[] }>(`/rest/folder/getTemplates/${folderId}${params}`, { ...CMS_GET, signal });

    return templates ?? [];
}

/** A language of a node (`rest/model/ContentLanguage.java`): `code` is what a `language` setting carries. */
export interface CmsLanguage {
    id: number;
    code: string;
    name: string;
}

/** The languages of the node `nodeId`, in the node's order: `GET /rest/node/{id}/languages`. */
export async function listCmsLanguages(nodeId: number, signal?: AbortSignal): Promise<CmsLanguage[]> {
    const { items } = await httpRequest<{ items?: CmsLanguage[] }>(`/rest/node/${nodeId}/languages`, { ...CMS_GET, signal });

    return items ?? [];
}

/** Where the CMS serves the image `imageId` of `nodeId` itself: `GET /rest/file/content/load/{id}`, with the user's CMS session. */
export function cmsImageUrl(nodeId: number, imageId: number): string {
    return `/rest/file/content/load/${imageId}?${new URLSearchParams({ nodeId: String(nodeId) })}`;
}

/** A devtools package (`rest/model/devtools/Package.java`), as far as the guidelines and the Design Studio need it. */
export interface CmsPackage {
    name: string;
}

/**
 * The master node of the node or channel `id`: `GET /rest/node/{id}`, its `masterNodeId`
 * (`rest/model/Node.java`); the node itself if it names none.
 */
export async function loadCmsMasterNodeId(id: number, signal?: AbortSignal): Promise<number> {
    const { node } = await httpRequest<{ node: { id: number; masterNodeId?: number } }>(`/rest/node/${id}`, { ...CMS_GET, signal });

    return node.masterNodeId ?? node.id;
}

/**
 * The devtools packages assigned to the node `nodeId`, all of them: `GET /rest/devtools/nodes/{nodeId}/packages`.
 * Only a master node has packages; for a channel the CMS answers `405`.
 */
export async function listCmsNodePackages(nodeId: number, signal?: AbortSignal): Promise<CmsPackage[]> {
    const { items } = await httpRequest<{ items?: CmsPackage[] }>(`/rest/devtools/nodes/${nodeId}/packages`, { ...CMS_GET, signal });

    return items ?? [];
}

/** A CMS branch (`rest/model/BranchModel.java`), as far as the Design Studio needs it. */
export interface CmsBranch {
    /** The internal id. */
    id: number;
    /** Unique among the branches. */
    name: string;
}

/**
 * The CMS branches the user may see, all of them: `GET /rest/branch` (`rest/resource/BranchResource.java`, unpaged
 * by default).
 */
export async function listCmsBranches(signal?: AbortSignal): Promise<CmsBranch[]> {
    const { items } = await httpRequest<{ items?: CmsBranch[] }>('/rest/branch', { ...CMS_GET, signal });

    return items ?? [];
}

/**
 * Creates a CMS branch named `name`, based on the default branch: `POST /rest/branch` (`rest/resource/BranchResource.java`).
 * A name another branch has is `409`, thrown like every other error.
 */
export async function createCmsBranch(name: string): Promise<CmsBranch> {
    const { branch } = await httpRequest<{ branch: CmsBranch }>('/rest/branch', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
    });

    return branch;
}

/**
 * Deletes the CMS branch `id` (its internal or external id) with every change made in it: `DELETE /rest/branch/{id}`,
 * `204` (`rest/resource/BranchResource.java`). A branch that does not exist is `404`, thrown like every other error.
 */
export async function deleteCmsBranch(id: string): Promise<void> {
    const url = `/rest/branch/${encodeURIComponent(id)}`;
    const response = await fetch(url, { method: 'DELETE', credentials: 'same-origin', headers: { Accept: 'application/json' } });

    if (!response.ok) {
        throw await toHttpError(url, response);
    }
}

/** Why a branch could not be merged, for one object (`rest/model/response/BranchMergeResponse.java`, `Conflict`). */
export interface CmsBranchMergeConflict {
    /** The object's type, e.g. `template`, `construct`, `portalimplementation`. */
    type?: string;
    id?: number;
    keyword?: string;
    reason?: 'modified' | 'deleted' | 'duplicate' | 'inuse';
}

/** A merge the CMS rejected (`409`): nothing was changed; `conflicts` says why. */
export class CmsBranchMergeConflictError extends Error {
    readonly conflicts: CmsBranchMergeConflict[];

    constructor(conflicts: CmsBranchMergeConflict[]) {
        super('The CMS branch could not be merged because of conflicts.');
        this.name = 'CmsBranchMergeConflictError';
        this.conflicts = conflicts;
    }
}

/**
 * Merges the CMS branch `id` into the default branch: `POST /rest/branch/{id}/merge` (`rest/resource/BranchResource.java`).
 * Every change made in the branch is applied, then the branch is empty but still exists. A merge with conflicts
 * changes nothing and is thrown as `CmsBranchMergeConflictError`; every other error as an `HttpError`.
 */
export async function mergeCmsBranch(id: string): Promise<void> {
    const url = `/rest/branch/${encodeURIComponent(id)}/merge`;
    const response = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json' } });

    if (!response.ok) {
        const error = await toHttpError(url, response);
        const conflicts = (error.body as { conflicts?: unknown } | undefined)?.conflicts;

        throw response.status === 409 && Array.isArray(conflicts) ? new CmsBranchMergeConflictError(conflicts as CmsBranchMergeConflict[]) : error;
    }
}

// The query of a request in the CMS branch `branch` (its internal id, global id or name), `''` for the default branch.
function branchQuery(branch?: string): string {
    return branch === undefined ? '' : `?${new URLSearchParams({ branch })}`;
}

/** The node or channel `id`: `GET /rest/node/{id}` (`rest/model/Node.java`); `folderId` is its root folder. */
export async function loadCmsNode(id: number, signal?: AbortSignal): Promise<CmsNode> {
    const { node } = await httpRequest<{ node: CmsNode }>(`/rest/node/${id}`, { ...CMS_GET, signal });

    return node;
}

/** A portal implementation (`rest/model/PortalImplementationModel.java`), as far as the Design Studio needs it. */
export interface CmsPortalImplementation {
    id: number;
    keyword: string;
    name: string;
    /** The portal it is for: Portal PHP (Laravel, Blade templates) or Portal Java (Handlebars templates). */
    type?: 'PHP' | 'Java';
}

/**
 * The portal implementations assigned to the node `nodeId` (for a channel, to its master): `GET /rest/node/{id}/portalimplementations`
 * (`rest/resource/NodeResource.java`, since GPU-2770).
 */
export async function listCmsNodePortalImplementations(nodeId: number, signal?: AbortSignal): Promise<CmsPortalImplementation[]> {
    const { items } = await httpRequest<{ items?: CmsPortalImplementation[] }>(`/rest/node/${nodeId}/portalimplementations`, { ...CMS_GET, signal });

    return items ?? [];
}

/**
 * Creates or replaces the file `path` (e.g. `templates/home.hbs`) of the portal implementation `id` with `content`,
 * in the branch `branch` if given: `PUT /rest/portalimplementations/{id}/content/{path}` (`rest/resource/PortalImplementationResource.java`).
 * The CMS takes the request's content type as the file's mimetype, else guesses it from the name, and creates missing
 * folders itself.
 */
export async function putCmsPortalImplementationFile(id: number, path: string, content: Blob, branch?: string): Promise<void> {
    const url = cmsPortalImplementationFileUrl(id, path, branch);
    const headers: Record<string, string> = { Accept: 'application/json' };

    if (content.type) {
        headers['Content-Type'] = content.type;
    }

    const response = await fetch(url, { method: 'PUT', credentials: 'same-origin', headers, body: content });

    if (!response.ok) {
        throw await toHttpError(url, response);
    }
}

/**
 * The file `path` of the portal implementation `id` as it is, in the branch `branch` if given:
 * `GET /rest/portalimplementations/{id}/content/{path}` (`cmsPortalImplementationFileUrl`). The Blob has the type the
 * CMS answers with.
 */
export async function loadCmsPortalImplementationFile(id: number, path: string, branch?: string, signal?: AbortSignal): Promise<Blob> {
    const url = cmsPortalImplementationFileUrl(id, path, branch);
    const response = await fetch(url, { credentials: 'same-origin', headers: { Accept: '*/*' }, signal });

    if (!response.ok) {
        throw await toHttpError(url, response);
    }

    return response.blob();
}

/** A content repository's last structure check (`rest/model/ContentRepositoryModel.java`): `ok`, `error`, … and its log. */
export interface CmsContentRepositoryCheck {
    checkStatus?: 'unchecked' | 'error' | 'ok' | 'running' | 'queued';
    checkResult?: string;
}

/**
 * Checks and repairs the structure of the content repository `id` and resolves the check's outcome once the repair is
 * done: `PUT /rest/contentrepositories/{id}/structure/repair` (`rest/resource/ContentRepositoryResource.java`, `wait`
 * `0`: the CMS answers when it has finished). For a Mesh content repository this also publishes the portal
 * implementations. Needs the permission to edit the content repository. A refusal the CMS answers with `200` and a
 * response code other than `OK` is thrown as an `HttpError`.
 */
export async function repairCmsContentRepository(id: number): Promise<CmsContentRepositoryCheck> {
    const url = `/rest/contentrepositories/${id}/structure/repair?wait=0`;
    const response = await httpRequest<{ responseInfo?: { responseCode?: string }; contentRepository?: CmsContentRepositoryCheck }>(url, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
    });

    if (response.responseInfo?.responseCode !== 'OK' || !response.contentRepository) {
        throw new HttpError(url, 200, response);
    }

    return { checkStatus: response.contentRepository.checkStatus, checkResult: response.contentRepository.checkResult };
}

/** An object property definition (`rest/model/ObjectProperty.java`), as far as the Design Studio needs it. */
export interface CmsObjectProperty {
    id: number;
    /** The object tag's name, e.g. `object.templateName`. */
    keyword: string;
    constructId: number;
}

/** The object property definitions for templates: `GET /rest/objectproperty?type=template` (`rest/resource/ObjectPropertyResource.java`). */
export async function listCmsTemplateObjectProperties(signal?: AbortSignal): Promise<CmsObjectProperty[]> {
    const { items } = await httpRequest<{ items?: CmsObjectProperty[] }>('/rest/objectproperty?type=template', { ...CMS_GET, signal });

    return items ?? [];
}

/** A markup language of templates (`rest/model/MarkupLanguage.java`), e.g. HTML with the extension `html`. */
export interface CmsMarkupLanguage {
    id: number;
    name: string;
    extension: string;
}

/** The markup languages: `GET /rest/markupLanguage` (`rest/resource/MarkupLanguageResource.java`). */
export async function listCmsMarkupLanguages(signal?: AbortSignal): Promise<CmsMarkupLanguage[]> {
    const { items } = await httpRequest<{ items?: CmsMarkupLanguage[] }>('/rest/markupLanguage', { ...CMS_GET, signal });

    return items ?? [];
}

/** A template to create (`createCmsTemplate`). */
export interface CmsTemplateDraft {
    name: string;
    /** The folder it is linked to. */
    folderId: number;
    markupLanguageId: number;
    source: string;
    /** Object tags with one text part, by the tag's name (e.g. `object.templateName`). */
    textObjectTags?: Record<string, { constructId: number; part: string; text: string }>;
}

/**
 * Creates the template `draft` in the branch `branch` if given, where it and its folder link exist until the merge:
 * `POST /rest/template` (`rest/resource/TemplateResource.java`, `TemplateCreateRequest`). The CMS makes the name unique
 * among the folder's templates; it resolves the template it created.
 */
export async function createCmsTemplate(draft: CmsTemplateDraft, branch?: string): Promise<CmsTemplate> {
    const objectTags = Object.fromEntries(Object.entries(draft.textObjectTags ?? {}).map(([name, { constructId, part, text }]) => [name, {
        name,
        constructId,
        active: true,
        properties: { [part]: { type: 'STRING', stringValue: text } },
    }]));
    const { template } = await httpRequest<{ template: CmsTemplate }>(`/rest/template${branchQuery(branch)}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
            template: { name: draft.name, folderId: draft.folderId, source: draft.source, markupLanguage: { id: draft.markupLanguageId }, objectTags },
        }),
    });

    return template;
}

/** A part of a construct (`rest/model/Part.java`), as far as a preview reads it: `type` is a property type, e.g. `STRING`. */
export interface CmsConstructPart {
    keyword: string;
    name?: string;
    nameI18n?: Record<string, string>;
    type: string;
    editable?: boolean;
}

/** A construct (`rest/model/Construct.java`), as far as a preview reads it. */
export interface CmsConstruct {
    id: number;
    keyword?: string;
    name?: string;
    nameI18n?: Record<string, string>;
    parts?: CmsConstructPart[];
}

/** A tag of a template (`rest/model/TemplateTag.java`) with its construct. */
export interface CmsTemplateTag {
    name: string;
    constructId: number;
    construct?: CmsConstruct;
}

/**
 * The tags of the template `id` with their constructs, in the branch `branch` if given:
 * `GET /rest/template/{id}/tag?embed=construct` (`rest/resource/TemplateResource.java`, `listTags`).
 */
export async function listCmsTemplateTags(id: number, branch?: string, signal?: AbortSignal): Promise<CmsTemplateTag[]> {
    const params = new URLSearchParams({ embed: 'construct', ...(branch === undefined ? {} : { branch }) });
    const { items } = await httpRequest<{ items?: CmsTemplateTag[] }>(`/rest/template/${id}/tag?${params}`, { ...CMS_GET, signal });

    return items ?? [];
}

/** A tag of an unsaved page (`rest/model/Tag.java`): its properties by part keyword, each with a text value. */
export interface CmsPagePreviewTag {
    name: string;
    constructId: number;
    active: boolean;
    properties: Record<string, { type: string; stringValue: string }>;
}

/**
 * An unsaved page to render (`previewCmsPage`): its name, its folder, the template it is rendered with and, if given,
 * tags by name, which the CMS creates on the page for the preview (`ModelBuilder.getPage`).
 */
export interface CmsPagePreviewDraft {
    name: string;
    folderId: number;
    templateId: number;
    tags?: Record<string, CmsPagePreviewTag>;
}

/** The route `previewCmsPage` posts to, in the branch `branch` if given. */
export function cmsPagePreviewUrl(branch?: string): string {
    return `/rest/page/preview${branchQuery(branch)}`;
}

/**
 * The route of the file `path` of the portal implementation `id`, in the branch `branch` if given:
 * `GET /rest/portalimplementations/{id}/content/{path}` (`rest/resource/PortalImplementationResource.java`).
 */
export function cmsPortalImplementationFileUrl(id: number, path: string, branch?: string): string {
    return `/rest/portalimplementations/${id}/content/${path.split('/').map(encodeURIComponent).join('/')}${branchQuery(branch)}`;
}

/**
 * The HTML of the unsaved page `page` of the node `nodeId`, rendered by the CMS in the branch `branch` if given, where
 * a template created in the branch can be used: `POST /rest/page/preview` (`rest/resource/PageResource.java`,
 * `PagePreviewRequest`). The CMS renders the template's source with the page's tags; it does not ask a portal. A
 * refusal the CMS answers with `200` and a response code other than `OK` is thrown as an `HttpError`.
 */
export async function previewCmsPage(page: CmsPagePreviewDraft, nodeId: number, branch?: string): Promise<string> {
    const url = cmsPagePreviewUrl(branch);
    const response = await httpRequest<{ responseInfo?: { responseCode?: string }; preview?: string }>(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ page, nodeId }),
    });

    if (response.responseInfo?.responseCode !== 'OK' || typeof response.preview !== 'string') {
        throw new HttpError(url, 200, response);
    }

    return response.preview;
}

/**
 * A file storage of a devtools package that is not served statically under a login-free URL like `files`:
 * `files-internal`, or `files-private` (Gentics TODO G1, `10-design-studio.md` §5), which is served by no URL at all
 * and needs the permission `readprivatefiles` to read and `updateprivatefiles` to write (`403` without). A CMS
 * without `files-private` answers it with `404`.
 */
export type CmsPackageStorage = 'files-internal' | 'files-private';

/** A file or directory in a package's file storage (`rest/model/devtools/PackageFile.java`). */
export interface CmsPackageFile {
    /** Relative to the storage's root, e.g. `guidelines/10_tone-of-voice.default.md`. */
    path: string;
    /** The last path segment. */
    name: string;
    directory: boolean;
    /** Bytes; 0 for a directory. */
    size: number;
    /** Seconds since the epoch. */
    lastModified: number;
}

// The storage `storage` of the package `packageName` (`rest/resource/devtools/PackageResource.java`).
function packageFilesRoot(packageName: string, storage: CmsPackageStorage): string {
    return `/rest/devtools/packages/${encodeURIComponent(packageName)}/${storage}`;
}

// The route of the file or directory `path` of that storage, each segment encoded: the path is part of
// the URL, `/` between its segments.
function packageFileUrl(packageName: string, storage: CmsPackageStorage, path: string): string {
    return `${packageFilesRoot(packageName, storage)}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

/**
 * The files and directories in the directory `path` of the package's storage `storage`, directories first:
 * `GET /rest/devtools/packages/{name}/{storage}?path=`. A directory that does not exist yet answers `404`,
 * here an empty list: a package without guidelines has no `guidelines` folder.
 */
export async function listCmsPackageFiles(packageName: string, storage: CmsPackageStorage, path: string, signal?: AbortSignal): Promise<CmsPackageFile[]> {
    try {
        const url = `${packageFilesRoot(packageName, storage)}?${new URLSearchParams({ path })}`;
        const { items } = await httpRequest<{ items?: CmsPackageFile[] }>(url, { ...CMS_GET, signal });

        return items ?? [];
    } catch (error) {
        if (error instanceof HttpError && error.status === 404) {
            return [];
        }

        throw error;
    }
}

/** The text of the file `path` in the package's storage `storage`: `GET …/{storage}/{path}`. */
export async function loadCmsPackageFile(packageName: string, storage: CmsPackageStorage, path: string, signal?: AbortSignal): Promise<string> {
    const url = packageFileUrl(packageName, storage, path);
    // The CMS answers the file as it is, with the type it guesses from the name; errors are JSON.
    const response = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'text/markdown, text/plain, */*' }, signal });

    if (!response.ok) {
        throw await toHttpError(url, response);
    }

    return response.text();
}

/**
 * The file `path` in the package's storage `storage` as it is, for files that are no text (images, fonts):
 * `GET …/{storage}/{path}`. The Blob has the type the CMS answers with.
 */
export async function loadCmsPackageFileBlob(packageName: string, storage: CmsPackageStorage, path: string, signal?: AbortSignal): Promise<Blob> {
    const url = packageFileUrl(packageName, storage, path);
    const response = await fetch(url, { credentials: 'same-origin', headers: { Accept: '*/*' }, signal });

    if (!response.ok) {
        throw await toHttpError(url, response);
    }

    return response.blob();
}

/**
 * Creates or replaces the files `files` in the directory `directory` of the package's storage `storage`, each
 * under its own name (`File.name`, no path): one multipart `POST` to `…/{storage}/{directory}/` (`''` is the
 * storage's root, the trailing slash alone), one part per file. The CMS creates the directory if need be, and
 * answers `201` without a body; a name used twice, or one that is an existing directory, is `400`.
 */
export async function uploadCmsPackageFiles(packageName: string, storage: CmsPackageStorage, directory: string, files: readonly File[]): Promise<void> {
    const url = directory === '' ? `${packageFilesRoot(packageName, storage)}/` : `${packageFileUrl(packageName, storage, directory)}/`;
    const body = new FormData();

    // No `Content-Type` header: the browser adds the multipart boundary. The CMS ignores the parts' names.
    for (const file of files) {
        body.append('file', file, file.name);
    }

    const response = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json' }, body });

    if (!response.ok) {
        throw await toHttpError(url, response);
    }
}

/**
 * Creates or replaces the file `path` in the package's storage `storage` with `text`, a Markdown file: an
 * upload of that one file into its directory (`uploadCmsPackageFiles`).
 */
export async function saveCmsPackageFile(packageName: string, storage: CmsPackageStorage, path: string, text: string): Promise<void> {
    const segments = path.split('/');
    const fileName = segments.pop() ?? path;

    await uploadCmsPackageFiles(packageName, storage, segments.join('/'), [new File([text], fileName, { type: 'text/markdown' })]);
}

/**
 * Deletes the file `path` in the package's storage `storage`: `DELETE …/{storage}/{path}`, `204`. A file that does
 * not exist, or a directory, is `404`, thrown like every other error.
 */
export async function deleteCmsPackageFile(packageName: string, storage: CmsPackageStorage, path: string): Promise<void> {
    const url = packageFileUrl(packageName, storage, path);
    const response = await fetch(url, { method: 'DELETE', credentials: 'same-origin', headers: { Accept: 'application/json' } });

    if (!response.ok) {
        throw await toHttpError(url, response);
    }
}

/** A token for the link on which a CMS user sets their password, valid once. */
export interface CmsPasswordLink {
    token: string;
    /** Unix timestamp in seconds. */
    expiresAt: number;
}

/**
 * Issues a new password link for the CMS user `userId`: `POST /rest/user/{id}/passwordLink`, with the
 * browser's own CMS session, so the link never passes through GenAIx. Every call replaces the user's
 * earlier link. The CMS answers a support user with `200` and `FAILURE`, which is thrown as an
 * `HttpError` carrying the body, so `errorMessageKey` reads its response code like any other.
 */
export async function createCmsPasswordLink(userId: number): Promise<CmsPasswordLink> {
    const url = `/rest/user/${userId}/passwordLink`;
    const response = await httpRequest<{ responseInfo?: { responseCode?: string }; token?: string; expiresAt?: number }>(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
    });

    if (response.responseInfo?.responseCode !== 'OK' || !response.token || response.expiresAt === undefined) {
        throw new HttpError(url, 200, response);
    }

    return { token: response.token, expiresAt: response.expiresAt };
}

/**
 * The link to the editor UI's page where the user sets the password with `token`, as the admin UI builds
 * it: `skip-sso` keeps Keycloak from sending the user, who has no session yet, to its login. Absolute,
 * because it is copied and sent to the user; on the CMS host that serves the workspace, like `/rest`.
 */
export function cmsPasswordLinkUrl(token: string): string {
    return new URL(`/editor/?skip-sso#/set-password?token=${encodeURIComponent(token)}`, window.location.origin).href;
}
