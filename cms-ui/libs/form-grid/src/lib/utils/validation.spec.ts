import { FormElement, FormPage, FormSettingType, FormTypeConfiguration } from '@gentics/cms-models';
import { ElementViolationType, ElementWarningType } from '../models';
import { FormValidationContext, hasNestedAggregate, isFormValid, validateFormElements } from './validation';

const CONFIG: FormTypeConfiguration = {
    type: 'test',
    pluginName: 'test',
    flows: [],
    controls: {
        text: {
            labelI18n: { en: 'Text' },
            settings: [
                { id: 'placeholder', type: FormSettingType.STRING, labelI18n: { en: 'Placeholder' }, required: true },
                {
                    id: 'variant',
                    type: FormSettingType.SELECT,
                    labelI18n: { en: 'Variant' },
                    options: [{ value: 'a', labelI18n: { en: 'A' } }],
                },
            ],
        },
    },
    blocks: {
        heading: { labelI18n: { en: 'Heading' } },
    },
};

function control(id: string, extra: Partial<FormElement> = {}): FormElement {
    return {
        id,
        type: 'property',
        label: { en: 'Label', de: 'Bezeichnung' },
        uiSchemaPage: 0,
        ...extra,
        formGridOptions: { type: 'text', placeholder: 'foo', ...(extra.formGridOptions || {}) },
    };
}

function validate(elements: FormElement[], schemaIds: string[]) {
    const properties = Object.fromEntries(schemaIds.map((id) => [id, { type: 'text' }]));
    const ctx: FormValidationContext = {
        config: CONFIG,
        languages: ['en', 'de'],
        schemaProperties: properties,
        schemaPropertiesMap: properties,
    };
    const pages: FormPage[] = [{ pagename: {}, elements }];
    return validateFormElements(pages, ctx);
}

function violationTypes(state: any): ElementViolationType[] {
    return state.valid ? [] : state.violations.map((v: any) => v.type);
}

describe('validateFormElements', () => {
    it('accepts a valid control', () => {
        const res = validate([control('a')], ['a']);
        expect(res['a'].valid).toBe(true);
        expect(isFormValid(res)).toBe(true);
    });

    it('detects an unknown type', () => {
        const res = validate([{ id: 'b', type: 'property', label: {}, uiSchemaPage: 0, formGridOptions: { type: 'nope' } }], []);
        expect(violationTypes(res['b'])).toContain(ElementViolationType.UNKNOWN_TYPE);
        expect(isFormValid(res)).toBe(false);
    });

    it('detects a missing label on controls only', () => {
        const res = validate([
            control('a', { label: {} }),
            { id: 'h', type: 'property', label: {}, uiSchemaPage: 0, formGridOptions: { type: 'heading' } },
        ], ['a']);
        expect(violationTypes(res['a'])).toContain(ElementViolationType.MISSING_LABEL);
        expect(res['h'].valid).toBe(true);
    });

    it('detects broken condition references', () => {
        const res = validate([
            control('a', { formGridOptions: { type: 'text', condition: { source: { control: 'missing' }, equals: 'x' } } }),
            control('b', { formGridOptions: { type: 'text', condition: { source: { control: 'a' }, equals: 'x' } } }),
        ], ['a', 'b']);
        expect(violationTypes(res['a'])).toEqual([ElementViolationType.INVALID_CONDITION]);
        expect(res['b'].valid).toBe(true);
    });

    it('rejects conditions which reference the element itself', () => {
        const res = validate([
            control('a', { formGridOptions: { type: 'text', condition: { source: { control: 'a' }, equals: 'x' } } }),
        ], ['a']);
        expect(violationTypes(res['a'])).toEqual([ElementViolationType.INVALID_CONDITION]);
    });

    it('requires a comparison in computable conditions', () => {
        const res = validate([
            control('a'),
            control('b', { formGridOptions: { type: 'text', condition: { source: { control: 'a' } } as any } }),
            control('c', { formGridOptions: { type: 'text', condition: { source: { control: 'a' }, equals: null } } }),
        ], ['a', 'b', 'c']);
        expect(violationTypes(res['b'])).toEqual([ElementViolationType.INVALID_CONDITION]);
        expect(res['c'].valid).toBe(true);
    });

    it('requires logic conditions to contain a computable condition', () => {
        const leaf = { source: { control: 'a' }, equals: 'x' };
        const withCondition = (id: string, condition: any) => control(id, { formGridOptions: { type: 'text', condition } });
        const res = validate([
            control('a'),
            withCondition('emptyAnd', { and: [] }),
            withCondition('emptyOr', { or: [] }),
            withCondition('notEmpty', { not: { and: [] } }),
            withCondition('nestedEmpty', { and: [leaf, { or: [] }] }),
            withCondition('validAnd', { and: [leaf] }),
            withCondition('validNested', { or: [{ not: leaf }, { and: [leaf, leaf] }] }),
        ], ['a', 'emptyAnd', 'emptyOr', 'notEmpty', 'nestedEmpty', 'validAnd', 'validNested']);

        for (const id of ['emptyAnd', 'emptyOr', 'notEmpty', 'nestedEmpty']) {
            expect(violationTypes(res[id])).toEqual([ElementViolationType.INVALID_CONDITION]);
        }
        expect(res['validAnd'].valid).toBe(true);
        expect(res['validNested'].valid).toBe(true);
    });

    it('resolves condition references based on the aggregate context', () => {
        const cond = (control: string) => ({ formGridOptions: { type: 'text', condition: { source: { control }, equals: 'x' } } });
        const aggregate: FormElement = {
            id: 'agg',
            type: 'aggregate',
            label: { en: 'Agg', de: 'Agg' },
            uiSchemaPage: 0,
            formGridOptions: { type: 'text', placeholder: 'foo' },
            elements: [
                control('inner1'),
                control('inner2', cond('inner1')), // same context: valid
                control('inner3', cond('root')), // root control: valid
                control('inner4', cond('inner4')), // itself: invalid
            ],
        };
        const properties = {
            root: { type: 'text' },
            agg: { type: 'text', properties: { inner1: { type: 'text' }, inner2: { type: 'text' }, inner3: { type: 'text' }, inner4: { type: 'text' } } },
        };
        const map: Record<string, { type: string }> = {
            root: properties.root,
            agg: properties.agg,
        };
        for (const innerId of Object.keys(properties.agg.properties)) {
            map[`agg@${innerId}`] = { type: 'text' };
        }
        const res = validateFormElements([{ pagename: {}, elements: [
            control('root', cond('agg')), // aggregate itself: valid
            control('root2', cond('inner1')), // control inside aggregate: invalid
            aggregate,
        ] }], {
            config: CONFIG,
            languages: ['en', 'de'],
            schemaProperties: properties,
            schemaPropertiesMap: { ...map, root2: { type: 'text' } },
        });

        expect(res['root'].valid).toBe(true);
        expect(violationTypes(res['root2'])).toEqual([ElementViolationType.INVALID_CONDITION]);
        expect(res['agg@inner2'].valid).toBe(true);
        expect(res['agg@inner3'].valid).toBe(true);
        expect(violationTypes(res['agg@inner4'])).toEqual([ElementViolationType.INVALID_CONDITION]);
    });

    it('detects required and invalid setting values', () => {
        const res = validate([control('a', { formGridOptions: { type: 'text', placeholder: '', variant: 'zzz' } })], ['a']);
        expect(res['a'].valid).toBe(false);
        const settingIds = (res['a'] as any).violations.map((v: any) => v.settingId);
        expect(settingIds).toEqual(['placeholder', 'variant']);
    });

    it('detects duplicate IDs', () => {
        const res = validate([control('a'), control('a')], ['a']);
        expect(violationTypes(res['a'])).toEqual([ElementViolationType.DUPLICATE_ID]);
    });

    it('warns about missing translations without invalidating', () => {
        const res = validate([control('a', { label: { en: 'Label' } })], ['a']);
        expect(res['a'].valid).toBe(true);
        expect(res['a'].warnings.map((w) => w.type)).toEqual([ElementWarningType.MISSING_TRANSLATION]);
    });
});

describe('nested aggregates', () => {
    const aggregate = (id: string, elements: FormElement[] = []): FormElement => ({
        id,
        type: 'aggregate',
        label: { en: id, de: id },
        uiSchemaPage: 0,
        formGridOptions: { type: 'text', placeholder: 'foo' },
        elements,
    });
    const container = (id: string, elements: FormElement[] = []): FormElement => ({
        id,
        type: 'container',
        label: {},
        uiSchemaPage: 0,
        formGridOptions: { type: 'heading' },
        elements,
    });

    it('detects aggregates within aggregates, also through containers', () => {
        const res = validate([
            aggregate('outer', [
                aggregate('direct'),
                container('box', [aggregate('indirect')]),
            ]),
            container('rootBox', [aggregate('fine')]),
        ], ['outer', 'fine']);

        expect(violationTypes(res['outer'])).not.toContain(ElementViolationType.NESTED_AGGREGATE);
        expect(violationTypes(res['fine'])).not.toContain(ElementViolationType.NESTED_AGGREGATE);
        expect(violationTypes(res['outer@direct'])).toContain(ElementViolationType.NESTED_AGGREGATE);
        expect(violationTypes(res['outer@indirect'])).toContain(ElementViolationType.NESTED_AGGREGATE);
    });

    it('hasNestedAggregate checks the element and its descendants', () => {
        expect(hasNestedAggregate(aggregate('a'), false)).toBe(false);
        expect(hasNestedAggregate(aggregate('a'), true)).toBe(true);
        expect(hasNestedAggregate(container('c', [aggregate('a')]), false)).toBe(false);
        expect(hasNestedAggregate(container('c', [aggregate('a')]), true)).toBe(true);
        expect(hasNestedAggregate(aggregate('a', [container('c', [aggregate('b')])]), false)).toBe(true);
        expect(hasNestedAggregate(control('x'), true)).toBe(false);
    });
});

describe('tab validation', () => {
    it('has no tab entries for a valid element', () => {
        const res = validate([control('a')], ['a']);
        expect(res['a'].tabs).toEqual({ definition: null, settings: null, translations: null });
    });

    it('assigns violations and warnings to the tab where they can be resolved', () => {
        const res = validate([
            control('a', {
                label: {},
                formGridOptions: { type: 'text', placeholder: '', condition: { source: { control: 'missing' }, equals: 'x' } },
            }),
            control('b', { label: { en: 'Label' } }),
        ], ['a', 'b']);

        expect(res['a'].tabs).toEqual({ definition: null, settings: 'alert', translations: 'alert' });
        expect(res['b'].tabs).toEqual({ definition: null, settings: null, translations: 'warning' });
    });

    it('prefers alerts over warnings in the same tab', () => {
        // Missing label (alert) and missing translations (warning) both belong to the translations tab
        const res = validate([control('a', { label: {} })], ['a']);
        expect(res['a'].tabs.translations).toBe('alert');
    });

    it('does not assign violations which can not be resolved in a tab', () => {
        const res = validate([control('a'), control('a')], ['a']);
        expect(violationTypes(res['a'])).toEqual([ElementViolationType.DUPLICATE_ID]);
        expect(res['a'].tabs).toEqual({ definition: null, settings: null, translations: null });
    });
});
