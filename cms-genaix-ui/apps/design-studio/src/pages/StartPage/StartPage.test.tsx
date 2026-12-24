import { QueryClient } from '@tanstack/react-query';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cmsKeys } from '@/hooks/useCmsQueries';
import { templateSetKeys } from '@/hooks/useTemplateSetQueries';
import i18n from '@/i18n';
import { fetchTemplateSets, importTemplateSet } from '@/services/templateSetService/templateSetService';
import { renderWithRouter } from '@/test/renderWithRouter';

import { StartPage } from './StartPage';

// The real `fetchTemplateSets` (reading the CMS that `stubCms` stands in for), replaced per test where needed, and the
// real `importTemplateSet`, watched.
vi.mock('@/services/templateSetService/templateSetService', async (importOriginal) => {
    const original = await importOriginal<typeof import('@/services/templateSetService/templateSetService')>();

    return { ...original, fetchTemplateSets: vi.fn(original.fetchTemplateSets), importTemplateSet: vi.fn(original.importTemplateSet) };
});

const hour = 3_600_000;

// Four sets, each in its branch's directory of files-private (`design.json` and the page files of the current
// revision), changed 2 hours to 6 days ago, and a branch directory that is none.
function designFiles(now: number): Record<string, string> {
    const design = (branch: string, name: string, status: string, hoursAgo: number, revisionCount: number, pages: string[]) => {
        const revisions = Array.from({ length: revisionCount }, (_, i) => ({ id: `r000${revisionCount - i}-aaaa`, previous: null, label: 'Imported site.zip', by: 'ui', at: new Date(now - (hoursAgo + i) * hour).toISOString() }));
        const dir = `branches/${branch}/design`;

        return {
            [`${dir}/design.json`]: JSON.stringify({ set_id: branch, name, status, variant: 'imported', branch_id: branch, node_id: 41, current_revision: revisions[0]!.id, revisions }),
            ...Object.fromEntries(pages.map((page) => [`${dir}/revisions/${revisions[0]!.id}/variants/imported/pages/${page}`, '<html></html>'])),
        };
    };

    return {
        ...design('s1', 'Stadtwerke relaunch', 'draft', 2, 2, ['home.de.html', 'home.en.html', 'news.de.html']),
        ...design('s2', 'Messe 2027 microsite', 'decomposed', 5, 2, []),
        ...design('s3', 'Agentur Nordlicht import', 'reviewed', 72, 1, ['home.de.html']),
        ...design('s4', 'Karriereportal', 'draft', 144, 1, []),
        'branches/s5/notes.txt': 'no design here',
    };
}

// The CMS nodes: two master nodes, the first that of the four sets, and a channel.
const NODES = [
    { id: 41, name: 'Stadtwerke', folderId: 410, type: 'node' },
    { id: 42, name: 'Messe', folderId: 420, type: 'node' },
    { id: 43, name: 'Stadtwerke Kampagne', folderId: 430, type: 'channel', inheritedFromName: 'Stadtwerke' },
];

// The files-private storage of the package `design-studio`.
const ROOT = '/rest/devtools/packages/design-studio/files-private';

/**
 * The CMS: the files of `designFiles`, listed and read. Deleting a file or a branch (`/rest/branch/{id}`) answers
 * `deleteStatus`; once it succeeds, a file is gone. Creating a branch answers branch 21, or `409` for the name of a
 * set; an upload stores its files. With `uploadMaxBytes`, GenAIx's `GET /me` names that upload limit; otherwise it
 * is not answered (`404`). `GET /rest/node` answers `nodes`. `GET /rest/branch` lists one branch per directory under
 * `branches/`, its id the directory's name; a branch created is added, one deleted removed.
 */
function stubCms(deleteStatus = 204, uploadMaxBytes?: number, nodes: object[] = NODES) {
    const files = designFiles(Date.now());
    const branchIds = new Set(Object.keys(files).map((path) => path.split('/')[1]!));
    const names = Object.values(files).flatMap((text) => {
        try {
            return [(JSON.parse(text) as { name: string }).name];
        } catch {
            return [];
        }
    });

    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input, init) => {
        const url = String(input);

        if (url === '/rest/node') {
            return Response.json({ items: nodes, numItems: nodes.length });
        }

        if (url === '/rest/proxy/genaix/me' && uploadMaxBytes !== undefined) {
            return Response.json({ capabilities: { workflows: ['design_create'], upload_max_bytes: uploadMaxBytes, models: [] } });
        }

        if (url === '/rest/branch' && init?.method === 'POST') {
            const { name } = JSON.parse(String(init.body)) as { name: string };

            if (names.includes(name)) {
                return Response.json({}, { status: 409 });
            }

            branchIds.add('21');

            return Response.json({ branch: { id: 21, name } });
        }

        if (url === '/rest/branch') {
            return Response.json({ items: [...branchIds].map((id) => ({ id, name: `branch ${id}` })) });
        }

        if (url.startsWith(`${ROOT}/`) && init?.method === 'POST') {
            for (const part of (init.body as FormData).getAll('file') as File[]) {
                files[`${decodeURIComponent(url.slice(ROOT.length + 1))}${part.name}`] = await part.text();
            }

            return new Response(null, { status: 201 });
        }

        if (init?.method === 'DELETE') {
            if (deleteStatus === 204 && url.startsWith(`${ROOT}/`)) {
                delete files[decodeURIComponent(url.slice(ROOT.length + 1))];
            }

            if (deleteStatus === 204 && url.startsWith('/rest/branch/')) {
                branchIds.delete(url.slice('/rest/branch/'.length));
            }

            return new Response(deleteStatus === 204 ? null : '{}', { status: deleteStatus });
        }

        if (url.startsWith(`${ROOT}?`)) {
            const dir = new URL(url, 'http://cms').searchParams.get('path')!;
            const entries = new Map<string, boolean>();

            for (const path of Object.keys(files).filter((key) => key.startsWith(`${dir}/`))) {
                const [name, ...rest] = path.slice(dir.length + 1).split('/');

                entries.set(name!, rest.length > 0 || entries.get(name!) === true);
            }

            const items = [...entries].map(([name, directory]) => ({ path: `${dir}/${name}`, name, directory, size: 0, lastModified: 0 }));

            return items.length ? Response.json({ items }) : Response.json({}, { status: 404 });
        }

        const file = url.startsWith(`${ROOT}/`) ? files[decodeURIComponent(url.slice(ROOT.length + 1))] : undefined;

        return file === undefined ? Response.json({}, { status: 404 }) : new Response(file);
    }));
}

// The cards link to their sets, so the page renders in a router, which renders asynchronously: the heading is awaited first.
async function renderStartPage() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    renderWithRouter(<StartPage />, { queryClient });
    await screen.findByRole('heading', { level: 1 });

    return queryClient;
}

describe('StartPage', () => {
    beforeEach(() => {
        stubCms();
    });

    afterEach(async () => {
        vi.unstubAllGlobals();
        vi.mocked(fetchTemplateSets).mockClear();
        vi.mocked(importTemplateSet).mockClear();
        await i18n.changeLanguage('en');
    });

    it('shows the overview of the template sets with a tile for a new set and the number of sets', async () => {
        await renderStartPage();

        expect(screen.getByRole('heading', { level: 1, name: 'Template sets' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'New template set', description: 'From a briefing or by import' })).toHaveAttribute('data-variant', 'tile');
        expect(await screen.findByText('4')).toBeInTheDocument();
    });

    it('shows the loaded sets as cards, in the order they come', async () => {
        await renderStartPage();

        const cards = await screen.findAllByRole('article');

        expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual(['Stadtwerke relaunch', 'Messe 2027 microsite', 'Agentur Nordlicht import', 'Karriereportal']);
        expect(within(cards[0]!).getByText('2 hr. ago')).toBeInTheDocument();
        expect(within(cards[1]!).getByText('Decomposed')).toBeInTheDocument();
        expect(within(cards[2]!).getByText('3 days ago')).toBeInTheDocument();
    });

    it('shows each set\'s number of page files', async () => {
        await renderStartPage();

        const cards = await screen.findAllByRole('article');

        expect(within(cards[0]!).getByText('3 pages')).toBeInTheDocument();
        expect(within(cards[1]!).getByText('0 pages')).toBeInTheDocument();
        expect(within(cards[2]!).getByText('1 page')).toBeInTheDocument();
    });

    it('says when there are no sets yet', async () => {
        vi.mocked(fetchTemplateSets).mockResolvedValueOnce([]);
        await renderStartPage();

        expect(await screen.findByText('No template sets yet.')).toBeInTheDocument();
        expect(screen.getByText('0')).toBeInTheDocument();
        expect(screen.queryByRole('article')).not.toBeInTheDocument();
    });

    it('shows neither cards, nor a number, nor "no sets" when loading fails', async () => {
        vi.mocked(fetchTemplateSets).mockRejectedValueOnce(new TypeError('Failed to fetch'));
        const queryClient = await renderStartPage();

        await vi.waitFor(() => expect(queryClient.getQueryState(templateSetKeys.list())?.status).toBe('error'));

        expect(screen.getByRole('button', { name: 'New template set' })).toBeInTheDocument();
        expect(screen.queryByRole('article')).not.toBeInTheDocument();
        expect(screen.queryByText('No template sets yet.')).not.toBeInTheDocument();
        expect(screen.queryByText(/^\d+$/)).not.toBeInTheDocument();
    });

    it('deletes a set once the dialog is confirmed: the CMS is asked, and the card and the count go', async () => {
        const user = userEvent.setup();

        await renderStartPage();
        await screen.findAllByRole('article');

        await user.click(screen.getByRole('button', { name: 'Delete set “Messe 2027 microsite”' }));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));

        await vi.waitFor(() => expect(screen.queryByRole('article', { name: 'Messe 2027 microsite' })).not.toBeInTheDocument());
        expect(screen.getAllByRole('article')).toHaveLength(3);
        expect(screen.getByText('3')).toBeInTheDocument();
        expect(fetch).toHaveBeenCalledWith('/rest/branch/s2', expect.objectContaining({ method: 'DELETE' }));
        expect(fetch).toHaveBeenCalledWith(`${ROOT}/branches/s2/design/design.json`, expect.objectContaining({ method: 'DELETE' }));
        expect(await screen.findByText('Set “Messe 2027 microsite” deleted')).toBeInTheDocument();
    });

    it('covers a set\'s card with the loading skeleton while it is being deleted, until it goes', async () => {
        const user = userEvent.setup();
        let answer = () => {};
        const answered = new Promise<void>((resolve) => {
            answer = resolve;
        });

        await renderStartPage();
        await screen.findAllByRole('article');

        // The CMS answers deleting the branch only when told to.
        const cms = vi.mocked(fetch).getMockImplementation()!;

        vi.mocked(fetch).mockImplementation(async (input, init) => {
            if (String(input) === '/rest/branch/s2' && init?.method === 'DELETE') {
                await answered;
            }

            return cms(input, init);
        });

        await user.click(screen.getByRole('button', { name: 'Delete set “Messe 2027 microsite”' }));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));

        await vi.waitFor(() => expect(screen.getByRole('article', { name: 'Messe 2027 microsite' })).toHaveAttribute('aria-busy', 'true'));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(screen.getByRole('article', { name: 'Stadtwerke relaunch' })).not.toHaveAttribute('aria-busy');

        await act(async () => answer());
        await vi.waitFor(() => expect(screen.queryByRole('article', { name: 'Messe 2027 microsite' })).not.toBeInTheDocument());
    });

    it('shows no "Set deleted" toast when deleting fails, and keeps the card', async () => {
        const user = userEvent.setup();

        stubCms(500);
        await renderStartPage();
        await screen.findAllByRole('article');

        await user.click(screen.getByRole('button', { name: 'Delete set “Messe 2027 microsite”' }));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));

        await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith('/rest/branch/s2', expect.objectContaining({ method: 'DELETE' })));
        await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(screen.getAllByRole('article')).toHaveLength(4);
        expect(screen.queryByText('Set “Messe 2027 microsite” deleted')).not.toBeInTheDocument();
    });

    it('asks first, naming the set and its number of versions, and that this cannot be undone', async () => {
        const user = userEvent.setup();

        await renderStartPage();
        await screen.findAllByRole('article');

        await user.click(screen.getByRole('button', { name: 'Delete set “Messe 2027 microsite”' }));

        const dialog = await screen.findByRole('dialog', { name: 'Delete template set' });

        expect(dialog).toHaveAccessibleDescription('Delete “Messe 2027 microsite” with all 2 versions? This deletes all its files and cannot be undone.');
        expect(fetch).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: 'DELETE' }));
    });

    it('says "its version" for a set with one version, in German too', async () => {
        const user = userEvent.setup();

        await renderStartPage();
        await screen.findAllByRole('article');
        await user.click(screen.getByRole('button', { name: 'Delete set “Karriereportal”' }));

        expect(await screen.findByRole('dialog')).toHaveAccessibleDescription('Delete “Karriereportal” with its version? This deletes all its files and cannot be undone.');

        await i18n.changeLanguage('de');

        expect(screen.getByRole('dialog', { name: 'Template-Set löschen' })).toHaveAccessibleDescription('„Karriereportal“ mit seiner Version löschen? Dabei werden alle seine Dateien gelöscht; das lässt sich nicht rückgängig machen.');
    });

    it('keeps the set when the dialog is cancelled, and sends no request', async () => {
        const user = userEvent.setup();

        await renderStartPage();
        await screen.findAllByRole('article');

        await user.click(screen.getByRole('button', { name: 'Delete set “Messe 2027 microsite”' }));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));

        await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(screen.getAllByRole('article')).toHaveLength(4);
        expect(fetch).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: 'DELETE' }));
    });

    it('imports a set from the tile: a CMS branch and its design.json, then the new card comes first, with a toast', async () => {
        const user = userEvent.setup();

        await renderStartPage();
        await screen.findAllByRole('article');

        await user.click(screen.getByRole('button', { name: 'New template set' }));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Import templates' }));
        await user.upload(screen.getByLabelText('Template file'), new File(['<html></html>'], 'Startseite.html', { type: 'text/html' }));
        await screen.findByRole('region', { name: 'Import overview · Startseite.html' });
        await user.click(screen.getByRole('button', { name: 'Import & lock' }));

        expect(await screen.findByText('Imported · design lock active')).toBeInTheDocument();
        // By its name: the toast is a dialog too.
        await vi.waitFor(() => expect(screen.queryByRole('dialog', { name: 'New template set' })).not.toBeInTheDocument());
        await vi.waitFor(() => expect(screen.getAllByRole('article')[0]).toHaveAccessibleName('Startseite'));
        expect(within(screen.getAllByRole('article')[0]!).getByText('Reviewed')).toBeInTheDocument();
        expect(screen.getByText('5')).toBeInTheDocument();
        expect(fetch).toHaveBeenCalledWith('/rest/branch', expect.objectContaining({ method: 'POST' }));
        expect(fetch).toHaveBeenCalledWith(`${ROOT}/branches/21/design/`, expect.objectContaining({ method: 'POST' }));
        expect(importTemplateSet).toHaveBeenCalledWith('Startseite', 41, expect.objectContaining({ fileName: 'Startseite.html' }));
    });

    it('opens the imported set in its editor', async () => {
        const user = userEvent.setup();
        const { router } = renderWithRouter(<StartPage />, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) });

        await screen.findAllByRole('article');
        await user.click(screen.getByRole('button', { name: 'New template set' }));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Import templates' }));
        await user.upload(screen.getByLabelText('Template file'), new File(['<html></html>'], 'Startseite.html', { type: 'text/html' }));
        await screen.findByRole('region', { name: 'Import overview · Startseite.html' });
        expect(router.state.location.pathname).toBe('/');
        await user.click(screen.getByRole('button', { name: 'Import & lock' }));

        // The branch the import created (`/rest/branch` answers id 21).
        await vi.waitFor(() => expect(router.state.location.pathname).toBe('/sets/21'));
    });

    it('takes the upload limit from GenAIx\'s GET /me', async () => {
        const user = userEvent.setup();

        stubCms(204, 1_048_576);
        await renderStartPage();
        await screen.findAllByRole('article');

        await user.click(screen.getByRole('button', { name: 'New template set' }));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Import templates' }));
        await user.upload(screen.getByLabelText('Template file'), new File([new Uint8Array(2_097_152)], 'Gross.html', { type: 'text/html' }));

        expect(await screen.findByText('It is 2.0 MB; files can be up to 1 MB.')).toBeInTheDocument();
        expect(fetch).toHaveBeenCalledWith('/rest/proxy/genaix/me', expect.anything());
    });

    it('keeps the dialog open and marks the name when a set has it already', async () => {
        const user = userEvent.setup();

        await renderStartPage();
        await screen.findAllByRole('article');

        await user.click(screen.getByRole('button', { name: 'New template set' }));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Import templates' }));
        await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Karriereportal');
        await user.upload(screen.getByLabelText('Template file'), new File(['<html></html>'], 'Startseite.html', { type: 'text/html' }));
        await screen.findByRole('region', { name: 'Import overview · Startseite.html' });
        await user.click(screen.getByRole('button', { name: 'Import & lock' }));

        await vi.waitFor(() => expect(screen.getByRole('textbox', { name: 'Name' })).toBeInvalid());
        expect(screen.getByRole('textbox', { name: 'Name' })).toHaveAccessibleDescription('A template set with this name exists already.');
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(screen.queryByText('Imported · design lock active')).not.toBeInTheDocument();
        // Hidden behind the open modal dialog, but still there.
        expect(screen.getAllByRole('article', { hidden: true })).toHaveLength(4);
    });

    it('filters the cards by name as you type, whatever the case', async () => {
        const user = userEvent.setup();

        await renderStartPage();
        await screen.findAllByRole('article');

        await user.type(screen.getByRole('searchbox', { name: 'Find a set' }), 'MESSE');

        expect(screen.getAllByRole('article').map((card) => card.getAttribute('aria-label'))).toEqual(['Messe 2027 microsite']);
        expect(screen.getByRole('button', { name: 'New template set' })).toBeInTheDocument();
        // The number beside the heading counts all sets, not the ones shown.
        expect(screen.getByText('4')).toBeInTheDocument();
    });

    it('says when no set matches, and Escape clears the search', async () => {
        const user = userEvent.setup();

        await renderStartPage();
        await screen.findAllByRole('article');

        const search = screen.getByRole('searchbox', { name: 'Find a set' });

        await user.type(search, ' kiosk ');

        expect(screen.queryByRole('article')).not.toBeInTheDocument();
        expect(screen.getByText('No sets match “kiosk”')).toBeInTheDocument();

        await user.keyboard('{Escape}');

        expect(search).toHaveValue('');
        expect(screen.getAllByRole('article')).toHaveLength(4);
        expect(screen.queryByText(/No sets match/)).not.toBeInTheDocument();
    });

    it('speaks German', async () => {
        await i18n.changeLanguage('de');
        await renderStartPage();

        expect(screen.getByRole('heading', { level: 1, name: 'Template-Sets' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Neues Template-Set', description: 'Aus einem Briefing oder per Import' })).toBeInTheDocument();
        expect(await screen.findAllByRole('button', { name: /^Set „.+“ löschen$/ })).toHaveLength(4);

        await userEvent.setup().type(screen.getByRole('searchbox', { name: 'Set suchen' }), 'kiosk');

        expect(screen.getByText('Keine Sets zu „kiosk“')).toBeInTheDocument();
    });

    it('offers the master nodes, not the channels, and starts with the first', async () => {
        const user = userEvent.setup();

        await renderStartPage();

        const node = await screen.findByRole('button', { name: 'Node: Stadtwerke' });

        await user.click(node);

        expect((await screen.findAllByRole('menuitemradio')).map((option) => option.textContent)).toEqual(['Stadtwerke', 'Messe']);
        expect(screen.getByRole('menuitemradio', { name: 'Stadtwerke' })).toHaveAttribute('aria-checked', 'true');
    });

    it('shows the sets of the picked node and those without a node', async () => {
        const user = userEvent.setup();
        const at = new Date('2026-12-14T10:00:00Z');

        vi.mocked(fetchTemplateSets).mockResolvedValue([
            { id: '1', name: 'Stadtwerke relaunch', status: 'draft', versionCount: 1, pageCount: 0, updatedAt: at, nodeId: 41 },
            { id: '2', name: 'Messe 2027 microsite', status: 'draft', versionCount: 1, pageCount: 0, updatedAt: at, nodeId: 42 },
            { id: '3', name: 'Altes Set', status: 'draft', versionCount: 1, pageCount: 0, updatedAt: at, nodeId: null },
        ]);
        await renderStartPage();

        await vi.waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(2));
        expect(screen.getByRole('article', { name: 'Stadtwerke relaunch' })).toBeInTheDocument();
        expect(screen.getByRole('article', { name: 'Altes Set' })).toBeInTheDocument();

        await user.click(await screen.findByRole('button', { name: 'Node: Stadtwerke' }));
        await user.click(await screen.findByRole('menuitemradio', { name: 'Messe' }));

        await vi.waitFor(() => expect(screen.queryByRole('article', { name: 'Stadtwerke relaunch' })).not.toBeInTheDocument());
        expect(screen.getByRole('article', { name: 'Messe 2027 microsite' })).toBeInTheDocument();
        expect(screen.getByRole('article', { name: 'Altes Set' })).toBeInTheDocument();
        expect(screen.getByText('2')).toBeInTheDocument();
    });

    it('imports a set for the picked node', async () => {
        const user = userEvent.setup();

        await renderStartPage();
        await screen.findAllByRole('article');

        await user.click(await screen.findByRole('button', { name: 'Node: Stadtwerke' }));
        await user.click(await screen.findByRole('menuitemradio', { name: 'Messe' }));
        await user.click(screen.getByRole('button', { name: 'New template set' }));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Import templates' }));
        await user.upload(screen.getByLabelText('Template file'), new File(['<html></html>'], 'Startseite.html', { type: 'text/html' }));
        await screen.findByRole('region', { name: 'Import overview · Startseite.html' });
        await user.click(screen.getByRole('button', { name: 'Import & lock' }));

        await vi.waitFor(() => expect(importTemplateSet).toHaveBeenCalledWith('Startseite', 42, expect.objectContaining({ fileName: 'Startseite.html' })));
    });

    it('disables the tile for a new set while there is no node to make it for', async () => {
        stubCms(204, undefined, []);
        const queryClient = await renderStartPage();

        // Not only while the nodes load: also once the CMS has named none.
        await vi.waitFor(() => expect(queryClient.getQueryState(cmsKeys.masterNodes())?.status).toBe('success'));

        expect(screen.getByRole('button', { name: 'New template set' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Node' })).toHaveAttribute('data-disabled');
    });
});
