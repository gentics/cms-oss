import { QueryClient } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWrapper } from '@shared/test/renderWithProviders';

import { ReferencePicker } from './ReferencePicker';

function renderPicker(types: string[]) {
    const Wrapper = createWrapper(new QueryClient({ defaultOptions: { queries: { retry: false } } }));

    render(
        <>
            <span id="field-label">Target</span>
            <ReferencePicker sessionId="s-1" types={types} onChange={vi.fn()} labelledBy="field-label" disabled={false} />
        </>,
        { wrapper: Wrapper },
    );
}

describe('ReferencePicker', () => {
    beforeEach(() => {
        // The pickers read the session and the CMS; what they find does not matter here.
        vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => new Response(null, { status: 404 })));
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('offers the CMS search where a page, folder, file, node, template or language may be named, also beside an image', () => {
        renderPicker(['image', 'page', 'session_file']);

        expect(screen.getByRole('searchbox', { name: 'Search CMS objects' })).toBeInTheDocument();
        expect(screen.queryByLabelText('Upload image')).not.toBeInTheDocument();
    });

    it('offers the image picker where only an image or an upload may be named', () => {
        renderPicker(['image', 'session_file']);

        expect(screen.getByLabelText('Upload image')).toBeInTheDocument();
        expect(screen.queryByRole('searchbox', { name: 'Search CMS objects' })).not.toBeInTheDocument();
    });

    it('offers the CMS field with a group search where a group may be named', () => {
        renderPicker(['group']);

        expect(screen.getByRole('searchbox', { name: 'Search groups' })).toBeInTheDocument();
        expect(screen.queryByRole('note')).not.toBeInTheDocument();
    });

    it('says so, and offers no text field, where none of the types can be picked here', () => {
        renderPicker(['guideline']);

        expect(screen.getByRole('note')).toHaveTextContent('This can\'t be picked here yet.');
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    });
});
