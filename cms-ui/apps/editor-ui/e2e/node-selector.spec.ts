import { cloneWithSymbols } from '@gentics/common';
import { AccessControlledType, GcmsPermission } from '@gentics/cms-models';
import {
    EntityImporter,
    GroupImportData,
    IMPORT_ID,
    IMPORT_TYPE,
    IMPORT_TYPE_GROUP,
    IMPORT_TYPE_USER,
    loginWithForm,
    navigateToApp,
    NODE_MINIMAL,
    NodeImportData,
    openContext,
    TestSize,
    UserImportData,
} from '@gentics/e2e-utils';
import { expect, Locator, Page, test } from '@playwright/test';

test.describe('Node Selector', () => {

    const IMPORTER = new EntityImporter();
    const NAMESPACE = 'nodeselector';

    /** The filter is only displayed when there are more nodes than this. */
    const FILTER_THRESHOLD = 10;

    const TEST_GROUP_BASE: GroupImportData = {
        [IMPORT_TYPE]: IMPORT_TYPE_GROUP,
        [IMPORT_ID]: `group_${NAMESPACE}_editor`,

        description: 'Node Selector: Editor',
        name: `group_${NAMESPACE}_editor`,
        permissions: [],
    };

    const TEST_USER: UserImportData = {
        [IMPORT_TYPE]: IMPORT_TYPE_USER,
        [IMPORT_ID]: `user_${NAMESPACE}_editor`,

        group: TEST_GROUP_BASE,

        email: 'something@example.com',
        firstName: 'NodeSelector',
        lastName: 'Editor',
        login: `${NAMESPACE}_editor`,
        password: 'nodetest',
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
    });

    function createNodeData(index: number): NodeImportData {
        const id = `${NAMESPACE}-${`${index}`.padStart(2, '0')}`;
        const data = cloneWithSymbols(NODE_MINIMAL);

        data[IMPORT_ID] = id;
        data.node.name = id;
        data.node.host = `${id}.localhost`;
        data.description = id;
        data.templates = [];

        return data;
    }

    /**
     * Creates the nodes and opens the UI with a user which can see exactly these nodes,
     * so that other nodes in the CMS do not influence the amount of displayed nodes.
     */
    async function setupWithNodes(page: Page, count: number): Promise<NodeImportData[]> {
        const nodes = Array.from({ length: count }, (_, index) => createNodeData(index + 1));

        await test.step(`Create ${count} Nodes`, async () => {
            await IMPORTER.importData(nodes, TestSize.MINIMAL);
        });

        await test.step('Test User Setup', async () => {
            const group = cloneWithSymbols(TEST_GROUP_BASE);
            group.permissions = nodes.map((node) => ({
                type: AccessControlledType.NODE,
                instanceId: `${IMPORTER.get(node).folderId}`,
                subObjects: true,
                perms: [
                    { type: GcmsPermission.READ, value: true },
                    { type: GcmsPermission.READ_ITEMS, value: true },
                ],
            }));

            await IMPORTER.importData([group, TEST_USER]);
        });

        await test.step('Open Editor-UI', async () => {
            await navigateToApp(page);
            await loginWithForm(page, TEST_USER);
            await expect(page.locator('folder-contents > .title .title-name')).toHaveText(/\S/);
        });

        await test.step('Reload with the language of the user', async () => {
            // The login may switch the UI language, which changes the label of the filter and therefore
            // refreshes it. This would hide that the filter doesn't get displayed on its own (SUP-20522).
            // After a reload, the language is already known from the start.
            await page.reload();
            await expect(page.locator('folder-contents > .title .title-name')).toHaveText(/\S/);
        });

        return nodes;
    }

    function openNodeSelector(page: Page): Promise<Locator> {
        return openContext(page.locator('folder-contents node-selector > gtx-dropdown-list'));
    }

    test('should be possible to filter the nodes when there are more than the threshold', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-20522',
        }],
    }, async ({ page }) => {
        const nodes = await setupWithNodes(page, FILTER_THRESHOLD + 1);
        const target = nodes[nodes.length - 1];

        let selector = await openNodeSelector(page);
        let items = selector.locator('.node-selector-list gtx-dropdown-item');
        let filter = selector.locator('.node-selector-list .filter-input input');

        await expect(items).toHaveCount(nodes.length);
        await expect(filter).toBeVisible();

        await test.step('Filter and select a Node', async () => {
            await filter.fill(target.node.name);
            await expect(items.filter({ visible: true })).toHaveCount(1);

            await items.filter({ visible: true }).click();
            await expect(page.locator('folder-contents > .title .title-name')).toHaveText(target.node.name);
        });

        await test.step('Filter is reset when opened again', async () => {
            selector = await openNodeSelector(page);
            items = selector.locator('.node-selector-list gtx-dropdown-item');
            filter = selector.locator('.node-selector-list .filter-input input');

            await expect(filter).toHaveValue('');
            await expect(items.filter({ visible: true })).toHaveCount(nodes.length);
        });
    });

    test('should not display the filter when the threshold is not exceeded', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-20522',
        }],
    }, async ({ page }) => {
        const nodes = await setupWithNodes(page, FILTER_THRESHOLD);

        const selector = await openNodeSelector(page);

        await expect(selector.locator('.node-selector-list gtx-dropdown-item')).toHaveCount(nodes.length);
        // The filter is displayed with a delay, therefore make sure that it really doesn't appear.
        await page.waitForTimeout(500);
        await expect(selector.locator('.node-selector-list .filter-input')).not.toBeAttached();
    });
});
