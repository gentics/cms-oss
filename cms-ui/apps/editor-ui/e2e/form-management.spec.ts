import {
    AccessControlledType,
    CmsFormElementKeyI18nValuePair,
    FormSaveRequest,
    GcmsPermission,
    NodeFeature,
    TagPropertyType,
    Variant,
} from '@gentics/cms-models';
import {
    BASIC_TEMPLATE_ID,
    clickModalAction,
    clickNotificationAction,
    CONSTRUCT_TEST_FORM,
    EntityImporter,
    findNotification,
    FORM_ONE,
    FORM_TWO,
    GroupImportData,
    IMPORT_ID,
    IMPORT_TYPE,
    IMPORT_TYPE_GROUP,
    IMPORT_TYPE_USER,
    ImportPermissions,
    isVariant,
    ITEM_TYPE_FORM,
    ITEM_TYPE_PAGE,
    LANGUAGE_DE,
    LANGUAGE_EN,
    loginWithForm,
    matchesUrl,
    matchRequest,
    navigateToApp,
    NODE_MINIMAL,
    openContext,
    PAGE_ONE,
    PageImportData,
    pickSelectValue,
    TestSize,
    UserImportData,
    waitForResponseFrom,
} from '@gentics/e2e-utils';
import { cloneWithSymbols } from '@gentics/ui-core/utils/clone-with-symbols';
import { expect, Page, test } from '@playwright/test';
import { editorAction, expectItemLanguageCode, expectItemOffline, expectItemPublished, findItem, findList, itemAction, selectNode } from './helpers';

test.describe('Form Management', () => {
    test.skip(() => !isVariant(Variant.ENTERPRISE), 'Requires Enterpise features');

    const IMPORTER = new EntityImporter();
    const NAMESPACE = 'formmngt';

    const NEW_FORM_NAME = 'Hello World';
    const CHANGE_FORM_NAME = 'Hello World again';
    const NEW_FORM_DESCRIPTION = 'This is an example text';

    const TEST_GROUP_BASE: GroupImportData = {
        [IMPORT_TYPE]: IMPORT_TYPE_GROUP,
        [IMPORT_ID]: `group_${NAMESPACE}_editor`,

        description: 'Form Management: Editor',
        name: `group_${NAMESPACE}_editor`,
        permissions: [],
    };

    const TEST_USER: UserImportData = {
        [IMPORT_TYPE]: IMPORT_TYPE_USER,
        [IMPORT_ID]: `user_${NAMESPACE}_editor`,

        group: TEST_GROUP_BASE,

        email: 'something@example.com',
        firstName: 'FormManagement',
        lastName: 'Editor',
        login: `${NAMESPACE}_editor`,
        password: 'testforms',
    };

    test.beforeAll(async ({ request }) => {
        await test.step('Client Setup', async () => {
            IMPORTER.setApiContext(request);
            await IMPORTER.clearClient();
        });

        await test.step('Test Bootstrapping', async () => {
            await IMPORTER.cleanupTest();
            await IMPORTER.bootstrapSuite(TestSize.MINIMAL);
        });
    });

    test.beforeEach(async ({ request, context }) => {
        await test.step('Client Setup', async () => {
            IMPORTER.setApiContext(request);
            await context.clearCookies();
            await IMPORTER.clearClient();
        });

        await test.step('Common Test Setup', async () => {
            await IMPORTER.cleanupTest();
            await IMPORTER.setupTest(TestSize.MINIMAL);
        });

        await test.step('Specialized Test Setup', async () => {
            await IMPORTER.setupFeatures(TestSize.MINIMAL, {
                [NodeFeature.FORMS]: true,
            }) as any;
            await IMPORTER.importData([FORM_ONE]);
        });
    });

    async function setupWithPermissions(page: Page, permissions: ImportPermissions[]): Promise<void> {
        await test.step('Test User Setup', async () => {
            const TEST_GROUP = cloneWithSymbols(TEST_GROUP_BASE);
            TEST_GROUP.permissions = permissions;

            await IMPORTER.importData([
                TEST_GROUP,
                TEST_USER,
            ]);
        });

        await test.step('Open Editor-UI', async () => {
            await navigateToApp(page);
            await loginWithForm(page, TEST_USER);
            await selectNode(page, IMPORTER.get(NODE_MINIMAL).id);
        });
    }

    test('should be possible to create a new form', async ({ page }) => {
        await setupWithPermissions(page, [
            {
                type: AccessControlledType.NODE,
                instanceId: `${IMPORTER.get(NODE_MINIMAL).folderId}`,
                subObjects: true,
                perms: [
                    { type: GcmsPermission.READ, value: true },
                    { type: GcmsPermission.VIEW_FORM, value: true },
                    { type: GcmsPermission.CREATE_FORM, value: true },
                ],
            },
        ]);

        const list = findList(page, ITEM_TYPE_FORM);
        await list.locator('.header-controls [data-action="create-new-item"] button').click();

        const modal = page.locator('create-form-modal');
        const form = modal.locator('gtx-form-properties');

        await form.locator('[formcontrolname="name"] input').fill(NEW_FORM_NAME);
        await form.locator('[formcontrolname="description"] input').fill(NEW_FORM_DESCRIPTION);
        await pickSelectValue(form.locator('[formcontrolname="languages"]'), [LANGUAGE_DE]);

        const formUpdate = page.waitForResponse(matchRequest('POST', '/rest/form'));

        await modal.locator('.modal-footer [data-action="confirm"] button').click();

        const response = await formUpdate;
        const responseBody = await response.json();
        const formId = responseBody.item.id;

        await expect(list.locator(`[data-id="${formId}"]`)).toBeVisible();
    });

    test('should not be possible to edit the form properties without permissions', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-19638',
        }],
    }, async ({ page }) => {
        await setupWithPermissions(page, [
            {
                type: AccessControlledType.NODE,
                instanceId: `${IMPORTER.get(NODE_MINIMAL).folderId}`,
                subObjects: true,
                perms: [
                    { type: GcmsPermission.READ, value: true },
                    { type: GcmsPermission.VIEW_FORM, value: true },
                ],
            },
        ]);

        const formEntity = IMPORTER.get(FORM_ONE);
        const list = findList(page, ITEM_TYPE_FORM);
        const item = findItem(list, formEntity.id);

        await itemAction(item, 'properties');

        const form = page.locator('content-frame combined-properties-editor .properties-content gtx-form-properties');
        await expect(form.locator('[formcontrolname="name"] input')).toBeDisabled();
        await expect(form.locator('[formcontrolname="description"] input')).toBeDisabled();
    });

    test('should load forms on initial navigation', async ({ page }) => {
        const EDITING_FORM = IMPORTER.get(FORM_ONE);

        const loadReq = page.waitForResponse(matchRequest('GET', '/rest/form', {
            params: {
                folderId: `${EDITING_FORM.folderId}`,
            },
        }));

        await setupWithPermissions(page, [
            {
                type: AccessControlledType.NODE,
                instanceId: `${IMPORTER.get(NODE_MINIMAL).folderId}`,
                subObjects: true,
                perms: [
                    { type: GcmsPermission.READ, value: true },
                    { type: GcmsPermission.VIEW_FORM, value: true },
                ],
            },
        ]);

        await loadReq;

        const list = findList(page, ITEM_TYPE_FORM);
        const item = findItem(list, EDITING_FORM.id);
        await expect(item).toBeVisible();
    });

    test('should be able to change success-page correctly', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-18694',
        }],
    }, async ({ page }) => {
        const SUCCESS_PAGE = IMPORTER.get(PAGE_ONE);
        const SUCCESS_FOLDER = IMPORTER.get(NODE_MINIMAL);
        const EDITING_FORM = IMPORTER.get(FORM_ONE);
        const SUCCESS_URL = 'https://gentics.com';

        await setupWithPermissions(page, [
            {
                type: AccessControlledType.NODE,
                instanceId: `${IMPORTER.get(NODE_MINIMAL).folderId}`,
                subObjects: true,
                perms: [
                    { type: GcmsPermission.READ, value: true },
                    { type: GcmsPermission.VIEW_FORM, value: true },
                    { type: GcmsPermission.UPDATE_FORM, value: true },
                    { type: GcmsPermission.READ_ITEMS, value: true },
                ],
            },
        ]);

        const list = findList(page, ITEM_TYPE_FORM);

        // Make sure we have the correct language set
        const langSelector = list.locator('language-context-selector');
        const dropdown = await openContext(langSelector.locator('gtx-dropdown-list'));
        await dropdown.locator(`gtx-dropdown-item[data-id="${LANGUAGE_EN}"]`).click();

        const item = findItem(list, EDITING_FORM.id);
        await itemAction(item, 'properties');

        const form = page.locator('gtx-form-properties');
        const successPicker = form.locator('[data-action="pick-success-page"]');
        const breadcrumbs = form.locator('.success-page-breadcrumbs .breadcrumb-path');

        // Select page
        await test.step('Set success page', async () => {
            await successPicker.locator('[data-action="browse"]').click();
            const repoBrowser = page.locator('repository-browser');
            await repoBrowser.locator(`repository-browser-list[data-type="page"] [data-id="${SUCCESS_PAGE.id}"] .item-checkbox label`).click();
            await repoBrowser.locator('.modal-footer [data-action="confirm"] button').click();

            // Validate that the page has been selected
            await page.waitForTimeout(3_000);
            await expect(successPicker).toHaveAttribute('data-target-id', `${SUCCESS_PAGE.id}`);
            await expect(successPicker.locator('.value-display input')).toHaveValue(SUCCESS_PAGE.name);
            await expect(breadcrumbs).toHaveText(SUCCESS_FOLDER.name);
        });

        await test.step('Validate success page save', async () => {
            // Save and validate the request
            const saveReq = page.waitForResponse(matchRequest('PUT', `/rest/form/${EDITING_FORM.id}`));
            await editorAction(page, 'save');
            const saveRes = await saveReq;
            const saveData: FormSaveRequest = await saveRes.request().postDataJSON();

            expect(saveData.successPageId).toEqual(SUCCESS_PAGE.id);
            expect(saveData.successNodeId).toEqual(SUCCESS_PAGE.masterNodeId);
        });

        await test.step('Validate loading of set page', async () => {
            // Open the properties again and validate that the item has properly loaded the page
            const pageLoadReq = waitForResponseFrom(page, 'GET', `/rest/page/load/${SUCCESS_PAGE.id}`);
            await page.waitForTimeout(2_000);
            await editorAction(page, 'close');

            // FIXME: Temporary fix for the item changed warning, even tho we saved it.
            const hasModal = await page.evaluate(() => window.document.querySelector('confirm-navigation-modal') != null);
            if (hasModal) {
                await page.click('confirm-navigation-modal gtx-button[type="alert"] button');
            }

            await itemAction(item, 'properties');
            await pageLoadReq;

            // Validate that the picker has the correct values loaded again
            await expect(successPicker).toHaveAttribute('data-target-id', `${SUCCESS_PAGE.id}`);
            await expect(breadcrumbs).toHaveText(SUCCESS_FOLDER.name);
        });

        await test.step('Set external success url', async () => {
            await page.waitForTimeout(500);

            // Change it to use a success url instead
            await form.locator('gtx-radio-button[data-id="success-url"] label').click();
            await form.locator('[formControlName="successurl_i18n"] input').fill(SUCCESS_URL);

            await page.waitForTimeout(500);

            // Save and validate the request
            const saveReq = page.waitForResponse(matchRequest('PUT', `/rest/form/${EDITING_FORM.id}`));
            await editorAction(page, 'save');
            const saveRes = await saveReq;
            const saveData = await saveRes.request().postDataJSON();

            expect(saveData.successPageId).toEqual(0);
            expect(saveData.successNodeId).toEqual(0);
            expect(saveData.data.successurl_i18n[LANGUAGE_EN]).toEqual(SUCCESS_URL);
        });
    });

    test('should be possible to publish the form after saving properties', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-18802',
        }],
    }, async ({ page }) => {
        const EDITING_FORM = IMPORTER.get(FORM_ONE);

        await setupWithPermissions(page, [
            {
                type: AccessControlledType.NODE,
                instanceId: `${IMPORTER.get(NODE_MINIMAL).folderId}`,
                subObjects: true,
                perms: [
                    { type: GcmsPermission.READ, value: true },
                    { type: GcmsPermission.VIEW_FORM, value: true },
                    { type: GcmsPermission.UPDATE_FORM, value: true },
                    { type: GcmsPermission.PUBLISH_FORM, value: true },
                ],
            },
        ]);

        const list = findList(page, ITEM_TYPE_FORM);
        const item = findItem(list, EDITING_FORM.id);

        // expect the form to be offline
        await expectItemOffline(item);

        await test.step('Update Form', async () => {
            await itemAction(item, 'properties');

            const propertiesform = page.locator('content-frame combined-properties-editor .properties-content gtx-form-properties');
            await propertiesform.locator('[formcontrolname="name"] input').fill(CHANGE_FORM_NAME);

            await editorAction(page, 'save');
        });

        await test.step('Publish with notification action', async () => {
            const publishReq = waitForResponseFrom(page, 'PUT', `/rest/form/${EDITING_FORM.id}/online`, {
                params: {
                    at: '0',
                },
            });

            // toast with success notification should have the "publish" action
            const publishToast = findNotification(page, `form-save-success-with-publish:${EDITING_FORM.id}`);
            await clickNotificationAction(publishToast);

            await publishReq;

            // form should be published now
            await expectItemPublished(item);
        });
    });

    test('should display an error message when form config is missing', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-18932',
        }],
    }, async ({ page }) => {
        const EDITING_FORM = IMPORTER.get(FORM_ONE);

        // Block requests to the config
        await page.route((url) => matchesUrl(url, '/ui-conf/form-editor.json'), (route) => {
            return route.abort('failed');
        });

        await setupWithPermissions(page, [
            {
                type: AccessControlledType.NODE,
                instanceId: `${IMPORTER.get(NODE_MINIMAL).folderId}`,
                subObjects: true,
                perms: [
                    { type: GcmsPermission.READ, value: true },
                    { type: GcmsPermission.VIEW_FORM, value: true },
                    { type: GcmsPermission.CREATE_FORM, value: true },
                    { type: GcmsPermission.UPDATE_FORM, value: true },
                ],
            },
        ]);

        const list = findList(page, ITEM_TYPE_FORM);
        const item = findItem(list, EDITING_FORM.id);

        await test.step('Diplay when creating new form', async () => {
            await list.locator('.header-controls [data-action="create-new-item"] button').click();

            const modal = page.locator('create-form-modal');
            const form = modal.locator('gtx-form-properties');

            await expect(form.locator('form')).toBeHidden();
            await expect(form.locator('.form-editor-error')).toBeVisible();

            await modal.locator('.modal-footer [data-action="cancel"] button').click();
        });

        await test.step('Display in Form Edit-Mode', async () => {
            await itemAction(item, 'edit');

            await expect(page.locator('content-frame gtx-form-editor .form-editor-error')).toBeVisible();
            await expect(page.locator('content-frame gtx-form-editor .form-editor-menu-container > *')).not.toBeAttached();

            await editorAction(page, 'close');
        });

        await test.step('Display in Form Properties', async () => {
            await itemAction(item, 'properties');

            await expect(page.locator('content-frame combined-properties-editor gtx-properties-editor form')).toBeHidden();
            await expect(page.locator('content-frame combined-properties-editor gtx-properties-editor .form-editor-error')).toBeVisible();
        });
    });

    // TODO: Flaky on CI
    test('should display the label value as title', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-19032',
        }],
    }, async ({ page }) => {
        const EDITING_FORM = IMPORTER.get(FORM_ONE);
        const LABEL_TEXT = 'Hello World';

        await setupWithPermissions(page, [
            {
                type: AccessControlledType.NODE,
                instanceId: `${IMPORTER.get(NODE_MINIMAL).folderId}`,
                subObjects: true,
                perms: [
                    { type: GcmsPermission.READ, value: true },
                    { type: GcmsPermission.VIEW_FORM, value: true },
                    { type: GcmsPermission.UPDATE_FORM, value: true },
                ],
            },
        ]);

        await test.step('Open Editor', async () => {
            const list = findList(page, ITEM_TYPE_FORM);
            const item = findItem(list, EDITING_FORM.id);
            await itemAction(item, 'edit');
        });

        await test.step('Edit Form', async () => {
            const editor = page.locator('content-frame gtx-form-editor');
            const menu = editor.locator('gtx-form-editor-menu');
            const list = editor.locator('.form-editor-form > gtx-form-editor-element-list');

            const menuEl = menu.locator('.form-editor-elements-container .form-editor-menu-element').first();
            await menuEl.dragTo(list.locator('gtx-form-element-drop-zone').first());

            const el = list.locator('gtx-form-editor-element');
            const header = el.locator('.form-element-container-header');
            await header.locator('.form-element-btn-properties-editor-toggle').click();

            const elEditor = el.locator('gtx-form-element-properties-editor');
            await elEditor.locator('[data-control="label"] input').fill(LABEL_TEXT);

            await expect(el.locator('.form-element-preview-container .label-property-value-container')).toHaveText(LABEL_TEXT);
        });
    });

    test('should edit and save selectable-options correctly', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-19335',
        }],
    }, async ({ page }) => {
        const EDITING_FORM = IMPORTER.get(FORM_ONE);
        const KEY_TEXT = ' \n Hello World \t ';
        const VALUE_TEXT = ' \tFoo Bar Content! \n  ';

        await setupWithPermissions(page, [
            {
                type: AccessControlledType.NODE,
                instanceId: `${IMPORTER.get(NODE_MINIMAL).folderId}`,
                subObjects: true,
                perms: [
                    { type: GcmsPermission.READ, value: true },
                    { type: GcmsPermission.VIEW_FORM, value: true },
                    { type: GcmsPermission.UPDATE_FORM, value: true },
                ],
            },
        ]);

        await test.step('Open Editor', async () => {
            const list = findList(page, ITEM_TYPE_FORM);
            const item = findItem(list, EDITING_FORM.id);
            await itemAction(item, 'edit');
        });

        await test.step('Edit Form', async () => {
            const editor = page.locator('content-frame gtx-form-editor');
            const menu = editor.locator('gtx-form-editor-menu');
            const list = editor.locator('.form-editor-form > gtx-form-editor-element-list');

            await page.waitForTimeout(2_000);

            const menuEl = menu.locator('.form-editor-elements-container .form-editor-menu-element').nth(3);
            await menuEl.dragTo(list.locator('gtx-form-element-drop-zone').first());

            const el = list.locator('gtx-form-editor-element');
            const header = el.locator('.form-element-container-header');
            await header.locator('.form-element-btn-properties-editor-toggle').click();

            const elEditor = el.locator('gtx-form-element-properties-editor');
            const options = elEditor.locator('[data-control="options"]');

            await options.locator('.add-button').click();

            await page.waitForTimeout(2_000);

            const entry = options.locator('gtx-sortable-list .list-entry-inputs');
            // Key
            entry.locator('> gtx-input input').fill(KEY_TEXT);

            // No idea why we need a timeout for this, but otherwise the key content
            // is getting put into the value sometimes
            await page.waitForTimeout(500);
            // Value
            entry.locator('gtx-i18n-input input').fill(VALUE_TEXT);
        });

        await test.step('Save and Validate', async () => {
            const saveReq = page.waitForResponse(matchRequest('PUT', '/rest/form/*'));
            await editorAction(page, 'save');
            const res = await saveReq;
            const req: FormSaveRequest = res.request().postDataJSON();

            expect(req.data.elements).toHaveLength(1);

            const entry = req.data.elements[0];
            expect(entry.type).toEqual('selectgroup');
            const options: CmsFormElementKeyI18nValuePair[] = entry.options;
            expect(Array.isArray(options)).toBe(true);
            expect(options).toHaveLength(1);
            expect(options[0].key).toEqual(KEY_TEXT.trim());
            expect(options[0].value_i18n[EDITING_FORM.languages[0]]).toEqual(VALUE_TEXT.trim());
        });
    });

    test('should be possible to change active form language', {
         annotation: [{
            type: 'ticket',
            description: 'SUP-19642',
        }]
    }, async ({ page }) => {
        // import the language in two languages
        await IMPORTER.importData([FORM_TWO]);

        const EN_FORM = IMPORTER.get(FORM_ONE);
        const DE_EN_FORM = IMPORTER.get(FORM_TWO);

        await setupWithPermissions(page, [
            {
                type: AccessControlledType.NODE,
                instanceId: `${IMPORTER.get(NODE_MINIMAL)!.folderId}`,
                subObjects: true,
                perms: [
                    { type: GcmsPermission.READ, value: true },
                    { type: GcmsPermission.VIEW_FORM, value: true },
                    { type: GcmsPermission.UPDATE_FORM, value: true },
                    { type: GcmsPermission.READ_ITEMS, value: true },
                ],
            }
        ]);

        const list = findList(page, ITEM_TYPE_FORM);
        const listOptions = list.locator('[data-action="open-list-context"]');

        await test.step('Activate english', async () => {
            // select english
            const langSelector = list.locator('language-context-selector');
            const dropdown = await openContext(langSelector.locator('gtx-dropdown-list'));
            await dropdown.locator(`gtx-dropdown-item[data-id="${LANGUAGE_EN}"]`).click();
            await expect(langSelector.locator('gtx-button')).toHaveAttribute('data-id', LANGUAGE_EN);

            const enFormItem = findItem(list, EN_FORM.id);
            await expectItemLanguageCode(enFormItem, LANGUAGE_EN);
            const deEnFormItem = findItem(list, DE_EN_FORM.id);
            await expectItemLanguageCode(deEnFormItem, LANGUAGE_EN);
        });

        await test.step('Activate german', async () => {
            // select english
            const langSelector = list.locator('language-context-selector');
            const dropdown = await openContext(langSelector.locator('gtx-dropdown-list'));
            await dropdown.locator(`gtx-dropdown-item[data-id="${LANGUAGE_DE}"]`).click();
            await expect(langSelector.locator('gtx-button')).toHaveAttribute('data-id', LANGUAGE_DE);

            const enFormItem = findItem(list, EN_FORM.id);
            await expectItemLanguageCode(enFormItem, LANGUAGE_EN);
            const deEnFormItem = findItem(list, DE_EN_FORM.id);
            await expectItemLanguageCode(deEnFormItem, LANGUAGE_DE);
        });
    });

    test('should be possible to delete a language variant of a form', {
         annotation: [{
            type: 'ticket',
            description: 'SUP-19642',
        }]
    }, async ({ page }) => {
        // import the language in two languages
        await IMPORTER.importData([FORM_TWO]);

        const DE_EN_FORM = IMPORTER.get(FORM_TWO);

        await setupWithPermissions(page, [
            {
                type: AccessControlledType.NODE,
                instanceId: `${IMPORTER.get(NODE_MINIMAL)!.folderId}`,
                subObjects: true,
                perms: [
                    { type: GcmsPermission.READ, value: true },
                    { type: GcmsPermission.VIEW_FORM, value: true },
                    { type: GcmsPermission.UPDATE_FORM, value: true },
                    { type: GcmsPermission.DELETE_FORM, value: true },
                    { type: GcmsPermission.READ_ITEMS, value: true },
                ],
            }
        ]);

        const list = findList(page, ITEM_TYPE_FORM);
        const listOptions = list.locator('[data-action="open-list-context"]');

        await test.step('Activate english', async () => {
            // select english
            const langSelector = list.locator('language-context-selector');
            const dropdown = await openContext(langSelector.locator('gtx-dropdown-list'));
            await dropdown.locator(`gtx-dropdown-item[data-id="${LANGUAGE_EN}"]`).click();
            await expect(langSelector.locator('gtx-button')).toHaveAttribute('data-id', LANGUAGE_EN);

            const deEnFormItem = findItem(list, DE_EN_FORM.id);
            await expectItemLanguageCode(deEnFormItem, LANGUAGE_EN);
        });

        await test.step('Delete english variant', async () => {
            const deEnFormItem = findItem(list, DE_EN_FORM.id);
            await itemAction(deEnFormItem, 'delete');

            // delete modal should be opened
            const modal = page.locator('multi-delete-modal-modal');
            await modal.waitFor();

            // click the language selector
            await pickSelectValue(modal.locator('gtx-form-language-selector gtx-select'), ["de"]);

            // prepare the expected requests
            const saveRequest = waitForResponseFrom(page, 'PUT', `/rest/form/${DE_EN_FORM.id}`);
            const loadListRequest = waitForResponseFrom(page, 'GET', `/rest/form`);

            // click "delete"
            await modal.locator('gtx-button.confirm-button').click();

            // modal should be closed
            await expect(modal).toBeHidden();

            // wait for the form to be saved and the list to be reloaded
            await saveRequest;
            await loadListRequest;

            // english should be deleted now
            await expectItemLanguageCode(deEnFormItem, LANGUAGE_DE);
        });
    });

    test('should display the pages using the form in the usage modal', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-20334',
        }],
    }, async ({ page }) => {
        const USED_FORM = IMPORTER.get(FORM_ONE);
        const FORM_CONSTRUCT = IMPORTER.get(CONSTRUCT_TEST_FORM);

        const USING_PAGE: PageImportData = {
            [IMPORT_TYPE]: ITEM_TYPE_PAGE,
            [IMPORT_ID]: `page_${NAMESPACE}_form_usage`,

            folderId: NODE_MINIMAL[IMPORT_ID],
            nodeId: NODE_MINIMAL[IMPORT_ID],
            templateId: BASIC_TEMPLATE_ID,

            pageName: 'Page using the form',
            fileName: 'page-using-the-form',
            language: LANGUAGE_EN,
            priority: 1,

            tags: {
                formUsage: {
                    id: null,
                    constructId: FORM_CONSTRUCT.id,
                    name: 'formUsage',
                    active: true,
                    type: 'CONTENTTAG',
                    properties: {
                        form: {
                            type: TagPropertyType.CMSFORM,
                            formId: USED_FORM.id,
                        },
                    },
                } as any,
            },
        };

        await test.step('Create page using the form', async () => {
            await IMPORTER.importData([USING_PAGE]);
        });

        await setupWithPermissions(page, [
            {
                type: AccessControlledType.NODE,
                instanceId: `${IMPORTER.get(NODE_MINIMAL).folderId}`,
                subObjects: true,
                perms: [
                    { type: GcmsPermission.READ, value: true },
                    { type: GcmsPermission.VIEW_FORM, value: true },
                    { type: GcmsPermission.READ_ITEMS, value: true },
                ],
            },
        ]);

        const list = findList(page, ITEM_TYPE_FORM);

        await test.step('Setup display fields', async () => {
            const listOptions = await openContext(list.locator('item-list-header [data-action="open-list-context"]'));
            await listOptions.locator('[data-action="select-display-fields"]').click();
            const modal = page.locator('display-field-selector');
            await modal.locator('gtx-contents-list-item[data-id="usage"] label').click();
            await clickModalAction(modal, 'confirm');
        });

        const item = findItem(list, USED_FORM.id);
        const usageChip = item.locator('list-item-details detail-chip.usage');
        await expect(usageChip.locator('.usage-count')).toHaveText('1');

        const usageReq = waitForResponseFrom(page, 'GET', '/rest/form/usage/page');
        await usageChip.click();
        await usageReq;

        const usageModal = page.locator('gtx-usage-modal');
        await expect(usageModal).toBeVisible();
        await expect(usageModal.locator('.empty-message')).toBeHidden();
        await expect(usageModal.locator('gtx-item-usage-list .usage-item .item-name')).toHaveText([IMPORTER.get(USING_PAGE).name]);
    });

    test.describe('Time Management', () => {
        const ONE_DAY = 24 * 3_600;

        let publishAt: number;
        let offlineAt: number;

        test.beforeEach(async ({ page }) => {
            const EDITING_FORM = IMPORTER.get(FORM_ONE);
            const now = Math.trunc(Date.now() / 1_000);
            publishAt = now + ONE_DAY;
            offlineAt = now + (2 * ONE_DAY);

            await test.step('Publish form and schedule publish and offline', async () => {
                await IMPORTER.setupClient();
                await IMPORTER.client.form.publish(EDITING_FORM.id).send();
                await IMPORTER.client.form.unpublish(EDITING_FORM.id, { at: offlineAt }).send();
                await IMPORTER.client.form.publish(EDITING_FORM.id, { at: publishAt }).send();

                const { item } = await IMPORTER.client.form.get(EDITING_FORM.id).send();
                expect(item.online).toEqual(true);
                expect(item.timeManagement.at).toEqual(publishAt);
                expect(item.timeManagement.offlineAt).toEqual(offlineAt);
            });

            await setupWithPermissions(page, [
                {
                    type: AccessControlledType.NODE,
                    instanceId: `${IMPORTER.get(NODE_MINIMAL).folderId}`,
                    subObjects: true,
                    perms: [
                        { type: GcmsPermission.READ, value: true },
                        { type: GcmsPermission.VIEW_FORM, value: true },
                        { type: GcmsPermission.UPDATE_FORM, value: true },
                        { type: GcmsPermission.PUBLISH_FORM, value: true },
                    ],
                },
            ]);
        });

        /**
         * Opens the time-management modal of the form, clears the given schedule, confirms
         * and returns the paths of all DELETE requests sent for the form.
         */
        async function clearSchedule(page: Page, control: 'current_publishAt' | 'current_offlineAt', expectedPath: string): Promise<string[]> {
            const EDITING_FORM = IMPORTER.get(FORM_ONE);
            const formPath = `/rest/form/${EDITING_FORM.id}/`;
            const deletePaths: string[] = [];
            page.on('request', (req) => {
                const path = new URL(req.url()).pathname;
                if (req.method() === 'DELETE' && path.startsWith(formPath)) {
                    deletePaths.push(path);
                }
            });

            const list = findList(page, ITEM_TYPE_FORM);
            const item = findItem(list, EDITING_FORM.id);
            await expectItemPublished(item);

            await itemAction(item, 'time-management');
            const modal = page.locator('gtx-time-management-modal');
            await modal.locator(`[data-control="${control}"] .clear-button button`).click();

            const clearReq = page.waitForResponse(matchRequest('DELETE', expectedPath));
            await clickModalAction(modal, 'confirm');
            await clearReq;
            await expect(modal).toBeHidden();

            // The form has to stay online in the list
            await expectItemPublished(item);

            return deletePaths;
        }

        test('should be able to remove the planned publish date', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20517',
            }],
        }, async ({ page }) => {
            const EDITING_FORM = IMPORTER.get(FORM_ONE);
            const expectedPath = `/rest/form/${EDITING_FORM.id}/publish/at`;

            const deletePaths = await clearSchedule(page, 'current_publishAt', expectedPath);
            expect(deletePaths).toContain(expectedPath);
            // Must not take the form offline (SUP-20517)
            expect(deletePaths).not.toContain(`/rest/form/${EDITING_FORM.id}/online`);

            const { item } = await IMPORTER.client.form.get(EDITING_FORM.id).send();
            expect(item.online).toEqual(true);
            expect(item.timeManagement.at).toEqual(0);
            expect(item.timeManagement.offlineAt).toEqual(offlineAt);
        });

        test('should be able to remove the planned offline date', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20517',
            }],
        }, async ({ page }) => {
            const EDITING_FORM = IMPORTER.get(FORM_ONE);
            const expectedPath = `/rest/form/${EDITING_FORM.id}/offline/at`;

            const deletePaths = await clearSchedule(page, 'current_offlineAt', expectedPath);
            expect(deletePaths).toContain(expectedPath);
            // Must not take the form offline (SUP-20517)
            expect(deletePaths).not.toContain(`/rest/form/${EDITING_FORM.id}/online`);

            const { item } = await IMPORTER.client.form.get(EDITING_FORM.id).send();
            expect(item.online).toEqual(true);
            expect(item.timeManagement.at).toEqual(publishAt);
            expect(item.timeManagement.offlineAt).toEqual(0);
        });
    });
});
