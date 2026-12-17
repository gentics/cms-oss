import { afterEach, describe, expect, it, vi } from 'vitest';

import i18n from '@shared/i18n';
import { HttpError } from '@shared/services/httpService/httpService';

import { deflate, zip } from '@/test/zip';

import { deleteTemplateSet, fetchSetTemplates, fetchTemplateFile, fetchTemplatePage, fetchTemplateSet, fetchTemplateSets, importTemplateSet, linkedTemplate, templateFile, TemplateSetNameTakenError } from './templateSetService';

function design(targetId: string, status: string, at: string, revisionCount = 1) {
    const revisions = Array.from({ length: revisionCount }, (_, i) => ({ id: `r000${revisionCount - i}-aaaa`, status: 'verified', by: 'genaix', at: '2026-12-01T00:00:00Z' }));

    revisions[0] = { ...revisions[0]!, status, at };

    return { target_id: targetId, source_node_id: 3, node_id: 41, base: 'base/', current_revision: revisions[0]!.id, revisions };
}

// The files-private storage of the package `design-studio`.
const ROOT = '/rest/devtools/packages/design-studio/files-private';

type Answer = object | string | number;

// The files of the set of the branch `branch`: its `design.json` and, in its current revision, the page files `pages`.
function set(branch: string, designJson: ReturnType<typeof design>, pages: string[] = []): Record<string, Answer> {
    const dir = `branches/${branch}/design`;

    return {
        [`${dir}/design.json`]: designJson,
        ...Object.fromEntries(pages.map((page) => [`${dir}/revisions/${designJson.current_revision}/pages/${page}`, '<html></html>'])),
    };
}

/**
 * The CMS: the storage `ROOT` holds `files`, by path; each answers its text (an object as JSON) or, if a number, that
 * HTTP status. A directory is listed while a file lies in it, otherwise `404`; `listStatus` answers every listing
 * instead. Deleting a file answers `deleteStatus` and deleting a branch (`/rest/branch/{id}`) `branchStatus`; a file
 * deleted with `204` is gone. Creating a branch answers branch 21 with the name sent, or `createStatus`; uploading into
 * a directory answers `uploadStatus` and, with `201`, stores the files. `GET /rest/branch` lists `branches`, by
 * default one branch per directory under `branches/`; a branch created is added, one deleted with `204` removed.
 */
function stubCms(files: Record<string, Answer>, { listStatus, deleteStatus = 204, branchStatus = 204, createStatus = 200, uploadStatus = 201, branches }: {
    branches?: string[];
    listStatus?: number;
    deleteStatus?: number;
    branchStatus?: number;
    createStatus?: number;
    uploadStatus?: number;
} = {}) {
    const stored = { ...files };
    const branchIds = new Set(branches ?? Object.keys(files).flatMap((path) => /^branches\/([^/]+)\//.exec(path)?.[1] ?? []));
    const notFound = () => Response.json({}, { status: 404 });
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
        const url = String(input);

        if (url === '/rest/branch' && init?.method === 'POST') {
            const { name } = JSON.parse(String(init.body)) as { name: string };

            if (createStatus === 200) {
                branchIds.add('21');
            }

            return createStatus === 200 ? Response.json({ branch: { id: 21, name }, responseInfo: { responseCode: 'OK' } }) : Response.json({}, { status: createStatus });
        }

        if (url === '/rest/branch') {
            return Response.json({ items: [...branchIds].map((id) => ({ id: /^\d+$/.test(id) ? Number(id) : id, name: `branch ${id}` })) });
        }

        if (url.startsWith(`${ROOT}/`) && url.endsWith('/') && init?.method === 'POST') {
            if (uploadStatus === 201) {
                const directory = url.slice(ROOT.length + 1, -1).split('/').map(decodeURIComponent).join('/');

                for (const part of (init.body as FormData).getAll('file') as File[]) {
                    stored[`${directory}/${part.name}`] = await part.text();
                }
            }

            return new Response(uploadStatus === 201 ? null : '{}', { status: uploadStatus });
        }

        if (url.startsWith('/rest/branch/') && init?.method === 'DELETE') {
            if (branchStatus === 204) {
                branchIds.delete(decodeURIComponent(url.slice('/rest/branch/'.length)));
            }

            return new Response(branchStatus === 204 ? null : '{}', { status: branchStatus });
        }

        if (url.startsWith(`${ROOT}?`)) {
            if (listStatus) {
                return Response.json({}, { status: listStatus });
            }

            const dir = new URL(url, 'http://cms').searchParams.get('path')!;
            const entries = new Map<string, boolean>();

            for (const path of Object.keys(stored).filter((key) => key.startsWith(`${dir}/`))) {
                const [name, ...rest] = path.slice(dir.length + 1).split('/');

                entries.set(name!, rest.length > 0 || entries.get(name!) === true);
            }

            const items = [...entries].map(([name, directory]) => ({ path: `${dir}/${name}`, name, directory, size: 0, lastModified: 0 }));

            return items.length ? Response.json({ items }) : notFound();
        }

        if (url.startsWith(`${ROOT}/`)) {
            const path = url.slice(ROOT.length + 1).split('/').map(decodeURIComponent).join('/');

            if (init?.method === 'DELETE') {
                if (deleteStatus === 204) {
                    delete stored[path];
                }

                return new Response(deleteStatus === 204 ? null : '{}', { status: deleteStatus });
            }

            const answer = stored[path];

            if (answer === undefined) {
                return notFound();
            }

            if (typeof answer === 'number') {
                return Response.json({}, { status: answer });
            }

            return new Response(typeof answer === 'string' ? answer : JSON.stringify(answer));
        }

        return notFound();
    });

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
}

// The URLs `fetchMock` sent DELETE to, in order.
function deleted(fetchMock: ReturnType<typeof stubCms>): string[] {
    return fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([url]) => String(url));
}

// The files uploaded, in order: each one's path in the storage, its type and its text.
async function uploads(fetchMock: ReturnType<typeof stubCms>): Promise<{ path: string; type: string; text: string }[]> {
    const posted = fetchMock.mock.calls.filter(([url, init]) => String(url).startsWith(`${ROOT}/`) && init?.method === 'POST');

    return Promise.all(posted.flatMap(([url, init]) => {
        const directory = String(url).slice(ROOT.length + 1, -1).split('/').map(decodeURIComponent).join('/');

        return ((init?.body as FormData).getAll('file') as File[]).map(async (file) => ({ path: `${directory}/${file.name}`, type: file.type, text: await file.text() }));
    }));
}

describe('fetchTemplateSets', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('lists the branch directories with a design.json as sets: named by target, with the current revision\'s status, time and page files', async () => {
        stubCms({
            ...set('12', design('umdasch-2026-11', 'verified', '2026-12-14T10:12:00Z', 3), ['home.de.html', 'home.en.html', 'news.de.html']),
            ...set('15', design('messe-2027', 'draft', '2026-12-10T08:00:00Z')),
            'branches/20/notes.txt': 'no design here',
            'branches/readme.txt': 'not a branch',
        });

        expect(await fetchTemplateSets()).toEqual([
            { id: '12', name: 'umdasch-2026-11', status: 'verified', versionCount: 3, pageCount: 3, updatedAt: new Date('2026-12-14T10:12:00Z'), nodeId: 41 },
            { id: '15', name: 'messe-2027', status: 'draft', versionCount: 1, pageCount: 0, updatedAt: new Date('2026-12-10T08:00:00Z'), nodeId: 41 },
        ]);
    });

    it('reads files-private of the package design-studio, with the session cookie and the signal', async () => {
        const fetchMock = stubCms(set('12', design('umdasch-2026-11', 'draft', '2026-12-14T10:12:00Z'), ['home.de.html']));
        const controller = new AbortController();

        await fetchTemplateSets(controller.signal);

        expect(fetchMock).toHaveBeenCalledWith(`${ROOT}?path=branches`, expect.objectContaining({ credentials: 'same-origin', signal: controller.signal }));
        expect(fetchMock).toHaveBeenCalledWith(`${ROOT}/branches/12/design/design.json`, expect.objectContaining({ credentials: 'same-origin', signal: controller.signal }));
        expect(fetchMock).toHaveBeenCalledWith(`${ROOT}?path=branches%2F12%2Fdesign%2Frevisions%2Fr0001-aaaa%2Fpages`, expect.objectContaining({ signal: controller.signal }));
    });

    it('counts the files of the current revision\'s pages, not its directories nor another revision\'s pages', async () => {
        const designJson = design('umdasch-2026-11', 'draft', '2026-12-14T10:12:00Z', 2);

        stubCms({
            ...set('12', designJson, ['home.de.html', 'home.en.html']),
            'branches/12/design/revisions/r0002-aaaa/pages/assets/logo.svg': '<svg></svg>',
            'branches/12/design/revisions/r0001-aaaa/pages/old.de.html': '<html></html>',
        });

        expect((await fetchTemplateSets())[0]?.pageCount).toBe(2);
    });

    it('lists the sets last changed first, whatever the order of the branches', async () => {
        stubCms({
            ...set('1', design('older', 'draft', '2026-12-01T00:00:00Z')),
            ...set('2', design('newest', 'promoted', '2026-12-14T00:00:00Z')),
            ...set('3', design('middle', 'approved', '2026-12-07T00:00:00Z')),
        });

        expect((await fetchTemplateSets()).map((templateSet) => templateSet.name)).toEqual(['newest', 'middle', 'older']);
    });

    it('lists none when the package has no branches directory, or no branch has a design.json', async () => {
        stubCms({});

        expect(await fetchTemplateSets()).toEqual([]);

        stubCms({ 'branches/20/notes.txt': 'no design here' });

        expect(await fetchTemplateSets()).toEqual([]);
    });

    it('skips, without a request, a directory whose CMS branch is gone, such as that of a deleted set', async () => {
        const fetchMock = stubCms({
            ...set('12', design('umdasch-2026-11', 'verified', '2026-12-14T10:12:00Z')),
            ...set('15', design('messe-2027', 'draft', '2026-12-10T08:00:00Z')),
            'branches/16/design/notes.txt': 'left behind',
        }, { branches: ['12'] });

        expect((await fetchTemplateSets()).map((templateSet) => templateSet.id)).toEqual(['12']);
        expect(fetchMock).toHaveBeenCalledWith('/rest/branch', expect.anything());
        expect(fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => /branches%2F1[56]|branches\/1[56]/.test(url))).toEqual([]);
    });

    it('lists a set without a revision yet as a draft since its created_at, by its name, with no versions and no pages', async () => {
        const fetchMock = stubCms({
            'branches/21/design/design.json': {
                target_id: '21', source_node_id: null, node_id: null, base: null, current_revision: null, revisions: [],
                branch_id: 21, branch_name: 'Agentur Nordlicht', name: 'Agentur Nordlicht', file_count: 2, import_type: 'zip', created_at: '2026-12-15T09:00:00.000Z',
            },
        });

        expect(await fetchTemplateSets()).toEqual([
            { id: '21', name: 'Agentur Nordlicht', status: 'draft', versionCount: 0, pageCount: 0, updatedAt: new Date('2026-12-15T09:00:00.000Z'), nodeId: null },
        ]);
        expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining('revisions'), expect.anything());
    });

    it('takes a set\'s node from its node_id, and none when that is not a number', async () => {
        stubCms({
            ...set('12', { ...design('umdasch-2026-11', 'verified', '2026-12-14T10:12:00Z'), node_id: 42 }),
            'branches/15/design/design.json': { ...design('messe-2027', 'draft', '2026-12-10T08:00:00Z'), node_id: '42' },
        });

        expect((await fetchTemplateSets()).map((templateSet) => [templateSet.id, templateSet.nodeId])).toEqual([['12', 42], ['15', null]]);
    });

    it.each([
        ['not JSON', '{ target_id: '],
        ['without target_id', { current_revision: 'r0001-aaaa', revisions: [{ id: 'r0001-aaaa', status: 'draft', at: '2026-12-01T00:00:00Z' }] }],
        ['whose current revision is not listed', { target_id: 'x', current_revision: 'r0009-aaaa', revisions: [{ id: 'r0001-aaaa', status: 'draft', at: '2026-12-01T00:00:00Z' }] }],
        ['with an unknown status', design('x', 'frozen', '2026-12-01T00:00:00Z')],
        ['without a valid time', design('x', 'draft', 'yesterday')],
        ['without a revision and without created_at', { target_id: 'x', current_revision: null, revisions: [] }],
    ])('leaves out a design.json %s with a warning, and lists the others', async (_case, broken) => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        stubCms({ 'branches/broken/design/design.json': broken, ...set('15', design('messe-2027', 'draft', '2026-12-10T08:00:00Z')) });

        expect((await fetchTemplateSets()).map((templateSet) => templateSet.id)).toEqual(['15']);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('design-studio/branches/broken/design/design.json'));
    });

    it('throws when the branches cannot be listed, or a design.json cannot be read for another reason than 404', async () => {
        stubCms({}, { listStatus: 403 });

        await expect(fetchTemplateSets()).rejects.toMatchObject({ name: 'HttpError', status: 403 });

        stubCms({ ...set('15', design('messe-2027', 'draft', '2026-12-10T08:00:00Z')), 'branches/16/design/design.json': 500 });

        await expect(fetchTemplateSets()).rejects.toThrow(HttpError);
    });
});

describe('fetchTemplateSet', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('reads one set from its branch directory\'s design.json, with its current revision and the version of it', async () => {
        const fetchMock = stubCms({
            ...set('12', { ...design('umdasch-2026-11', 'verified', '2026-12-14T10:12:00Z'), current_revision: 'r0012-7f3a', revisions: [{ id: 'r0012-7f3a', status: 'verified', by: 'genaix', at: '2026-12-14T10:12:00Z' }] }, ['home.de.html']),
        });
        const controller = new AbortController();

        expect(await fetchTemplateSet('12', controller.signal)).toEqual(
            { id: '12', name: 'umdasch-2026-11', status: 'verified', versionCount: 1, pageCount: 1, updatedAt: new Date('2026-12-14T10:12:00Z'), nodeId: 41, currentRevision: 'r0012-7f3a', revision: 12 },
        );
        expect(fetchMock).toHaveBeenCalledWith(`${ROOT}/branches/12/design/design.json`, expect.objectContaining({ signal: controller.signal }));
    });

    it('has no revision for a set without one, nor a version for a revision id without a sequence number', async () => {
        stubCms({
            'branches/21/design/design.json': { target_id: '21', node_id: 41, current_revision: null, revisions: [], name: 'Nordlicht', created_at: '2026-12-16T09:00:00Z' },
            ...set('22', { ...design('odd', 'draft', '2026-12-14T10:12:00Z'), current_revision: 'first', revisions: [{ id: 'first', status: 'draft', by: 'genaix', at: '2026-12-14T10:12:00Z' }] }),
        });

        expect(await fetchTemplateSet('21')).toMatchObject({ id: '21', currentRevision: null, revision: null });
        expect(await fetchTemplateSet('22')).toMatchObject({ id: '22', currentRevision: 'first', revision: null });
    });

    it('resolves null for a branch directory without a design.json, or one it cannot read', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        stubCms({ 'branches/13/design/design.json': '{ target_id: ' });

        expect(await fetchTemplateSet('12')).toBeNull();
        expect(await fetchTemplateSet('13')).toBeNull();
    });

    it('throws every other failure', async () => {
        stubCms({ 'branches/12/design/design.json': 403 });

        await expect(fetchTemplateSet('12')).rejects.toMatchObject({ name: 'HttpError', status: 403 });
    });
});

describe('fetchSetTemplates', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const pages = 'branches/12/design/revisions/r0002-7f3a/pages';
    const file = (name: string, directory = false) => ({ path: `${pages}/${name}`, name, directory, size: 1, lastModified: 0 });

    /** A CMS whose listing of the revision's pages answers `items`, or `status`. */
    function stubListing(items: object[], status = 200) {
        const fetchMock = vi.fn<typeof fetch>(async () => (status === 200 ? Response.json({ items }) : Response.json({}, { status })));

        vi.stubGlobal('fetch', fetchMock);

        return fetchMock;
    }

    it('lists the page files of the revision as templates by page key, sorted by key, with their file per language', async () => {
        const fetchMock = stubListing([file('news.de.html'), file('home.en.html'), file('home.de.html'), file('kontakt.de.html')]);
        const controller = new AbortController();

        expect(await fetchSetTemplates('12', 'r0002-7f3a', controller.signal)).toEqual([
            { key: 'home', files: { en: `${pages}/home.en.html`, de: `${pages}/home.de.html` } },
            { key: 'kontakt', files: { de: `${pages}/kontakt.de.html` } },
            { key: 'news', files: { de: `${pages}/news.de.html` } },
        ]);
        expect(fetchMock).toHaveBeenCalledWith(
            `${ROOT}?path=branches%2F12%2Fdesign%2Frevisions%2Fr0002-7f3a%2Fpages`,
            expect.objectContaining({ credentials: 'same-origin', signal: controller.signal }),
        );
    });

    it('ignores directories and files that are no page file of a language', async () => {
        stubListing([file('assets', true), file('home.html'), file('notes.txt'), file('home.de.html')]);

        expect((await fetchSetTemplates('12', 'r0002-7f3a')).map(({ key }) => key)).toEqual(['home']);
    });

    it('has none for a revision without pages', async () => {
        stubListing([], 404);

        expect(await fetchSetTemplates('12', 'r0002-7f3a')).toEqual([]);
    });
});

describe('templateFile', () => {
    const template = { key: 'home', files: { en: 'pages/home.en.html', de: 'pages/home.de.html', fr: 'pages/home.fr.html' } };

    it('takes the file in the language asked for', () => {
        expect(templateFile(template, 'en')).toBe('pages/home.en.html');
    });

    it('takes the first language alphabetically without one in that language', () => {
        expect(templateFile(template, 'it')).toBe('pages/home.de.html');
    });
});

describe('linkedTemplate', () => {
    const pages = 'branches/12/design/revisions/r0002-7f3a/pages';
    const template = (key: string, ...languages: string[]) => ({ key, files: Object.fromEntries(languages.map((language) => [language, `${pages}/${key}.${language}.html`])) });
    const templates = [template('home', 'de', 'en'), template('kontakt', 'de'), template('ueber-uns', 'de')];
    const linked = (href: string, set = templates) => linkedTemplate(set, `${pages}/kontakt.de.html`, href)?.key;

    it('finds a template by its name before the import, as imported pages link to each other', () => {
        expect(linked('kontakt.html')).toBe('kontakt');
        expect(linked('./kontakt.htm?from=nav#form')).toBe('kontakt');
        expect(linked('/kontakt.html')).toBe('kontakt');
        expect(linked('ueber.uns.html')).toBe('ueber-uns');
    });

    it('finds a template by the name of one of its page files', () => {
        expect(linked('home.en.html')).toBe('home');
    });

    it('takes `/` for the start page: `index`, else `home`, else none', () => {
        expect(linked('/')).toBe('home');
        expect(linked('./#top')).toBe('home');
        expect(linked('/', [...templates, template('index', 'de')])).toBe('index');
        expect(linked('/', [template('kontakt', 'de')])).toBeUndefined();
    });

    it('finds none for other sites, other files, unknown pages and paths outside the pages', () => {
        for (const href of ['', '#form', 'https://example.com/kontakt.html', '//example.com/kontakt.html', 'mailto:a@example.com', 'impressum.html', 'de/kontakt.html', '../kontakt.html', 'kontakt.pdf']) {
            expect(linked(href), href).toBeUndefined();
        }
    });
});

describe('fetchTemplatePage', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('reads the page file from files-private of the package design-studio', async () => {
        const fetchMock = vi.fn<typeof fetch>(async () => new Response('<h1>Home</h1>'));

        vi.stubGlobal('fetch', fetchMock);

        expect(await fetchTemplatePage('branches/12/design/revisions/r0002-7f3a/pages/home.de.html')).toBe('<h1>Home</h1>');
        expect(fetchMock).toHaveBeenCalledWith(`${ROOT}/branches/12/design/revisions/r0002-7f3a/pages/home.de.html`, expect.anything());
    });
});

describe('fetchTemplateFile', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('reads any design file from files-private of the package design-studio as it is', async () => {
        const fetchMock = vi.fn<typeof fetch>(async () => new Response('body{}', { headers: { 'Content-Type': 'text/css' } }));

        vi.stubGlobal('fetch', fetchMock);

        const blob = await fetchTemplateFile('branches/12/design/revisions/r0002-7f3a/assets/site.css');

        expect(blob.type).toBe('text/css');
        expect(await blob.text()).toBe('body{}');
        expect(fetchMock).toHaveBeenCalledWith(`${ROOT}/branches/12/design/revisions/r0002-7f3a/assets/site.css`, expect.anything());
    });
});

describe('deleteTemplateSet', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    const files = {
        ...set('12', design('umdasch-2026-11', 'draft', '2026-12-14T10:12:00Z'), ['home.de.html', 'home.en.html']),
        'branches/12/design/identity.json': '{}',
        ...set('15', design('messe-2027', 'draft', '2026-12-10T08:00:00Z'), ['home.de.html']),
    };

    it('deletes every file under the set\'s branch directory, then its CMS branch, and its design.json last', async () => {
        const fetchMock = stubCms(files);

        await expect(deleteTemplateSet('12')).resolves.toBeUndefined();

        const calls = deleted(fetchMock);

        expect(calls.slice(0, 3).sort()).toEqual([
            `${ROOT}/branches/12/design/identity.json`,
            `${ROOT}/branches/12/design/revisions/r0001-aaaa/pages/home.de.html`,
            `${ROOT}/branches/12/design/revisions/r0001-aaaa/pages/home.en.html`,
        ]);
        expect(calls.slice(3)).toEqual(['/rest/branch/12', `${ROOT}/branches/12/design/design.json`]);
        expect(fetchMock).toHaveBeenCalledWith('/rest/branch/12', expect.objectContaining({ method: 'DELETE', credentials: 'same-origin' }));
        expect((await fetchTemplateSets()).map((templateSet) => templateSet.id)).toEqual(['15']);
    });

    it('takes a file or branch that does not exist as deleted', async () => {
        stubCms(files, { deleteStatus: 404, branchStatus: 404 });

        await expect(deleteTemplateSet('12')).resolves.toBeUndefined();
    });

    it('throws every other failure, and keeps the design.json when the branch cannot be deleted, so the set stays listed', async () => {
        stubCms(files, { deleteStatus: 500 });

        await expect(deleteTemplateSet('12')).rejects.toMatchObject({ name: 'HttpError', status: 500 });

        const fetchMock = stubCms(files, { branchStatus: 403 });

        await expect(deleteTemplateSet('12')).rejects.toMatchObject({ name: 'HttpError', status: 403 });
        expect(deleted(fetchMock)).not.toContain(`${ROOT}/branches/12/design/design.json`);
        expect((await fetchTemplateSets()).map((templateSet) => templateSet.id)).toEqual(['12', '15']);
    });

    // The CMS stand-in, except that the requests in `failures` (by method and URL) fail first: each as often as given,
    // with a 502 or a network error. Answers how often each request was sent.
    function stubFlakyCms(failures: Record<string, { times: number; error: 502 | 'network' }>) {
        const fetchMock = stubCms(files);
        const cms = fetchMock.getMockImplementation()!;
        const sent = new Map<string, number>();

        fetchMock.mockImplementation(async (input, init) => {
            const request = `${init?.method ?? 'GET'} ${String(input)}`;
            const count = (sent.get(request) ?? 0) + 1;
            const failure = failures[request];

            sent.set(request, count);

            if (failure && count <= failure.times) {
                if (failure.error === 'network') {
                    throw new TypeError('Failed to fetch');
                }

                return new Response(null, { status: 502 });
            }

            return cms(input, init);
        });

        return { fetchMock, sent };
    }

    const page = `DELETE ${ROOT}/branches/12/design/revisions/r0001-aaaa/pages/home.de.html`;
    // The listing of the set's own directory, the first request of a delete.
    const listing = `GET ${ROOT}?path=branches%2F12`;

    it('tries a request again that fails with a 502 or a network error, and deletes the set', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout'] });
        const { sent } = stubFlakyCms({
            [listing]: { times: 1, error: 502 },
            [page]: { times: 2, error: 502 },
            'DELETE /rest/branch/12': { times: 1, error: 'network' },
        });

        const deleting = deleteTemplateSet('12');

        await vi.runAllTimersAsync();
        await deleting;

        expect([sent.get(listing), sent.get(page), sent.get('DELETE /rest/branch/12')]).toEqual([2, 3, 2]);
        expect((await fetchTemplateSets()).map((templateSet) => templateSet.id)).toEqual(['15']);
    });

    it('gives up after three tries: throws the 502 and keeps the design.json, so the delete can be repeated', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout'] });
        const { fetchMock, sent } = stubFlakyCms({ [page]: { times: 3, error: 502 } });

        const deleting = expect(deleteTemplateSet('12')).rejects.toMatchObject({ name: 'HttpError', status: 502 });

        await vi.runAllTimersAsync();
        await deleting;

        expect(sent.get(page)).toBe(3);
        expect(deleted(fetchMock)).not.toContain(`${ROOT}/branches/12/design/design.json`);
        expect((await fetchTemplateSets()).map((templateSet) => templateSet.id)).toEqual(['12', '15']);
    });

    it('does not try any other failure again', async () => {
        const fetchMock = stubCms(files, { deleteStatus: 500 });

        await expect(deleteTemplateSet('12')).rejects.toMatchObject({ name: 'HttpError', status: 500 });
        expect(deleted(fetchMock).filter((url) => `DELETE ${url}` === page)).toHaveLength(1);
    });
});

describe('importTemplateSet', () => {
    const zipFile = new File([zip([
        { name: 'index.html', data: '<html lang="en"><body>Home</body></html>' },
        { name: 'news/detail.html', data: '<html lang="en"><body>News</body></html>' },
        { name: 'css/main.css', data: 'body { color: black }' },
        { name: 'README.md', data: '# Nordlicht' },
        { name: 'packed.html', method: 12 },
    ])], 'nordlicht-release.zip');
    const zipImport = { file: zipFile, fileName: 'nordlicht-release.zip', templates: ['index.html', 'news/detail.html'], shared: ['css/main.css'], unassignable: ['README.md'], unsupported: 1 };
    const page = '<!DOCTYPE html><html lang="de-AT"><head><title>Grüße</title></head><body>Start</body></html>';
    const htmlImport = { file: new File([page], 'Startseite.html', { type: 'text/html' }), fileName: 'Startseite.html', templates: ['Startseite.html'], shared: [], unassignable: [], unsupported: 0 };

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('creates a CMS branch named after the set and, in its directory, a design.json for its node naming its first revision', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T09:00:00Z') });
        vi.spyOn(crypto, 'randomUUID').mockReturnValue('3c9e0000-0000-4000-8000-000000000000');
        const fetchMock = stubCms({});

        expect(await importTemplateSet('Agentur Nordlicht', 41, zipImport)).toEqual({
            id: '21', name: 'Agentur Nordlicht', status: 'draft', versionCount: 1, pageCount: 1, updatedAt: new Date('2026-12-15T09:00:00Z'), nodeId: 41,
        });

        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/branch');
        expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({ name: 'Agentur Nordlicht' });
        expect(fetchMock).toHaveBeenCalledWith(`${ROOT}/branches/21/design/`, expect.objectContaining({ method: 'POST', credentials: 'same-origin' }));

        // The design.json is written last.
        const upload = (fetchMock.mock.calls.at(-1)![1]?.body as FormData).get('file') as File;

        expect(upload.name).toBe('design.json');
        expect(JSON.parse(await upload.text())).toEqual({
            target_id: '21',
            source_node_id: null,
            node_id: 41,
            base: null,
            current_revision: 'r0001-3c9e',
            revisions: [{ id: 'r0001-3c9e', previous: null, status: 'draft', by: 'design-studio', at: '2026-12-15T09:00:00.000Z' }],
            branch_id: 21,
            branch_name: 'Agentur Nordlicht',
            name: 'Agentur Nordlicht',
            file_count: 2,
            import_type: 'zip',
            created_at: '2026-12-15T09:00:00.000Z',
        });
    });

    it('counts the HTML templates only, records an HTML file as such, and the new set is listed', async () => {
        const fetchMock = stubCms({});

        await importTemplateSet('Startseite', 41, htmlImport);

        // After the revision's two uploads.
        const upload = (fetchMock.mock.calls[3]![1]?.body as FormData).get('file') as File;

        expect(JSON.parse(await upload.text())).toMatchObject({ file_count: 1, import_type: 'html' });
        expect(await fetchTemplateSets()).toEqual([expect.objectContaining({ id: '21', name: 'Startseite', status: 'draft', pageCount: 1 })]);
    });

    it('stores an HTML file, unchanged, as the first revision, a draft, in the language of its <html lang>, and names it in the design.json written last', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-16T15:00:00Z') });
        vi.spyOn(crypto, 'randomUUID').mockReturnValue('3c9e0000-0000-4000-8000-000000000000');
        const fetchMock = stubCms({});

        expect(await importTemplateSet('Startseite', 41, htmlImport)).toEqual({
            id: '21', name: 'Startseite', status: 'draft', versionCount: 1, pageCount: 1, updatedAt: new Date('2026-12-16T15:00:00Z'), nodeId: 41,
        });

        const [revisionFile, decompositionFile, pageFile, designFile] = await uploads(fetchMock);

        expect([revisionFile?.path, decompositionFile?.path, pageFile?.path, designFile?.path]).toEqual([
            'branches/21/design/revisions/r0001-3c9e/revision.json',
            'branches/21/design/revisions/r0001-3c9e/decomposition.json',
            'branches/21/design/revisions/r0001-3c9e/pages/Startseite.de.html',
            'branches/21/design/design.json',
        ]);
        expect(JSON.parse(revisionFile!.text)).toEqual({ id: 'r0001-3c9e', previous: null, by: 'design-studio', at: '2026-12-16T15:00:00.000Z' });
        expect(pageFile).toMatchObject({ type: 'text/html', text: page });
        expect(JSON.parse(designFile!.text)).toMatchObject({
            current_revision: 'r0001-3c9e',
            revisions: [{ id: 'r0001-3c9e', previous: null, status: 'draft', by: 'design-studio', at: '2026-12-16T15:00:00.000Z' }],
            created_at: '2026-12-16T15:00:00.000Z',
        });
    });

    it('names the page file after the file, its dots and characters not allowed as dashes and .htm as .html, in the UI language without an <html lang>', async () => {
        const language = i18n.language;
        const fetchMock = stubCms({});

        await i18n.changeLanguage('en');

        try {
            const file = new File(['<html><body>Start</body></html>'], 'simple-modern-page 1.v2.htm');

            await importTemplateSet('Simple', 41, { ...htmlImport, file, fileName: file.name, templates: [file.name] });
        } finally {
            await i18n.changeLanguage(language);
        }

        expect((await uploads(fetchMock))[2]?.path).toMatch(/\/pages\/simple-modern-page-1-v2\.en\.html$/);
    });

    it('opens the imported set on its revision, with the page as its template', async () => {
        vi.spyOn(crypto, 'randomUUID').mockReturnValue('3c9e0000-0000-4000-8000-000000000000');
        stubCms({});

        await importTemplateSet('Startseite', 41, htmlImport);

        expect(await fetchTemplateSet('21')).toMatchObject({ currentRevision: 'r0001-3c9e', revision: 1, versionCount: 1, pageCount: 1 });
        expect(await fetchSetTemplates('21', 'r0001-3c9e')).toEqual([{ key: 'Startseite', files: { de: 'branches/21/design/revisions/r0001-3c9e/pages/Startseite.de.html' } }]);
    });

    it('stores a ZIP below the folder it was compressed in: its top-level pages renamed, every other file at its path below pages/, unchanged', async () => {
        vi.spyOn(crypto, 'randomUUID').mockReturnValue('3c9e0000-0000-4000-8000-000000000000');
        const index = '<!DOCTYPE html><html lang="en"><head><link rel="stylesheet" href="css/style.css"></head><body>Willkommen – Grüße</body></html>';
        const kontakt = '<html lang="de"><body>Kontakt</body></html>';
        const artikel = '<html lang="en"><head><link rel="stylesheet" href="../css/style.css"></head></html>';
        const logo = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255]);
        const file = new File([zip([
            { name: 'agentur/', data: '' },
            { name: 'agentur/index.html', method: 8, data: await deflate(index) },
            { name: 'agentur/kontakt.html', data: kontakt },
            { name: 'agentur/news/artikel.html', data: artikel },
            { name: 'agentur/css/style.css', data: 'body { background: url(../img/logo.png) }' },
            { name: 'agentur/img/logo.png', data: logo },
        ])], 'agentur.zip');
        const fetchMock = stubCms({});

        const set = await importTemplateSet('Agentur', 41, {
            file,
            fileName: 'agentur.zip',
            templates: ['agentur/index.html', 'agentur/kontakt.html', 'agentur/news/artikel.html'],
            shared: ['agentur/css/style.css', 'agentur/img/logo.png'],
            unassignable: [],
            unsupported: 0,
        });

        expect(set).toMatchObject({ versionCount: 1, pageCount: 2 });

        const stored = await uploads(fetchMock);
        const revision = 'branches/21/design/revisions/r0001-3c9e';

        expect(stored.map((upload) => upload.path)).toEqual([
            `${revision}/revision.json`,
            `${revision}/decomposition.json`,
            `${revision}/pages/index.en.html`,
            `${revision}/pages/kontakt.de.html`,
            `${revision}/pages/news/artikel.html`,
            `${revision}/pages/css/style.css`,
            `${revision}/pages/img/logo.png`,
            'branches/21/design/design.json',
        ]);
        expect(stored[2]).toMatchObject({ type: 'text/html', text: index });
        expect(stored[4]?.text).toBe(artikel);

        // One upload per directory.
        const directories = fetchMock.mock.calls.filter(([url, init]) => String(url).startsWith(`${ROOT}/`) && init?.method === 'POST').map(([url]) => String(url).slice(ROOT.length + 1));

        expect(directories).toEqual([`${revision}/`, `${revision}/pages/`, `${revision}/pages/news/`, `${revision}/pages/css/`, `${revision}/pages/img/`, 'branches/21/design/']);
        expect(JSON.parse(stored.at(-1)!.text)).toMatchObject({ current_revision: 'r0001-3c9e', import_type: 'zip', file_count: 3 });

        // Its pages at the top level are the revision's templates; the page in a folder is not.
        expect((await fetchSetTemplates('21', 'r0001-3c9e')).map((template) => template.key)).toEqual(['index', 'kontakt']);
    });

    it('stores a ZIP\'s files with umlauts and spaces under allowed names, and the references to them with those', async () => {
        vi.spyOn(crypto, 'randomUUID').mockReturnValue('3c9e0000-0000-4000-8000-000000000000');
        const file = new File([zip([
            { name: 'Müller AG/index.html', data: '<html lang="de"><link rel="stylesheet" href="css/mein stil.css"><a href="Über uns.html">Über uns</a></html>' },
            { name: 'Müller AG/Über uns.html', data: '<html lang="de"><img src="img/Größe 1.png"></html>' },
            { name: 'Müller AG/css/mein stil.css', data: 'body { background: url("../img/Größe 1.png") }' },
            { name: 'Müller AG/img/Größe 1.png', data: 'PNG' },
        ])], 'mueller.zip');
        const fetchMock = stubCms({});

        await importTemplateSet('Müller', 41, {
            file,
            fileName: 'mueller.zip',
            templates: ['Müller AG/index.html', 'Müller AG/Über uns.html'],
            shared: ['Müller AG/css/mein stil.css', 'Müller AG/img/Größe 1.png'],
            unassignable: [],
            unsupported: 0,
        });

        const pages = 'branches/21/design/revisions/r0001-3c9e/pages';
        const written = new Map((await uploads(fetchMock)).map((upload) => [upload.path, upload.text]));

        expect([...written.keys()].slice(2, -1)).toEqual([`${pages}/index.de.html`, `${pages}/Ueber-uns.de.html`, `${pages}/css/mein-stil.css`, `${pages}/img/Groesse-1.png`]);
        expect(written.get(`${pages}/index.de.html`)).toBe('<html lang="de"><link rel="stylesheet" href="css/mein-stil.css"><a href="Ueber-uns.de.html">Über uns</a></html>');
        expect(written.get(`${pages}/Ueber-uns.de.html`)).toBe('<html lang="de"><img src="img/Groesse-1.png"></html>');
        expect(written.get(`${pages}/css/mein-stil.css`)).toBe('body { background: url("../img/Groesse-1.png") }');

        // The link in the stored page opens the renamed page.
        const templates = await fetchSetTemplates('21', 'r0001-3c9e');

        expect(linkedTemplate(templates, `${pages}/index.de.html`, 'Ueber-uns.de.html')?.key).toBe('Ueber-uns');
    });

    it('leads the links between pages to the names the pages are stored under, each in its own language', async () => {
        vi.spyOn(crypto, 'randomUUID').mockReturnValue('3c9e0000-0000-4000-8000-000000000000');
        const index = '<html lang="en"><a href="kontakt.html#form">Contact</a><a href="/kontakt.html">C</a><a href="news/artikel.html">News</a><a href="https://example.com/kontakt.html">x</a><a href="missing.html">y</a></html>';
        const file = new File([zip([
            { name: 'site/index.html', data: index },
            { name: 'site/kontakt.html', data: '<html lang="de"><a href="./index.html?a=1">Start</a></html>' },
            { name: 'site/news/artikel.html', data: '<html lang="de"><a href="../index.html">Start</a><a href="../kontakt.html">Kontakt</a></html>' },
        ])], 'site.zip');
        const fetchMock = stubCms({});

        await importTemplateSet('Site', 41, { file, fileName: 'site.zip', templates: ['site/index.html', 'site/kontakt.html', 'site/news/artikel.html'], shared: [], unassignable: [], unsupported: 0 });

        const pages = 'branches/21/design/revisions/r0001-3c9e/pages';
        const written = new Map((await uploads(fetchMock)).map((upload) => [upload.path, upload.text]));

        expect(written.get(`${pages}/index.en.html`)).toBe('<html lang="en"><a href="kontakt.de.html#form">Contact</a><a href="/kontakt.de.html">C</a><a href="news/artikel.html">News</a><a href="https://example.com/kontakt.html">x</a><a href="missing.html">y</a></html>');
        expect(written.get(`${pages}/kontakt.de.html`)).toBe('<html lang="de"><a href="index.en.html?a=1">Start</a></html>');
        expect(written.get(`${pages}/news/artikel.html`)).toBe('<html lang="de"><a href="../index.en.html">Start</a><a href="../kontakt.de.html">Kontakt</a></html>');

        const templates = await fetchSetTemplates('21', 'r0001-3c9e');

        expect(linkedTemplate(templates, `${pages}/index.en.html`, 'kontakt.de.html#form')?.key).toBe('kontakt');
    });

    it('locks every imported file: the decomposition.json has the SHA-256 of each as stored, and no regions', async () => {
        vi.spyOn(crypto, 'randomUUID').mockReturnValue('3c9e0000-0000-4000-8000-000000000000');
        const file = new File([zip([
            { name: 'index.html', data: '<html lang="en"><img src="mein logo.png"></html>' },
            { name: 'news/artikel.html', data: '<html lang="en"></html>' },
            { name: 'css/abc.css', data: 'abc' },
            { name: 'mein logo.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255]) },
            { name: 'README.md', data: '# Site' },
        ])], 'site.zip');
        const fetchMock = stubCms({});

        await importTemplateSet('Site', 41, { file, fileName: 'site.zip', templates: ['index.html', 'news/artikel.html'], shared: ['css/abc.css', 'mein logo.png'], unassignable: ['README.md'], unsupported: 0 });

        const revision = `${ROOT}/branches/21/design/revisions/r0001-3c9e/`;
        const sent = new Map<string, File>();

        for (const [url, init] of fetchMock.mock.calls) {
            if (String(url).startsWith(revision)) {
                for (const part of (init?.body as FormData).getAll('file') as File[]) {
                    sent.set(String(url).slice(revision.length) + part.name, part);
                }
            }
        }

        const decomposition = JSON.parse(await sent.get('decomposition.json')!.text()) as { locked_files: Record<string, string> };

        expect(decomposition).toEqual({ revision_id: 'r0001-3c9e', locked_files: expect.any(Object) as object, regions: [] });
        expect(Object.keys(decomposition.locked_files).sort()).toEqual(['pages/README.md', 'pages/css/abc.css', 'pages/index.en.html', 'pages/mein-logo.png', 'pages/news/artikel.html']);
        // The known SHA-256 of "abc" (FIPS 180-4).
        expect(decomposition.locked_files['pages/css/abc.css']).toBe('sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

        // Of the bytes uploaded: the page with its changed reference, the image as it is.
        for (const [path, hash] of Object.entries(decomposition.locked_files)) {
            const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await sent.get(path)!.arrayBuffer()));

            expect(hash).toBe(`sha256:${Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')}`);
        }
    });

    it('creates no branch when the files cannot be hashed', async () => {
        vi.spyOn(crypto.subtle, 'digest').mockRejectedValue(new Error('no digest'));
        const fetchMock = stubCms({});

        await expect(importTemplateSet('Startseite', 41, htmlImport)).rejects.toThrow('no digest');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('stores a page that is not UTF-8 unchanged', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        // "ü" in Latin-1.
        const latin = new Uint8Array([...new TextEncoder().encode('<html lang="de"><img src="a b.png">'), 0xfc]);
        const fetchMock = stubCms({});
        const file = new File([zip([{ name: 'index.html', data: latin }, { name: 'a b.png', data: 'PNG' }])], 'latin.zip');

        await importTemplateSet('Latin', 41, { file, fileName: 'latin.zip', templates: ['index.html'], shared: ['a b.png'], unassignable: [], unsupported: 0 });

        const page = (await uploads(fetchMock)).find((upload) => upload.path.endsWith('/index.de.html'));

        expect(page?.text).toContain('src="a b.png"');
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('index.html is not UTF-8'));
    });

    it('is deleted again with every file it wrote, then its branch, its design.json last, and is no longer listed', async () => {
        vi.spyOn(crypto, 'randomUUID').mockReturnValue('3c9e0000-0000-4000-8000-000000000000');
        const fetchMock = stubCms({});

        await importTemplateSet('Agentur Nordlicht', 41, zipImport);

        const written = (await uploads(fetchMock)).map((upload) => upload.path);

        expect(written).toContain('branches/21/design/revisions/r0001-3c9e/pages/news/detail.html');
        expect(await fetchTemplateSets()).toEqual([expect.objectContaining({ id: '21' })]);

        fetchMock.mockClear();
        await deleteTemplateSet('21');

        const deletes = deleted(fetchMock);
        const design = 'branches/21/design/design.json';

        // Every file but the design.json, in any order, as they are deleted at the same time.
        expect(deletes.slice(0, -2).sort()).toEqual(written.filter((path) => path !== design).map((path) => `${ROOT}/${path}`).sort());
        expect(deletes.slice(-2)).toEqual(['/rest/branch/21', `${ROOT}/${design}`]);
        expect(await fetchTemplateSets()).toEqual([]);
    });

    it('is listed with the same page count as the import gave: its pages only, not the other files at the ZIP\'s top level', async () => {
        stubCms({});

        const imported = await importTemplateSet('Agentur Nordlicht', 41, zipImport);
        const [listed] = await fetchTemplateSets();

        // index.html becomes a page; README.md lies beside it in pages/, news/detail.html in a folder.
        expect(imported.pageCount).toBe(1);
        expect(listed?.pageCount).toBe(1);
    });

    it('keeps the name of a top-level page whose new name another page took', async () => {
        const fetchMock = stubCms({});
        const file = new File([zip([{ name: 'index.html', data: '<html lang="en"></html>' }, { name: 'index.htm', data: '<html lang="en"></html>' }])], 'site.zip');

        const set = await importTemplateSet('Site', 41, { file, fileName: 'site.zip', templates: ['index.html', 'index.htm'], shared: [], unassignable: [], unsupported: 0 });

        expect((await uploads(fetchMock)).map((upload) => upload.path.split('/').pop())).toEqual(['revision.json', 'decomposition.json', 'index.en.html', 'index.htm', 'design.json']);
        expect(set.pageCount).toBe(1);
    });

    it('creates no branch for a ZIP it cannot unpack', async () => {
        const fetchMock = stubCms({});

        await expect(importTemplateSet('Broken', 41, { ...zipImport, file: new File(['no zip'], 'broken.zip'), fileName: 'broken.zip' })).rejects.toThrow('No end of central directory record');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('deletes the branch again when the revision cannot be written, and writes no design.json', async () => {
        const fetchMock = stubCms({}, { uploadStatus: 403 });

        await expect(importTemplateSet('Startseite', 41, htmlImport)).rejects.toMatchObject({ name: 'HttpError', status: 403 });
        expect(deleted(fetchMock)).toEqual(['/rest/branch/21']);
        expect((await uploads(fetchMock)).map((upload) => upload.path)).toEqual([expect.stringMatching(/\/revision\.json$/), expect.stringMatching(/\/decomposition\.json$/)]);
    });

    it('throws a TemplateSetNameTakenError when another branch has the name, and writes nothing', async () => {
        const fetchMock = stubCms({}, { createStatus: 409 });

        await expect(importTemplateSet('Taken', 41, zipImport)).rejects.toThrow(TemplateSetNameTakenError);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('throws every other failure to create the branch', async () => {
        stubCms({}, { createStatus: 403 });

        await expect(importTemplateSet('Locked', 41, zipImport)).rejects.toMatchObject({ name: 'HttpError', status: 403 });
    });

    it('deletes the branch again when the design.json cannot be written, and throws the upload\'s error', async () => {
        const fetchMock = stubCms({}, { uploadStatus: 403 });

        await expect(importTemplateSet('Agentur Nordlicht', 41, zipImport)).rejects.toMatchObject({ name: 'HttpError', status: 403 });
        expect(deleted(fetchMock)).toEqual(['/rest/branch/21']);
    });

    it('still throws the upload\'s error when the branch cannot be deleted either, with a warning', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        stubCms({}, { uploadStatus: 403, branchStatus: 500 });

        await expect(importTemplateSet('Agentur Nordlicht', 41, zipImport)).rejects.toMatchObject({ name: 'HttpError', status: 403 });
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('branch 21'), expect.anything());
    });
});
