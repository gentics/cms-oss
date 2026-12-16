import { Component, DebugElement, NO_ERRORS_SCHEMA, ViewChild } from '@angular/core';
import { ComponentFixture, flush, TestBed, tick } from '@angular/core/testing';
import { FormGroup, FormsModule, NgControl, ReactiveFormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { BrowseBoxComponent, CmsComponentsModule, GCMS_UI_SERVICES_PROVIDER, I18nInputComponent } from '@gentics/cms-components';
import { RepositoryBrowserOptions } from '@gentics/cms-integration-api-models';
import { EditableFormData, Form, FormTypeConfigurationListResponse, ItemInNode, Language, Page, PageResponse, Raw, ResponseCode } from '@gentics/cms-models';
import { getExamplePageData } from '@gentics/cms-models/testing';
import { GCMSRestClientService } from '@gentics/cms-rest-client-angular';
import { GCMSTestRestClientService } from '@gentics/cms-rest-client-angular/testing';
import { FormProperties, GenticsUICoreModule, SelectComponent } from '@gentics/ui-core';
import { of } from 'rxjs';
import { componentTest, configureComponentTest } from '../../../../testing';
import { Api } from '../../../core/providers/api';
import { GcmsUiServicesProvider } from '../../../core/providers/gcms-ui-services/gcms-ui-services.service';
import { ApplicationStateService } from '../../../state';
import { TestApplicationState } from '../../../state/test-application-state.mock';
import { RepositoryBrowserClient } from '../../providers/repository-browser-client/repository-browser-client.service';
import { SelectedItemHelper } from '../../util/selected-item-helper/selected-item-helper';
import { FormPropertiesComponent } from './form-properties.component';

type PageWithNodeId = ItemInNode<Page<Raw>>;

describe('FormProperties', () => {

    let client: GCMSTestRestClientService;
    function setupClient(): void {
        client = TestBed.inject(GCMSRestClientService) as any;

        spyOn(client.form, 'listConfigurations').and.callFake(() => {
            return of({
                responseInfo: {
                    responseCode: ResponseCode.OK,
                },
                items: [],
                hasMoreItems: false,
                numItems: 0,
            } as FormTypeConfigurationListResponse);
        });
    }

    beforeEach(() => {
        configureComponentTest({
            imports: [
                GenticsUICoreModule.forRoot(),
                CmsComponentsModule,
                FormsModule,
                ReactiveFormsModule,
            ],
            providers: [
                { provide: Api, useClass: MockApi },
                { provide: ApplicationStateService, useClass: TestApplicationState },
                { provide: RepositoryBrowserClient, useClass: MockRepositoryBrowserClient },
                { provide: GCMSRestClientService, useClass: GCMSTestRestClientService },
                { provide: GcmsUiServicesProvider, useValue: null },
                { provide: GCMS_UI_SERVICES_PROVIDER, useValue: null },
            ],
            declarations: [
                TestComponent,
                FormPropertiesComponent,
                I18nInputComponent,
                BrowseBoxComponent,
            ],
            schemas: [NO_ERRORS_SCHEMA],
        });
    });

    describe('language selection', () => {
        const getLanguageSelectionElement = (fixture: ComponentFixture<TestComponent>): DebugElement | null =>
            fixture.debugElement.query(By.css('[formcontrolname="languages"]'));

        it('does show language selection if two languages are available',
            componentTest(() => TestComponent, (fixture, instance) => {
                setupClient();
                instance.isMultiLang = true;
                instance.languages = [
                    {
                        code: 'de',
                        id: 1,
                        name: 'Deutsch',
                    },
                    {
                        code: 'en',
                        id: 2,
                        name: 'Englisch',
                    },
                ];
                fixture.detectChanges();
                tick();
                fixture.whenRenderingDone();
                tick();

                const languageSelectionElement = getLanguageSelectionElement(fixture);
                expect(languageSelectionElement?.nativeElement).not.toBeNull();
                const langSelect: SelectComponent = languageSelectionElement.componentInstance;
                expect(langSelect.optionGroups[0].options.length).toEqual(2);
                flush();
            }),
        );

        it('does not show language selection if no languages are available',
            componentTest(() => TestComponent, (fixture, instance) => {
                setupClient();
                const languageSelectionElement = getLanguageSelectionElement(fixture);
                expect(languageSelectionElement).toBeNull();
            }),
        );
    });

    describe('external id', () => {
        const getExternalIdElement = (fixture: ComponentFixture<TestComponent>): DebugElement | null =>
            fixture.debugElement.query(By.css('[data-id="external-id"]'));

        it('shows the external id if the form has one',
            componentTest(() => TestComponent, (fixture, instance) => {
                setupClient();
                instance.propertiesForm.item = { id: 2, externalId: '84e3e3fc_TenantID_UKF', data: {} } as any;
                fixture.detectChanges();
                tick();

                const externalIdElement = getExternalIdElement(fixture);
                expect(externalIdElement).not.toBeNull();
                expect(externalIdElement.nativeElement.textContent).toContain('84e3e3fc_TenantID_UKF');
                flush();
            }),
        );

        it('does not show the external id if the form has none',
            componentTest(() => TestComponent, (fixture, instance) => {
                setupClient();
                instance.propertiesForm.item = { id: 2, data: {} } as any;
                fixture.detectChanges();
                tick();

                expect(getExternalIdElement(fixture)).toBeNull();
                flush();
            }),
        );
    });

    describe('success url', () => {
        const SUCCESS_URL = 'https://gentics.com';

        it('stores an external success url in data.successUrl',
            componentTest(() => TestComponent, (fixture, instance) => {
                setupClient();
                instance.languages = [{ code: 'en', id: 1, name: 'English' }];
                instance.value = {
                    languages: ['en'],
                    data: {
                        successPageId: 0,
                        successNodeId: 0,
                    },
                };
                fixture.detectChanges();
                tick();

                const properties = instance.propertiesForm;
                // Same as selecting the "external url" radio button
                properties.updateInternalSuccessPage(false);
                fixture.detectChanges();
                tick();

                const urlInput = fixture.debugElement.query(By.directive(I18nInputComponent));
                expect(urlInput).not.toBeNull();
                urlInput.injector.get(NgControl).control.setValue({ en: SUCCESS_URL });
                fixture.detectChanges();
                tick();

                // Untyped on purpose: checks the actual key that is sent to the server
                const data: Record<string, unknown> = properties.form.value.data as any;
                expect(data['successUrl']).toEqual({ en: SUCCESS_URL });
                expect(Object.keys(data)).not.toContain('successUrlI18n');
                flush();
            }),
        );
    });

    describe('email template', () => {
        function callRepositoryBrowser(page: PageWithNodeId) {
            repositoryBrowserClient.openRepositoryBrowser = jasmine.createSpy('openRepositoryBrowser')
                .and.returnValue(Promise.resolve(page));
        }
        let repositoryBrowserClient: MockRepositoryBrowserClient;

        const TEST_PAGE = getExamplePageWithNodeId({ pageId: 111, nodeId: 11 });
        const TEST_PAGE_WITH_NO_VALUES = getExamplePageWithNodeId({ pageId: null, nodeId: null });

        beforeEach(() => {
            configureComponentTest({
                imports: [GenticsUICoreModule.forRoot(), FormsModule, ReactiveFormsModule],
                providers: [
                    { provide: SelectedItemHelper, useClass: MockSelectedItemHelper },
                ],
                declarations: [
                    TestComponent,
                    FormPropertiesComponent,
                ],
                schemas: [NO_ERRORS_SCHEMA],
            });
            repositoryBrowserClient = new MockRepositoryBrowserClient();
            setupClient();
        });

        it('useEmailPageTemplate should only be true if mailsource_pageid is set',
            componentTest(() => FormPropertiesComponent, (fixture, instance) => {
                const restClient = TestBed.inject(GCMSRestClientService);
                restClient.page.get = () => of({
                    page: TEST_PAGE,
                    responseInfo: {
                        responseCode: ResponseCode.OK,
                        responseMessage: 'mocked',
                    },
                    messages: [],
                } as PageResponse);

                instance.value = {
                    data: {
                        adminEmailNodeId: TEST_PAGE.nodeId,
                        adminEmailPageId: TEST_PAGE.id,
                    },
                } as Form;
                fixture.detectChanges();
                tick();

                expect(instance.useEmailPageTemplate).toBeTruthy();
            }),
        );

        it('openRepositoryBrowser returns the correct Promise and setEmailTemplatePage sets the correct ID',
            componentTest(() => FormPropertiesComponent, (fixture) => {
                const options: RepositoryBrowserOptions = { selectMultiple: false, allowedSelection: 'page' };
                const instance: FormPropertiesComponent = fixture.componentInstance;
                instance.ngOnInit();

                callRepositoryBrowser(TEST_PAGE);
                repositoryBrowserClient.openRepositoryBrowser(options)
                    .then((selectedTemplatePage: ItemInNode<Page<Raw>>) => {
                        instance.setEmailTemplatePage(selectedTemplatePage);
                    });
                tick();
                expect((instance.form.controls.data as FormGroup<FormProperties<EditableFormData>>).controls.adminEmailPageId.value).toBe(111);
            }),
        );
    });
});

@Component({
    template: `
        <gtx-form-properties
            #propertiesForm
            [isMultiLang]="isMultiLang"
            [languages]="languages"
            [value]="value"
        ></gtx-form-properties>
    `,
    standalone: false,
})
class TestComponent {
    @ViewChild('propertiesForm', { static: true })
    propertiesForm: FormPropertiesComponent;

    isMultiLang = true;
    languages: Language[] = [];
    value = {};
}

class MockApi {}

class MockRepositoryBrowserClient {
    openRepositoryBrowser = jasmine.createSpy('openRepositoryBrowser');
}

class MockSelectedItemHelper {
    setSelectedItem(item: any): void;
    setSelectedItem(item: number | any, nodeId?: number): void;
    setSelectedItem(itemId: number, nodeId?: number): void {
        // noop
    }
}

function getExamplePageWithNodeId({ pageId, nodeId }: { pageId: number; nodeId: number }): PageWithNodeId {
    const page: PageWithNodeId = getExamplePageData({ id: pageId }) as any;
    page.nodeId = nodeId;
    return page;
}
