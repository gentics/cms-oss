import { afterEach, describe, expect, it, vi } from 'vitest';

import { ensureSessionCmsAuthorization, newSessionCmsAuthorization } from '@shared/helper/sessionAuthorization/sessionAuthorization';
import i18n from '@shared/i18n';
import { HttpError } from '@shared/services/httpService/httpService';

import { deflate, zip } from '@/test/zip';

import {
    BUILD_POLL_INTERVAL_MS,
    buildDecomposition,
    checkTemplateSet,
    cmsPreviewPage,
    ContentRepositoryRepairError,
    deleteTemplateSet,
    fetchDecomposition,
    fetchSavedPageTypes,
    fetchSetTemplates,
    fetchTemplateFile,
    fetchTemplatePage,
    fetchTemplateSet,
    fetchTemplateSets,
    importTemplateSet,
    linkedTemplate,
    type OpenTemplateSet,
    portalTemplatePath,
    previewSavedTemplate,
    publishTemplateSet,
    releaseDesignPlan,
    repairTemplateSetContentRepository,
    saveTagTypes,
    saveTemplateSet,
    staticPage,
    templateFile,
    TemplateSetBuildError,
    TemplateSetChangedError,
    TemplateSetCheckError,
    TemplateSetConflictError,
    TemplateSetNameTakenError,
    TemplateSetSaveError,
} from './templateSetService';

// The session's CMS credential has tests of its own (`sessionAuthorization.test.ts`).
vi.mock('@shared/helper/sessionAuthorization/sessionAuthorization', () => ({
    ensureSessionCmsAuthorization: vi.fn(),
    newSessionCmsAuthorization: vi.fn(),
}));

function design(name: string, status: string, at: string, revisionCount = 1) {
    const revisions = Array.from({ length: revisionCount }, (_, i) => ({ id: `r000${i + 1}-aaaa`, previous: i ? `r000${i}-aaaa` : null, label: 'Imported site.zip', by: 'genaix', at: '2026-12-01T00:00:00Z' }));
    const current = { ...revisions.pop()!, at };

    return { set_id: `set-${name}`, name, status, variant: 'imported', branch_id: 12, node_id: 41, current_revision: current.id, revisions: [...revisions, current] };
}

// The files-private storage of the package `design-studio`.
const ROOT = '/rest/devtools/packages/design-studio/files-private';

type Answer = object | string | number;

// The files of the set of the branch `branch`: its `design.json` and, in its current revision, the page files `pages`.
function set(branch: string, designJson: ReturnType<typeof design>, pages: string[] = []): Record<string, Answer> {
    const dir = `branches/${branch}/design`;

    return {
        [`${dir}/design.json`]: designJson,
        ...Object.fromEntries(pages.map((page) => [`${dir}/revisions/${designJson.current_revision}/variants/${designJson.variant}/pages/${page}`, '<html></html>'])),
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

    it('lists the branch directories with a design.json as sets, with their name and status, and the current revision\'s time and page files', async () => {
        stubCms({
            ...set('12', design('umdasch-2026-11', 'decomposed', '2026-12-14T10:12:00Z', 3), ['home.de.html', 'home.en.html', 'news.de.html']),
            ...set('15', design('messe-2027', 'draft', '2026-12-10T08:00:00Z')),
            'branches/20/notes.txt': 'no design here',
            'branches/readme.txt': 'not a branch',
        });

        expect(await fetchTemplateSets()).toEqual([
            { id: '12', name: 'umdasch-2026-11', status: 'decomposed', versionCount: 3, pageCount: 3, updatedAt: new Date('2026-12-14T10:12:00Z'), nodeId: 41 },
            { id: '15', name: 'messe-2027', status: 'draft', versionCount: 1, pageCount: 0, updatedAt: new Date('2026-12-10T08:00:00Z'), nodeId: 41 },
        ]);
    });

    it('reads files-private of the package design-studio, with the session cookie and the signal', async () => {
        const fetchMock = stubCms(set('12', design('umdasch-2026-11', 'draft', '2026-12-14T10:12:00Z'), ['home.de.html']));
        const controller = new AbortController();

        await fetchTemplateSets(controller.signal);

        expect(fetchMock).toHaveBeenCalledWith(`${ROOT}?path=branches`, expect.objectContaining({ credentials: 'same-origin', signal: controller.signal }));
        expect(fetchMock).toHaveBeenCalledWith(`${ROOT}/branches/12/design/design.json`, expect.objectContaining({ credentials: 'same-origin', signal: controller.signal }));
        expect(fetchMock).toHaveBeenCalledWith(`${ROOT}?path=branches%2F12%2Fdesign%2Frevisions%2Fr0001-aaaa%2Fvariants%2Fimported%2Fpages`, expect.objectContaining({ signal: controller.signal }));
    });

    it('counts the files of the current revision\'s pages, not its directories nor another revision\'s or variant\'s pages', async () => {
        const designJson = design('umdasch-2026-11', 'draft', '2026-12-14T10:12:00Z', 2);

        stubCms({
            ...set('12', designJson, ['home.de.html', 'home.en.html']),
            'branches/12/design/revisions/r0002-aaaa/variants/imported/pages/assets/logo.svg': '<svg></svg>',
            'branches/12/design/revisions/r0001-aaaa/variants/imported/pages/old.de.html': '<html></html>',
            'branches/12/design/revisions/r0002-aaaa/variants/b/pages/other.de.html': '<html></html>',
        });

        expect((await fetchTemplateSets())[0]?.pageCount).toBe(2);
    });

    it('lists the sets last changed first, whatever the order of the branches', async () => {
        stubCms({
            ...set('1', design('older', 'draft', '2026-12-01T00:00:00Z')),
            ...set('2', design('newest', 'published', '2026-12-14T00:00:00Z')),
            ...set('3', design('middle', 'reviewed', '2026-12-07T00:00:00Z')),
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
            ...set('12', design('umdasch-2026-11', 'decomposed', '2026-12-14T10:12:00Z')),
            ...set('15', design('messe-2027', 'draft', '2026-12-10T08:00:00Z')),
            'branches/16/design/notes.txt': 'left behind',
        }, { branches: ['12'] });

        expect((await fetchTemplateSets()).map((templateSet) => templateSet.id)).toEqual(['12']);
        expect(fetchMock).toHaveBeenCalledWith('/rest/branch', expect.anything());
        expect(fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => /branches%2F1[56]|branches\/1[56]/.test(url))).toEqual([]);
    });

    it('counts the pages of the variant the design.json names, and none, without a request, for a set without one', async () => {
        const fetchMock = stubCms({
            ...set('12', { ...design('Briefing B', 'reviewed', '2026-12-14T10:12:00Z'), variant: 'b' }, ['home.de.html', 'home.en.html']),
            'branches/15/design/design.json': { ...design('Iterating', 'draft', '2026-12-10T08:00:00Z'), variant: null },
            'branches/15/design/revisions/r0001-aaaa/variants/a/pages/home.de.html': '<html></html>',
        });

        expect((await fetchTemplateSets()).map(({ name, pageCount }) => [name, pageCount])).toEqual([['Briefing B', 2], ['Iterating', 0]]);
        expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining('15%2Fdesign%2Frevisions'), expect.anything());
    });

    it('names a set without a name by its set_id', async () => {
        stubCms(set('12', { ...design('Umdasch', 'draft', '2026-12-14T10:12:00Z'), name: ' ' }));

        expect((await fetchTemplateSets()).map(({ name }) => name)).toEqual(['set-Umdasch']);
    });

    it('takes a set\'s node from its node_id, and none when that is not a number', async () => {
        stubCms({
            ...set('12', { ...design('umdasch-2026-11', 'decomposed', '2026-12-14T10:12:00Z'), node_id: 42 }),
            'branches/15/design/design.json': { ...design('messe-2027', 'draft', '2026-12-10T08:00:00Z'), node_id: '42' },
        });

        expect((await fetchTemplateSets()).map((templateSet) => [templateSet.id, templateSet.nodeId])).toEqual([['12', 42], ['15', null]]);
    });

    it.each([
        ['not JSON', '{ set_id: '],
        ['of the format before rc.8', { target_id: 'x', source_node_id: null, node_id: 41, base: null, current_revision: 'r0001-aaaa', revisions: [{ id: 'r0001-aaaa', previous: null, status: 'draft', by: 'design-studio', at: '2026-12-01T00:00:00Z' }], name: 'x' }],
        ['whose current revision is not listed', { ...design('x', 'draft', '2026-12-01T00:00:00Z'), current_revision: 'r0009-aaaa' }],
        ['with an unknown status', design('x', 'frozen', '2026-12-01T00:00:00Z')],
        ['without a valid time', design('x', 'draft', 'yesterday')],
        ['without a revision', { ...design('x', 'draft', '2026-12-01T00:00:00Z'), current_revision: null, revisions: [] }],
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

    it('reads one set from its branch directory\'s design.json, with its current revision and variant', async () => {
        const fetchMock = stubCms({
            ...set('12', { ...design('umdasch-2026-11', 'decomposed', '2026-12-14T10:12:00Z'), current_revision: 'r0012-7f3a', revisions: [{ id: 'r0012-7f3a', previous: null, label: 'Decomposed', by: 'genaix', at: '2026-12-14T10:12:00Z' }] }, ['home.de.html']),
        });
        const controller = new AbortController();

        expect(await fetchTemplateSet('12', controller.signal)).toEqual(
            { id: '12', name: 'umdasch-2026-11', status: 'decomposed', versionCount: 1, pageCount: 1, updatedAt: new Date('2026-12-14T10:12:00Z'), nodeId: 41, currentRevision: 'r0012-7f3a', variant: 'imported' },
        );
        expect(fetchMock).toHaveBeenCalledWith(`${ROOT}/branches/12/design/design.json`, expect.objectContaining({ signal: controller.signal }));
    });

    it('has no variant for a set whose design.json names none, and takes a revision id of any form', async () => {
        stubCms({
            'branches/21/design/design.json': { ...design('Nordlicht', 'draft', '2026-12-16T09:00:00Z'), variant: null },
            ...set('22', { ...design('odd', 'draft', '2026-12-14T10:12:00Z'), current_revision: 'first', revisions: [{ id: 'first', previous: null, label: 'First', by: 'genaix', at: '2026-12-14T10:12:00Z' }] }),
        });

        expect(await fetchTemplateSet('21')).toMatchObject({ id: '21', variant: null });
        expect(await fetchTemplateSet('22')).toMatchObject({ id: '22', currentRevision: 'first', variant: 'imported' });
    });

    it('resolves null for a branch directory without a design.json, or one it cannot read', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        stubCms({ 'branches/13/design/design.json': '{ set_id: ' });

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

    const pages = 'branches/12/design/revisions/r0002-7f3a/variants/imported/pages';
    const file = (name: string, directory = false) => ({ path: `${pages}/${name}`, name, directory, size: 1, lastModified: 0 });

    /** A CMS whose listing of the revision's pages answers `items`, or `status`. */
    function stubListing(items: object[], status = 200) {
        const fetchMock = vi.fn<typeof fetch>(async () => (status === 200 ? Response.json({ items }) : Response.json({}, { status })));

        vi.stubGlobal('fetch', fetchMock);

        return fetchMock;
    }

    it('lists the page files of the revision as templates by page type, sorted by it, with their file per language', async () => {
        const fetchMock = stubListing([file('news.de.html'), file('home.en.html'), file('home.de.html'), file('kontakt.de.html')]);
        const controller = new AbortController();

        expect(await fetchSetTemplates('12', 'r0002-7f3a', 'imported', controller.signal)).toEqual([
            { key: 'home', files: { en: `${pages}/home.en.html`, de: `${pages}/home.de.html` } },
            { key: 'kontakt', files: { de: `${pages}/kontakt.de.html` } },
            { key: 'news', files: { de: `${pages}/news.de.html` } },
        ]);
        expect(fetchMock).toHaveBeenCalledWith(
            `${ROOT}?path=branches%2F12%2Fdesign%2Frevisions%2Fr0002-7f3a%2Fvariants%2Fimported%2Fpages`,
            expect.objectContaining({ credentials: 'same-origin', signal: controller.signal }),
        );
    });

    it('ignores directories and files that are no page file of a language', async () => {
        stubListing([file('assets', true), file('home.html'), file('notes.txt'), file('home.de.html')]);

        expect((await fetchSetTemplates('12', 'r0002-7f3a', 'imported')).map(({ key }) => key)).toEqual(['home']);
    });

    it('has none for a revision without pages', async () => {
        stubListing([], 404);

        expect(await fetchSetTemplates('12', 'r0002-7f3a', 'imported')).toEqual([]);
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
    const pages = 'branches/12/design/revisions/r0002-7f3a/variants/imported/pages';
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

        expect(await fetchTemplatePage('branches/12/design/revisions/r0002-7f3a/variants/imported/pages/home.de.html')).toBe('<h1>Home</h1>');
        expect(fetchMock).toHaveBeenCalledWith(`${ROOT}/branches/12/design/revisions/r0002-7f3a/variants/imported/pages/home.de.html`, expect.anything());
    });
});

describe('fetchTemplateFile', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('reads any design file from files-private of the package design-studio as it is', async () => {
        const fetchMock = vi.fn<typeof fetch>(async () => new Response('body{}', { headers: { 'Content-Type': 'text/css' } }));

        vi.stubGlobal('fetch', fetchMock);

        const blob = await fetchTemplateFile('branches/12/design/revisions/r0002-7f3a/variants/imported/assets/site.css');

        expect(blob.type).toBe('text/css');
        expect(await blob.text()).toBe('body{}');
        expect(fetchMock).toHaveBeenCalledWith(`${ROOT}/branches/12/design/revisions/r0002-7f3a/variants/imported/assets/site.css`, expect.anything());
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
            `${ROOT}/branches/12/design/revisions/r0001-aaaa/variants/imported/pages/home.de.html`,
            `${ROOT}/branches/12/design/revisions/r0001-aaaa/variants/imported/pages/home.en.html`,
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

    const page = `DELETE ${ROOT}/branches/12/design/revisions/r0001-aaaa/variants/imported/pages/home.de.html`;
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
            id: '21', name: 'Agentur Nordlicht', status: 'reviewed', versionCount: 1, pageCount: 1, updatedAt: new Date('2026-12-15T09:00:00Z'), nodeId: 41,
        });

        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/branch');
        expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({ name: 'Agentur Nordlicht' });
        expect(fetchMock).toHaveBeenCalledWith(`${ROOT}/branches/21/design/`, expect.objectContaining({ method: 'POST', credentials: 'same-origin' }));

        // The design.json is written last.
        const upload = (fetchMock.mock.calls.at(-1)![1]?.body as FormData).get('file') as File;

        expect(upload.name).toBe('design.json');
        expect(JSON.parse(await upload.text())).toEqual({
            set_id: '21',
            name: 'Agentur Nordlicht',
            status: 'reviewed',
            variant: 'imported',
            branch_id: 21,
            node_id: 41,
            current_revision: 'r0001-3c9e',
            revisions: [{ id: 'r0001-3c9e', previous: null, label: 'Imported nordlicht-release.zip', by: 'ui', at: '2026-12-15T09:00:00.000Z' }],
        });
    });

    it('lists the new set, reviewed at once, with its page', async () => {
        stubCms({});

        await importTemplateSet('Startseite', 41, htmlImport);

        expect(await fetchTemplateSets()).toEqual([expect.objectContaining({ id: '21', name: 'Startseite', status: 'reviewed', pageCount: 1, nodeId: 41 })]);
    });

    it('stores an HTML file, unchanged, as the first revision, in the language of its <html lang>, and names it in the design.json written last', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-16T15:00:00Z') });
        vi.spyOn(crypto, 'randomUUID').mockReturnValue('3c9e0000-0000-4000-8000-000000000000');
        const fetchMock = stubCms({});

        expect(await importTemplateSet('Startseite', 41, htmlImport)).toEqual({
            id: '21', name: 'Startseite', status: 'reviewed', versionCount: 1, pageCount: 1, updatedAt: new Date('2026-12-16T15:00:00Z'), nodeId: 41,
        });

        const [revisionFile, decompositionFile, pageFile, designFile] = await uploads(fetchMock);

        expect([revisionFile?.path, decompositionFile?.path, pageFile?.path, designFile?.path]).toEqual([
            'branches/21/design/revisions/r0001-3c9e/revision.json',
            'branches/21/design/revisions/r0001-3c9e/decomposition.json',
            'branches/21/design/revisions/r0001-3c9e/variants/imported/pages/Startseite.de.html',
            'branches/21/design/design.json',
        ]);
        expect(JSON.parse(revisionFile!.text)).toEqual({ id: 'r0001-3c9e', previous: null, label: 'Imported Startseite.html', by: 'ui', at: '2026-12-16T15:00:00.000Z' });
        expect(pageFile).toMatchObject({ type: 'text/html', text: page });
        expect(JSON.parse(designFile!.text)).toMatchObject({
            current_revision: 'r0001-3c9e',
            revisions: [{ id: 'r0001-3c9e', previous: null, label: 'Imported Startseite.html', by: 'ui', at: '2026-12-16T15:00:00.000Z' }],
        });
    });

    it('names the page file after the file, its dots as dashes and .htm as .html, in the UI language without an <html lang>', async () => {
        const language = i18n.language;
        const fetchMock = stubCms({});

        await i18n.changeLanguage('en');

        try {
            const file = new File(['<html><body>Start</body></html>'], 'simple-modern-page-1.v2.htm');

            await importTemplateSet('Simple', 41, { ...htmlImport, file, fileName: file.name, templates: [file.name] });
        } finally {
            await i18n.changeLanguage(language);
        }

        expect((await uploads(fetchMock))[2]?.path).toMatch(/\/variants\/imported\/pages\/simple-modern-page-1-v2\.en\.html$/);
    });

    it('opens the imported set on its revision, with the page as its template', async () => {
        vi.spyOn(crypto, 'randomUUID').mockReturnValue('3c9e0000-0000-4000-8000-000000000000');
        stubCms({});

        await importTemplateSet('Startseite', 41, htmlImport);

        expect(await fetchTemplateSet('21')).toMatchObject({ currentRevision: 'r0001-3c9e', variant: 'imported', versionCount: 1, pageCount: 1 });
        expect(await fetchSetTemplates('21', 'r0001-3c9e', 'imported')).toEqual([{ key: 'Startseite', files: { de: 'branches/21/design/revisions/r0001-3c9e/variants/imported/pages/Startseite.de.html' } }]);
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
            `${revision}/variants/imported/pages/index.en.html`,
            `${revision}/variants/imported/pages/kontakt.de.html`,
            `${revision}/variants/imported/pages/news/artikel.html`,
            `${revision}/variants/imported/pages/css/style.css`,
            `${revision}/variants/imported/pages/img/logo.png`,
            'branches/21/design/design.json',
        ]);
        expect(stored[2]).toMatchObject({ type: 'text/html', text: index });
        expect(stored[4]?.text).toBe(artikel);

        // One upload per directory.
        const directories = fetchMock.mock.calls.filter(([url, init]) => String(url).startsWith(`${ROOT}/`) && init?.method === 'POST').map(([url]) => String(url).slice(ROOT.length + 1));

        expect(directories).toEqual([`${revision}/`, `${revision}/variants/imported/pages/`, `${revision}/variants/imported/pages/news/`, `${revision}/variants/imported/pages/css/`, `${revision}/variants/imported/pages/img/`, 'branches/21/design/']);
        expect(JSON.parse(stored.at(-1)!.text)).toMatchObject({ current_revision: 'r0001-3c9e' });

        // Its pages at the top level are the revision's templates; the page in a folder is not.
        expect((await fetchSetTemplates('21', 'r0001-3c9e', 'imported')).map((template) => template.key)).toEqual(['index', 'kontakt']);
    });

    it('stores every file byte-identical: the links between pages keep their names, and still lead to the pages', async () => {
        vi.spyOn(crypto, 'randomUUID').mockReturnValue('3c9e0000-0000-4000-8000-000000000000');
        const contents = {
            'index.html': '<html lang="en"><a href="kontakt.html#form">Contact</a><a href="/kontakt.html">C</a><a href="news/artikel.html">News</a></html>',
            'kontakt.html': '<html lang="de"><link rel="stylesheet" href="css/style.css"><a href="./index.html?a=1">Start</a></html>',
            'news/artikel.html': '<html lang="de"><a href="../index.html">Start</a><a href="../kontakt.html">Kontakt</a></html>',
            'css/style.css': 'body { background: url("../img/logo.png") }',
        };
        // The shared folder may have any name, as it is not stored.
        const file = new File([zip(Object.entries(contents).map(([name, data]) => ({ name: `Müller AG/${name}`, data })))], 'site.zip');
        const fetchMock = stubCms({});

        await importTemplateSet('Site', 41, {
            file,
            fileName: 'site.zip',
            templates: ['Müller AG/index.html', 'Müller AG/kontakt.html', 'Müller AG/news/artikel.html'],
            shared: ['Müller AG/css/style.css'],
            unassignable: [],
            unsupported: 0,
        });

        const pages = 'branches/21/design/revisions/r0001-3c9e/variants/imported/pages';
        const written = new Map((await uploads(fetchMock)).slice(2, -1).map((upload) => [upload.path, upload.text]));

        expect(Object.fromEntries(written)).toEqual({
            [`${pages}/index.en.html`]: contents['index.html'],
            [`${pages}/kontakt.de.html`]: contents['kontakt.html'],
            [`${pages}/news/artikel.html`]: contents['news/artikel.html'],
            [`${pages}/css/style.css`]: contents['css/style.css'],
        });

        const templates = await fetchSetTemplates('21', 'r0001-3c9e', 'imported');

        expect(linkedTemplate(templates, `${pages}/index.en.html`, 'kontakt.html#form')?.key).toBe('kontakt');
        expect(linkedTemplate(templates, `${pages}/kontakt.de.html`, './index.html?a=1')?.key).toBe('index');
    });

    it('locks every imported file: the decomposition.json has the SHA-256 of each as stored, and no page or tag types', async () => {
        vi.spyOn(crypto, 'randomUUID').mockReturnValue('3c9e0000-0000-4000-8000-000000000000');
        const file = new File([zip([
            { name: 'index.html', data: '<html lang="en"><img src="mein-logo.png"></html>' },
            { name: 'news/artikel.html', data: '<html lang="en"></html>' },
            { name: 'css/abc.css', data: 'abc' },
            { name: 'mein-logo.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255]) },
            { name: 'README.md', data: '# Site' },
        ])], 'site.zip');
        const fetchMock = stubCms({});

        await importTemplateSet('Site', 41, { file, fileName: 'site.zip', templates: ['index.html', 'news/artikel.html'], shared: ['css/abc.css', 'mein-logo.png'], unassignable: ['README.md'], unsupported: 0 });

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

        expect(decomposition).toEqual({ revision_id: 'r0001-3c9e', page_types: [], locked_files: expect.any(Object) as object, tag_types: [] });
        expect(Object.keys(decomposition.locked_files).sort()).toEqual(['README.md', 'css/abc.css', 'index.en.html', 'mein-logo.png', 'news/artikel.html'].map((path) => `variants/imported/pages/${path}`));
        // The known SHA-256 of "abc" (FIPS 180-4).
        expect(decomposition.locked_files['variants/imported/pages/css/abc.css']).toBe('sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

        // Of the bytes uploaded.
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

    it('stores a page that is not UTF-8 byte-identical', async () => {
        // "ü" in Latin-1.
        const latin = new Uint8Array([...new TextEncoder().encode('<html lang="de">'), 0xfc]);
        const fetchMock = stubCms({});
        const file = new File([zip([{ name: 'index.html', data: latin }])], 'latin.zip');

        await importTemplateSet('Latin', 41, { file, fileName: 'latin.zip', templates: ['index.html'], shared: [], unassignable: [], unsupported: 0 });

        const sent = fetchMock.mock.calls
            .flatMap(([, init]) => init?.body instanceof FormData ? init.body.getAll('file') as File[] : [])
            .find((part) => part.name === 'index.de.html');

        expect([...new Uint8Array(await sent!.arrayBuffer())]).toEqual([...latin]);
    });

    it('is deleted again with every file it wrote, then its branch, its design.json last, and is no longer listed', async () => {
        vi.spyOn(crypto, 'randomUUID').mockReturnValue('3c9e0000-0000-4000-8000-000000000000');
        const fetchMock = stubCms({});

        await importTemplateSet('Agentur Nordlicht', 41, zipImport);

        const written = (await uploads(fetchMock)).map((upload) => upload.path);

        expect(written).toContain('branches/21/design/revisions/r0001-3c9e/variants/imported/pages/news/detail.html');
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

describe('staticPage and portalTemplatePath', () => {
    const pagesRoot = 'branches/12/design/revisions/r0001-aaaa/variants/imported/pages/';

    it('names the template file by the portal type', () => {
        expect(portalTemplatePath('Java', 'design-12-home')).toBe('templates/design-12-home.hbs');
        expect(portalTemplatePath('PHP', 'design-12-home')).toBe('views/design-12-home.blade.php');
    });

    it('points the files of the revision to their copies, keeps links to pages and other URLs, and leaves {{ as it is', () => {
        const html = '<!DOCTYPE html><html><head><link rel="stylesheet" href="css/site.css"><script src="https://cdn.example.com/a.js"></script></head>'
            + '<body><img src="img/logo%20a.png" srcset="img/logo%20a.png 1x, img/big.png 2x"><use href="img/icons.svg#arrow"></use><a href="kontakt.html">Kontakt</a><p>{{name}}</p></body></html>';
        const result = staticPage(html, `${pagesRoot}home.de.html`, pagesRoot, '/static/design/12');

        expect(result).toContain('href="/static/design/12/css/site.css"');
        expect(result).toContain('src="https://cdn.example.com/a.js"');
        expect(result).toContain('src="/static/design/12/img/logo%20a.png"');
        expect(result).toContain('srcset="/static/design/12/img/logo%20a.png 1x, /static/design/12/img/big.png 2x"');
        expect(result).toContain('href="/static/design/12/img/icons.svg#arrow"');
        expect(result).toContain('href="kontakt.html"');
        expect(result).toContain('<p>{{name}}</p>');
        expect(result.startsWith('<!DOCTYPE html>')).toBe(true);
    });
});

describe('fetchSavedPageTypes and saveTemplateSet', () => {
    const dir = 'branches/12/design';
    const revisionDir = `${dir}/revisions/r0001-aaaa`;
    const pages = `${revisionDir}/variants/imported/pages`;
    const decomposition = { revision_id: 'r0001-aaaa', page_types: [], locked_files: { 'variants/imported/pages/home.de.html': 'sha256:00' }, tag_types: [] };
    const openSet: OpenTemplateSet = { id: '12', name: 'Nordlicht', status: 'reviewed', versionCount: 1, pageCount: 2, updatedAt: new Date('2026-12-18T00:00:00Z'), nodeId: 41, currentRevision: 'r0001-aaaa', variant: 'imported' };

    // The files of set 12: two pages, a stylesheet and an image, and the revision's `decomposition.json` (`pageTypes` as
    // its `page_types`).
    function setFiles(pageTypes: unknown[] = []): Record<string, Answer> {
        return {
            [`${dir}/design.json`]: design('Nordlicht', 'reviewed', '2026-12-18T00:00:00Z'),
            [`${revisionDir}/decomposition.json`]: { ...decomposition, page_types: pageTypes },
            [`${pages}/home.de.html`]: '<html><head><link rel="stylesheet" href="css/site.css"></head><body><img src="img/logo.png"><a href="kontakt.html">K</a>{{x}}</body></html>',
            [`${pages}/kontakt.de.html`]: '<html><head></head><body>Kontakt</body></html>',
            [`${pages}/css/site.css`]: 'body { background: url(../img/logo.png); }',
            [`${pages}/img/logo.png`]: 'PNG',
        };
    }

    /**
     * `stubCms` with `files`, plus the CMS's node 41 (root folder 21), the portal implementations `portals` assigned to
     * it, the object properties `properties` of templates and the markup languages `languages`. Writing a portal
     * implementation's file answers `200`; creating a template answers ids from 88 up.
     */
    function stubSaveCms(files: Record<string, Answer>, {
        portals = [{ id: 4, keyword: 'website', name: 'Website', type: 'Java' }],
        properties = [{ id: 7, keyword: 'object.templateName', constructId: 5 }],
        languages = [{ id: 1, name: 'HTML', extension: 'html' }],
    }: { portals?: object[]; properties?: object[]; languages?: object[] } = {}) {
        const base = stubCms(files);
        let templateId = 88;
        const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
            const url = String(input);

            if (url === '/rest/node/41') {
                return Response.json({ node: { id: 41, name: 'Website', folderId: 21 } });
            }

            if (url === '/rest/node/41/portalimplementations') {
                return Response.json({ items: portals });
            }

            if (url === '/rest/objectproperty?type=template') {
                return Response.json({ items: properties });
            }

            if (url === '/rest/markupLanguage') {
                return Response.json({ items: languages });
            }

            if (url.startsWith('/rest/portalimplementations/') && init?.method === 'PUT') {
                return Response.json({ file: { id: 1 } });
            }

            if (url.startsWith('/rest/template?') && init?.method === 'POST') {
                return Response.json({ template: { id: templateId++, name: 'x' } });
            }

            return base(input, init);
        });

        vi.stubGlobal('fetch', fetchMock);

        return fetchMock;
    }

    // What was written to the CMS outside the design files: each PUT and POST to `/rest/portalimplementations` and
    // `/rest/template`, with its URL.
    function cmsWrites(fetchMock: ReturnType<typeof stubSaveCms>): string[] {
        return fetchMock.mock.calls
            .filter(([url, init]) => /^\/rest\/(portalimplementations|template)/.test(String(url)) && (init?.method === 'PUT' || init?.method === 'POST'))
            .map(([url, init]) => `${init!.method} ${String(url)}`);
    }

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('lists the page types with an existing template, and none without a decomposition.json', async () => {
        stubCms(setFiles([{ page_type: 'home', template: { type: 'existing', template_id: 88 } }, { page_type: 'kontakt', template: { type: 'new', name: 'K' } }]));

        await expect(fetchSavedPageTypes('12', 'r0001-aaaa')).resolves.toEqual([{ pageType: 'home', templateId: 88 }]);

        stubCms({});

        await expect(fetchSavedPageTypes('12', 'r0001-aaaa')).resolves.toEqual([]);
    });

    it('writes the files, the pass-through template and the CMS templates in the branch, then the page types in a new revision', async () => {
        const fetchMock = stubSaveCms(setFiles());

        const { revisionId, saved } = await saveTemplateSet(openSet);

        expect(revisionId).toMatch(/^r0002-[0-9a-f]{4}$/);
        expect(saved).toEqual([{ pageType: 'home', templateId: 88 }, { pageType: 'kontakt', templateId: 89 }]);

        expect(cmsWrites(fetchMock)).toEqual([
            'PUT /rest/portalimplementations/4/content/static/design/12/css/site.css?branch=12',
            'PUT /rest/portalimplementations/4/content/static/design/12/img/logo.png?branch=12',
            'PUT /rest/portalimplementations/4/content/templates/design-12-home.hbs?branch=12',
            'POST /rest/template?branch=12',
            'PUT /rest/portalimplementations/4/content/templates/design-12-kontakt.hbs?branch=12',
            'POST /rest/template?branch=12',
        ]);

        // Each page type's portal template prints the page as the CMS rendered it.
        for (const pageType of ['home', 'kontakt']) {
            const hbs = await (fetchMock.mock.calls.find(([url]) => String(url).includes(`design-12-${pageType}.hbs`))![1]!.body as Blob).text();

            expect(hbs).toBe('{{{data.node.fields.content}}}');
        }

        const templates = fetchMock.mock.calls
            .filter(([url]) => String(url).startsWith('/rest/template'))
            .map(([, init]) => JSON.parse(String(init!.body)) as { template: { source: string } });
        const objectTags = (name: string) => ({ 'object.templateName': { name: 'object.templateName', constructId: 5, active: true, properties: { text: { type: 'STRING', stringValue: name } } } });

        expect(templates[0]).toEqual({
            template: {
                name: 'Nordlicht · home',
                folderId: 21,
                source: expect.stringContaining('<link rel="stylesheet" href="/static/design/12/css/site.css">'),
                markupLanguage: { id: 1 },
                objectTags: objectTags('design-12-home'),
            },
        });
        expect(templates[1]).toMatchObject({ template: { name: 'Nordlicht · kontakt', objectTags: objectTags('design-12-kontakt') } });

        // The template's source is the page, its references pointing to the copies, links to pages and `{{` as they are.
        expect(templates[0]!.template.source).toContain('src="/static/design/12/img/logo.png"');
        expect(templates[0]!.template.source).toContain('href="kontakt.html">K</a>{{x}}');

        const written = (await uploads(fetchMock)).find((upload) => upload.path === `${dir}/revisions/${revisionId}/decomposition.json`)!;

        expect(JSON.parse(written.text)).toEqual({
            ...decomposition,
            revision_id: revisionId,
            page_types: [
                { page_type: 'home', template: { type: 'existing', template_id: 88 } },
                { page_type: 'kontakt', template: { type: 'existing', template_id: 89 } },
            ],
        });
    });

    it('writes a complete new revision on top of the current one and makes it current, leaving the current one as it was', async () => {
        const fetchMock = stubSaveCms(setFiles());
        const before = design('Nordlicht', 'reviewed', '2026-12-18T00:00:00Z');

        const { revisionId } = await saveTemplateSet(openSet);
        const newDir = `${dir}/revisions/${revisionId}`;
        const written = await uploads(fetchMock);

        expect(written.filter((upload) => upload.path.startsWith(`${revisionDir}/`))).toEqual([]);
        expect(written.filter((upload) => upload.path.startsWith(`${newDir}/`)).map((upload) => upload.path).sort()).toEqual([
            `${newDir}/decomposition.json`,
            `${newDir}/revision.json`,
            `${newDir}/variants/imported/pages/css/site.css`,
            `${newDir}/variants/imported/pages/home.de.html`,
            `${newDir}/variants/imported/pages/img/logo.png`,
            `${newDir}/variants/imported/pages/kontakt.de.html`,
        ]);

        const files = setFiles();

        for (const name of ['home.de.html', 'kontakt.de.html', 'css/site.css', 'img/logo.png']) {
            expect(written.find((upload) => upload.path === `${newDir}/variants/imported/pages/${name}`)!.text).toBe(files[`${pages}/${name}`]);
        }

        const revision = { id: revisionId, previous: 'r0001-aaaa', label: 'Saved to the CMS', by: 'ui', at: expect.any(String) as string };

        expect(JSON.parse(written.find((upload) => upload.path === `${newDir}/revision.json`)!.text)).toEqual(revision);

        // design.json is written last, once the revision is complete, with every other member kept.
        expect(written.at(-1)!.path).toBe(`${dir}/design.json`);
        expect(JSON.parse(written.at(-1)!.text)).toEqual({ ...before, current_revision: revisionId, revisions: [...before.revisions, revision] });
    });

    it('throws a TemplateSetConflictError and writes nothing when the set is no longer at the revision it was opened at', async () => {
        const fetchMock = stubSaveCms({ ...setFiles(), [`${dir}/design.json`]: { ...design('Nordlicht', 'reviewed', '2026-12-18T00:00:00Z'), current_revision: 'r0002-bbbb' } });

        await expect(saveTemplateSet(openSet)).rejects.toMatchObject({ name: 'TemplateSetConflictError', revisionId: null });
        expect(cmsWrites(fetchMock)).toEqual([]);
        expect(await uploads(fetchMock)).toEqual([]);
    });

    it.each([
        ['before the pointer is moved', 3, false],
        ['after the pointer is moved', 4, true],
    ])('throws a TemplateSetConflictError naming the new revision when another writer moves the pointer %s', async (_when, read, isDesignWritten) => {
        const base = stubSaveCms(setFiles());
        const other = { ...design('Nordlicht', 'reviewed', '2026-12-18T00:00:00Z'), current_revision: 'r0002-bbbb' };
        let reads = 0;
        const fetchMock = vi.fn<typeof fetch>((input, init) => {
            if (String(input) === `${ROOT}/${dir}/design.json` && (init?.method ?? 'GET') === 'GET' && ++reads >= read) {
                return Promise.resolve(Response.json(other));
            }

            return base(input, init);
        });

        vi.stubGlobal('fetch', fetchMock);

        const error = await saveTemplateSet(openSet).catch((thrown: unknown) => thrown);

        expect(error).toBeInstanceOf(TemplateSetConflictError);
        expect((error as TemplateSetConflictError).revisionId).toMatch(/^r0002-[0-9a-f]{4}$/);
        expect((await uploads(base)).some((upload) => upload.path === `${dir}/design.json`)).toBe(isDesignWritten);
    });

    it('writes a Blade view for a portal implementation of Portal PHP', async () => {
        const fetchMock = stubSaveCms(setFiles(), { portals: [{ id: 4, keyword: 'website', name: 'Website', type: 'PHP' }] });

        await saveTemplateSet(openSet);

        expect(cmsWrites(fetchMock).filter((write) => write.includes('/content/views/') || write.includes('.hbs'))).toEqual([
            'PUT /rest/portalimplementations/4/content/views/design-12-home.blade.php?branch=12',
            'PUT /rest/portalimplementations/4/content/views/design-12-kontakt.blade.php?branch=12',
        ]);

        const viewRequest = fetchMock.mock.calls.find(([url]) => String(url).includes('design-12-home.blade.php'))![1]!;
        const view = await (viewRequest.body as Blob).text();

        // Written as PHP, as the CMS keeps Blade views.
        expect(viewRequest.headers).toMatchObject({ 'Content-Type': 'text/x-php' });
        expect(view).toBe('{!! $node[\'fields\'][\'content\'] !!}');
    });

    it.each([
        ['noPortalImplementation', { portals: [] }],
        ['severalPortalImplementations', { portals: [{ id: 4, keyword: 'a', name: 'A' }, { id: 5, keyword: 'b', name: 'B' }] }],
        ['noTemplateNameProperty', { properties: [{ id: 8, keyword: 'object.roles', constructId: 6 }] }],
        ['noHtmlMarkupLanguage', { languages: [{ id: 2, name: 'CSS', extension: 'css' }] }],
        ['unknownPortalType', { portals: [{ id: 4, keyword: 'website', name: 'Website', type: 'Ruby' }] }],
    ])('throws %s and writes nothing when the CMS lacks it', async (problem, cms) => {
        const fetchMock = stubSaveCms(setFiles(), cms);

        await expect(saveTemplateSet(openSet)).rejects.toMatchObject({ name: 'TemplateSetSaveError', problem });
        expect(cmsWrites(fetchMock)).toEqual([]);
        expect(await uploads(fetchMock)).toEqual([]);
    });

    it('renders an unsaved page with a saved template in the branch, in the node\'s root folder', async () => {
        const fetchMock = stubSaveCms(setFiles());

        const page = { name: 'Nordlicht · home', folderId: 21, templateId: 88 };

        fetchMock.mockImplementation(async (input) => (String(input) === '/rest/page/preview?branch=12'
            ? Response.json({ preview: '<html>home</html>', responseInfo: { responseCode: 'OK' } })
            : String(input) === '/rest/node/41'
                ? Response.json({ node: { id: 41, name: 'Website', folderId: 21 } })
                : Response.json({ items: [{ id: 4, keyword: 'website', name: 'Website' }] })));

        await expect(previewSavedTemplate(openSet, 'home', 88)).resolves.toEqual({
            html: '<html>home</html>',
            portalImplementationId: 4,
            staticDir: 'static/design/12',
        });
        expect(JSON.parse(String(fetchMock.mock.calls.find(([url]) => String(url).startsWith('/rest/page/preview'))![1]!.body))).toEqual({ page, nodeId: 41 });
    });

    it('shows the samples of the current revision\'s editable parts in the template\'s tags GenAIx built', async () => {
        const fetchMock = stubSaveCms(setFiles());
        const tagTypes = [{
            id: 'tt-1', name: 'Hero', kind: 'content', reusable: false, confirmed: true, source: 'hand',
            spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > section' }],
            parts: [{ id: 'p1', name: 'Heading', element: 'h1', field_types: ['string'], editors: 'editable', value: 'Build faster' }],
            built: { construct_id: 44, keyword: 'hero', parts: { p1: ['heading'] }, spots: [{ region_id: 'rg-1', page_type: 'home', template_id: 88, tag: 'hero' }] },
        }];
        const heroTag = { name: 'hero', constructId: 44, construct: { id: 44, name: 'Hero', parts: [{ keyword: 'heading', name: 'Heading', type: 'STRING', editable: true }] } };

        fetchMock.mockImplementation(async (input) => {
            const url = String(input);

            return url === '/rest/page/preview?branch=12'
                ? Response.json({ preview: '<html>home</html>', responseInfo: { responseCode: 'OK' } })
                : url === '/rest/node/41'
                    ? Response.json({ node: { id: 41, name: 'Website', folderId: 21 } })
                    : url.endsWith(`/revisions/${openSet.currentRevision}/decomposition.json`)
                        ? Response.json({ revision_id: openSet.currentRevision, page_types: [], tag_types: tagTypes })
                        : url === '/rest/template/88/tag?embed=construct&branch=12'
                            ? Response.json({ items: [heroTag] })
                            : Response.json({ items: [{ id: 4, keyword: 'website', name: 'Website' }] });
        });

        await previewSavedTemplate(openSet, 'home', 88);

        expect(JSON.parse(String(fetchMock.mock.calls.find(([url]) => String(url).startsWith('/rest/page/preview'))![1]!.body)).page.tags).toEqual({
            hero: { name: 'hero', constructId: 44, active: true, properties: { heading: { type: 'STRING', stringValue: 'Build faster' } } },
        });
    });

    it('shows the samples of the tag types it is given, unsaved, without reading the revision\'s', async () => {
        const fetchMock = stubSaveCms(setFiles());
        const tagTypes = [{
            id: 'tt-1', name: 'Hero', kind: 'content' as const, reusable: false, confirmed: true, source: 'hand' as const,
            spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > section' }],
            parts: [{ id: 'p1', name: 'Heading', element: 'h1', editors: 'editable' as const, value: 'Unsaved' }],
            built: { construct_id: 44, keyword: 'hero', parts: { p1: ['heading'] }, spots: [{ region_id: 'rg-1', page_type: 'home', template_id: 88, tag: 'hero' }] },
        }];
        const heroTag = { name: 'hero', constructId: 44, construct: { id: 44, name: 'Hero', parts: [{ keyword: 'heading', name: 'Heading', type: 'STRING', editable: true }] } };

        fetchMock.mockImplementation(async (input) => {
            const url = String(input);

            return url === '/rest/page/preview?branch=12'
                ? Response.json({ preview: '<html>home</html>', responseInfo: { responseCode: 'OK' } })
                : url === '/rest/node/41'
                    ? Response.json({ node: { id: 41, name: 'Website', folderId: 21 } })
                    : url === '/rest/template/88/tag?embed=construct&branch=12'
                        ? Response.json({ items: [heroTag] })
                        : Response.json({ items: [{ id: 4, keyword: 'website', name: 'Website' }] });
        });

        await previewSavedTemplate(openSet, 'home', 88, tagTypes);

        expect(JSON.parse(String(fetchMock.mock.calls.find(([url]) => String(url).startsWith('/rest/page/preview'))![1]!.body)).page.tags.hero.properties)
            .toEqual({ heading: { type: 'STRING', stringValue: 'Unsaved' } });
        expect(fetchMock.mock.calls.some(([url]) => String(url).includes('decomposition.json'))).toBe(false);
    });

    it('does not save a set again, nor one without a node', async () => {
        const fetchMock = stubSaveCms(setFiles([{ page_type: 'home', template: { type: 'existing', template_id: 88 } }]));

        await expect(saveTemplateSet(openSet)).rejects.toMatchObject({ problem: 'alreadySaved' });
        await expect(saveTemplateSet({ ...openSet, nodeId: null })).rejects.toBeInstanceOf(TemplateSetSaveError);
        expect(cmsWrites(fetchMock)).toEqual([]);
    });
});

describe('repairTemplateSetContentRepository and cmsPreviewPage', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const openSet: OpenTemplateSet = { id: '12', name: 'Nordlicht', status: 'reviewed', versionCount: 1, pageCount: 2, updatedAt: new Date('2026-12-18T00:00:00Z'), nodeId: 41, currentRevision: 'r0001-aaaa', variant: 'imported' };
    const pagesRoot = 'branches/12/design/revisions/r0001-aaaa/variants/imported/pages/';

    function stubNode(node: object, repair?: object) {
        const fetchMock = vi.fn<typeof fetch>(async (input) => (String(input) === '/rest/node/41'
            ? Response.json({ node: { id: 41, name: 'Website', folderId: 21, ...node } })
            : Response.json(repair ?? {})));

        vi.stubGlobal('fetch', fetchMock);

        return fetchMock;
    }

    it('repairs the content repository the set\'s node publishes into', async () => {
        const fetchMock = stubNode({ contentRepositoryId: 3 }, { contentRepository: { id: 3, checkStatus: 'ok', checkResult: '' }, responseInfo: { responseCode: 'OK' } });

        await expect(repairTemplateSetContentRepository(openSet)).resolves.toBeUndefined();
        expect(fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`)).toEqual(['GET /rest/node/41', 'PUT /rest/contentrepositories/3/structure/repair?wait=0']);
    });

    it('throws the check\'s log when the repair ends with an error', async () => {
        stubNode({ contentRepositoryId: 3 }, { contentRepository: { id: 3, checkStatus: 'error', checkResult: 'Mesh unreachable' }, responseInfo: { responseCode: 'OK' } });

        const error = await repairTemplateSetContentRepository(openSet).catch((reason: unknown) => reason);

        expect(error).toBeInstanceOf(ContentRepositoryRepairError);
        expect(error).toMatchObject({ result: 'Mesh unreachable' });
    });

    it('repairs nothing for a node without a content repository, or a set without a node', async () => {
        const fetchMock = stubNode({ contentRepositoryId: 0 });

        await expect(repairTemplateSetContentRepository(openSet)).rejects.toMatchObject({ name: 'TemplateSetSaveError', problem: 'noContentRepository' });
        await expect(repairTemplateSetContentRepository({ ...openSet, nodeId: null })).rejects.toMatchObject({ problem: 'noNode' });
        expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(['/rest/node/41']);
    });

    it('points the CMS rendering\'s static references back to the page\'s directory and loads them from the portal implementation in the branch', async () => {
        const fetchMock = vi.fn<typeof fetch>(async () => new Response('body {}', { headers: { 'Content-Type': 'text/css' } }));

        vi.stubGlobal('fetch', fetchMock);
        const preview = {
            html: '<link rel="stylesheet" href="/static/design/12/css/site.css"><img src="https://cdn.example.com/a.png"><a href="/other">x</a>',
            portalImplementationId: 4,
            staticDir: 'static/design/12',
        };

        const { html, loadFile } = cmsPreviewPage(preview, openSet, `${pagesRoot}home.de.html`);

        expect(html).toBe('<html><head><link rel="stylesheet" href="./css/site.css"></head><body><img src="https://cdn.example.com/a.png"><a href="/other">x</a></body></html>');
        expect(cmsPreviewPage(preview, openSet, `${pagesRoot}news/2026.de.html`).html).toContain('href="../css/site.css"');
        expect(await (await loadFile(`${pagesRoot}css/my site.css`)).text()).toBe('body {}');
        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/portalimplementations/4/content/static/design/12/css/my%20site.css?branch=12');
    });

    it('loads the files from the design storage without a portal implementation', async () => {
        const fetchMock = vi.fn<typeof fetch>(async () => new Response('body {}', { headers: { 'Content-Type': 'text/css' } }));

        vi.stubGlobal('fetch', fetchMock);
        const preview = { html: '', portalImplementationId: null, staticDir: 'static/design/12' };

        await cmsPreviewPage(preview, openSet, `${pagesRoot}home.de.html`).loadFile(`${pagesRoot}css/site.css`);

        expect(String(fetchMock.mock.calls[0]![0])).not.toContain('/rest/portalimplementations/');
    });
});

describe('publishTemplateSet', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const openSet: OpenTemplateSet = { id: '12', name: 'Nordlicht', status: 'reviewed', versionCount: 1, pageCount: 2, updatedAt: new Date('2026-12-18T00:00:00Z'), nodeId: 41, currentRevision: 'r0001-aaaa', variant: 'imported' };

    function stubPublish(merge: Response, repair: object) {
        const fetchMock = vi.fn<typeof fetch>(async (input) => {
            const url = String(input);

            if (url === '/rest/branch/12/merge') {
                return merge;
            }

            return url === '/rest/node/41' ? Response.json({ node: { id: 41, name: 'Website', folderId: 21, contentRepositoryId: 3 } }) : Response.json(repair);
        });

        vi.stubGlobal('fetch', fetchMock);

        return fetchMock;
    }

    const repaired = { contentRepository: { id: 3, checkStatus: 'ok' }, responseInfo: { responseCode: 'OK' } };

    it('merges the set\'s branch, then repairs the content repository', async () => {
        const fetchMock = stubPublish(Response.json({ conflicts: [], responseInfo: { responseCode: 'OK' } }), repaired);

        await expect(publishTemplateSet(openSet)).resolves.toEqual({ repairError: null });
        expect(fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`)).toEqual([
            'POST /rest/branch/12/merge',
            'GET /rest/node/41',
            'PUT /rest/contentrepositories/3/structure/repair?wait=0',
        ]);
    });

    it('repairs nothing when the merge has conflicts', async () => {
        const fetchMock = stubPublish(Response.json({ conflicts: [{ type: 'template', id: 88, reason: 'duplicate' }] }, { status: 409 }), repaired);

        await expect(publishTemplateSet(openSet)).rejects.toMatchObject({ name: 'CmsBranchMergeConflictError' });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('keeps the merge when the repair fails, and resolves the repair\'s error', async () => {
        stubPublish(Response.json({ conflicts: [] }), { contentRepository: { id: 3, checkStatus: 'error', checkResult: 'Mesh unreachable' }, responseInfo: { responseCode: 'OK' } });

        await expect(publishTemplateSet(openSet)).resolves.toEqual({ repairError: expect.any(ContentRepositoryRepairError) });
    });
});

describe('checkTemplateSet', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('passes after 2 seconds, without a request (a mock)', async () => {
        const fetchMock = vi.fn<typeof fetch>();
        const openSet: OpenTemplateSet = { id: '12', name: 'Nordlicht', status: 'reviewed', versionCount: 1, pageCount: 2, updatedAt: new Date('2026-12-18T00:00:00Z'), nodeId: 41, currentRevision: 'r0001-aaaa', variant: 'imported' };
        let result: unknown;

        vi.useFakeTimers();
        vi.stubGlobal('fetch', fetchMock);
        void checkTemplateSet(openSet).then((value) => {
            result = value;
        });

        await vi.advanceTimersByTimeAsync(1999);
        expect(result).toBeUndefined();
        await vi.advanceTimersByTimeAsync(1);
        expect(result).toEqual({ passed: true });
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe('releaseDesignPlan', () => {
    const openSet: OpenTemplateSet = { id: '12', name: 'Nordlicht', status: 'reviewed', versionCount: 1, pageCount: 2, updatedAt: new Date('2026-12-18T00:00:00Z'), nodeId: 41, currentRevision: 'r0001-aaaa', variant: 'imported' };
    const genaix = '/rest/proxy/genaix';
    const designPlan = { id: 'p1', workflows: ['design_create'], status: 'done', version: 1, summary: 'Design', created_at: '2026-12-22T08:00:00Z' };
    const warning = { id: 'design_create/chk-accessibility', label: 'Accessibility', severity: 'warn', blocking: false, message: 'Contrast undecided on rg-hero', source: { type: 'gate' } };
    const blocking = { id: 'design_create/chk-tag_types', label: 'Tag types', severity: 'fail', blocking: true, message: 'Template home is missing', source: { type: 'gate' } };

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.mocked(ensureSessionCmsAuthorization).mockReset();
        vi.mocked(newSessionCmsAuthorization).mockReset();
    });

    // GenAIx behind the CMS proxy: the user's design sessions, the plans of `s1`, and `release` answered by `transition`.
    function stubGenaix({ sessions = [{ id: 's1' }], plans = [designPlan], transition = () => Response.json({ ...designPlan, status: 'released' }) }: { sessions?: object[]; plans?: object[]; transition?: () => Response } = {}) {
        const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
            const { pathname } = new URL(String(input), 'http://cms');
            const method = init?.method ?? 'GET';

            if (method === 'GET' && pathname === `${genaix}/sessions`) {
                return Response.json({ items: sessions, next_cursor: null });
            }

            if (method === 'POST' && pathname === `${genaix}/sessions`) {
                return Response.json({ id: 's2' }, { status: 201 });
            }

            if (method === 'GET' && /\/sessions\/s[12]\/plans$/.test(pathname)) {
                return Response.json({ items: plans });
            }

            if (method === 'POST' && /\/sessions\/s[12]\/plans\/p1\/transitions$/.test(pathname)) {
                return transition();
            }

            return new Response(null, { status: 404 });
        });

        vi.stubGlobal('fetch', fetchMock);

        return fetchMock;
    }

    function requests(fetchMock: ReturnType<typeof stubGenaix>) {
        return fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);
    }

    function body(fetchMock: ReturnType<typeof stubGenaix>, request: string): unknown {
        const call = fetchMock.mock.calls.find(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`.startsWith(request));

        return JSON.parse(String(call?.[1]?.body));
    }

    function refused(checks: object[], acknowledgeable: string[]) {
        return Response.json(
            { type: 'about:blank', title: 'Quality gate failed', status: 409, genaix_code: 'quality_gate_failed', failing_checks: checks, failing_gates: [], acknowledgeable_checks: acknowledgeable },
            { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
        );
    }

    it('releases the design plan of the user\'s design session of the set, which passes', async () => {
        const fetchMock = stubGenaix();

        await expect(releaseDesignPlan(openSet)).resolves.toEqual({ passed: true });

        const [listed] = requests(fetchMock);
        const query = new URL(listed.split(' ')[1], 'http://cms').searchParams;

        expect(query.getAll('label')).toEqual(['design:12']);
        expect(query.getAll('workflow')).toEqual(['design_create']);
        expect(query.getAll('status')).toEqual(['active']);
        expect(ensureSessionCmsAuthorization).toHaveBeenCalledWith('s1');
        expect(requests(fetchMock).slice(1)).toEqual([`GET ${genaix}/sessions/s1/plans`, `POST ${genaix}/sessions/s1/plans/p1/transitions`]);
        expect(body(fetchMock, `POST ${genaix}/sessions/s1/plans/p1/transitions`)).toEqual({ action: 'release' });
    });

    it('creates the design session for the set\'s branch and node when the user has none', async () => {
        vi.mocked(newSessionCmsAuthorization).mockResolvedValue({ connection_id: 'c1', auth_type: 'bearer', token: 'cmstok', token_name: 'genaix-pending', expires_at: '2026-12-23T08:00:00Z' });
        const fetchMock = stubGenaix({ sessions: [] });

        await expect(releaseDesignPlan(openSet)).resolves.toEqual({ passed: true });
        expect(body(fetchMock, `POST ${genaix}/sessions`)).toEqual({
            workflow: 'design_create',
            title: 'Nordlicht',
            labels: ['design:12'],
            context: { node_id: 41, design_target: { branch_id: 12, node_id: 41 }, references: [], guidelines: [], connection_ids: [] },
            authorizations: [{ connection_id: 'c1', auth_type: 'bearer', token: 'cmstok', token_name: 'genaix-pending', expires_at: '2026-12-23T08:00:00Z' }],
        });
        expect(requests(fetchMock)).toContain(`POST ${genaix}/sessions/s2/plans/p1/transitions`);
        expect(ensureSessionCmsAuthorization).not.toHaveBeenCalled();
    });

    it('resolves the failing checks and which of them may be acknowledged when the gates refuse', async () => {
        stubGenaix({ transition: () => refused([blocking, warning], [warning.id]) });

        await expect(releaseDesignPlan(openSet)).resolves.toEqual({ passed: false, checks: [blocking, warning], acknowledgeable: [warning.id] });
    });

    it('sends the acknowledged warnings with the release', async () => {
        const fetchMock = stubGenaix();

        await expect(releaseDesignPlan(openSet, [warning.id])).resolves.toEqual({ passed: true });
        expect(body(fetchMock, `POST ${genaix}/sessions/s1/plans/p1/transitions`)).toEqual({ action: 'release', acknowledge_checks: [warning.id] });
    });

    it('throws every other refusal', async () => {
        stubGenaix({ transition: () => Response.json({ type: 'about:blank', title: 'Plan closed', status: 409, genaix_code: 'plan_closed' }, { status: 409 }) });

        await expect(releaseDesignPlan(openSet)).rejects.toMatchObject({ name: 'GenaixApiError', genaixCode: 'plan_closed' });
    });

    it('says so when the session has no design plan left, and releases nothing', async () => {
        const fetchMock = stubGenaix({ plans: [{ ...designPlan, status: 'discarded' }, { ...designPlan, id: 'p0', workflows: ['content_create'] }] });

        await expect(releaseDesignPlan(openSet)).rejects.toEqual(new TemplateSetCheckError('noDesignPlan'));
        expect(requests(fetchMock).filter((request) => request.includes('/transitions'))).toEqual([]);
    });

    it('creates no session for a set without a node', async () => {
        const fetchMock = stubGenaix({ sessions: [] });

        await expect(releaseDesignPlan({ ...openSet, nodeId: null })).rejects.toEqual(new TemplateSetCheckError('noNode'));
        expect(requests(fetchMock).filter((request) => request.startsWith('POST'))).toEqual([]);
        expect(newSessionCmsAuthorization).not.toHaveBeenCalled();
    });
});

describe('fetchDecomposition', () => {
    afterEach(() => vi.unstubAllGlobals());

    const path = 'branches/12/design/revisions/r0001-aaaa/decomposition.json';
    const tagType = { id: 'tt-1', name: 'Card', kind: 'content', reusable: false, confirmed: true, source: 'hand', spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > main' }], parts: [{ id: 'p1', name: 'heading', element: 'h2', editors: 'editable' }] };

    it('reads the revision\'s decomposition.json', async () => {
        const decomposition = { revision_id: 'r0001-aaaa', page_types: [], locked_files: {}, tag_types: [tagType] };

        stubCms({ [path]: decomposition });

        expect(await fetchDecomposition('12', 'r0001-aaaa')).toEqual(decomposition);
    });

    it('has no tag types for a revision without it', async () => {
        stubCms({});

        expect(await fetchDecomposition('12', 'r0001-aaaa')).toEqual({ revision_id: 'r0001-aaaa', page_types: [], tag_types: [] });
    });

    it('throws for a file that is no JSON or no decomposition, and when it cannot be read', async () => {
        for (const answer of ['{', { tag_types: {} }, { tag_types: [{ ...tagType, spots: [{ region_id: 'rg-1', page_type: 'home' }] }] }, { tag_types: [{ ...tagType, parts: [{ id: 'p1' }] }] }, 500]) {
            stubCms({ [path]: answer });
            await expect(fetchDecomposition('12', 'r0001-aaaa')).rejects.toThrow();
        }
    });
});

describe('saveTagTypes', () => {
    const files = {
        'branches/12/design/revisions/r0001-aaaa/revision.json': { id: 'r0001-aaaa', previous: null, label: 'Imported site.zip', by: 'ui', at: '2026-12-01T00:00:00Z' },
        'branches/12/design/revisions/r0001-aaaa/decomposition.json': { revision_id: 'r0001-aaaa', page_types: [], locked_files: { 'variants/imported/pages/home.de.html': 'sha256:00' }, tag_types: [] },
        'branches/12/design/revisions/r0001-aaaa/variants/imported/pages/home.de.html': '<html><h1>Start</h1></html>',
        'branches/12/design/revisions/r0001-aaaa/variants/imported/pages/css/site.css': 'h1 { color: red }',
        'branches/12/design/revisions/r0001-aaaa/notes.txt': 'kept',
        'branches/12/design/revisions/r0001-aaaa/evidence/report.json': '{}',
    };
    const designJson = { ...design('Site', 'reviewed', '2026-12-01T00:00:00Z'), set_id: '12', current_revision: 'r0001-aaaa', revisions: [{ id: 'r0001-aaaa', previous: null, label: 'Imported site.zip', by: 'ui', at: '2026-12-01T00:00:00Z' }] };
    const openSet = { id: '12', name: 'Site', status: 'reviewed' as const, versionCount: 1, pageCount: 1, updatedAt: new Date('2026-12-01T00:00:00Z'), nodeId: 41, currentRevision: 'r0001-aaaa', variant: 'imported' };
    const tagTypes = [{ id: 'tt-1', name: 'Heading', kind: 'content' as const, reusable: false, confirmed: true, source: 'hand' as const, spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > h1' }], parts: [] }];

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('writes a new revision: the current one\'s files as they are, its revision.json and decomposition.json, then the design.json naming it', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-17T09:00:00Z') });
        vi.spyOn(crypto, 'randomUUID').mockReturnValue('7f3a0000-0000-4000-8000-000000000000');
        const fetchMock = stubCms({ ...files, 'branches/12/design/design.json': designJson });

        expect(await saveTagTypes(openSet, tagTypes)).toBe('r0002-7f3a');

        const sent = await uploads(fetchMock);
        const revision = 'branches/12/design/revisions/r0002-7f3a';

        expect(sent.map((file) => file.path).sort()).toEqual([
            'branches/12/design/design.json',
            `${revision}/decomposition.json`,
            `${revision}/notes.txt`,
            `${revision}/revision.json`,
            `${revision}/variants/imported/pages/css/site.css`,
            `${revision}/variants/imported/pages/home.de.html`,
        ]);
        // The design.json last.
        expect(sent.at(-1)!.path).toBe('branches/12/design/design.json');
        expect(sent.find((file) => file.path.endsWith('home.de.html'))!.text).toBe('<html><h1>Start</h1></html>');
        expect(JSON.parse(sent.find((file) => file.path.endsWith('revision.json'))!.text)).toEqual({ id: 'r0002-7f3a', previous: 'r0001-aaaa', label: 'Decomposed by hand', by: 'ui', at: '2026-12-17T09:00:00.000Z' });
        expect(JSON.parse(sent.find((file) => file.path.endsWith('decomposition.json'))!.text)).toEqual({
            revision_id: 'r0002-7f3a', page_types: [], locked_files: { 'variants/imported/pages/home.de.html': 'sha256:00' }, tag_types: tagTypes,
        });
        expect(JSON.parse(sent.at(-1)!.text)).toEqual({
            ...designJson,
            status: 'decomposed',
            current_revision: 'r0002-7f3a',
            revisions: [...designJson.revisions, { id: 'r0002-7f3a', previous: 'r0001-aaaa', label: 'Decomposed by hand', by: 'ui', at: '2026-12-17T09:00:00.000Z' }],
        });

        // Read again: the set on its new revision, with the tag types.
        expect(await fetchTemplateSet('12')).toMatchObject({ status: 'decomposed', currentRevision: 'r0002-7f3a', versionCount: 2 });
        expect((await fetchDecomposition('12', 'r0002-7f3a')).tag_types).toEqual(tagTypes);
    });

    it('moves no pointer when the set has another current revision by then, and throws a TemplateSetChangedError', async () => {
        const fetchMock = stubCms({ ...files, 'branches/12/design/design.json': { ...designJson, current_revision: 'r0002-bbbb' } });

        await expect(saveTagTypes(openSet, tagTypes)).rejects.toBeInstanceOf(TemplateSetChangedError);
        expect((await uploads(fetchMock)).map((file) => file.path)).not.toContain('branches/12/design/design.json');
    });

    it('writes no design.json when a file cannot be copied', async () => {
        const fetchMock = stubCms({ ...files, 'branches/12/design/revisions/r0001-aaaa/notes.txt': 500, 'branches/12/design/design.json': designJson });

        await expect(saveTagTypes(openSet, tagTypes)).rejects.toThrow();
        expect(await uploads(fetchMock)).toEqual([]);
    });
});

describe('buildDecomposition', () => {
    const openSet: OpenTemplateSet = { id: '12', name: 'Nordlicht', status: 'decomposed', versionCount: 3, pageCount: 2, updatedAt: new Date('2026-12-22T00:00:00Z'), nodeId: 41, currentRevision: 'r0003-cccc', variant: 'imported' };
    const genaix = '/rest/proxy/genaix';

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.mocked(ensureSessionCmsAuthorization).mockReset();
    });

    // GenAIx behind the CMS proxy: the user's design session `s1`, a message there answered by `message`, and its run
    // `run1` read as `runs` says, one after the other (the last one again once they are used up).
    function stubGenaix(runs: object[], message = () => Response.json({ message_id: 'm1', run_id: 'run1', session_id: 's1' }, { status: 202 })) {
        const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
            const { pathname } = new URL(String(input), 'http://cms');
            const method = init?.method ?? 'GET';

            if (method === 'GET' && pathname === `${genaix}/sessions`) {
                return Response.json({ items: [{ id: 's1' }], next_cursor: null });
            }

            if (method === 'POST' && pathname === `${genaix}/sessions/s1/messages`) {
                return message();
            }

            if (method === 'GET' && pathname === `${genaix}/sessions/s1/runs/run1`) {
                return Response.json({ id: 'run1', started_at: '2026-12-22T08:00:00Z', step_count: 1, ...(runs.length > 1 ? runs.shift() : runs[0]) });
            }

            return new Response(null, { status: 404 });
        });

        vi.stubGlobal('fetch', fetchMock);

        return fetchMock;
    }

    const runReads = (fetchMock: ReturnType<typeof stubGenaix>) => fetchMock.mock.calls.filter(([url]) => String(url) === `${genaix}/sessions/s1/runs/run1`).length;

    it('sends the fixed trigger save with the revision in the user\'s design session, and resolves once its run has completed', async () => {
        vi.useFakeTimers();
        const fetchMock = stubGenaix([{ status: 'queued' }, { status: 'running' }, { status: 'completed' }]);
        let isDone = false;
        const done = buildDecomposition(openSet, 'r0003-cccc').then(() => {
            isDone = true;
        });

        await vi.advanceTimersByTimeAsync(BUILD_POLL_INTERVAL_MS);
        expect(isDone).toBe(false);
        await vi.advanceTimersByTimeAsync(BUILD_POLL_INTERVAL_MS);
        await done;

        const message = fetchMock.mock.calls.find(([url, init]) => String(url) === `${genaix}/sessions/s1/messages` && init?.method === 'POST');

        expect(JSON.parse(String(message?.[1]?.body))).toEqual({ parts: [{ type: 'design_action', action: 'save', revision_id: 'r0003-cccc' }] });
        expect(runReads(fetchMock)).toBe(3);
        expect(ensureSessionCmsAuthorization).toHaveBeenCalledWith('s1');
    });

    it('throws GenAIx\'s reason when the run fails', async () => {
        const problem = { type: 'about:blank', title: 'Conflict', status: 409, detail: 'Template home is locked.' };

        stubGenaix([{ status: 'failed', error: problem }]);

        const error = await buildDecomposition(openSet, 'r0003-cccc').catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(TemplateSetBuildError);
        expect(error).toMatchObject({ status: 'failed', problem });
    });

    it.each(['cancelled', 'waiting_for_input'])('throws when the run ends %s, as the Studio cannot answer a question', async (status) => {
        stubGenaix([{ status }]);

        await expect(buildDecomposition(openSet, 'r0003-cccc')).rejects.toMatchObject({ name: 'TemplateSetBuildError', status, problem: undefined });
    });

    it('reads no run when GenAIx refuses the message, and says nothing was taken', async () => {
        const fetchMock = stubGenaix([{ status: 'completed' }], () => Response.json(
            { type: 'about:blank', title: 'Invalid', status: 422, genaix_code: 'design_action_invalid' },
            { status: 422 },
        ));
        const onSent = vi.fn();

        await expect(buildDecomposition(openSet, 'r0003-cccc', onSent)).rejects.toMatchObject({ status: 422 });
        expect(runReads(fetchMock)).toBe(0);
        expect(onSent).not.toHaveBeenCalled();
    });

    it('says once GenAIx has taken the message, before it reads the run', async () => {
        vi.useFakeTimers();
        const fetchMock = stubGenaix([{ status: 'running' }, { status: 'completed' }]);
        let readsWhenSent = -1;
        const onSent = vi.fn(() => {
            readsWhenSent = runReads(fetchMock);
        });
        const done = buildDecomposition(openSet, 'r0003-cccc', onSent);

        await vi.advanceTimersByTimeAsync(BUILD_POLL_INTERVAL_MS);
        await done;

        expect(onSent).toHaveBeenCalledOnce();
        expect(readsWhenSent).toBe(0);
        expect(runReads(fetchMock)).toBe(2);
    });
});
