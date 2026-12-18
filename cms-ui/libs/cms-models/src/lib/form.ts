/* eslint-disable jsdoc/no-undefined-types */
import { I18nString } from './common';
import { FormCondition } from './form-conditions';
import { InheritableItem, ItemVersion } from './item';
import { Raw } from './type-util';
import { User } from './user';

/**
 * Slight variation of the FormSelectOption, which is used in the Configuration.
 * Here only the label is called without the I18n-Suffix, as to be consistent within the form
 * data, since the suffix is only used in the configuration.
 */
export interface FormSelectOptionValue {
    value: string;
    label: I18nString;
}

export interface EditableFormProperties {
    /**
     * The name of the form
     */
    name: string;
    /**
     * Description of the form
     */
    description: string;
    /**
     * The languages the form supports.
     */
    languages: string[];
    /**
     * The content/data of the form
     */
    data: Partial<EditableFormData>;
}

/** How many columns (of a 12 column grid) a form may span. */
export type FormWidth = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

/* eslint-disable @stylistic/quote-props */
export interface EditableFormData {
    /**
     * The id of the flow of the form, which is defined in the configuration.
     */
    flowId: string;
    /**
     * The template setting for this form. Usually used to create a different styling
     * for the same configuration.
     */
    templateContext?: string;
    /**
     * The schema definition of the form
     */
    schema: FormSchema;
    /**
     * The ui-schema definition of the form
     */
    'ui-schema': FormUISchema;
    /**
     * The ID of the captcha to use for this form.
     */
    captchaId?: string;
    /**
     * The values of the form settings, which are defined in the form type configuration.
     * Values of settings with a `propertyPath` are stored at that path in the form data instead.
     */
    formSettings?: Record<string, unknown>;

    /* INTERNAL FORMS
     * ===================================================================== */

    /**
     * The URLs mapped by the language, where to redirect to,
     * when a user has successfully submitted the form.
     * Must be null/empty if {@link successPageId}/{@link successNodeId} is used.
     */
    successUrl: I18nString;
    /**
     * The ID of the page, where to redirect to,
     * when a user has successfully submitted the form.
     * Must be null/0 if {@link successUrl} is used.
     * Must be used with {@link successNodeId}.
     */
    successPageId: number;
    /**
     * The ID of the node in which {@link successPageId} is to be loaded from.
     */
    successNodeId: number;
    /**
     * The email address which should receive the administrator emails.
     */
    adminEmailAddress: string;
    /**
     * The email-template to use when sending an email to the administrator addresses.
     * Emails to the administrator are sent whenever a user submits a form.
     * Must be null/empty if {@link adminEmailPageId}/{@link adminEmailNodeId} is used.
     */
    adminEmailTemplate: string;
    /**
     * The page to use when sending an email to the administrator addresses.
     * Emails to the administrator are sent whenever a user submits a form.
     * Must be null/0 if {@link adminEmailTemplate} is used.
     * Must be used with {@link adminEmailNodeId}.
     */
    adminEmailPageId: number;
    /**
     * The ID of the node in which {@link adminEmailPageId} is to be loaded from.
     */
    adminEmailNodeId: number;
    /**
     * The subject of the email which is send to an administrator, configurable per language.
     * Emails to the administrator are sent whenever a user submits a form.
     */
    adminEmailSubject: I18nString;
}
/* eslint-enable @stylistic/quote-props */

export interface Form extends InheritableItem, EditableFormProperties {
    /**
     * Which type of item this is.
     */
    readonly type: 'form';
    /**
     * The folderId in which the form resides in
     */
    readonly folderId: number;
    /**
     * The form-type of the form. Used to identify which form-configuration
     * has has to be used for this form.
     * May only be edited when creating a new form.
     */
    readonly formType: string;
    /**
     * The translated name of `formType` to display to the user directly
     */
    readonly formTypeName: string;
    /**
     * Whether the form is modified (the last version of the form is not the currently published one)
     */
    readonly modified: boolean;
    /**
     * Whether the form has time management set or not.
     */
    readonly planned: boolean;
    /**
     * Whether the form is in queue for being published or taken offline
     */
    readonly queued: boolean;
    /**
     * Whether the form is currently online.
     */
    readonly online: boolean;
    /**
     * Whether this form is a master form.
     */
    readonly master: boolean;
    /**
     * True if the form is locked.
     */
    readonly locked: boolean;
    /**
     * The user who published the forms most recent version
     */
    readonly publisher?: User<Raw>;
    /**
     * Publish Date as a Unix timestamp.
     */
    readonly pdate?: number;
    /**
     * Unix timestamp, since when the form is locked, or -1 if it is not locked.
     */
    readonly lockedSince: number;
    /**
     * User, who locked the form.
     */
    readonly lockedBy?: User<Raw>;
    /**
     * The currently set time management for the form.
     */
    readonly timeManagement: FormTimeManagement;
    /**
     * Most recent version of the Form.
     */
    readonly version: ItemVersion;

    /* EXTERNAL FORMS
     * ===================================================================== */

    /**
     * The foreign/external ID of an external form.
     */
    readonly externalId?: string;
    /**
     * The foreign/external Version of an external form.
     */
    readonly externalVersion?: string;
}

export type FormInNode = Form & { nodeId: number };

export type FormStatus = 'published' | 'edited' | 'offline' | 'queue' | 'timeframe' | 'publishat';

/** Time Management of forms */
export interface FormTimeManagement {

    /** Unix timestamp at which the form will be published */
    at: number;

    /** Unix timestamp at which the form will be taken offline  */
    offlineAt: number;

    /** Queued time management for publishing the form */
    queuedPublish?: FormQueuedActionPublish;

    /** Queued time management for taking the form offline */
    queuedOffline?: FormQueuedActionTakeOffline;

    /** Form Version that will be published at the timestamp */
    version?: FormVersion;

    /* The user that planned to publish */
    futurePublisher?: User;

    /* The user that planned to upublish */
    futureUnpublisher?: User;
}

/** Superinterface for queued FormTimeManagement actions/ */
export interface FormQueuedAction {

    /** Unix timestamp at which the form shall be published/taken offline */
    at: number;

    /** User who put the form into the queue */
    user: User<Raw>;

}

/** Queued time management for taking a form offline */
export interface FormQueuedActionTakeOffline extends FormQueuedAction { }

/** Queued time management for publishing a form */
export interface FormQueuedActionPublish extends FormQueuedActionTakeOffline {

    /** Form Version that will be published at the timestamp */
    version: FormVersion;

}

export interface FormQueuedActionRequestPublishAt {
    at: number;
    alllang: boolean;
    keepVersion: boolean;
}

export interface FormQueuedActionRequestTakeOfflineAt {
    at: number;
    alllang: boolean;
}

export interface FormQueuedActionRequestClear {
    form: {
        id: number;
    };
    unlock: boolean;
    clearPublishAt?: boolean;
    clearOfflineAt?: boolean;
}

/**
 * Represents a form version in the CMS
 * https://www.gentics.com/Content.Node/cmp8/guides/restapi/json_FormVersion.html
 */
export interface FormVersion {
    /** Version number */
    // eslint-disable-next-line id-blacklist
    number: string;

    /** Version timestamp */
    timestamp: number;

    /** Editor of the version */
    editor: User<Raw>;
}

export interface FormDownloadInfo {
    /** If the download has been created/ready to download. */
    downloadReady: boolean;
    /** If the download is still being created. */
    requestPending: boolean;
    /** The UUID of the download when it's ready. */
    downloadUuid?: string;
    /** ISO Date string for when the download has been created. */
    downloadTimestamp?: string;
    /** Optional error */
    error?: string;
}

export interface FormInterchangeData {
    formID: string;
    version?: string;
    hasValidationErrors: boolean;
    hasErrors: boolean;

    possibleValueSets: FormValueSet[];
    properties: Record<string, FormPropertyData>;
    currentPage?: number;
}

export interface FormValueSet {
    possibleValueSetID: string;
    possibleValues: FormValueSetEntry[];
}

export interface FormValueSetEntry {
    identifier: string;
    displayName: string;
}

export interface FormPropertyData {
    renderingType?: string;
    possibleValueSetID?: string;
    visible: boolean;
    editable: boolean;
    name: string;
    value: unknown;
}

export interface FormSchema {
    /**
     * The Key of the form? Basically the ID
     * @deprecated Use `form.externalId` or `form.globalId` instead
     */
    key: string;
    /**
     * The version of the form
     * @deprecated Use `form.externalVersion` instead
     */
    version: string;
    /**
     * The property/control definitions of this form.
     * The key is the ID of the control.
     */
    properties: FormSchemaProperties;
}

export interface FormUserOptionReference {
    userReference: string | string[];
}

export interface FormUISchema {
    /**
     * The Key of the form? Basically the ID
     * @deprecated Use `form.externalId` or `form.globalId` instead
     */
    key: string;
    /**
     * The version of the form
     * @deprecated Use `form.externalVersion` instead
     */
    version: string;
    /**
     * How many columns the form should span.
     * The name is intentionally all lowercase, as this is what formgen and the forms-plugin expect.
     * Formgen falls back to `8` if it isn't set.
     */
    formwidth?: FormWidth;
    /**
     * The pages of this form, which define the layout and the setting-values of the elements
     */
    pages: FormPage[];
}

export type FormSchemaProperties = Record<string, FormSchemaProperty>;

export interface FormSchemaProperty {
    /**
     * The type of this property
     */
    type: string;
    /**
     * The name of the property, only visible to the editor
     */
    name?: string;
    /**
     * If changes to this property have to sync with the backend.
     * Usually used if other properties depend on it (validation/visibility),
     * or because the value should be cached (in case if the user disconnects).
     */
    updateOnChange?: boolean;
    /**
     * Validation settings for this property.
     */
    validation?: FormPropertyValidation;
    /**
     * If this property is mandatory to fill out by a user.
     */
    mandatory?: boolean;
    /**
     * If the value is a multi-value (example: a multi-select)
     */
    isList?: boolean;
    /**
     * If the property value is to be handled "raw".
     * No further information available however, what exactly that means.
     */
    isRaw?: boolean;
    /**
     * Unknown
     */
    formPage?: number;
    /**
     * Options of the form-grid which are only for backend evaluation
     */
    formGridOptions?: {
        /**
         * The options of a select/cataloge
         */
        selectOptions?: FormSelectOptionValue[];
        /**
         * The default value for the component.
         * Used only in internal forms.
         */
        defaultValue?: unknown;
    };

    /*
     * Type Specific settings
     */

    /**
     * If this control is for date inputs, if only dates instead
     * of date-time should be selectable.
     */
    dateOnly?: boolean;
    /**
     * For numbers, which unit the number value should represent.
     */
    unit?: FormPropertyUnit;
    /**
     * For numbers, how many fraction digits are supported.
     * i.E: 2 = 0.01, 5 = 0.00001, 0 = 0 (integers only)
     */
    precision?: number;
    /**
     * How many characters need to be entered before a search can be used.
     */
    searchReferenceValueMinLength?: number;
    /**
     * How many characters need to be entered before a autocomplete can be used.
     */
    autoCompleteMinLength?: number;
    /**
     * For nested properties (aggregate).
     * Which sub-properties this property manages.
     */
    properties?: FormSchemaProperties;
    /**
     * Custom defined properties via custom settings
     */
    [key: string]: any;
}

export interface FormPage {
    /**
     * The name of the page, which is displayed to the editor and user.
     */
    pagename: I18nString;
    /**
     * The elements which are to be displayed in order.
     */
    elements: FormElement[];
}

export interface FormElement {
    /**
     * The ID of this element.
     * If this element is a control/property, then it has to be the ID of the property.
     */
    id: string;
    /**
     * Which type of element it is.
     *
     * * `property`: Single leaf-element, which may render a control or block.
     * * `aggregate`: Sub-form, which aggregates the sub-form data as value.
     * * `container`: Container/Group element, which doesn't do anything on it's own. Used for
     * styling and grouping conditions.
     */
    type: 'property' | 'aggregate' | 'container';
    /**
     * The label of this element in all languages.
     */
    label: I18nString;
    /**
     * The description of this element in all languages.
     */
    description?: I18nString;
    /**
     * If a user uploads a CSV which contains this element's ID,
     * that the value of the CSV can be used to fill in this element's value.
     */
    csvUploadEnabled?: boolean;
    /**
     * Options from the Form Grid
     */
    formGridOptions?: FormGridOptions;
    /**
     * Sub-Elements, when this is a container block or a aggregate container.
     */
    elements?: FormElement[];
    /**
     * On which page this element belongs to
     */
    uiSchemaPage: number;
    /**
     * Unknown
     */
    editModeDialogFormID?: string;
    /**
     * Custom defined properties via custom settings
     */
    [key: string]: any;
}

export type ImageObjectFit = 'contain' | 'cover' | 'fill' | 'none' | 'scale-down';
export type ImageAlign = 'start' | 'center' | 'end' | 'stretch';

export interface FormGridImageOptions {
    /** URL to the image */
    url: string;
    /** Which (max) width the image should have */
    width?: number | 'auto';
    /** Which (max) height the image should have */
    height?: number | 'auto';
    objectFit?: ImageObjectFit;
    align?: ImageAlign;
    alt: I18nString;
    caption?: I18nString;
}

export interface FormGridOptions {
    /** The type of the element */
    type: string;
    /**
     * Condition which needs to match in order for this element to be available.
     * Currently only equals is supported, while the definition for other conditions
     * already exists.
     */
    condition?: FormCondition;
    /**
     * If this element is marked as hidden.
     * If it is, then it should be disregarded entirely and only exists to keep data around.
     * Usually these elements are filtered out in the backend so they don't even reach formgen.
     */
    hidden?: boolean;
    /**
     * How many columns this element should use in the grid
     */
    numberOfColumns?: number;
    /**
     * How many rows this element should use in the grid
     */
    numberOfRows?: number;
    /**
     * How many lines (textarea) should be displayed
     */
    numberOfLines?: number;
    /** @deprecated Will be removed */
    hideListicons?: boolean;

    disableAdd?: boolean;
    disableDelete?: boolean;
    showFilter?: boolean;
    showOnlyFirstLine?: boolean;
    value?: I18nString;
    valueSummary?: I18nString;
    replacementText?: boolean;
    ocr?: boolean;
    button?: boolean;
    buttonIsPrimary?: boolean;
    radio?: boolean;
    radioColumns?: number;
    dropdown?: boolean;

    numbersAfterPoint?: string;
    commaSeperator?: string;
    thousandsSeperatorCharacter?: string;
    thousandsSeperator?: boolean;
    currency?: string;
    numberPlaceholder?: string;
    numberStep?: number;

    fileExtensionsNotAllowed?: string[];

    alignment?: 'left' | 'center' | 'right';

    alignmentUnit?: 'left' | 'center' | 'right';

    tableRowMaxLineHeight?: number;
    tableColumnWidthOptimized?: boolean;

    buttonDisplayStyle?: 'icon' | 'text' | 'icontext';

    /**
     * If a overlay/popup modal should be shown before/after editing this element.
     */
    overlayOptions?: {
        isShowOverlay: boolean;
        texts: {
            textPre: I18nString;
            textPost: I18nString;
        };
    };

    image?: FormGridImageOptions;
    inForm?: boolean;
    inSummary?: boolean;

    /**
     * Custom defined properties via custom settings
     */
    [key: string]: any;
}

/**
 * Settings for number values, which define how a unit (i.E. kg/m/W/€/...) are to be displayed.
 * Defined as a placeholder for now, as the structure is yet to be determined.
 */
export interface FormPropertyUnit {}

export interface FormPropertyValidation {
    maxValue?: number;
    minValue?: number;
    maxLength?: number;
    minLength?: number;
    regexValidation?: {
        regex: string;
        errorMessage: I18nString;
    };
}

export interface FormgridType {
    name: string;
    value: string;
    options?: any;
}
