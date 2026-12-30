import { QueryClient } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import i18n from '@/i18n';
import { renderRoute } from '@/test/renderWithRouter';

/** A CMS whose only template set is that of the branch `12` (no page files); every other branch directory has no design.json. */
function stubCms() {
    const at = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);

        if (url === '/rest/devtools/packages/design-studio/files-private/branches/12/design/design.json') {
            return Response.json({
                set_id: '12',
                name: 'stadtwerke-relaunch',
                status: 'decomposed',
                variant: 'imported',
                branch_id: 12,
                node_id: 41,
                current_revision: 'r0002-7f3a',
                revisions: [
                    { id: 'r0001-4c2d', previous: null, label: 'Imported site.zip', by: 'ui', at },
                    { id: 'r0002-7f3a', previous: 'r0001-4c2d', label: 'Decomposed', by: 'genaix', at },
                ],
            });
        }

        return Response.json({}, { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
}

// jsdom has no ResizeObserver; the panel measures the body it sits in and itself with one.
class ResizeObserverStub {
    observe() {}

    disconnect() {}
}

function renderSetPage(setId: string) {
    return renderRoute(`/sets/${setId}`, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) });
}

describe('SetPage', () => {
    beforeEach(() => {
        vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    });

    afterEach(async () => {
        vi.unstubAllGlobals();
        await i18n.changeLanguage('en');
    });

    it('shows the set right below the Studio\'s topbar, without a bar of its own, as an area named after it', async () => {
        stubCms();
        renderSetPage('12');

        const main = await screen.findByRole('main', { name: 'stadtwerke-relaunch' });

        expect(screen.getByRole('banner')).toContainElement(screen.getByRole('link', { name: 'Gentics Design Studio' }));
        expect(main.parentElement?.children).toHaveLength(1);
        expect(screen.queryByText('stadtwerke-relaunch')).not.toBeInTheDocument();
        expect(screen.queryByText(/^Version 2/)).not.toBeInTheDocument();
        // The panel's button is a phone's.
        expect(screen.queryByRole('button', { name: 'Show the panel' })).not.toBeInTheDocument();
    });

    it('shows the templates of the set\'s current revision on the canvas', async () => {
        const fetchMock = stubCms();

        renderSetPage('12');

        // This CMS has no pages for the revision.
        expect(await within(await screen.findByRole('main')).findByText('This version has no templates yet.')).toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledWith(
            `/rest/devtools/packages/design-studio/files-private?path=${encodeURIComponent('branches/12/design/revisions/r0002-7f3a/variants/imported/pages')}`,
            expect.anything(),
        );
    });

    it('shows the panel beside the canvas, resizable at its edge', async () => {
        stubCms();
        renderSetPage('12');

        const panel = await within(await screen.findByRole('main')).findByRole('complementary', { name: 'Panel' });

        // Its title: the templates the canvas shows, with their number.
        expect(await within(panel).findByRole('heading', { level: 2, name: /^Templates/ })).toHaveTextContent(/^Templates\d+$/);
        expect(within(panel).getByRole('separator', { name: 'Resize the panel (drag or arrow keys)' })).toBeInTheDocument();
    });

    it('on a phone shows the panel instead of the canvas with the canvas\'s panel button, and hides it with its own', async () => {
        const user = userEvent.setup();

        vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 640px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
        stubCms();
        renderSetPage('12');

        const main = await screen.findByRole('main');
        const panel = await within(main).findByRole('complementary', { name: 'Panel' });

        // Which one shows is the CSS's (SetPage.module.css, `data-panel`); jsdom applies no media query.
        expect(within(panel).queryByRole('separator')).not.toBeInTheDocument();
        expect(main).toHaveAttribute('data-panel', 'hidden');

        await user.click(screen.getByRole('button', { name: 'Show the panel', hidden: true }));
        expect(main).toHaveAttribute('data-panel', 'shown');

        await user.click(screen.getByRole('button', { name: 'Hide the panel', hidden: true }));
        expect(main).toHaveAttribute('data-panel', 'hidden');
    });

    it('says when there is no such set, with a link back to all sets', async () => {
        const user = userEvent.setup();

        stubCms();
        const { router } = renderSetPage('99');

        expect(await screen.findByText('This template set does not exist.')).toBeInTheDocument();
        expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();

        await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'Back to all template sets' }));

        expect(router.state.location.pathname).toBe('/');
    });
});
