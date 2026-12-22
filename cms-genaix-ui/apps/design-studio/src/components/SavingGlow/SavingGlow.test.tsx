import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SavingGlow } from './SavingGlow';

import '@/i18n';

describe('SavingGlow', () => {
    it('says what is saved, by GenAIx or by the Studio alone, and that work can go on, as a live region with the save\'s morph name', () => {
        const { rerender } = render(<SavingGlow isBuilding />);
        const status = screen.getByRole('status');

        expect(status).toHaveTextContent('GenAIx is applying and saving your changes');
        expect(status).toHaveTextContent('You can keep working meanwhile.');
        expect(status.style.viewTransitionName).toBe('studio-save');

        rerender(<SavingGlow isBuilding={false} />);
        expect(status).toHaveTextContent('Saving your changes');
        expect(status).not.toHaveTextContent('GenAIx');
    });
});
