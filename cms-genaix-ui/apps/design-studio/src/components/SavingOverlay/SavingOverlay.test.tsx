import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SavingOverlay } from './SavingOverlay';

import '@/i18n';

describe('SavingOverlay', () => {
    it('says who saves, GenAIx or the Studio alone, and asks to wait, as a live region', () => {
        const { rerender } = render(<SavingOverlay isBuilding />);
        const status = screen.getByRole('status');

        expect(status).toHaveTextContent('GenAIx is saving and making changes');
        expect(status).toHaveTextContent('Please wait a moment.');

        rerender(<SavingOverlay isBuilding={false} />);
        expect(status).toHaveTextContent('Saving your changes');
        expect(status).toHaveTextContent('Please wait a moment.');
        expect(status).not.toHaveTextContent('GenAIx');
    });
});
