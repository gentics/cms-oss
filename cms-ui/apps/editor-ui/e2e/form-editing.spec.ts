import {
    AccessControlledType,
    FormSaveRequest,
    GcmsPermission,
    NodeFeature,
    Variant,
} from '@gentics/cms-models';
import { cloneWithSymbols } from '@gentics/common';
import {
    clickModalAction,
    EntityImporter,
    EXT_FORM_ONE,
    FORM_FOUR,
    FORM_ONE,
    FORM_THREE,
    FormImportData,
    GroupImportData,
    IMPORT_ID,
    IMPORT_TYPE,
    IMPORT_TYPE_GROUP,
    IMPORT_TYPE_USER,
    ImportPermissions,
    isVariant,
    ITEM_TYPE_FORM,
    LANGUAGE_EN,
    loginWithForm,
    matchRequest,
    navigateToApp,
    NODE_MINIMAL,
    openContext,
    pickSelectValue,
    TestSize,
    UserImportData,
} from '@gentics/e2e-utils';
import { expect, Locator, Page, test } from '@playwright/test';
import {
    activateEditable,
    editorAction,
    fgAddBlock,
    fgAddControl,
    fgDragElementEdge,
    fgFindDropContainer,
    fgFindEditSidebar,
    fgFindElement,
    fgHoldDrag,
    fgMoveElement,
    fgMoveElementToPage,
    fgSelectElementTab,
    findAlohaComponent,
    findItem,
    findList,
    getEditorToolbarContext,
    itemAction,
    selectNode,
    selectTextIn,
    setupHelperWindowFunctions,
} from './helpers';

test.describe('Form Editing', () => {
    test.skip(() => !isVariant(Variant.ENTERPRISE), 'Requires Enterpise features');

    const IMPORTER = new EntityImporter();
    const NAMESPACE = 'formedit';

    const NEW_FORM_NAME = 'Hello World';
    const CHANGE_FORM_NAME = 'Hello World again';
    const NEW_FORM_DESCRIPTION = 'This is an example text';

    const FORM_TYPE_GENERIC = 'generic';

    const TEST_GROUP_BASE: GroupImportData = {
        [IMPORT_TYPE]: IMPORT_TYPE_GROUP,
        [IMPORT_ID]: `group_${NAMESPACE}_editor`,

        description: 'Form Editing: Editor',
        name: `group_${NAMESPACE}_editor`,
        permissions: [],
    };

    const TEST_USER: UserImportData = {
        [IMPORT_TYPE]: IMPORT_TYPE_USER,
        [IMPORT_ID]: `user_${NAMESPACE}_editor`,

        group: TEST_GROUP_BASE,

        email: 'something@example.com',
        firstName: 'FormEditing',
        lastName: 'Editor',
        login: `${NAMESPACE}_editor`,
        password: 'testforms123',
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
            });
            const nodeId = IMPORTER.get(NODE_MINIMAL).id;
            await IMPORTER.client.form.assignConfiguration(FORM_TYPE_GENERIC, nodeId).send();
            await IMPORTER.importData([FORM_ONE, FORM_THREE]);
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

    async function saveForm(page: Page): Promise<FormSaveRequest> {
        return test.step('Save Form', async () => {
            const saveReq = page.waitForResponse(matchRequest('PUT', '/rest/form/*'));
            await editorAction(page, 'save');
            const res = await saveReq;
            return res.request().postDataJSON() as FormSaveRequest;
        });
    }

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
            const grid = page.locator('content-frame gtx-form-grid');
            const el = await fgAddControl(grid, 'number');

            await expect(el).toBeVisible();
            await el.click();
            await expect(el).toContainClass('is-selected');

            const editSidebar = fgFindEditSidebar(grid);
            await expect(editSidebar).toBeVisible();

            const elLabel = el.locator('.element-container .element-title');
            const translationTab = await fgSelectElementTab(editSidebar, 'translations');
            const labelCtrl = translationTab.locator('[data-control="label"] input');

            await labelCtrl.fill(LABEL_TEXT);
            await expect(elLabel).toHaveText(LABEL_TEXT);
        });
    });

    test('should edit and save selectable-options correctly', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-19335',
        }],
    }, async ({ page }) => {
        const EDITING_FORM = IMPORTER.get(FORM_ONE);
        const KEY_TEXT = 'Hello World';
        const VALUE_TEXT = 'Foo Bar Content!';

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
            const grid = page.locator('content-frame gtx-form-grid');
            const el = await fgAddControl(grid, 'catalog');

            await expect(el).toBeVisible();
            await el.click();
            await expect(el).toContainClass('is-selected');

            const editSidebar = fgFindEditSidebar(grid);
            await expect(editSidebar).toBeVisible();

            const definitionTab = await fgSelectElementTab(editSidebar, 'definition');
            const keyOptions = definitionTab.locator('[data-control="selectOptions"]');

            // Add a new option, fill it out, save
            await keyOptions.locator('[data-action="add-option"]').click();
            await keyOptions.locator('gtx-input input').fill(KEY_TEXT);

            // Open the translations tab, and edit the label text
            const translationTab = await fgSelectElementTab(editSidebar, 'translations');
            const valueOptions = translationTab.locator('[data-control="selectOptions"]');

            // Should have the key as default value set initially
            await expect(valueOptions.locator('input')).toHaveValue(KEY_TEXT);
            await valueOptions.locator('input').fill(VALUE_TEXT);
        });

        await test.step('Save and Validate', async () => {
            const saveReq = page.waitForResponse(matchRequest('PUT', '/rest/form/*'));
            await editorAction(page, 'save');
            const res = await saveReq;
            const req: FormSaveRequest = res.request().postDataJSON();

            const props = Object.entries(req.data.schema?.properties || {});
            expect(props).toHaveLength(1);

            const el = props[0][1];
            expect(el.formGridOptions.selectOptions).toEqual([{
                _defaulted: [], // Internal structure
                value: KEY_TEXT,
                label: {
                    [LANGUAGE_EN]: VALUE_TEXT,
                },
            }]);
        });
    });

    test('should be able to clear the selected email template of the user email element', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-20463',
        }],
    }, async ({ page }) => {
        const EDITING_FORM = IMPORTER.get(FORM_ONE);
        const MAIL_TEMPLATE = 'useremail';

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

        const grid = page.locator('content-frame gtx-form-grid');
        let mailTemplateSelect: Locator;

        await test.step('Select the email template', async () => {
            const el = await fgAddControl(grid, 'usermail');

            await expect(el).toBeVisible();
            await el.click();
            await expect(el).toContainClass('is-selected');

            const editSidebar = fgFindEditSidebar(grid);
            await expect(editSidebar).toBeVisible();

            const definitionTab = await fgSelectElementTab(editSidebar, 'definition');
            mailTemplateSelect = definitionTab.locator('gtx-select[data-control="mailtemplate"]');

            await pickSelectValue(mailTemplateSelect, MAIL_TEMPLATE);
        });

        await test.step('Save and validate the selected email template', async () => {
            const req = await saveForm(page);
            const props = Object.values(req.data.schema?.properties || {});
            expect(props).toHaveLength(1);
            expect((props[0].formGridOptions as Record<string, unknown>).mailtemplate).toEqual(MAIL_TEMPLATE);
        });

        await test.step('Clear the email template', async () => {
            const clearButton = mailTemplateSelect.locator('[data-action="clear"]');
            await expect(clearButton).toBeVisible();
            await clearButton.click();
        });

        await test.step('Save and validate the cleared email template', async () => {
            const req = await saveForm(page);
            const props = Object.values(req.data.schema?.properties || {});
            expect(props).toHaveLength(1);
            expect((props[0].formGridOptions as Record<string, unknown>).mailtemplate).toBeNull();
        });
    });

    test('should correctly restrict/allow moving elements around via drag and drop', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-20213',
        }],
    }, async ({ page }) => {
        const EDITING_FORM = IMPORTER.get(FORM_THREE);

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

        const grid = page.locator('content-frame gtx-form-grid');
        const firstPageTabLabel = grid.locator('gtx-form-page-manager .page-tab[data-page-index="0"] .page-tab-label');

        await test.step('Should display all imported elements with the correct structure', async () => {
            const root = fgFindDropContainer(grid);
            await expect(root.locator('> .form-item')).toHaveCount(3);
            await expect(fgFindElement(grid, 'input1')).toHaveAttribute('data-element-id', 'input1');
            await expect(fgFindElement(grid, 'agg1')).toHaveAttribute('data-element-id', 'agg1');
            await expect(fgFindElement(grid, 'agg2')).toHaveAttribute('data-element-id', 'agg2');

            const aggContainer = fgFindDropContainer(grid, 'agg1');
            await expect(aggContainer.locator('> .form-item')).toHaveCount(1);
            await expect(fgFindElement(grid, 'group1', 'agg1')).toHaveAttribute('data-element-id', 'group1');

            const groupContainer = fgFindDropContainer(grid, 'group1');
            await expect(groupContainer.locator('> .form-item')).toHaveCount(1);
            await expect(fgFindElement(grid, 'input1', 'group1')).toHaveAttribute('data-element-id', 'input1');
        });

        await test.step('Should block moving the root input1 into agg1', async () => {
            const source = fgFindElement(grid, 'input1');
            await fgMoveElement(grid, source, { containerId: 'agg1' });

            await expect(fgFindDropContainer(grid).locator('> .form-item')).toHaveCount(3);
            await expect(fgFindDropContainer(grid, 'agg1').locator('> .form-item')).toHaveCount(1);
            await expect(fgFindElement(grid, 'input1')).toHaveCount(1);
        });

        await test.step('Should block moving the root input1 into group1', async () => {
            const source = fgFindElement(grid, 'input1');
            await fgMoveElement(grid, source, { containerId: 'group1' });

            await expect(fgFindDropContainer(grid).locator('> .form-item')).toHaveCount(3);
            await expect(fgFindDropContainer(grid, 'group1').locator('> .form-item')).toHaveCount(1);
            await expect(fgFindElement(grid, 'input1')).toHaveCount(1);
        });

        await test.step('Should block moving group1 to the root container', async () => {
            const source = fgFindElement(grid, 'group1', 'agg1');
            await fgMoveElement(grid, source);

            await expect(fgFindDropContainer(grid).locator('> .form-item')).toHaveCount(3);
            await expect(fgFindDropContainer(grid, 'agg1').locator('> .form-item')).toHaveCount(1);
            await expect(fgFindElement(grid, 'group1', 'agg1')).toHaveCount(1);
        });

        await test.step('Should block moving the nested input1 (agg1/group1) to the root container', async () => {
            const source = fgFindElement(grid, 'input1', 'group1');
            await fgMoveElement(grid, source);

            await expect(fgFindDropContainer(grid).locator('> .form-item')).toHaveCount(3);
            await expect(fgFindDropContainer(grid, 'group1').locator('> .form-item')).toHaveCount(1);
            await expect(fgFindElement(grid, 'input1', 'group1')).toHaveCount(1);
        });

        await test.step('Should allow moving the nested input1 out of group1, within agg1', async () => {
            const source = fgFindElement(grid, 'input1', 'group1');
            await fgMoveElement(grid, source, { containerId: 'agg1' });

            await expect(fgFindDropContainer(grid, 'group1').locator('> .form-item')).toHaveCount(0);
            await expect(fgFindDropContainer(grid, 'agg1').locator('> .form-item')).toHaveCount(2);
            await expect(fgFindElement(grid, 'input1', 'agg1')).toHaveCount(1);
        });

        await test.step('Should allow moving the input1 back into group1, within agg1', async () => {
            const source = fgFindElement(grid, 'input1', 'agg1');
            await fgMoveElement(grid, source, { containerId: 'group1' });

            await expect(fgFindDropContainer(grid, 'agg1').locator('> .form-item')).toHaveCount(1);
            await expect(fgFindDropContainer(grid, 'group1').locator('> .form-item')).toHaveCount(1);
            await expect(fgFindElement(grid, 'input1', 'group1')).toHaveCount(1);
        });

        await test.step('Should allow moving the root input1 to another page', async () => {
            const source = fgFindElement(grid, 'input1');
            await fgMoveElementToPage(grid, source, 1);

            // The editor should've switched to the target page, which now only contains input1
            await expect(fgFindDropContainer(grid).locator('> .form-item')).toHaveCount(1);
            await expect(fgFindElement(grid, 'input1')).toHaveCount(1);

            // The original/first page should no longer contain it, only agg1 and agg2 should be left
            await firstPageTabLabel.click();
            await expect(fgFindDropContainer(grid).locator('> .form-item')).toHaveCount(2);
            await expect(fgFindElement(grid, 'agg1')).toHaveCount(1);
            await expect(fgFindElement(grid, 'agg2')).toHaveCount(1);
        });

        await test.step('Should allow moving agg1 (with its nested elements) to another page', async () => {
            const source = fgFindElement(grid, 'agg1');
            await fgMoveElementToPage(grid, source, 1);

            // The editor should've switched to the target page, which now contains both elements
            await expect(fgFindDropContainer(grid).locator('> .form-item')).toHaveCount(2);
            await expect(fgFindElement(grid, 'input1')).toHaveCount(1);
            await expect(fgFindElement(grid, 'agg1')).toHaveCount(1);

            // The nested structure of agg1 should still be intact
            await expect(fgFindDropContainer(grid, 'agg1').locator('> .form-item')).toHaveCount(1);
            await expect(fgFindElement(grid, 'group1', 'agg1')).toHaveCount(1);
            await expect(fgFindElement(grid, 'input1', 'group1')).toHaveCount(1);

            // The original/first page should now only contain agg2
            await firstPageTabLabel.click();
            await expect(fgFindDropContainer(grid).locator('> .form-item')).toHaveCount(1);
            await expect(fgFindElement(grid, 'agg2')).toHaveCount(1);
        });
    });

    test('should display all aggregate elements and have them editable', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-20336',
        }],
    }, async ({ page }) => {
        const EDITING_FORM = IMPORTER.get(FORM_THREE);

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

        const grid = page.locator('content-frame gtx-form-grid');
        const editSidebar = fgFindEditSidebar(grid);
        const LABEL_TEXT = 'Hello World';
        const AGG_ELEMENT_IDS = [
            'firstName',
            'lastName',
            'address',
            'addressExt',
            'postCode',
            'place',
            'salutation',
            'additionalRenters',
        ];

        await test.step('Should display agg2 with all of its nested elements', async () => {
            const agg2 = fgFindElement(grid, 'agg2');
            await expect(agg2).toHaveAttribute('data-element-id', 'agg2');
            await expect(agg2).toBeVisible();

            // These elements have no `formGridOptions.type`, so they can only be displayed
            // if their schema is correctly resolved via the unique (aggregate-prefixed) id.
            const aggContainer = fgFindDropContainer(grid, 'agg2');
            await expect(aggContainer.locator('> .form-item')).toHaveCount(AGG_ELEMENT_IDS.length);
            for (const id of AGG_ELEMENT_IDS) {
                await expect(fgFindElement(grid, id, 'agg2')).toBeVisible();
            }
        });

        await test.step('Should edit the definition of a nested string element', async () => {
            const el = fgFindElement(grid, 'firstName', 'agg2');
            // Click the title, as narrow elements may otherwise have their action buttons in the center
            await el.locator('.element-container .element-title').click();
            await expect(el).toContainClass('is-selected');
            await expect(editSidebar).toBeVisible();

            // The definition tab is only available if the schema of the element could be found
            const definitionTab = await fgSelectElementTab(editSidebar, 'definition');
            await expect(definitionTab.locator('[data-control="mandatory"] input[type="checkbox"]')).toBeChecked();

            const updateOnChange = definitionTab.locator('[data-control="updateOnChange"]');
            await expect(updateOnChange.locator('input[type="checkbox"]')).not.toBeChecked();
            await updateOnChange.locator('label').click();
            await expect(updateOnChange.locator('input[type="checkbox"]')).toBeChecked();
        });

        await test.step('Should edit the translations of a nested string element', async () => {
            const el = fgFindElement(grid, 'firstName', 'agg2');
            const elLabel = el.locator('.element-container .element-title');
            const translationTab = await fgSelectElementTab(editSidebar, 'translations');

            await translationTab.locator('[data-control="label"] input').fill(LABEL_TEXT);
            await expect(elLabel).toHaveText(LABEL_TEXT);
        });

        await test.step('Should edit the definition of a nested number element', async () => {
            const el = fgFindElement(grid, 'postCode', 'agg2');
            await el.locator('.element-container .element-title').click();
            await expect(el).toContainClass('is-selected');
            await expect(fgFindElement(grid, 'firstName', 'agg2')).not.toContainClass('is-selected');

            const definitionTab = await fgSelectElementTab(editSidebar, 'definition');
            const mandatory = definitionTab.locator('[data-control="mandatory"]');
            await expect(mandatory.locator('input[type="checkbox"]')).toBeChecked();
            await mandatory.locator('label').click();
            await expect(mandatory.locator('input[type="checkbox"]')).not.toBeChecked();
        });

        await test.step('Save and Validate', async () => {
            const saveReq = page.waitForResponse(matchRequest('PUT', '/rest/form/*'));
            await editorAction(page, 'save');
            const res = await saveReq;
            const req: FormSaveRequest = res.request().postDataJSON();

            const rootProps = req.data.schema?.properties || {};
            const aggProps = rootProps.agg2?.properties || {};

            // Changes have to be applied to the properties within the aggregate
            expect(aggProps.firstName?.updateOnChange).toBe(true);
            expect(aggProps.firstName?.mandatory).toBe(true);
            expect(aggProps.postCode?.mandatory).toBe(false);
            expect(aggProps.postCode?.type).toBe('number');
            expect(Object.keys(aggProps).sort()).toEqual([...AGG_ELEMENT_IDS].sort());

            // And must not leak into the root level
            expect(rootProps.firstName).toBeUndefined();
            expect(rootProps.postCode).toBeUndefined();

            const aggEl = req.data['ui-schema']?.pages?.[0]?.elements?.find((el) => el.id === 'agg2');
            const firstNameEl = aggEl?.elements?.find((el) => el.id === 'firstName');
            expect(Object.values(firstNameEl?.label || {})).toContain(LABEL_TEXT);
        });
    });

    test('should not double encode links in rich-content text', async ({ page }) => {
        const EDITING_FORM = IMPORTER.get(FORM_ONE);
        const TEXT_CONTENT = 'Visit ';
        const LINK_TEXT = 'our website';
        const LINK_URL = 'https://example.com/path?foo=bar&baz=1';
        const EXPECTED_TEMPLATE = '{{LINK|URL:https&col;//example.com/path?foo&equals;bar&amp;baz&equals;1|our website}}';

        await setupHelperWindowFunctions(page);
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

        const grid = page.locator('content-frame gtx-form-grid');
        const editSidebar = fgFindEditSidebar(grid);
        let textEditor: Locator;
        let editable: Locator;

        await test.step('Add text block', async () => {
            const el = await fgAddBlock(grid, 'text', { position: 0 });
            await expect(el).toBeVisible();
            await el.locator('.element-container .element-title').click();
            await expect(el).toContainClass('is-selected');
            await expect(editSidebar).toBeVisible();

            const translationTab = await fgSelectElementTab(editSidebar, 'translations');
            textEditor = translationTab.locator('gtx-aloha-text-editor[data-control="text"]');
            editable = textEditor.locator('iframe.aloha-frame').contentFrame().locator('#main');
        });

        await test.step('Create external link', async () => {
            await activateEditable(editable);
            await editable.fill(TEXT_CONTENT + LINK_TEXT);
            expect(await selectTextIn(editable, LINK_TEXT)).toBe(true);

            await findAlohaComponent(page, { slot: 'insertLink', type: 'toggle-split-button' }, textEditor).click();

            const modal = page.locator('gtx-dynamic-form-modal');
            await modal.locator('.form-wrapper [data-slot="url"] .target-input input').fill(LINK_URL);
            await clickModalAction(modal, 'confirm');

            await expect(editable.locator('a')).toHaveAttribute('href', LINK_URL);
            await expect(editable.locator('a')).toHaveText(LINK_TEXT);
        });

        await test.step('Save and validate', async () => {
            const req = await saveForm(page);
            const textEl = req.data['ui-schema']?.pages?.[0]?.elements?.[0];
            const savedText: string = textEl?.formGridOptions?.text?.[LANGUAGE_EN];

            expect(savedText).toEqual(`${TEXT_CONTENT}${EXPECTED_TEMPLATE}`);
        });
    });

    test.describe('Aggregate Schema Handling', () => {
        const FULL_PERMISSIONS = (): ImportPermissions[] => [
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
        ];

        async function openFormEditor(page: Page): Promise<Locator> {
            await test.step('Open Editor', async () => {
                const list = findList(page, ITEM_TYPE_FORM);
                const item = findItem(list, IMPORTER.get(FORM_THREE).id);
                await itemAction(item, 'edit');
            });

            const grid = page.locator('content-frame gtx-form-grid');
            await expect(fgFindElement(grid, 'agg1')).toBeVisible();
            return grid;
        }

        test('should add the schema of a new control to the aggregate it is dropped into', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20336',
            }],
        }, async ({ page }) => {
            await setupWithPermissions(page, FULL_PERMISSIONS());
            const grid = await openFormEditor(page);
            let newId: string;

            await test.step('Add a control into agg1', async () => {
                const el = await fgAddControl(grid, 'number', { containerId: 'agg1', position: 0 });
                await expect(el).toHaveCount(1);
                await expect(el).toHaveAttribute('data-is-control', 'true');
                newId = await el.getAttribute('data-element-id');

                await expect(fgFindDropContainer(grid, 'agg1').locator('> .form-item')).toHaveCount(2);
                await expect(fgFindDropContainer(grid).locator('> .form-item')).toHaveCount(3);
            });

            await test.step('Save and Validate', async () => {
                const req = await saveForm(page);
                const rootProps = req.data.schema?.properties || {};
                const aggProps = rootProps.agg1?.properties || {};

                // The schema has to be nested within the aggregate
                expect(aggProps[newId]?.type).toBe('number');
                expect(Object.keys(aggProps).sort()).toEqual(['input1', newId].sort());

                // And must not be added to the root level
                expect(rootProps[newId]).toBeUndefined();
                expect(Object.keys(rootProps).sort()).toEqual(['agg1', 'agg2', 'input1']);

                const aggEl = req.data['ui-schema']?.pages?.[0]?.elements?.find((el) => el.id === 'agg1');
                expect(aggEl?.elements?.map((el) => el.id)).toEqual([newId, 'group1']);
            });
        });

        test('should move the schema of a control when moving it into and out of an aggregate', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20336',
            }],
        }, async ({ page }) => {
            await setupWithPermissions(page, FULL_PERMISSIONS());
            const grid = await openFormEditor(page);
            let newId: string;

            await test.step('Add a control to the root container', async () => {
                const el = await fgAddControl(grid, 'number', { position: 0 });
                await expect(el).toHaveCount(1);
                newId = await el.getAttribute('data-element-id');
                await expect(fgFindDropContainer(grid).locator('> .form-item')).toHaveCount(4);
            });

            await test.step('Move the control into agg1', async () => {
                await fgMoveElement(grid, fgFindElement(grid, newId), { containerId: 'agg1', position: 0 });

                await expect(fgFindElement(grid, newId, 'agg1')).toHaveCount(1);
                await expect(fgFindElement(grid, newId)).toHaveCount(0);
                await expect(fgFindDropContainer(grid).locator('> .form-item')).toHaveCount(3);
            });

            await test.step('Validate the schema was moved into agg1', async () => {
                const req = await saveForm(page);
                const rootProps = req.data.schema?.properties || {};
                const aggProps = rootProps.agg1?.properties || {};

                expect(aggProps[newId]?.type).toBe('number');
                expect(rootProps[newId]).toBeUndefined();
            });

            await test.step('Move the control back out of agg1', async () => {
                await fgMoveElement(grid, fgFindElement(grid, newId, 'agg1'), { position: 0 });

                await expect(fgFindElement(grid, newId)).toHaveCount(1);
                await expect(fgFindElement(grid, newId, 'agg1')).toHaveCount(0);
                await expect(fgFindDropContainer(grid, 'agg1').locator('> .form-item')).toHaveCount(1);
            });

            await test.step('Validate the schema was moved back to the root', async () => {
                const req = await saveForm(page);
                const rootProps = req.data.schema?.properties || {};
                const aggProps = rootProps.agg1?.properties || {};

                expect(rootProps[newId]?.type).toBe('number');
                expect(aggProps[newId]).toBeUndefined();
                expect(Object.keys(aggProps)).toEqual(['input1']);
            });
        });

        test('should not modify the schema when moving a block into an aggregate', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20336',
            }],
        }, async ({ page }) => {
            await setupWithPermissions(page, FULL_PERMISSIONS());
            const grid = await openFormEditor(page);
            let newId: string;

            await test.step('Add a block to the root container', async () => {
                const el = await fgAddBlock(grid, 'spacer', { position: 0 });
                await expect(el).toHaveCount(1);
                await expect(el).toHaveAttribute('data-is-block', 'true');
                await expect(el).not.toHaveAttribute('data-is-control', 'true');
                newId = await el.getAttribute('data-element-id');
            });

            await test.step('Move the block into agg1', async () => {
                await fgMoveElement(grid, fgFindElement(grid, newId), { containerId: 'agg1', position: 0 });

                await expect(fgFindElement(grid, newId, 'agg1')).toHaveCount(1);
                await expect(fgFindElement(grid, newId)).toHaveCount(0);
            });

            await test.step('Save and Validate', async () => {
                const req = await saveForm(page);
                const rootProps = req.data.schema?.properties || {};

                // Blocks have no schema, therefore nothing should've been added/moved
                expect(Object.keys(rootProps).sort()).toEqual(['agg1', 'agg2', 'input1']);
                expect(Object.keys(rootProps.agg1?.properties || {})).toEqual(['input1']);

                const aggEl = req.data['ui-schema']?.pages?.[0]?.elements?.find((el) => el.id === 'agg1');
                expect(aggEl?.elements?.map((el) => el.id)).toEqual([newId, 'group1']);
            });
        });

        test('should block dragging elements in preview mode', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20336',
            }],
        }, async ({ page }) => {
            await setupWithPermissions(page, FULL_PERMISSIONS());

            await test.step('Open Preview', async () => {
                const list = findList(page, ITEM_TYPE_FORM);
                const item = findItem(list, IMPORTER.get(FORM_THREE).id);
                await item.locator('.item-name a').click();
            });

            const grid = page.locator('content-frame gtx-form-grid');
            const containers = grid.locator('.editor-main .editor-drop-container');
            await expect(fgFindElement(grid, 'input1')).toBeVisible();

            await test.step('Every container should be blocked while dragging', async () => {
                await fgHoldDrag(grid, fgFindElement(grid, 'input1'), async () => {
                    // root, agg1, group1, agg2
                    await expect(containers).toHaveCount(4);
                    for (const container of await containers.all()) {
                        await expect(container).toContainClass('drag-blocked');
                    }
                });
            });

            await test.step('Moving an element into an aggregate should not be applied', async () => {
                await fgMoveElement(grid, fgFindElement(grid, 'agg2'), { containerId: 'agg1' });

                await expect(fgFindDropContainer(grid).locator('> .form-item')).toHaveCount(3);
                await expect(fgFindDropContainer(grid, 'agg1').locator('> .form-item')).toHaveCount(1);
                await expect(fgFindElement(grid, 'agg2')).toHaveCount(1);
            });

            await test.step('Sorting elements should not be applied', async () => {
                await fgMoveElement(grid, fgFindElement(grid, 'agg2'), { position: 0 });

                const ids = await fgFindDropContainer(grid).locator('> .form-item')
                    .evaluateAll((els) => els.map((el) => el.getAttribute('data-element-id')));
                expect(ids).toEqual(['input1', 'agg1', 'agg2']);
            });
        });

        test('should remove the schema of the nested controls from the aggregate when deleting a container in it', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20583',
            }],
        }, async ({ page }) => {
            await setupWithPermissions(page, FULL_PERMISSIONS());
            const grid = await openFormEditor(page);

            await test.step('Delete group1 (with the nested input1) from agg1', async () => {
                const group = fgFindElement(grid, 'group1', 'agg1');
                const groupEl = group.locator('> .element-container');
                await groupEl.hover();
                await groupEl.locator('.delete-button').click();
                await clickModalAction(page.locator('gtx-modal-dialog'), 'confirm');

                await expect(fgFindElement(grid, 'group1', 'agg1')).toHaveCount(0);
                await expect(fgFindElement(grid, 'input1')).toHaveCount(1);
            });

            await test.step('Save and Validate', async () => {
                const req = await saveForm(page);
                const rootProps = req.data.schema?.properties || {};

                // The nested input1 has to be removed from the aggregate schema
                expect(Object.keys(rootProps.agg1?.properties || {})).toEqual([]);
                // The root input1 (same ID) must not be touched
                expect(Object.keys(rootProps).sort()).toEqual(['agg1', 'agg2', 'input1']);

                const aggEl = req.data['ui-schema']?.pages?.[0]?.elements?.find((el) => el.id === 'agg1');
                expect(aggEl?.elements || []).toEqual([]);
            });
        });
    });

    test.describe('Non-Aggregate Containers', () => {
        const FORM_CONTAINER: FormImportData = {
            [IMPORT_TYPE]: ITEM_TYPE_FORM,
            [IMPORT_ID]: `form_${NAMESPACE}_container`,

            nodeId: NODE_MINIMAL[IMPORT_ID],
            folderId: NODE_MINIMAL[IMPORT_ID],

            languages: [LANGUAGE_EN],

            name: 'Form Container',
            description: 'Form with a group on the root level',
            formType: FORM_TYPE_GENERIC,
            data: {
                schema: {
                    key: '',
                    version: '',
                    properties: {
                        email: { type: 'string' },
                        name: { type: 'string' },
                    },
                },
                'ui-schema': {
                    key: '',
                    version: '',
                    pages: [{
                        pagename: { en: 'Example' },
                        elements: [
                            {
                                id: 'group1',
                                label: { en: 'Group 1' },
                                type: 'container',
                                uiSchemaPage: 0,
                                formGridOptions: { type: 'group' },
                                elements: [{
                                    id: 'email',
                                    label: { en: 'Email' },
                                    type: 'property',
                                    uiSchemaPage: 0,
                                    formGridOptions: { type: 'string' },
                                }],
                            },
                            {
                                id: 'name',
                                label: { en: 'Name' },
                                type: 'property',
                                uiSchemaPage: 0,
                                formGridOptions: { type: 'string' },
                            },
                        ],
                    }],
                },
            },
        };

        async function openFormEditor(page: Page): Promise<Locator> {
            await IMPORTER.importData([FORM_CONTAINER]);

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
                const item = findItem(list, IMPORTER.get(FORM_CONTAINER).id);
                await itemAction(item, 'edit');
            });

            const grid = page.locator('content-frame gtx-form-grid');
            await expect(fgFindElement(grid, 'group1')).toBeVisible();
            return grid;
        }

        test('should display controls inside a non-aggregate container', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20471',
            }],
        }, async ({ page }) => {
            const grid = await openFormEditor(page);

            await test.step('The nested control is displayed', async () => {
                await expect(fgFindDropContainer(grid, 'group1').locator('> .form-item')).toHaveCount(1);
                const el = fgFindElement(grid, 'email', 'group1');
                await expect(el).toBeVisible();
                await expect(el).toHaveAttribute('data-is-control', 'true');
            });

            await test.step('The nested control can be selected for editing', async () => {
                const el = fgFindElement(grid, 'email', 'group1');
                await el.locator('.element-container .element-title').click();
                await expect(el).toContainClass('is-selected');
                await expect(fgFindEditSidebar(grid)).toBeVisible();
            });
        });

        test('should move controls into and out of a non-aggregate container', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20471',
            }],
        }, async ({ page }) => {
            const grid = await openFormEditor(page);
            const rootItems = fgFindDropContainer(grid).locator('> .form-item');
            const groupItems = fgFindDropContainer(grid, 'group1').locator('> .form-item');

            await test.step('Move the root control into the group', async () => {
                await fgMoveElement(grid, fgFindElement(grid, 'name'), { containerId: 'group1' });

                await expect(groupItems).toHaveCount(2);
                await expect(fgFindElement(grid, 'name', 'group1')).toBeVisible();
                await expect(rootItems).toHaveCount(1);
                await expect(fgFindElement(grid, 'name')).toHaveCount(0);
            });

            await test.step('Move the nested control out of the group', async () => {
                await fgMoveElement(grid, fgFindElement(grid, 'email', 'group1'), { position: 0 });

                await expect(rootItems).toHaveCount(2);
                await expect(fgFindElement(grid, 'email')).toBeVisible();
                await expect(groupItems).toHaveCount(1);
                await expect(fgFindElement(grid, 'email', 'group1')).toHaveCount(0);
            });

            await test.step('Save and Validate', async () => {
                const req = await saveForm(page);

                // Non-aggregate containers do not nest the schema
                const rootProps = req.data.schema?.properties || {};
                expect(Object.keys(rootProps).sort()).toEqual(['email', 'name']);

                const elements = req.data['ui-schema']?.pages?.[0]?.elements || [];
                expect(elements.map((el) => el.id)).toEqual(['email', 'group1']);
                expect(elements.find((el) => el.id === 'group1')?.elements?.map((el) => el.id)).toEqual(['name']);
            });
        });

        test('should display a control moved into a newly added group', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20471',
            }],
        }, async ({ page }) => {
            const grid = await openFormEditor(page);
            let newId: string;

            await test.step('Add a group to the root container', async () => {
                const el = await fgAddBlock(grid, 'group', { position: 0 });
                await expect(el).toHaveCount(1);
                newId = await el.getAttribute('data-element-id');
            });

            await test.step('Move the root control into the new group', async () => {
                await fgMoveElement(grid, fgFindElement(grid, 'name'), { containerId: newId });

                await expect(fgFindDropContainer(grid, newId).locator('> .form-item')).toHaveCount(1);
                await expect(fgFindElement(grid, 'name', newId)).toBeVisible();
                await expect(fgFindElement(grid, 'name')).toHaveCount(0);
            });
        });

        test('should remove the schema of all nested controls when deleting a conditional container', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20583',
            }],
        }, async ({ page }) => {
            const FORM_CONDITIONAL: FormImportData = {
                [IMPORT_TYPE]: ITEM_TYPE_FORM,
                [IMPORT_ID]: `form_${NAMESPACE}_conditional`,

                nodeId: NODE_MINIMAL[IMPORT_ID],
                folderId: NODE_MINIMAL[IMPORT_ID],

                languages: [LANGUAGE_EN],

                name: 'Form Conditional',
                description: 'Form with a conditional container, which has a mandatory and a nested control',
                formType: FORM_TYPE_GENERIC,
                data: {
                    'schema': {
                        key: '',
                        version: '',
                        properties: {
                            name: { type: 'string' },
                            email: { type: 'string', mandatory: true },
                            phone: { type: 'string' },
                        },
                    },
                    'ui-schema': {
                        key: '',
                        version: '',
                        pages: [{
                            pagename: { en: 'Example' },
                            elements: [
                                {
                                    id: 'name',
                                    label: { en: 'Name' },
                                    type: 'property',
                                    uiSchemaPage: 0,
                                    formGridOptions: { type: 'string' },
                                },
                                {
                                    id: 'cond1',
                                    label: { en: 'Conditional 1' },
                                    type: 'container',
                                    uiSchemaPage: 0,
                                    formGridOptions: { type: 'conditionalcontainer' },
                                    elements: [
                                        {
                                            id: 'email',
                                            label: { en: 'Email' },
                                            type: 'property',
                                            uiSchemaPage: 0,
                                            formGridOptions: { type: 'string' },
                                        },
                                        {
                                            id: 'group2',
                                            label: { en: 'Group 2' },
                                            type: 'container',
                                            uiSchemaPage: 0,
                                            formGridOptions: { type: 'group' },
                                            elements: [{
                                                id: 'phone',
                                                label: { en: 'Phone' },
                                                type: 'property',
                                                uiSchemaPage: 0,
                                                formGridOptions: { type: 'string' },
                                            }],
                                        },
                                    ],
                                },
                            ],
                        }],
                    },
                },
            };

            await IMPORTER.importData([FORM_CONDITIONAL]);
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
                const item = findItem(list, IMPORTER.get(FORM_CONDITIONAL).id);
                await itemAction(item, 'edit');
            });

            const grid = page.locator('content-frame gtx-form-grid');

            await test.step('Delete the conditional container with its children', async () => {
                const cond = fgFindElement(grid, 'cond1');
                await expect(cond).toBeVisible();
                const condEl = cond.locator('> .element-container');
                await condEl.hover();
                await condEl.locator('.delete-button').click();
                await clickModalAction(page.locator('gtx-modal-dialog'), 'confirm');

                await expect(fgFindElement(grid, 'cond1')).toHaveCount(0);
                await expect(fgFindDropContainer(grid).locator('> .form-item')).toHaveCount(1);
            });

            await test.step('Save and Validate', async () => {
                const req = await saveForm(page);

                // Only the remaining control may be left in the schema
                const rootProps = req.data.schema?.properties || {};
                expect(Object.keys(rootProps)).toEqual(['name']);

                const elements = req.data['ui-schema']?.pages?.[0]?.elements || [];
                expect(elements.map((el) => el.id)).toEqual(['name']);
            });
        });
    });

    test('should display unknown elements and resolve actions to the correct element', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-20365',
        }],
    }, async ({ page }) => {
        await test.step('Import form with unknown element', async () => {
            await IMPORTER.importData([FORM_FOUR]);
        });

        const EDITING_FORM = IMPORTER.get(FORM_FOUR);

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

        const grid = page.locator('content-frame gtx-form-grid');
        const root = fgFindDropContainer(grid);

        await test.step('Should display the unknown element as placeholder', async () => {
            await expect(root.locator('> .form-item')).toHaveCount(4);

            const unknown = root.locator('> .form-item.unknown-element');
            await expect(unknown).toHaveCount(1);
            await expect(unknown.locator('.unknown-element-hint')).toBeVisible();
            await expect(unknown.locator('.visibility-button')).toHaveCount(0);
        });

        await test.step('Should resize the dragged element and not another one', async () => {
            const elB = fgFindElement(grid, 'inputB');
            const elC = fgFindElement(grid, 'inputC');
            await expect(elB).toContainClass('small-6');
            await expect(elC).toContainClass('small-6');

            await elC.hover();
            const handleBox = await elC.locator('> .grid-resize-handle').boundingBox();
            const rootBox = await root.boundingBox();
            const colWidth = rootBox.width / 12;
            const startX = handleBox.x + (handleBox.width / 2);
            const y = handleBox.y + (handleBox.height / 2);

            await page.mouse.move(startX, y);
            await page.mouse.down();
            await page.mouse.move(startX - (colWidth * 3), y, { steps: 10 });
            await page.mouse.up();

            await expect(elC).toContainClass('small-3');
            await expect(elB).toContainClass('small-6');
        });

        await test.step('Should delete the clicked element and not another one', async () => {
            const elC = fgFindElement(grid, 'inputC');
            await elC.hover();
            await elC.locator('.delete-button').click();
            await clickModalAction(page.locator('gtx-modal-dialog'), 'confirm');

            await expect(root.locator('> .form-item')).toHaveCount(3);
            await expect(fgFindElement(grid, 'inputC')).toHaveCount(0);
            await expect(fgFindElement(grid, 'inputA')).toHaveCount(1);
            await expect(fgFindElement(grid, 'inputB')).toHaveCount(1);
            await expect(root.locator('> .form-item.unknown-element')).toHaveCount(1);
        });

        await test.step('Save and Validate', async () => {
            const saveReq = page.waitForResponse(matchRequest('PUT', '/rest/form/*'));
            await editorAction(page, 'save');
            const res = await saveReq;
            const req: FormSaveRequest = res.request().postDataJSON();

            const elements = req.data['ui-schema']?.pages?.[0]?.elements || [];
            expect(elements.map((el) => el.id)).toEqual(['inputA', undefined, 'inputB']);
            // The unknown element has to be kept as-is
            expect(elements[1]?.formGridOptions?.type).toBe('unknownblock');
            expect(Number(elements[2]?.formGridOptions?.numberOfColumns)).toBe(6);

            const props = req.data.schema?.properties || {};
            expect(Object.keys(props).sort()).toEqual(['inputA', 'inputB']);
        });
    });

    test.describe('Preview Mode', () => {
        const ANNOTATION = {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20544',
            }],
        };

        async function openFormPreview(page: Page, form: FormImportData): Promise<Locator> {
            await IMPORTER.importData([form]);

            // With update permissions, so that the preview mode is the only reason for changes to be blocked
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

            await test.step('Open Preview', async () => {
                const list = findList(page, ITEM_TYPE_FORM);
                const item = findItem(list, IMPORTER.get(form).id);
                await item.locator('.item-name a').click();
            });

            const grid = page.locator('content-frame gtx-form-grid');
            await expect(grid.locator('.editor-shell')).toContainClass('mode-none');
            await expect(fgFindDropContainer(grid).locator('> .form-item').first()).toBeVisible();
            return grid;
        }

        async function switchToEdit(page: Page, grid: Locator): Promise<void> {
            await editorAction(page, 'edit');
            await expect(grid.locator('.editor-shell')).toContainClass('mode-full');
        }

        async function switchToPreview(page: Page, grid: Locator): Promise<void> {
            const context = await openContext(getEditorToolbarContext(page));
            await context.locator('[data-action="preview"]').click();
            await expect(grid.locator('.editor-shell')).toContainClass('mode-none');
        }

        async function expectDragging(grid: Locator, source: Locator, canDrag: boolean): Promise<void> {
            await fgHoldDrag(grid, source, async () => {
                const moving = grid.locator('.editor-main .editor-drop-container.element-moving');
                if (canDrag) {
                    await expect(moving).not.toHaveCount(0);
                } else {
                    // Give the drag a chance to start, as it would otherwise always succeed immediately
                    await grid.page().waitForTimeout(300);
                    await expect(moving).toHaveCount(0);
                }
            });
        }

        /** Closing the editor with pending changes would open the confirm modal, and keep the editor open. */
        async function expectCloseWithoutChanges(page: Page): Promise<void> {
            await test.step('Should close without unsaved changes', async () => {
                await editorAction(page, 'close');
                await expect(page.locator('content-frame gtx-form-grid')).toHaveCount(0);
                await expect(page.locator('confirm-navigation-modal')).toHaveCount(0);
            });
        }

        test('should only allow resizing elements in edit mode', ANNOTATION, async ({ page }) => {
            const grid = await openFormPreview(page, FORM_FOUR);
            const element = fgFindElement(grid, 'inputC');
            const handles = grid.locator('.grid-resize-handle');
            const overlays = grid.locator('.resize-grid-overlay');

            await test.step('Should not be resizable in preview', async () => {
                await expect(element).toContainClass('small-6');
                await expect(handles).toHaveCount(0);
                await expect(overlays).toHaveCount(0);

                await fgDragElementEdge(grid, element, -3);
                await expect(element).toContainClass('small-6');
            });

            await test.step('Should be resizable after switching to edit', async () => {
                await switchToEdit(page, grid);
                await expect(handles).toHaveCount(4);
                await expect(overlays).toHaveCount(1);

                await fgDragElementEdge(grid, element, -3);
                await expect(element).toContainClass('small-3');
            });
        });

        test('should only allow dragging elements in edit mode', ANNOTATION, async ({ page }) => {
            const grid = await openFormPreview(page, FORM_THREE);
            const rootElement = fgFindElement(grid, 'input1');
            const nestedElement = fgFindElement(grid, 'input1', 'group1');

            await test.step('Should not start dragging in preview', async () => {
                await expectDragging(grid, rootElement, false);
                await expectDragging(grid, nestedElement, false);
            });

            await test.step('Should start dragging after switching to edit', async () => {
                await switchToEdit(page, grid);
                await expectDragging(grid, rootElement, true);
                await expectDragging(grid, nestedElement, true);
            });

            await test.step('Should not start dragging after switching back to preview', async () => {
                await switchToPreview(page, grid);
                await expectDragging(grid, rootElement, false);
                await expectDragging(grid, nestedElement, false);
            });

            await expectCloseWithoutChanges(page);
        });

        test('should only display the delete and visibility buttons in edit mode', ANNOTATION, async ({ page }) => {
            const grid = await openFormPreview(page, FORM_THREE);
            const buttons = grid.locator('.editor-main').locator('.delete-button, .visibility-button');
            const control = fgFindElement(grid, 'input1');
            // Blocks have their own handling, as they can also be edited in the restricted mode
            const block = fgFindElement(grid, 'group1', 'agg1');

            await test.step('Should not display the buttons in preview', async () => {
                await expect(control).toBeVisible();
                await expect(block).toBeVisible();
                await expect(buttons).toHaveCount(0);
            });

            await test.step('Should display the buttons after switching to edit', async () => {
                await switchToEdit(page, grid);
                for (const element of [control, block]) {
                    const actions = element.locator('> .element-container .actions-container');
                    await expect(actions.locator('.delete-button')).toBeVisible();
                    await expect(actions.locator('.visibility-button')).toBeVisible();
                }
            });

            await test.step('Should not display the buttons after switching back to preview', async () => {
                await switchToPreview(page, grid);
                await expect(block).toBeVisible();
                await expect(buttons).toHaveCount(0);
            });
        });

        test('should not allow editing element settings in preview', ANNOTATION, async ({ page }) => {
            const grid = await openFormPreview(page, FORM_THREE);
            const editSidebar = fgFindEditSidebar(grid);
            const element = fgFindElement(grid, 'input1');

            await test.step('Should display the settings as disabled', async () => {
                await element.locator('.element-container .element-title').click();
                await expect(element).toContainClass('is-selected');

                const definitionTab = await fgSelectElementTab(editSidebar, 'definition');
                await expect(definitionTab.locator('[data-control="mandatory"] input')).toBeDisabled();
                await expect(definitionTab.locator('[data-control="updateOnChange"] input')).toBeDisabled();

                await fgSelectElementTab(editSidebar, 'settings');

                const translationTab = await fgSelectElementTab(editSidebar, 'translations');
                for (const control of ['label', 'description', 'summary']) {
                    await expect(translationTab.locator(`[data-control="${control}"] input`)).toBeDisabled();
                }
            });

            // Merely viewing the settings may not change the form either
            await expectCloseWithoutChanges(page);
        });
    });

    test.describe('External Forms', () => {
        test.beforeEach(async () => {
            const node = IMPORTER.get(NODE_MINIMAL);
            await IMPORTER.client.form.assignConfiguration('external', node.id).send();
            await IMPORTER.importData([EXT_FORM_ONE]);
        });

        test('controls may not edit label or descriptions', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20301',
            }],
        }, async ({ page }) => {
            const EDITING_FORM = IMPORTER.get(EXT_FORM_ONE);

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

            await test.step('Validate control translations', async () => {
                const grid = page.locator('content-frame gtx-form-grid');
                const el = fgFindElement(grid, 'input1');

                await expect(el).toBeVisible();
                await el.click();
                await expect(el).toContainClass('is-selected');

                const editSidebar = fgFindEditSidebar(grid);
                await expect(editSidebar).toBeVisible();

                const translationTab = await fgSelectElementTab(editSidebar, 'translations');

                await expect(translationTab.locator('[data-control="label"] input')).toBeDisabled();
                await expect(translationTab.locator('[data-control="description"] input')).toBeDisabled();
                // Other translations should still be editable
                await expect(translationTab.locator('[data-control="summary"] input')).toBeEnabled();
            });
        });

        test('blocks may edit label or descriptions', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20301',
            }],
        }, async ({ page }) => {
            const EDITING_FORM = IMPORTER.get(EXT_FORM_ONE);
            const LABEL_TEXT = 'Hello World';
            const DESCRIPTION_TEXT = 'Foo Bar Content!';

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
                const grid = page.locator('content-frame gtx-form-grid');
                const el = await fgAddBlock(grid, 'sectionheadline', {});

                await expect(el).toBeVisible();
                await el.click();
                await expect(el).toContainClass('is-selected');

                const editSidebar = fgFindEditSidebar(grid);
                await expect(editSidebar).toBeVisible();

                const elLabel = el.locator('.element-container .element-title');
                const translationTab = await fgSelectElementTab(editSidebar, 'translations');
                const labelCtrl = translationTab.locator('[data-control="label"] input');
                const descriptionCtrl = translationTab.locator('[data-control="description"] input');

                await expect(labelCtrl).toBeEnabled();
                await expect(descriptionCtrl).toBeEnabled();

                await labelCtrl.fill(LABEL_TEXT);
                await expect(elLabel).toHaveText(LABEL_TEXT);
                await descriptionCtrl.fill(DESCRIPTION_TEXT);
            });

            await test.step('Save and Validate', async () => {
                const saveReq = page.waitForResponse(matchRequest('PUT', '/rest/form/*'));
                await editorAction(page, 'save');
                const res = await saveReq;
                const req: FormSaveRequest = res.request().postDataJSON();

                const elements = req.data['ui-schema']?.pages?.[0]?.elements || [];
                const block = elements.find((el) => el.label?.[LANGUAGE_EN] === LABEL_TEXT);
                expect(block).toBeDefined();
                expect(block.description).toEqual({
                    [LANGUAGE_EN]: DESCRIPTION_TEXT,
                });
            });
        });

        test('should only allow sorting controls within their own context in restricted mode', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20336',
            }],
        }, async ({ page }) => {
            const EXT_FORM_AGG: FormImportData = {
                [IMPORT_TYPE]: ITEM_TYPE_FORM,
                [IMPORT_ID]: `form_${NAMESPACE}_ext_aggregate`,

                nodeId: NODE_MINIMAL[IMPORT_ID],
                folderId: NODE_MINIMAL[IMPORT_ID],

                languages: [LANGUAGE_EN],

                name: 'Ext Form Aggregate',
                description: 'External form with an aggregate',
                formType: 'external',
                data: {
                    schema: {
                        key: '',
                        version: '',
                        properties: {
                            input1: { type: 'string' },
                            input2: { type: 'string' },
                            agg1: {
                                type: 'aggregate',
                                isList: true,
                                properties: {
                                    inputA: { type: 'string' },
                                },
                            },
                        },
                    },
                    'ui-schema': {
                        key: '',
                        version: '',
                        pages: [{
                            pagename: { en: 'Example' },
                            elements: [
                                {
                                    id: 'input1',
                                    label: { en: 'Input 1' },
                                    type: 'property',
                                    uiSchemaPage: 0,
                                    formGridOptions: { type: 'string' },
                                },
                                {
                                    id: 'input2',
                                    label: { en: 'Input 2' },
                                    type: 'property',
                                    uiSchemaPage: 0,
                                    formGridOptions: { type: 'string' },
                                },
                                {
                                    id: 'agg1',
                                    label: { en: 'Aggregate 1' },
                                    type: 'aggregate',
                                    uiSchemaPage: 0,
                                    formGridOptions: { type: 'aggregate' },
                                    elements: [{
                                        id: 'inputA',
                                        label: { en: 'Agg Input A' },
                                        type: 'property',
                                        uiSchemaPage: 0,
                                        formGridOptions: { type: 'string' },
                                    }],
                                },
                            ],
                        }],
                    },
                },
            };

            await IMPORTER.importData([EXT_FORM_AGG]);
            const EDITING_FORM = IMPORTER.get(EXT_FORM_AGG);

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

            const grid = page.locator('content-frame gtx-form-grid');
            const rootItems = fgFindDropContainer(grid).locator('> .form-item');
            await expect(fgFindElement(grid, 'agg1')).toBeVisible();

            const getRootOrder = () => rootItems.evaluateAll((els) => els.map((el) => el.getAttribute('data-element-id')));

            await test.step('Only the own context should be available while dragging a root control', async () => {
                await fgHoldDrag(grid, fgFindElement(grid, 'input1'), async () => {
                    await expect(fgFindDropContainer(grid)).not.toContainClass('drag-blocked');
                    await expect(fgFindDropContainer(grid, 'agg1')).toContainClass('drag-blocked');
                });
            });

            await test.step('Should allow sorting controls within the same context', async () => {
                await fgMoveElement(grid, fgFindElement(grid, 'input2'), { position: 0 });

                await expect(rootItems).toHaveCount(3);
                expect(await getRootOrder()).toEqual(['input2', 'input1', 'agg1']);
            });

            await test.step('Should block moving a root control into the aggregate', async () => {
                await fgMoveElement(grid, fgFindElement(grid, 'input1'), { containerId: 'agg1' });

                await expect(rootItems).toHaveCount(3);
                await expect(fgFindDropContainer(grid, 'agg1').locator('> .form-item')).toHaveCount(1);
                await expect(fgFindElement(grid, 'input1')).toHaveCount(1);
            });

            await test.step('Should block moving a nested control out of the aggregate', async () => {
                await fgMoveElement(grid, fgFindElement(grid, 'inputA', 'agg1'), { position: 0 });

                await expect(rootItems).toHaveCount(3);
                await expect(fgFindElement(grid, 'inputA', 'agg1')).toHaveCount(1);
                await expect(fgFindElement(grid, 'inputA')).toHaveCount(0);
            });

            await test.step('Save and Validate', async () => {
                // Hovering over the aggregate (while being blocked from entering it) may re-sort
                // the dragged element within its own container, so compare against the displayed order.
                const displayedOrder = await getRootOrder();
                const req = await saveForm(page);
                const rootProps = req.data.schema?.properties || {};

                // The schema itself must not have been changed
                expect(Object.keys(rootProps).sort()).toEqual(['agg1', 'input1', 'input2']);
                expect(Object.keys(rootProps.agg1?.properties || {})).toEqual(['inputA']);

                const elements = req.data['ui-schema']?.pages?.[0]?.elements || [];
                expect(elements.map((el) => el.id)).toEqual(displayedOrder);
                expect(elements.find((el) => el.id === 'agg1')?.elements?.map((el) => el.id)).toEqual(['inputA']);
            });
        });
    });
});
