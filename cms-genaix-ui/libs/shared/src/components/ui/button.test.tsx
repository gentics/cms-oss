import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Button } from './button';
import { UiProvider } from './provider';

import '@shared/i18n';

describe('Button', () => {
    it('is reached with Tab and activated with Enter and Space', async () => {
        const user = userEvent.setup();
        const onClick = vi.fn();

        render(<Button onClick={onClick}>Save</Button>, { wrapper: UiProvider });

        await user.tab();
        expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();

        await user.keyboard('{Enter}');
        await user.keyboard(' ');

        expect(onClick).toHaveBeenCalledTimes(2);
    });

    it('cannot be activated while disabled', async () => {
        const user = userEvent.setup();
        const onClick = vi.fn();

        render(
            <Button disabled onClick={onClick}>
                Save
            </Button>,
            { wrapper: UiProvider },
        );

        await user.click(screen.getByRole('button', { name: 'Save' }));
        await user.tab();

        expect(onClick).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Save' })).not.toHaveFocus();
    });

    it('marks its variant for styling and tests', () => {
        render(<Button variant="primary">Publish</Button>, { wrapper: UiProvider });

        expect(screen.getByRole('button', { name: 'Publish' })).toHaveAttribute('data-variant', 'primary');
    });

    it('has a ghost-danger variant for deleting in a list row', () => {
        render(<Button variant="ghost-danger" size="icon" aria-label="Delete" />, { wrapper: UiProvider });

        expect(screen.getByRole('button', { name: 'Delete' })).toHaveAttribute('data-variant', 'ghost-danger');
    });

    it('renders a link in its look, which stays a link', () => {
        render(
            <Button variant="ghost" nativeButton={false} role={undefined} render={<a href="/" />}>
                Home
            </Button>,
            { wrapper: UiProvider },
        );

        expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('data-variant', 'ghost');
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });

    it('has a brand size for the logo and name in the topbar', () => {
        render(<Button variant="ghost" size="brand">Gentics Workspace</Button>, { wrapper: UiProvider });

        expect(screen.getByRole('button', { name: 'Gentics Workspace' })).toHaveAttribute('data-size', 'brand');
    });

    it('has a tile variant that starts something new in a grid of cards', async () => {
        const user = userEvent.setup();
        const onClick = vi.fn();

        render(<Button variant="tile" onClick={onClick}>New template set</Button>, { wrapper: UiProvider });

        const button = screen.getByRole('button', { name: 'New template set' });

        expect(button).toHaveAttribute('data-variant', 'tile');

        await user.click(button);

        expect(onClick).toHaveBeenCalledTimes(1);
    });

    it('has a quiet variant in a text size, as meta text that opens more', () => {
        render(<Button variant="quiet" size="text" aria-expanded={false}>Sources</Button>, { wrapper: UiProvider });

        const button = screen.getByRole('button', { name: 'Sources' });

        expect(button).toHaveAttribute('data-variant', 'quiet');
        expect(button).toHaveAttribute('data-size', 'text');
    });

    it('has an outline variant for a toggle beside a setting, pressed or not', () => {
        render(
            <>
                <Button variant="outline" aria-pressed={false}>Link all</Button>
                <Button variant="outline" aria-pressed>Linked</Button>
            </>,
            { wrapper: UiProvider },
        );

        expect(screen.getByRole('button', { name: 'Link all' })).toHaveAttribute('data-variant', 'outline');
        expect(screen.getByRole('button', { name: 'Link all' })).toHaveAttribute('aria-pressed', 'false');
        expect(screen.getByRole('button', { name: 'Linked' })).toHaveAttribute('aria-pressed', 'true');
    });

    it('has segments for a switch, the pressed one marked, and a full-width button', () => {
        render(
            <>
                <div role="group" aria-label="Type">
                    <Button variant="segment" size="segment" aria-pressed>Content</Button>
                    <Button variant="segment" size="segment" aria-pressed={false}>Layout only</Button>
                </div>
                <Button variant="primary" fullWidth>Confirm</Button>
            </>,
            { wrapper: UiProvider },
        );

        expect(screen.getByRole('button', { name: 'Content' })).toHaveAttribute('data-variant', 'segment');
        expect(screen.getByRole('button', { name: 'Content' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: 'Layout only' })).toHaveAttribute('aria-pressed', 'false');
        expect(screen.getByRole('button', { name: 'Confirm' })).toHaveAttribute('data-width', 'full');
        expect(screen.getByRole('button', { name: 'Content' })).not.toHaveAttribute('data-width');
    });

    it('has a disclosure variant for a heading that folds its content', () => {
        render(<Button variant="disclosure" aria-expanded>Waiting for your approval</Button>, { wrapper: UiProvider });

        const button = screen.getByRole('button', { name: 'Waiting for your approval' });

        expect(button).toHaveAttribute('data-variant', 'disclosure');
        expect(button).toHaveAttribute('aria-expanded', 'true');
    });

    it('has a row variant and size for a list in a panel', () => {
        render(<Button variant="row" size="row" aria-expanded>Tag type 1</Button>, { wrapper: UiProvider });

        const button = screen.getByRole('button', { name: 'Tag type 1' });

        expect(button).toHaveAttribute('data-variant', 'row');
        expect(button).toHaveAttribute('data-size', 'row');
        expect(button).toHaveClass('w-full', 'justify-start', 'min-h-36');
    });

    it('has a mini icon size for chips and passages', () => {
        render(<Button variant="ghost" size="icon-xs" aria-label="Remove">×</Button>, { wrapper: UiProvider });

        expect(screen.getByRole('button', { name: 'Remove' })).toHaveAttribute('data-size', 'icon-xs');
    });

    it('has a large round icon size for the main voice action', () => {
        render(<Button variant="primary" size="icon-xl" aria-label="Tap to speak">●</Button>, { wrapper: UiProvider });

        expect(screen.getByRole('button', { name: 'Tap to speak' })).toHaveAttribute('data-size', 'icon-xl');
    });

    it('is a toggle with aria-pressed', () => {
        render(<Button variant="ghost" aria-pressed>Verbatim</Button>, { wrapper: UiProvider });

        expect(screen.getByRole('button', { name: 'Verbatim' })).toHaveAttribute('aria-pressed', 'true');
    });
});
