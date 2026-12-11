import { QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWrapper } from '@shared/test/renderWithProviders';

import { useRecentFoldersStore } from '@/store/useRecentFoldersStore';

import { CmsReferenceField, type CmsReferenceType } from './CmsReferenceField';

const WEBSITE = { id: 3, name: 'Website', folderId: 7, type: 'node' };
const PORTAL = { id: 5, name: 'Partner portal', folderId: 9, type: 'node' };
const CAMPAIGN = { id: 8871, name: 'Campaign launch', type: 'page', path: '/Website/Campaigns/' };
const TERMS = { id: 913, name: 'terms.pdf', type: 'file', path: '/Website/Downloads/' };
const PARTNER_HOME = { id: 9001, name: 'Partner home', type: 'page' };
// `type` as the CMS sends it with every folder, which the list keys its rows by.
const NEWS = { id: 11, name: 'News', type: 'folder', path: '/Website/News/', hasSubfolders: false, inherited: false };
const CHIEF_EDITORS = { id: 31, name: 'Chief Content Creator', description: 'Edits and publishes pages' };
const EDITORS = { id: 40, name: 'Editors', description: 'Edits pages' };
const SOPHIE = { id: 1342, login: 's.kaiser', firstName: 'Sophie', lastName: 'Kaiser' };
const MAX = { id: 1343, login: 'm.huber', firstName: 'Max', lastName: 'Huber' };

// Answers GenAIx and the CMS: the session `s-1` with `context`, two nodes, a page and a file in the first node's root
// folder (matched by name for a search), a page in the second's, a folder, templates per folder and languages.
// `items` replaces the answer of every `getItems`.
function stubBackend(context: Record<string, unknown> = { node_id: 3, folder_id: 12 }, items?: () => Response) {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = new URL(String(input), 'http://app.test');
        const search = url.searchParams.get('search')?.toLowerCase();
        const matches = (list: { name: string }[]) => list.filter(({ name }) => !search || name.toLowerCase().includes(search));

        switch (url.pathname) {
            case '/rest/proxy/genaix/sessions/s-1':
                return Response.json({ id: 's-1', status: 'active', context });
            case '/rest/node':
                return Response.json({ items: [WEBSITE, PORTAL] });
            case '/rest/admin/features/elasticsearch':
                return Response.json({ activated: false });
            case '/rest/folder/getItems/7':
                return items?.() ?? Response.json({ items: matches(url.searchParams.get('type') === 'file' ? [TERMS] : [CAMPAIGN]) });
            case '/rest/folder/getItems/9':
                return items?.() ?? Response.json({ items: url.searchParams.get('type') === 'page' ? matches([PARTNER_HOME]) : [] });
            case '/rest/folder/getFolders/7':
                return Response.json({ folders: matches([NEWS]), numItems: 1, hasMoreItems: false });
            case '/rest/folder/getTemplates/12':
                return Response.json({ templates: [{ id: 21, name: 'Topic page' }] });
            case '/rest/node/3/languages':
                return Response.json({ items: [{ id: 1, code: 'de', name: 'Deutsch' }, { id: 2, code: 'en', name: 'English' }] });
            case '/rest/group':
                return Response.json({ items: url.searchParams.get('permitted') === 'userassignment' ? [CHIEF_EDITORS, EDITORS] : [] });
            case '/rest/user':
                return Response.json({ items: [SOPHIE, MAX] });
            default:
                return new Response(null, { status: 404 });
        }
    });

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
}

function renderField(types: CmsReferenceType[], disabled = false) {
    const onChange = vi.fn();
    const Wrapper = createWrapper(new QueryClient({ defaultOptions: { queries: { retry: false } } }));

    render(
        <>
            <span id="field-label">Target</span>
            <CmsReferenceField sessionId="s-1" types={types} onChange={onChange} labelledBy="field-label" disabled={disabled} />
        </>,
        { wrapper: Wrapper },
    );

    return onChange;
}

// The `getItems` requests made, as their object type.
function searchedTypes(fetchMock: ReturnType<typeof stubBackend>): string[] {
    return fetchMock.mock.calls
        .map(([input]) => new URL(String(input), 'http://app.test'))
        .filter(({ pathname }) => pathname.startsWith('/rest/folder/getItems/'))
        .map((url) => url.searchParams.get('type') ?? '');
}

describe('CmsReferenceField', () => {
    beforeEach(() => {
        useRecentFoldersStore.setState({ recent: [] });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('lists the listed types of the session\'s node, and answers with the picked object and its node', async () => {
        const user = userEvent.setup();
        const fetchMock = stubBackend();
        const onChange = renderField(['page', 'file']);

        expect(screen.getByRole('group', { name: 'Target' })).toBeInTheDocument();
        expect(await screen.findByRole('radio', { name: /Campaign launch/ })).toBeInTheDocument();
        expect(await screen.findByRole('radio', { name: /terms\.pdf/ })).toBeInTheDocument();
        expect(new Set(searchedTypes(fetchMock))).toEqual(new Set(['page', 'file']));
        expect(screen.queryByRole('radio', { name: /Partner home/ })).not.toBeInTheDocument();

        await user.click(screen.getByRole('radio', { name: /terms\.pdf/ }));

        expect(onChange).toHaveBeenLastCalledWith({ type: 'file', id: '913', node_id: 3, label: 'terms.pdf', path: '/Website/Downloads/' });
        expect(screen.getByRole('radio', { name: /terms\.pdf/ })).toBeChecked();
    });

    it('searches the typed text', async () => {
        const user = userEvent.setup();

        stubBackend();
        renderField(['page', 'file']);
        await screen.findByRole('radio', { name: /terms\.pdf/ });

        await user.type(screen.getByRole('searchbox', { name: 'Search CMS objects' }), 'camp');

        // Once the search has answered, the list holds only what matches (while it runs, the list is hidden).
        await waitFor(() => {
            expect(screen.queryByRole('radio', { name: /terms\.pdf/ })).not.toBeInTheDocument();
            expect(screen.getByRole('radio', { name: /Campaign launch/ })).toBeInTheDocument();
        });
    });

    it('searches every node where the session works in none', async () => {
        stubBackend({});
        renderField(['page']);

        expect(await screen.findByRole('radio', { name: /Campaign launch/ })).toBeInTheDocument();
        expect(await screen.findByRole('radio', { name: /Partner home/ })).toBeInTheDocument();
    });

    it('takes a folder from the advanced folder search', async () => {
        const user = userEvent.setup();

        stubBackend();

        const onChange = renderField(['folder']);

        await user.click(screen.getByRole('button', { name: 'Search all folders' }));

        const dialog = screen.getByRole('dialog', { name: 'Choose a folder' });

        await user.click(await within(dialog).findByRole('option', { name: 'News' }));
        await user.click(within(dialog).getByRole('button', { name: 'Use folder' }));

        expect(onChange).toHaveBeenLastCalledWith({ type: 'folder', id: '11', node_id: 3, label: 'News', path: '/Website/News/' });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(screen.getByRole('radio', { name: /News/ })).toBeChecked();
    });

    it('offers nodes, templates and languages each in a tab, and answers each in its shape', async () => {
        const user = userEvent.setup();

        stubBackend();

        const onChange = renderField(['node', 'template', 'language']);

        expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Node', 'Template', 'Language']);

        await user.click(await screen.findByRole('radio', { name: 'Website' }));

        expect(onChange).toHaveBeenLastCalledWith({ type: 'node', id: '3', node_id: 3, label: 'Website' });

        // The session's folder, 12, has the templates.
        await user.click(screen.getByRole('tab', { name: 'Template' }));
        await user.click(await screen.findByRole('radio', { name: 'Topic page' }));

        expect(onChange).toHaveBeenLastCalledWith({ type: 'template', id: '21', node_id: 3, label: 'Topic page' });

        await user.click(screen.getByRole('tab', { name: 'Language' }));
        await user.click(await screen.findByRole('radio', { name: /Deutsch/ }));

        expect(onChange).toHaveBeenLastCalledWith({ type: 'language', id: 'de', label: 'Deutsch' });
    });

    it('offers the groups the user may add users to, narrowed by the search, and answers with the group without a node', async () => {
        const user = userEvent.setup();
        const fetchMock = stubBackend();
        const onChange = renderField(['group']);

        expect(await screen.findByRole('radio', { name: /Chief Content Creator/ })).toBeInTheDocument();
        expect(screen.getByRole('radio', { name: /Editors/ })).toBeInTheDocument();
        expect(screen.getByText('Edits pages')).toBeInTheDocument();

        await user.type(screen.getByRole('searchbox', { name: 'Search groups' }), 'chief');

        expect(screen.queryByRole('radio', { name: /^Editors/ })).not.toBeInTheDocument();

        await user.click(screen.getByRole('radio', { name: /Chief Content Creator/ }));

        expect(onChange).toHaveBeenLastCalledWith({ type: 'group', id: '31', label: 'Chief Content Creator' });
        // Neither the CMS objects nor the users are read for a group.
        expect(searchedTypes(fetchMock)).toEqual([]);
        expect(fetchMock.mock.calls.some(([input]) => new URL(String(input), 'http://app.test').pathname === '/rest/user')).toBe(false);
    });

    it('offers the users in a tab beside the groups, found by name or login, and answers with the user', async () => {
        const user = userEvent.setup();

        stubBackend();

        const onChange = renderField(['group', 'user']);

        expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Group', 'User']);

        await user.click(screen.getByRole('tab', { name: 'User' }));
        await user.type(screen.getByRole('searchbox', { name: 'Search users' }), 's.kai');
        await user.click(await screen.findByRole('radio', { name: /Sophie Kaiser/ }));

        expect(screen.queryByRole('radio', { name: /Max Huber/ })).not.toBeInTheDocument();
        expect(onChange).toHaveBeenLastCalledWith({ type: 'user', id: '1342', label: 'Sophie Kaiser' });
    });

    it('says when the groups could not be loaded', async () => {
        const fetchMock = stubBackend();
        const answer = fetchMock.getMockImplementation()!;

        // Without the permission to list groups.
        fetchMock.mockImplementation(async (input, init) => (new URL(String(input), 'http://app.test').pathname === '/rest/group'
            ? new Response(null, { status: 403 })
            : answer(input, init)));
        renderField(['group']);

        expect(await screen.findByText('This list could not be loaded.')).toBeInTheDocument();
    });

    it('says why there are no templates where the session works in no node', async () => {
        stubBackend({});
        renderField(['template']);

        expect(await screen.findByText('This session works in no CMS node, so there is nothing to choose from here.')).toHaveAttribute('role', 'status');
    });

    it('says when nothing was found, and when the list could not be loaded', async () => {
        const user = userEvent.setup();

        stubBackend();
        renderField(['page']);
        await screen.findByRole('radio', { name: /Campaign launch/ });
        await user.type(screen.getByRole('searchbox', { name: 'Search CMS objects' }), 'nothing');

        expect(await screen.findByText('Nothing found.')).toHaveAttribute('role', 'status');

        vi.unstubAllGlobals();
        stubBackend(undefined, () => new Response(null, { status: 500 }));
        renderField(['file']);

        expect(await screen.findByText('This list could not be loaded.')).toBeInTheDocument();
    });

    it('takes no choice while disabled: search, list and folder search', async () => {
        stubBackend();
        renderField(['page', 'folder'], true);

        expect(await screen.findByRole('radio', { name: /Campaign launch/ })).toHaveAttribute('aria-disabled', 'true');
        expect(screen.getByRole('searchbox', { name: 'Search CMS objects' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Search all folders' })).toBeDisabled();
    });
});
