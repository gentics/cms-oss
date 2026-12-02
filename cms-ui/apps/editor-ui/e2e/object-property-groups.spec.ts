import {
    AccessControlledType,
    Folder,
    GcmsPermission,
    SelectTagPartProperty,
    TagPropertyType,
} from '@gentics/cms-models';
import { cloneWithSymbols } from '@gentics/common';
import {
    EntityImporter,
    FOLDER_A,
    GroupImportData,
    IMPORT_ID,
    IMPORT_TYPE,
    IMPORT_TYPE_GROUP,
    IMPORT_TYPE_USER,
    ImportPermissions,
    ITEM_TYPE_FOLDER,
    loginWithForm,
    matchRequest,
    navigateToApp,
    NODE_MINIMAL,
    OBJECT_PROPERTY_CATEGORY_CORE,
    OBJECT_PROPERTY_CATEGORY_TESTS,
    TestSize,
    UserImportData,
    wait,
} from '@gentics/e2e-utils';
import { expect, Locator, Page, test } from '@playwright/test';
import {
    editorAction,
    findItem,
    findList,
    getPropertiesTabs,
    itemAction,
    openObjectPropertyEditor,
    selectNode,
} from './helpers';

/** The key under which the editor-ui stores the expanded object-property groups in the user-data. */
const USER_DATA_KEY = 'openObjectPropertyGroups';
const USER_DATA_SAVE_PATH = `/rest/user/me/data/${USER_DATA_KEY}`;
const USER_DATA_LOAD_PATH = '/rest/user/me/data';
/** Object-Property (Folder) in the "Tests" category */
const OBJECT_PROPERTY_COLOR = 'test_color';
/** Object-Property (Folder) in the "Core" category */
const OBJECT_PROPERTY_NAV_HIDDEN = 'navhidden';
const COLOR_ID = 2;
/** How long the permission requests are artificially delayed, to reproduce the loading race-condition. */
const PERMISSION_DELAY = 3_000;

test.describe('Object-Property Groups', () => {

    const IMPORTER = new EntityImporter();
    const NAMESPACE = 'objpropgroups';

    const TEST_GROUP_BASE: GroupImportData = {
        [IMPORT_TYPE]: IMPORT_TYPE_GROUP,
        [IMPORT_ID]: `group_${NAMESPACE}_editor`,

        description: 'Object-Property Groups: Editor',
        name: `group_${NAMESPACE}_editor`,
        permissions: [],
    };

    const TEST_USER: UserImportData = {
        [IMPORT_TYPE]: IMPORT_TYPE_USER,
        [IMPORT_ID]: `user_${NAMESPACE}_editor`,

        group: TEST_GROUP_BASE,

        email: 'something@example.com',
        firstName: 'ObjectPropertyGroups',
        lastName: 'Editor',
        login: `${NAMESPACE}_editor`,
        password: 'test',
    };

    /** ID of the object-property category which contains the `test_color` object-property. */
    let testsCategoryId: string;
    /** ID of the object-property category which contains the core object-properties (`navhidden`, ...). */
    let coreCategoryId: string;
    let folder: Folder;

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
            await IMPORTER.syncPackages(TestSize.MINIMAL);
            await IMPORTER.setupTest(TestSize.MINIMAL);
        });

        await test.step('Load Category IDs', async () => {
            const [testsRes, coreRes] = await Promise.all([
                IMPORTER.client.objectPropertyCategory.get(OBJECT_PROPERTY_CATEGORY_TESTS).send(),
                IMPORTER.client.objectPropertyCategory.get(OBJECT_PROPERTY_CATEGORY_CORE).send(),
            ]);
            testsCategoryId = `${testsRes.objectPropertyCategory.id}`;
            coreCategoryId = `${coreRes.objectPropertyCategory.id}`;
        });

        folder = IMPORTER.get(FOLDER_A);
    });

    function folderPermissions(editable: boolean): ImportPermissions[] {
        const editPerms = editable
            ? [{ type: GcmsPermission.UPDATE_FOLDER, value: true }]
            : [];
        const objPropEditPerms = editable
            ? [{ type: GcmsPermission.UPDATE, value: true }]
            : [];

        return [
            {
                type: AccessControlledType.NODE,
                instanceId: `${IMPORTER.get(NODE_MINIMAL).folderId}`,
                subObjects: true,
                perms: [
                    { type: GcmsPermission.READ, value: true },
                    { type: GcmsPermission.READ_ITEMS, value: true },
                    ...editPerms,
                ],
            },
            {
                type: AccessControlledType.OBJECT_PROPERTY_TYPE,
                instanceId: '10002',
                subObjects: true,
                perms: [
                    { type: GcmsPermission.READ, value: true },
                    ...objPropEditPerms,
                ],
            },
        ];
    }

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

    async function openFolderProperties(page: Page): Promise<void> {
        await test.step('Open folder properties', async () => {
            const item = findItem(findList(page, ITEM_TYPE_FOLDER), folder.id);
            await itemAction(item, 'properties');
            await expect(getPropertiesTabs(page).locator('.tab-group').first()).toBeVisible();
        });
    }

    function findGroup(page: Page, categoryId: string): Locator {
        return getPropertiesTabs(page).locator(`.tab-group[data-id="${categoryId}"]`);
    }

    function findObjectPropertyTab(page: Page, categoryId: string, objPropName: string): Locator {
        return findGroup(page, categoryId).locator(`.tab-link[data-id="object.${objPropName}"]`);
    }

    async function expectGroupExpanded(page: Page, categoryId: string, objPropName: string, expanded: boolean): Promise<void> {
        const group = findGroup(page, categoryId);
        const tab = findObjectPropertyTab(page, categoryId, objPropName);

        if (expanded) {
            await expect(group).toContainClass('expanded');
            await expect(tab).toBeVisible();
        } else {
            await expect(group).not.toContainClass('expanded');
            await expect(tab).toBeHidden();
        }
    }

    /**
     * Clicks the header of the group to toggle it, and waits for the expanded groups to be
     * saved to the backend.
     * @returns The list of expanded groups which was sent to the backend.
     */
    async function toggleGroup(page: Page, categoryId: string): Promise<string[]> {
        return await test.step(`Toggle group "${categoryId}"`, async () => {
            const saveReq = page.waitForResponse(matchRequest('POST', USER_DATA_SAVE_PATH));
            await findGroup(page, categoryId).locator('.collapsible-header').click();
            const saveRes = await saveReq;
            return saveRes.request().postDataJSON() as string[];
        });
    }

    /**
     * Reloads the page, and returns the user-data which was loaded from the backend during the app initialization.
     */
    async function reloadAndLoadUserData(page: Page): Promise<Record<string, any>> {
        return await test.step('Reload page', async () => {
            const loadReq = page.waitForResponse(matchRequest('GET', USER_DATA_LOAD_PATH));
            await page.reload();
            const loadRes = await loadReq;
            const body = await loadRes.json();
            return body.data || {};
        });
    }

    test('should be possible to toggle the object-property groups', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-20479',
        }],
    }, async ({ page }) => {
        await setupWithPermissions(page, folderPermissions(true));
        await openFolderProperties(page);

        await test.step('All groups are collapsed initially', async () => {
            await expectGroupExpanded(page, testsCategoryId, OBJECT_PROPERTY_COLOR, false);
            await expectGroupExpanded(page, coreCategoryId, OBJECT_PROPERTY_NAV_HIDDEN, false);
        });

        await test.step('Expand groups individually', async () => {
            await toggleGroup(page, testsCategoryId);
            await expectGroupExpanded(page, testsCategoryId, OBJECT_PROPERTY_COLOR, true);
            await expectGroupExpanded(page, coreCategoryId, OBJECT_PROPERTY_NAV_HIDDEN, false);

            await toggleGroup(page, coreCategoryId);
            await expectGroupExpanded(page, testsCategoryId, OBJECT_PROPERTY_COLOR, true);
            await expectGroupExpanded(page, coreCategoryId, OBJECT_PROPERTY_NAV_HIDDEN, true);
        });

        await test.step('Collapse groups individually', async () => {
            await toggleGroup(page, testsCategoryId);
            await expectGroupExpanded(page, testsCategoryId, OBJECT_PROPERTY_COLOR, false);
            await expectGroupExpanded(page, coreCategoryId, OBJECT_PROPERTY_NAV_HIDDEN, true);

            await toggleGroup(page, coreCategoryId);
            await expectGroupExpanded(page, testsCategoryId, OBJECT_PROPERTY_COLOR, false);
            await expectGroupExpanded(page, coreCategoryId, OBJECT_PROPERTY_NAV_HIDDEN, false);
        });

        await test.step('Toggling still works after opening an object-property', async () => {
            await openObjectPropertyEditor(page, testsCategoryId, OBJECT_PROPERTY_COLOR);
            await expect(page.locator('content-frame combined-properties-editor .object-property gentics-tag-editor')).toBeVisible();
            await expect(findObjectPropertyTab(page, testsCategoryId, OBJECT_PROPERTY_COLOR)).toContainClass('is-active');

            // Toggle the group which does not contain the active tab
            await toggleGroup(page, coreCategoryId);
            await expectGroupExpanded(page, coreCategoryId, OBJECT_PROPERTY_NAV_HIDDEN, true);
            await toggleGroup(page, coreCategoryId);
            await expectGroupExpanded(page, coreCategoryId, OBJECT_PROPERTY_NAV_HIDDEN, false);

            // Toggle the group which contains the active tab
            await toggleGroup(page, testsCategoryId);
            await expectGroupExpanded(page, testsCategoryId, OBJECT_PROPERTY_COLOR, false);
            await expect(findGroup(page, testsCategoryId)).toContainClass('is-active');
            await toggleGroup(page, testsCategoryId);
            await expectGroupExpanded(page, testsCategoryId, OBJECT_PROPERTY_COLOR, true);
        });
    });

    test('should save the expanded object-property groups correctly to the backend', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-20479',
        }],
    }, async ({ page }) => {
        await setupWithPermissions(page, folderPermissions(true));
        await openFolderProperties(page);

        await test.step('Expanding groups adds them once', async () => {
            expect(await toggleGroup(page, testsCategoryId)).toEqual([testsCategoryId]);
            expect(await toggleGroup(page, coreCategoryId)).toEqual([testsCategoryId, coreCategoryId]);
        });

        await test.step('Collapsing and re-expanding a group does not duplicate it', async () => {
            expect(await toggleGroup(page, testsCategoryId)).toEqual([coreCategoryId]);
            expect(await toggleGroup(page, testsCategoryId)).toEqual([coreCategoryId, testsCategoryId]);
            expect(await toggleGroup(page, testsCategoryId)).toEqual([coreCategoryId]);
            expect(await toggleGroup(page, testsCategoryId)).toEqual([coreCategoryId, testsCategoryId]);
        });

        await test.step('Expanded groups are restored from the backend after reload', async () => {
            const userData = await reloadAndLoadUserData(page);
            expect(userData[USER_DATA_KEY]).toEqual([coreCategoryId, testsCategoryId]);

            await openFolderProperties(page);
            await expectGroupExpanded(page, testsCategoryId, OBJECT_PROPERTY_COLOR, true);
            await expectGroupExpanded(page, coreCategoryId, OBJECT_PROPERTY_NAV_HIDDEN, true);
        });

        await test.step('Restored groups are collapsed and removed with a single toggle', async () => {
            // If the restored state isn't applied to the groups correctly, the first click would
            // "expand" the already expanded group again, which then adds a duplicate entry.
            expect(await toggleGroup(page, coreCategoryId)).toEqual([testsCategoryId]);
            await expectGroupExpanded(page, coreCategoryId, OBJECT_PROPERTY_NAV_HIDDEN, false);

            expect(await toggleGroup(page, testsCategoryId)).toEqual([]);
            await expectGroupExpanded(page, testsCategoryId, OBJECT_PROPERTY_COLOR, false);
        });

        await test.step('Collapsed groups are restored from the backend after reload', async () => {
            const userData = await reloadAndLoadUserData(page);
            expect(userData[USER_DATA_KEY]).toEqual([]);

            await openFolderProperties(page);
            await expectGroupExpanded(page, testsCategoryId, OBJECT_PROPERTY_COLOR, false);
            await expectGroupExpanded(page, coreCategoryId, OBJECT_PROPERTY_NAV_HIDDEN, false);

            expect(await toggleGroup(page, coreCategoryId)).toEqual([coreCategoryId]);
            await expectGroupExpanded(page, coreCategoryId, OBJECT_PROPERTY_NAV_HIDDEN, true);
        });
    });

    test.describe('Tag-Editor after reload', () => {
        const SELECT_TRIGGER = 'content-frame combined-properties-editor gentics-tag-editor select-tag-property-editor gtx-select gtx-dropdown-trigger';
        const SELECT_VALUE = `${SELECT_TRIGGER} .view-value.select-input`;

        /**
         * Opens the object-property, and reloads the page while it is open.
         * The permission requests are delayed after the reload, so that the tag-editor would be initialized
         * before the permissions are loaded, if it isn't deferred properly.
         */
        async function openObjectPropertyAndReload(page: Page): Promise<void> {
            await openFolderProperties(page);
            await openObjectPropertyEditor(page, testsCategoryId, OBJECT_PROPERTY_COLOR);
            await expect(page.locator(SELECT_TRIGGER)).toBeVisible();

            await test.step('Delay permission requests', async () => {
                await page.route((url) => /\/rest\/perm\//.test(url.pathname), async (route) => {
                    await wait(PERMISSION_DELAY);
                    await route.continue();
                });
            });

            await test.step('Reload with the object-property open', async () => {
                // The opened object-property is stored in the route
                expect(page.url()).toContain('editProperties');
                await page.reload();
            });

            await test.step('Object-Property is restored', async () => {
                await expect(findObjectPropertyTab(page, testsCategoryId, OBJECT_PROPERTY_COLOR)).toContainClass('is-active');
                await expect(page.locator(SELECT_TRIGGER)).toBeVisible({ timeout: PERMISSION_DELAY + 10_000 });
            });
        }

        test('should be editable when the user has permissions', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20479',
            }],
        }, async ({ page }) => {
            await setupWithPermissions(page, folderPermissions(true));
            await openObjectPropertyAndReload(page);

            await test.step('Tag-Editor is editable', async () => {
                await expect(page.locator(SELECT_VALUE)).not.toHaveAttribute('disabled');
                await expect(page.locator('content-frame combined-properties-editor .object-property'))
                    .toContainClass('has-editing-permission');
            });

            await test.step('Change and save the object-property', async () => {
                await page.locator(SELECT_TRIGGER).click();
                await page.locator(`gtx-dropdown-content li.select-option[data-id="${COLOR_ID}"]`).click();
                await expect(page.locator(SELECT_VALUE)).toHaveAttribute('data-value', `${COLOR_ID}`);

                const saveReq = page.waitForResponse(matchRequest('POST', `/rest/folder/save/${folder.id}`));
                await editorAction(page, 'save');
                await saveReq;
            });

            await test.step('Value has been saved in the backend', async () => {
                const res = await IMPORTER.client.folder.get(folder.id).send();
                const tag = res.folder.tags[`object.${OBJECT_PROPERTY_COLOR}`];
                expect(tag).toBeDefined();
                const selectProp = Object.values(tag.properties)
                    .find((prop) => prop.type === TagPropertyType.SELECT) as SelectTagPartProperty;
                expect(selectProp?.selectedOptions?.map((opt) => opt.id)).toEqual([COLOR_ID]);
            });
        });

        test('should be readonly when the user has no permissions', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20479',
            }],
        }, async ({ page }) => {
            await setupWithPermissions(page, folderPermissions(false));
            await openObjectPropertyAndReload(page);

            await test.step('Tag-Editor is readonly', async () => {
                await expect(page.locator(SELECT_VALUE)).toHaveAttribute('disabled');
                await expect(page.locator('content-frame combined-properties-editor .object-property'))
                    .not.toContainClass('has-editing-permission');
            });
        });
    });
});
