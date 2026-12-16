import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { UiProvider } from '@shared/components/ui/provider';

import i18n from '@/i18n';

import { SetTopbar } from './SetTopbar';

const now = new Date('2026-12-14T12:00:00Z');
const twoHoursAgo = new Date('2026-12-14T10:00:00Z');

describe('SetTopbar', () => {
    afterEach(async () => {
        await i18n.changeLanguage('en');
    });

    it('shows the set\'s name and the version of its current revision with when it was written', () => {
        render(<SetTopbar name="stadtwerke-relaunch" revision={2} updatedAt={twoHoursAgo} now={now} />, { wrapper: UiProvider });

        expect(screen.getByRole('heading', { level: 1, name: 'stadtwerke-relaunch' })).toBeInTheDocument();
        expect(screen.getByText('Version 2 · 2 hr. ago')).toBeInTheDocument();
        expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    });

    it('shows no version for a set without a revision', () => {
        render(<SetTopbar name="Nordlicht" revision={null} updatedAt={twoHoursAgo} now={now} />, { wrapper: UiProvider });

        expect(screen.getByRole('heading', { level: 1, name: 'Nordlicht' })).toBeInTheDocument();
        expect(screen.queryByText(/^Version/)).not.toBeInTheDocument();
    });

    it('shows "Unsaved changes" instead of the version while there are some', () => {
        render(<SetTopbar name="stadtwerke-relaunch" revision={2} updatedAt={twoHoursAgo} hasUnsavedChanges now={now} />, { wrapper: UiProvider });

        expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
        expect(screen.queryByText(/^Version/)).not.toBeInTheDocument();
    });

    it('shows neither name nor save state while the set loads', () => {
        render(<SetTopbar />, { wrapper: UiProvider });

        expect(screen.queryByRole('heading')).not.toBeInTheDocument();
        expect(screen.queryByText(/^Version/)).not.toBeInTheDocument();
    });

    it('has a panel button only when it is given one, for a phone: show or hide the panel', async () => {
        const user = userEvent.setup();
        let isPanelShown = false;
        const onTogglePanel = () => {
            isPanelShown = !isPanelShown;
        };
        const { unmount } = render(<SetTopbar name="stadtwerke-relaunch" />, { wrapper: UiProvider });

        expect(screen.queryByRole('button', { name: /panel$/, hidden: true })).not.toBeInTheDocument();
        unmount();

        // On a phone only (SetTopbar.module.css, `.phone`); jsdom applies no media query, so it is hidden here.
        const shown = render(<SetTopbar name="stadtwerke-relaunch" isPanelShown={false} onTogglePanel={onTogglePanel} />, { wrapper: UiProvider });

        await user.click(screen.getByRole('button', { name: 'Show the panel', hidden: true }));
        expect(isPanelShown).toBe(true);
        shown.unmount();

        render(<SetTopbar name="stadtwerke-relaunch" isPanelShown onTogglePanel={onTogglePanel} />, { wrapper: UiProvider });

        await user.click(screen.getByRole('button', { name: 'Hide the panel', hidden: true }));
        expect(isPanelShown).toBe(false);
    });

    it('speaks German', async () => {
        await i18n.changeLanguage('de');
        render(<SetTopbar name="shop" revision={1} updatedAt={twoHoursAgo} now={now} onTogglePanel={() => {}} />, { wrapper: UiProvider });

        expect(screen.getByText('Version 1 · vor 2 Std.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Bereich einblenden', hidden: true })).toBeInTheDocument();
    });
});
