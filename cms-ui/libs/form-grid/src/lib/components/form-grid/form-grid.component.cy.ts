import { NO_ERRORS_SCHEMA, provideZoneChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CmsComponentsModule } from '@gentics/cms-components';
import { FormGridModule } from '../../form-grid.module';
import { FormSchema, FormTypeConfiguration, FormUISchema } from '@gentics/cms-models';
import { GenticsUICoreModule } from '@gentics/ui-core';
import { FormGridComponent } from './form-grid.component';
import { provideTranslateService } from '@ngx-translate/core';
import { FormGridEditMode, FormGridViewMode } from '../../models';

describe('FormGridComponent', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [
                FormsModule,
                ReactiveFormsModule,
                GenticsUICoreModule.forRoot(),
                CmsComponentsModule,
                FormGridModule,
            ],
            providers: [
                provideTranslateService(),
                provideZoneChangeDetection(),
            ],
            schemas: [NO_ERRORS_SCHEMA],
        });
    });

    it('should render', () => {
        cy.mount(FormGridComponent, {
            componentProperties: {
                config: {
                    type: 'generic',
                    pluginName: 'forms',
                    controls: {},
                    flows: [
                        {
                            id: 'default',
                            labelI18n: {
                                en: 'default',
                            },
                            nameTranslationKey: 'foobar',
                            steps: [],
                        },
                    ],
                },
                mode: FormGridEditMode.FULL,
                languages: ['en'],
                schema: {
                    key: '',
                    version: '',
                    properties: {},
                },
                uiSchema: {
                    key: '',
                    version: '',
                    pages: [
                        {
                            pagename: {
                                en: 'foo bar',
                            },
                            elements: [],
                        },
                    ],
                },
                pageIndex: 0,
                viewMode: FormGridViewMode.EDITOR,
                flowId: 'default',
            },
        }).detectChanges();

        cy.get('.editor-shell')
            .should('be.visible');
    });

    describe('Disabled & Preview', () => {
        const CONFIG = {
            type: 'generic',
            pluginName: 'forms',
            controls: {
                text: { labelI18n: { en: 'Text' } },
            },
            blocks: {
                group: { labelI18n: { en: 'Group' }, container: true },
            },
            flows: [],
        } as unknown as FormTypeConfiguration;

        const SCHEMA: FormSchema = {
            key: '',
            version: '',
            properties: {
                name: { type: 'text' },
                email: { type: 'text' },
            },
        };

        const UI_SCHEMA = {
            key: '',
            version: '',
            pages: [{
                pagename: { en: 'Page' },
                elements: [
                    {
                        id: 'name',
                        type: 'property',
                        label: { en: 'Name' },
                        formGridOptions: { type: 'text', numberOfColumns: 6 },
                    },
                    {
                        id: 'group1',
                        type: 'container',
                        label: { en: 'Group' },
                        formGridOptions: { type: 'group', numberOfColumns: 12 },
                        elements: [{
                            id: 'email',
                            type: 'property',
                            label: { en: 'Email' },
                            formGridOptions: { type: 'text', numberOfColumns: 6 },
                        }],
                    },
                    {
                        id: 'unknown',
                        type: 'property',
                        label: { en: 'Unknown' },
                        formGridOptions: { type: 'does-not-exist', numberOfColumns: 12 },
                    },
                ],
            }],
        } as unknown as FormUISchema;

        const ELEMENT_IDS = ['name', 'group1', 'email', 'unknown'];

        function mountGrid(mode: FormGridEditMode, disabled: boolean) {
            return cy.mount(FormGridComponent, {
                componentProperties: {
                    config: CONFIG,
                    mode,
                    disabled,
                    languages: ['en'],
                    schema: structuredClone(SCHEMA),
                    uiSchema: structuredClone(UI_SCHEMA),
                    pageIndex: 0,
                    viewMode: FormGridViewMode.EDITOR,
                    flowId: 'default',
                },
            }).then(({ fixture, component }) => {
                fixture.detectChanges();
                cy.wrap(component, { log: false }).as('grid');
                return cy.wrap(fixture, { log: false });
            });
        }

        function item(id: string) {
            return cy.get(`.editor-main .form-item[data-element-id="${id}"]`);
        }

        /** Starts a (native) drag of the element the same way as the browser would, and drops it again. */
        function checkDragging(id: string, canDrag: boolean): void {
            item(id).find('.element-title').first().as('title');
            cy.get('@title').trigger('pointerdown', { button: 0, pointerType: 'mouse', force: true });
            cy.get('@title').trigger('dragstart', { dataTransfer: new DataTransfer(), force: true });
            if (!canDrag) {
                // The start is emitted delayed, and would otherwise always succeed immediately
                // eslint-disable-next-line cypress/no-unnecessary-waiting
                cy.wait(200);
            }
            cy.get('.editor-main .element-moving').should(canDrag ? 'exist' : 'not.exist');
            cy.get('@title').trigger('drop', { dataTransfer: new DataTransfer(), force: true });
            cy.get('.editor-main .element-moving').should('not.exist');
        }

        function checkEditable(editable: boolean): void {
            for (const id of ELEMENT_IDS) {
                item(id).should('exist');
                item(id).children('.grid-resize-handle').should('have.length', editable ? 1 : 0);
                item(id).children('.element-container').find('.delete-button').should('have.length', editable ? 1 : 0);
                // Unknown elements never have a visibility button
                item(id).children('.element-container').find('.visibility-button')
                    .should('have.length', editable && id !== 'unknown' ? 1 : 0);
            }

            cy.get('.resize-grid-overlay').should(editable ? 'exist' : 'not.exist');
            // Editing, deleting, and adding of pages
            cy.get('gtx-form-page-manager gtx-button').should('have.length', editable ? 3 : 0);

            checkDragging('name', editable);
            checkDragging('email', editable);
        }

        function checkUnchanged(): void {
            cy.get<FormGridComponent>('@grid').should((grid) => {
                expect(grid.schema()).to.deep.equal(SCHEMA);
                expect(grid.uiSchema()).to.deep.equal(UI_SCHEMA);
            });
        }

        it('should be editable when it is neither disabled nor in preview', () => {
            mountGrid(FormGridEditMode.FULL, false);
            checkEditable(true);
        });

        it('should not be editable when in preview', () => {
            mountGrid(FormGridEditMode.NONE, false);
            checkEditable(false);
            checkUnchanged();
        });

        for (const mode of [FormGridEditMode.FULL, FormGridEditMode.RESTRICTED]) {
            it(`should not be editable when disabled in ${mode} mode`, () => {
                mountGrid(mode, true);
                checkEditable(false);
                checkUnchanged();
            });
        }

        it('should disable the element settings when disabled', () => {
            mountGrid(FormGridEditMode.FULL, true);
            item('name').find('.element-title').click();
            item('name').should('have.class', 'is-selected');

            cy.get('.editor-panel--right [data-control="mandatory"] input').should('be.disabled');
            cy.get('.editor-panel--right .tab-link[data-id="translations"]').click();
            for (const control of ['label', 'description', 'summary']) {
                cy.get(`.editor-panel--right [data-control="${control}"] input`).should('be.disabled');
            }
            checkUnchanged();
        });

        it('should apply changes to the disabled state', () => {
            mountGrid(FormGridEditMode.FULL, false).then((fixture) => {
                checkEditable(true);

                cy.then(() => {
                    fixture.componentRef.setInput('disabled', true);
                    fixture.detectChanges();
                });
                checkEditable(false);

                cy.then(() => {
                    fixture.componentRef.setInput('disabled', false);
                    fixture.detectChanges();
                });
                checkEditable(true);
            });
        });
    });
});
