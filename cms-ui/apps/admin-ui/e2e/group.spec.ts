import { AccessControlledType, GcmsPermission, GroupResponse } from '@gentics/cms-models';
import {
    clickModalAction,
    clickTableRow,
    dismissNotifications,
    EntityImporter,
    expandTrableRow,
    findTableAction,
    findTableRowById,
    findTrableRowById,
    findTrableRowByText,
    GroupImportData,
    IMPORT_ID,
    IMPORT_TYPE,
    IMPORT_TYPE_GROUP,
    loginWithForm,
    navigateToApp,
    NODE_MINIMAL,
    selectTab,
    selectTableRow,
    TestSize,
    waitForResponseFrom,
} from '@gentics/e2e-utils';
import { expect, Locator, Page, test } from '@playwright/test';
import { AUTH } from './common';
import {
    editRowPermissions,
    expectOnlySuccessNotification,
    expectRowPermissions,
    groupTypePermissionNotificationId,
    groupTypePermissionPath,
    navigateToModule,
} from './helpers';

const NODE_SUPER_GROUP_ID = 2;
const NODE_SUB_SUPER_GROUP_NAME = 'Node Sub Super Group';

test.describe('Group Module', () => {

    const IMPORTER = new EntityImporter();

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

    test.beforeEach(async ({ page, request, context }) => {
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

        await navigateToApp(page);
        await loginWithForm(page, AUTH.admin);
    });

    test.describe('Subgroup', () => {
        test('should set the new subgroup of "Node Super Admin" up and make sure it is assignable, and the supergroup is not', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-19628',
            }],
        }, async ({ page }) => {
            const master = await navigateToModule(page, 'groups');
            const masterTable = master.locator('gtx-group-table');
            const editor = page.locator('gtx-group-detail');
            let subGroupId: number = null;

            await test.step('Navigate to the default Node Super Group editor', async () => {
                const row = await findTableRowById(masterTable, NODE_SUPER_GROUP_ID);
                await clickTableRow(row);

                await expect(editor).toBeVisible();
            });

            const tabs = editor.locator('.gtx-entity-detail > gtx-tabs');

            await test.step('Node Super Admin group should not allow manipulating users', async () => {
                const usersTab = await selectTab(tabs, 'groupUsers');
                const usersTable = usersTab.locator('gtx-user-table');

                await expect(usersTable.locator('.entity-table-actions-bar [data-action="create"]')).toBeHidden();
                await expect(usersTable.locator('.entity-table-actions-bar [data-action="assign-to-groups"]')).toBeHidden();
            });

            await test.step('Node Super Admin group should allow creating a subgroup', async () => {
                const subGroupsTab = await selectTab(tabs, 'subgroups');
                const groupsTable = subGroupsTab.locator('gtx-group-table');

                const createSubGroupButton = groupsTable.locator('.entity-table-actions-bar [data-action="create-subgroup"]');
                await createSubGroupButton.waitFor();
                await expect(createSubGroupButton).toBeVisible();
                await createSubGroupButton.click();

                // Create the sub-group, wait for the response, and save the ID of the new group for later
                const createGroupModal = page.locator('gtx-create-group-modal');
                await createGroupModal.locator('.modal-content gtx-input[formcontrolname="name"] input').fill(NODE_SUB_SUPER_GROUP_NAME);
                const createReq = waitForResponseFrom(page, 'PUT', `/rest/group/${NODE_SUPER_GROUP_ID}/groups`);
                await clickModalAction(createGroupModal, 'confirm');
                const createRes = await createReq;
                const resBody: GroupResponse = await createRes.json();
                subGroupId = resBody.group.id;

                // The new group should be added to the table correctly
                const newGroupRow = await findTableRowById(groupsTable, subGroupId);
                await expect(newGroupRow).toBeVisible();

                // Close the editor
                await subGroupsTab.locator('gtx-entity-detail-header [data-action="cancel"]').click();
            });

            await test.step('Node Sub Super Admin group should allow manipulating users', async () => {
                const subGroupRow = await findTableRowById(masterTable, subGroupId);
                await clickTableRow(subGroupRow);

                await expect(editor).toBeVisible();

                const usersTab = await selectTab(tabs, 'groupUsers');
                const usersTable = usersTab.locator('gtx-user-table');

                await expect(usersTable.locator('.entity-table-actions-bar [data-action="create"]')).toBeVisible();
                await expect(usersTable.locator('.entity-table-actions-bar [data-action="assign-users"]')).toBeVisible();
            });
        });
    });

    test.describe('Move', () => {
        const MOVE_GROUP_ONE: GroupImportData = {
            [IMPORT_TYPE]: IMPORT_TYPE_GROUP,
            [IMPORT_ID]: 'group_move_one',

            name: 'group_move_one',
            description: 'Groups: Move Source One',
            permissions: [],
        };

        const MOVE_GROUP_TWO: GroupImportData = {
            [IMPORT_TYPE]: IMPORT_TYPE_GROUP,
            [IMPORT_ID]: 'group_move_two',

            name: 'group_move_two',
            description: 'Groups: Move Source Two',
            permissions: [],
        };

        const MOVE_TARGET_GROUP: GroupImportData = {
            [IMPORT_TYPE]: IMPORT_TYPE_GROUP,
            [IMPORT_ID]: 'group_move_target',

            name: 'group_move_target',
            description: 'Groups: Move Target',
            permissions: [],
        };

        let groupOneId: number;
        let groupTwoId: number;
        let targetGroupId: number;

        test.beforeEach(async () => {
            await IMPORTER.importData([MOVE_GROUP_ONE, MOVE_GROUP_TWO, MOVE_TARGET_GROUP]);
            groupOneId = IMPORTER.get(MOVE_GROUP_ONE).id;
            groupTwoId = IMPORTER.get(MOVE_GROUP_TWO).id;
            targetGroupId = IMPORTER.get(MOVE_TARGET_GROUP).id;
        });

        async function getSubGroupIds(groupId: number): Promise<number[]> {
            const res = await IMPORTER.client.group.subGroups(groupId).send();
            return (res.items || []).map((group) => group.id);
        }

        async function pickTargetAndMove(page: Page, movedIds: number[]): Promise<void> {
            const modal = page.locator('gtx-move-groups-modal');
            await expect(modal).toBeVisible();

            const targetRow = await findTableRowById(modal.locator('gtx-group-table'), targetGroupId);
            await clickTableRow(targetRow);

            // The moved group has to be the subgroup in the request, the target the (new) parent
            const moveRequests = movedIds.map((id) => waitForResponseFrom(page, 'PUT', `/rest/group/${targetGroupId}/groups/${id}`));
            await modal.locator('.modal-footer gtx-button[type="primary"] button').click();
            await Promise.all(moveRequests);

            await expect(modal).toBeHidden();
        }

        test('should move a single group into the selected target group', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20588',
            }],
        }, async ({ page }) => {
            const master = await navigateToModule(page, 'groups');
            const masterTable = master.locator('gtx-group-table');

            await test.step('Move the group via the row action', async () => {
                const row = await findTableRowById(masterTable, groupOneId);
                await findTableAction(row, 'move').click();
                await pickTargetAndMove(page, [groupOneId]);
            });

            await test.step('The moved group is a subgroup of the target, not vice versa', async () => {
                expect(await getSubGroupIds(targetGroupId)).toContain(groupOneId);
                expect(await getSubGroupIds(groupOneId)).not.toContain(targetGroupId);
            });
        });

        test('should move multiple selected groups into the selected target group', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20588',
            }],
        }, async ({ page }) => {
            const master = await navigateToModule(page, 'groups');
            const masterTable = master.locator('gtx-group-table');

            await test.step('Move the groups via the bulk action', async () => {
                await selectTableRow(await findTableRowById(masterTable, groupOneId));
                await selectTableRow(await findTableRowById(masterTable, groupTwoId));
                await findTableAction(masterTable.locator('.header-row'), 'moveGroups').click();
                await pickTargetAndMove(page, [groupOneId, groupTwoId]);
            });

            await test.step('The moved groups are subgroups of the target, not vice versa', async () => {
                const targetSubGroups = await getSubGroupIds(targetGroupId);
                expect(targetSubGroups).toContain(groupOneId);
                expect(targetSubGroups).toContain(groupTwoId);
                expect(await getSubGroupIds(groupOneId)).not.toContain(targetGroupId);
                expect(await getSubGroupIds(groupTwoId)).not.toContain(targetGroupId);
            });
        });
    });

    test.describe('Permissions', () => {
        const TEST_GROUP: GroupImportData = {
            [IMPORT_TYPE]: IMPORT_TYPE_GROUP,
            [IMPORT_ID]: 'group_permissions_target',

            name: 'group_permissions_target',
            description: 'Groups: Permissions Target',
            permissions: [],
        };

        /** Column which contains the name of the element in the permissions trable */
        const NAME_COLUMN = 'label';

        let groupId: number;

        test.beforeEach(async () => {
            await IMPORTER.importData([TEST_GROUP]);
            groupId = IMPORTER.get(TEST_GROUP).id;
        });

        async function openGroupEditor(page: Page): Promise<Locator> {
            const master = await navigateToModule(page, 'groups');
            const row = await findTableRowById(master.locator('gtx-group-table'), groupId);
            await clickTableRow(row);

            const editor = page.locator('gtx-group-detail');
            await expect(editor).toBeVisible();

            return editor;
        }

        async function openPermissionsTab(editor: Locator, tabId: string): Promise<Locator> {
            const tab = await selectTab(editor.locator('.gtx-entity-detail > gtx-tabs'), tabId);
            const trable = tab.locator('gtx-permissions-trable');
            await expect(trable).toBeVisible();

            return trable;
        }

        async function openAdminPermissions(page: Page): Promise<Locator> {
            const editor = await openGroupEditor(page);
            return openPermissionsTab(editor, 'admin-permissions');
        }

        async function getTypePermissions(type: AccessControlledType): Promise<Partial<Record<GcmsPermission, boolean>>> {
            const res = await IMPORTER.client.group.getPermission(groupId, type).send();
            return res.perms.reduce((acc, perm) => {
                acc[perm.type] = perm.value;
                return acc;
            }, {});
        }

        test('should add and remove administrative permissions', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20288',
            }],
        }, async ({ page }) => {
            const trable = await openAdminPermissions(page);
            const row = findTrableRowById(trable, AccessControlledType.INBOX);

            await test.step('Initial permissions are not granted', async () => {
                await expectRowPermissions(row, {
                    [GcmsPermission.READ]: false,
                    [GcmsPermission.SET_PERMISSION]: false,
                });
            });

            await test.step('Add permissions', async () => {
                await editRowPermissions(page, row, NAME_COLUMN, {
                    perms: {
                        [GcmsPermission.READ]: true,
                        [GcmsPermission.SET_PERMISSION]: true,
                    },
                }, groupTypePermissionPath(groupId, AccessControlledType.INBOX));

                await expectOnlySuccessNotification(page, groupTypePermissionNotificationId(groupId));
                await expectRowPermissions(row, {
                    [GcmsPermission.READ]: true,
                    [GcmsPermission.SET_PERMISSION]: true,
                });
                expect(await getTypePermissions(AccessControlledType.INBOX)).toMatchObject({
                    [GcmsPermission.READ]: true,
                    [GcmsPermission.SET_PERMISSION]: true,
                });
            });

            await dismissNotifications(page);

            await test.step('Remove permissions', async () => {
                await editRowPermissions(page, row, NAME_COLUMN, {
                    perms: {
                        [GcmsPermission.SET_PERMISSION]: false,
                    },
                }, groupTypePermissionPath(groupId, AccessControlledType.INBOX));

                await expectOnlySuccessNotification(page, groupTypePermissionNotificationId(groupId));
                await expectRowPermissions(row, {
                    [GcmsPermission.READ]: true,
                    [GcmsPermission.SET_PERMISSION]: false,
                });
                expect(await getTypePermissions(AccessControlledType.INBOX)).toMatchObject({
                    [GcmsPermission.READ]: true,
                    [GcmsPermission.SET_PERMISSION]: false,
                });
            });
        });

        test('should reload the expanded row and its children when applying permissions to sub-objects', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-20288',
            }],
        }, async ({ page }) => {
            const trable = await openAdminPermissions(page);
            const adminRow = findTrableRowById(trable, AccessControlledType.ADMIN);
            const childRows = [
                findTrableRowById(trable, AccessControlledType.USER_ADMIN),
                findTrableRowById(trable, AccessControlledType.GROUP_ADMIN),
                findTrableRowById(trable, AccessControlledType.CONTENT_ADMIN),
            ];

            await test.step('Expand the administration row', async () => {
                await expandTrableRow(adminRow);
                await expect(adminRow).toContainClass('expanded');

                for (const child of childRows) {
                    await expect(child).toBeVisible();
                    await expectRowPermissions(child, {
                        [GcmsPermission.READ]: false,
                        [GcmsPermission.SET_PERMISSION]: false,
                    });
                }
            });

            await test.step('Add permissions to the row and sub-objects', async () => {
                await editRowPermissions(page, adminRow, NAME_COLUMN, {
                    subObjects: true,
                    perms: {
                        [GcmsPermission.READ]: true,
                        [GcmsPermission.SET_PERMISSION]: true,
                    },
                }, groupTypePermissionPath(groupId, AccessControlledType.ADMIN));

                await expectOnlySuccessNotification(page, groupTypePermissionNotificationId(groupId));

                // Row has to stay expanded, and the children have to be reloaded as well
                await expect(adminRow).toContainClass('expanded');
                await expectRowPermissions(adminRow, {
                    [GcmsPermission.READ]: true,
                    [GcmsPermission.SET_PERMISSION]: true,
                });
                for (const child of childRows) {
                    await expect(child).toBeVisible();
                    await expectRowPermissions(child, {
                        [GcmsPermission.READ]: true,
                        [GcmsPermission.SET_PERMISSION]: true,
                    });
                }
            });

            await dismissNotifications(page);

            await test.step('Remove permissions from the row and sub-objects', async () => {
                await editRowPermissions(page, adminRow, NAME_COLUMN, {
                    subObjects: true,
                    perms: {
                        [GcmsPermission.SET_PERMISSION]: false,
                    },
                }, groupTypePermissionPath(groupId, AccessControlledType.ADMIN));

                await expectOnlySuccessNotification(page, groupTypePermissionNotificationId(groupId));

                await expect(adminRow).toContainClass('expanded');
                await expectRowPermissions(adminRow, {
                    [GcmsPermission.READ]: true,
                    [GcmsPermission.SET_PERMISSION]: false,
                });
                for (const child of childRows) {
                    await expect(child).toBeVisible();
                    await expectRowPermissions(child, {
                        [GcmsPermission.READ]: true,
                        [GcmsPermission.SET_PERMISSION]: false,
                    });
                }
            });
        });

        test('should display the content row without children in the admin permissions, and keep the content permissions', {
            annotation: [{
                type: 'ticket',
                description: 'SUP-19752',
            }],
        }, async ({ page }) => {
            const editor = await openGroupEditor(page);

            await test.step('Admin permissions contain the content row without children', async () => {
                const trable = await openPermissionsTab(editor, 'admin-permissions');
                const contentRow = findTrableRowById(trable, AccessControlledType.CONTENT);

                await expect(contentRow).toBeVisible();
                await expect(contentRow).not.toContainClass('has-children');
                await expect(contentRow).not.toContainClass('expandable');
                await expect(contentRow.locator('.row-expansion icon')).toHaveCount(0);

                // Attempting to expand the row must not do anything
                await expandTrableRow(contentRow);
                await expect(contentRow).not.toContainClass('expanded');
                await expect(trable.locator('gtx-trable .data-row.row-level-1')).toHaveCount(0);
            });

            await test.step('Content permissions are still displayed', async () => {
                const trable = await openPermissionsTab(editor, 'content-permissions');
                const nodeRow = findTrableRowByText(trable, IMPORTER.get(NODE_MINIMAL).name);

                await expect(nodeRow).toBeVisible();
                await expect(nodeRow).toContainClass('expandable');
            });
        });
    });
});
