import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { UiProvider } from '@shared/components/ui/provider';

import i18n from '@/i18n';

import { TemplateCard } from './TemplateCard';


const now = new Date('2026-12-14T12:00:00Z');
const twoHoursAgo = new Date('2026-12-14T10:00:00Z');

describe('TemplateCard', () => {
    afterEach(async () => {
        await i18n.changeLanguage('en');
    });

    it('shows the name, the status and when the set last changed', () => {
        render(<TemplateCard name="umdasch-2026-11" status="verified" pageCount={3} updatedAt={twoHoursAgo} now={now} onDelete={() => {}} />, { wrapper: UiProvider });

        const card = screen.getByRole('article', { name: 'umdasch-2026-11' });

        expect(within(card).getByRole('heading', { level: 2, name: 'umdasch-2026-11' })).toBeInTheDocument();
        expect(within(card).getByText('Verified')).toHaveAttribute('data-tone', 'default');
        expect(within(card).getByText('2 hr. ago')).toBeInTheDocument();
    });

    it.each([
        [1, '1 page'],
        [3, '3 pages'],
        [0, '0 pages'],
    ])('shows %i page files as "%s", before the time', (pageCount, text) => {
        render(<TemplateCard name="Shop" status="draft" pageCount={pageCount} updatedAt={twoHoursAgo} now={now} onDelete={() => {}} />, { wrapper: UiProvider });

        expect(screen.getByText(text)).toBeInTheDocument();
        expect(screen.getByText(text).parentElement).toHaveTextContent(`${text} · 2 hr. ago`);
    });

    it.each([
        ['draft', 'Draft', 'default'],
        ['verified', 'Verified', 'default'],
        ['approved', 'Approved', 'success'],
        ['promoted', 'Live', 'success'],
    ] as const)('shows the revision status %s as "%s", coloured %s', (status, text, tone) => {
        render(<TemplateCard name="Shop" status={status} pageCount={3} updatedAt={twoHoursAgo} now={now} onDelete={() => {}} />, { wrapper: UiProvider });

        expect(screen.getByText(text)).toHaveAttribute('data-tone', tone);
    });

    it('asks to delete the set with a button named after it', async () => {
        const user = userEvent.setup();
        const onDelete = vi.fn();

        render(<TemplateCard name="Shop" status="draft" pageCount={3} updatedAt={twoHoursAgo} now={now} onDelete={onDelete} />, { wrapper: UiProvider });

        await user.click(screen.getByRole('button', { name: 'Delete set “Shop”' }));

        expect(onDelete).toHaveBeenCalledTimes(1);
    });

    it('speaks German', async () => {
        await i18n.changeLanguage('de');
        render(<TemplateCard name="Shop" status="approved" pageCount={3} updatedAt={twoHoursAgo} now={now} onDelete={() => {}} />, { wrapper: UiProvider });

        expect(screen.getByText('Freigegeben')).toBeInTheDocument();
        expect(screen.getByText('vor 2 Std.')).toBeInTheDocument();
        expect(screen.getByText('3 Seiten')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Set „Shop“ löschen' })).toBeInTheDocument();
    });
});
