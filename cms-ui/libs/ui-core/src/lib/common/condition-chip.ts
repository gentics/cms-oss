/**
 * Which kind of control the `ConditionChipComponent` renders for the compare value.
 */
export type ChipValueType = 'string' | 'number' | 'boolean' | 'enum';

/**
 * A selectable source of a condition chip, i.E. what the condition is checked against
 * (a form control, a property, ...).
 */
export interface ChipSource {
    id: string;
    label: string;
}

/**
 * A selectable condition/operator of a condition chip.
 */
export interface ChipCondition {
    id: string;
    label: string;
    /**
     * Which kind of compare value this condition requires.
     * If omitted, the condition has no compare value and none is rendered.
     */
    valueType?: ChipValueType;
    /**
     * If the condition accepts multiple compare values.
     * Ignored for the `boolean` value type.
     */
    multipleValues?: boolean;
}

/**
 * A selectable compare value for conditions with the `enum` value type.
 */
export interface ChipEnum {
    id: string;
    label: string;
}

/** A single compare value of a condition chip. */
export type ChipCompareValue = string | number | boolean | null;

/**
 * The value of a `ConditionChipComponent`.
 */
export interface ConditionChipValue {
    /** The `id` of the selected `ChipSource`. */
    source: string;
    /** The `id` of the selected `ChipCondition`. */
    condition: string;
    /**
     * The compare value. Not present when the condition has no `valueType`.
     * An array when the condition has `multipleValues` set.
     * For the `enum` value type, these are the `id`s of the selected `ChipEnum`s.
     */
    value?: ChipCompareValue | (string | number)[];
}
