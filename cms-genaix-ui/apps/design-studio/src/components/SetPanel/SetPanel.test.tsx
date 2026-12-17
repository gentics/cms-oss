import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { UiProvider } from '@shared/components/ui/provider';

import { useEditingStore } from '@/store/useEditingStore';

import { SetPanel } from './SetPanel';

import '@/i18n';

// jsdom has no layout and no media queries. The stubs play the browser: the panel is laid out in a body 1200 × 800 px
// at the window's top left corner, at its inline width or else the CSS's (SetPanel.module.css): 380 px. An observer
// reports when it starts observing, and `measure()` reports again, as the browser does after a change of size.
let callbacks: ((entries: ResizeObserverEntry[]) => void)[] = [];

class ResizeObserverStub {
    private readonly callback: (entries: ResizeObserverEntry[]) => void;

    constructor(callback: (entries: ResizeObserverEntry[]) => void) {
        this.callback = callback;
        callbacks.push(callback);
    }

    observe() {
        this.callback([]);
    }

    disconnect() {}
}

const measure = () => act(() => callbacks.forEach((callback) => callback([])));

function stubLayout() {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.dataset.testid === 'body') {
            return DOMRect.fromRect({ x: 0, y: 0, width: 1200, height: 800 });
        }
        if (this.tagName === 'ASIDE') {
            return DOMRect.fromRect({ width: Number.parseFloat(this.style.width) || 380, height: 800 });
        }

        return DOMRect.fromRect();
    });
}

function renderPanel() {
    return render(<div data-testid="body"><SetPanel /></div>, { wrapper: UiProvider });
}

const panel = () => screen.getByRole('complementary', { name: 'Panel' });
const splitter = () => screen.getByRole('separator', { name: 'Resize the panel (drag or arrow keys)' });
/** The open tab's pane; `null` while collapsed. */
const pane = () => screen.queryByRole('region', { name: /^(Tag types|Checks|Publishing)$/ });
const toggle = () => screen.getByRole('button', { name: 'Expand / collapse panel' });

describe('SetPanel', () => {
    beforeEach(() => {
        vi.stubGlobal('ResizeObserver', ResizeObserverStub);
        HTMLElement.prototype.setPointerCapture = vi.fn();
        callbacks = [];
        stubLayout();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('opens on its first tab, Tag types, at the CSS\'s width with the Workspace\'s splitter on its edge', () => {
        renderPanel();

        const tabs = within(screen.getByRole('tablist', { name: 'Panel' })).getAllByRole('tab');

        expect(tabs.map((tab) => tab.getAttribute('aria-label'))).toEqual(['Tag types', 'Checks', 'Publishing']);
        expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
        expect(within(screen.getByRole('region', { name: 'Tag types' })).getByText('No tag types yet.')).toBeInTheDocument();
        expect(toggle()).toHaveAttribute('aria-expanded', 'true');
        expect(panel().style.width).toBe('');
        expect(splitter()).toHaveAttribute('aria-orientation', 'vertical');
        expect(splitter()).toHaveAttribute('aria-valuenow', '380');
        expect(splitter()).toHaveAttribute('title', 'Drag · double-click resets');
        expect(screen.queryByRole('button', { name: /^Move the panel/ })).not.toBeInTheDocument();
    });

    it('shows the open template\'s layers in Tag types while editing, a new tree for each template, else its notice', async () => {
        const user = userEvent.setup();
        const store = useEditingStore.getState();
        const elements = [{ id: 1, parentId: null, tag: 'nav', kind: 'container' as const, text: '', hasBackground: false }, { id: 2, parentId: 1, tag: 'a', kind: 'link' as const, text: 'Private', hasBackground: false }];

        store.reset();
        renderPanel();
        expect(screen.queryByRole('tree')).not.toBeInTheDocument();

        act(() => {
            store.openTemplate('home');
            store.setElements(elements);
        });
        expect(screen.queryByText('No tag types yet.')).not.toBeInTheDocument();

        await user.click(screen.getByRole('treeitem', { name: 'Navigation' }));
        expect(screen.getAllByRole('treeitem')).toHaveLength(2);

        // Another template: its own tree, every container closed.
        act(() => {
            store.openTemplate('news');
            store.setElements(elements);
        });
        expect(screen.getAllByRole('treeitem')).toHaveLength(1);

        act(() => store.setEditing(false));
        expect(screen.queryByRole('tree')).not.toBeInTheDocument();
        expect(within(screen.getByRole('region', { name: 'Tag types' })).getByText('No tag types yet.')).toBeInTheDocument();

        act(() => {
            store.setEditing(true);
            store.openTemplate(null);
        });
        expect(screen.getByText('No tag types yet.')).toBeInTheDocument();

        await user.click(screen.getByRole('tab', { name: 'Checks' }));
        act(() => {
            store.openTemplate('home');
            store.setElements(elements);
        });
        expect(screen.queryByRole('tree')).not.toBeInTheDocument();
        expect(screen.getByText('No checks yet.')).toBeInTheDocument();
        store.reset();
    });

    it('shows the tab clicked; a click on the active tab collapses the panel to a button per tab', async () => {
        const user = userEvent.setup();

        renderPanel();

        await user.click(screen.getByRole('tab', { name: 'Checks' }));
        expect(screen.getByRole('region', { name: 'Checks' })).toHaveTextContent('No checks yet.');

        await user.click(screen.getByRole('tab', { name: 'Checks' }));
        expect(pane()).not.toBeInTheDocument();
        expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
        expect(screen.queryByRole('separator')).not.toBeInTheDocument();
        expect(toggle()).toHaveAttribute('aria-expanded', 'false');

        await user.click(screen.getByRole('button', { name: 'Publishing' }));
        expect(screen.getByRole('tab', { name: 'Publishing' })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByRole('region', { name: 'Publishing' })).toHaveTextContent('Nothing to publish yet.');
    });

    it('collapses and opens again with its chevron', async () => {
        const user = userEvent.setup();

        renderPanel();

        await user.click(toggle());
        expect(pane()).not.toBeInTheDocument();
        await user.click(toggle());
        expect(screen.getByRole('region', { name: 'Tag types' })).toBeInTheDocument();
    });

    it('is resized with ← →, within its limits, and reset with Home', async () => {
        const user = userEvent.setup();

        renderPanel();
        splitter().focus();

        await user.keyboard('{ArrowRight}');
        expect(panel()).toHaveStyle({ width: '412px' });
        expect(splitter()).toHaveAttribute('aria-valuenow', '412');

        // 320 px of the 1200 px body stay for the canvas, and it is at least 260 px wide.
        await user.keyboard('{Shift>}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{/Shift}');
        expect(panel()).toHaveStyle({ width: '880px' });
        expect(splitter()).toHaveAttribute('aria-valuemax', '880');
        await user.keyboard('{Shift>}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{/Shift}');
        expect(panel()).toHaveStyle({ width: '260px' });

        await user.keyboard('{Home}');
        measure();
        expect(panel().style.width).toBe('');
        expect(splitter()).toHaveAttribute('aria-valuenow', '380');
    });

    it('follows a drag of its edge', () => {
        renderPanel();

        fireEvent.pointerDown(splitter(), { pointerId: 1, clientX: 380 });
        fireEvent.pointerMove(splitter(), { pointerId: 1, clientX: 500 });
        fireEvent.pointerUp(splitter(), { pointerId: 1 });

        expect(panel()).toHaveStyle({ width: '500px' });
    });

    it('on a phone, where it takes the canvas\'s place, has no splitter and does not collapse', async () => {
        const user = userEvent.setup();

        vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 640px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
        renderPanel();

        expect(screen.queryByRole('separator')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Expand / collapse panel' })).not.toBeInTheDocument();

        await user.click(screen.getByRole('tab', { name: 'Tag types' }));
        expect(screen.getByRole('region', { name: 'Tag types' })).toBeInTheDocument();

        await user.click(screen.getByRole('tab', { name: 'Checks' }));
        expect(screen.getByRole('region', { name: 'Checks' })).toBeInTheDocument();
    });
});
