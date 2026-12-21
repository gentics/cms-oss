import { ComponentFixture, TestBed } from '@angular/core/testing';
import { I18nService } from '@gentics/cms-components';
import { FormElement, FormSchema, FormTypeConfiguration } from '@gentics/cms-models';
import { ModalService } from '@gentics/ui-core';
import { FormGridEditMode } from '../../models';
import { FormGridElementsContainerComponent } from './form-grid-elements-container.component';

const ROOT_ID = 'root';

const CONFIG = {
    type: 'generic',
    pluginName: 'forms',
    controls: {
        text: { labelI18n: { en: 'Text' } },
        aggregate: { labelI18n: { en: 'Aggregate' }, aggregate: true },
    },
    blocks: {
        group: { labelI18n: { en: 'Group' }, container: true },
        conditionalcontainer: { labelI18n: { en: 'Conditional container' }, container: true },
    },
    flows: [],
} as unknown as FormTypeConfiguration;

function field(id: string): FormElement {
    return { id, type: 'property', label: { en: id }, formGridOptions: { type: 'text' }, uiSchemaPage: 0 };
}

function container(id: string, type: string, elements: FormElement[]): FormElement {
    return { id, type: 'container', label: { en: id }, formGridOptions: { type }, elements, uiSchemaPage: 0 };
}

function aggregate(id: string, elements: FormElement[]): FormElement {
    return { id, type: 'aggregate', label: { en: id }, formGridOptions: { type: 'aggregate' }, elements, uiSchemaPage: 0 };
}

function schema(properties: Record<string, any>): FormSchema {
    return { key: '', version: '', properties };
}

function textProp(id: string, mandatory = false): any {
    return { type: 'text', name: id, mandatory };
}

describe('FormGridElementsContainerComponent', () => {
    let fixture: ComponentFixture<FormGridElementsContainerComponent>;
    let component: FormGridElementsContainerComponent;

    beforeEach(() => {
        TestBed.configureTestingModule({
            declarations: [FormGridElementsContainerComponent],
            providers: [
                { provide: I18nService, useValue: { instant: (key: string) => key, fromObject: (value: any) => value?.en } },
                // Confirm every delete dialog
                { provide: ModalService, useValue: { dialog: () => Promise.resolve({ open: () => Promise.resolve(true) }) } },
            ],
        });
        TestBed.overrideTemplate(FormGridElementsContainerComponent, '');
        fixture = TestBed.createComponent(FormGridElementsContainerComponent);
        component = fixture.componentInstance;
    });

    /** Sets up the container. Without `aggregateId` it is the root container, otherwise the container of that aggregate. */
    function setup(elements: FormElement[], formSchema: FormSchema, aggregateId?: string): void {
        const ref = fixture.componentRef;
        ref.setInput('rootId', ROOT_ID);
        ref.setInput('id', aggregateId ?? ROOT_ID);
        ref.setInput('contextId', ROOT_ID);
        ref.setInput('parentId', ROOT_ID);
        ref.setInput('config', CONFIG);
        ref.setInput('controlTypeNames', new Set(Object.keys(CONFIG.controls)));
        ref.setInput('level', aggregateId ? 1 : 0);
        ref.setInput('mode', FormGridEditMode.FULL);
        ref.setInput('pageIndex', 0);
        ref.setInput('languages', ['en']);
        ref.setInput('isAggregate', !!aggregateId);
        ref.setInput('schema', formSchema);
        ref.setInput('elements', elements);
        ref.setInput('elementMap', {});
        ref.setInput('schemaPropertiesMap', formSchema.properties);
        ref.setInput('gridSurface', document.createElement('div'));
        fixture.detectChanges();
    }

    async function deleteElement(element: FormElement): Promise<void> {
        component.deleteElement(new MouseEvent('click'), element);
        await fixture.whenStable();
    }

    describe('deleteElement', () => {
        it('removes the schema property of a deleted control', async () => {
            const elements = [field('keep'), field('remove')];
            setup(elements, schema({ keep: textProp('keep'), remove: textProp('remove') }));

            await deleteElement(elements[1]);

            expect(component.elements().map((el) => el.id)).toEqual(['keep']);
            expect(Object.keys(component.schema().properties)).toEqual(['keep']);
        });

        it('removes the schema properties of all (nested) children of a deleted container', async () => {
            const cond = container('cond', 'conditionalcontainer', [
                field('innerMandatory'),
                container('group', 'group', [field('deep')]),
            ]);
            const elements = [field('keep'), cond];
            setup(elements, schema({
                keep: textProp('keep'),
                innerMandatory: textProp('innerMandatory', true),
                deep: textProp('deep'),
            }));

            await deleteElement(cond);

            expect(component.elements().map((el) => el.id)).toEqual(['keep']);
            expect(Object.keys(component.schema().properties)).toEqual(['keep']);
        });

        it('removes an aggregate inside a deleted container, but not root properties sharing an ID with its children', async () => {
            const cond = container('cond', 'conditionalcontainer', [
                aggregate('agg', [field('shared')]),
            ]);
            const elements = [field('shared'), cond];
            setup(elements, schema({
                shared: textProp('shared'),
                agg: { type: 'aggregate', name: 'agg', isList: true, properties: { shared: textProp('shared') } },
            }));

            await deleteElement(cond);

            expect(component.elements().map((el) => el.id)).toEqual(['shared']);
            expect(Object.keys(component.schema().properties)).toEqual(['shared']);
        });

        it('removes the schema property of a control deleted inside an aggregate from the aggregate schema', async () => {
            const elements = [field('keep'), field('shared')];
            setup(elements, schema({
                shared: textProp('shared'),
                agg: { type: 'aggregate', name: 'agg', isList: true, properties: { keep: textProp('keep'), shared: textProp('shared') } },
            }), 'agg');

            await deleteElement(elements[1]);

            expect(component.elements().map((el) => el.id)).toEqual(['keep']);
            expect(Object.keys(component.schema().properties)).toEqual(['shared', 'agg']);
            expect(Object.keys(component.schema().properties.agg.properties)).toEqual(['keep']);
        });

        it('removes the children of a container deleted inside an aggregate from the aggregate schema', async () => {
            const group = container('group', 'group', [field('shared')]);
            const elements = [field('keep'), group];
            setup(elements, schema({
                shared: textProp('shared'),
                agg: { type: 'aggregate', name: 'agg', isList: true, properties: { keep: textProp('keep'), shared: textProp('shared') } },
            }), 'agg');

            await deleteElement(group);

            expect(component.elements().map((el) => el.id)).toEqual(['keep']);
            expect(Object.keys(component.schema().properties)).toEqual(['shared', 'agg']);
            expect(Object.keys(component.schema().properties.agg.properties)).toEqual(['keep']);
        });
    });
});
