import { FormCondition } from '@gentics/cms-models';
import { chipValueToCondition, conditionToChipValue } from './form-condition-input.component';

describe('conditionToChipValue', () => {
    it('maps no condition to null', () => {
        expect(conditionToChipValue(null)).toBeNull();
        expect(conditionToChipValue(undefined)).toBeNull();
    });

    it('maps an equals condition', () => {
        expect(conditionToChipValue({ source: { control: 'a' }, equals: 'yes' })).toEqual({
            source: 'a',
            condition: 'equals',
            value: 'yes',
        });
    });

    it('converts non-string equals values to strings', () => {
        expect(conditionToChipValue({ source: { control: 'a' }, equals: 5 })?.value).toBe('5');
        expect(conditionToChipValue({ source: { control: 'a' }, equals: false })?.value).toBe('false');
        expect(conditionToChipValue({ source: { control: 'a' }, equals: null })?.value).toBe('');
    });

    it('maps a visible condition', () => {
        expect(conditionToChipValue({ source: { control: 'a' }, visible: true })).toEqual({
            source: 'a',
            condition: 'visible',
            value: true,
        });
        expect(conditionToChipValue({ source: { control: 'a' }, visible: false })?.value).toBe(false);
    });

    it('returns undefined for conditions the chip can not display', () => {
        const unsupported: FormCondition[] = [
            { source: { control: 'a' }, empty: true },
            { source: { setting: 'a' }, equals: 'x' },
            { not: { source: { control: 'a' }, visible: true } },
            { and: [{ source: { control: 'a' }, visible: true }] },
            { or: [{ source: { control: 'a' }, equals: 'x' }] },
        ];

        for (const condition of unsupported) {
            expect(conditionToChipValue(condition)).toBeUndefined();
        }
    });
});

describe('chipValueToCondition', () => {
    it('maps no chip to null', () => {
        expect(chipValueToCondition(null)).toBeNull();
    });

    it('maps an equals chip', () => {
        expect(chipValueToCondition({ source: 'a', condition: 'equals', value: 'yes' })).toEqual({
            source: { control: 'a' },
            equals: 'yes',
        });
    });

    it('maps a visible chip', () => {
        expect(chipValueToCondition({ source: 'a', condition: 'visible', value: false })).toEqual({
            source: { control: 'a' },
            visible: false,
        });
    });

    it('round-trips supported conditions', () => {
        const conditions: FormCondition[] = [
            { source: { control: 'a' }, equals: 'yes' },
            { source: { control: 'b' }, visible: true },
            { source: { control: 'c' }, visible: false },
        ];

        for (const condition of conditions) {
            expect(chipValueToCondition(conditionToChipValue(condition))).toEqual(condition);
        }
    });
});
