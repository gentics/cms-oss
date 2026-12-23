/* eslint-disable @typescript-eslint/naming-convention */
import { ContentRepository, Node, Variant } from '@gentics/cms-models';
import { GCMSRestClientRequestError, RequestMethod } from '@gentics/cms-rest-client';
import {
    clickModalAction,
    clickTableRow,
    CONTENT_REPOSITORY_MESH,
    EntityImporter,
    expandTrableRow,
    findTableAction,
    findTableRowById,
    findTableRowByText,
    findTrableRowById,
    findTrableRowByText,
    FOLDER_A,
    FOLDER_B,
    isVariant,
    loginWithForm,
    matchRequest,
    MESH_SCHEMA_PREFIX,
    navigateToApp,
    NODE_MINIMAL,
    SCHEDULE_PUBLISHER,
    selectTab,
    selectTableRow,
    TestSize,
    MESH_LOGIN,
    waitForResponseFrom,
} from '@gentics/e2e-utils';
import { UserUpdateRequest } from '@gentics/mesh-models';
import { expect, Locator, test } from '@playwright/test';
import { AUTH } from './common';
import {
    findEntityTableActionButton,
    loginWithCR,
    logoutMeshManagement,
    navigateToModule,
} from './helpers';

// Selector constants
const SELECTORS = {
    EDITOR: 'gtx-content-repository-editor',
    TABS: {
        CONTAINER: '.gtx-entity-detail > gtx-tabs',
        MANAGEMENT: 'gtx-mesh-management',
        TAGMAP: 'gtx-tag-map-entry-table',
    },
    PROJECT: {
        TABLE: 'gtx-mesh-project-table',
        MODAL: 'gtx-mesh-project-modal',
        SCHEMA_PICKER: 'gtx-mesh-schema-picker .select-button',
        SCHEMA_MODAL: 'gtx-mesh-select-schema-modal',
        NAME_INPUT: 'gtx-input[formcontrolname="name"] input[type="text"]',
    },
    LOGIN_FORM: {
        USERNAME: 'gtx-input[formcontrolname="username"] input',
        PASSWORD: 'gtx-input[formcontrolname="password"] input',
        NEW_PASSWORD: 'gtx-input[formcontrolname="newPassword"] input',
        SUBMIT: 'button[type="submit"]:not([disabled])',
    },
    FORM: {
        PASSWORD_CHECKBOX: '.password-checkbox label',
        PASSWORD_INPUTS: '[data-control="password"] input',
        FORCE_PASSWORD: '[data-control="forcePasswordChange"] label',
    },
    TAGMAP: {
        CREATE_BUTTON: 'gtx-button[data-action=create] button',
    },
} as const;

const CLASS_ACTIVE = /active/;
const CLASS_GRANTED = /granted/;

test.describe('Content Repositories Module', () => {

    const IMPORTER = new EntityImporter({
        logImports: false,
    });

    let testCr: ContentRepository;
    let master: Locator;

    test.beforeAll(async ({ request }) => {
        IMPORTER.setApiContext(request);
        await IMPORTER.bootstrapSuite(TestSize.MINIMAL);
    });

    test.beforeEach(async ({ page, request, context }) => {
        await context.clearCookies();
        IMPORTER.setApiContext(request);
        await IMPORTER.clearClient();

        // Clean and setup test data
        await IMPORTER.cleanupTest();
        await IMPORTER.syncPackages(TestSize.MINIMAL);
        await IMPORTER.setupTest(TestSize.MINIMAL);

        testCr = IMPORTER.get(CONTENT_REPOSITORY_MESH);

        await navigateToApp(page);
        await loginWithForm(page, AUTH.admin);

        await navigateToModule(page, 'content-repositories');

        master = page.locator('gtx-content-repository-master');
        await expect(master).toBeVisible();
    });

    test('should have content repositories listed', async () => {
        const rows = master.locator('gtx-table .grid-row.data-row');
        await expect(rows).toHaveCount(1);
    });

    test('should open the details on click', async ({ page }) => {
        const row = await findTableRowById(master, testCr.id);
        await clickTableRow(row);
        await expect(row).toHaveClass(CLASS_ACTIVE);

        const editor = page.locator(SELECTORS.EDITOR);
        await expect(editor).toBeVisible();
    });

    test('should be possible to select the management tab', async ({ page }) => {
        const row = await findTableRowById(master, testCr.id);
        await clickTableRow(row);

        const tabs = page.locator(`${SELECTORS.EDITOR} ${SELECTORS.TABS.CONTAINER}`);
        await selectTab(tabs, 'management');

        const management = tabs.locator(SELECTORS.TABS.MANAGEMENT);
        await expect(management).toBeVisible();
    });

    test('should be able to add tagmap entry', async ({ page }) => {
        const row = await findTableRowById(master, testCr.id);
        await clickTableRow(row);

        const tabs = page.locator(`${SELECTORS.EDITOR} ${SELECTORS.TABS.CONTAINER}`);
        await selectTab(tabs, 'tagmap');

        const tagMap = tabs.locator(SELECTORS.TABS.TAGMAP);
        await expect(tagMap).toBeVisible();

        const createButton = tagMap.locator(SELECTORS.TAGMAP.CREATE_BUTTON);
        await expect(createButton).toBeEnabled();
    });

    // The node kept returning the ID of the deleted ContentRepository, because it was not removed from the cache.
    test('should remove the ContentRepository from assigned nodes when it is deleted', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-20582',
        }],
    }, async ({ page }) => {
        const node: Node = IMPORTER.get(NODE_MINIMAL);

        await test.step('Assign the ContentRepository via REST', async () => {
            await IMPORTER.client.node.update(node.id, {
                node: {
                    contentRepositoryId: testCr.id,
                },
            }).send();

            // Loading the node also makes sure that it is cached in the CMS
            const loaded = (await IMPORTER.client.node.get(node.id).send()).node;
            expect(loaded.contentRepositoryId).toBe(testCr.id);
        });

        await test.step('Delete the ContentRepository', async () => {
            const row = await findTableRowById(master, testCr.id);
            await findTableAction(row, 'delete').click();

            const deleteReq = waitForResponseFrom(page, 'DELETE', `/rest/contentrepositories/${testCr.id}`);
            await clickModalAction(page.locator('gtx-confirm-delete-modal'), 'confirm');
            await deleteReq;
        });

        await test.step('The node should not have a ContentRepository anymore', async () => {
            const loaded = (await IMPORTER.client.node.get(node.id).send()).node;
            expect(loaded.contentRepositoryId).toBe(0);
        });
    });

    test.describe('Mesh Management', () => {
        test.skip(() => !isVariant(Variant.ENTERPRISE), 'Requires Enterpise features');

        let management: Locator;
        let managementContent: Locator;

        test.beforeEach(async ({ page }) => {
            const row = await findTableRowById(master, testCr.id);

            // Repair the CR to have everything properly setup
            const repairReq = waitForResponseFrom(page, 'PUT', `/rest/contentrepositories/${testCr.id}/structure/repair`);
            await findTableAction(row, 'structureRepair').click();
            await repairReq;

            await clickTableRow(row);

            const tabs = page.locator(`${SELECTORS.EDITOR} ${SELECTORS.TABS.CONTAINER}`);
            await selectTab(tabs, 'management');

            management = tabs.locator(SELECTORS.TABS.MANAGEMENT);
            await expect(management).toBeVisible();
            managementContent = management.locator('.management-content');
        });

        test('should be possible to login via manual credentials and to logout again', async ({ page }) => {
            await expect(managementContent).toBeHidden();

            await loginWithForm(management.locator('.login-form'), MESH_LOGIN);
            await expect(managementContent).toBeVisible();

            await logoutMeshManagement(page);
            await expect(managementContent).toBeHidden();
        });

        test('should be possible to login via CR credentials and to logout again', async ({ page }) => {
            await expect(managementContent).toBeHidden();

            await loginWithCR(page);
            await expect(managementContent).toBeVisible();

            await logoutMeshManagement(page);
            await expect(managementContent).toBeHidden();
        });

        test.describe('Login Gate forces new password', () => {
            const TEMPORARY_NEW_PASSWORD = 'admin-test';

            // Cleanup of the admin-user in case the test broke somehow which would leave us
            // with a broken user and break all other tests which need the user for login.
            test.afterEach(async () => {
                let loggedIn = false;

                try {
                    // Check if we can login with regular login data
                    const res: any = await IMPORTER.client.contentRepository.proxyLogin(testCr.id).send();

                    // If we need a pw-reset, then we do it with a manual login which sets the new PW
                    if (res?.i18nKey === 'auth_login_password_change_required') {
                        await IMPORTER.client.executeMappedJsonRequest(RequestMethod.POST, `/contentrepositories/${testCr.id}/proxy/api/v2/auth/login`, {
                            ...MESH_LOGIN,
                            newPassword: TEMPORARY_NEW_PASSWORD,
                        }).send();
                        loggedIn = true;
                    }

                    // For some reason, sometimes errornous responses are not thrown as actual errors.
                    // Since we can't login with the default login data, then that means we have to reset the PW now.
                    if (!res.token) {
                        throw new GCMSRestClientRequestError('Invalid response for proxy-login', null, 400, '', res);
                    }

                    return;
                } catch (err) {
                    if (!loggedIn) {
                        // Login with the temp password
                        await IMPORTER.client.executeMappedJsonRequest(
                            RequestMethod.POST,
                            `/contentrepositories/${testCr.id}/proxy/api/v2/auth/login`,
                            MESH_LOGIN,
                        ).send();
                    }

                    // Get our user so we can update it
                    const me = await IMPORTER.client.executeMappedJsonRequest(RequestMethod.GET, `/contentrepositories/${testCr.id}/proxy/api/v2/auth/me`).send();
                    // Reset the password to the original
                    await IMPORTER.client.executeMappedJsonRequest(RequestMethod.POST, `/contentrepositories/${testCr.id}/proxy/api/v2/users/${me.uuid}`, {
                        password: MESH_LOGIN.password,
                    }).send();
                }
            });

            test('should force a new password, apply a new one, and reset it manually to the original one', async ({ page }) => {
                let userRow: Locator;

                await test.step('Login and force PW reset', async () => {
                    const usersLoad = waitForResponseFrom(page, 'GET', '/rest/contentrepositories/*/proxy/api/v2/users');

                    await loginWithCR(page, true);
                    await selectTab(page, 'users');
                    await usersLoad;

                    // Edit user and force password change
                    userRow = await findTableRowByText(managementContent, MESH_LOGIN.username);
                    await findTableAction(userRow, 'edit').click();

                    const userModal = page.locator('gtx-mesh-user-modal');
                    await userModal.locator(SELECTORS.FORM.FORCE_PASSWORD).click();
                    await clickModalAction(userModal, 'confirm');

                    await logoutMeshManagement(page);
                });

                await test.step('Login with CR data should require password-reset', async () => {
                    // Login with CR should not be possible
                    await loginWithCR(page, false);
                    await expect(managementContent).toBeHidden();
                });

                await test.step('Login with additional new password', async () => {
                    // Fill in the new password and submit the login again
                    const loginForm = management.locator('.login-form');
                    const newPassword = loginForm.locator(SELECTORS.LOGIN_FORM.NEW_PASSWORD);

                    await loginForm.locator(SELECTORS.LOGIN_FORM.USERNAME).fill(MESH_LOGIN.username);
                    await loginForm.locator(SELECTORS.LOGIN_FORM.PASSWORD).fill(MESH_LOGIN.password);
                    await newPassword.fill(TEMPORARY_NEW_PASSWORD);

                    const pwResetLoginReq = waitForResponseFrom(page, 'POST', '/rest/contentrepositories/*/proxy/api/v2/auth/login');
                    await loginForm.locator(SELECTORS.LOGIN_FORM.SUBMIT).click();
                    await pwResetLoginReq;

                    await expect(managementContent).toBeVisible();
                });

                await test.step('Reset the password to the original by editing own user', async () => {
                    // Reset password to original
                    await selectTab(page, 'users');
                    await findTableAction(userRow, 'edit').click();

                    const userModal = page.locator('gtx-mesh-user-modal');
                    await userModal.locator(SELECTORS.FORM.PASSWORD_CHECKBOX).click();
                    await userModal.locator(SELECTORS.FORM.PASSWORD_INPUTS).first().fill(MESH_LOGIN.password);
                    await userModal.locator(SELECTORS.FORM.PASSWORD_INPUTS).last().fill(MESH_LOGIN.password);

                    const updateReq = waitForResponseFrom(page, 'POST', '/rest/contentrepositories/*/proxy/api/v2/users/*');
                    await clickModalAction(userModal, 'confirm');
                    const resetRes = await updateReq;
                    const resetReqData: UserUpdateRequest = resetRes.request().postDataJSON();
                    expect(resetReqData.password).toEqual(MESH_LOGIN.password);
                });

                await test.step('Login with CR data should work again', async () => {
                    // Logout and verify CR login works again
                    await logoutMeshManagement(page);
                    await loginWithCR(page);
                    await expect(managementContent).toBeVisible();
                });
            });
        });

        test.describe('Projects', () => {
            test.slow();

            test.beforeEach(async ({ page }) => {
                await IMPORTER.importData([SCHEDULE_PUBLISHER]);
                await IMPORTER.executeSchedule(SCHEDULE_PUBLISHER);
                await loginWithCR(page);
            });

            test('should be possible to create a new project', async ({ page }) => {
                const NEW_PROJECT_NAME = 'New Project';

                await selectTab(page, 'projects');

                await findEntityTableActionButton(managementContent, 'create').click();

                await test.step('Create a new Project', async () => {
                    const createModal = page.locator(SELECTORS.PROJECT.MODAL);

                    await createModal.locator(SELECTORS.PROJECT.NAME_INPUT)
                        .fill(NEW_PROJECT_NAME);

                    await createModal.locator(SELECTORS.PROJECT.SCHEMA_PICKER)
                        .click();

                    const schemaSelectModal = page.locator(SELECTORS.PROJECT.SCHEMA_MODAL);
                    const schemaRow = await findTableRowByText(schemaSelectModal, 'example_folder', true);
                    await selectTableRow(schemaRow);
                    await clickModalAction(schemaSelectModal, 'confirm');

                    await clickModalAction(createModal, 'confirm');
                });

                await test.step('Delete the newly created Project', async () => {
                    const projectRow = await findTableRowByText(managementContent, NEW_PROJECT_NAME);
                    await expect(projectRow).toBeVisible();

                    await findTableAction(projectRow, 'delete').click();

                    await clickModalAction(page.locator('gtx-confirm-delete-modal'), 'confirm');
                });
            });
        });

        test.describe('Role Permissions', () => {
            test.slow();

            test.beforeEach(async ({ page }) => {
                await IMPORTER.importData([SCHEDULE_PUBLISHER]);
                await IMPORTER.executeSchedule(SCHEDULE_PUBLISHER, 3);
                await loginWithCR(page);
            });

            test('should be possible to read and modify role permissions on projects', async ({ page }) => {
                await selectTab(page, 'roles');

                const anonymousRow = await findTableRowByText(page, 'anonymous');
                await findTableAction(anonymousRow, 'managePermissions').click();

                const permModal = page.locator('gtx-mesh-role-permissions-modal');
                let nodesRow: Locator;

                await test.step('Navigate to the target node in the trable', async () => {
                    // Navigate through project structure
                    const projectsRow = findTrableRowById(permModal, '_projects');
                    await expandTrableRow(projectsRow);

                    const exampleRow = findTrableRowByText(permModal, IMPORTER.get(NODE_MINIMAL).name);
                    const projectId = await exampleRow.evaluate((el) => {
                        return el.getAttribute('data-id');
                    });
                    await expandTrableRow(exampleRow);

                    nodesRow = findTrableRowById(permModal, `_project_${projectId}_nodes`);
                    // Verify initial state
                    await expect(nodesRow.locator('.permission-icon[data-id="readPublished"]')).not.toHaveClass(CLASS_GRANTED);
                    await expandTrableRow(nodesRow);
                });

                await test.step('Edit permissions for the project nodes', async () => {
                    await findTableAction(nodesRow, 'edit').click();
                    const editModal = page.locator('gtx-mesh-role-permissions-edit-modal');
                    await editModal.locator('gtx-checkbox[formcontrolname="readPublished"] label').click();

                    const permSetRequest = waitForResponseFrom(
                        page,
                        'POST',
                        `/rest/contentrepositories/*/proxy/api/v2/roles/*/permissions/${IMPORTER.get(NODE_MINIMAL).name}/nodes`,
                    );
                    await clickModalAction(editModal, 'confirm');
                    await permSetRequest;
                    // Verify permission was set
                    await expect(nodesRow.locator('.permission-icon[data-id="readPublished"]')).toHaveClass(CLASS_GRANTED);
                });

                await test.step('Apply permissions recursively to child nodes', async () => {
                    // Apply permissions recursively
                    const recursiveSetReq = waitForResponseFrom(
                        page,
                        'POST',
                        `/rest/contentrepositories/*/proxy/api/v2/roles/*/permissions/${IMPORTER.get(NODE_MINIMAL).name}/nodes`,
                    );
                    await findTableAction(nodesRow, 'applyRecursive').click();
                    await clickModalAction(page.locator('gtx-modal-dialog'), 'confirm');
                    await recursiveSetReq;

                    // The expanded/visible nodes will be reloaded via graphql
                    await waitForResponseFrom(page, 'POST', '/rest/contentrepositories/*/proxy/api/v2/*/graphql');

                    // Verify permissions have been set/reloaded
                    const folderARow = findTrableRowByText(permModal, IMPORTER.get(FOLDER_A).name);
                    const folderBRow = findTrableRowByText(permModal, IMPORTER.get(FOLDER_B).name);
                    await expect(folderARow.locator('.permission-icon[data-id="readPublished"]')).toHaveClass(CLASS_GRANTED);
                    await expect(folderBRow.locator('.permission-icon[data-id="readPublished"]')).toHaveClass(CLASS_GRANTED);
                });

                // Close modal
                await clickModalAction(permModal, 'cancel');
            });
        });
    });
});
