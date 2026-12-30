import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { UiProvider } from '@shared/components/ui/provider';
import type { Check } from '@shared/services/apiService/genaix/types';

import i18n from '@/i18n';

import { CheckResultDialog } from './CheckResultDialog';

const warning: Check = { id: 'design_create/chk-accessibility', label: 'Accessibility', severity: 'warn', blocking: false, message: 'Contrast undecided on rg-hero', source: { type: 'gate' } };
const blocking: Check = { id: 'design_create/chk-tag_types', label: 'Tag types', severity: 'fail', blocking: true, message: 'Template home is missing', source: { type: 'gate' } };

function renderDialog(checks: Check[], acknowledgeable: string[], isPending = false) {
    const onAcknowledge = vi.fn();
    const onClose = vi.fn();

    render(<CheckResultDialog checks={checks} acknowledgeable={acknowledgeable} isPending={isPending} onAcknowledge={onAcknowledge} onClose={onClose} />, { wrapper: UiProvider });

    return { onAcknowledge, onClose };
}

describe('CheckResultDialog', () => {
    beforeEach(async () => {
        await i18n.changeLanguage('en');
    });

    it('is closed without failing checks', () => {
        renderDialog([], []);

        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('lists the blocking checks first and offers no acknowledgement while one is left', async () => {
        const { onClose } = renderDialog([warning, blocking], [warning.id]);
        const dialog = await screen.findByRole('dialog', { name: 'Check not passed' });

        expect(within(dialog).getByText('Blocking findings must be fixed before the set can be published; they cannot be acknowledged.')).toBeInTheDocument();
        expect(within(dialog).getAllByRole('listitem').map((row) => row.textContent)).toEqual(['BlockingTag typesTemplate home is missing', 'WarningAccessibilityContrast undecided on rg-hero']);
        expect(within(dialog).queryByRole('button', { name: 'Acknowledge warnings' })).not.toBeInTheDocument();

        await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
        expect(onClose).toHaveBeenCalled();
    });

    it('offers to acknowledge when only warnings are left, or to cancel', async () => {
        const { onAcknowledge, onClose } = renderDialog([warning], [warning.id]);
        const dialog = await screen.findByRole('dialog', { name: 'Check not passed' });

        expect(within(dialog).getByText('Only warnings are left. Acknowledge them to pass the check.')).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: 'Acknowledge warnings' }));
        expect(onAcknowledge).toHaveBeenCalledTimes(1);

        await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        expect(onClose).toHaveBeenCalled();
    });

    it('cannot acknowledge twice while the check runs', async () => {
        renderDialog([warning], [warning.id], true);

        const button = within(await screen.findByRole('dialog')).getByRole('button', { name: 'Acknowledge warnings' });

        expect(button).toBeDisabled();
        expect(button).toHaveAttribute('aria-busy', 'true');
    });

    it('speaks German', async () => {
        await i18n.changeLanguage('de');
        renderDialog([blocking], []);

        const dialog = await screen.findByRole('dialog', { name: 'Prüfung nicht bestanden' });

        expect(within(dialog).getByText('Blockierend')).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Schließen' })).toBeInTheDocument();
    });
});
