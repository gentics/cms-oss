import { QueryClient } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWrapper } from '@shared/test/renderWithProviders';

import { templateSetKeys } from '@/hooks/useTemplateSetQueries';
import i18n from '@/i18n';
import { fetchTemplateSets, importTemplateSet, resetLocalTemplateSets } from '@/services/templateSetService/templateSetService';

import { StartPage } from './StartPage';

// The real `fetchTemplateSets` (reading the CMS that `stubCms` stands in for), replaced per test where needed, and the
// real `importTemplateSet`, watched.
vi.mock('@/services/templateSetService/templateSetService', async (importOriginal) => {
    const original = await importOriginal<typeof import('@/services/templateSetService/templateSetService')>();

    return { ...original, fetchTemplateSets: vi.fn(original.fetchTemplateSets), importTemplateSet: vi.fn(original.importTemplateSet) };
});

const hour = 3_600_000;

// Four design targets (`design.json` in files-internal), changed 2 hours to 6 days ago, and a package that is none.
function designs(now: number): Record<string, object> {
    const design = (targetId: string, status: string, hoursAgo: number, revisionCount: number) => {
        const revisions = Array.from({ length: revisionCount }, (_, i) => ({ id: `r000${revisionCount - i}-aaaa`, status, by: 'genaix', at: new Date(now - (hoursAgo + i) * hour).toISOString() }));

        return { target_id: targetId, source_node_id: 3, node_id: 41, base: 'base/', current_revision: revisions[0]!.id, revisions };
    };

    return {
        s1: design('Stadtwerke relaunch', 'draft', 2, 2),
        s2: design('Messe 2027 microsite', 'verified', 5, 2),
        s3: design('Agentur Nordlicht import', 'approved', 72, 1),
        s4: design('Karriereportal', 'draft', 144, 1),
    };
}

/**
 * The CMS: the packages and their design.json. Deleting a package answers `deleteStatus`; once it succeeds, the
 * package is gone.
 */
function stubCms(deleteStatus = 204) {
    const files = designs(Date.now());

    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        const file = /^\/rest\/devtools\/packages\/([^/]+)\/files-internal\/design\/design\.json$/.exec(url);

        if (url === '/rest/devtools/packages') {
            return Response.json({ items: [{ name: 'corporate' }, ...Object.keys(files).map((name) => ({ name }))] });
        }

        if (file) {
            const design = files[file[1]!];

            return design ? Response.json(design) : Response.json({}, { status: 404 });
        }

        const deleted = /^\/rest\/devtools\/packages\/([^/]+)$/.exec(url);

        if (deleted && deleteStatus === 204) {
            delete files[deleted[1]!];
        }

        return new Response(deleteStatus === 204 ? null : '{}', { status: deleteStatus });
    }));
}

function renderStartPage() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(<StartPage />, { wrapper: createWrapper(queryClient) });

    return queryClient;
}

describe('StartPage', () => {
    beforeEach(() => {
        stubCms();
    });

    afterEach(async () => {
        vi.unstubAllGlobals();
        resetLocalTemplateSets();
        vi.mocked(fetchTemplateSets).mockClear();
        vi.mocked(importTemplateSet).mockClear();
        await i18n.changeLanguage('en');
    });

    it('shows the overview of the template sets with a tile for a new set and the number of sets', async () => {
        renderStartPage();

        expect(screen.getByRole('heading', { level: 1, name: 'Template sets' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'New template set', description: 'From a briefing or by import' })).toHaveAttribute('data-variant', 'tile');
        expect(await screen.findByText('4')).toBeInTheDocument();
    });

    it('shows the loaded sets as cards, in the order they come', async () => {
        renderStartPage();

        const cards = await screen.findAllByRole('article');

        expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual(['Stadtwerke relaunch', 'Messe 2027 microsite', 'Agentur Nordlicht import', 'Karriereportal']);
        expect(within(cards[0]!).getByText('2 hr. ago')).toBeInTheDocument();
        expect(within(cards[1]!).getByText('Verified')).toBeInTheDocument();
        expect(within(cards[2]!).getByText('3 days ago')).toBeInTheDocument();
    });

    it('says when there are no sets yet', async () => {
        vi.mocked(fetchTemplateSets).mockResolvedValueOnce([]);
        renderStartPage();

        expect(await screen.findByText('No template sets yet.')).toBeInTheDocument();
        expect(screen.getByText('0')).toBeInTheDocument();
        expect(screen.queryByRole('article')).not.toBeInTheDocument();
    });

    it('shows neither cards, nor a number, nor "no sets" when loading fails', async () => {
        vi.mocked(fetchTemplateSets).mockRejectedValueOnce(new TypeError('Failed to fetch'));
        const queryClient = renderStartPage();

        await vi.waitFor(() => expect(queryClient.getQueryState(templateSetKeys.list())?.status).toBe('error'));

        expect(screen.getByRole('button', { name: 'New template set' })).toBeInTheDocument();
        expect(screen.queryByRole('article')).not.toBeInTheDocument();
        expect(screen.queryByText('No template sets yet.')).not.toBeInTheDocument();
        expect(screen.queryByText(/^\d+$/)).not.toBeInTheDocument();
    });

    it('deletes a set once the dialog is confirmed: the CMS is asked, and the card and the count go', async () => {
        const user = userEvent.setup();

        renderStartPage();
        await screen.findAllByRole('article');

        await user.click(screen.getByRole('button', { name: 'Delete set “Messe 2027 microsite”' }));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));

        await vi.waitFor(() => expect(screen.queryByRole('article', { name: 'Messe 2027 microsite' })).not.toBeInTheDocument());
        expect(screen.getAllByRole('article')).toHaveLength(3);
        expect(screen.getByText('3')).toBeInTheDocument();
        expect(fetch).toHaveBeenCalledWith('/rest/devtools/packages/s2', expect.objectContaining({ method: 'DELETE' }));
        expect(await screen.findByText('Set “Messe 2027 microsite” deleted')).toBeInTheDocument();
    });

    it('shows no "Set deleted" toast when deleting fails, and keeps the card', async () => {
        const user = userEvent.setup();

        stubCms(500);
        renderStartPage();
        await screen.findAllByRole('article');

        await user.click(screen.getByRole('button', { name: 'Delete set “Messe 2027 microsite”' }));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));

        await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith('/rest/devtools/packages/s2', expect.objectContaining({ method: 'DELETE' })));
        await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(screen.getAllByRole('article')).toHaveLength(4);
        expect(screen.queryByText('Set “Messe 2027 microsite” deleted')).not.toBeInTheDocument();
    });

    it('asks first, naming the set and its number of versions, and that this cannot be undone', async () => {
        const user = userEvent.setup();

        renderStartPage();
        await screen.findAllByRole('article');

        await user.click(screen.getByRole('button', { name: 'Delete set “Messe 2027 microsite”' }));

        const dialog = await screen.findByRole('dialog', { name: 'Delete template set' });

        expect(dialog).toHaveAccessibleDescription('Delete “Messe 2027 microsite” with all 2 versions? This deletes all its files and cannot be undone.');
        expect(fetch).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: 'DELETE' }));
    });

    it('says "its version" for a set with one version, in German too', async () => {
        const user = userEvent.setup();

        renderStartPage();
        await screen.findAllByRole('article');
        await user.click(screen.getByRole('button', { name: 'Delete set “Karriereportal”' }));

        expect(await screen.findByRole('dialog')).toHaveAccessibleDescription('Delete “Karriereportal” with its version? This deletes all its files and cannot be undone.');

        await i18n.changeLanguage('de');

        expect(screen.getByRole('dialog', { name: 'Template-Set löschen' })).toHaveAccessibleDescription('„Karriereportal“ mit seiner Version löschen? Dabei werden alle seine Dateien gelöscht; das lässt sich nicht rückgängig machen.');
    });

    it('keeps the set when the dialog is cancelled, and sends no request', async () => {
        const user = userEvent.setup();

        renderStartPage();
        await screen.findAllByRole('article');

        await user.click(screen.getByRole('button', { name: 'Delete set “Messe 2027 microsite”' }));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));

        await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(screen.getAllByRole('article')).toHaveLength(4);
        expect(fetch).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: 'DELETE' }));
    });

    // TODO: the import is not saved yet; the set stays only until a reload.
    it('imports a set from the tile: the new card comes first, with a toast, and nothing is sent', async () => {
        const user = userEvent.setup();

        renderStartPage();
        await screen.findAllByRole('article');
        vi.mocked(fetch).mockClear();

        await user.click(screen.getByRole('button', { name: 'New template set' }));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Import templates' }));
        const file = new File(['<html></html>'], 'Startseite.html', { type: 'text/html' });

        await user.upload(screen.getByLabelText('Template file'), file);
        await screen.findByRole('region', { name: 'Import overview · Startseite.html' });
        await user.click(screen.getByRole('button', { name: 'Import & lock' }));

        expect(await screen.findByText('Imported · design lock active')).toBeInTheDocument();
        await vi.waitFor(() => expect(screen.getAllByRole('article')[0]).toHaveAccessibleName('Startseite'));
        expect(within(screen.getAllByRole('article')[0]!).getByText('Draft')).toBeInTheDocument();
        expect(screen.getByText('5')).toBeInTheDocument();
        expect(fetch).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: 'POST' }));
        // The chosen file reaches the service, where the request will go.
        expect(importTemplateSet).toHaveBeenCalledWith('Startseite', file);
        expect(vi.mocked(importTemplateSet).mock.calls[0]![1]).toBe(file);
    });

    it('filters the cards by name as you type, whatever the case', async () => {
        const user = userEvent.setup();

        renderStartPage();
        await screen.findAllByRole('article');

        await user.type(screen.getByRole('searchbox', { name: 'Find a set' }), 'MESSE');

        expect(screen.getAllByRole('article').map((card) => card.getAttribute('aria-label'))).toEqual(['Messe 2027 microsite']);
        expect(screen.getByRole('button', { name: 'New template set' })).toBeInTheDocument();
        // The number beside the heading counts all sets, not the ones shown.
        expect(screen.getByText('4')).toBeInTheDocument();
    });

    it('says when no set matches, and Escape clears the search', async () => {
        const user = userEvent.setup();

        renderStartPage();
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
        renderStartPage();

        expect(screen.getByRole('heading', { level: 1, name: 'Template-Sets' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Neues Template-Set', description: 'Aus einem Briefing oder per Import' })).toBeInTheDocument();
        expect(await screen.findAllByRole('button', { name: /^Set „.+“ löschen$/ })).toHaveLength(4);

        await userEvent.setup().type(screen.getByRole('searchbox', { name: 'Set suchen' }), 'kiosk');

        expect(screen.getByText('Keine Sets zu „kiosk“')).toBeInTheDocument();
    });
});
