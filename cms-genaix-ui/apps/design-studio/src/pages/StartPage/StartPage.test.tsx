import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import i18n from '@/i18n';

import { StartPage } from './StartPage';

describe('StartPage', () => {
    afterEach(async () => {
        await i18n.changeLanguage('en');
    });

    it('names the Design Studio', () => {
        render(<StartPage />);

        expect(screen.getByRole('heading', { level: 1, name: 'Design Studio' })).toBeInTheDocument();
        expect(screen.getByText('The Design Studio is being built here.')).toBeInTheDocument();
    });

    it('speaks German', async () => {
        await i18n.changeLanguage('de');
        render(<StartPage />);

        expect(screen.getByText('Hier entsteht das Design Studio.')).toBeInTheDocument();
    });
});
