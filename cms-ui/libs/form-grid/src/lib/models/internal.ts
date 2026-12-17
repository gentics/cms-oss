import { FormElement, FormSchemaProperty, FormSelectOptionValue, I18nString } from '@gentics/cms-models';

export const ELEMENT_MIME = 'application/x-form-grid-element';
export const CLIPBOARD_MIME = 'application/x-formgrid-clipboard';
export const CLIPBOARD_STORAGE_KEY = 'formgrid-clipboard';

/**
 * String which is used as "glue"/join chars for separating container- and element-id
 */
export const UNIQUE_ID_GLUE = '@';

export const ATTR_CONTAINER_ID = 'data-drop-container-id';
export const ATTR_ELEMENT_ID = 'data-element-id';
export const ATTR_CONTEXT_ID = 'data-context-id';
export const ATTR_ELEMENT_IS_CONTROL = 'data-is-control';
export const ATTR_ELEMENT_IS_BLOCK = 'data-is-block';

export interface FormGridClipboardData {
    element: FormElement;
    elementSchema?: FormSchemaProperty;
    /** Schema properties of all nested child elements, keyed by their original element ID */
    childSchemas?: Record<string, FormSchemaProperty>;
    formId: number | null;
    formType: string;
    formName: string;
}

export interface ElementMoveData {
    elementId: string | null;
    contextId: string | null;
    elementType: string;
    inserting: boolean;
    /**
     * If the element which is being inserted (from the palette) is an aggregate.
     * Only relevant when `inserting` is `true`, as otherwise the element itself can be checked.
     */
    aggregate?: boolean;
}

export interface ElementSelectionEvent {
    elementId: string;
    contextId: string;
}

export interface ElementContainerMoveEvent {
    pageIndex: number;
    elementId: string;
    fromContainerId: string;
    fromContextId: string;
    toContainerId: string;
    toContextId: string;
    targetIndex: number;
}

export interface ElementInterPageMoveEvent {
    elementId: string;
    fromPage: number;
    toPage: number;
}

export interface DefaultableFormSelectOptionValue extends FormSelectOptionValue {
    /**
     * Internally used to determine which labels are to be defaulted to the value.
     * This is needed as there's otherwise no way to distinguish a label from a user,
     * and one that has been defaulted.
     */
    // eslint-disable-next-line @typescript-eslint/naming-convention
    _defaulted?: string[];
}

/** The tabs in which an element can be edited */
export enum ElementEditTab {
    DEFINITION = 'definition',
    SETTINGS = 'settings',
    TRANSLATIONS = 'translations',
}

/** Severity of the validation entries, from most to least severe */
export type ElementValidationSeverity = 'alert' | 'warning';

/**
 * The most severe validation entry per edit-tab, i.E. in which tab something has to be resolved.
 * `null` if the tab doesn't have any entries.
 */
export type ElementTabValidation = Record<ElementEditTab, ElementValidationSeverity | null>;

export type ElementValidationState = ({ valid: true } | {
    valid: false;
    violations: ElementViolation[];
}) & ({
    warnings: ElementWarning[];
    /** The validation state for each edit-tab, in which the violations/warnings can be resolved */
    tabs: ElementTabValidation;
});

export interface BaseElementValidation {
    /** error message to be displayed for the user with details. */
    message: string;
}

export interface ElementSettingValidation {
    /** The ID of the setting which is having an issue */
    settingId: string;
    /** The label of the setting */
    settingLabel: I18nString;
}

export enum ElementViolationType {
    /** If the type of the element could not be determined */
    UNKNOWN_TYPE,
    /** If the element has no label set */
    MISSING_LABEL,
    /** If the configured condition is invalid (usually broken reference) */
    INVALID_CONDITION,
    /** If a setting has an issue (usually broken reference) */
    INVALID_SETTING,
    /** If the ID of the element is duplicated */
    DUPLICATE_ID,
    /** If the element is an aggregate, which is placed within another aggregate (directly or within a container) */
    NESTED_AGGREGATE,
}

export enum ElementWarningType {
    /** If the form has at least one missing translation */
    MISSING_TRANSLATION,
}

interface BaseElementViolation extends BaseElementValidation {
    type: ElementViolationType;
}

/**
 * A violation is for when the element is (potentially) broken, and requires fixing.
 */
export type ElementViolation = BaseElementViolation | (BaseElementValidation & {
    type: ElementViolationType.INVALID_SETTING;
} & ElementSettingValidation);

/**
 * Warnings are for when it's an issue that's not causing major issues,
 * but may cause the form to look/behave weirdly.
 */
export interface ElementWarning extends BaseElementValidation {
    type: ElementWarningType;
}
