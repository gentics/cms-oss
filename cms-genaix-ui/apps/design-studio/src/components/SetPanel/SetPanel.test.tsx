import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWrapper } from '@shared/test/renderWithProviders';

import { templateSetKeys } from '@/hooks/useTemplateSetQueries';
import type { DesignTemplate } from '@/services/templateSetService/templateSetService';
import { useDecomposeStore } from '@/store/useDecomposeStore';
import { useEditingStore } from '@/store/useEditingStore';
import { useTagTypeStore } from '@/store/useTagTypeStore';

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

/** The panel of set 12, whose current revision has four templates (as the canvas loaded them). */
function renderPanel(queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })) {
    const templates: DesignTemplate[] = ['home', 'kontakt', 'news', 'service'].map((key) => ({ key, files: { de: `pages/${key}.de.html` } }));

    queryClient.setQueryData(templateSetKeys.templates('12', 'r0002-7f3a', 'imported'), templates);

    return render(<div data-testid="body"><SetPanel setId="12" revisionId="r0002-7f3a" variant="imported" /></div>, { wrapper: createWrapper(queryClient) });
}

const panel = () => screen.getByRole('complementary', { name: 'Panel' });
const splitter = () => screen.getByRole('separator', { name: 'Resize the panel (drag or arrow keys)' });
const title = () => screen.queryByRole('heading', { level: 2 });
const toggle = () => screen.getByRole('button', { name: 'Expand / collapse panel' });

describe('SetPanel', () => {
    beforeEach(() => {
        vi.stubGlobal('ResizeObserver', ResizeObserverStub);
        HTMLElement.prototype.setPointerCapture = vi.fn();
        callbacks = [];
        stubLayout();
        useEditingStore.getState().reset();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('shows no tabs, the templates with their number as its title, at the CSS\'s width with the Workspace\'s splitter on its edge', () => {
        renderPanel();

        // As the mockup: tabs only once there is something to switch to (checks, publishing).
        expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
        expect(title()).toHaveTextContent('Templates4');
        expect(screen.getByText('No tag types yet.')).toBeInTheDocument();
        expect(toggle()).toHaveAttribute('aria-expanded', 'true');
        expect(panel().style.width).toBe('');
        expect(splitter()).toHaveAttribute('aria-orientation', 'vertical');
        expect(splitter()).toHaveAttribute('aria-valuenow', '380');
        expect(splitter()).toHaveAttribute('title', 'Drag · double-click resets');
        expect(screen.queryByRole('button', { name: /^Move the panel/ })).not.toBeInTheDocument();
    });

    it('is locked while its set is saved, not while another one is', async () => {
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
        // A save as `useSaveTemplateSet` runs it, done once the result is called.
        const startSave = (id: string) => {
            let finish!: () => void;
            const saved = new Promise<void>((resolve) => {
                finish = resolve;
            });

            act(() => void queryClient.getMutationCache().build(queryClient, { mutationKey: templateSetKeys.saveSet(), mutationFn: (_variables: object) => saved }).execute({ set: { id }, build: true }));

            return finish;
        };

        renderPanel(queryClient);
        startSave('13');
        expect(panel()).not.toHaveAttribute('inert');

        const finish = startSave('12');

        await waitFor(() => expect(panel()).toHaveAttribute('inert'));

        act(() => finish());
        await waitFor(() => expect(panel()).not.toHaveAttribute('inert'));
    });

    it('locks its layers while GenAIx decomposes the set, but not "Cancel"', () => {
        const { reset, running, setRun } = useDecomposeStore.getState();

        renderPanel();
        act(() => {
            running(new AbortController());
            setRun('ses_1', 'run_1');
        });

        expect(screen.getByText('No tag types yet.').closest('[inert]')).not.toBeNull();
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
        expect(screen.getByRole('button', { name: 'Cancel' }).closest('[inert]')).toBeNull();

        act(() => reset());
        expect(screen.getByText('No tag types yet.').closest('[inert]')).toBeNull();
    });

    it('shows the open template\'s name and its layers while editing, a new tree for each template, else its notice', async () => {
        const user = userEvent.setup();
        const store = useEditingStore.getState();
        const elements = [
            { id: 1, parentId: null, tag: 'nav', kind: 'container' as const, text: '', hasBackground: false, selector: 'body > nav', className: '' },
            { id: 2, parentId: 1, tag: 'a', kind: 'link' as const, text: 'Private', hasBackground: false, selector: 'body > nav > a', className: '' },
        ];

        store.reset();
        renderPanel();
        expect(screen.queryByRole('tree')).not.toBeInTheDocument();

        act(() => {
            store.openTemplate('home');
            store.setElements(elements);
        });
        expect(title()).toHaveTextContent(/^home$/);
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
        expect(title()).toHaveTextContent(/^news$/);
        expect(screen.getByText('No tag types yet.')).toBeInTheDocument();

        act(() => {
            store.setEditing(true);
            store.openTemplate(null);
        });
        expect(title()).toHaveTextContent('Templates4');
        expect(screen.getByText('No tag types yet.')).toBeInTheDocument();
        store.reset();
    });

    it('shows a tag type\'s settings in place of the layers while they are open, and the layers again once closed', () => {
        const store = useEditingStore.getState();
        const tagTypes = useTagTypeStore.getState();

        tagTypes.load('12', 'r0002-7f3a', [{ id: 'tt-1', name: 'Hero', kind: 'layout_only', reusable: false, confirmed: true, source: 'hand', spots: [{ region_id: 'rg-1', page_type: 'home', selector: 'body > nav' }] }]);
        renderPanel();
        act(() => {
            store.openTemplate('home');
            tagTypes.openSettings('tt-1');
        });
        expect(screen.getByRole('region', { name: 'Settings of “Hero”' })).toBeInTheDocument();
        expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
        expect(title()).toHaveTextContent(/^home$/);

        // Not while editing is off.
        act(() => store.setEditing(false));
        expect(screen.queryByRole('region', { name: 'Settings of “Hero”' })).not.toBeInTheDocument();

        act(() => {
            store.setEditing(true);
            store.openTemplate('home');
            tagTypes.finishSettings();
        });
        expect(screen.queryByRole('region', { name: 'Settings of “Hero”' })).not.toBeInTheDocument();
        expect(screen.getByRole('tablist')).toBeInTheDocument();
        store.reset();
        tagTypes.reset();
    });

    it('collapses with its chevron to a column with only the chevron, which opens it again', async () => {
        const user = userEvent.setup();

        renderPanel();

        await user.click(toggle());
        expect(toggle()).toHaveAttribute('aria-expanded', 'false');
        expect(screen.getAllByRole('button')).toEqual([toggle()]);
        expect(title()).not.toBeInTheDocument();
        expect(screen.queryByText('No tag types yet.')).not.toBeInTheDocument();
        expect(screen.queryByRole('separator')).not.toBeInTheDocument();

        await user.click(toggle());
        expect(toggle()).toHaveAttribute('aria-expanded', 'true');
        expect(title()).toHaveTextContent('Templates4');
        expect(screen.getByText('No tag types yet.')).toBeInTheDocument();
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

    it('on a phone, where it takes the canvas\'s place, has no splitter and does not collapse', () => {
        vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 640px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
        renderPanel();

        expect(screen.queryByRole('separator')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Expand / collapse panel' })).not.toBeInTheDocument();
        expect(title()).toHaveTextContent('Templates4');
        expect(screen.getByText('No tag types yet.')).toBeInTheDocument();
    });
});
