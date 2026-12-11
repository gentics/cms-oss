import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ContextReference } from '@shared/services/apiService/genaix/types';

import { useChoiceAnswer } from './useChoiceAnswer';

const PAGE: ContextReference = { type: 'page', id: '8871', node_id: 3, label: 'Campaign launch' };

function renderChoice({ recommended = [] as string[], isMulti = false, otherAllowed = true } = {}) {
    return renderHook(() => useChoiceAnswer({ recommended, isMulti, otherAllowed }));
}

describe('useChoiceAnswer', () => {
    it('starts with the recommended options, and has nothing to send without any', () => {
        expect(renderChoice({ recommended: ['opt-a'] }).result.current.answer).toEqual({ selected: ['opt-a'] });
        expect(renderChoice().result.current.answer).toBeUndefined();
    });

    describe('a single choice has one answer', () => {
        it('drops the own text and the picked object, and resets the picker, when an option is chosen', () => {
            const { result } = renderChoice();

            act(() => result.current.pickReference(PAGE));
            act(() => result.current.select(['opt-a']));

            expect(result.current.answer).toEqual({ selected: ['opt-a'] });
            expect(result.current.pickerReset).toBe(1);

            act(() => {
                result.current.selectOther(true);
                result.current.typeOther('Lieber als News');
            });
            act(() => result.current.select(['opt-b']));

            expect(result.current.isOther).toBe(false);
            expect(result.current.answer).toEqual({ selected: ['opt-b'] });
        });

        it('drops the options and the picked object when "Something else" is chosen', () => {
            const { result } = renderChoice({ recommended: ['opt-a'] });

            act(() => result.current.pickReference(PAGE));
            act(() => {
                result.current.selectOther(true);
                result.current.typeOther('  Lieber als News  ');
            });

            expect(result.current.answer).toEqual({ selected: [], other: 'Lieber als News' });
            expect(result.current.pickerReset).toBe(1);
        });

        it('drops the options and the own text when an object is picked', () => {
            const { result } = renderChoice({ recommended: ['opt-a'] });

            act(() => {
                result.current.selectOther(true);
                result.current.typeOther('Lieber als News');
            });
            act(() => result.current.pickReference(PAGE));

            expect(result.current.answer).toEqual({ selected: [], reference: PAGE });
            expect(result.current.isOther).toBe(false);
            // The text stays, to come back when "Something else" is chosen again.
            expect(result.current.otherText).toBe('Lieber als News');
        });
    });

    it('takes options, the own text and a picked object side by side in a multiple choice', () => {
        const { result } = renderChoice({ recommended: ['opt-a'], isMulti: true });

        act(() => {
            result.current.select(['opt-a', 'opt-b']);
            result.current.selectOther(true);
            result.current.typeOther('und Hilfe');
            result.current.pickReference(PAGE);
        });

        expect(result.current.answer).toEqual({ selected: ['opt-a', 'opt-b'], other: 'und Hilfe', reference: PAGE });
        expect(result.current.pickerReset).toBe(0);
    });

    it('sends no own text without `other_allowed`', () => {
        const { result } = renderChoice({ otherAllowed: false });

        act(() => {
            result.current.selectOther(true);
            result.current.typeOther('Lieber als News');
        });

        expect(result.current.answer).toBeUndefined();
    });
});
