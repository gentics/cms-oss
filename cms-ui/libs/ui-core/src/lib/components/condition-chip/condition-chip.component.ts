import { ChangeDetectionStrategy, Component, computed, EventEmitter, input, Output, signal } from '@angular/core';
import { cancelEvent } from '@gentics/common';
import type {
    ChipCompareValue,
    ChipCondition,
    ChipEnum,
    ChipSource,
    ChipValueType,
    ConditionChipValue,
} from '../../common';
import { generateFormProvider } from '../../utils';
import { BaseFormElementComponent } from '../base-form-element/base-form-element.component';
import { AbstractControl, ValidationErrors, Validator } from '@angular/forms';

type ChipListEntry = string | number;

/** Minimum width (in `ch`) of the text/number inputs within the chip. */
const MIN_INPUT_WIDTH = 6;

function isMultiple(condition: ChipCondition | null | undefined): boolean {
    return !!condition?.valueType && condition.valueType !== 'boolean' && !!condition.multipleValues;
}

/**
 * The value a freshly selected condition starts with.
 * Returns `undefined` for conditions without a `valueType`, so the `value` property is omitted.
 */
export function getDefaultChipValue(condition: ChipCondition | null | undefined): ConditionChipValue['value'] {
    if (!condition?.valueType) {
        return undefined;
    }
    if (isMultiple(condition)) {
        return [];
    }
    switch (condition.valueType) {
        case 'boolean':
            return true;
        case 'string':
            return '';
        default:
            return null;
    }
}

/**
 * Creates the value for a new chip, with the default compare value of the condition.
 * Intended for parent components, which are responsible for creating chips.
 */
export function createConditionChipValue(source: string, condition: ChipCondition): ConditionChipValue {
    const chip: ConditionChipValue = { source, condition: condition.id };
    const value = getDefaultChipValue(condition);
    if (value !== undefined) {
        chip.value = value;
    }
    return chip;
}

/**
 * If a value of `from` can be kept as-is, when the condition is switched to `to`.
 */
function isValueCompatible(from: ChipCondition | null | undefined, to: ChipCondition | null | undefined): boolean {
    return from?.valueType === to?.valueType && isMultiple(from) === isMultiple(to);
}

/**
 * A single chip which describes a condition: a source (blue), a condition/operator (gray),
 * and, depending on the condition's `valueType`, a compare value.
 *
 * The component only renders and edits an existing chip. Creating a chip (and rendering a label,
 * container or empty state) is up to the parent, for which `createConditionChipValue` can be used.
 * Without a value, nothing is rendered.
 *
 * Removing the chip does not change the value, but emits the `remove` event instead,
 * so the parent can decide what to do with it.
 *
 * Depends on the [`<gtx-overlay-host>`](#/overlay-host) being present in the app, as the
 * selections are rendered with `gtx-dropdown-list`.
 *
 * ```ts
 * sources: ChipSource[] = [{ id: 'company', label: 'Company' }];
 * conditions: ChipCondition[] = [
 *     { id: 'equals', label: 'equals', valueType: 'string' },
 *     { id: 'visible', label: 'visible', valueType: 'boolean' },
 *     { id: 'empty', label: 'is empty' },
 * ];
 * condition = createConditionChipValue('company', this.conditions[0]);
 * ```
 *
 * ```html
 * <gtx-condition-chip
 *     [sources]="sources"
 *     [conditions]="conditions"
 *     [(ngModel)]="condition"
 *     (remove)="condition = null"
 * ></gtx-condition-chip>
 * ```
 *
 * The value is a `ConditionChipValue` (`{ source, condition, value? }`).
 * For conditions with `multipleValues`, `value` is an array. For the `enum` value type, `value`
 * contains the `id`s of the selected `ChipEnum`s.
 */
@Component({
    selector: 'gtx-condition-chip',
    templateUrl: './condition-chip.component.html',
    styleUrls: ['./condition-chip.component.scss'],
    providers: [generateFormProvider(ConditionChipComponent)],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false,
    host: {
        '[class.chip-empty]': 'chip() == null',
        '[class.chip-invalid]': 'invalid()',
        '[class.chip-disabled]': 'disabled',
        '[attr.data-source]': 'chip()?.source ?? null',
        '[attr.data-condition]': 'chip()?.condition ?? null',
        '[attr.data-value-type]': 'valueType() ?? null',
        '(focusin)': 'handleFocusIn()',
        '(focusout)': 'handleFocusOut($event)',
    },
})
export class ConditionChipComponent extends BaseFormElementComponent<ConditionChipValue> implements Validator {

    /** The sources the user can choose from. */
    public readonly sources = input<ChipSource[]>([]);

    /** The conditions the user can choose from. */
    public readonly conditions = input<ChipCondition[]>([]);

    /** The options for conditions with the `enum` value type. */
    public readonly enumList = input<ChipEnum[] | null>(null);

    /** Label/Title of the button which removes the chip. */
    public readonly removeLabel = input<string>('Remove condition');

    /** Placeholder of the compare value controls. */
    public readonly valuePlaceholder = input<string>('Value');

    /**
     * Emits when the user wants to remove the chip.
     * The value itself is not changed, the parent has to handle the removal.
     */
    @Output()
    public remove = new EventEmitter<void>();

    /** Internal mirror of `value`, so the template can derive everything via signals. */
    public readonly chip = signal<ConditionChipValue | null>(null);

    public readonly selectedSource = computed<ChipSource | null>(() => {
        const sourceId = this.chip()?.source;
        return this.sources().find((source) => source.id === sourceId) ?? null;
    });

    public readonly selectedCondition = computed<ChipCondition | null>(() => {
        const conditionId = this.chip()?.condition;
        return this.conditions().find((condition) => condition.id === conditionId) ?? null;
    });

    public readonly valueType = computed<ChipValueType | null>(() => this.selectedCondition()?.valueType ?? null);

    public readonly multiple = computed(() => isMultiple(this.selectedCondition()));

    /** The compare values as array, for conditions with `multipleValues`. */
    public readonly listValue = computed<ChipListEntry[]>(() => {
        const value = this.chip()?.value;
        if (Array.isArray(value)) {
            return value;
        }
        return value == null || value === '' ? [] : [value as ChipListEntry];
    });

    /** Label(s) of the selected enum value(s), unknown ids are displayed as-is. */
    public readonly enumViewValue = computed<string>(() => {
        const enums = this.enumList() ?? [];
        return this.listValue()
            .map((id) => enums.find((entry) => entry.id === id)?.label ?? `${id}`)
            .join(', ');
    });

    /** The chip references a source or condition which isn't available. */
    public readonly invalid = computed(() => {
        const chip = this.chip();
        return chip != null && (this.selectedSource() == null || this.selectedCondition() == null);
    });

    protected onValueChange(): void {
        this.chip.set(this.value ?? null);
    }

    public validate(control: AbstractControl<ConditionChipValue>): ValidationErrors | null {
        const chip = control.value;
        if (chip != null && (this.selectedSource() == null || this.selectedCondition() == null)) {
            return {
                invalid: true,
            };
        }
        return null;
    }

    public removeChip(event?: Event): void {
        cancelEvent(event);
        if (this.disabled) {
            return;
        }
        this.triggerTouch();
        this.remove.emit();
    }

    /* Updates of the individual parts */

    public setSource(sourceId: string): void {
        const chip = this.chip();
        if (!chip || chip.source === sourceId) {
            return;
        }
        this.emitChip({ ...chip, source: sourceId }, chip.value);
    }

    public setCondition(conditionId: string): void {
        const chip = this.chip();
        if (!chip || chip.condition === conditionId) {
            return;
        }
        const next = this.conditions().find((condition) => condition.id === conditionId);
        const value = isValueCompatible(this.selectedCondition(), next) ? chip.value : getDefaultChipValue(next);
        this.emitChip({ ...chip, condition: conditionId }, value);
    }

    public setValue(value: ChipCompareValue): void {
        const chip = this.chip();
        if (!chip) {
            return;
        }
        this.emitChip(chip, value);
    }

    public setNumberValue(raw: string): void {
        this.setValue(this.parseEntry(raw, 'number'));
    }

    /** Adds an entry to a multi value. Empty, invalid and duplicate entries are ignored. */
    public addListEntry(raw: string): boolean {
        const entry = this.parseEntry(raw, this.valueType());
        if (entry == null || entry === '' || this.listValue().includes(entry)) {
            return false;
        }
        this.emitChip(this.chip(), [...this.listValue(), entry]);
        return true;
    }

    public removeListEntry(index: number, event?: Event): void {
        cancelEvent(event);
        if (this.disabled) {
            return;
        }
        this.emitChip(this.chip(), this.listValue().filter((_, i) => i !== index));
    }

    public toggleEnumEntry(id: string): void {
        const list = this.listValue();
        this.emitChip(this.chip(), list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id]);
    }

    /* Template helpers */

    /**
     * Commits the pending input of a multi value input.
     * The input is cleared afterwards, unless it contains an invalid number which the user has to correct.
     * Empty and duplicate entries are discarded, as there's nothing to correct.
     */
    public commitListInput(inputElement: HTMLInputElement, event?: Event): void {
        cancelEvent(event);
        const raw = inputElement.value;
        const added = this.addListEntry(raw);
        if (added || this.parseEntry(raw, this.valueType()) != null) {
            inputElement.value = '';
        }
    }

    /** Backspace in an empty multi value input removes the last entry. */
    public handleListBackspace(inputElement: HTMLInputElement): void {
        const list = this.listValue();
        if (inputElement.value === '' && list.length > 0) {
            this.removeListEntry(list.length - 1);
        }
    }

    /** Lets dropdown items be selected with the keyboard, as `gtx-dropdown-item` doesn't do that itself. */
    public handleItemKey(event: KeyboardEvent): void {
        if (event.key === 'Enter' || event.key === ' ') {
            cancelEvent(event);
            (event.target as HTMLElement).click();
        }
    }

    public inputWidth(value: unknown): number {
        return Math.max(MIN_INPUT_WIDTH, `${value ?? ''}`.length + 1);
    }

    public handleFocusIn(): void {
        this.focus.emit();
    }

    public handleFocusOut(event: FocusEvent): void {
        const host = event.currentTarget as HTMLElement;
        if (event.relatedTarget instanceof Node && host.contains(event.relatedTarget)) {
            return;
        }
        this.blur.emit();
        this.triggerTouch();
    }

    private emitChip(chip: Pick<ConditionChipValue, 'source' | 'condition'> | null, value: ConditionChipValue['value']): void {
        if (!chip || this.disabled) {
            return;
        }
        const next: ConditionChipValue = { source: chip.source, condition: chip.condition };
        if (value !== undefined) {
            next.value = value;
        }
        this.triggerChange(next);
    }

    private parseEntry(raw: string | null | undefined, type: ChipValueType | null): ChipListEntry | null {
        const trimmed = (raw ?? '').trim();
        if (type !== 'number') {
            return trimmed;
        }
        if (trimmed === '') {
            return null;
        }
        const parsed = Number(trimmed);
        return Number.isFinite(parsed) ? parsed : null;
    }
}
