import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { Label } from './label';
import { UiProvider } from './provider';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

import '@shared/i18n';

const items = { home: 'Home', news: 'News', contact: 'Contact' };

function PageSelect() {
    return (
        <>
            <Label htmlFor="page">Page</Label>
            <Select items={items}>
                <SelectTrigger id="page">
                    <SelectValue placeholder="Choose a page" />
                </SelectTrigger>
                <SelectContent>
                    {Object.entries(items).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                            {label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </>
    );
}

describe('Select', () => {
    it('is named by its label and shows the placeholder', () => {
        render(<PageSelect />, { wrapper: UiProvider });

        expect(screen.getByRole('combobox', { name: 'Page' })).toHaveTextContent('Choose a page');
    });

    it('opens with ArrowDown and selects an option with the keyboard', async () => {
        const user = userEvent.setup();

        render(<PageSelect />, { wrapper: UiProvider });

        const trigger = screen.getByRole('combobox', { name: 'Page' });

        await user.tab();
        expect(trigger).toHaveFocus();

        await user.keyboard('{ArrowDown}');
        expect(await screen.findByRole('listbox')).toBeInTheDocument();

        // Which option is highlighted first is up to Base UI; walk down to "News".
        const news = screen.getByRole('option', { name: 'News' });
        for (let step = 0; step < Object.keys(items).length && document.activeElement !== news; step++) {
            await user.keyboard('{ArrowDown}');
        }
        expect(news).toHaveFocus();

        await user.keyboard('{Enter}');

        expect(trigger).toHaveTextContent('News');
        await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
        expect(trigger).toHaveFocus();
    });

    it('is a compact choice in a line of text with size compact, opening like the default one', async () => {
        const user = userEvent.setup();

        render(
            <Select items={items} defaultValue="news">
                <SelectTrigger aria-label="Page" size="compact">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {Object.entries(items).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                </SelectContent>
            </Select>,
            { wrapper: UiProvider },
        );

        const trigger = screen.getByRole('combobox', { name: 'Page' });

        expect(trigger).toHaveAttribute('data-size', 'compact');
        expect(trigger).toHaveTextContent('News');
        expect(trigger).not.toHaveClass('border');

        await user.click(trigger);
        await user.click(await screen.findByRole('option', { name: 'Contact' }));
        expect(trigger).toHaveTextContent('Contact');
    });

    it('has no size attribute by default', () => {
        render(<PageSelect />, { wrapper: UiProvider });

        expect(screen.getByRole('combobox', { name: 'Page' })).not.toHaveAttribute('data-size');
    });

    it('is as wide as its container with fullWidth', () => {
        render(
            <Select items={{ news: 'News' }} defaultValue="news">
                <SelectTrigger aria-label="Page" fullWidth>
                    <SelectValue />
                </SelectTrigger>
            </Select>,
            { wrapper: UiProvider },
        );

        expect(screen.getByRole('combobox', { name: 'Page' })).toHaveAttribute('data-width', 'full');
    });

    it('closes with Escape and returns focus to the trigger', async () => {
        const user = userEvent.setup();

        render(<PageSelect />, { wrapper: UiProvider });

        const trigger = screen.getByRole('combobox', { name: 'Page' });

        await user.tab();
        await user.keyboard('{ArrowDown}');
        expect(await screen.findByRole('listbox')).toBeInTheDocument();

        await user.keyboard('{Escape}');

        await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
        expect(trigger).toHaveFocus();
    });
});
