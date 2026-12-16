import { AccessControlledType, GcmsPermission, NodeFeature, Variant } from '@gentics/cms-models';
import { cloneWithSymbols } from '@gentics/common';
import {
    clickButton,
    EntityImporter,
    FILE_ONE,
    FIXTURE_FILE_TXT1,
    FIXTURE_IMAGE_JPEG1,
    FOLDER_A,
    FOLDER_B,
    FolderImportData,
    FORM_ONE,
    GroupImportData,
    IMAGE_ONE,
    IMPORT_ID,
    IMPORT_TYPE,
    IMPORT_TYPE_GROUP,
    IMPORT_TYPE_USER,
    isVariant,
    ITEM_TYPE_FILE,
    ITEM_TYPE_FOLDER,
    ITEM_TYPE_FORM,
    ITEM_TYPE_IMAGE,
    ITEM_TYPE_PAGE,
    ItemType,
    loginWithForm,
    navigateToApp,
    NODE_MINIMAL,
    openSidebar,
    PAGE_ONE,
    selectTab,
    TestSize,
    UserImportData,
    waitForResponseFrom,
} from '@gentics/e2e-utils';
import { expect, Locator, Page, test } from '@playwright/test';
import { findImage, findItem, findList, navigateToFolder, selectNode } from './helpers';

/** The parts of an item which are needed to identify it in the favourites. */
interface FavouriteItem {
    type: ItemType;
    id: number;
    name: string;
}

test.describe('Favourites', {
    annotation: [{
        type: 'ticket',
        description: 'SUP-20498',
    }],
}, () => {

    const IMPORTER = new EntityImporter();
    const NAMESPACE = 'favourites';

    const FORM_TYPE_GENERIC = 'generic';

    /** Nested folder, to have an item with more than one breadcrumb entry. */
    const FOLDER_NESTED: FolderImportData = {
        [IMPORT_TYPE]: ITEM_TYPE_FOLDER,
        [IMPORT_ID]: `folder_${NAMESPACE}_nested`,

        nodeId: NODE_MINIMAL[IMPORT_ID],
        motherId: FOLDER_A[IMPORT_ID],

        name: 'Nested Folder',
        description: 'Folder in a Folder',
        publishDir: 'nested-folder',
    };

    const TEST_GROUP_BASE: GroupImportData = {
        [IMPORT_TYPE]: IMPORT_TYPE_GROUP,
        [IMPORT_ID]: `group_${NAMESPACE}_editor`,

        description: 'Favourites: Editor',
        name: `group_${NAMESPACE}_editor`,
        permissions: [],
    };

    const TEST_USER: UserImportData = {
        [IMPORT_TYPE]: IMPORT_TYPE_USER,
        [IMPORT_ID]: `user_${NAMESPACE}_editor`,

        group: TEST_GROUP_BASE,

        email: 'something@example.com',
        firstName: 'Favourites',
        lastName: 'Editor',
        login: `${NAMESPACE}_editor`,
        password: 'test',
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

        await test.step('Test User Setup', async () => {
            const TEST_GROUP = cloneWithSymbols(TEST_GROUP_BASE);
            TEST_GROUP.permissions = [
                {
                    type: AccessControlledType.NODE,
                    instanceId: `${IMPORTER.get(NODE_MINIMAL).folderId}`,
                    subObjects: true,
                    perms: [
                        { type: GcmsPermission.READ, value: true },
                        { type: GcmsPermission.READ_ITEMS, value: true },
                        { type: GcmsPermission.VIEW_FORM, value: true },
                    ],
                },
            ];

            // The favourites are stored in the user-data, which is why these requests must not be
            // mocked here. As the user is created anew for each test, it always starts without any.
            await IMPORTER.importData([TEST_GROUP, TEST_USER]);
        });
    });

    /* HELPERS
     * ---------------------------------------------------------------- */

    async function openEditor(page: Page): Promise<void> {
        await test.step('Open Editor-UI', async () => {
            await navigateToApp(page);
            await loginWithForm(page, TEST_USER);
            await selectNode(page, IMPORTER.get(NODE_MINIMAL).id);
        });
    }

    function folderItem(data: FolderImportData): FavouriteItem {
        const { id, name } = IMPORTER.get(data);
        return { type: ITEM_TYPE_FOLDER, id, name };
    }

    async function findListItem(page: Page, item: FavouriteItem): Promise<Locator> {
        const list = findList(page, item.type);
        return item.type === ITEM_TYPE_IMAGE
            ? findImage(list, item.id)
            : findItem(list, item.id);
    }

    function waitForFavouritesSaved(page: Page): Promise<unknown> {
        return waitForResponseFrom(page, 'POST', '/rest/user/me/data/favourites');
    }

    /** Clicks the star of the item in the item-list, to add or remove it from the favourites. */
    async function toggleFavourite(page: Page, item: FavouriteItem): Promise<void> {
        await test.step(`Toggle favourite of ${item.type} "${item.name}"`, async () => {
            const row = await findListItem(page, item);
            await row.hover();

            const saveReq = waitForFavouritesSaved(page);
            await clickButton(row.locator('favourite-toggle gtx-button'));
            await saveReq;
        });
    }

    async function expectMarkedAsFavourite(page: Page, item: FavouriteItem, marked: boolean): Promise<void> {
        const row = await findListItem(page, item);
        await expect(row.locator('favourite-toggle icon.favourite')).toHaveCount(marked ? 1 : 0);
        await expect(row.locator('favourite-toggle icon.hollow')).toHaveCount(marked ? 0 : 1);
    }

    async function openFavourites(page: Page): Promise<Locator> {
        return test.step('Open favourites', async () => {
            const userMenu = await openSidebar(page);
            await selectTab(userMenu, 'favourites');
            const favourites = userMenu.locator('favourites-list');
            await expect(favourites).toBeVisible();
            return favourites;
        });
    }

    function findFavourite(favourites: Locator, item: FavouriteItem): Locator {
        const nodeId = IMPORTER.get(NODE_MINIMAL).id;
        return favourites.locator(`.favourite-item[data-type="${item.type}"][data-id="${item.id}"][data-node-id="${nodeId}"]`);
    }

    async function expectFavourites(favourites: Locator, items: FavouriteItem[]): Promise<void> {
        await expect(favourites.locator('.favourite-item .item-name')).toHaveText(items.map((item) => item.name));
    }

    /**
     * Drags from the `source` element to the bottom of the `target` element.
     * The mouse is moved manually, as SortableJS only re-orders the items on `dragover` events.
     */
    async function dragBelow(page: Page, source: Locator, target: Locator): Promise<void> {
        await source.hover();
        await page.mouse.down();

        const targetBox = await target.boundingBox();
        const x = targetBox.x + (targetBox.width / 2);
        const y = targetBox.y + (targetBox.height * 0.75);
        await page.mouse.move(x, y, { steps: 15 });
        await page.mouse.move(x, y + 3, { steps: 3 });

        // SortableJS animates the re-ordering, so give it a moment before dropping.
        await page.waitForTimeout(200);
        await page.mouse.up();
    }

    /* TESTS
     * ---------------------------------------------------------------- */

    test('should be possible to add and remove favourites from the item-list', async ({ page }) => {
        await openEditor(page);
        const folder = folderItem(FOLDER_A);

        await test.step('No favourites initially', async () => {
            await expectMarkedAsFavourite(page, folder, false);
            const favourites = await openFavourites(page);
            await expect(favourites.locator('.empty-placeholder')).toBeVisible();
            await expectFavourites(favourites, []);
        });

        await page.reload();

        await test.step('Add to favourites', async () => {
            await toggleFavourite(page, folder);
            await expectMarkedAsFavourite(page, folder, true);
            const favourites = await openFavourites(page);
            await expect(findFavourite(favourites, folder)).toBeVisible();
            await expectFavourites(favourites, [folder]);
            await expect(favourites.locator('.empty-placeholder')).toBeHidden();
        });

        // Also verifies that the favourites are persisted and loaded again
        await page.reload();

        await test.step('Remove from favourites', async () => {
            await expectMarkedAsFavourite(page, folder, true);
            await toggleFavourite(page, folder);
            await expectMarkedAsFavourite(page, folder, false);
            const favourites = await openFavourites(page);
            await expect(favourites.locator('.empty-placeholder')).toBeVisible();
            await expectFavourites(favourites, []);
        });
    });

    test('should be possible to remove an item in the favourites list', async ({ page }) => {
        await openEditor(page);
        const folderA = folderItem(FOLDER_A);
        const folderB = folderItem(FOLDER_B);

        await toggleFavourite(page, folderA);
        await toggleFavourite(page, folderB);

        let favourites = await openFavourites(page);
        await expectFavourites(favourites, [folderA, folderB]);

        const favourite = findFavourite(favourites, folderA);
        const removeButton = favourite.locator('.remove-button');

        await test.step('Button is only displayed on hover', async () => {
            await favourites.locator('.title').hover();
            await expect(removeButton).toHaveCSS('opacity', '0');
            await favourite.hover();
            await expect(removeButton).toHaveCSS('opacity', '1');
        });

        const urlBefore = page.url();
        const saveReq = waitForFavouritesSaved(page);
        await clickButton(removeButton.locator('gtx-button'));
        await saveReq;

        await expectFavourites(favourites, [folderB]);
        await expectMarkedAsFavourite(page, folderA, false);
        await expectMarkedAsFavourite(page, folderB, true);
        // Removing it must not open the item
        expect(page.url()).toEqual(urlBefore);

        await page.reload();
        favourites = await openFavourites(page);
        await expectFavourites(favourites, [folderB]);
    });

    test('should display the path of the favourite', async ({ page }) => {
        await IMPORTER.importData([FOLDER_NESTED]);
        await openEditor(page);

        const folder = folderItem(FOLDER_A);
        const nested = folderItem(FOLDER_NESTED);

        await toggleFavourite(page, folder);
        await navigateToFolder(page, folder.id);
        await toggleFavourite(page, nested);

        const favourites = await openFavourites(page);
        const nodeName = IMPORTER.get(NODE_MINIMAL).name;

        const rootBreadcrumbs = findFavourite(favourites, folder).locator('.breadcrumbs');
        await expect(rootBreadcrumbs.locator('li')).toHaveText([nodeName]);
        await expect(rootBreadcrumbs.locator('.separator')).toHaveCount(0);

        const nestedBreadcrumbs = findFavourite(favourites, nested).locator('.breadcrumbs');
        await expect(nestedBreadcrumbs.locator('li')).toHaveText([nodeName, folder.name]);
        // Only between the entries, not before or after them
        await expect(nestedBreadcrumbs.locator('.separator')).toHaveCount(1);
    });

    test('should only be possible to reorder favourites with the drag-handle', async ({ page }) => {
        await openEditor(page);
        const folderA = folderItem(FOLDER_A);
        const folderB = folderItem(FOLDER_B);
        const { id, name } = IMPORTER.get(PAGE_ONE);
        const pageOne: FavouriteItem = { type: ITEM_TYPE_PAGE, id, name };

        await toggleFavourite(page, folderA);
        await toggleFavourite(page, folderB);
        await toggleFavourite(page, pageOne);

        let favourites = await openFavourites(page);
        await expectFavourites(favourites, [folderA, folderB, pageOne]);

        await test.step('Dragging the item itself does nothing', async () => {
            await dragBelow(page, findFavourite(favourites, folderA).locator('.item-icon icon'), findFavourite(favourites, pageOne));
            await expectFavourites(favourites, [folderA, folderB, pageOne]);
        });

        await test.step('Dragging the handle moves the item', async () => {
            const saveReq = waitForFavouritesSaved(page);
            await dragBelow(page, findFavourite(favourites, folderA).locator('.drag-handle icon'), findFavourite(favourites, pageOne));
            await saveReq;
            await expectFavourites(favourites, [folderB, pageOne, folderA]);
        });

        await page.reload();
        favourites = await openFavourites(page);
        await expectFavourites(favourites, [folderB, pageOne, folderA]);
    });

    test('should load all favourites again when an image is one of them', async ({ page }) => {
        await IMPORTER.setupBinaryFiles({
            [IMAGE_ONE[IMPORT_ID]]: FIXTURE_IMAGE_JPEG1,
        });
        await IMPORTER.importData([IMAGE_ONE]);
        await openEditor(page);

        const folder = folderItem(FOLDER_A);
        // The imported entity still has the name of the uploaded file, so load the actual one
        const { id, name } = (await IMPORTER.client.image.get(IMPORTER.get(IMAGE_ONE).id).send()).image;
        const image: FavouriteItem = { type: ITEM_TYPE_IMAGE, id, name };

        await toggleFavourite(page, folder);
        await toggleFavourite(page, image);

        await page.reload();
        const favourites = await openFavourites(page);
        await expectFavourites(favourites, [folder, image]);
    });

    test.describe('Opening favourites', () => {

        /**
         * Adds the item (from the root-folder) as favourite, moves to a different folder, and then opens
         * the favourite from there. Therefore has to navigate to the correct folder on its own.
         * @param page The playwright page object.
         * @param item The item to add and open.
         * @param reload If the page should be reloaded before opening the favourite, which clears the
         * cached contents of the already visited folders.
         */
        async function openFavouriteFromOtherFolder(page: Page, item: FavouriteItem, reload: boolean = true): Promise<void> {
            await openEditor(page);
            await toggleFavourite(page, item);

            const otherFolder = folderItem(FOLDER_B);
            await navigateToFolder(page, otherFolder.id);
            if (reload) {
                await page.reload();
            }
            await expect(page.locator('folder-contents .title .title-name')).toHaveText(otherFolder.name);

            const favourites = await openFavourites(page);

            // Marker which is lost if the link would cause an actual page navigation
            await page.evaluate(() => {
                (window as any).gtxNoReload = true;
            });

            await findFavourite(favourites, item).locator('.item-name').click();
        }

        async function expectNoReload(page: Page): Promise<void> {
            expect(await page.evaluate(() => (window as any).gtxNoReload)).toBe(true);
        }

        async function expectItemOpened(page: Page, item: FavouriteItem, mode: string): Promise<void> {
            const node = IMPORTER.get(NODE_MINIMAL);
            await expect(page.locator('content-frame .content-frame-container')).toBeVisible();
            await expect(page).toHaveURL(new RegExp(`detail:node/${node.id}/${item.type}/${item.id}/${mode}`));
            // The list has to display the folder in which the item is located
            await expect(page).toHaveURL(new RegExp(`list:node/${node.id}/folder/${node.folderId}\\b`));
            await expect(await findListItem(page, item)).toBeVisible();
            await expectNoReload(page);
        }

        test('should open a folder', async ({ page }) => {
            const folder = folderItem(FOLDER_A);
            await openFavouriteFromOtherFolder(page, folder);

            await expect(page.locator('folder-contents .title .title-name')).toHaveText(folder.name);
            await expect(page).toHaveURL(new RegExp(`list:node/${IMPORTER.get(NODE_MINIMAL).id}/folder/${folder.id}\\b`));
            await expectNoReload(page);
        });

        test('should open a page', async ({ page }) => {
            const { id, name } = IMPORTER.get(PAGE_ONE);
            const item: FavouriteItem = { type: ITEM_TYPE_PAGE, id, name };
            await openFavouriteFromOtherFolder(page, item);
            await expectItemOpened(page, item, 'preview');
        });

        test('should open a page when its folder has already been visited', async ({ page }) => {
            const { id, name } = IMPORTER.get(PAGE_ONE);
            const item: FavouriteItem = { type: ITEM_TYPE_PAGE, id, name };
            await openFavouriteFromOtherFolder(page, item, false);
            await expectItemOpened(page, item, 'preview');
        });

        test('should open a file', async ({ page }) => {
            await IMPORTER.setupBinaryFiles({
                [FILE_ONE[IMPORT_ID]]: FIXTURE_FILE_TXT1,
            });
            await IMPORTER.importData([FILE_ONE]);

            const { id, name } = IMPORTER.get(FILE_ONE);
            const item: FavouriteItem = { type: ITEM_TYPE_FILE, id, name };
            await openFavouriteFromOtherFolder(page, item);
            await expectItemOpened(page, item, 'editProperties');
        });

        test('should open an image', async ({ page }) => {
            await IMPORTER.setupBinaryFiles({
                [IMAGE_ONE[IMPORT_ID]]: FIXTURE_IMAGE_JPEG1,
            });
            await IMPORTER.importData([IMAGE_ONE]);

            const { id, name } = IMPORTER.get(IMAGE_ONE);
            const item: FavouriteItem = { type: ITEM_TYPE_IMAGE, id, name };
            await openFavouriteFromOtherFolder(page, item);
            await expectItemOpened(page, item, 'editProperties');
        });

        test('should open a form', async ({ page }) => {
            test.skip(!isVariant(Variant.ENTERPRISE), 'Requires Enterpise features');

            await IMPORTER.setupFeatures(TestSize.MINIMAL, {
                [NodeFeature.FORMS]: true,
            });
            await IMPORTER.client.form.assignConfiguration(FORM_TYPE_GENERIC, IMPORTER.get(NODE_MINIMAL).id).send();
            await IMPORTER.importData([FORM_ONE]);

            const { id, name } = IMPORTER.get(FORM_ONE);
            const item: FavouriteItem = { type: ITEM_TYPE_FORM, id, name };
            await openFavouriteFromOtherFolder(page, item);
            await expectItemOpened(page, item, 'editProperties');
        });
    });
});
