import { ComponentFixture, TestBed } from '@angular/core/testing';
import { I18nService } from '@gentics/cms-components';
import { FormSettingConfiguration, FormSettingType, FormTypeConfiguration } from '@gentics/cms-models';
import { ModalService } from '@gentics/ui-core';
import { FormGridEditMode } from '../../models';
import { FormGridElementsContainerComponent } from './form-grid-elements-container.component';

const ROOT_ID = 'root';

describe('FormGridElementsContainerComponent', () => {
    let fixture: ComponentFixture<FormGridElementsContainerComponent>;
    let component: FormGridElementsContainerComponent;

    function setup(settings: FormSettingConfiguration[]): void {
        TestBed.configureTestingModule({
            declarations: [FormGridElementsContainerComponent],
            providers: [
                { provide: I18nService, useValue: { getCurrentLanguage: () => 'en' } },
                { provide: ModalService, useValue: {} },
            ],
        });
        TestBed.overrideTemplate(FormGridElementsContainerComponent, '');
        fixture = TestBed.createComponent(FormGridElementsContainerComponent);
        component = fixture.componentInstance;

        const ref = fixture.componentRef;
        const config: FormTypeConfiguration = {
            type: 'generic',
            pluginName: 'forms',
            controls: { datetime: { labelI18n: { en: 'Date' }, settings } },
            flows: [],
        };
        ref.setInput('config', config);
        ref.setInput('id', ROOT_ID);
        ref.setInput('rootId', ROOT_ID);
        ref.setInput('contextId', ROOT_ID);
        ref.setInput('parentId', ROOT_ID);
        ref.setInput('level', 0);
        ref.setInput('isAggregate', false);
        ref.setInput('controlTypeNames', new Set(['datetime']));
        ref.setInput('elementMap', {});
        ref.setInput('schemaPropertiesMap', {});
        ref.setInput('gridSurface', document.createElement('div'));
        ref.setInput('mode', FormGridEditMode.FULL);
        ref.setInput('languages', ['en']);
        ref.setInput('pageIndex', 0);
        ref.setInput('elements', []);
        ref.setInput('schema', { key: '', version: '', properties: {} });
        fixture.detectChanges();
    }

    function addDatetime(): { element: any; schema: any } {
        (component as any).addNewElement('datetime', 0, true, null);
        const element = component.elements()[0];
        return { element, schema: component.schema().properties[element.id] };
    }

    it('applies the default value of a backend setting to the schema of a new element', () => {
        setup([{
            type: FormSettingType.BOOLEAN,
            id: 'dateOnly',
            labelI18n: { en: 'Date only' },
            backend: true,
            propertyPath: 'dateOnly',
            defaultValue: true,
        }]);

        const { element, schema } = addDatetime();

        expect(schema.dateOnly).toBe(true);
        expect(element.dateOnly).toBeUndefined();
    });

    it('applies the default value of a non-backend setting to the new element', () => {
        setup([{
            type: FormSettingType.BOOLEAN,
            id: 'flag',
            labelI18n: { en: 'Flag' },
            defaultValue: true,
        }]);

        const { element, schema } = addDatetime();

        expect(element.formGridOptions.flag).toBe(true);
        expect(schema.formGridOptions).toBeUndefined();
    });

    it('does not set a value when the setting has no default value', () => {
        setup([{
            type: FormSettingType.BOOLEAN,
            id: 'dateOnly',
            labelI18n: { en: 'Date only' },
            backend: true,
            propertyPath: 'dateOnly',
        }]);

        expect('dateOnly' in addDatetime().schema).toBe(false);
    });
});
