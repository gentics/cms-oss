import {
    clickModalAction,
    EntityImporter,
    findTableRowById,
    GroupImportData,
    IMPORT_ID,
    IMPORT_TYPE,
    IMPORT_TYPE_GROUP,
    IMPORT_TYPE_USER,
    ImportPermissions,
    loginWithForm,
    navigateToApp,
    selectTableRow,
    TestSize,
    UserImportData,
    waitForResponseFrom,
} from '@gentics/e2e-utils';
import { cloneWithSymbols } from '@gentics/common';
import test, { expect, Locator, Page } from '@playwright/test';
import { expectHintsBelowInput, findEntityTableActionButton, navigateToModule } from './helpers';
import { AccessControlledType, GcmsPermission, UserResponse } from '@gentics/cms-models';

test.describe('Users Module', () => {

    const IMPORTER = new EntityImporter();
    const NAMESPACE = 'users';

    const TEST_GROUP_BASE: GroupImportData = {
        [IMPORT_TYPE]: IMPORT_TYPE_GROUP,
        [IMPORT_ID]: `group_${NAMESPACE}_admin`,

        description: 'Users: Admin',
        name: `group_${NAMESPACE}_admin`,
        permissions: [],
    };

    const TEST_GROUP_DUMMY: GroupImportData = {
        [IMPORT_TYPE]: IMPORT_TYPE_GROUP,
        [IMPORT_ID]: `group_${NAMESPACE}_dummy`,
        parent: TEST_GROUP_BASE,

        description: 'Users: Dummy',
        name: `group_${NAMESPACE}_dummy`,
        permissions: [],
    };

    const TEST_USER: UserImportData = {
        [IMPORT_TYPE]: IMPORT_TYPE_USER,
        [IMPORT_ID]: `user_${NAMESPACE}_admin`,

        group: TEST_GROUP_BASE,

        email: 'something@example.com',
        firstName: 'Users',
        lastName: 'Admin',
        login: `${NAMESPACE}_admin`,
        password: 'thisisapassword123',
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
            await IMPORTER.syncPackages(TestSize.MINIMAL);
            await IMPORTER.setupTest(TestSize.MINIMAL);
        });
    });

    async function setupWithPermissions(page: Page, permissions: ImportPermissions[]): Promise<Locator> {
        await test.step('Test User Setup', async () => {
            const TEST_GROUP = cloneWithSymbols(TEST_GROUP_BASE);
            TEST_GROUP.permissions = permissions;

            await IMPORTER.importData([
                TEST_GROUP,
                TEST_GROUP_DUMMY,
                TEST_USER,
            ]);
        });

        let module: Locator;

        await test.step('Open Editor-UI', async () => {
            await navigateToApp(page);
            await loginWithForm(page, TEST_USER);
            module = await navigateToModule(page, 'users');
        });

        return module;
    }

    test('create button is disabled without permissions', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-20173',
        }],
    }, async ({ page }) => {
        const module = await setupWithPermissions(page, [
            {
                type: AccessControlledType.ADMIN,
                perms: [
                    GcmsPermission.READ,
                ],
            },
            {
                type: AccessControlledType.USER_ADMIN,
                perms: [
                    GcmsPermission.READ,
                ],
            },
        ]);

        const table = module.locator('gtx-user-table');
        const createButton = table.locator('.entity-table-actions-bar [data-action="create"]');
        await expect(createButton).toBeVisible();
        await expect(createButton.locator('button')).toBeDisabled();
    });

    test('can create a new user with permissions', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-20173',
        }],
    }, async ({ page }) => {
        const module = await setupWithPermissions(page, [
            {
                type: AccessControlledType.ADMIN,
                perms: [
                    GcmsPermission.READ,
                ],
            },
            {
                type: AccessControlledType.USER_ADMIN,
                perms: [
                    GcmsPermission.READ,
                    GcmsPermission.CREATE_USER,
                ],
            },
            {
                type: AccessControlledType.GROUP_ADMIN,
                perms: [
                    GcmsPermission.READ,
                    GcmsPermission.USER_ASSIGNMENT,
                ],
            },
        ]);

        const table = module.locator('gtx-user-table');
        let createdUserId: number;

        const createButton = table.locator('.entity-table-actions-bar [data-action="create"]');
        await expect(createButton).toBeVisible();
        await expect(createButton.locator('button')).toBeEnabled();
        await createButton.click();

        await test.step('Create the user', async () => {
            const modal = page.locator('gtx-create-user-modal');
            await expect(modal).toBeVisible();

            const userForm = modal.locator('gtx-tab .tab-content[data-id="1"] form');
            await userForm.locator('[formControlName="login"] input').fill('testuser123');
            await userForm.locator('[formControlName="firstName"] input').fill('Hello');
            await userForm.locator('[formControlName="lastName"] input').fill('World');
            await userForm.locator('[formControlName="password1"] input').fill('secretpassword123');
            await userForm.locator('[formControlName="password2"] input').fill('secretpassword123');

            await clickModalAction(modal, 'next');

            const groupsTable = modal.locator('gtx-tab .tab-content[data-id="2"] gtx-group-table');
            const DUMMY_GROUP = IMPORTER.get(TEST_GROUP_DUMMY);
            const dummyGroupRow = await findTableRowById(groupsTable, DUMMY_GROUP.id);
            await selectTableRow(dummyGroupRow);

            const createReq = waitForResponseFrom(page, 'PUT', `/rest/group/${DUMMY_GROUP.id}/users`);
            await clickModalAction(modal, 'confirm');
            const createRes = await createReq;
            createdUserId = ((await createRes.json()) as UserResponse).user.id;
        });

        const createUserRow = await findTableRowById(table, createdUserId);
        await expect(createUserRow).toBeVisible();
    });

    test.describe('create user dialog', () => {

        /** All permissions needed to create a user and to assign it to the sub-groups of the own group. */
        const CREATE_USER_PERMISSIONS: ImportPermissions[] = [
            {
                type: AccessControlledType.ADMIN,
                perms: [
                    GcmsPermission.READ,
                ],
            },
            {
                type: AccessControlledType.USER_ADMIN,
                perms: [
                    GcmsPermission.READ,
                    GcmsPermission.CREATE_USER,
                ],
            },
            {
                type: AccessControlledType.GROUP_ADMIN,
                perms: [
                    GcmsPermission.READ,
                    GcmsPermission.USER_ASSIGNMENT,
                ],
            },
        ];

        async function openCreateUserModal(page: Page): Promise<Locator> {
            const module = await setupWithPermissions(page, CREATE_USER_PERMISSIONS);
            await findEntityTableActionButton(module, 'create').click();

            const modal = page.locator('gtx-create-user-modal');
            await expect(modal).toBeVisible();
            return modal;
        }

        function findInput(modal: Locator, controlName: string): Locator {
            return modal.locator(`gtx-input[formcontrolname="${controlName}"] input`);
        }

        test('only offers groups to which users can be assigned', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20566',
            }],
        }, async ({ page }) => {
            const modal = await openCreateUserModal(page);

            await findInput(modal, 'login').fill('testuser123');
            await findInput(modal, 'firstName').fill('Hello');
            await findInput(modal, 'lastName').fill('World');
            await findInput(modal, 'password1').fill('secretpassword123');
            await findInput(modal, 'password2').fill('secretpassword123');
            await clickModalAction(modal, 'next');

            const groupsTable = modal.locator('gtx-group-table');
            await expect(groupsTable.locator(`.data-row[data-id="${IMPORTER.get(TEST_GROUP_DUMMY).id}"]`)).toBeVisible();
            // The own group is readable, but users can only be assigned to its sub-groups.
            await expect(groupsTable.locator(`.data-row[data-id="${IMPORTER.get(TEST_GROUP_BASE).id}"]`)).toHaveCount(0);
        });

        test('tab headers do not react to the mouse', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20566',
            }],
        }, async ({ page }) => {
            const modal = await openCreateUserModal(page);

            for (const id of ['1', '2']) {
                const tabLink = modal.locator(`.tab-link[data-id="${id}"]`);
                await expect(tabLink).toBeVisible();
                const color = await tabLink.evaluate((el) => getComputedStyle(el).color);

                // Use the mouse directly, as `hover()` and `click()` would wait for the header to receive the events.
                const { x, y, width, height } = await tabLink.locator('span').boundingBox();
                await page.mouse.move(x + width / 2, y + height / 2);

                // The innermost hovered element defines the cursor.
                const cursor = await page.evaluate(() => getComputedStyle(Array.from(document.querySelectorAll(':hover')).pop()).cursor);
                expect(cursor).not.toBe('pointer');
                expect(await tabLink.evaluate((el) => el.matches(':hover'))).toBe(false);
                await expect(tabLink).toHaveCSS('color', color);

                await page.mouse.down();
                await page.mouse.up();
                await expect(modal.locator('.tab-link[data-id="1"]')).toContainClass('is-active');
            }
        });

        test('validation messages do not overlap the inputs', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20566',
            }],
        }, async ({ page }) => {
            const modal = await openCreateUserModal(page);

            await findInput(modal, 'login').fill(TEST_USER.login);
            await findInput(modal, 'password1').fill('a');
            await findInput(modal, 'password2').fill('b');
            await findInput(modal, 'password2').blur();

            for (const controlName of ['login', 'password1', 'password2']) {
                const container = modal.locator('.input-container.columns', {
                    has: page.locator(`gtx-input[formcontrolname="${controlName}"]`),
                }).last();
                await expectHintsBelowInput(
                    container.locator('gtx-input'),
                    container.locator('.gtx-validation-hints > div'),
                );
            }
        });
    });
});
