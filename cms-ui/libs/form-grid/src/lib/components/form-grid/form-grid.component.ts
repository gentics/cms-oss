import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    computed,
    effect,
    HostListener,
    input,
    model,
    OnDestroy,
    OnInit,
    output,
    signal,
} from '@angular/core';
import { I18nNotificationService, I18nService } from '@gentics/cms-components';
import {
    FormElement,
    FormPage,
    FormSchema,
    FormSchemaProperties,
    FormSchemaProperty,
    FormTypeConfiguration,
    FormUISchema,
    I18nString,
} from '@gentics/cms-models';
import { cancelEvent } from '@gentics/common';
import { BaseComponent, ISortableEvent, SortableGroup } from '@gentics/ui-core';
import { TranslateStore } from '@ngx-translate/core';
import { v4 as uuidV4 } from 'uuid';
import {
    CLIPBOARD_MIME,
    CLIPBOARD_STORAGE_KEY,
    ElementContainerMoveEvent,
    ElementInterPageMoveEvent,
    ElementMoveData,
    ElementSelectionEvent,
    ElementValidationState,
    ElementEditTab,
    ElementTabValidation,
    ElementValidationSeverity,
    FormGridClipboardData,
    FormGridEditMode,
    FormGridViewMode,
    UNIQUE_ID_GLUE,
} from '../../models';
import { createEmptyTabValidation, hasNestedAggregate, isFormValid, validateFormElements } from '../../utils/validation';

/**
 * Checks if the schema property is an aggregate.
 * Determined by the control configuration of the property type, as the type name itself can be freely chosen.
 * Falls back to the type name `aggregate` (convention), in case the type isn't configured (anymore).
 */
function isAggregateProperty(prop: FormSchemaProperty, config: FormTypeConfiguration | null | undefined): boolean {
    const controlConfig = config?.controls?.[prop.type];
    if (controlConfig != null) {
        return controlConfig.aggregate === true;
    }
    return prop.type === 'aggregate';
}

function addPropertiesToMap(
    data: FormSchemaProperties,
    properties: FormSchemaProperties,
    config: FormTypeConfiguration | null | undefined,
    parentAggregateId: string = '',
): void {
    const entries = Object.entries(properties || {});
    for (const [propId, prop] of entries) {
        const uniquePropId = parentAggregateId ? `${parentAggregateId}${UNIQUE_ID_GLUE}${propId}` : propId;

        if (data[uniquePropId]) {
            console.error(`A schema property with ID ${uniquePropId} already exists in the properties map, which indicates that properties with the same ID are duplicated!`);
        }
        data[uniquePropId] = prop;

        if (prop.properties != null && typeof prop.properties === 'object') {
            addPropertiesToMap(
                data,
                prop.properties,
                config,
                // If it's an aggregate, use this as new "root", otherwise it might be that one or more containers are inside the aggregate,
                // and we can't override the aggregate-id then.
                isAggregateProperty(prop, config) ? uniquePropId : parentAggregateId,
            );
        }
    }
}

function groupElementsToMaps(pages: FormPage[], rootId: string): {
    elementMap: Record<string, FormElement>;
    parentMap: Record<string, string>;
} {
    const elementMap: Record<string, FormElement> = {};
    const parentMap: Record<string, string> = {};

    pages = pages || [];
    for (const page of pages) {
        addElementsToMaps(elementMap, parentMap, page.elements || [], rootId, rootId);
    }

    return {
        elementMap,
        parentMap,
    };
}

function addElementsToMaps(
    elementMap: Record<string, FormElement>,
    parentMap: Record<string, string>,
    elements: FormElement[],
    parentId: string,
    rootId: string,
    parentAggregateId: string = '',
): void {
    for (const el of elements) {
        const uniqueElId = parentAggregateId ? `${parentAggregateId}${UNIQUE_ID_GLUE}${el.id}` : el.id;

        if (elementMap[uniqueElId]) {
            console.error(`An element with ID ${uniqueElId} already exists in the elements map, which indicates that elements with the same ID are duplicated!`);
        }
        elementMap[uniqueElId] = el;
        parentMap[uniqueElId] = parentId;

        if (Array.isArray(el.elements)) {
            addElementsToMaps(
                elementMap,
                parentMap,
                el.elements,
                el.id,
                rootId,
                // If it's an aggregate, use this as new "root", otherwise it might be that one or more containers are inside the aggregate,
                // and we can't override the aggregate-id then.
                el.type === 'aggregate' ? uniqueElId : parentAggregateId,
            );
        }
    }
}

function moveNestedElement(
    currentContainerId: null | string,
    entries: FormElement[],
    element: FormElement,
    fromId: string,
    toId: string,
    targetIndex: number,
    parentInfo: { removed: boolean; added: boolean } = { removed: false, added: false },
): { removed: boolean; added: boolean } {
    let removed = parentInfo.removed;
    let added = parentInfo.added;

    if (currentContainerId === fromId) {
        const idx = entries.findIndex((inner) => inner.id === element.id);
        if (idx !== -1) {
            entries.splice(idx, 1);
            removed = true;
        }
    }
    if (currentContainerId === toId) {
        entries.splice(targetIndex, 0, element);
        added = true;
    }

    // eslint-disable-next-line @typescript-eslint/prefer-for-of
    for (let i = 0; i < entries.length; i++) {
        if (removed && added) {
            break;
        }
        const cur = entries[i];
        if (!cur.elements) {
            continue;
        }
        const res = moveNestedElement(cur.id, cur.elements, element, fromId, toId, targetIndex, { removed, added });
        removed = removed || res.removed;
        added = added || res.added;
    }

    return { removed, added };
}

/**
 * Recursively walks the element tree to find the element with the matching ID and replaces it.
 * The existing children (`.elements`) of the matched node are preserved so an edit on a
 * container's settings cannot accidentally wipe its children.
 */
function replaceElementInTree(
    elementsContextId: string,
    elements: FormElement[],
    replaceContextId: string,
    replaceId: string,
    replacement: FormElement,
    fullReplace: boolean = false,
): boolean {
    for (let i = 0; i < elements.length; i++) {
        if (elements[i].id === replaceId && elementsContextId === replaceContextId) {
            if (fullReplace) {
                elements[i] = replacement;
            } else {
                elements[i] = {
                    ...replacement,
                    elements: elements[i].elements ?? replacement.elements,
                };
            }
            return true;
        }

        if (
            Array.isArray(elements[i].elements)
            && replaceElementInTree(
                elements[i].type === 'aggregate' ? elements[i].id : elementsContextId,
                elements[i].elements,
                replaceContextId,
                replaceId,
                replacement,
            )
        ) {
            return true;
        }
    }

    return false;
}

/** Icons to display in the edit-tab for the validation severity */
const TAB_VALIDATION_ICONS: Record<ElementValidationSeverity, string> = {
    alert: 'error',
    warning: 'warning',
};

@Component({
    selector: 'gtx-form-grid',
    templateUrl: './form-grid.component.html',
    styleUrls: ['./form-grid.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false,
})
export class FormGridComponent extends BaseComponent implements OnInit, OnDestroy {

    public readonly ELEMENT_ROOT_CONTAINER_ID = uuidV4();
    public readonly EditTabs = ElementEditTab;
    public readonly FormGridEditMode = FormGridEditMode;
    public readonly FormGridViewMode = FormGridViewMode;

    public readonly paletteGroup: SortableGroup = {
        name: 'form-palette',
        pull: 'clone',
        put: false,
    };

    /* INPUTS / OUTPUTS
     * ===================================================================== */

    /** The config for this form-grid */
    public readonly config = input.required<FormTypeConfiguration>();
    /** Which mode this form-grid operates in. */
    public readonly mode = input.required<FormGridEditMode>();
    /** All languages of the current form */
    public readonly languages = input.required<string[]>();

    /** Schema of the current form */
    public readonly schema = model.required<FormSchema>();
    /** UI-Schema of the current form */
    public readonly uiSchema = model.required<FormUISchema>();
    /** Index of the currently viewed form page */
    public readonly pageIndex = model.required<number>();
    /** Which content to display */
    public readonly viewMode = input.required<FormGridViewMode>();

    /** The ID of the form currently being edited */
    public readonly formId = input<number | null>(null);
    /** The type of the form currently being edited */
    public readonly formType = input<string>('');
    /** The name of the form currently being edited */
    public readonly formName = input<string>('');
    /** The ID of the flow for this form */
    public readonly flowId = input.required<string>();
    /** If the form is fully valid */
    public readonly valid = output<boolean>();

    /* PAGE & VIEW
     * ===================================================================== */

    /** All currently visible items, i.E. all elements from the current form page */
    public readonly elements = computed<FormElement[]>(() => {
        return this.uiSchema()?.pages?.[this.pageIndex()]?.elements || [];
    });

    /** A flattened map of all schema properties to access them easier. */
    public readonly schemaPropertiesMap = computed<FormSchemaProperties>(() => {
        const data: FormSchemaProperties = {};

        addPropertiesToMap(data, this.schema().properties, this.config());

        return data;
    });

    /**
     * Internal computed to compute the data once and separate them with `elementMap`, `elementParentMap`, and `contextMap`
     */
    private readonly elementsGroupData = computed(() => {
        return groupElementsToMaps(this.uiSchema()?.pages, this.ELEMENT_ROOT_CONTAINER_ID);
    });

    /** Mapping of unique element ID to each element in a flat map for the current page */
    public readonly elementMap = computed<Record<string, FormElement>>(() => {
        const data = this.elementsGroupData();
        return data.elementMap;
    });

    /**
     * A map to get the ID of the parent an element relates to.
     */
    public readonly elementParentMap = computed(() => {
        const data = this.elementsGroupData();
        return data.parentMap;
    });

    /**
     * Set of type-names which refer to controls
     */
    public readonly controlTypeNames = computed(() => {
        return new Set<string>(Object.keys(this.config().controls));
    });

    /** The type of the current element which is being dragged. If null, then nothing is being dragged right now. */
    public elementMoving = signal<ElementMoveData | null>(null);

    /* PAGE EDITING
     * ===================================================================== */

    /** Index of the page currently being edited in the sidebar (null = none) */
    public readonly editingPageIndex = signal<number | null>(null);
    /** Selected language for page name editing */
    public readonly selectedPageLanguage = signal<string>('');
    /** Which tab the editing sidebar (right one) currently is displayed. */
    public readonly editingSidebarTab = signal<ElementEditTab>(ElementEditTab.DEFINITION);
    /** The page currently being edited */
    public readonly editingPage = computed<FormPage | null>(() => {
        const idx = this.editingPageIndex();
        return idx == null ? null : (this.uiSchema()?.pages?.[idx] ?? null);
    });

    /** If the left sidebar is expanded */
    public readonly leftSidebarExpanded = signal(true);
    /** If the right sidebar is expanded */
    public readonly rightSidebarExpanded = signal(false);

    /* VALIDATION
     * ===================================================================== */

    /**
     * Validation state of every element in the form (all pages), keyed by the unique element ID
     * (same keys as in {@link elementMap}).
     */
    public readonly elementValidations = computed<Record<string, ElementValidationState>>(() => {
        return validateFormElements(this.uiSchema()?.pages, {
            config: this.config(),
            languages: this.languages(),
            schemaProperties: this.schema()?.properties || {},
            schemaPropertiesMap: this.schemaPropertiesMap(),
        });
    });

    /** If all elements of the form are valid */
    public readonly formValid = computed<boolean>(() => isFormValid(this.elementValidations()));

    /* SELECTION & EDITING
     * ===================================================================== */

    /** The ID of the current selected element. */
    public readonly selectedElementId = signal<string | null>(null);
    /**
     * The ID of the context the element resides in. Either the ROOT id,
     * or the ID of the Aggregate it connects to.
     */
    public readonly selectedElementContextId = signal<string | null>(null);

    /** The computed unique ID used for lookups in the {@link elementMap} and {@link schemaPropertiesMap} */
    public readonly selectedElementUniqueId = computed<string | null>(() => {
        const id = this.selectedElementId();
        const context = this.selectedElementContextId();

        if (id == null) {
            return null;
        }

        return context == null || context === this.ELEMENT_ROOT_CONTAINER_ID
            ? id
            : `${context}${UNIQUE_ID_GLUE}${id}`;
    });

    /** The active language that is being viewed/edited */
    public readonly activeLanguage = signal<string | null>(null);

    /** The currently selected element, which may be getting edited. */
    public readonly selectedElement = computed(() => {
        const id = this.selectedElementUniqueId();
        const map = this.elementMap() || {};
        return id == null ? undefined : map[id];
    });

    /** The schema definition of the selected element (if it has one) */
    public readonly selectedElementSchema = computed(() => {
        const id = this.selectedElementUniqueId();
        const map = this.schemaPropertiesMap() || {};
        return id == null ? undefined : map[id];
    });

    /** Which type the element is */
    public readonly selectedElementType = computed(() => {
        const element = this.selectedElement();
        const schema = this.selectedElementSchema();

        if (element == null) {
            return null;
        }

        return schema == null ? element.formGridOptions.type : schema.type;
    });

    /** The configuration of the currently selected element */
    public readonly selectedElementConfiguration = computed(() => {
        const element = this.selectedElement();
        const schema = this.selectedElementSchema();
        const config = this.config();

        if (element == null) {
            return undefined;
        }

        return schema == null
            ? (config.blocks || {})[element.formGridOptions.type]
            : config.controls[schema.type];
    });

    /** The validation state of the currently selected element */
    public readonly selectedElementValidation = computed<ElementValidationState | null>(() => {
        const id = this.selectedElementUniqueId();
        return id == null ? null : (this.elementValidations()[id] ?? null);
    });

    /** The validation severity per edit-tab of the selected element */
    public readonly tabValidation = computed<ElementTabValidation>(() => {
        return this.selectedElementValidation()?.tabs ?? createEmptyTabValidation();
    });

    /** The icon for each edit-tab, based on the validation of it */
    public readonly tabIcons = computed<Record<ElementEditTab, string>>(() => {
        const validation = this.tabValidation();
        return {
            [ElementEditTab.DEFINITION]: validation[ElementEditTab.DEFINITION] ? TAB_VALIDATION_ICONS[validation[ElementEditTab.DEFINITION]] : '',
            [ElementEditTab.SETTINGS]: validation[ElementEditTab.SETTINGS] ? TAB_VALIDATION_ICONS[validation[ElementEditTab.SETTINGS]] : '',
            [ElementEditTab.TRANSLATIONS]: validation[ElementEditTab.TRANSLATIONS] ? TAB_VALIDATION_ICONS[validation[ElementEditTab.TRANSLATIONS]] : '',
        };
    });

    /** CSS classes for the edit-tabs, to style the validation icon of each tab */
    public readonly tabValidationClasses = computed<string[]>(() => {
        return Object.entries(this.tabValidation())
            .filter(([, severity]) => severity != null)
            .map(([tab, severity]) => `tab-validation-${tab}-${severity}`);
    });

    /* RESIZE
     * ===================================================================== */

    /** If the editor is currently resizing an element */
    public resizeActive = false;

    /* CONSTRUCTOR
     * ===================================================================== */

    constructor(
        changeDetector: ChangeDetectorRef,
        private i18n: I18nService,
        private translateStore: TranslateStore,
        private notification: I18nNotificationService,
    ) {
        super(changeDetector);
        effect(() => {
            this.valid.emit(this.formValid());
        });
    }

    /* HOOKS
     * ===================================================================== */

    public ngOnInit(): void {
        if (this.languages().length > 0) {
            this.activeLanguage.set(this.languages()[0]);
        } else {
            // Just in case as fallback, but should never happen
            this.activeLanguage.set(this.i18n.getCurrentLanguage());
        }
    }

    public override ngOnDestroy(): void {
        super.ngOnDestroy();
    }

    /* CLIPBOARD
     * ===================================================================== */

    @HostListener('document:copy', ['$event'])
    handleCopyEvent(event: ClipboardEvent): void {
        const element = this.selectedElement();
        if (element == null) {
            return;
        }

        // Don't intercept copy when the user is working in an input field
        const activeEl = document.activeElement;
        const isEditable = activeEl instanceof HTMLInputElement
          || activeEl instanceof HTMLTextAreaElement
          || activeEl?.getAttribute('contenteditable') === 'true';

        if (isEditable) {
            return;
        }

        // nested child elements
        const childSchemas: Record<string, FormSchemaProperty> = {};
        // Children of aggregates are already part of the aggregates schema
        if (Array.isArray(element.elements) && element.type !== 'aggregate') {
            this.collectChildSchemas(element.elements, this.selectedElementContextId(), childSchemas);
        }

        const data: FormGridClipboardData = {
            element: structuredClone(element),
            elementSchema: this.selectedElementSchema() ? structuredClone(this.selectedElementSchema()) : undefined,
            childSchemas: Object.keys(childSchemas).length > 0 ? structuredClone(childSchemas) : undefined,
            formId: this.formId(),
            formType: this.formType(),
            formName: this.formName(),
        };

        const json = JSON.stringify(data);

        try {
            event.clipboardData?.setData(CLIPBOARD_MIME, json);
            event.preventDefault();
        } catch {
            localStorage.setItem(CLIPBOARD_STORAGE_KEY, json);
        }

        this.notification.show({
            message: 'form_grid.copy_element_success',
            translationParams: {
                name: this.i18n.fromObject(element.label),
            },
            type: 'success',
        });
    }

    @HostListener('document:paste', ['$event'])
    handlePasteEvent(event: ClipboardEvent): void {
        if (this.mode() !== FormGridEditMode.FULL || this.disabled === true) {
            return;
        }

        const activeEl = document.activeElement;
        const isEditable = activeEl instanceof HTMLInputElement
          || activeEl instanceof HTMLTextAreaElement
          || activeEl?.getAttribute('contenteditable') === 'true';

        if (isEditable) {
            return;
        }

        let json = event.clipboardData?.getData(CLIPBOARD_MIME);
        if (!json) {
            json = localStorage.getItem(CLIPBOARD_STORAGE_KEY) ?? '';
        }

        if (!json) {
            return;
        }

        let clipboardData: FormGridClipboardData;
        try {
            clipboardData = JSON.parse(json);
        } catch {
            return;
        }

        if (!clipboardData?.element) {
            return;
        }

        event.preventDefault();

        // Validate matching form type
        if (clipboardData.formType && clipboardData.formType !== this.formType()) {
            this.notification.show({
                message: 'form_grid.paste_form_type_mismatch',
                translationParams: {
                    sourceType: clipboardData.formType,
                },
                type: 'warning',
            });
            return;
        }

        const targetContextId = this.resolvePasteTargetContextId();
        const targetIsAggregate = targetContextId !== this.ELEMENT_ROOT_CONTAINER_ID;

        // Aggregates may not be nested in other aggregates, so abort before anything is changed
        if (hasNestedAggregate(clipboardData.element, targetIsAggregate)) {
            this.notification.show({
                message: 'form_grid.paste_nested_aggregate',
                translationParams: {
                    name: this.i18n.fromObject(clipboardData.element.label),
                },
                type: 'warning',
            });
            return;
        }

        const pastedElement = structuredClone(clipboardData.element);
        this.reassignElementIds(pastedElement);
        pastedElement.uiSchemaPage = this.pageIndex();

        // Insert schema properties for the pasted element and its children into the properties of the target context
        const schemaCopy = structuredClone(this.schema());
        if (schemaCopy.properties == null) {
            schemaCopy.properties = {};
        }

        let targetProperties = schemaCopy.properties;
        if (targetIsAggregate) {
            const aggregateSchema = schemaCopy.properties[targetContextId];
            if (aggregateSchema == null) {
                console.error(`Could not find the schema of aggregate "${targetContextId}" to paste the element into`);
                return;
            }
            if (aggregateSchema.properties == null || typeof aggregateSchema.properties !== 'object') {
                aggregateSchema.properties = {};
            }
            targetProperties = aggregateSchema.properties;
        }

        if (this.insertPastedSchemas(
            clipboardData.element,
            pastedElement,
            targetProperties,
            clipboardData.elementSchema ?? null,
            clipboardData.childSchemas ?? {},
            null,
        )) {
            this.updateSchema(schemaCopy);
        }

        const pageElements = structuredClone(this.elements());
        const selected = this.selectedElement();

        if (selected != null) {
            // If container, paste at the end of the container
            if (Array.isArray(selected.elements)) {
                const updatedSelected = structuredClone(selected);
                updatedSelected.elements.push(pastedElement);

                if (replaceElementInTree(
                    this.ELEMENT_ROOT_CONTAINER_ID,
                    pageElements,
                    this.selectedElementContextId(),
                    updatedSelected.id,
                    updatedSelected,
                    true,
                )) {
                    this.updatePageElements(pageElements);
                }
            } else {
                // Insert after selected element of current page
                const selectedIndex = this.findElementIndex(pageElements, selected.id);
                if (selectedIndex !== -1) {
                    pageElements.splice(selectedIndex + 1, 0, pastedElement);
                } else {
                    pageElements.push(pastedElement);
                }
                this.updatePageElements(pageElements);
            }
        } else {
            // to end of current page
            pageElements.push(pastedElement);
            this.updatePageElements(pageElements);
        }

        this.setSelectedElement({
            elementId: pastedElement.id,
            contextId: targetContextId,
        });

        this.notification.show({
            message: 'form_grid.paste_element_success',
            translationParams: {
                name: this.i18n.fromObject(pastedElement.label),
            },
            type: 'success',
        });
    }

    public onPaletteStart(event: ISortableEvent): void {
        const type = event.item.getAttribute('data-element-type');
        if (type == null) {
            return;
        }
        this.elementMoving.set({
            elementId: null,
            contextId: null,
            elementType: type,
            inserting: true,
            aggregate: event.item.getAttribute('data-container-type') === 'aggregate',
        });
    }

    public onPaletteEnd(_event: ISortableEvent): void {
        this.elementMoving.set(null);
    }

    /**
     * Assigns new UUIDs to the element and all nested child elements.
     * Returns a map of old ID -> new ID for schema remapping.
     */
    private reassignElementIds(element: FormElement): Record<string, string> {
        const idMap: Record<string, string> = {};
        this.reassignElementIdsRecursive(element, idMap);
        return idMap;
    }

    private reassignElementIdsRecursive(element: FormElement, idMap: Record<string, string>): void {
        const oldId = element.id;
        element.id = uuidV4();
        idMap[oldId] = element.id;

        if (Array.isArray(element.elements)) {
            for (const child of element.elements) {
                this.reassignElementIdsRecursive(child, idMap);
            }
        }
    }

    /**
     * Collects the schemas of all (nested) children, which are in the same context as the copied element.
     * Children of aggregates are skipped, as these are already part of the aggregates schema (`properties`).
     * @param elements The children to collect the schemas from
     * @param contextId The context the elements are in (root or aggregate ID)
     * @param out The map to write the schemas into, keyed by element ID
     */
    private collectChildSchemas(
        elements: FormElement[],
        contextId: string | null,
        out: Record<string, FormSchemaProperty>,
    ): void {
        const schemaMap = this.schemaPropertiesMap() || {};
        const isRoot = contextId == null || contextId === this.ELEMENT_ROOT_CONTAINER_ID;

        for (const child of elements) {
            const childSchema = schemaMap[isRoot ? child.id : `${contextId}${UNIQUE_ID_GLUE}${child.id}`];
            if (childSchema) {
                out[child.id] = childSchema;
            }

            if (Array.isArray(child.elements) && child.type !== 'aggregate') {
                this.collectChildSchemas(child.elements, contextId, out);
            }
        }
    }

    /**
     * Determines the context (root or aggregate ID) the pasted element would be inserted into.
     * Mirrors the insertion logic of {@link handlePasteEvent}: Only if the selected element is a container/aggregate,
     * the pasted element is inserted into it. Otherwise it's inserted on the root level of the page.
     */
    private resolvePasteTargetContextId(): string {
        const selected = this.selectedElement();
        if (selected == null || !Array.isArray(selected.elements)) {
            return this.ELEMENT_ROOT_CONTAINER_ID;
        }

        // Aggregates can only be on the root level, therefore the ID is also the context ID for the children
        if (selected.type === 'aggregate') {
            return selected.id;
        }

        return this.selectedElementContextId() ?? this.ELEMENT_ROOT_CONTAINER_ID;
    }

    /**
     * Recursively inserts the schema properties of a pasted element (and its children) into the target properties.
     * The original element (from the clipboard) and the pasted element (with new IDs) have the same structure,
     * so they are walked in parallel to map the schemas to the new IDs.
     * @param original The element as it is in the clipboard (with the original IDs)
     * @param pasted The element which is going to be inserted (with the new IDs)
     * @param targetProperties The schema properties object to insert the schemas into
     * @param ownSchema The schema of the `original` element, if known
     * @param childSchemas Schemas of elements in the clipboard, keyed by original ID (outside of aggregates)
     * @param aggregateProperties If inside of a copied aggregate, the schema properties of it (keyed by original ID)
     * @returns If at least one schema property has been inserted
     */
    private insertPastedSchemas(
        original: FormElement,
        pasted: FormElement,
        targetProperties: FormSchemaProperties,
        ownSchema: FormSchemaProperty | null,
        childSchemas: Record<string, FormSchemaProperty>,
        aggregateProperties: FormSchemaProperties | null,
    ): boolean {
        let inserted = false;
        let childTarget = targetProperties;
        let childAggregateProperties = aggregateProperties;

        if (ownSchema != null) {
            const newSchema = structuredClone(ownSchema);
            newSchema.formPage = this.pageIndex();

            if (original.type === 'aggregate') {
                // The children are re-inserted with their new IDs
                newSchema.properties = {};
                childTarget = newSchema.properties;
                childAggregateProperties = ownSchema.properties || {};
            }

            targetProperties[pasted.id] = newSchema;
            inserted = true;
        }

        const originalChildren = original.elements || [];
        const pastedChildren = pasted.elements || [];

        for (let i = 0; i < originalChildren.length; i++) {
            const originalChild = originalChildren[i];
            const pastedChild = pastedChildren[i];
            if (originalChild == null || pastedChild == null) {
                continue;
            }

            const childSchema = childAggregateProperties != null
                ? childAggregateProperties[originalChild.id]
                : childSchemas[originalChild.id];

            inserted = this.insertPastedSchemas(
                originalChild,
                pastedChild,
                childTarget,
                childSchema ?? null,
                childSchemas,
                childAggregateProperties,
            ) || inserted;
        }

        return inserted;
    }

    /**
     * Finds the index of an element by ID in a flat list (top-level only).
     */
    private findElementIndex(elements: FormElement[], id: string): number {
        return elements.findIndex((el) => el.id === id);
    }

    /* IMPLEMENTATION
     * ===================================================================== */

    /**
     * The mode which is applied to the template and all child components.
     * A disabled form-grid may not be edited at all, and behaves therefore the same as {@link FormGridEditMode.NONE}.
     */
    public get effectiveMode(): FormGridEditMode {
        return this.disabled === true ? FormGridEditMode.NONE : this.mode();
    }

    public setResizing(flag: boolean): void {
        this.resizeActive = flag;
    }

    public toggleLeftSidebar(): void {
        this.leftSidebarExpanded.update((val) => !val);
    }

    public toggleRightSidebar(): void {
        this.rightSidebarExpanded.update((val) => !val);
    }

    public updatePageElements(elements: FormElement[]): void {
        if (
            this.mode() === FormGridEditMode.NONE
            || this.disabled === true
        ) {
            return;
        }

        // Keep backing data structures in sync for both root and nested drops.
        const copy = structuredClone(this.uiSchema());
        copy.pages[this.pageIndex()].elements = elements;
        this.uiSchema.set(copy);
    }

    public updateSchema(schema: FormSchema): void {
        if (
            this.mode() === FormGridEditMode.NONE
            || this.disabled === true
        ) {
            return;
        }

        this.schema.set(schema);
    }

    public moveElementToContainer(event: ElementContainerMoveEvent): void {
        if (
            this.mode() === FormGridEditMode.NONE
            || this.disabled === true
        ) {
            return;
        }

        const uniqueElId = event.fromContextId == null || event.fromContextId === this.ELEMENT_ROOT_CONTAINER_ID
            ? event.elementId
            : `${event.fromContextId}${UNIQUE_ID_GLUE}${event.elementId}`;

        const element = this.elementMap()[uniqueElId];

        // If the elements couldn't be properly determined
        if (!element) {
            return;
        }

        // Safety net (the drag is already blocked in the UI): Aggregates may not be nested in other aggregates
        if (
            event.toContextId != null
            && event.toContextId !== this.ELEMENT_ROOT_CONTAINER_ID
            && hasNestedAggregate(element, true)
        ) {
            return;
        }

        const copy = structuredClone(this.uiSchema());

        // Moving between containers can only be done within the same page, therefore safe
        const page = copy.pages[event.pageIndex];

        // Go through all elements (and nested ones), to find the from/to container elements in the page,
        // then update the elements within that.
        const { removed, added } = moveNestedElement(
            this.ELEMENT_ROOT_CONTAINER_ID,
            page.elements,
            element,
            event.fromContainerId,
            event.toContainerId,
            event.targetIndex,
        );

        if (!removed) {
            console.warn(`While moving element ${element.id} from ${event.fromContainerId} to ${event.toContainerId}, it could not be removed from the source container`);
        }
        if (!added) {
            console.warn(`While moving element ${element.id} from ${event.fromContainerId} to ${event.toContainerId}, it could not be added from the target container`);
        }

        // Only apply the move if it could be done completely, so the element never gets lost
        if (!removed || !added) {
            return;
        }

        this.uiSchema.set(copy);

        if (event.fromContextId !== event.toContextId) {
            // Since the element now has been moved within the ui-schema, we also have to check if we need
            // to move it in the schema as well
            this.schema.update((schema) => {
                const copy = structuredClone(schema);

                let schemaProp: FormSchemaProperty;

                // First we remove it from the current parent element
                if (event.fromContextId === this.ELEMENT_ROOT_CONTAINER_ID) {
                    schemaProp = copy.properties[event.elementId];
                    delete copy.properties[event.elementId];
                } else {
                    const parentProp = copy.properties[event.fromContextId];
                    if (parentProp?.properties != null) {
                        schemaProp = parentProp.properties[event.elementId];
                        delete parentProp.properties[event.elementId];
                    }
                }

                // Not a control element, no moving required
                if (schemaProp == null) {
                    return schema;
                }

                // Now we need to add it to the new parent
                if (event.toContextId === this.ELEMENT_ROOT_CONTAINER_ID) {
                    copy.properties[event.elementId] = schemaProp;
                } else {
                    const parentProp = copy.properties[event.toContextId];
                    if (parentProp == null) {
                        console.error(`Could not determine the target schema parent ${event.toContextId} while moving element ${event.elementId}`);
                        return schema;
                    }
                    if (parentProp.properties == null || typeof parentProp.properties !== 'object') {
                        parentProp.properties = {};
                    }
                    parentProp.properties[event.elementId] = schemaProp;
                }

                return copy;
            });
        }
    }

    public moveElementBetweenPages(event: ElementInterPageMoveEvent): void {
        const copy = structuredClone(this.uiSchema());
        const fromElements = copy.pages[event.fromPage]?.elements;
        if (!fromElements) {
            return;
        }
        const idx = fromElements.findIndex((el) => el.id === event.elementId);
        if (idx === -1) {
            return;
        }
        const [element] = fromElements.splice(idx, 1);
        element.uiSchemaPage = event.toPage;
        copy.pages[event.toPage].elements.push(element);
        this.uiSchema.set(copy);
        this.elementMoving.set(null);
        this.clearSelectedElement();

        // Hacky workaround, as updating the ui-schema and the page at the same time,
        // doesn't properly refresh the computed value correctly, and makes the element not
        // appear in the new page.
        setTimeout(() => {
            this.pageIndex.set(event.toPage);
        });
    }

    public upsetElementChanges(data: FormElement): void {
        if (
            this.mode() === FormGridEditMode.NONE
            || this.disabled === true
        ) {
            return;
        }

        const pageElements = structuredClone(this.elements());
        if (replaceElementInTree(
            this.ELEMENT_ROOT_CONTAINER_ID,
            pageElements,
            this.selectedElementContextId(),
            this.selectedElementId(),
            data,
        )) {
            this.updatePageElements(pageElements);
        }
    }

    public updateElementSchema(elementSchema?: FormSchemaProperty): void {
        if (
            elementSchema == null
            || this.mode() === FormGridEditMode.NONE
            || this.disabled === true
        ) {
            return;
        }

        const elementId = this.selectedElementId();
        const contextId = this.selectedElementContextId();

        if (!elementId) {
            return;
        }

        const currentSchema = this.schema();

        if (!currentSchema?.properties) {
            return;
        }

        const copy = structuredClone(currentSchema);
        const context = contextId == null || contextId === this.ELEMENT_ROOT_CONTAINER_ID
            ? copy
            : copy.properties[contextId];

        if (context.properties[elementId] != null) {
            Object.assign(context.properties[elementId], elementSchema);
            this.updateSchema(copy);
            return;
        }

        for (const innerProp of Object.values(context.properties)) {
            if (innerProp.properties?.[elementId] != null) {
                Object.assign(innerProp.properties[elementId], elementSchema);
                this.updateSchema(copy);
                return;
            }
        }
    }

    setSelectedElement(data?: ElementSelectionEvent | null, event?: Event): void {
        cancelEvent(event);

        if (data == null || data.elementId == null) {
            this.clearSelectedElement();
            return;
        }

        const contextId = data.contextId;
        const uniqueElId = contextId == null || contextId === this.ELEMENT_ROOT_CONTAINER_ID
            ? data.elementId
            : `${contextId}${UNIQUE_ID_GLUE}${data.elementId}`;

        this.editingPageIndex.set(null);

        const el = this.elementMap()[uniqueElId];

        // If we have no element to select, clear the selection
        if (el == null) {
            this.clearSelectedElement();
            return;
        }

        const blockType = el.formGridOptions?.type || null;
        const elementSchema = this.schemaPropertiesMap()[uniqueElId] || null;
        const controlConfig = elementSchema
            ? this.config().controls[elementSchema?.type]
            : null;
        const blockConfig = blockType
            ? this.config().blocks?.[blockType] || null
            : null;

        // If we have no configuration, we can't do anything with the element
        if (!controlConfig && !blockConfig) {
            this.clearSelectedElement();
            return;
        }

        // If we had no element before, then the sidebar should be open fully
        if (this.selectedElementId() == null) {
            this.rightSidebarExpanded.set(true);
        }

        // If the tab is set to be definition, but we don't have any, we default the
        // tab to settings instead.
        if (!elementSchema && this.editingSidebarTab() === ElementEditTab.DEFINITION) {
            this.editingSidebarTab.set(ElementEditTab.SETTINGS);
        }

        this.selectedElementId.set(data.elementId);
        this.selectedElementContextId.set(contextId);
    }

    public startEditPage(index: number): void {
        this.selectedPageLanguage.set(this.languages()[0] ?? '');
        this.clearSelectedElement();

        // Pre-fill pagename with the default "Page N" label if the page has no name yet
        const page = this.uiSchema().pages[index];
        const hasName = page?.pagename && Object.values(page.pagename).some((v) => !!v);
        if (!hasName) {
            const pageNum = index + 1;
            const fallback = this.i18n.instant('form_grid.page_untitled', { ['number']: pageNum });
            const copy = structuredClone(this.uiSchema());
            const filled: I18nString = {};
            for (const lang of this.languages()) {
                const langTrans = this.translateStore.getTranslations(lang) as any;
                const template: string | undefined = langTrans?.['form_grid']?.['page_untitled'];
                filled[lang] = template
                    ? template.replace(/\{\{number\}\}/g, String(pageNum))
                    : fallback;
            }
            copy.pages[index].pagename = filled;
            this.uiSchema.set(copy);
        }

        this.editingPageIndex.set(index);
        this.rightSidebarExpanded.set(true);
    }

    public stopEditPage(): void {
        this.editingPageIndex.set(null);
    }

    public updateEditingPageName(value: I18nString | null): void {
        if (
            this.mode() === FormGridEditMode.NONE
            || this.disabled === true
        ) {
            return;
        }

        const idx = this.editingPageIndex();
        if (idx == null) {
            return;
        }
        const copy = structuredClone(this.uiSchema());
        copy.pages[idx].pagename = value ?? {};
        this.uiSchema.set(copy);
    }

    public clearSelectedElement(): void {
        this.selectedElementId.set(null);
        this.selectedElementContextId.set(null);
        this.editingPageIndex.set(null);
        this.editingSidebarTab.set(ElementEditTab.DEFINITION);
    }

    public changeEditingTab(tab: ElementEditTab): void {
        this.editingSidebarTab.set(tab);
    }
}
