import { ComponentFixture, TestBed } from '@angular/core/testing';
import { I18nNotificationService, I18nService } from '@gentics/cms-components';
import { FormElement, FormSchema, FormSettingType, FormTypeConfiguration, FormUISchema } from '@gentics/cms-models';
import { TranslateStore } from '@ngx-translate/core';
import { FormGridEditMode, FormGridViewMode } from '../../models';
import { FormGridComponent } from './form-grid.component';

const CONFIG = {
    type: 'generic',
    pluginName: 'forms',
    controls: {
        text: { labelI18n: { en: 'Text' } },
        aggregate: { labelI18n: { en: 'Aggregate' }, aggregate: true },
    },
    blocks: {
        group: { labelI18n: { en: 'Group' }, container: true },
    },
    flows: [],
} as unknown as FormTypeConfiguration;

function aggregate(id: string, elements: FormElement[] = []): FormElement {
    return { id, type: 'aggregate', label: { en: id }, formGridOptions: { type: 'aggregate' }, elements, uiSchemaPage: 0 };
}

/** Creates a minimal clipboard event, which stores the data set via `setData` */
function clipboardEvent(store: Record<string, string>): ClipboardEvent {
    return {
        clipboardData: {
            getData: (type: string) => store[type] ?? '',
            setData: (type: string, value: string) => {
                store[type] = value;
            },
        },
        preventDefault: () => {},
    } as unknown as ClipboardEvent;
}

function element(id: string, type: string, elements?: FormElement[]): FormElement {
    const el: any = { id, type: elements ? 'container' : 'property', label: { en: id }, formGridOptions: { type } };
    if (elements) {
        el.elements = elements;
    }
    return el;
}

describe('FormGridComponent', () => {
    let fixture: ComponentFixture<FormGridComponent>;
    let component: FormGridComponent;
    let rootId: string;

    beforeEach(() => {
        TestBed.configureTestingModule({
            declarations: [FormGridComponent],
            providers: [
                { provide: I18nService, useValue: { getCurrentLanguage: () => 'en', fromObject: (value: any) => value?.en } },
                { provide: TranslateStore, useValue: {} },
                { provide: I18nNotificationService, useValue: { show: () => {} } },
            ],
        });
        TestBed.overrideTemplate(FormGridComponent, '');
        fixture = TestBed.createComponent(FormGridComponent);
        component = fixture.componentInstance;
        rootId = component.ELEMENT_ROOT_CONTAINER_ID;
    });

    function setup(elements: FormElement[], schema: FormSchema): void {
        const ref = fixture.componentRef;
        ref.setInput('config', CONFIG);
        ref.setInput('mode', FormGridEditMode.FULL);
        ref.setInput('languages', ['en']);
        ref.setInput('viewMode', FormGridViewMode.EDITOR);
        ref.setInput('flowId', 'default');
        ref.setInput('pageIndex', 0);
        ref.setInput('schema', schema);
        ref.setInput('uiSchema', {
            key: '',
            version: '',
            pages: [{ pagename: { en: 'page' }, elements }],
        });
        fixture.detectChanges();
    }

    it('moves an element out of a non-aggregate container', () => {
        setup(
            [element('group1', 'group', [element('email', 'text')])],
            { key: '', version: '', properties: { email: { type: 'text' } } },
        );

        component.moveElementToContainer({
            pageIndex: 0,
            elementId: 'email',
            fromContainerId: 'group1',
            fromContextId: rootId,
            toContainerId: rootId,
            toContextId: rootId,
            targetIndex: 0,
        });

        const rootElements = component.uiSchema().pages[0].elements;
        expect(rootElements.map((el) => el.id)).toEqual(['email', 'group1']);
        expect(rootElements[1].elements).toEqual([]);
        expect(Object.keys(component.schema().properties)).toEqual(['email']);
    });

    it('keeps the element in place when the target container cannot be found', () => {
        const schema: FormSchema = { key: '', version: '', properties: {} };
        setup(
            [element('outer', 'group', [element('inner', 'group', [])])],
            schema,
        );
        const uiSchemaBefore = structuredClone(component.uiSchema());

        // Moving a container into its own child: the target is only reachable through the moved element
        component.moveElementToContainer({
            pageIndex: 0,
            elementId: 'outer',
            fromContainerId: rootId,
            fromContextId: rootId,
            toContainerId: 'inner',
            toContextId: rootId,
            targetIndex: 0,
        });

        expect(component.uiSchema()).toEqual(uiSchemaBefore);
        expect(component.schema()).toEqual(schema);
    });

    describe('aggregates', () => {
        function aggregateSchema(): FormSchema {
            return {
                key: '',
                version: '',
                properties: {
                    email: { type: 'text' },
                    agg: { type: 'aggregate', properties: { inner: { type: 'text' } } },
                    agg2: { type: 'aggregate', properties: {} },
                },
            };
        }

        function aggregateSetup(): void {
            setup([
                element('email', 'text'),
                aggregate('agg', [element('inner', 'text')]),
                aggregate('agg2'),
            ], aggregateSchema());
        }

        function copy(elementId: string, contextId: string): Record<string, string> {
            const store: Record<string, string> = {};
            component.setSelectedElement({ elementId, contextId });
            component.handleCopyEvent(clipboardEvent(store));
            return store;
        }

        it('detects aggregates by the control configuration, not the type name', () => {
            const config = {
                ...CONFIG,
                controls: { ...CONFIG.controls, list: { labelI18n: { en: 'List' }, aggregate: true } },
            } as unknown as FormTypeConfiguration;
            setup([
                { ...aggregate('agg', [element('inner', 'text')]), formGridOptions: { type: 'list' } },
            ], {
                key: '',
                version: '',
                properties: { agg: { type: 'list', properties: { inner: { type: 'text' } } } },
            });
            fixture.componentRef.setInput('config', config);
            fixture.detectChanges();

            expect(Object.keys(component.schemaPropertiesMap())).toEqual(['agg', 'agg@inner']);

            component.setSelectedElement({ elementId: 'inner', contextId: 'agg' });
            expect(component.selectedElementUniqueId()).toBe('agg@inner');
            expect(component.selectedElementSchema()).toEqual({ type: 'text' });
        });

        it('does not move an aggregate into another aggregate', () => {
            aggregateSetup();
            const uiSchemaBefore = structuredClone(component.uiSchema());
            const schemaBefore = structuredClone(component.schema());

            component.moveElementToContainer({
                pageIndex: 0,
                elementId: 'agg2',
                fromContainerId: rootId,
                fromContextId: rootId,
                toContainerId: 'agg',
                toContextId: 'agg',
                targetIndex: 0,
            });

            expect(component.uiSchema()).toEqual(uiSchemaBefore);
            expect(component.schema()).toEqual(schemaBefore);
        });

        it('pastes a control into the schema of the selected aggregate', () => {
            aggregateSetup();
            const store = copy('email', rootId);

            component.setSelectedElement({ elementId: 'agg', contextId: rootId });
            component.handlePasteEvent(clipboardEvent(store));

            const aggEl = component.uiSchema().pages[0].elements.find((el) => el.id === 'agg');
            expect(aggEl.elements.length).toBe(2);
            const newId = aggEl.elements[1].id;
            expect(newId).not.toBe('email');

            const properties = component.schema().properties;
            expect(Object.keys(properties)).toEqual(['email', 'agg', 'agg2']);
            expect(Object.keys(properties['agg'].properties)).toEqual(['inner', newId]);
        });

        it('pastes a control copied from an aggregate to the root schema', () => {
            aggregateSetup();
            const store = copy('inner', 'agg');

            component.clearSelectedElement();
            component.handlePasteEvent(clipboardEvent(store));

            const rootElements = component.uiSchema().pages[0].elements;
            const newId = rootElements[rootElements.length - 1].id;
            const properties = component.schema().properties;

            expect(properties[newId]).toEqual(expect.objectContaining({ type: 'text' }));
            expect(Object.keys(properties['agg'].properties)).toEqual(['inner']);
        });

        it('pastes an aggregate with its children re-mapped to the new IDs', () => {
            aggregateSetup();
            const store = copy('agg', rootId);

            component.clearSelectedElement();
            component.handlePasteEvent(clipboardEvent(store));

            const rootElements = component.uiSchema().pages[0].elements;
            const pasted = rootElements[rootElements.length - 1];
            const newChildId = pasted.elements[0].id;
            const properties = component.schema().properties;

            expect(pasted.id).not.toBe('agg');
            expect(newChildId).not.toBe('inner');
            expect(Object.keys(properties[pasted.id].properties)).toEqual([newChildId]);
            // The original aggregate stays untouched
            expect(Object.keys(properties['agg'].properties)).toEqual(['inner']);
        });

        it('aborts pasting an aggregate into another aggregate', () => {
            aggregateSetup();
            const store = copy('agg2', rootId);
            const uiSchemaBefore = structuredClone(component.uiSchema());
            const schemaBefore = structuredClone(component.schema());

            component.setSelectedElement({ elementId: 'agg', contextId: rootId });
            component.handlePasteEvent(clipboardEvent(store));

            expect(component.uiSchema()).toEqual(uiSchemaBefore);
            expect(component.schema()).toEqual(schemaBefore);
        });
    });

    describe('edit-tab validation', () => {
        const SETTINGS = [
            { id: 'schemaSetting', type: FormSettingType.STRING, labelI18n: { en: 'Schema' }, required: true, backend: true },
            { id: 'elementSetting', type: FormSettingType.STRING, labelI18n: { en: 'Element' }, required: true },
            { id: 'text', type: FormSettingType.TRANSLATION, labelI18n: { en: 'Text' }, required: true },
        ];
        const TAB_CONFIG = {
            ...CONFIG,
            controls: { ...CONFIG.controls, validated: { labelI18n: { en: 'Validated' }, settings: SETTINGS } },
            blocks: { ...CONFIG.blocks, validatedBlock: { labelI18n: { en: 'Validated Block' }, settings: SETTINGS } },
        } as unknown as FormTypeConfiguration;

        function tabSetup(elements: FormElement[], schema: FormSchema, languages: string[] = ['en']): void {
            setup(elements, schema);
            fixture.componentRef.setInput('config', TAB_CONFIG);
            fixture.componentRef.setInput('languages', languages);
            fixture.detectChanges();
        }

        it('assigns violations to the tab where they can be resolved', () => {
            const el = element('ctl', 'validated');
            el.label = {};
            el.formGridOptions.condition = { source: { control: 'missing' }, equals: 'x' };
            tabSetup([el], { key: '', version: '', properties: { ctl: { type: 'validated' } } });

            component.setSelectedElement({ elementId: 'ctl', contextId: rootId });

            expect(component.tabValidation()).toEqual({
                definition: 'alert',
                settings: 'alert',
                translations: 'alert',
            });
            expect(component.tabIcons()).toEqual({ definition: 'error', settings: 'error', translations: 'error' });
            expect(component.tabValidationClasses()).toEqual([
                'tab-validation-definition-alert',
                'tab-validation-settings-alert',
                'tab-validation-translations-alert',
            ]);
        });

        it('shows a warning for missing translations only', () => {
            const el = element('ctl', 'validated');
            el.formGridOptions = { type: 'validated', elementSetting: 'x', text: { en: 'Text', de: 'Text' } };
            tabSetup([el], {
                key: '',
                version: '',
                properties: { ctl: { type: 'validated', formGridOptions: { schemaSetting: 'y' } as any } },
            }, ['en', 'de']);

            component.setSelectedElement({ elementId: 'ctl', contextId: rootId });

            expect(component.tabValidation()).toEqual({ definition: null, settings: null, translations: 'warning' });
            expect(component.tabIcons()).toEqual({ definition: '', settings: '', translations: 'warning' });
        });

        it('assigns backend settings of blocks to the settings tab', () => {
            const el = element('blk', 'validatedBlock');
            el.formGridOptions = { type: 'validatedBlock', elementSetting: 'x', text: { en: 'Text' } };
            tabSetup([el], { key: '', version: '', properties: {} });

            component.setSelectedElement({ elementId: 'blk', contextId: rootId });

            expect(component.tabValidation()).toEqual({ definition: null, settings: 'alert', translations: null });
        });
    });
});
