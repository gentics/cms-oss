import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ThinkingDots } from './ThinkingDots';

describe('ThinkingDots', () => {
    it('shows three dots, hidden from screen readers', () => {
        const { container } = render(<ThinkingDots />);
        const dots = container.firstElementChild!;

        expect(dots).toHaveAttribute('aria-hidden', 'true');
        expect(dots.querySelectorAll('i')).toHaveLength(3);
    });
});
