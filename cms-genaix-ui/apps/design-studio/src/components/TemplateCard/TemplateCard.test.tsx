import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import i18n from '@/i18n';
import { renderWithRouter } from '@/test/renderWithRouter';

import { TemplateCard } from './TemplateCard';

// The card links to its set, so it renders in a router, which renders asynchronously: the card is awaited first.
async function renderCard(card: ReactElement) {
    const result = renderWithRouter(card);

    await screen.findByRole('article');

    return result;
}

const now = new Date('2026-12-14T12:00:00Z');
const twoHoursAgo = new Date('2026-12-14T10:00:00Z');

describe('TemplateCard', () => {
    afterEach(async () => {
        await i18n.changeLanguage('en');
    });

    it('shows the name, the status and when the set last changed', async () => {
        await renderCard(<TemplateCard id="12" name="umdasch-2026-11" status="reviewed" pageCount={3} updatedAt={twoHoursAgo} now={now} onDelete={() => {}} />);

        const card = screen.getByRole('article', { name: 'umdasch-2026-11' });

        expect(within(card).getByRole('heading', { level: 2, name: 'umdasch-2026-11' })).toBeInTheDocument();
        expect(within(card).getByText('Reviewed')).toHaveAttribute('data-tone', 'default');
        expect(within(card).getByText('2 hr. ago')).toBeInTheDocument();
    });

    it.each([
        [1, '1 page'],
        [3, '3 pages'],
        [0, '0 pages'],
    ])('shows %i page files as "%s", before the time', async (pageCount, text) => {
        await renderCard(<TemplateCard id="12" name="Shop" status="draft" pageCount={pageCount} updatedAt={twoHoursAgo} now={now} onDelete={() => {}} />);

        expect(screen.getByText(text)).toBeInTheDocument();
        expect(screen.getByText(text).parentElement).toHaveTextContent(`${text} · 2 hr. ago`);
    });

    it.each([
        ['draft', 'Draft', 'default'],
        ['in_review', 'In review', 'default'],
        ['reviewed', 'Reviewed', 'default'],
        ['decomposed', 'Decomposed', 'default'],
        ['published', 'Live', 'success'],
    ] as const)('shows the status %s as "%s", coloured %s', async (status, text, tone) => {
        await renderCard(<TemplateCard id="12" name="Shop" status={status} pageCount={3} updatedAt={twoHoursAgo} now={now} onDelete={() => {}} />);

        expect(screen.getByText(text)).toHaveAttribute('data-tone', tone);
    });

    it('asks to delete the set with a button named after it', async () => {
        const user = userEvent.setup();
        const onDelete = vi.fn();

        await renderCard(<TemplateCard id="12" name="Shop" status="draft" pageCount={3} updatedAt={twoHoursAgo} now={now} onDelete={onDelete} />);

        await user.click(screen.getByRole('button', { name: 'Delete set “Shop”' }));

        expect(onDelete).toHaveBeenCalledTimes(1);
    });

    it('is busy and takes no clicks or focus while it is being deleted, covered by the loading skeleton', async () => {
        const { unmount } = await renderCard(<TemplateCard id="12" name="Shop" status="draft" pageCount={3} updatedAt={twoHoursAgo} now={now} onDelete={() => {}} />);

        expect(screen.getByRole('article', { name: 'Shop' })).not.toHaveAttribute('aria-busy');
        expect(screen.getByRole('article', { name: 'Shop' })).not.toHaveAttribute('inert');
        unmount();

        await renderCard(<TemplateCard id="12" name="Shop" status="draft" pageCount={3} updatedAt={twoHoursAgo} now={now} onDelete={() => {}} isDeleting />);

        const card = screen.getByRole('article', { name: 'Shop' });

        expect(card).toHaveAttribute('aria-busy', 'true');
        expect(card).toHaveAttribute('data-deleting');
        expect(card).toHaveAttribute('inert');
    });

    it('opens the set from its name', async () => {
        const user = userEvent.setup();
        const { router } = await renderCard(<TemplateCard id="12" name="Shop" status="draft" pageCount={3} updatedAt={twoHoursAgo} now={now} onDelete={() => {}} />);

        const open = screen.getByRole('link', { name: 'Shop' });

        expect(open).toHaveAttribute('href', '/sets/12');

        await user.click(open);

        expect(router.state.location.pathname).toBe('/sets/12');
    });

    it('speaks German', async () => {
        await i18n.changeLanguage('de');
        await renderCard(<TemplateCard id="12" name="Shop" status="reviewed" pageCount={3} updatedAt={twoHoursAgo} now={now} onDelete={() => {}} />);

        expect(screen.getByText('Geprüft')).toBeInTheDocument();
        expect(screen.getByText('vor 2 Std.')).toBeInTheDocument();
        expect(screen.getByText('3 Seiten')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Set „Shop“ löschen' })).toBeInTheDocument();
    });
});
