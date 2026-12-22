import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { I18nService } from '@gentics/cms-components';
import { FormCondition, FormElement, FormSchema } from '@gentics/cms-models';
import {
    BaseFormElementComponent,
    ChipCondition,
    ChipSource,
    ConditionChipValue,
    createConditionChipValue,
} from '@gentics/ui-core';
import { UNIQUE_ID_GLUE } from '../../models';

/** The condition types which can currently be edited with this input. */
const CONDITION_EQUALS = 'equals';
const CONDITION_VISIBLE = 'visible';

/**
 * Maps a stored element condition to the chip value.
 * @returns `null` if there's no condition, and `undefined` if the condition can't be displayed
 * by the chip (logic conditions, other comparison types, or non-control sources).
 */
export function conditionToChipValue(condition: FormCondition | null | undefined): ConditionChipValue | null | undefined {
    if (condition == null) {
        return null;
    }

    const control = (condition as any).source?.control;
    if (typeof control !== 'string') {
        return undefined;
    }

    if (CONDITION_EQUALS in condition) {
        return {
            source: control,
            condition: CONDITION_EQUALS,
            value: condition.equals == null ? '' : `${condition.equals}`,
        };
    }

    if (CONDITION_VISIBLE in condition) {
        return {
            source: control,
            condition: CONDITION_VISIBLE,
            value: condition.visible !== false,
        };
    }

    return undefined;
}

/**
 * Maps the chip value back to an element condition.
 */
export function chipValueToCondition(value: ConditionChipValue | null | undefined): FormCondition | null {
    if (value == null) {
        return null;
    }

    const source = { control: value.source };
    if (value.condition === CONDITION_VISIBLE) {
        return { source, visible: value.value !== false };
    }

    return { source, equals: (value.value as string) ?? '' };
}

@Component({
    selector: 'gtx-form-condition-input',
    templateUrl: './form-condition-input.component.html',
    styleUrls: ['./form-condition-input.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false,
})
export class FormConditionInputComponent extends BaseFormElementComponent<FormCondition> {

    private readonly i18n = inject(I18nService);

    public readonly schema = input.required<FormSchema>();
    public readonly element = input.required<FormElement>();
    public readonly elementMap = input.required<Record<string, FormElement>>();
    /** ID of the aggregate the element is in. Any other value (root container ID or `null`) means the root level. */
    public readonly contextId = input<string | null>(null);

    /** Only used to re-compute the translated labels whenever the language changes. */
    private readonly language = toSignal(this.i18n.onLanguageChange(), {
        initialValue: this.i18n.getCurrentLanguage(),
    });

    /**
     * All other controls of the form, which the condition may refer to:
     * The root level controls, and for elements within an aggregate also the controls of the same aggregate.
     */
    public readonly sources = computed<ChipSource[]>(() => {
        this.language();
        const elementMap = this.elementMap();
        const ownId = this.element()?.id;
        const rootProperties = this.schema()?.properties || {};
        const contextId = this.contextId();
        const aggregateProperties = (contextId != null ? rootProperties[contextId]?.properties : null) || {};

        const toSources = (keys: string[], prefix: string): ChipSource[] => keys
            // Can't have itself as an option
            .filter((key) => key !== ownId && elementMap[`${prefix}${key}`] != null)
            .map((key) => ({
                id: key,
                label: this.i18n.fromObject(elementMap[`${prefix}${key}`].label) || key,
            }));

        return [
            ...toSources(Object.keys(rootProperties), ''),
            ...toSources(Object.keys(aggregateProperties), `${contextId}${UNIQUE_ID_GLUE}`),
        ];
    });

    public readonly conditions = computed<ChipCondition[]>(() => {
        this.language();

        return [
            {
                id: CONDITION_EQUALS,
                label: this.i18n.instant('form_grid.condition_type_equals'),
                valueType: 'string',
            },
            {
                id: CONDITION_VISIBLE,
                label: this.i18n.instant('form_grid.condition_type_visible'),
                valueType: 'boolean',
            },
        ];
    });

    public readonly chipValue = signal<ConditionChipValue | null>(null);

    /** If the current condition can't be displayed/edited by the chip. */
    public readonly unsupported = signal(false);

    protected override onValueChange(): void {
        const mapped = conditionToChipValue(this.value);
        this.unsupported.set(mapped === undefined);
        this.chipValue.set(mapped ?? null);
    }

    /** Creates a new condition for the selected source, with the first condition type. */
    public addCondition(sourceId: string | null): void {
        const condition = this.conditions()[0];
        if (this.disabled || sourceId == null || condition == null) {
            return;
        }
        this.triggerTouch();
        this.triggerChange(chipValueToCondition(createConditionChipValue(sourceId, condition)));
    }

    public updateChip(value: ConditionChipValue | null): void {
        this.triggerChange(chipValueToCondition(value));
    }

    public clearCondition(): void {
        this.triggerTouch();
        this.triggerChange(null);
    }
}
