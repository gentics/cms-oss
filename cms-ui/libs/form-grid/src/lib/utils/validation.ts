import {
    FormCondition,
    FormConditionAnd,
    FormConditionMatches,
    FormConditionNot,
    FormConditionOr,
    FormConditionSourceControl,
    FormElement,
    FormElementConfiguration,
    FormPage,
    FormSchemaProperties,
    FormSchemaProperty,
    FormSelectOptionValue,
    FormSettingConfiguration,
    FormSettingType,
    FormTypeConfiguration,
    FormUserOptionReference,
    I18nString,
} from '@gentics/cms-models';
import { getValueByPath } from '@gentics/common';
import {
    ElementEditTab,
    ElementTabValidation,
    ElementValidationSeverity,
    ElementValidationState,
    ElementViolation,
    ElementViolationType,
    ElementWarning,
    ElementWarningType,
    UNIQUE_ID_GLUE,
} from '../models';
import { isSettingVisible } from './conditions';

/** Translation keys for the validation messages */
export enum ValidationMessage {
    UNKNOWN_TYPE = 'form_grid.validation_unknown_type',
    MISSING_LABEL = 'form_grid.validation_missing_label',
    INVALID_CONDITION = 'form_grid.validation_invalid_condition',
    SETTING_REQUIRED = 'form_grid.validation_setting_required',
    SETTING_INVALID_VALUE = 'form_grid.validation_setting_invalid_value',
    DUPLICATE_ID = 'form_grid.validation_duplicate_id',
    NESTED_AGGREGATE = 'form_grid.validation_nested_aggregate',
    MISSING_TRANSLATION = 'form_grid.validation_missing_translation',
}

export interface FormValidationContext {
    /** The configuration of the form type */
    config: FormTypeConfiguration;
    /** All languages of the form */
    languages: string[];
    /** The root properties of the form schema (`schema.properties`) */
    schemaProperties: FormSchemaProperties;
    /** Flattened map of all schema properties, keyed by the unique element ID */
    schemaPropertiesMap: FormSchemaProperties;
}

interface ElementEntry {
    uniqueId: string;
    /** Unique ID of the aggregate this element is in, or an empty string if it is on the root level. */
    contextId: string;
    element: FormElement;
}

function hasText(value: unknown): boolean {
    return typeof value === 'string' ? value.trim().length > 0 : value != null;
}

function hasAnyTranslation(value: I18nString | null | undefined): boolean {
    return value != null && Object.values(value).some(hasText);
}

function isEmptyValue(value: unknown): boolean {
    if (value == null) {
        return true;
    }
    if (typeof value === 'string') {
        return value.trim().length === 0;
    }
    if (Array.isArray(value)) {
        return value.length === 0;
    }
    return false;
}

/**
 * Checks if the element (or any of its descendants) would result in an aggregate being nested within another aggregate.
 * @param element The element to check
 * @param insideAggregate If the element is (or would be) placed within an aggregate
 * @returns If an aggregate would be nested in another one
 */
export function hasNestedAggregate(element: FormElement | null | undefined, insideAggregate: boolean): boolean {
    if (element == null) {
        return false;
    }

    const isAggregate = element.type === 'aggregate';
    if (isAggregate && insideAggregate) {
        return true;
    }

    return (element.elements || []).some((child) => hasNestedAggregate(child, insideAggregate || isAggregate));
}

function collectElements(
    out: ElementEntry[],
    elements: FormElement[],
    parentAggregateId: string = '',
): void {
    for (const el of elements || []) {
        if (el == null) {
            continue;
        }
        const uniqueId = parentAggregateId ? `${parentAggregateId}${UNIQUE_ID_GLUE}${el.id}` : el.id;
        out.push({ uniqueId, contextId: parentAggregateId, element: el });

        if (Array.isArray(el.elements)) {
            // Same "context" handling as in the form-grid component: Aggregates are the new root for their children.
            collectElements(out, el.elements, el.type === 'aggregate' ? uniqueId : parentAggregateId);
        }
    }
}

/**
 * Resolves the control ID of a condition source to the unique ID of the referenced control.
 * Elements within an aggregate may reference controls in the same aggregate (context), as well as controls on the root level.
 * Elements on the root level may only reference root level controls (which includes aggregates themselves),
 * but not controls inside of an aggregate.
 * @returns The unique ID of the referenced control, or `null` if it can't be referenced.
 */
function resolveConditionControl(
    controlId: string,
    entry: ElementEntry,
    ctx: FormValidationContext,
): string | null {
    if (entry.contextId) {
        const contextUniqueId = `${entry.contextId}${UNIQUE_ID_GLUE}${controlId}`;
        if (ctx.schemaPropertiesMap?.[contextUniqueId] != null) {
            return contextUniqueId;
        }
    }

    return ctx.schemaProperties?.[controlId] != null ? controlId : null;
}

/** Keys of all conditions which compare the source value, i.E. which are actually computable. */
const COMPARISON_OPERATORS: string[] = [
    'equals',
    'matches',
    'contains',
    'includedIn',
    'biggerThan',
    'lowerThan',
    'empty',
    'visible',
    'disabled',
];

function isLogicListValid(
    conditions: FormCondition[],
    entry: ElementEntry,
    ctx: FormValidationContext,
): boolean {
    return Array.isArray(conditions)
      && conditions.length > 0
      && conditions.every((inner) => isConditionValid(inner, entry, ctx));
}

/**
 * Validates an element condition.
 * Element conditions may only reference controls (`source.control`), which have to be reachable
 * from the context of the element (see {@link resolveConditionControl}).
 */
function isConditionValid(
    condition: FormCondition,
    entry: ElementEntry,
    ctx: FormValidationContext,
): boolean {
    if (condition == null || typeof condition !== 'object') {
        return false;
    }

    /*
     * Logic conditions: They have to contain at least one inner condition, and all inner conditions have to be valid.
     * Since every leaf has to be a computable condition, this ensures that the logic condition is computable as well.
     */
    if ((condition as FormConditionAnd).and != null) {
        return isLogicListValid((condition as FormConditionAnd).and, entry, ctx);
    }
    if ((condition as FormConditionOr).or != null) {
        return isLogicListValid((condition as FormConditionOr).or, entry, ctx);
    }
    if ((condition as FormConditionNot).not != null) {
        return isConditionValid((condition as FormConditionNot).not, entry, ctx);
    }

    // Computable conditions: Need a comparison operator, and a valid source
    if (!COMPARISON_OPERATORS.some((op) => op in condition)) {
        return false;
    }

    const source = (condition as any).source as FormConditionSourceControl | null | undefined;
    const controlId = source?.control;
    if (!controlId) {
        return false;
    }

    const resolved = resolveConditionControl(controlId, entry, ctx);
    // Must exist, and an element may not reference itself
    if (resolved == null || resolved === entry.uniqueId) {
        return false;
    }

    if ((condition as FormConditionMatches).matches != null) {
        try {
            new RegExp((condition as FormConditionMatches).matches);
        } catch {
            return false;
        }
    }

    return true;
}

function getSettingValue(
    setting: FormSettingConfiguration,
    element: FormElement,
    schema: FormSchemaProperty | null | undefined,
): unknown {
    const path = setting.propertyPath || ['formGridOptions', setting.id];
    return getValueByPath(setting.backend ? schema : element, path);
}

/**
 * Checks if the value of the setting is valid.
 * @returns The message key of the issue, or `null` if the value is valid.
 */
function validateSettingValue(
    setting: FormSettingConfiguration,
    value: unknown,
    config: FormTypeConfiguration,
): ValidationMessage | null {
    switch (setting.type) {
        case FormSettingType.TRANSLATION:
            if (setting.required && !hasAnyTranslation(value as I18nString)) {
                return ValidationMessage.SETTING_REQUIRED;
            }
            return null;

        case FormSettingType.SELECT: {
            if (isEmptyValue(value)) {
                return setting.required ? ValidationMessage.SETTING_REQUIRED : null;
            }
            const allowed = new Set((setting.options || []).map((opt) => opt.value));
            const values = Array.isArray(value) ? value : [value];
            return values.every((val) => allowed.has(val as string)) ? null : ValidationMessage.SETTING_INVALID_VALUE;
        }

        case FormSettingType.USER: {
            const ref = (value as FormUserOptionReference | null)?.userReference;
            if (isEmptyValue(ref)) {
                return setting.required ? ValidationMessage.SETTING_REQUIRED : null;
            }
            const allowed = new Set((config.userOptions || []).map((opt) => opt.value));
            const values = Array.isArray(ref) ? ref : [ref];
            return values.every((val) => allowed.has(val)) ? null : ValidationMessage.SETTING_INVALID_VALUE;
        }

        default:
            if (setting.required && isEmptyValue(value)) {
                return ValidationMessage.SETTING_REQUIRED;
            }
            return null;
    }
}

function hasMissingTranslations(
    element: FormElement,
    schema: FormSchemaProperty | null | undefined,
    elementConfig: FormElementConfiguration,
    languages: string[],
): boolean {
    const elementOptions: Record<string, any> = element.formGridOptions || {};
    const schemaOptions: Record<string, any> = schema?.formGridOptions || {};
    const translatableSettings = (elementConfig.settings || []).filter((setting) => (
        setting.type === FormSettingType.TRANSLATION
        || setting.type === FormSettingType.OPTIONS
    ));

    return languages.some((lang) => {
        if (!hasText(element.label?.[lang])) {
            return true;
        }
        if (element.description != null && !hasText(element.description[lang])) {
            return true;
        }

        return translatableSettings.some((setting) => {
            const options = setting.backend ? schemaOptions : elementOptions;
            const value = options?.[setting.id];

            if (setting.type === FormSettingType.OPTIONS) {
                return ((value || []) as FormSelectOptionValue[]).some((option) => !hasText(option?.label?.[lang]));
            }
            // Empty translation settings which aren't required are not considered missing
            if (!hasAnyTranslation(value)) {
                return false;
            }
            return !hasText(value[lang]);
        });
    });
}

/** Creates a tab validation, where no tab has any validation entries */
export function createEmptyTabValidation(): ElementTabValidation {
    return {
        [ElementEditTab.DEFINITION]: null,
        [ElementEditTab.SETTINGS]: null,
        [ElementEditTab.TRANSLATIONS]: null,
    };
}

/** Sets the severity for the tab, if it is more severe than the current one (`alert` over `warning`). */
function markTab(tabs: ElementTabValidation, tab: ElementEditTab | null, severity: ElementValidationSeverity): void {
    if (tab == null || tabs[tab] === 'alert') {
        return;
    }
    tabs[tab] = severity;
}

/**
 * Determines in which edit-tab the setting is displayed, and can therefore be resolved.
 * * Definition: Backend (schema) settings, except translations. Only available for controls.
 * * Settings: Element settings, except translations. Also backend settings of blocks, as they have no definition tab.
 * * Translations: All translation settings.
 * @param setting The setting to check
 * @param hasDefinitionTab If the element has a definition tab (only controls)
 * @returns The tab in which the setting is displayed
 */
function getSettingTab(setting: FormSettingConfiguration, hasDefinitionTab: boolean): ElementEditTab {
    if (setting.type === FormSettingType.TRANSLATION) {
        return ElementEditTab.TRANSLATIONS;
    }
    return setting.backend && hasDefinitionTab ? ElementEditTab.DEFINITION : ElementEditTab.SETTINGS;
}

function validateElement(
    entry: ElementEntry,
    ctx: FormValidationContext,
): { violations: ElementViolation[]; warnings: ElementWarning[]; tabs: ElementTabValidation } {
    const { element, uniqueId } = entry;
    const violations: ElementViolation[] = [];
    const warnings: ElementWarning[] = [];
    const tabs = createEmptyTabValidation();

    const schema = ctx.schemaPropertiesMap[uniqueId] ?? null;
    const isControl = schema != null;
    const elementConfig: FormElementConfiguration | undefined = isControl
        ? ctx.config.controls?.[schema.type]
        : (element.formGridOptions?.type ? ctx.config.blocks?.[element.formGridOptions.type] : undefined);

    // Can't be resolved in any tab
    if (elementConfig == null) {
        violations.push({
            type: ElementViolationType.UNKNOWN_TYPE,
            message: ValidationMessage.UNKNOWN_TYPE,
        });
    }

    // Aggregates can't be placed within another aggregate (directly, or within a container of it).
    // Can't be resolved in any tab.
    if (element.type === 'aggregate' && entry.contextId) {
        violations.push({
            type: ElementViolationType.NESTED_AGGREGATE,
            message: ValidationMessage.NESTED_AGGREGATE,
        });
    }

    // Controls are displayed with their label to the user, therefore they require one
    if (isControl && !hasAnyTranslation(element.label)) {
        violations.push({
            type: ElementViolationType.MISSING_LABEL,
            message: ValidationMessage.MISSING_LABEL,
        });
        markTab(tabs, ElementEditTab.TRANSLATIONS, 'alert');
    }

    const condition = element.formGridOptions?.condition;
    if (condition != null && !isConditionValid(condition, entry, ctx)) {
        violations.push({
            type: ElementViolationType.INVALID_CONDITION,
            message: ValidationMessage.INVALID_CONDITION,
        });
        markTab(tabs, ElementEditTab.SETTINGS, 'alert');
    }

    // Without a config, we can't validate the settings or translations
    if (elementConfig == null) {
        return { violations, warnings, tabs };
    }

    for (const setting of (elementConfig.settings || [])) {
        // Settings which aren't visible can't be edited, and are therefore not validated
        if (!isSettingVisible(setting, elementConfig, element, schema)) {
            continue;
        }

        const message = validateSettingValue(setting, getSettingValue(setting, element, schema), ctx.config);
        if (message != null) {
            violations.push({
                type: ElementViolationType.INVALID_SETTING,
                message,
                settingId: setting.id,
                settingLabel: setting.labelI18n,
            });
            markTab(tabs, getSettingTab(setting, isControl), 'alert');
        }
    }

    if (hasMissingTranslations(element, schema, elementConfig, ctx.languages || [])) {
        warnings.push({
            type: ElementWarningType.MISSING_TRANSLATION,
            message: ValidationMessage.MISSING_TRANSLATION,
        });
        markTab(tabs, ElementEditTab.TRANSLATIONS, 'warning');
    }

    return { violations, warnings, tabs };
}

/**
 * Validates all elements of all pages.
 * @returns A map of the unique element ID (`contextId@elementId`, or just the ID for root elements)
 * to the validation state of the element.
 */
export function validateFormElements(
    pages: FormPage[] | null | undefined,
    ctx: FormValidationContext,
): Record<string, ElementValidationState> {
    const entries: ElementEntry[] = [];
    for (const page of (pages || [])) {
        collectElements(entries, page?.elements || []);
    }

    const idCount: Record<string, number> = {};
    for (const entry of entries) {
        idCount[entry.uniqueId] = (idCount[entry.uniqueId] || 0) + 1;
    }

    const result: Record<string, ElementValidationState> = {};

    for (const entry of entries) {
        const { violations, warnings, tabs } = validateElement(entry, ctx);

        if (idCount[entry.uniqueId] > 1) {
            violations.push({
                type: ElementViolationType.DUPLICATE_ID,
                message: ValidationMessage.DUPLICATE_ID,
            });
        }

        // Elements with duplicate IDs share the same entry, so the issues are merged.
        const existing = result[entry.uniqueId];
        if (existing != null) {
            if ('violations' in existing) {
                violations.push(...existing.violations.filter((v) => v.type !== ElementViolationType.DUPLICATE_ID));
            }
            warnings.push(...existing.warnings.filter((w) => !warnings.some((other) => other.type === w.type)));
            for (const [tab, severity] of Object.entries(existing.tabs) as [ElementEditTab, ElementValidationSeverity | null][]) {
                if (severity != null) {
                    markTab(tabs, tab, severity);
                }
            }
        }

        result[entry.uniqueId] = violations.length === 0
            ? { valid: true, warnings, tabs }
            : { valid: false, violations, warnings, tabs };
    }

    return result;
}

/** Checks if all provided element validations are valid. */
export function isFormValid(validations: Record<string, ElementValidationState>): boolean {
    return Object.values(validations || {}).every((state) => state.valid);
}
