import { useMemo, useState } from 'react';

import type { ContextReference } from '@shared/services/apiService/genaix/types';

interface ChoiceAnswerOptions {
    /** The options chosen to begin with: what GenAIx recommends. */
    recommended: string[];
    /** Several options may be chosen (`Interaction.multi`). */
    isMulti: boolean;
    /** The user may answer with their own text (`Interaction.other_allowed`). */
    otherAllowed: boolean;
}

/**
 * The answer to a `choice` (contract `ChoiceAnswer`) as the user builds it. It has three parts:
 * - the chosen options (`selected`),
 * - the user's own text under "Something else" (`other`, only with `other_allowed`),
 * - an object picked beside the options (`reference`, only with `reference_types`, rc.6).
 *
 * In a multiple choice all three may be given together. A single choice has one answer, so choosing one of the three
 * drops the other two. `answer` is what would be sent, `undefined` while there is nothing to send.
 */
export function useChoiceAnswer({ recommended, isMulti, otherAllowed }: ChoiceAnswerOptions) {
    const [selected, setSelected] = useState<string[]>(recommended);
    const [isOther, setIsOther] = useState(false);
    // Kept while "Something else" is not chosen, so the text comes back when it is chosen again.
    const [otherText, setOtherText] = useState('');
    const [reference, setReference] = useState<ContextReference | undefined>(undefined);
    // The picker keeps its own checked row; `Choice` uses this count as the picker's `key`, so counting up resets it.
    const [pickerReset, setPickerReset] = useState(0);

    // Drops the picked object and resets the picker, so it no longer shows the object as checked.
    function dropReference() {
        if (!reference) {
            return;
        }

        setReference(undefined);
        setPickerReset((count) => count + 1);
    }

    // The user chose or unchose options.
    function select(ids: string[]) {
        setSelected(ids);

        // In a multiple choice, the other parts stay. Nothing chosen replaces nothing.
        if (isMulti || ids.length === 0) {
            return;
        }

        // A single choice has one answer: the option replaces "Something else" and the picked object.
        setIsOther(false);
        dropReference();
    }

    // The user turned "Something else" on or off.
    function selectOther(isSelected: boolean) {
        setIsOther(isSelected);

        // In a multiple choice, the other parts stay. Turning it off replaces nothing.
        if (isMulti || !isSelected) {
            return;
        }

        // A single choice has one answer: the own text replaces the options and the picked object.
        setSelected([]);
        dropReference();
    }

    // The user typed in the field of "Something else".
    function typeOther(text: string) {
        setOtherText(text);
    }

    // The user picked an object in the picker beside the options (or the picker lost it again).
    function pickReference(picked: ContextReference | undefined) {
        setReference(picked);

        // In a multiple choice, the other parts stay. No object replaces nothing.
        if (isMulti || !picked) {
            return;
        }

        // A single choice has one answer: the object replaces the options and "Something else".
        // The picker is not reset here: it made the pick itself.
        setSelected([]);
        setIsOther(false);
    }

    // The own text counts only while "Something else" is chosen, and only where the question allows it.
    const other = otherAllowed && isOther ? otherText.trim() : '';

    // `useMemo`, because the card's draft needs the answer to stay the same object while nothing changes (`useDraft`).
    const answer = useMemo(() => {
        const isEmpty = selected.length === 0 && !other && !reference;

        if (isEmpty) {
            return undefined;
        }

        return { selected, ...(other && { other }), ...(reference && { reference }) };
    }, [selected, other, reference]);

    return { selected, isOther, otherText, reference, pickerReset, answer, select, selectOther, typeOther, pickReference };
}
