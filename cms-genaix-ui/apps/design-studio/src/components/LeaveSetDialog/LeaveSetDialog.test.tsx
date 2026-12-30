import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { UiProvider } from '@shared/components/ui/provider';

import i18n from '@/i18n';

import { LeaveSetDialog } from './LeaveSetDialog';

function renderDialog({ isOpen = true, isSending = false, canSave = true } = {}) {
    const handlers = { onSave: vi.fn(), onDiscard: vi.fn(), onCancel: vi.fn() };

    render(<LeaveSetDialog isOpen={isOpen} isSending={isSending} canSave={canSave} {...handlers} />, { wrapper: UiProvider });

    return handlers;
}

describe('LeaveSetDialog', () => {
    beforeEach(async () => {
        await i18n.changeLanguage('en');
    });

    it('is closed unless leaving is held up', () => {
        renderDialog({ isOpen: false });

        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('offers to discard unsaved changes, to stay, or to save them', async () => {
        const user = userEvent.setup();
        const { onSave, onDiscard, onCancel } = renderDialog();
        const dialog = await screen.findByRole('dialog', { name: 'Unsaved changes' });

        expect(within(dialog).getByText('Your changes to the tag types are not saved yet.')).toBeInTheDocument();
        expect(within(dialog).getAllByRole('button').map((button) => button.textContent)).toEqual(['Discard changes', 'Cancel', 'Save']);

        await user.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
        await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        await user.click(within(dialog).getByRole('button', { name: 'Save' }));

        expect(onDiscard).toHaveBeenCalledOnce();
        expect(onCancel).toHaveBeenCalledOnce();
        expect(onSave).toHaveBeenCalledOnce();
    });

    it('stays on Esc', async () => {
        const user = userEvent.setup();
        const { onCancel, onDiscard } = renderDialog();

        await screen.findByRole('dialog', { name: 'Unsaved changes' });
        await user.keyboard('{Escape}');

        expect(onCancel).toHaveBeenCalledOnce();
        expect(onDiscard).not.toHaveBeenCalled();
    });

    it('offers no save while an earlier save still runs, and says when it can', async () => {
        renderDialog({ canSave: false });
        const dialog = await screen.findByRole('dialog', { name: 'Unsaved changes' });

        expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
        expect(within(dialog).getByText('Your changes to the tag types are not saved yet. You can save them once GenAIx has built the last save.')).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Discard changes' })).toBeEnabled();
    });

    it('waits while the Studio still sends, and only lets the user stay', async () => {
        const user = userEvent.setup();
        const { onCancel } = renderDialog({ isSending: true });
        const dialog = await screen.findByRole('dialog', { name: 'Still sending' });

        expect(within(dialog).getByText(/^The Studio is still sending your changes\. Once everything is sent, you move on;/)).toBeInTheDocument();
        expect(within(dialog).queryByRole('button', { name: 'Discard changes' })).not.toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Sending …' })).toBeDisabled();

        await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

        expect(onCancel).toHaveBeenCalledOnce();
    });

    it('speaks German', async () => {
        await i18n.changeLanguage('de');
        renderDialog();
        const dialog = await screen.findByRole('dialog', { name: 'Ungespeicherte Änderungen' });

        expect(within(dialog).getAllByRole('button').map((button) => button.textContent)).toEqual(['Änderungen verwerfen', 'Abbrechen', 'Speichern']);
    });
});
