import { afterEach, describe, expect, it, vi } from 'vitest';

import { HttpError } from '@shared/services/httpService/httpService';

import { createSetSession, deleteTemplateSet, designSessionLabel, fetchTemplateSets, importTemplateSet, listSetSessions, resetLocalTemplateSets } from './templateSetService';

function design(targetId: string, status: string, at: string, revisionCount = 1) {
    const revisions = Array.from({ length: revisionCount }, (_, i) => ({ id: `r000${revisionCount - i}-aaaa`, status: 'verified', by: 'genaix', at: '2026-12-01T00:00:00Z' }));

    revisions[0] = { ...revisions[0]!, status, at };

    return { target_id: targetId, source_node_id: 3, node_id: 41, base: 'base/', current_revision: revisions[0]!.id, revisions };
}

/**
 * A CMS with the packages `packages`; `files` names what each answers for `design/design.json` in files-internal: a
 * `design.json` (object), raw text, or an HTTP status. A package not in `files` has none (`404`). Every other request
 * (deleting a package) answers `deleteStatus`.
 */
function stubCms(packages: string[], files: Record<string, object | string | number>, deleteStatus = 204) {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);

        if (url === '/rest/devtools/packages') {
            return Response.json({ items: packages.map((name) => ({ name })), numItems: packages.length });
        }

        const file = /^\/rest\/devtools\/packages\/([^/]+)\/files-internal\/design\/design\.json$/.exec(url);

        if (file) {
            const answer = files[decodeURIComponent(file[1]!)] ?? 404;

            if (typeof answer === 'number') {
                return Response.json({}, { status: answer });
            }

            return new Response(typeof answer === 'string' ? answer : JSON.stringify(answer), { headers: { 'Content-Type': 'application/json' } });
        }

        return new Response(deleteStatus === 204 ? null : '{}', { status: deleteStatus });
    });

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
}

describe('fetchTemplateSets', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        resetLocalTemplateSets();
    });

    it('lists the packages with a design.json as sets: named by target, with the current revision\'s status and time', async () => {
        stubCms(['corporate', 'design-umdasch', 'design-messe'], {
            'design-umdasch': design('umdasch-2026-11', 'verified', '2026-12-14T10:12:00Z', 3),
            'design-messe': design('messe-2027', 'draft', '2026-12-10T08:00:00Z'),
        });

        expect(await fetchTemplateSets()).toEqual([
            { id: 'design-umdasch', name: 'umdasch-2026-11', status: 'verified', versionCount: 3, updatedAt: new Date('2026-12-14T10:12:00Z') },
            { id: 'design-messe', name: 'messe-2027', status: 'draft', versionCount: 1, updatedAt: new Date('2026-12-10T08:00:00Z') },
        ]);
    });

    it('reads every design.json from files-internal, with the session cookie and the signal', async () => {
        const fetchMock = stubCms(['design-umdasch', 'Design Ä'], {});
        const controller = new AbortController();

        await fetchTemplateSets(controller.signal);

        expect(fetchMock).toHaveBeenCalledWith('/rest/devtools/packages', expect.objectContaining({ credentials: 'same-origin', signal: controller.signal }));
        expect(fetchMock).toHaveBeenCalledWith('/rest/devtools/packages/design-umdasch/files-internal/design/design.json', expect.objectContaining({ credentials: 'same-origin', signal: controller.signal }));
        expect(fetchMock).toHaveBeenCalledWith('/rest/devtools/packages/Design%20%C3%84/files-internal/design/design.json', expect.anything());
    });

    it('lists the sets last changed first, whatever the order of the packages', async () => {
        stubCms(['a', 'b', 'c'], {
            a: design('older', 'draft', '2026-12-01T00:00:00Z'),
            b: design('newest', 'promoted', '2026-12-14T00:00:00Z'),
            c: design('middle', 'approved', '2026-12-07T00:00:00Z'),
        });

        expect((await fetchTemplateSets()).map((set) => set.name)).toEqual(['newest', 'middle', 'older']);
    });

    it('lists none when no package has a design.json', async () => {
        stubCms(['corporate', 'shop'], {});

        expect(await fetchTemplateSets()).toEqual([]);
    });

    it.each([
        ['not JSON', '{ target_id: '],
        ['without target_id', { current_revision: 'r0001-aaaa', revisions: [{ id: 'r0001-aaaa', status: 'draft', at: '2026-12-01T00:00:00Z' }] }],
        ['whose current revision is not listed', { target_id: 'x', current_revision: 'r0009-aaaa', revisions: [{ id: 'r0001-aaaa', status: 'draft', at: '2026-12-01T00:00:00Z' }] }],
        ['with an unknown status', design('x', 'frozen', '2026-12-01T00:00:00Z')],
        ['without a valid time', design('x', 'draft', 'yesterday')],
    ])('leaves out a design.json %s with a warning, and lists the others', async (_case, broken) => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        stubCms(['broken', 'design-messe'], { broken, 'design-messe': design('messe-2027', 'draft', '2026-12-10T08:00:00Z') });

        expect((await fetchTemplateSets()).map((set) => set.id)).toEqual(['design-messe']);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('broken/design/design.json'));
    });

    it('throws when the packages cannot be listed, or a design.json cannot be read for another reason than 404', async () => {
        vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => Response.json({}, { status: 500 })));

        await expect(fetchTemplateSets()).rejects.toMatchObject({ name: 'HttpError', status: 500 });

        stubCms(['design-messe', 'locked'], { 'design-messe': design('messe-2027', 'draft', '2026-12-10T08:00:00Z'), locked: 403 });

        await expect(fetchTemplateSets()).rejects.toThrow(HttpError);
    });
});

describe('deleteTemplateSet', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        resetLocalTemplateSets();
    });

    it('deletes the set\'s devtools package', async () => {
        const fetchMock = stubCms([], {}, 204);

        await expect(deleteTemplateSet('design-messe')).resolves.toBeUndefined();

        expect(fetchMock).toHaveBeenCalledWith('/rest/devtools/packages/design-messe', expect.objectContaining({ method: 'DELETE', credentials: 'same-origin' }));
    });

    it('takes a package that does not exist as deleted', async () => {
        stubCms([], {}, 404);

        await expect(deleteTemplateSet('design-messe')).resolves.toBeUndefined();
    });

    it('throws every other failure', async () => {
        stubCms([], {}, 500);

        await expect(deleteTemplateSet('design-messe')).rejects.toMatchObject({ name: 'HttpError', status: 500 });
    });
});

// TODO: NOT SAVED yet; replace once it is defined where an import goes.
describe('importTemplateSet', () => {
    const zip = new File(['zip'], 'nordlicht-release.zip', { type: 'application/zip' });

    afterEach(() => {
        vi.unstubAllGlobals();
        resetLocalTemplateSets();
    });

    it('resolves the new set: a draft with one version, changed now', async () => {
        const before = Date.now();
        const set = await importTemplateSet('Agentur Nordlicht', zip);

        expect(set).toMatchObject({ name: 'Agentur Nordlicht', status: 'draft', versionCount: 1 });
        expect(set.updatedAt.getTime()).toBeGreaterThanOrEqual(before);
    });

    it('sends nothing, and lists the imported sets before the CMS\'s, last imported first', async () => {
        const fetchMock = stubCms(['design-messe'], { 'design-messe': design('messe-2027', 'draft', '2026-12-10T08:00:00Z') });
        const first = await importTemplateSet('First', zip);
        const second = await importTemplateSet('Second', zip);

        expect(fetchMock).not.toHaveBeenCalled();
        expect(first.id).not.toBe(second.id);
        expect((await fetchTemplateSets()).map((set) => set.name)).toEqual(['Second', 'First', 'messe-2027']);
    });

    it('deletes an imported set without a request, as it is only kept in this page', async () => {
        const fetchMock = stubCms([], {}, 204);
        const set = await importTemplateSet('Gone soon', zip);

        await deleteTemplateSet(set.id);

        expect(fetchMock).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: 'DELETE' }));
        expect(await fetchTemplateSets()).toEqual([]);
    });

    it('gives a new import a new id, also after one was deleted', async () => {
        stubCms([], {});
        const first = await importTemplateSet('First', zip);
        const second = await importTemplateSet('Second', zip);

        await deleteTemplateSet(first.id);
        const third = await importTemplateSet('Third', zip);

        expect(new Set([second.id, third.id]).size).toBe(2);
        expect((await fetchTemplateSets()).map((set) => set.name)).toEqual(['Third', 'Second']);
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
