import { afterEach, describe, expect, it, vi } from 'vitest';

import { errorMessageKey } from '@shared/helper/errorMapper/errorMapper';
import { HttpError } from '@shared/services/httpService/httpService';

import {
    canPublishCmsPage,
    CMS_SEARCH_MAX_ITEMS,
    cmsImageUrl,
    CmsLoginError,
    cmsPasswordLinkUrl,
    type CmsTokenInfo,
    createCmsBranch,
    createCmsPasswordLink,
    createCmsTemplate,
    createCmsToken,
    deleteCmsBranch,
    deleteCmsPackageFile,
    getCmsKeycloakConfig,
    getCmsUiLanguage,
    getCmsUser,
    getCmsUserGroups,
    isCmsFeatureActive,
    listCmsAssignableGroups,
    listCmsBranches,
    listCmsExternalFormTypes,
    listCmsFolders,
    listCmsMarkupLanguages,
    listCmsNodePackages,
    listCmsNodePortalImplementations,
    listCmsNodes,
    listCmsPackageFiles,
    listCmsTemplateObjectProperties,
    listCmsTemplates,
    listCmsTemplateTags,
    loadCmsFolderNodeId,
    loadCmsMasterNodeId,
    loadCmsNode,
    loadCmsPackageFile,
    loadCmsPackageFileBlob,
    loadCmsPage,
    loadCmsPageTags,
    loadCmsPortalImplementationFile,
    loginToCms,
    logoutFromCms,
    mergeCmsBranch,
    previewCmsPage,
    putCmsPortalImplementationFile,
    repairCmsContentRepository,
    saveCmsPackageFile,
    saveCmsPageTag,
    searchCmsItems,
    ssoLoginToCms,
    uploadCmsPackageFiles,
} from './cmsApiService';

const NOW_S = 1_790_800_000;

function tokenInfo(overrides: Partial<CmsTokenInfo> = {}): Omit<CmsTokenInfo, 'token'> {
    return { id: 1, userId: 3, name: 'node', cdate: NOW_S - 3600, expires: NOW_S + 3600, lastUsed: 0, valid: true, ...overrides };
}

function stubFetchSequence(...responses: Response[]) {
    const fetchMock = vi.fn<typeof fetch>();

    for (const response of responses) {
        fetchMock.mockResolvedValueOnce(response);
    }

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
}

function createdResponse(overrides: Record<string, unknown> = {}) {
    return Response.json({ token: 'cmstok_secret', ...tokenInfo({ id: 4, name: 'genaix-workspace-1' }), ...overrides });
}

function postedBody(fetchMock: ReturnType<typeof stubFetchSequence>, call = 0): unknown {
    return JSON.parse(fetchMock.mock.calls[call]![1]?.body as string);
}

describe('createCmsToken', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('posts the name, an expiry 24 hours ahead and pruneOnExpiry with the CMS session cookie and returns the created token with that expiry', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(NOW_S * 1000);

        const fetchMock = stubFetchSequence(createdResponse());

        await expect(createCmsToken('genaix-workspace-1'))
            .resolves.toEqual({ token: 'cmstok_secret', ...tokenInfo({ id: 4, name: 'genaix-workspace-1', expires: NOW_S + 86_400 }) });

        const [url, init] = fetchMock.mock.calls[0]!;

        expect(url).toBe('/rest/admin/token');
        expect(init?.method).toBe('POST');
        expect(init?.credentials).toBe('same-origin');
        expect(postedBody(fetchMock)).toEqual({ name: 'genaix-workspace-1', expires: NOW_S + 86_400, pruneOnExpiry: true });
    });

    it('throws an HttpError with the status when the CMS refuses', async () => {
        stubFetchSequence(new Response('Forbidden', { status: 403 }));

        const error = await createCmsToken('genaix-workspace-1').catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(HttpError);
        expect((error as HttpError).status).toBe(403);
    });
});

describe('listCmsNodes', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('lists the nodes with the CMS session cookie', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [{ id: 3, name: 'Corporate Website', folderId: 7 }] }));

        await expect(listCmsNodes()).resolves.toEqual([{ id: 3, name: 'Corporate Website', folderId: 7 }]);
        expect(fetchMock).toHaveBeenCalledWith('/rest/node', expect.objectContaining({ credentials: 'same-origin' }));
    });
});

describe('searchCmsItems', () => {
    const NODE = { id: 3, name: 'Corporate Website', folderId: 7 };

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    // The URL of the one request made.
    function requestUrl(fetchMock: ReturnType<typeof stubFetchSequence>): URL {
        return new URL(fetchMock.mock.calls[0]![0] as string, 'http://cms.test');
    }

    it('searches pages below the node root folder, recursively and capped', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [{ id: 8871, name: 'Campaign launch', type: 'page' }] }));

        await expect(searchCmsItems(NODE, 'page', 'Camp')).resolves.toEqual([{ id: 8871, name: 'Campaign launch', type: 'page' }]);

        const url = requestUrl(fetchMock);

        expect(url.pathname).toBe('/rest/folder/getItems/7');
        expect(url.searchParams.get('nodeId')).toBe('3');
        expect(url.searchParams.get('search')).toBe('Camp');
        expect(url.searchParams.get('recursive')).toBe('true');
        expect(url.searchParams.get('maxItems')).toBe(String(CMS_SEARCH_MAX_ITEMS));
        expect(url.searchParams.getAll('type')).toEqual(['page']);
        expect(fetchMock.mock.calls[0]![1]).toEqual(expect.objectContaining({ credentials: 'same-origin' }));
    });

    it('lists the objects below the root folder too when asked to, without a query', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [] }));

        await searchCmsItems(NODE, 'image', '', { recursive: true });

        const url = requestUrl(fetchMock);

        expect(url.pathname).toBe('/rest/folder/getItems/7');
        expect(url.searchParams.has('search')).toBe(false);
        expect(url.searchParams.get('recursive')).toBe('true');
        expect(url.searchParams.getAll('type')).toEqual(['image']);
    });

    it('searches files with getItems, as pages and images', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [{ id: 913, name: 'terms.pdf', type: 'file', path: '/Corporate Website/Downloads/' }] }));

        await expect(searchCmsItems(NODE, 'file', 'terms')).resolves.toEqual([{ id: 913, name: 'terms.pdf', type: 'file', path: '/Corporate Website/Downloads/' }]);

        const url = requestUrl(fetchMock);

        expect(url.pathname).toBe('/rest/folder/getItems/7');
        expect(url.searchParams.get('search')).toBe('terms');
        expect(url.searchParams.getAll('type')).toEqual(['file']);
    });

    it('searches folders with getFolders, which getItems leaves out', async () => {
        const fetchMock = stubFetchSequence(Response.json({ folders: [{ id: 42, name: 'Campaigns', type: 'folder', path: '/Corporate Website/' }] }));

        await expect(searchCmsItems(NODE, 'folder', 'Camp')).resolves.toEqual([{ id: 42, name: 'Campaigns', type: 'folder', path: '/Corporate Website/' }]);

        const url = requestUrl(fetchMock);

        expect(url.pathname).toBe('/rest/folder/getFolders/7');
        expect(url.searchParams.get('search')).toBe('Camp');
        expect(url.searchParams.get('recursive')).toBe('true');
        expect(url.searchParams.has('type')).toBe(false);
    });

    it('lists the root level without a query', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [] }));

        await expect(searchCmsItems(NODE, 'image', '')).resolves.toEqual([]);

        const url = requestUrl(fetchMock);

        expect(url.pathname).toBe('/rest/folder/getItems/7');
        expect(url.searchParams.has('search')).toBe(false);
        expect(url.searchParams.has('recursive')).toBe(false);
        expect(url.searchParams.get('maxItems')).toBe(String(CMS_SEARCH_MAX_ITEMS));
        expect(url.searchParams.getAll('type')).toEqual(['image']);
    });

    it('lists another folder of the node in the root folder\'s place when given one', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [{ id: 9150, name: 'AGB', type: 'page' }] }));

        await expect(searchCmsItems(NODE, 'page', '', { folderId: 8 })).resolves.toEqual([{ id: 9150, name: 'AGB', type: 'page' }]);

        const url = requestUrl(fetchMock);

        expect(url.pathname).toBe('/rest/folder/getItems/8');
        expect(url.searchParams.get('nodeId')).toBe('3');
        expect(url.searchParams.has('search')).toBe(false);
        expect(url.searchParams.has('recursive')).toBe(false);
        expect(url.searchParams.getAll('type')).toEqual(['page']);
    });

    it('searches with Elasticsearch when asked to, fuzzy and below the node root folder', async () => {
        const fetchMock = stubFetchSequence(Response.json({ hits: { total: 1, hits: [{ _id: 8871, _object: { id: 8871, name: 'Campaign launch', type: 'page' } }] } }));

        await expect(searchCmsItems(NODE, 'page', 'Campain', { elastic: true })).resolves.toEqual([{ id: 8871, name: 'Campaign launch', type: 'page' }]);

        const url = requestUrl(fetchMock);
        const body = postedBody(fetchMock) as { query: { bool: { must: [{ bool: { should: Record<string, unknown>[] } }] } }; size: number };
        const should = body.query.bool.must[0].bool.should;

        expect(fetchMock.mock.calls[0]![1]?.method).toBe('POST');
        expect(url.pathname).toBe('/rest/elastic/page/_search');
        expect(url.searchParams.get('nodeId')).toBe('3');
        expect(url.searchParams.get('folderId')).toBe('7');
        expect(url.searchParams.get('recursive')).toBe('true');
        expect(body.size).toBe(CMS_SEARCH_MAX_ITEMS);
        expect(should).toContainEqual({ multi_match: { fields: ['name^2', 'path', 'description', 'content'], query: 'Campain', fuzziness: 'AUTO' } });
        expect(should).toContainEqual({ wildcard: { filename: { value: '*campain*', boost: 2 } } });
        expect(should).not.toContainEqual({ term: { id: expect.anything() } });
    });

    it('also finds the id of a number with Elasticsearch', async () => {
        const fetchMock = stubFetchSequence(Response.json({ hits: { hits: [] } }));

        await searchCmsItems(NODE, 'folder', '42', { elastic: true });

        const body = postedBody(fetchMock) as { query: { bool: { must: [{ bool: { should: unknown[] } }] } } };

        expect(body.query.bool.must[0].bool.should).toContainEqual({ term: { id: 42 } });
    });

    it('falls back to the search without Elasticsearch when that fails', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});

        const fetchMock = stubFetchSequence(new Response('', { status: 500 }), Response.json({ folders: [{ id: 42, name: 'Campaigns', type: 'folder' }] }));

        await expect(searchCmsItems(NODE, 'folder', 'Camp', { elastic: true })).resolves.toEqual([{ id: 42, name: 'Campaigns', type: 'folder' }]);
        expect(new URL(fetchMock.mock.calls[1]![0] as string, 'http://cms.test').pathname).toBe('/rest/folder/getFolders/7');
    });

    it('lists the root level without Elasticsearch', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [] }));

        await searchCmsItems(NODE, 'page', '', { elastic: true });

        expect(requestUrl(fetchMock).pathname).toBe('/rest/folder/getItems/7');
    });

    it('searches forms with the form list below the node root folder, each as a form', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [{ id: 4410, name: 'Kontaktformular', formType: 'contact' }] }));

        await expect(searchCmsItems(NODE, 'form', 'Kontakt')).resolves.toEqual([{ id: 4410, name: 'Kontaktformular', formType: 'contact', type: 'form' }]);

        const url = requestUrl(fetchMock);

        expect(url.pathname).toBe('/rest/form');
        expect(url.searchParams.get('folderId')).toBe('7');
        expect(url.searchParams.get('q')).toBe('Kontakt');
        expect(url.searchParams.get('recursive')).toBe('true');
        expect(url.searchParams.get('pageSize')).toBe(String(CMS_SEARCH_MAX_ITEMS));
    });

    it('lists the forms of the root folder without a query', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [] }));

        await searchCmsItems(NODE, 'form', '');

        const url = requestUrl(fetchMock);

        expect(url.searchParams.has('q')).toBe(false);
        expect(url.searchParams.has('recursive')).toBe(false);
    });

    it('finds no forms in a node without the Forms feature, which the CMS answers with 405', async () => {
        stubFetchSequence(Response.json({ responseInfo: { responseCode: 'FAILURE' } }, { status: 405 }));

        await expect(searchCmsItems(NODE, 'form', 'Kontakt')).resolves.toEqual([]);
    });

    it('throws any other failure of the form search', async () => {
        stubFetchSequence(new Response('', { status: 500 }));

        await expect(searchCmsItems(NODE, 'form', 'Kontakt')).rejects.toBeInstanceOf(HttpError);
    });

    it('searches forms with Elasticsearch when asked to, each as a form', async () => {
        const fetchMock = stubFetchSequence(Response.json({ hits: { hits: [{ _object: { id: 4410, name: 'Kontaktformular', formType: 'contact' } }] } }));

        await expect(searchCmsItems(NODE, 'form', 'Kontakt', { elastic: true })).resolves.toEqual([{ id: 4410, name: 'Kontaktformular', formType: 'contact', type: 'form' }]);
        expect(requestUrl(fetchMock).pathname).toBe('/rest/elastic/form/_search');
    });
});

describe('listCmsExternalFormTypes', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('asks the CMS for the external form types of the node', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [{ type: 'crm-lead', external: true }, { type: 'crm-event', external: true }] }));

        await expect(listCmsExternalFormTypes(3)).resolves.toEqual(new Set(['crm-lead', 'crm-event']));

        const url = new URL(fetchMock.mock.calls[0]![0] as string, 'http://cms.test');

        expect(url.pathname).toBe('/rest/form/types');
        expect(url.searchParams.get('nodeId')).toBe('3');
        expect(url.searchParams.get('external')).toBe('true');
    });
});

describe('isCmsFeatureActive', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('asks the CMS whether the feature is on', async () => {
        const fetchMock = stubFetchSequence(Response.json({ name: 'elasticsearch', activated: true }), Response.json({ name: 'elasticsearch', activated: false }));

        await expect(isCmsFeatureActive('elasticsearch')).resolves.toBe(true);
        await expect(isCmsFeatureActive('elasticsearch')).resolves.toBe(false);
        expect(fetchMock).toHaveBeenCalledWith('/rest/admin/features/elasticsearch', expect.objectContaining({ credentials: 'same-origin' }));
    });
});

describe('loadCmsFolderNodeId', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('loads the folder and returns its node', async () => {
        const fetchMock = stubFetchSequence(Response.json({ folder: { id: 42, name: 'Richtlinien', nodeId: 3 } }));

        await expect(loadCmsFolderNodeId(42)).resolves.toBe(3);
        expect(fetchMock).toHaveBeenCalledWith('/rest/folder/load/42', expect.objectContaining({ credentials: 'same-origin' }));
    });
});

describe('loadCmsMasterNodeId', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('returns the master node of a channel, and a node without one itself', async () => {
        const fetchMock = stubFetchSequence(
            Response.json({ node: { id: 7, name: 'Channel', masterNodeId: 3 } }),
            Response.json({ node: { id: 3, name: 'Corporate Website' } }),
        );

        await expect(loadCmsMasterNodeId(7)).resolves.toBe(3);
        await expect(loadCmsMasterNodeId(3)).resolves.toBe(3);
        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/node/7');
    });
});

describe('loadCmsPage', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('loads the page of the node read only, with the CMS session cookie', async () => {
        const page = { id: 9142, name: 'Terms', fileName: 'terms.html', folderId: 42, cdate: 1, edate: 2 };
        const fetchMock = stubFetchSequence(Response.json({ page }));

        await expect(loadCmsPage(9142, 3)).resolves.toEqual(page);
        expect(fetchMock).toHaveBeenCalledWith('/rest/page/load/9142?nodeId=3', expect.objectContaining({ credentials: 'same-origin' }));
    });

    it('loads the page without a node when none is known', async () => {
        const fetchMock = stubFetchSequence(Response.json({ page: { id: 9142 } }));

        await loadCmsPage(9142);
        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/page/load/9142');
    });
});

describe('listCmsBranches', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('lists the branches with the session cookie and the signal, and none when the CMS names none', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [{ id: 12, name: 'Agentur Nordlicht', cdate: 0, edate: 0 }], numItems: 1 }), Response.json({}));
        const controller = new AbortController();

        await expect(listCmsBranches(controller.signal)).resolves.toEqual([{ id: 12, name: 'Agentur Nordlicht', cdate: 0, edate: 0 }]);
        expect(fetchMock).toHaveBeenCalledWith('/rest/branch', expect.objectContaining({ credentials: 'same-origin', signal: controller.signal }));
        await expect(listCmsBranches()).resolves.toEqual([]);
    });
});

describe('createCmsBranch', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('creates the branch with POST, its name as JSON and the session cookie, and resolves its id and name', async () => {
        const fetchMock = stubFetchSequence(Response.json({ branch: { id: 12, name: 'Agentur Nordlicht', cdate: 0, edate: 0 }, responseInfo: { responseCode: 'OK' } }));

        await expect(createCmsBranch('Agentur Nordlicht')).resolves.toMatchObject({ id: 12, name: 'Agentur Nordlicht' });

        const [url, init] = fetchMock.mock.calls[0]!;

        expect(url).toBe('/rest/branch');
        expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin' });
        expect(JSON.parse(String(init?.body))).toEqual({ name: 'Agentur Nordlicht' });
    });

    it('throws an HttpError, also for a name another branch has', async () => {
        stubFetchSequence(Response.json({ messages: [] }, { status: 409 }));

        await expect(createCmsBranch('Taken')).rejects.toMatchObject({ name: 'HttpError', status: 409 });
    });
});

describe('deleteCmsBranch', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('deletes the branch with DELETE and the session cookie, its id encoded in the path', async () => {
        const fetchMock = stubFetchSequence(new Response(null, { status: 204 }));

        await expect(deleteCmsBranch('br 1/a')).resolves.toBeUndefined();

        expect(fetchMock).toHaveBeenCalledWith('/rest/branch/br%201%2Fa', expect.objectContaining({ method: 'DELETE', credentials: 'same-origin' }));
    });

    it('throws an HttpError, also for a branch that does not exist', async () => {
        stubFetchSequence(Response.json({ messages: [] }, { status: 404 }), Response.json({ messages: [] }, { status: 403 }));

        await expect(deleteCmsBranch('gone')).rejects.toMatchObject({ name: 'HttpError', status: 404 });
        await expect(deleteCmsBranch('locked')).rejects.toMatchObject({ name: 'HttpError', status: 403 });
    });
});

describe('canPublishCmsPage', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it.each([true, false])('answers whether the CMS grants publishing the page of the node: %s', async (granted) => {
        const fetchMock = stubFetchSequence(Response.json({ granted }));

        await expect(canPublishCmsPage(9142, 3)).resolves.toBe(granted);
        expect(fetchMock).toHaveBeenCalledWith('/rest/perm/publish/page/9142?nodeId=3', expect.objectContaining({ credentials: 'same-origin' }));
    });

    it('asks without a node when none is known, and takes a missing answer as not granted', async () => {
        const fetchMock = stubFetchSequence(Response.json({}));

        await expect(canPublishCmsPage(9142)).resolves.toBe(false);
        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/perm/publish/page/9142');
    });
});

describe('listCmsTemplates', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('lists the templates linked to the folder of the node', async () => {
        const fetchMock = stubFetchSequence(Response.json({ templates: [{ id: 17, name: 'Kampagnen-Landingpage' }] }));

        await expect(listCmsTemplates(42, 3)).resolves.toEqual([{ id: 17, name: 'Kampagnen-Landingpage' }]);
        expect(fetchMock).toHaveBeenCalledWith('/rest/folder/getTemplates/42?folderNodeId=3', expect.objectContaining({ credentials: 'same-origin' }));
    });
});

describe('listCmsAssignableGroups', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('lists only the groups the user may add users to', async () => {
        const group = { id: 31, name: 'Chief Content Creator', description: 'Edits and publishes' };
        const fetchMock = stubFetchSequence(Response.json({ items: [group], numItems: 1, hasMoreItems: false }));

        await expect(listCmsAssignableGroups()).resolves.toEqual([group]);
        expect(fetchMock).toHaveBeenCalledWith('/rest/group?permitted=userassignment', expect.objectContaining({ credentials: 'same-origin' }));
    });
});

describe('cmsImageUrl', () => {
    it('is where the CMS serves the image of the node', () => {
        expect(cmsImageUrl(3, 4411)).toBe('/rest/file/content/load/4411?nodeId=3');
    });
});

describe('CMS login', () => {
    const user = { id: 3, login: 'editor', firstName: 'Eddie', lastName: 'Tor' };

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('getCmsUser returns the user of the session cookie, and null for 401', async () => {
        const fetchMock = stubFetchSequence(Response.json({ user }), new Response('', { status: 401 }));

        await expect(getCmsUser()).resolves.toEqual(user);
        await expect(getCmsUser()).resolves.toBeNull();
        expect(fetchMock).toHaveBeenCalledWith('/rest/user/me', expect.objectContaining({ credentials: 'same-origin' }));
    });

    it('getCmsUser throws other errors', async () => {
        stubFetchSequence(new Response('', { status: 500 }));

        await expect(getCmsUser()).rejects.toBeInstanceOf(HttpError);
    });

    it('getCmsUserGroups asks for the user with groups and returns them', async () => {
        const groups = [{ id: 31, name: 'Chief Content Creator' }];
        const fetchMock = stubFetchSequence(
            Response.json({ responseInfo: { responseCode: 'OK' }, user: { ...user, groups } }),
            Response.json({ responseInfo: { responseCode: 'OK' }, user }),
        );

        await expect(getCmsUserGroups()).resolves.toEqual(groups);
        await expect(getCmsUserGroups()).resolves.toEqual([]);
        expect(fetchMock).toHaveBeenCalledWith('/rest/user/me?groups=true', expect.objectContaining({ credentials: 'same-origin' }));
    });

    it('getCmsUserGroups throws an answer with another code than OK, and HTTP errors', async () => {
        stubFetchSequence(Response.json({ responseInfo: { responseCode: 'FAILURE' } }), new Response('', { status: 401 }));

        await expect(getCmsUserGroups()).rejects.toBeInstanceOf(HttpError);
        await expect(getCmsUserGroups()).rejects.toBeInstanceOf(HttpError);
    });

    it('loginToCms posts the credentials and returns the user', async () => {
        const fetchMock = stubFetchSequence(Response.json({ responseInfo: { responseCode: 'OK' }, user }));

        await expect(loginToCms('editor', 'secret')).resolves.toEqual(user);

        const [url, init] = fetchMock.mock.calls[0]!;

        expect(url).toBe('/rest/auth/login');
        expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin' });
        expect(postedBody(fetchMock)).toEqual({ login: 'editor', password: 'secret' });
    });

    it('loginToCms throws the response code of a refused login, which the CMS answers with 200', async () => {
        stubFetchSequence(Response.json({ responseInfo: { responseCode: 'NOTFOUND' } }));

        const error = await loginToCms('editor', 'wrong').catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(CmsLoginError);
        expect(error).toMatchObject({ responseCode: 'NOTFOUND' });
    });

    it('logoutFromCms posts the logout', async () => {
        const fetchMock = stubFetchSequence(Response.json({ responseInfo: { responseCode: 'OK' } }));

        await logoutFromCms();

        expect(fetchMock).toHaveBeenCalledWith('/rest/auth/logout', expect.objectContaining({ method: 'POST', credentials: 'same-origin' }));
    });

    it('getCmsKeycloakConfig returns the settings, and null for 404', async () => {
        const config = { 'auth-server-url': 'https://sso.example.com', realm: 'cms', resource: 'cms-ui', showSSOButton: true };

        stubFetchSequence(Response.json(config), new Response('', { status: 404 }));

        await expect(getCmsKeycloakConfig()).resolves.toEqual(config);
        await expect(getCmsKeycloakConfig()).resolves.toBeNull();
    });

    it('ssoLoginToCms sends the access token and accepts the session id it gets back', async () => {
        const fetchMock = stubFetchSequence(new Response('1234'));

        await expect(ssoLoginToCms('kc-token')).resolves.toBeUndefined();

        const [url, init] = fetchMock.mock.calls[0]!;

        expect(url).toBe('/rest/auth/ssologin');
        expect(init?.headers).toMatchObject({ Authorization: 'Bearer kc-token' });
    });

    it('ssoLoginToCms throws the response code it gets instead of a session id', async () => {
        stubFetchSequence(new Response('MAINTENANCEMODE'));

        await expect(ssoLoginToCms('kc-token')).rejects.toMatchObject({ name: 'CmsLoginError', responseCode: 'MAINTENANCEMODE' });
    });
});

describe('listCmsFolders', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const FOLDER = { id: 42, name: 'Campaigns', path: '/Corporate Website/Campaigns/', hasSubfolders: true, inherited: false };

    it('lists one page of a folder\'s subfolders in the node, with how many there are', async () => {
        const fetchMock = stubFetchSequence(Response.json({ folders: [FOLDER], numItems: 61, hasMoreItems: true }));

        await expect(listCmsFolders(3, 7, { skipCount: 60, maxItems: 60 })).resolves.toEqual({ folders: [FOLDER], total: 61, hasMore: true });

        const url = new URL(fetchMock.mock.calls[0]![0] as string, 'http://cms.test');

        expect(url.pathname).toBe('/rest/folder/getFolders/7');
        expect(url.searchParams.get('nodeId')).toBe('3');
        expect(url.searchParams.get('skipCount')).toBe('60');
        expect(url.searchParams.get('maxItems')).toBe('60');
        expect(url.searchParams.has('search')).toBe(false);
        expect(url.searchParams.has('recursive')).toBe(false);
        expect(fetchMock.mock.calls[0]![1]).toEqual(expect.objectContaining({ credentials: 'same-origin' }));
    });

    it('searches below the folder, recursively', async () => {
        const fetchMock = stubFetchSequence(Response.json({ folders: [FOLDER] }));

        await expect(listCmsFolders(3, 7, { search: 'Camp', maxItems: 50 })).resolves.toEqual({ folders: [FOLDER], total: 1, hasMore: false });

        const url = new URL(fetchMock.mock.calls[0]![0] as string, 'http://cms.test');

        expect(url.searchParams.get('search')).toBe('Camp');
        expect(url.searchParams.get('recursive')).toBe('true');
        expect(url.searchParams.get('maxItems')).toBe('50');
    });
});

describe('devtools package files', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const file = { path: 'guidelines/10_tone-of-voice.default.md', name: '10_tone-of-voice.default.md', directory: false, size: 120, lastModified: NOW_S };

    it('listCmsNodePackages lists the packages of the node', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [{ name: 'corporate' }], numItems: 1 }));

        await expect(listCmsNodePackages(3)).resolves.toEqual([{ name: 'corporate' }]);
        expect(fetchMock).toHaveBeenCalledWith('/rest/devtools/nodes/3/packages', expect.objectContaining({ credentials: 'same-origin' }));
    });

    it('listCmsPackageFiles lists one directory of files-internal', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [file], numItems: 1 }));

        await expect(listCmsPackageFiles('corporate', 'files-internal', 'guidelines')).resolves.toEqual([file]);
        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/devtools/packages/corporate/files-internal?path=guidelines');
    });

    it('listCmsPackageFiles answers a directory that does not exist yet with no files, and throws other errors', async () => {
        stubFetchSequence(Response.json({}, { status: 404 }), Response.json({}, { status: 403 }));

        await expect(listCmsPackageFiles('corporate', 'files-internal', 'guidelines')).resolves.toEqual([]);
        await expect(listCmsPackageFiles('corporate', 'files-internal', 'guidelines')).rejects.toMatchObject({ status: 403 });
    });

    it('loadCmsPackageFile returns the file as text', async () => {
        const fetchMock = stubFetchSequence(new Response('# Tone of voice\n', { headers: { 'Content-Type': 'text/markdown' } }));

        await expect(loadCmsPackageFile('corporate', 'files-internal', file.path)).resolves.toBe('# Tone of voice\n');
        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/devtools/packages/corporate/files-internal/guidelines/10_tone-of-voice.default.md');
    });

    it('loadCmsPackageFile throws an HttpError for a file that does not exist', async () => {
        stubFetchSequence(Response.json({ messages: [] }, { status: 404 }));

        await expect(loadCmsPackageFile('corporate', 'files-internal', file.path)).rejects.toBeInstanceOf(HttpError);
    });

    it('loadCmsPackageFileBlob returns the file as it is, with the type the CMS answers with', async () => {
        const fetchMock = stubFetchSequence(new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'Content-Type': 'image/png' } }));
        const blob = await loadCmsPackageFileBlob('design-messe', 'files-internal', 'design/revisions/r1/assets/logo 1.png');

        expect(blob.type).toBe('image/png');
        expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([137, 80, 78, 71]);
        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/devtools/packages/design-messe/files-internal/design/revisions/r1/assets/logo%201.png');
        expect(fetchMock.mock.calls[0]![1]).toMatchObject({ credentials: 'same-origin' });
    });

    it('loadCmsPackageFileBlob throws an HttpError for a file that does not exist', async () => {
        stubFetchSequence(Response.json({ messages: [] }, { status: 404 }));

        await expect(loadCmsPackageFileBlob('design-messe', 'files-internal', 'design/x.png')).rejects.toMatchObject({ status: 404 });
    });

    it('saveCmsPackageFile posts the text as a multipart part to the file\'s directory, named as the file', async () => {
        const fetchMock = stubFetchSequence(new Response(null, { status: 201 }));

        await expect(saveCmsPackageFile('corporate', 'files-internal', file.path, '# Tone of voice\n')).resolves.toBeUndefined();

        const [url, init] = fetchMock.mock.calls[0]!;
        const part = (init?.body as FormData).get('file') as File;

        expect(url).toBe('/rest/devtools/packages/corporate/files-internal/guidelines/');
        expect(init?.method).toBe('POST');
        expect(new Headers(init?.headers).has('Content-Type')).toBe(false);
        expect(part.name).toBe('10_tone-of-voice.default.md');
        await expect(part.text()).resolves.toBe('# Tone of voice\n');
    });

    it('saveCmsPackageFile posts a file of the storage\'s root to the root, with the trailing slash', async () => {
        const fetchMock = stubFetchSequence(new Response(null, { status: 201 }));

        await saveCmsPackageFile('corporate', 'files-internal', 'notes.md', '');

        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/devtools/packages/corporate/files-internal/');
    });

    it('saveCmsPackageFile throws an HttpError for a refused save', async () => {
        stubFetchSequence(Response.json({ messages: [] }, { status: 400 }));

        await expect(saveCmsPackageFile('corporate', 'files-internal', file.path, '')).rejects.toMatchObject({ status: 400 });
    });

    it('encodes each segment of a file\'s path, and the package name', async () => {
        const fetchMock = stubFetchSequence(new Response(''));

        await loadCmsPackageFile('my package', 'files-internal', 'guidelines/tone of voice.md');

        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/devtools/packages/my%20package/files-internal/guidelines/tone%20of%20voice.md');
    });

    it('uses the storage it is given: files-private once the CMS has it', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [] }), new Response(''), new Response(null, { status: 201 }), new Response(null, { status: 204 }));

        await listCmsPackageFiles('design-x', 'files-private', 'design');
        await loadCmsPackageFile('design-x', 'files-private', 'design/design.json');
        await uploadCmsPackageFiles('design-x', 'files-private', 'design', [new File(['{}'], 'design.json')]);
        await deleteCmsPackageFile('design-x', 'files-private', 'design/design.json');

        expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
            '/rest/devtools/packages/design-x/files-private?path=design',
            '/rest/devtools/packages/design-x/files-private/design/design.json',
            '/rest/devtools/packages/design-x/files-private/design/',
            '/rest/devtools/packages/design-x/files-private/design/design.json',
        ]);
    });

    it('uploadCmsPackageFiles posts every file as one multipart part to the directory, each under its own name', async () => {
        const fetchMock = stubFetchSequence(new Response(null, { status: 201 }));
        const page = new File(['<html></html>'], 'home.de.html', { type: 'text/html' });
        const image = new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' });

        await expect(uploadCmsPackageFiles('design-x', 'files-internal', 'design/revisions/r0005-2b91/pages', [page, image])).resolves.toBeUndefined();

        const [url, init] = fetchMock.mock.calls[0]!;
        const parts = (init?.body as FormData).getAll('file') as File[];

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(url).toBe('/rest/devtools/packages/design-x/files-internal/design/revisions/r0005-2b91/pages/');
        expect(init?.method).toBe('POST');
        expect(new Headers(init?.headers).has('Content-Type')).toBe(false);
        expect(parts.map((part) => [part.name, part.type])).toEqual([['home.de.html', 'text/html'], ['logo.png', 'image/png']]);
        await expect(parts[0]!.text()).resolves.toBe('<html></html>');
        expect(new Uint8Array(await parts[1]!.arrayBuffer())).toEqual(new Uint8Array([137, 80, 78, 71]));
    });

    it('uploadCmsPackageFiles posts to the storage\'s root, with the trailing slash, for the directory \'\', and encodes the directory', async () => {
        const fetchMock = stubFetchSequence(new Response(null, { status: 201 }), new Response(null, { status: 201 }));

        await uploadCmsPackageFiles('my package', 'files-internal', '', [new File([''], 'notes.md')]);
        await uploadCmsPackageFiles('corporate', 'files-internal', 'design/my pages', [new File([''], 'a.html')]);

        expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
            '/rest/devtools/packages/my%20package/files-internal/',
            '/rest/devtools/packages/corporate/files-internal/design/my%20pages/',
        ]);
    });

    it('uploadCmsPackageFiles throws an HttpError for a refused upload', async () => {
        stubFetchSequence(Response.json({ messages: [] }, { status: 400 }));

        await expect(uploadCmsPackageFiles('corporate', 'files-internal', 'design', [new File([''], 'a.html')])).rejects.toMatchObject({ name: 'HttpError', status: 400 });
    });

    it('deleteCmsPackageFile deletes the file at its path', async () => {
        const fetchMock = stubFetchSequence(new Response(null, { status: 204 }));

        await expect(deleteCmsPackageFile('my package', 'files-internal', 'guidelines/tone of voice.md')).resolves.toBeUndefined();

        const [url, init] = fetchMock.mock.calls[0]!;

        expect(url).toBe('/rest/devtools/packages/my%20package/files-internal/guidelines/tone%20of%20voice.md');
        expect(init?.method).toBe('DELETE');
        expect(init?.credentials).toBe('same-origin');
    });

    it('deleteCmsPackageFile throws an HttpError, also for a file that does not exist', async () => {
        stubFetchSequence(Response.json({ messages: [] }, { status: 404 }), Response.json({ messages: [] }, { status: 403 }));

        await expect(deleteCmsPackageFile('corporate', 'files-internal', 'gone.md')).rejects.toMatchObject({ name: 'HttpError', status: 404 });
        await expect(deleteCmsPackageFile('corporate', 'files-internal', 'locked.md')).rejects.toMatchObject({ name: 'HttpError', status: 403 });
    });
});

describe('CMS page tags', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const pagecontent = { id: 888, name: 'pagecontent', constructId: 1, active: true, properties: { text: { id: 3095, type: 'RICHTEXT', stringValue: '<p>Lorem</p>' } } };

    it('loads the tags of a page in its node, read only', async () => {
        const fetchMock = stubFetchSequence(Response.json({ responseInfo: { responseCode: 'OK' }, page: { id: 32, tags: { pagecontent } } }));

        await expect(loadCmsPageTags(32, 1)).resolves.toEqual({ pagecontent });
        expect(fetchMock).toHaveBeenCalledWith('/rest/page/load/32?nodeId=1', expect.objectContaining({ credentials: 'same-origin' }));
        expect(fetchMock.mock.calls[0]![1]?.method).toBeUndefined();
    });

    it('saves only the given tag, with its loaded state, and releases the lock', async () => {
        const fetchMock = stubFetchSequence(Response.json({ responseInfo: { responseCode: 'OK' } }));
        const tag = { ...pagecontent, active: false, properties: { text: { type: 'RICHTEXT', stringValue: '<p>Neu</p>' } } };

        await saveCmsPageTag(32, tag);

        expect(fetchMock).toHaveBeenCalledWith('/rest/page/save/32', expect.objectContaining({ method: 'POST', credentials: 'same-origin' }));
        expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({ page: { tags: { pagecontent: tag } }, unlock: true });
    });

    it('throws an answer the CMS refused with its code, so the error names it', async () => {
        stubFetchSequence(
            Response.json({ responseInfo: { responseCode: 'NOTFOUND' } }),
            Response.json({ responseInfo: { responseCode: 'LOCKED' } }),
        );

        await expect(loadCmsPageTags(32, 1)).rejects.toBeInstanceOf(HttpError);

        const error = await saveCmsPageTag(32, pagecontent).catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(HttpError);
        expect(errorMessageKey(error)).toBe('errors.cms.LOCKED');
    });
});

describe('CMS UI language', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('reads the language of the CMS session', async () => {
        const fetchMock = stubFetchSequence(Response.json({ responseInfo: { responseCode: 'OK' }, code: 'de' }));

        await expect(getCmsUiLanguage()).resolves.toBe('de');
        expect(fetchMock).toHaveBeenCalledWith('/rest/i18n/get', expect.objectContaining({ credentials: 'same-origin' }));
    });

    it('throws an answer without a language or with another code than OK', async () => {
        stubFetchSequence(
            Response.json({ responseInfo: { responseCode: 'FAILURE' } }),
            Response.json({ responseInfo: { responseCode: 'OK' } }),
        );

        await expect(getCmsUiLanguage()).rejects.toBeInstanceOf(HttpError);
        await expect(getCmsUiLanguage()).rejects.toBeInstanceOf(HttpError);
    });
});

describe('createCmsPasswordLink', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('posts to the user\'s password link with the CMS session cookie and returns the token and its expiry', async () => {
        const fetchMock = stubFetchSequence(Response.json({ responseInfo: { responseCode: 'OK' }, token: 'jwt-1', expiresAt: NOW_S + 86400 }));

        await expect(createCmsPasswordLink(1342)).resolves.toEqual({ token: 'jwt-1', expiresAt: NOW_S + 86400 });

        const [url, init] = fetchMock.mock.calls[0]!;

        expect(url).toBe('/rest/user/1342/passwordLink');
        expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin' });
    });

    it('throws a refusal the CMS answers with 200 as an HttpError carrying its response code', async () => {
        const body = { responseInfo: { responseCode: 'FAILURE' }, messages: [] };

        stubFetchSequence(Response.json(body));

        await expect(createCmsPasswordLink(1342)).rejects.toMatchObject({ name: 'HttpError', body });
    });

    it('throws an HttpError for a user the session may not edit', async () => {
        stubFetchSequence(Response.json({ responseInfo: { responseCode: 'PERMISSION' } }, { status: 403 }));

        await expect(createCmsPasswordLink(1342)).rejects.toBeInstanceOf(HttpError);
    });
});

describe('cmsPasswordLinkUrl', () => {
    it('links the editor UI\'s set-password page on this host, past single sign-on, with the token encoded', () => {
        expect(cmsPasswordLinkUrl('a.b+c')).toBe(`${window.location.origin}/editor/?skip-sso#/set-password?token=a.b%2Bc`);
    });
});

describe('loadCmsNode', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('loads the node with the session cookie and resolves it, its root folder included', async () => {
        const fetchMock = stubFetchSequence(Response.json({ node: { id: 3, name: 'Website', folderId: 21 } }));

        await expect(loadCmsNode(3)).resolves.toMatchObject({ id: 3, folderId: 21 });
        expect(fetchMock).toHaveBeenCalledWith('/rest/node/3', expect.objectContaining({ credentials: 'same-origin' }));
    });
});

describe('listCmsNodePortalImplementations', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('lists the portal implementations assigned to the node, and none when the CMS names none', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [{ id: 4, keyword: 'website', name: 'Website' }] }), Response.json({}));

        await expect(listCmsNodePortalImplementations(3)).resolves.toEqual([{ id: 4, keyword: 'website', name: 'Website' }]);
        expect(fetchMock).toHaveBeenCalledWith('/rest/node/3/portalimplementations', expect.objectContaining({ credentials: 'same-origin' }));
        await expect(listCmsNodePortalImplementations(3)).resolves.toEqual([]);
    });
});

describe('putCmsPortalImplementationFile', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('puts the content in the branch, the path\'s segments encoded and the Blob\'s type as the content type', async () => {
        const fetchMock = stubFetchSequence(Response.json({ file: { id: 9 } }));
        const content = new Blob(['body {}'], { type: 'text/css' });

        await expect(putCmsPortalImplementationFile(4, 'static/design/12/css/my style.css', content, '12')).resolves.toBeUndefined();

        const [url, init] = fetchMock.mock.calls[0]!;

        expect(url).toBe('/rest/portalimplementations/4/content/static/design/12/css/my%20style.css?branch=12');
        expect(init).toMatchObject({ method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'text/css' }, body: content });
    });

    it('sends no content type for a Blob without one, so the CMS guesses it from the name', async () => {
        const fetchMock = stubFetchSequence(Response.json({ file: { id: 9 } }));

        await putCmsPortalImplementationFile(4, 'static/a.bin', new Blob(['x']), '12');

        expect(fetchMock.mock.calls[0]![1]?.headers).toEqual({ Accept: 'application/json' });
    });

    it('throws an HttpError for a portal implementation that does not exist', async () => {
        stubFetchSequence(Response.json({ messages: [] }, { status: 404 }));

        await expect(putCmsPortalImplementationFile(4, 'templates/home.hbs', new Blob(['x']), '12')).rejects.toMatchObject({ name: 'HttpError', status: 404 });
    });
});

describe('listCmsTemplateObjectProperties', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('lists the object property definitions of templates', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [{ id: 7, keyword: 'object.templateName', constructId: 5 }] }));

        await expect(listCmsTemplateObjectProperties()).resolves.toEqual([{ id: 7, keyword: 'object.templateName', constructId: 5 }]);
        expect(fetchMock).toHaveBeenCalledWith('/rest/objectproperty?type=template', expect.objectContaining({ credentials: 'same-origin' }));
    });
});

describe('listCmsTemplateTags', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('lists a template\'s tags with their constructs, in the branch if given, and none when the CMS names none', async () => {
        const tag = { name: 'tagtyp_1', constructId: 44, construct: { id: 44, name: 'Tagtyp 1', parts: [{ keyword: 'text', name: 'Text', type: 'STRING', editable: true }] } };
        const fetchMock = stubFetchSequence(Response.json({ items: [tag] }), Response.json({}));

        await expect(listCmsTemplateTags(13, '4')).resolves.toEqual([tag]);
        await expect(listCmsTemplateTags(13)).resolves.toEqual([]);
        expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/rest/template/13/tag?embed=construct&branch=4', '/rest/template/13/tag?embed=construct']);
    });
});

describe('listCmsMarkupLanguages', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('lists the markup languages, and none when the CMS names none', async () => {
        const fetchMock = stubFetchSequence(Response.json({ items: [{ id: 1, name: 'HTML', extension: 'html' }] }), Response.json({}));

        await expect(listCmsMarkupLanguages()).resolves.toEqual([{ id: 1, name: 'HTML', extension: 'html' }]);
        expect(fetchMock).toHaveBeenCalledWith('/rest/markupLanguage', expect.objectContaining({ credentials: 'same-origin' }));
        await expect(listCmsMarkupLanguages()).resolves.toEqual([]);
    });
});

describe('createCmsTemplate', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('creates the template in the branch with POST, its text object tags as STRING properties of their part', async () => {
        const fetchMock = stubFetchSequence(Response.json({ template: { id: 88, name: 'Nordlicht · home' }, responseInfo: { responseCode: 'OK' } }));

        await expect(createCmsTemplate({
            name: 'Nordlicht · home',
            folderId: 21,
            markupLanguageId: 1,
            source: '',
            textObjectTags: { 'object.templateName': { constructId: 5, part: 'text', text: 'design-12-home' } },
        }, '12')).resolves.toEqual({ id: 88, name: 'Nordlicht · home' });

        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/template?branch=12');
        expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'POST', credentials: 'same-origin' });
        expect(postedBody(fetchMock)).toEqual({
            template: {
                name: 'Nordlicht · home',
                folderId: 21,
                source: '',
                markupLanguage: { id: 1 },
                objectTags: {
                    'object.templateName': {
                        name: 'object.templateName',
                        constructId: 5,
                        active: true,
                        properties: { text: { type: 'STRING', stringValue: 'design-12-home' } },
                    },
                },
            },
        });
    });

    it('throws an HttpError when the CMS refuses', async () => {
        stubFetchSequence(Response.json({ messages: [] }, { status: 403 }));

        await expect(createCmsTemplate({ name: 'x', folderId: 21, markupLanguageId: 1, source: '' }, '12')).rejects.toMatchObject({ name: 'HttpError', status: 403 });
    });
});

describe('previewCmsPage', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('renders the unsaved page in the branch with POST and resolves the HTML', async () => {
        const fetchMock = stubFetchSequence(Response.json({ preview: '<html>home</html>', responseInfo: { responseCode: 'OK' } }));

        await expect(previewCmsPage({ name: 'Preview', folderId: 21, templateId: 88 }, 41, '12')).resolves.toBe('<html>home</html>');
        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/page/preview?branch=12');
        expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'POST', credentials: 'same-origin' });
        expect(postedBody(fetchMock)).toEqual({ page: { name: 'Preview', folderId: 21, templateId: 88 }, nodeId: 41 });
    });

    it('throws a refusal the CMS answers with 200 as an HttpError carrying its response code', async () => {
        const body = { responseInfo: { responseCode: 'FAILURE', responseMessage: 'Rendering the page preview failed' }, preview: '' };

        stubFetchSequence(Response.json(body));

        await expect(previewCmsPage({ name: 'Preview', folderId: 21, templateId: 88 }, 41, '12')).rejects.toMatchObject({ name: 'HttpError', status: 200, body });
    });
});

describe('loadCmsPortalImplementationFile', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('loads the file of the portal implementation in the branch, the path\'s segments encoded', async () => {
        const fetchMock = stubFetchSequence(new Response('body {}', { headers: { 'Content-Type': 'text/css' } }));
        const blob = await loadCmsPortalImplementationFile(4, 'static/design/12/css/my site.css', '12');

        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/portalimplementations/4/content/static/design/12/css/my%20site.css?branch=12');
        expect(fetchMock.mock.calls[0]![1]).toMatchObject({ credentials: 'same-origin' });
        expect(blob.type).toBe('text/css');
        expect(await blob.text()).toBe('body {}');
    });

    it('throws an HttpError for a file the branch does not have', async () => {
        stubFetchSequence(Response.json({ messages: [] }, { status: 404 }));

        await expect(loadCmsPortalImplementationFile(4, 'static/a.css', '12')).rejects.toMatchObject({ name: 'HttpError', status: 404 });
    });
});

describe('repairCmsContentRepository', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('repairs the content repository with PUT, waiting for the end, and resolves the check\'s outcome', async () => {
        const fetchMock = stubFetchSequence(Response.json({ contentRepository: { id: 3, name: 'Mesh', checkStatus: 'ok', checkResult: 'All fine' }, responseInfo: { responseCode: 'OK' } }));

        await expect(repairCmsContentRepository(3)).resolves.toEqual({ checkStatus: 'ok', checkResult: 'All fine' });
        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/contentrepositories/3/structure/repair?wait=0');
        expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'PUT', credentials: 'same-origin' });
    });

    it('throws a refusal the CMS answers with 200, and one with an error status', async () => {
        stubFetchSequence(Response.json({ responseInfo: { responseCode: 'FAILURE' } }), Response.json({ messages: [] }, { status: 403 }));

        await expect(repairCmsContentRepository(3)).rejects.toMatchObject({ name: 'HttpError', status: 200 });
        await expect(repairCmsContentRepository(3)).rejects.toMatchObject({ name: 'HttpError', status: 403 });
    });
});

describe('mergeCmsBranch', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('merges the branch with POST and the session cookie, its id encoded in the path', async () => {
        const fetchMock = stubFetchSequence(Response.json({ conflicts: [], responseInfo: { responseCode: 'OK' } }));

        await expect(mergeCmsBranch('12')).resolves.toBeUndefined();
        expect(fetchMock).toHaveBeenCalledWith('/rest/branch/12/merge', expect.objectContaining({ method: 'POST', credentials: 'same-origin' }));
    });

    it('throws the conflicts of a rejected merge, and every other error as an HttpError', async () => {
        const conflicts = [{ type: 'template', id: 88, keyword: 'Nordlicht · home', reason: 'duplicate' }];

        stubFetchSequence(Response.json({ conflicts, responseInfo: { responseCode: 'FAILURE' } }, { status: 409 }), Response.json({ messages: [] }, { status: 403 }));

        await expect(mergeCmsBranch('12')).rejects.toMatchObject({ name: 'CmsBranchMergeConflictError', conflicts });
        await expect(mergeCmsBranch('12')).rejects.toMatchObject({ name: 'HttpError', status: 403 });
    });
});
