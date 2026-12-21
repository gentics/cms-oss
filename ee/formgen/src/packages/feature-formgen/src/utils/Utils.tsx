import type {
  ComputableFormCondition,
  FormCompareValue,
  FormCondition,
  FormConditionAnd,
  FormConditionBiggerThan,
  FormConditionContains,
  FormConditionDisabled,
  FormConditionEmpty,
  FormConditionEquals,
  FormConditionIncludedIn,
  FormConditionLowerThan,
  FormConditionMatches,
  FormConditionNot,
  FormConditionOr,
  FormConditionSource,
  FormConditionSourceControl,
  FormConditionVisible,
} from '@gentics/cms-models';
import {
  IData,
  ISchema,
  IFeatures,
  ISchemaFields,
  IDataFields,
  IElementType,
  IFeaturesConfig,
  IFormElement,
  ITranslationSet,
  FormState,
  IDataFieldProperties,
  ISchemaFieldProperties,
  UIState,
  IPossibleValue,
  IValidation,
  IFormPage,
  IErrorMessage,
  IDataAggregationListInitialEntry,
  IDataAggregationListInitialEntryValue,
  IForm,
  IFirstErrorElementInfo,
  IFormGridOptions,
  CaptchaConfig,
  RawCaptchaConfig,
  FriendlyCaptchaMode,
  reCaptchaMode,
  IFormFlowClass,
  FormSettings,
} from '../types/interfaces';
import JsonPath from 'jsonpath';
import { StatesToUpdateEnum } from '../constants/enums/StateToUpdateEnum';
import { RestService } from '../services/RestService';
import { updateOnChange } from './FormEventsUtils';
import * as overlayUtils from './OverlayUtils';
import { FormGridElementTypes } from '../custom/ElementTypes';
import { Platform } from 'react-native';
import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import { PluginNameEnum } from '../constants/enums/PluginNameEnum';

export function isFeatureActive(
  featureName: string,
  stateFeatures: IFeatures,
): boolean {
  return Boolean(stateFeatures?.hasOwnProperty(featureName));
}

export function getFeatureActive(
  featureName: string,
  stateFeatures: IFeatures,
): IFeaturesConfig {
  return stateFeatures?.[featureName] ?? {};
}

export function getCorrectANCulture(lng: string, features: IFeatures): string {
    // If full culture is already provided (e.g. "de-AT"), just return it
    if (lng && lng.length > 2) return lng;

    // Otherwise, resolve the best matching locale from feature_languages
    let locales: string[] = [];
    const lngFeature = getFeatureActive('feature_languages', features);

    if (lngFeature?.languages && Array.isArray(lngFeature.languages)) {
      locales = lngFeature.languages as string[];
    } else {
      // sensible defaults
      locales = ['en-AT', 'de-AT'];
    }

    let localeLng: string | null = null;
    for (const locale of locales) {
      if (locale.startsWith(lng)) {
        localeLng = locale;
      }
    }

    if (localeLng == null) {
      console.warn(
        'There is no locale in the list of available languages (' +
          locales.toString() +
          ') for the current language (' +
          lng +
          ')',
      );
      localeLng = lng; // fallback to short language
    }

    return localeLng;
  }

export function getI18nTextStr(
  culture: string,
  elem?: ITranslationSet,
): string {
  if (!elem) return '';
  if (!culture) culture = 'de-CH';
  if (elem[culture]) return elem[culture];
  if (culture.length > 2) culture = culture.substring(0, 2);
  if (elem[culture]) return elem[culture];
  // Fallback: find first key that starts with the base language (e.g. 'de' → 'de-AT')
  const fallbackKey = Object.keys(elem).find((k) => k.startsWith(culture + '-'));
  return (fallbackKey ? elem[fallbackKey] : '') || '';
}

export function getI18nText(state: FormState, elem: ITranslationSet): string {
  return getI18nTextStr(state.culture, elem);
}

export function isFormGridType(ElemTyp: IElementType): boolean {
  return Object.values(FormGridElementTypes).includes(ElemTyp);
}

/*
 * return the number of pages a form has
 * return -1 if a form is of type report (Suchformulare)
 * progress for Suchformulare is not displayed because they are based on one page
 */
export function getFormPagesLengthForDisplay(formState: FormState): number {
  if (formState.schema.formType === 'report') return -1;
  return formState.form.pages?.length ?? 0;
}

/*
 * screens that show the progress display when showProgress is not configured
 */
const SCREENS_WITH_PROGRESS_BY_DEFAULT = [
  'FormScreen',
  'SummaryScreen',
  'PaymentScreen',
];

/*
 * read a boolean flow variable of a flow step
 * the CMS may deliver the value as a real boolean or as a string, both are accepted
 * returns undefined if the variable is missing or holds no interpretable value
 */
export function getFlowFlag(
  step: IFormFlowClass | undefined,
  name: string,
): boolean | undefined {
  const value = step?.variables?.find((x) => x.name === name)?.value;
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return undefined;
}

/*
 * decide whether the progress display is shown for a flow step
 * if showProgress is configured, only that value counts - the screen type is
 * then not taken into account at all
 * without configuration the screen type decides (SCREENS_WITH_PROGRESS_BY_DEFAULT)
 */
export function shouldShowProgress(step: IFormFlowClass | undefined): boolean {
  const configured = getFlowFlag(step, 'showProgress');
  if (configured !== undefined) return configured;
  return SCREENS_WITH_PROGRESS_BY_DEFAULT.includes(step?.reactClass ?? '');
}

/**
 * Get an entry in form data
 *
 * @param data formdata
 * @param jsonpath jsonpath for element to be retrieved
 * @param id property id for element to be retrieved - preferable this is used as it is faster
 * @returns
 */
export function getElementByJsonPath(
  data: IData,
  jsonpath: string,
  id?: string,
): IDataFieldProperties | null {
  // optimize performance by first trying to get element by id
  if (id && jsonpath.indexOf('.values') === -1) {
    const elementFromDataById = data.properties?.[id];
    if (elementFromDataById) {
      return elementFromDataById;
    }
  }
  if (jsonpath != null && jsonpath !== '') {
    let res = JsonPath.value(data, jsonpath);
    if (res) {
      return res;
    }
  }
  return null;
}

/**
 * get the Element from data by id. - this is quick
 * if unsuccessful, use jsonpath - this is slow
 *
 */
export function getElementByIdOrJsonPath(
  data: IData,
  jsonpath: string,
  id?: string,
) {
  if (id && jsonpath && jsonpath.indexOf('.value') === -1) {
    return data.properties?.[id];
  }
  return getElementByJsonPath(data, jsonpath);
}

export function getVisible(formState: FormState, jsonpath: string) {
  const elementState = getElementByJsonPath(formState.data, jsonpath);
  if (elementState != null && typeof elementState.visible !== 'undefined') {
    return elementState.visible;
  }
  //@TODO check default visibility
  return true;
}

/* TYPE GUARDS */

function isNumber(value: any): value is number {
  return value != null && typeof value === 'number' && !Number.isNaN(value) && Number.isFinite(value);
}

function isAndCondition(condition: FormCondition): condition is FormConditionAnd {
  return Array.isArray((condition as FormConditionAnd).and);
}

function isOrCondition(condition: FormCondition): condition is FormConditionOr {
  return Array.isArray((condition as FormConditionOr).or);
}

function isNotCondition(condition: FormCondition): condition is FormConditionNot {
  return (condition as FormConditionNot).not != null && typeof (condition as FormConditionNot).not === 'object';
}

function isEqualsCondition(condition: FormCondition): condition is FormConditionEquals {
  return typeof (condition as FormConditionEquals).equals !== 'undefined';
}

function isControlSource(source: FormConditionSource): source is FormConditionSourceControl {
  return (source as FormConditionSourceControl).control != null;
}

/**
 * Evaluates a element condition against the current form data.
 * Shared by ElementRenderer, validation and the visibility computation for the request payload.
 *
 * @param formState The state of the current form
 * @param element The element to which the condition originates from
 * @param elementContextId The context-id of the `element`, which is needed for aggregate elements. Null/Undefined if in no context.
 * @param contextIndex The index within the context list to resolve the correct related source data. Null/Undefined if in no list context or if no specific entry should be targeted.
 * @param condition The condition to evaluate
 */
export function evaluateCondition(
  formState: FormState,
  element: IFormElement,
  elementContextId: string | undefined | null,
  contextIndex: number | undefined | null,
  condition: FormCondition,
): boolean {

  if (condition == null) {
    return true;
  }

  if (isAndCondition(condition)) {
    return condition.and.every((innerCondition) => evaluateCondition(formState, element, elementContextId, contextIndex, innerCondition));
  }

  if (isOrCondition(condition)) {
    return condition.or.some((innerCondition) => evaluateCondition(formState, element, elementContextId, contextIndex, innerCondition));
  }

  if (isNotCondition(condition)) {
    return !evaluateCondition(formState, element, elementContextId, contextIndex, condition.not);
  }

  return evaluateComputableCondition(formState, element, elementContextId, contextIndex, condition);
}

export function evaluateComputableCondition(
  formState: FormState,
  element: IFormElement,
  elementContextId: string | undefined | null,
  contextIndex: number | undefined | null,
  condition: ComputableFormCondition,
): boolean {
  if (isEqualsCondition(condition)) {
    return evaluateEqualsCondition(formState, element, elementContextId, contextIndex, condition);
  }

  if (typeof (condition as FormConditionMatches).matches === 'string') {
    return evaluateMatchesCondition(formState, element, elementContextId, contextIndex, condition as FormConditionMatches);
  }

  if (typeof (condition as FormConditionContains).contains !== 'undefined') {
    return evaluateContainsCondition(formState, element, elementContextId, contextIndex, condition as FormConditionContains);
  }

  if (Array.isArray((condition as FormConditionIncludedIn).includedIn)) {
    return evaluateIncludedInCondition(formState, element, elementContextId, contextIndex, condition as FormConditionIncludedIn);
  }

  if (isNumber((condition as FormConditionBiggerThan).biggerThan)) {
    return evaluateBiggerThanCondition(formState, element, elementContextId, contextIndex, condition as FormConditionBiggerThan);
  }

  if (isNumber((condition as FormConditionLowerThan).lowerThan)) {
    return evaluateLowerThanCondition(formState, element, elementContextId, contextIndex, condition as FormConditionLowerThan);
  }

  if (typeof (condition as FormConditionEmpty).empty === 'boolean') {
    return evaluateEmptyCondition(formState, element, elementContextId, contextIndex, condition as FormConditionEmpty);
  }

  if (typeof (condition as FormConditionVisible).visible === 'boolean') {
    return evaluateVisibleCondition(formState, element, elementContextId, contextIndex, condition as FormConditionVisible);
  }

  if (typeof (condition as FormConditionDisabled).disabled === 'boolean') {
    return evaluateDisabledCondition(formState, element, elementContextId, contextIndex, condition as FormConditionDisabled);
  }

  logWarning(`[Formgen Condition] Unknown or unsupported condition type on element "${element?.id}". Condition evaluates to false.`, condition);
  return false;
}

export function evaluateEqualsCondition(
  formState: FormState,
  element: IFormElement,
  elementContextId: string | undefined | null,
  contextIndex: number | undefined | null,
  condition: FormConditionEquals,
): boolean {
  const value = resolveConditionCompareValue(formState, element, elementContextId, contextIndex, condition.source);
  return condition.equals === value;
}

export function evaluateMatchesCondition(
  formState: FormState,
  element: IFormElement,
  elementContextId: string | undefined | null,
  contextIndex: number | undefined | null,
  condition: FormConditionMatches,
): boolean {
  const value = resolveConditionCompareValue(formState, element, elementContextId, contextIndex, condition.source);

  let regex: RegExp;
  try {
    regex = new RegExp(condition.matches);
  } catch (err) {
    logWarning(`[Formgen Condition] "matches" condition on element "${element?.id}" has an invalid RegExp "${condition.matches}". Condition evaluates to false.`, err);
    return false;
  }

  // Treat missing values as empty string, so that e.g. `^$` matches an empty control
  return regex.test(value == null ? '' : `${value}`);
}

export function evaluateContainsCondition(
  formState: FormState,
  element: IFormElement,
  elementContextId: string | undefined | null,
  contextIndex: number | undefined | null,
  condition: FormConditionContains,
): boolean {
  const value = resolveConditionCompareValue(formState, element, elementContextId, contextIndex, condition.source);
  if (!Array.isArray(value)) {
    logWarning(`[Formgen Condition] "contains" condition on element "${element?.id}" expects a list value, but received a non-list value. Falling back to an equality check.`, { value, condition });
    return value === condition.contains;
  }

  return value.some((inner) => inner === condition.contains);
}

export function evaluateIncludedInCondition(
  formState: FormState,
  element: IFormElement,
  elementContextId: string | undefined | null,
  contextIndex: number | undefined | null,
  condition: FormConditionIncludedIn,
): boolean {
  const value = resolveConditionCompareValue(formState, element, elementContextId, contextIndex, condition.source);
  return condition.includedIn.some((inner) => inner === value);
}

export function evaluateBiggerThanCondition(
  formState: FormState,
  element: IFormElement,
  elementContextId: string | undefined | null,
  contextIndex: number | undefined | null,
  condition: FormConditionBiggerThan,
): boolean {
  const value = resolveConditionCompareValue(formState, element, elementContextId, contextIndex, condition.source);

  if (isNumber(value)) {
    return value > condition.biggerThan;
  } else if (Array.isArray(value)) {
    return value.length > condition.biggerThan;
  } else if (typeof value === 'string') {
    return value.length > condition.biggerThan;
  }

  logWarning(`[Formgen Condition] "biggerThan" condition on element "${element?.id}" can only compare numbers, strings or lists, but received a value of type "${value === null ? 'null' : typeof value}". Condition evaluates to false.`, { value, condition });
  return false;
}

export function evaluateLowerThanCondition(
  formState: FormState,
  element: IFormElement,
  elementContextId: string | undefined | null,
  contextIndex: number | undefined | null,
  condition: FormConditionLowerThan,
): boolean {
  const value = resolveConditionCompareValue(formState, element, elementContextId, contextIndex, condition.source);

  if (isNumber(value)) {
    return value < condition.lowerThan;
  } else if (Array.isArray(value)) {
    return value.length < condition.lowerThan;
  } else if (typeof value === 'string') {
    return value.length < condition.lowerThan;
  }

  logWarning(`[Formgen Condition] "lowerThan" condition on element "${element?.id}" can only compare numbers, strings or lists, but received a value of type "${value === null ? 'null' : typeof value}". Condition evaluates to false.`, { value, condition });
  return false;
}

export function evaluateEmptyCondition(
  formState: FormState,
  element: IFormElement,
  elementContextId: string | undefined | null,
  contextIndex: number | undefined | null,
  condition: FormConditionEmpty,
): boolean {
  const value = resolveConditionCompareValue(formState, element, elementContextId, contextIndex, condition.source);
  const isEmpty = value == null
    || (typeof value === 'string' && value === '')
    || (Array.isArray(value) && value.length === 0)
    || (typeof value === 'object' && Object.keys(value).length === 0);

  return condition.empty === isEmpty;
}

export function evaluateVisibleCondition(
  formState: FormState,
  element: IFormElement,
  elementContextId: string | undefined | null,
  contextIndex: number | undefined | null,
  condition: FormConditionVisible,
): boolean {
  // Visible check only works with controls
  if ((condition.source as FormConditionSourceControl)?.control == null) {
    logWarning(`[Formgen Condition] "visible" condition on element "${element?.id}" requires a control as source. Condition evaluates to false.`, condition);
    return false;
  }

  const source = condition.source as FormConditionSourceControl;
  let data = resolveControlData(formState, source, elementContextId, contextIndex);
  if (data == null) {
    logWarning(`[Formgen Condition] "visible" condition on element "${element?.id}" references control "${source.control}"${source.context != null ? ` in context "${source.context}"` : ''}, but no data for it could be found. Condition evaluates to false.`);
    return false;
  }

  // TODO: Still need to determine how aggregates like this are to be handled
  if (Array.isArray(data)) {
    data = data[0];
  }

  if (data == null) {
    logWarning(`[Formgen Condition] Condition on element "${element?.id}" references control "${source.control}" in context "${source.context}", but the context has no entries containing it. Condition evaluates to false.`);
    return false;
  }

  // ActaNova: the backend sends the visible flag of each control in the data, so it decides
  if (typeof data.visible === 'boolean') {
    return condition.visible === data.visible;
  }

  // CMS forms: the state carries no visible flag (`applyCmsVisibility` sets it only on the request copy),
  // so the source's visibility is computed here from its own uiSchema element, the way the renderer does.
  // A missing flag must not count as visible, or a text "if field X is visible" shows while X is hidden.
  if (visibilityInProgress.has(source.control)) {
    // Two controls depending on each other's visibility: stop the recursion, keep the old default
    logWarning(`[Formgen Condition] "visible" condition on element "${element?.id}" is part of a cycle through control "${source.control}". The control counts as visible.`);
    return condition.visible === true;
  }
  visibilityInProgress.add(source.control);
  try {
    for (const page of formState.form?.pages ?? []) {
      const visible = isUiElementVisible(formState, page.elements, source.control);
      if (visible != null) {
        return condition.visible === visible;
      }
    }
  } finally {
    visibilityInProgress.delete(source.control);
  }
  // Control not in the uiSchema: keep the old default (visible, same as `getVisible`)
  return condition.visible === true;
}

/** Controls whose visibility `evaluateVisibleCondition` is computing right now, to detect cyclic "visible" conditions. */
const visibilityInProgress = new Set<string>();

/**
 * Searches `elements` recursively for the uiSchema element `id` and returns whether it is visible:
 * neither the element nor any element around it (container, aggregate) is `hidden` or has an unmet condition,
 * the same rule by which ElementRenderer hides an element.
 * Only used for CMS forms, which have no aggregates in FormGen: every control is on the root level of
 * `data.properties`, so the conditions are evaluated without context and row index.
 *
 * @returns `true`/`false`, or `null` if `id` is not among `elements`
 */
function isUiElementVisible(
  formState: FormState,
  elements: IFormElement[] | undefined,
  id: string,
): boolean | null {
  for (const obj of elements ?? []) {
    const visibleInside = obj.id === id ? true : isUiElementVisible(formState, obj.elements, id);
    if (visibleInside != null) {
      return visibleInside
        && obj.formGridOptions?.hidden !== true
        && (obj.formGridOptions?.condition == null
          || evaluateCondition(formState, obj, null, null, obj.formGridOptions.condition));
    }
  }
  return null;
}

export function evaluateDisabledCondition(
  formState: FormState,
  element: IFormElement,
  elementContextId: string | undefined | null,
  contextIndex: number | undefined | null,
  condition: FormConditionDisabled,
): boolean {
  // Disabled check only works with controls
  if ((condition.source as FormConditionSourceControl)?.control == null) {
    logWarning(`[Formgen Condition] "disabled" condition on element "${element?.id}" requires a control as source. Condition evaluates to false.`, condition);
    return false;
  }

  const source = condition.source as FormConditionSourceControl;
  let data = resolveControlData(formState, source, elementContextId, contextIndex);

  if (data == null) {
    logWarning(`[Formgen Condition] "disabled" condition on element "${element?.id}" references control "${source.control}"${source.context != null ? ` in context "${source.context}"` : ''}, but no data for it could be found. Condition evaluates to false.`);
    return false;
  }

  // TODO: Still need to determine how aggregates like this are to be handled
  if (Array.isArray(data)) {
    data = data[0];
  }

  if (data == null) {
    logWarning(`[Formgen Condition] Condition on element "${element?.id}" references control "${source.control}" in context "${source.context}", but the context has no entries containing it. Condition evaluates to false.`);
    return false;
  }

  // A missing editable flag means editable (same default as the validation)
  return condition.disabled === (data.editable === false);
}

export function resolveControlData(
  formState: FormState,
  source: FormConditionSourceControl,
  elementContextId: string | undefined | null,
  contextIndex: number | undefined | null,
): IDataFieldProperties | IDataFieldProperties[] | undefined | null {
  // If it's a simple property, we can return the data control directly
  if (source.context == null) {
    return formState.data?.properties?.[source.control];
  }

  const aggregate = formState.data?.properties?.[source.context];

  // Aggregates save all sub-properties within 'value'
  if (aggregate == null || aggregate?.value == null) {
    logWarning(`[Formgen Condition] Could not resolve control "${source.control}": the context/aggregate "${source.context}" does not exist or has no value.`);
    return null;
  }

  // If the aggregate is not a list, then it's a simple sub-form where we only need to get
  // the control from the map.
  if (!Array.isArray(aggregate.value)) {
    return aggregate.value[source.control];
  }

  const rows = aggregate.value as IDataFieldProperties[];
  const sourceEntries = rows.map((row) => row.value?.[source.control]);

  // If the condition element is not in the same context as the source element,
  // or if no index is provided, we return all data controls of the source.
  // This is more of a edge-case handling, as selecting a control within an aggregate,
  // when the element itself isn't in the aggregate shouldn't be allowed.
  if (elementContextId !== source.context || contextIndex == null) {
    return sourceEntries;
  }

  return sourceEntries[contextIndex];
}

function transformValuesForCompare(value: any): any {
  if (Array.isArray(value)) {
    return value.map((inner) => transformValuesForCompare(inner));
  }

  /*
   * ActaNova catalog values are objects with the identifier and displayName.
   * Since we only compare values of select entries, we only take the identifier here.
   */
  if (value != null && typeof value === 'object' && 'identifier' in value && 'displayName' in value) {
    return value.identifier as any;
  }

  return value;
}

export function resolveConditionCompareValue(
  formState: FormState,
  element: IFormElement,
  elementContextId: string | undefined | null,
  contextIndex: number | undefined | null,
  source: FormConditionSource,
): FormCompareValue | FormCompareValue[] {
  // The setting and schema sources are for settings only
  if (!isControlSource(source)) {
    logWarning(`[Formgen Condition] Condition source on element "${element?.id}" is not a control source (settings/schema sources are not supported for value comparison). Compare value resolves to null.`, source);
    return null;
  }

  const data = resolveControlData(
    formState,
    source,
    elementContextId,
    contextIndex,
  );

  if (data == null) {
    logWarning(`[Formgen Condition] Condition on element "${element?.id}" references control "${source.control}"${source.context != null ? ` in context "${source.context}"` : ''}, but no data for it could be found. Compare value resolves to null.`);
    return null;
  }

  const val = Array.isArray(data) ? data.map((d) => d?.value) : data.value;
  return transformValuesForCompare(val);
}

/**
 * Recursively walks the uiSchema elements and writes the effective visibility state of each
 * CMS field into data.properties[id].visible. A field is visible only when its own condition is
 * met (and it isn't hidden) AND every ancestor container is visible.
 * Container elements are not part of the data structure, so no flag is written for them.
 */
function applyCmsVisibilityToElements(
  elements: IFormElement[] | undefined,
  parentVisible: boolean,
  data: IData,
  formState: FormState,
  contextId?: string,
  contextIndex?: number,
): void {
  if (!elements) return;
  for (const obj of elements) {
    // A container ("container"/"conditionalcontainer") is part of the uiSchema but NOT of
    // data.properties, so it gets no flag of its own. Instead it gates its children: if the
    // container is hidden by its condition, every field inside it must also count as invisible.
    // We pass the combined visibility (parent AND container condition) down and recurse, so
    // nested containers are handled correctly.
    if (['container', 'conditionalcontainer'].includes(obj.type)) {
      const containerVisible =
        parentVisible &&
        (obj.formGridOptions?.condition
          ? evaluateCondition(formState, obj, contextId, contextIndex, obj.formGridOptions.condition)
          : true);
      applyCmsVisibilityToElements(
        obj.elements,
        containerVisible,
        data,
        formState,
        contextId,
        contextIndex,
      );
      continue;
    }

    // Only real input fields have a value in data.properties. Layout-only elements
    // (text/spacer) and elements without a formGrid type are skipped - they are never validated.
    const type = obj.formGridOptions?.type;
    if (!type || type === 'formgridText' || type === 'formgridSpacer') {
      continue;
    }

    // Determine the field's own visibility:
    // - hidden === true   -> always invisible
    // - has a condition   -> visible only when the condition is met
    // - otherwise         -> visible by default
    const fieldVisible =
      obj.formGridOptions?.hidden === true
        ? false
        : obj.formGridOptions?.condition
        ? evaluateCondition(formState, obj, contextId, contextIndex, obj.formGridOptions.condition)
        : true;
    // Effective visibility = field is visible AND all of its ancestor containers are visible.
    const effectiveVisible = parentVisible && fieldVisible;

    // Write the flag back explicitly (true AND false). The plugin skips validation for
    // visible === false; visible fields must keep visible === true so they are not accidentally
    // suppressed. Preserve any existing property data (value, ...) and only set/overwrite visible.
    if (data.properties == null) {
      data.properties = {};
    }
    const existing = data.properties[obj.id];
    data.properties[obj.id] = {
      ...(existing ?? { value: '' }),
      visible: effectiveVisible,
    };
  }
}

/**
 * Sets the effective `visible` flag on every CMS field in `data.properties`, so the Forms plugin
 * can skip validating fields the user cannot see. No-op for non-CMS forms (ActaNova sets `visible`
 * itself). Operates on the passed-in `data` object - callers must pass a clone, not the React state.
 */
export function applyCmsVisibility(
  data: IData,
  form: IForm,
  pluginName: PluginNameEnum,
  formState: FormState,
): void {
  if (pluginName !== PluginNameEnum.CMS_FORMS || !form.pages) return;
  for (const page of form.pages) {
    applyCmsVisibilityToElements(page.elements, true, data, formState);
  }
}

export function getCreatable(formState: FormState, jsonpath: string) {
  const elementState = getElementByJsonPath(formState.data, jsonpath);
  if (elementState != null && typeof elementState.createable !== 'undefined') {
    return elementState.createable;
  }
  return true;
}

export function hashCode(s: string) {
  var h = 0,
    l = s.length,
    i = 0;
  if (l > 0) while (i < l) h = ((h << 5) - h + s.charCodeAt(i++)) | 0;
  return h;
}

//Aggregat Delete
export function listDeleteElement(
  formState: FormState,
  parentJsonPath: string,
  index: number,
  updateState: (state: StatesToUpdateEnum) => void,
) {
  console.log('listDeleteElement');
  let values: any[] = getValue(formState, parentJsonPath);

  if (!Array.isArray(values)) {
    console.warn(
      `listDeleteElement: Erwartetes Array, aber erhalten: ${typeof values}`,
    );
    return;
  }

  values.splice(index, 1);
  setValue(formState, parentJsonPath, values);
  updateState(StatesToUpdateEnum.ALL);
}

export function listAddElement(
  formState: FormState,
  uiState: UIState,
  restService: RestService,
  updateState: (state: StatesToUpdateEnum) => void,
  parentId: string,
  jsonpath: string,
  createAfterIndex?: number,
) {
  console.log('listAddElement');

  // Aggregations-Daten und Schema abrufen
  const aggregationState = getElementByJsonPath(formState.data, jsonpath);
  const aggregationSchema = getSchemaForElement(formState.schema, parentId);

  if (!aggregationState || !aggregationSchema.properties) {
    console.warn('Aggregation oder Schema nicht gefunden:', parentId, jsonpath);
    return;
  }

  let values: any[] = getValue(formState, jsonpath) || [];
  if (!Array.isArray(values)) {
    values = [];
  }
  
  const standardEntry: IDataAggregationListInitialEntry = {
    deletable: true,
    editable: true,
    id: uuidv4(),
    name: "New Aggregation Element",
    sortIndex: 0,
    visible: true,
    value: {}
  };
  
  let newValueEntry: IDataAggregationListInitialEntry;
  
  const insertionIndex = typeof createAfterIndex === 'number' ? createAfterIndex + 1 : values.length;

  if (values.length > 0) {
    const firstEntry = values[0];
    newValueEntry = {
      deletable: firstEntry.deletable !== undefined ? firstEntry.deletable : standardEntry.deletable,
      id: uuidv4(),
      visible: firstEntry.visible !== undefined ? firstEntry.visible : standardEntry.visible,
      editable: firstEntry.editable !== undefined ? firstEntry.editable : standardEntry.editable,
      sortIndex: insertionIndex,
      name: firstEntry.name ? firstEntry.name : standardEntry.name,
      value: {}
    };
    
    values.forEach((item) => {
      if (item.sortIndex !== undefined && item.sortIndex >= insertionIndex) {
        item.sortIndex = item.sortIndex + 1;
      }
    });
  } else {
    newValueEntry = standardEntry;
  }

  Object.keys(aggregationSchema.properties).forEach((schemaFieldID) => {
    const schemaField: ISchemaFieldProperties =
      aggregationSchema.properties![schemaFieldID];
    const isVisible =
      aggregationState?.possibleAggregateValues?.[schemaFieldID]?.visible ??
      true;
    const newValueField: IDataAggregationListInitialEntryValue = {
      visible: isVisible,
      mandatory: schemaField.mandatory,
      name: schemaField.name,
      type: schemaField.type,
      updateOnChange: schemaField.updateOnChange,
      validation: schemaField.validation,
    };
    // Falls `possibleAggregateValues` existieren, Standardwerte übernehmen
    const possibleAggregationValue =
      aggregationState.possibleAggregateValues?.[schemaFieldID];
    if (possibleAggregationValue) {
      if (possibleAggregationValue.defaultValue) {
        newValueField.value = possibleAggregationValue.defaultValue;
      }
      if (possibleAggregationValue.possibleValues) {
        newValueField.possibleValues = possibleAggregationValue.possibleValues;
      }
      if (possibleAggregationValue.possibleValueSetID) {
        newValueField.possibleValueSetID =
          possibleAggregationValue.possibleValueSetID;
      }
      if (possibleAggregationValue.renderingType) {
        newValueField.renderingType = possibleAggregationValue.renderingType;
      }
    }
    newValueEntry.value[schemaFieldID] = newValueField;
  });

  values.splice(insertionIndex, 0, newValueEntry);
// der letzte Parameter ist essentiellel, das löst das Problem in folgender situation: 
// Wenn man vom Hauptformular zurück zum Hauptformular navigiert, dann kann sein,
//  dass der Value innerhalb vom formstate nicht geändert wird, obwohl jegliche Änderung auf newValueEntry Auswirkung auf formstate haben soll. Reusltat: Values wird aktualisiert aber value nicht!
// Die Lösung ist, dass man da explizit sagt, dass value auch geändert werden soll, selbst wen value ein typ von array ist.
  setValue(formState, jsonpath, values, true);
  let customData = JSON.parse(JSON.stringify(formState.data));
  updateOnChange(
    formState,
    uiState,
    restService,
    jsonpath,
    true,
    customData,
    updateState,
  );

  updateState(StatesToUpdateEnum.FormState);
}

export function getValue(
  formState: FormState,
  jsonpath: string,
  id?: string,
  elemState?: ReturnType<typeof getElementByIdOrJsonPath>,
) {
  // Allow callers to pass an already resolved elemState to avoid a redundant
  // getElementByIdOrJsonPath lookup; fall back to resolving it when not provided.
  elemState =
    elemState !== undefined
      ? elemState
      : getElementByIdOrJsonPath(formState.data, jsonpath, id);
  if (elemState) {
    if (elemState.values) {
      return elemState.values;  
    }
    // Do not use if(elemState.value) because 0 and false are falsy values 
    if (elemState.value !== undefined && elemState.value !== null) {
      return elemState.value;
    }
  }

  //@TODO check default Value
  return '';
}

export function setNormalizedSchema(
  formState: FormState,
  normSchema: ISchema,
  updateState: (state: StatesToUpdateEnum) => void,
) {
  const normalizedSchemas = flattenProperties(normSchema.properties);
  formState.normalizedSchema = normalizedSchemas;
  updateState(StatesToUpdateEnum.FormState);
}

function flattenProperties(schemas: ISchemaFields | undefined): ISchemaFields {
  if (!schemas) {
    return {};
  } else {
    return Object.keys(schemas)
      .map((key) => schemas[key])
      .reduce(
        (prev, subSchema) => ({
          ...prev,
          ...flattenProperties(subSchema.properties),
        }),
        schemas,
      );
  }
}

function findSchemaElement(
  object: ISchemaFields | undefined,
  key: string,
): ISchemaFieldProperties | undefined {
  let value;
  if (typeof object !== 'undefined') {
    if (object[key]) {
      return object[key];
    }
    Object.keys(object).some(function (k) {
      if (k === key) {
        value = object[k];
        return true;
      }
      if (object[k].properties) {
        value = findSchemaElement(object[k].properties, key);
        return value !== undefined;
      }
      return false;
    });
  }
  return value;
}

export function getSchemaForElement(
  schema: ISchema,
  id: string,
): ISchemaFieldProperties {
  if (schema.properties != null) {
    const value = findSchemaElement(schema.properties, id);
    if (typeof value !== 'undefined') {
      return value;
    }
  }
  //@TODO does it make sense to return a empty element if no state is available - maybe fix this so a state is always there for all elements!
  /*state.properties[id] = {value: "", visible: false, updateOnChange: false, type: "property"};
  return state.properties[id];
  */
  return { type: 'property' };
}

export function isEditable(
  formState: FormState,
  uiState: UIState,
  jsonpath: string,
  id?: string,
  parentId?: string,
): boolean {
  //While displaying summary, all fields are not editable
  if (uiState.currentPage === uiState.lastPage) return false;
  if (formState.anRoundTrip) return false;
  //if a parentId is specified (when subelements are rendered for an aggregate), we check the parentElements editable attribute.
  //if this is false, the child element should also be not editable - the childs editable attribute is ignored in that case.
  if (parentId) {
    let parentElementState = getElementByIdOrJsonPath(
      formState.data,
      parentId,
      parentId,
    );
    if (parentElementState && parentElementState.editable === false) {
      return false;
    }
  }
  const elementState = getElementByIdOrJsonPath(formState.data, jsonpath, id);
  if (elementState && typeof elementState.editable !== 'undefined') {
    return elementState.editable;
  }
  //@TODO check default Value
  return true;
}

/**
 * True if the element is explicitly marked as not editable (`editable: false`)
 * in the form state.
 *
 * Deliberately narrower than {@link isEditable}: only the element itself counts
 * here, not the summary page or an ongoing AN roundtrip. This allows a write to
 * be blocked without affecting legitimate structural or server updates.
 */
export function isElementReadOnly(
  state: FormState,
  jsonpath: string,
  id?: string,
): boolean {
  const elementState = getElementByIdOrJsonPath(state.data, jsonpath, id);
  return elementState?.editable === false;
}

export function isRequired(state: FormState, id: string): boolean {
  const elementSchema = getSchemaForElement(state.schema, id);
  if (elementSchema?.mandatory) {
    return true;
  }
  return false;
}

export function getError(formState: FormState, jsonpath: string, id?: string) {
  const elementState = getElementByIdOrJsonPath(formState.data, jsonpath, id);
  if (
    elementState?.validationMessage &&
    elementState.validationMessage !== ''
  ) {
    return elementState.validationMessage;
  }
  return '';
}

export function isListElement(schema: ISchema, id: string): boolean {
  const elementSchema = getSchemaForElement(schema, id);
  if (
    elementSchema != null &&
    typeof elementSchema.isList !== 'undefined' &&
    elementSchema.isList === true
  ) {
    return true;
  }
  return false;
}

export function getPossibleValues(
  data: IData,
  jsonpath: string,
  pluginName: PluginNameEnum,
  id?: string,
): IPossibleValue[] {
  const elementState = getElementByIdOrJsonPath(data, jsonpath, id);
  // AN: possibleValueSetID → possibleValueSets
  if (
    pluginName == PluginNameEnum.ACTA_NOVA &&
    data.possibleValueSets != null &&
    elementState?.possibleValueSetID != null
  ) {
    const set = data.possibleValueSets.find(
      (i) => i.possibleValueSetID === elementState?.possibleValueSetID,
    );
    if (set) {
      return set.possibleValues;
    }
  }

  // CMS/Everything else: possibleValues directly from field
  if (elementState?.possibleValues && elementState.possibleValues.length > 0) {
    return elementState.possibleValues;
  }
  return [];
}

/**
 * 
 * Reads the catalog `customOption` flag from the per-element data object, i.e. the
 * same structure `getPossibleValues` reads `possibleValues` from
 * (`data.properties[id]`). Returns true only when the backend explicitly set it.
 */
export function getCMSCustomOption(
  schema: ISchema,
  id?: string,
): boolean {
  if (!id) {
    return false;
  }
  const elementSchema = getSchemaForElement(schema, id);
  return elementSchema?.customOption === true;
}

export function getLoading(formState: FormState, jsonpath: string): boolean {
  const elementState = getElementByJsonPath(formState.data, jsonpath);
  if (elementState?.loading) {
    return true;
  }
  return false;
}

export function getANFieldLoadError(
  formState: FormState,
  jsonpath: string,
): boolean {
  const elementState = getElementByJsonPath(formState.data, jsonpath);
  if (elementState?.ANFieldLoadError) {
    return true;
  }
  return false;
}

export function setStateElementByJsonpath(
  data: IData,
  jsonpath: string,
  element: IDataFieldProperties,
) {
  if (jsonpath && jsonpath !== '') {
    JsonPath.apply(data, jsonpath, function (value: any) {
      return element;
    });
  }
}

// der letzte Parameter ist essentiellel, das löst das Problem in folgender situation: 
// Wenn man vom Hauptformular zurück zum Hauptformular navigiert, dann kann sein,
//  dass der Value innerhalb vom formstate nicht geändert wird, obwohl jegliche Änderung auf newValueEntry Auswirkung auf formstate haben soll. Reusltat: Values wird aktualisiert aber value nicht!
// Die Lösung ist, dass man da explizit sagt, dass value auch geändert werden soll, selbst wen value ein typ von array ist.
export function setValue(state: FormState, jsonpath: string, value: any, updateValueAndValues?: boolean) {
  const elementState = getElementByJsonPath(state.data, jsonpath);
  if (elementState != null) {
    if (Array.isArray(value)) {
      elementState.values = value;
      if(updateValueAndValues){
        elementState.value = value;
      }
    } else {
      elementState.value = value;
    }
    // valueIsChanged will trigger save background
    (global as any).valueIsChanged = true;
    setStateElementByJsonpath(state.data, jsonpath, elementState);
  }
}


/**
 * iniitally the value will be an empty string
 * once reset, the value is an empty object
 * Acta Nova can not handle the empty string value
 *
 * @param {(string|object)} value
 * @returns {{boolean}}
 */
export function isFilled(value: string | object) {
  if (value == '') {
    return false;
  }
  return !isEmptyObject(value);
}

/**
 * checks if the given `obj` os an empty object
 *
 * @param {object} obj
 * @returns {{boolean}}
 */
export function isEmptyObject(obj: object | string) {
  return obj == null || Object.keys(obj).length === 0 && obj.constructor === Object;
}

export function getValidation(schema: ISchema, id: string): IValidation {
  const elementSchema = getSchemaForElement(schema, id);

  if (elementSchema != null && typeof elementSchema.validation != 'undefined') {
    return elementSchema.validation;
  }
  return {};
}

/**
 * retrieves and returnes the stored value of a given formGridnOption. If storedValue is
 * empty it returns the default Value 'X'
 *
 * @param {IFormGridOptions} formgridOptions
 * @returns {string} storedValue
 */
export function getBooleanStoredValue(formgridOptions?: IFormGridOptions): string {
  if (!formgridOptions?.storedValue) return 'X'
  return formgridOptions.storedValue;
}

/**
 * Returns the display value of an expert search result cell.
 * Acta Nova may send JSON booleans although the column is declared as "string",
 * and React renders true/false as nothing, so booleans become form_Yes / form_No.
 *
 * @param {any} cell - The raw cell value from reportResult.content.
 * @param {(key: string) => string} t - Translation function for localized text.
 * @returns {any} The localized Yes/No text for booleans, otherwise the cell unchanged.
 */
export function formatCellValue(cell: any, t: (key: string) => string): any {
  return typeof cell === 'boolean' ? t(cell ? 'form_Yes' : 'form_No') : cell;
}

export function removeValue(formState: FormState, jsonpath: string) {
  const elementState = getElementByJsonPath(formState.data, jsonpath);
  if (elementState != null) {
    delete elementState.values;
    delete elementState.value;
    (global as any).valueIsChanged = true;
    setStateElementByJsonpath(formState.data, jsonpath, elementState);
  }
}

/**
 * Source https://stackoverflow.com/a/31711034
 * @param val
 * @param step
 * @returns
 */
export function floatSafeModulo(val: string, step: number) {
  var valDecCount = (val.toString().split('.')[1] || '').length;
  var stepDecCount = (step.toString().split('.')[1] || '').length;
  var decCount = valDecCount > stepDecCount ? valDecCount : stepDecCount;
  var valInt = parseInt(Number(val).toFixed(decCount).replace('.', ''));
  var stepInt = parseInt(Number(step).toFixed(decCount).replace('.', ''));
  return (valInt % stepInt) / Math.pow(10, decCount);
}

export function setANFieldLoadError(
  formState: FormState,
  jsonpath: string,
  error: boolean,
) {
  const elementState = getElementByJsonPath(formState.data, jsonpath);
  if (elementState != null) {
    elementState.ANFieldLoadError = error;
  }
}
export function getErrorMessages(
  properties: IDataFields,
  pages: IFormPage[] = [],
  pluginName: PluginNameEnum,
  pageNumberParent?: number,
  aggregateID?: string,
  subAggregateID?: string,
  subAggregateSortIndex?: number,
): IErrorMessage[] {
  let errorMessages: IErrorMessage[] = [];
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  for (const [key, value] of Object.entries(properties)) {    
    // is there an element
    if (value) {
      let pageNumber = 0;
      if (pageNumberParent) {
        pageNumber = pageNumberParent;
      } else {
        pageNumber = getPageNumberFromElementId(key, pages);
      }
      // is there an error on the current element (only relevant if element is visible for forms plugin)
      const isVisible = pluginName === PluginNameEnum.ACTA_NOVA ? value.visible : true;
      if (value.validationMessage && isVisible) {
        errorMessages.push({
          validationMessage: value.validationMessage,
          pageNumber,
          elementInfo: {elementID: key, aggregateID, subAggregateID, subAggregateSortIndex
          }
        });
      }
      // check if there are subelements (aggregate) (only relevant if element is visible for forms plugin)
      const isSubVisible = pluginName === PluginNameEnum.ACTA_NOVA ? value.visible : true;
      if ((value.properties || value.value) && isSubVisible) {
        // Keep the aggregate ID stable: if we already know the parent aggregate (e.g. 70C581CE-...), use it;
        // otherwise fall back to the current key.
        const nextAggregateID = aggregateID ?? key;

        // If the current node is a subaggregate entry, it typically has its own `id`
        // and a `value` object (NOT an array). In that case, we want to persist that
        // subaggregate row ID for all nested elements.
        const looksLikeSubAggregateEntry =
          typeof (value as any).id === 'string' &&
          !!(value as any).value &&
          !Array.isArray((value as any).value);

        const nextSubAggregateID = looksLikeSubAggregateEntry
          ? ((value as any).id as string)
          : subAggregateID;

        const nextSubAggregateSortIndex = looksLikeSubAggregateEntry
          ? (typeof (value as any).sortIndex === 'number'
              ? (value as any).sortIndex
              : undefined)
          : subAggregateSortIndex;

        if (value.properties) {
          errorMessages = errorMessages.concat(
            getErrorMessages(
              value.properties,
              pages,
              pluginName,
              pageNumber,
              nextAggregateID,
              nextSubAggregateID,
              nextSubAggregateSortIndex,
            ),
          );
        } else {
          errorMessages = errorMessages.concat(
            getErrorMessages(
              value.value,
              pages,
              pluginName,
              pageNumber,
              nextAggregateID,
              nextSubAggregateID,
              nextSubAggregateSortIndex,
            ),
          );
        }
      }
      // check dynamic aggregate subelements
      if (value.possibleAggregateValues && value.values) {
        // Determine the aggregate ID for dynamic aggregates
        const nextAggregateID = aggregateID ?? key;
        const setsOfAggregatFields = value.values;
        for (let index = 0; index < setsOfAggregatFields.length; index++) {
          const subAggregat = setsOfAggregatFields[index];
          const rowId = subAggregat?.id as string | undefined;
          const rowSortIndex = typeof subAggregat?.sortIndex === 'number' ? subAggregat.sortIndex : index;
          errorMessages = errorMessages.concat(
            getErrorMessages(subAggregat, pages, pluginName, pageNumber, nextAggregateID, rowId, rowSortIndex),
          );
        }
      }
    }
  }
  return errorMessages;
}

  /**
 * Findet das erste Fehlerelement in visueller Reihenfolge.
 */
export const findVisuallyFirstErrorElement = (
  errors: IErrorMessage[],
  form: IForm,
): IFirstErrorElementInfo | null => {
  if (!errors.length) return null;
  
  // Map für schnellen Zugriff auf Fehler nach Element-ID
  const errorMap = new Map<string, IErrorMessage>();
  errors.forEach(err => errorMap.set(err.elementInfo.elementID, err));
  
  // Hilfsfunktion für rekursives Traversieren von Elementen
  function traverseElements(elements: IFormElement[]): IFirstErrorElementInfo | null {
    for (const element of elements || []) {
      // Prüfe dieses Element auf Fehler
      const error = errorMap.get(element.id);
      if (error) {
        return error.elementInfo;
      }
      
      // Prüfe Sub-Elemente falls vorhanden
      if (element.elements?.length) {
        const subError = traverseElements(element.elements);
        if (subError) return subError;
      }
      
      // Spezialfall: Fehler in Aggregaten 
      if (element.type === 'aggregate') {
        const aggregateErrors = errors.filter(err => 
          err.elementInfo.aggregateID === element.id
        );
        if (aggregateErrors.length) {
          // Sortiere nach SubAggregateSortIndex falls vorhanden
          aggregateErrors.sort((a, b) => 
            (a.elementInfo.subAggregateSortIndex ?? 0) - 
            (b.elementInfo.subAggregateSortIndex ?? 0)
          );
          return aggregateErrors[0].elementInfo;
        }
      }
    }
    return null;
  }
  
  // Durchlaufe jede Seite in Reihenfolge
  for (const page of form.pages || []) {
    const errorInfo = traverseElements(page.elements);
    if (errorInfo) return errorInfo;
  }
  
  // Fallback: Erstes Element aus Fehlerliste
  return errors[0].elementInfo;
}



/**
 * returns the page number of the given element within given pages array or 0
 */
function getPageNumberFromElementId(key: string, pages: IFormPage[]) {
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
    const elements = pages[pageIndex].elements;
    for (let elementIndex = 0; elementIndex < elements.length; elementIndex++) {
      const element = elements[elementIndex];
      if (element.id === key) {
        return pageIndex;
      }
    }
  }
  return 0;
}
export const startANRequest = (setOverlayCallBack?: () => void, disableThreshold?: boolean, updateOnChangeThreshold?: boolean) => {
  let thresholdMilliSeconds: number = 300;
  const anRoundTripThresholdMS = disableThreshold != null && disableThreshold == true ? 0 : updateOnChangeThreshold != null && updateOnChangeThreshold == true ? thresholdMilliSeconds / 2 : thresholdMilliSeconds;
  (global as any).anRequestRunning = true;
  setTimeout(() => {
    if ((global as any).anRequestRunning == true) {
      setOverlayCallBack && setOverlayCallBack();
    }
  }, anRoundTripThresholdMS);
};

export const endANRequest = (
  uiState: UIState,
  updateState: (statea: StatesToUpdateEnum) => void,
  callBack?: () => void,
) => {
  // while a submit is running, only the submit itself releases the overlay (see submitForm)
  if ((global as any).submitRunning === true) {
    if (callBack) callBack();
    return;
  }
  (global as any).anRequestRunning = false;
  overlayUtils.hideOverlay(uiState, updateState);
  if (callBack) callBack();
};

export const prepareDataForSave = (formState: FormState, uploadBinaries: boolean): FormData => {
  var data = new FormData();
  // For CMS forms, send the effective visibility state per field (clone to avoid mutating state).
  const dataToSave: IData = JSON.parse(JSON.stringify(formState.data));
  applyCmsVisibility(dataToSave, formState.form, formState.pluginName, formState);
  data.append('formdata', JSON.stringify(dataToSave));
  if (formState.fileUploads != null && uploadBinaries) {
    for (let [schemaID, jsonpaths] of Object.entries(formState.fileUploads)) {
      let jsonpathsObject: object = {};
      if (typeof jsonpaths === 'object' && jsonpaths != null) {
        jsonpathsObject = jsonpaths;
      }
      for (let [jsonpath, fileArray] of Object.entries(jsonpathsObject)) {
        if (fileArray != null && Array.isArray(fileArray)) {
          for (let [index, file] of Object.entries(fileArray)) {
            let tmpjsonpath = jsonpath;
            if (isListElement(formState.schema, schemaID)) {
              tmpjsonpath = tmpjsonpath + '.values[' + index + ']';
            } else {
              tmpjsonpath = tmpjsonpath + '.value';
            }
            if (typeof file.name === 'string') {
              data.append(encodeURIComponent(tmpjsonpath), file);
            }
          }
        }
      }
    }
  }
  return data;
};

export function setLoading(
  state: FormState,
  jsonpath: string,
  loading: boolean
) {
  const elementState = getElementByJsonPath(state.data, jsonpath);
  if (elementState != null) {
    elementState.loading = loading;
  }
}

export function redirectFormRedirect(data: IData) {
  let url = data.formControls.button.targetUrl;
  //redirect to targetUrl
  if (data.formControls?.button?.action === "openWindow") {
    window.open(url, "_blank")?.focus();
    if (data.formControls.button.actionAfterCalling === "historyBack") {
      window.history.back();
    }
  } else {
    window.open(url, "_self")?.focus();
  }
}

export const isTouchOnlyDevice = (): boolean => {
  // Nur im Web relevant
  if (Platform.OS !== 'web') {
    return false;
  }

  // Prüft, ob das primäre Eingabegerät "grob" ist (Finger) UND nicht hovern kann (keine Maus)
  const isTouchPrimary = window.matchMedia('(hover: none) and (pointer: coarse)').matches;

  // Alternativ/Zusätzlich: Prüfen ob Touch-Punkte unterstützt werden
  const hasTouchPoints = navigator.maxTouchPoints > 0;

  return isTouchPrimary && hasTouchPoints;
};

/**
 * Liefert den passenden `pointerEvents`-Wert für eine View je nach Preview-Modus.
 * Funktion existiert um mehrfachen identischen code zu reduzieren.
 *
 * Im Formgrid-Preview (Form ist im Angular-Editor eingebettet) sollen Form-Inputs
 * nicht auf Klicks/Tastatur reagieren — sie sind reine Vorschau.
 *
 * @param preview `true` im Formgrid-Preview-Modus, sonst `false`/undefined
 * @returns `'none'` (blockiert Interaktion) oder `'auto'` (normales Verhalten)
 */
export const previewPointerEvents = (preview?: boolean): 'none' | 'auto' =>
  preview ? 'none' : 'auto';

/**
 * The single mapping point: backend JSON (`RawCaptchaConfig`) -> internal
 * `CaptchaConfig`.
 *
 * Decouples the backend response shape from the internal model. Returns
 * `undefined` when no captcha config is present.
 */
export function mapCaptchaConfig(
  raw: RawCaptchaConfig | null | undefined,
): CaptchaConfig | undefined {
  if (!raw) {
    return undefined;
  }
  return {
    provider: raw.provider,
    siteKey: raw.sitekey,
    mode: raw.mode as FriendlyCaptchaMode | reCaptchaMode,
    baseUrl: raw.baseUrl,
    language: raw.language,
  };
}

/**
 * Get the `returnUrl` query parameter, if the form allows it.
 * It is only returned when `formSettings.returnUrlEnabled` is `true`, the URL uses http or https
 * and its origin (protocol, host and port) equals one of `formSettings.returnUrlOrigins`
 * (e.g. `https://app.example.com` or `https://app.example.com:8443`, case-insensitive, a path of the entry is ignored).
 * Entries without protocol never match.
 *
 * @param search query string of the page (e.g. `window.location.search`)
 * @param formSettings form settings of the load response
 * @returns the allowed return URL or `undefined`
 */
export function getAllowedReturnUrl(
  search: string,
  formSettings?: FormSettings,
): string | undefined {
  const returnUrl = new URLSearchParams(search).get('returnUrl');
  if (!returnUrl || formSettings?.returnUrlEnabled !== true) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(returnUrl);
  } catch (e) {
    console.warn(`returnUrl ${returnUrl} is not a valid URL`);
    return undefined;
  }
  const origins = Array.isArray(formSettings.returnUrlOrigins) ? formSettings.returnUrlOrigins : [];
  // URL lower-cases protocol and host and drops the default port, so origins compare case-insensitive
  const matches = (origin: unknown) => {
    try {
      return new URL(String(origin).trim()).origin === url.origin;
    } catch (e) {
      console.warn(`returnUrlOrigins entry ${origin} is not a valid origin (protocol missing?)`);
      return false;
    }
  };
  if ((url.protocol === 'http:' || url.protocol === 'https:') && origins.some(matches)) {
    return url.href;
  }
  console.warn(`returnUrl ${returnUrl} is not allowed for this form`);
  return undefined;
}