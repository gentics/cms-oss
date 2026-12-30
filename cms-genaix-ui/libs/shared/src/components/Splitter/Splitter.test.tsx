import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Splitter } from './Splitter';

import '@shared/i18n';

function renderSplitter({ isDragging = false, hidden = false } = {}) {
    const handlers = { onDragChange: vi.fn(), onDrag: vi.fn(), onStep: vi.fn(), onReset: vi.fn() };

    render(<Splitter className="" label="Column width" hidden={hidden} isDragging={isDragging} value={292.4} min={210} max={900} {...handlers} />);

    return handlers;
}

describe('Splitter', () => {
    beforeEach(() => {
        // jsdom has no pointer capture.
        HTMLElement.prototype.setPointerCapture = vi.fn();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('is a focusable vertical separator with its size, limits and hint', () => {
        renderSplitter();

        const splitter = screen.getByRole('separator', { name: 'Column width' });

        expect(splitter).toHaveAttribute('aria-orientation', 'vertical');
        expect(splitter).toHaveAttribute('aria-valuenow', '292');
        expect(splitter).toHaveAttribute('aria-valuemin', '210');
        expect(splitter).toHaveAttribute('aria-valuemax', '900');
        expect(splitter).toHaveAttribute('title', 'Drag · double-click resets');
        expect(splitter).toHaveAttribute('tabindex', '0');
    });

    it('steps with ← →, with Shift a larger step; ↑ ↓ do nothing', async () => {
        const user = userEvent.setup();
        const { onStep } = renderSplitter();

        screen.getByRole('separator').focus();
        await user.keyboard('{ArrowRight}{Shift>}{ArrowLeft}{/Shift}{ArrowUp}{ArrowDown}');

        expect(onStep.mock.calls).toEqual([[32], [-96]]);
    });

    it('resets with Home and with a double-click', async () => {
        const user = userEvent.setup();
        const { onReset } = renderSplitter();

        screen.getByRole('separator').focus();
        await user.keyboard('{Home}');
        await user.dblClick(screen.getByRole('separator'));

        expect(onReset).toHaveBeenCalledTimes(2);
    });

    it('drags sideways while the pointer is down on it', () => {
        const { onDragChange, onDrag } = renderSplitter({ isDragging: true });
        const splitter = screen.getByRole('separator');

        fireEvent.pointerDown(splitter, { pointerId: 1, clientX: 10, clientY: 20 });
        fireEvent.pointerMove(splitter, { pointerId: 1, clientX: 300, clientY: 400 });
        fireEvent.pointerUp(splitter, { pointerId: 1 });

        expect(onDragChange.mock.calls).toEqual([[true], [false]]);
        expect(onDrag).toHaveBeenCalledWith(300);
    });

    it('does not drag before the pointer went down on it', () => {
        const { onDrag } = renderSplitter();

        fireEvent.pointerMove(screen.getByRole('separator'), { pointerId: 1, clientX: 300 });

        expect(onDrag).not.toHaveBeenCalled();
    });

    it('can be hidden', () => {
        renderSplitter({ hidden: true });

        expect(screen.queryByRole('separator')).not.toBeInTheDocument();
        expect(screen.getByRole('separator', { hidden: true })).not.toBeVisible();
    });
});
