import { afterEach, describe, expect, it, vi } from 'vitest';

import { HttpError } from '@shared/services/httpService/httpService';

import { createSetSession, deleteTemplateSet, designSessionLabel, fetchTemplateSets, importTemplateSet, listSetSessions, TemplateSetNameTakenError } from './templateSetService';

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
 * a directory answers `uploadStatus` and, with `201`, stores the files.
 */
function stubCms(files: Record<string, Answer>, { listStatus, deleteStatus = 204, branchStatus = 204, createStatus = 200, uploadStatus = 201 }: {
    listStatus?: number;
    deleteStatus?: number;
    branchStatus?: number;
    createStatus?: number;
    uploadStatus?: number;
} = {}) {
    const stored = { ...files };
    const notFound = () => Response.json({}, { status: 404 });
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
        const url = String(input);

        if (url === '/rest/branch' && init?.method === 'POST') {
            const { name } = JSON.parse(String(init.body)) as { name: string };

            return createStatus === 200 ? Response.json({ branch: { id: 21, name }, responseInfo: { responseCode: 'OK' } }) : Response.json({}, { status: createStatus });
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
            { id: '12', name: 'umdasch-2026-11', status: 'verified', versionCount: 3, pageCount: 3, updatedAt: new Date('2026-12-14T10:12:00Z') },
            { id: '15', name: 'messe-2027', status: 'draft', versionCount: 1, pageCount: 0, updatedAt: new Date('2026-12-10T08:00:00Z') },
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

    it('lists a set without a revision yet as a draft since its created_at, by its name, with no versions and no pages', async () => {
        const fetchMock = stubCms({
            'branches/21/design/design.json': {
                target_id: '21', source_node_id: null, node_id: null, base: null, current_revision: null, revisions: [],
                branch_id: 21, branch_name: 'Agentur Nordlicht', name: 'Agentur Nordlicht', file_count: 2, import_type: 'zip', created_at: '2026-12-15T09:00:00.000Z',
            },
        });

        expect(await fetchTemplateSets()).toEqual([
            { id: '21', name: 'Agentur Nordlicht', status: 'draft', versionCount: 0, pageCount: 0, updatedAt: new Date('2026-12-15T09:00:00.000Z') },
        ]);
        expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining('revisions'), expect.anything());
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

describe('deleteTemplateSet', () => {
    afterEach(() => {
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
});

describe('importTemplateSet', () => {
    const zipImport = { fileName: 'nordlicht-release.zip', templates: ['index.html', 'news/detail.html'], shared: ['css/main.css'], unassignable: ['README.md'], unsupported: 1 };
    const htmlImport = { fileName: 'Startseite.html', templates: ['Startseite.html'], shared: [], unassignable: [], unsupported: 0 };

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('creates a CMS branch named after the set and, in its directory, a design.json without a revision', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T09:00:00Z') });
        const fetchMock = stubCms({});

        expect(await importTemplateSet('Agentur Nordlicht', zipImport)).toEqual({
            id: '21', name: 'Agentur Nordlicht', status: 'draft', versionCount: 0, pageCount: 0, updatedAt: new Date('2026-12-15T09:00:00Z'),
        });

        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/branch');
        expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({ name: 'Agentur Nordlicht' });
        expect(fetchMock).toHaveBeenCalledWith(`${ROOT}/branches/21/design/`, expect.objectContaining({ method: 'POST', credentials: 'same-origin' }));

        const upload = (fetchMock.mock.calls[1]![1]?.body as FormData).get('file') as File;

        expect(upload.name).toBe('design.json');
        expect(JSON.parse(await upload.text())).toEqual({
            target_id: '21',
            source_node_id: null,
            node_id: null,
            base: null,
            current_revision: null,
            revisions: [],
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

        await importTemplateSet('Startseite', htmlImport);

        const upload = (fetchMock.mock.calls[1]![1]?.body as FormData).get('file') as File;

        expect(JSON.parse(await upload.text())).toMatchObject({ file_count: 1, import_type: 'html' });
        expect(await fetchTemplateSets()).toEqual([expect.objectContaining({ id: '21', name: 'Startseite', status: 'draft', pageCount: 0 })]);
    });

    it('throws a TemplateSetNameTakenError when another branch has the name, and writes nothing', async () => {
        const fetchMock = stubCms({}, { createStatus: 409 });

        await expect(importTemplateSet('Taken', zipImport)).rejects.toThrow(TemplateSetNameTakenError);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('throws every other failure to create the branch', async () => {
        stubCms({}, { createStatus: 403 });

        await expect(importTemplateSet('Locked', zipImport)).rejects.toMatchObject({ name: 'HttpError', status: 403 });
    });

    it('deletes the branch again when the design.json cannot be written, and throws the upload\'s error', async () => {
        const fetchMock = stubCms({}, { uploadStatus: 403 });

        await expect(importTemplateSet('Agentur Nordlicht', zipImport)).rejects.toMatchObject({ name: 'HttpError', status: 403 });
        expect(deleted(fetchMock)).toEqual(['/rest/branch/21']);
    });

    it('still throws the upload\'s error when the branch cannot be deleted either, with a warning', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        stubCms({}, { uploadStatus: 403, branchStatus: 500 });

        await expect(importTemplateSet('Agentur Nordlicht', zipImport)).rejects.toMatchObject({ name: 'HttpError', status: 403 });
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('branch 21'), expect.anything());
    });
});

describe('the sessions of a set', () => {
    // GenAIx: records the request, answers a session or an empty page.
    function stubGenaix() {
        const fetchMock = vi.fn<typeof fetch>(async (_input, init) => (init?.method === 'POST'
            ? Response.json({ id: 'new', labels: JSON.parse(String(init.body)).labels }, { status: 201 })
            : Response.json({ items: [], next_cursor: null })));

        vi.stubGlobal('fetch', fetchMock);

        return fetchMock;
    }

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('labels a set\'s sessions design:<target_id>, up to 64 characters', () => {
        expect(designSessionLabel('umdasch-2026-11')).toBe('design:umdasch-2026-11');
        expect(designSessionLabel('x'.repeat(57))).toHaveLength(64);
    });

    it('refuses a target id too long for a label, before any request', () => {
        const fetchMock = stubGenaix();

        expect(() => designSessionLabel('x'.repeat(58))).toThrow(RangeError);
        expect(() => createSetSession('x'.repeat(58))).toThrow(RangeError);
        expect(() => listSetSessions('x'.repeat(58))).toThrow(RangeError);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('creates a session with the set\'s label, besides the labels and the rest of the body given', async () => {
        const fetchMock = stubGenaix();

        await createSetSession('umdasch-2026-11', { title: 'Header', labels: ['team-a'] });
        await createSetSession('umdasch-2026-11');

        const [url, init] = fetchMock.mock.calls[0]!;

        expect(url).toBe('/rest/proxy/genaix/sessions');
        expect(init?.method).toBe('POST');
        expect(JSON.parse(String(init?.body))).toEqual({ title: 'Header', labels: ['team-a', 'design:umdasch-2026-11'] });
        expect(JSON.parse(String(fetchMock.mock.calls[1]![1]?.body))).toEqual({ labels: ['design:umdasch-2026-11'] });
    });

    it('does not add the set\'s label twice', async () => {
        const fetchMock = stubGenaix();

        await createSetSession('umdasch-2026-11', { labels: ['design:umdasch-2026-11'] });

        expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({ labels: ['design:umdasch-2026-11'] });
    });

    it('finds the set\'s sessions by its label, with the cursor of the page', async () => {
        const fetchMock = stubGenaix();

        await expect(listSetSessions('umdasch-2026-11', { cursor: 'c2' })).resolves.toEqual({ items: [], next_cursor: null });

        expect(fetchMock.mock.calls[0]![0]).toBe('/rest/proxy/genaix/sessions?label=design%3Aumdasch-2026-11&cursor=c2');
    });
});
