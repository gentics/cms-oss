import { TAB_ID_CONSTRUCTS } from '@gentics/cms-integration-api-models';
import { Page as CmsPage, Feature, PageSaveRequest, Raw, StringTagPartProperty, Template } from '@gentics/cms-models';
import {
    BASIC_TEMPLATE_ID,
    clickModalAction,
    CONSTRUCT_ALOHA_LINK,
    CONSTRUCT_CATEGORY_TESTS,
    CONSTRUCT_TEST_IMAGE,
    CONSTRUCT_TEST_INLINE_TEXT,
    CONSTRUCT_TEST_SELECT_COLOR,
    CONSTRUCT_TEST_SELECT_COLOR_HIDDEN,
    CONSTRUCT_TEST_SELECT_COLOR_INLINE,
    CONSTRUCT_TEST_SELECT_COLOR_UNEDITABLE,
    CONSTRUCT_TEST_SELECT_LETTERS,
    copyText,
    EntityImporter,
    findNotification,
    FIXTURE_IMAGE_JPEG1,
    hexToRGB,
    IMAGE_ONE,
    IMPORT_ID,
    IMPORT_TYPE,
    IMPORT_TYPE_PAGE_TRANSLATION,
    ITEM_TYPE_IMAGE,
    ITEM_TYPE_PAGE,
    LANGUAGE_DE,
    LANGUAGE_EN,
    loginWithForm,
    matchesUrl,
    matchRequest,
    navigateToApp,
    NODE_MINIMAL,
    onRequest,
    openContext,
    PAGE_ONE,
    PageImportData,
    PageTranslationImportData,
    pickSelectValue,
    TestSize,
    wait,
    waitForResponseFrom,
} from '@gentics/e2e-utils';
import { expect, Frame, Locator, Page, test } from '@playwright/test';
import {
    ACTION_FORMAT_ABBR,
    ACTION_FORMAT_CITE,
    ACTION_FORMAT_QUOTE,
    ACTION_REMOVE_FORMAT,
    ACTION_SIMPLE_FORMAT_MAPPING,
    AUTH,
} from './common';
import {
    addTemporaryAlohaPlugin,
    createExternalLink,
    createInternalLink,
    editorAction,
    findAlohaComponent,
    findDynamicDropdown,
    findItem,
    findList,
    findRepoBrowserItem,
    findRepoBrowserList,
    getAlohaIFrame,
    itemAction,
    openPageForEditing,
    overwriteAlohaConfigWith,
    pickPaletteColor,
    rerouteAlohaConfig,
    selectEditorTab,
    activateEditable,
    selectNode,
    selectRangeIn,
    selectTextIn,
    setupHelperWindowFunctions,
    upsertLink,
} from './helpers';

const CLASS_ACTIVE = 'active';

test.describe('Page Editing', () => {

    const IMPORTER = new EntityImporter();

    const MULTILANG_PAGE: PageImportData = {
        [IMPORT_TYPE]: ITEM_TYPE_PAGE,
        [IMPORT_ID]: 'page_editing_links_multilang',

        folderId: NODE_MINIMAL[IMPORT_ID],
        nodeId: NODE_MINIMAL[IMPORT_ID],

        pageName: 'Multilang Page Example',
        templateId: BASIC_TEMPLATE_ID,
        language: LANGUAGE_EN,
    };
    const MULTILANG_PAGE_DE: PageTranslationImportData = {
        [IMPORT_TYPE]: IMPORT_TYPE_PAGE_TRANSLATION,
        [IMPORT_ID]: 'page_editing_links_multilang_de',

        pageId: MULTILANG_PAGE[IMPORT_ID],
        pageName: 'Multilang Seite Beispiel',
        language: LANGUAGE_DE,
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

    test.beforeEach(async ({ page, request, context }) => {
        await test.step('Client Setup', async () => {
            IMPORTER.setApiContext(request);
            await context.clearCookies();
            await IMPORTER.clearClient();
        });

        await test.step('Common Test Setup', async () => {
            await IMPORTER.cleanupTest();
            await IMPORTER.setupBinaryFiles({
                [IMAGE_ONE[IMPORT_ID]]: FIXTURE_IMAGE_JPEG1,
            });
            await IMPORTER.setupTest(TestSize.MINIMAL);
        });

        await test.step('Specialized Test Setup', async () => {
            await IMPORTER.syncTag(BASIC_TEMPLATE_ID, 'content');
            await IMPORTER.importData([
                MULTILANG_PAGE,
                MULTILANG_PAGE_DE,
            ]);
            await setupHelperWindowFunctions(page);
        });

        await test.step('Open Editor-UI', async () => {
            await navigateToApp(page);
            await loginWithForm(page, AUTH.admin);
            await selectNode(page, IMPORTER.get(NODE_MINIMAL).id);
        });
    });

    test.describe('Edit Mode', () => {

        let editingPage: CmsPage;
        let itemRow: Locator;
        let iframe: Frame;
        let mainEditable: Locator;

        async function openEditingPageInEditmode(page: Page) {
            await test.step('Open Page in Edit-Mode', async () => {
                const { row, iframe: pageIFrame, editable } = await openPageForEditing(page, editingPage);
                itemRow = row;
                iframe = pageIFrame;
                mainEditable = editable;
            });
        }

        test.describe('Basic Editing', () => {
            const RATIO_THRESHOLD = 20;

            test.beforeEach(async ({ page }) => {
                editingPage = IMPORTER.get(PAGE_ONE);
                await openEditingPageInEditmode(page);
            });

            test('should be able to add new text to the content-editable', async ({ page }) => {
                const TEXT_CONTENT = 'Foo bar hello world';

                // Type content into editor
                await mainEditable.click();
                await mainEditable.clear();
                await mainEditable.fill(TEXT_CONTENT);

                // Save and verify request
                const saveRequest = page.waitForResponse(matchRequest('POST', `/rest/page/save/${editingPage.id}`));

                // FIXME: Investigate why we need this timeout/why save isn't executed immediately.
                // Possible reason being angular event bindings.
                await page.waitForTimeout(2000);

                await editorAction(page, 'save');

                const response = await saveRequest;
                const data = await response.request().postDataJSON();

                // Verify content was saved correctly
                // eslint-disable-next-line playwright/no-conditional-in-test
                const contentText = data?.page?.tags?.content?.properties?.text?.stringValue || '';
                const trimmedContent = contentText.replace(/<\/?p>/g, '').trim();
                expect(trimmedContent).toBe(TEXT_CONTENT);
            });

            test('should cancel editing when the edit view is closed', async ({ page }) => {
                const cancelRequest = page.waitForResponse(matchRequest('POST', `/rest/page/cancel/${editingPage.id}`));

                await editorAction(page, 'close');

                const res = await cancelRequest;
                expect(res.ok()).toBe(true);
            });

            test('should be possible to paste plain text', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-19262',
                }],
            }, async ({ page, context }) => {
                const TEST_TEXT = 'Hello from Playwright!';
                await mainEditable.click();
                await mainEditable.clear();

                // Firefox doesn't have these permission, and would fail the test
                // eslint-disable-next-line playwright/no-conditional-in-test
                if (context.browser().browserType().name() !== 'firefox') {
                    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
                }

                await copyText(page, TEST_TEXT);

                await mainEditable.focus();
                await mainEditable.press('ControlOrMeta+v');
                await expect(mainEditable).toHaveText(TEST_TEXT);
            });

            test.describe('Mobile view', () => {
                test.use({ viewport: { width: 450, height: 812 } });

                test('should display list correctly after closing in mobile view', {
                    annotation: [{
                        type: 'ticket',
                        description: 'SUP-19055',
                    }],
                }, async ({ page }) => {
                    await page.route((url) => matchesUrl(url, `/rest/page/save/${editingPage.id}`), (route) => {
                        setTimeout(() => {
                            route.continue();
                        }, 5_000);
                    });

                    const saveRequest = page.waitForResponse(matchRequest('POST', `/rest/page/save/${editingPage.id}`));

                    await mainEditable.click();
                    await mainEditable.clear();
                    await mainEditable.fill('Foobardoo');

                    await editorAction(page, 'save');

                    await saveRequest;

                    await editorAction(page, 'close');

                    await page.locator('content-frame').waitFor({ state: 'detached' });
                    const contents = page.locator('folder-contents');
                    const { contentsHeight } = await contents.evaluate((el) => ({
                        contentsHeight: el.getBoundingClientRect().height,
                    }));
                    const { parentHeight } = await page.locator('gtx-split-view-container > .slideable > .left-panel').evaluate((el) => ({
                        parentHeight: el.getBoundingClientRect().height,
                    }));

                    // eslint-disable-next-line playwright/no-conditional-in-test
                    const ratio = (contentsHeight <= parentHeight)
                        ? 1.0
                        : ((100 / contentsHeight) * (parentHeight - RATIO_THRESHOLD)) / 100;

                    await expect(contents).toBeInViewport({ ratio });
                });
            });

            test('should display list correctly after closing', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-19055',
                }],
            }, async ({ page }) => {
                await page.route((url) => matchesUrl(url, `/rest/page/save/${editingPage.id}`), (route) => {
                    setTimeout(() => {
                        route.continue();
                    }, 5_000);
                });

                const saveRequest = page.waitForResponse(matchRequest('POST', `/rest/page/save/${editingPage.id}`));

                await mainEditable.click();
                await mainEditable.clear();
                await mainEditable.fill('Foobardoo');

                await editorAction(page, 'save');

                await saveRequest;

                await editorAction(page, 'close');

                await page.locator('content-frame').waitFor({ state: 'detached' });
                const contents = page.locator('folder-contents');
                const { contentsHeight } = await contents.evaluate((el) => ({
                    contentsHeight: el.getBoundingClientRect().height,
                }));
                const { parentHeight } = await page.locator('gtx-split-view-container > .slideable > .left-panel').evaluate((el) => ({
                    parentHeight: el.getBoundingClientRect().height,
                }));

                // eslint-disable-next-line playwright/no-conditional-in-test
                const ratio = (contentsHeight <= parentHeight)
                    ? 1.0
                    : ((100 / contentsHeight) * (parentHeight - RATIO_THRESHOLD)) / 100;
                await expect(contents).toBeInViewport({ ratio });
            });
        });

        test.describe('Formatting', () => {
            test.beforeEach(() => {
                editingPage = IMPORTER.get(PAGE_ONE);
            });

            test.describe('add and remove basic formats', () => {
                const TEXT = 'Hello World';
                const FORMAT_ACTIONS = Object.entries(ACTION_SIMPLE_FORMAT_MAPPING);

                for (const format of FORMAT_ACTIONS) {
                    test(`should add and remove ${format[0]} formatting`, async ({ page }) => {
                        await openEditingPageInEditmode(page);

                        // Type and select text
                        await mainEditable.click();
                        await mainEditable.clear();
                        await mainEditable.fill(TEXT);

                        await mainEditable.press('ControlOrMeta+a');

                        await selectEditorTab(page, 'formatting');

                        // Apply format
                        let formatButton = findAlohaComponent(page, { slot: format[0], type: 'toggle-button' });
                        await formatButton.click();

                        // Verify format is applied
                        const formattedText = mainEditable.locator(format[1]);
                        await expect(formattedText).toHaveText(TEXT);
                        await mainEditable.click();

                        // Remove format
                        await mainEditable.press('ControlOrMeta+a');
                        // Activate the toolbar
                        await selectEditorTab(page, 'formatting');

                        formatButton = findAlohaComponent(page, { slot: ACTION_REMOVE_FORMAT, type: 'button' });
                        await formatButton.click();

                        // Verify format is removed
                        const hasFormat = await mainEditable.locator(format[1]).count();
                        expect(hasFormat).toBe(0);
                    });
                }
            });

            test('should be possible to configure the interchangeable node-names', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-19357',
                }],
            }, async ({ page }) => {
                const WORDS = ['Sample', 'text', 'to', 'test', 'out', 'different', 'formattings'];
                await rerouteAlohaConfig(page, 'aloha-config-interchangable-names.js');
                await openEditingPageInEditmode(page);

                await mainEditable.click();
                await mainEditable.clear();
                await mainEditable.fill(WORDS.join(' '));

                const boldButton = findAlohaComponent(page, { slot: 'bold' });
                const strongButton = findAlohaComponent(page, { slot: 'strong' });
                const italicButton = findAlohaComponent(page, { slot: 'italic' });
                const emphasizeButton = findAlohaComponent(page, { slot: 'emphasize' });

                await selectEditorTab(page, 'formatting');

                await test.step('format as bold', async () => {
                    await selectTextIn(mainEditable, WORDS[1]);
                    await boldButton.click();
                    await expect(mainEditable.locator('b')).toBeAttached();
                    await expect(boldButton).toContainClass(CLASS_ACTIVE);
                    await expect(strongButton).toContainClass(CLASS_ACTIVE);
                });

                await test.step('format as italic', async () => {
                    await selectTextIn(mainEditable, WORDS[2]);
                    await italicButton.click();
                    await expect(mainEditable.locator('i')).toBeAttached();
                    await expect(italicButton).toContainClass(CLASS_ACTIVE);
                    await expect(emphasizeButton).toContainClass(CLASS_ACTIVE);
                });

                await test.step('format as strong', async () => {
                    await selectTextIn(mainEditable, WORDS[3]);
                    await strongButton.click();
                    await expect(mainEditable.locator('strong')).toBeAttached();
                    await expect(strongButton).toContainClass(CLASS_ACTIVE);
                    await expect(boldButton).toContainClass(CLASS_ACTIVE);
                });

                await test.step('format as em', async () => {
                    await selectTextIn(mainEditable, WORDS[4]);
                    await emphasizeButton.click();
                    await expect(mainEditable.locator('em')).toBeAttached();
                    await expect(emphasizeButton).toContainClass(CLASS_ACTIVE);
                    await expect(italicButton).toContainClass(CLASS_ACTIVE);
                });
            });

            const COLOR_SETTINGS = [
                {
                    label: 'text color',
                    slot: 'textColor',
                    alohaSetting: 'color',
                    cssProperty: 'color',
                },
                {
                    label: 'text background',
                    slot: 'textBackground',
                    alohaSetting: 'background-color',
                    cssProperty: 'background-color',
                },
            ];

            for (const colorSettings of COLOR_SETTINGS) {
                test(`format ${colorSettings.label}`, {
                    annotation: [{
                        type: 'ticket',
                        description: 'SUP-19597',
                    }],
                }, async ({ page }) => {
                    await openEditingPageInEditmode(page);

                    await test.step('Prepare editable content', async () => {
                        await mainEditable.click();
                        await mainEditable.clear();
                        await mainEditable.fill('text123');
                        await mainEditable.press('ControlOrMeta+a');
                    });

                    await test.step('Open text-color dropdown', async () => {
                        await selectEditorTab(page, 'formatting');
                        const button = findAlohaComponent(page, { slot: colorSettings.slot });
                        await button.click();
                    });

                    const pickedHexColor = await pickPaletteColor(page, colorSettings.slot, 3);

                    // Convert colors, as each browser does color styling applying differently
                    const rgbaValue = hexToRGB(pickedHexColor);
                    // eslint-disable-next-line playwright/no-conditional-in-test
                    if (rgbaValue.length !== 4) {
                        rgbaValue.push(255);
                    }
                    const rgbString = `rgb(${rgbaValue.slice(0, 3).join(', ')})`;
                    const rgbaString = `rgba(${rgbaValue.join(', ')})`;

                    // Validate
                    const textEl = mainEditable.locator('span');
                    await expect(textEl).toBeAttached();
                    const elColor = await textEl.evaluate((el, settings) => el.style.getPropertyValue(settings.cssProperty), colorSettings);
                    expect([pickedHexColor, rgbString, rgbaString]).toContainEqual(elColor);
                });

                test(`format ${colorSettings.label} with custom palette`, {
                    annotation: [{
                        type: 'ticket',
                        description: 'SUP-19597',
                    }],
                }, async ({ page, browserName }) => {
                    test.skip(browserName === 'firefox', 'Disabled in Firefox, due to inconsistencies of color-parsing');

                    const PICK_COLOR = '#CD000089';

                    await overwriteAlohaConfigWith(page, `
                        if (Aloha.settings.plugins.textcolor == null) {
                            Aloha.settings.plugins.textcolor = {};
                        }

                        Aloha.settings.plugins.textcolor.config = {
                            "${colorSettings.alohaSetting}": {
                                enabled: true,
                                palette: ['${PICK_COLOR}', 'aquamarine', 'rgb(23, 162, 32)'],
                            },
                        };
                    `);
                    await openEditingPageInEditmode(page);

                    await test.step('Prepare editable content', async () => {
                        await mainEditable.click();
                        await mainEditable.clear();
                        await mainEditable.fill('text123');
                        await mainEditable.press('ControlOrMeta+a');
                    });

                    await test.step('Open text-color dropdown', async () => {
                        await selectEditorTab(page, 'formatting');
                        const button = findAlohaComponent(page, { slot: colorSettings.slot });
                        await button.click();
                    });

                    const pickedHexColor = await pickPaletteColor(page, colorSettings.slot, PICK_COLOR);

                    // Convert colors, as each browser does color styling applying differently
                    const rgbaValue = hexToRGB(pickedHexColor);
                    // eslint-disable-next-line playwright/no-conditional-in-test
                    if (rgbaValue.length !== 4) {
                        rgbaValue.push(255);
                    }
                    const rgbString = `rgb(${rgbaValue.slice(0, 3).join(', ')})`;
                    const alpha = rgbaValue[3] / 255;
                    // eslint-disable-next-line playwright/no-conditional-in-test
                    const rgbaString = `rgba(${rgbaValue.slice(0, 3).join(', ')}, ${(alpha === 1 || alpha === 0) ? alpha : alpha.toFixed(2)})`;

                    // Validate
                    const textEl = mainEditable.locator('span');
                    await expect(textEl).toBeAttached();
                    const elColor = await textEl.evaluate((el, settings) => el.style.getPropertyValue(settings.cssProperty), colorSettings);
                    expect([pickedHexColor, rgbString, rgbaString]).toContainEqual(elColor);
                });

                // One should be able to define an empty list/palette, to disable palettes
                test(`format ${colorSettings.label} with empty palette`, {
                    annotation: [{
                        type: 'ticket',
                        description: 'SUP-19597',
                    }],
                }, async ({ page }) => {
                    await overwriteAlohaConfigWith(page, `
                        if (Aloha.settings.plugins.textcolor == null) {
                            Aloha.settings.plugins.textcolor = {};
                        }

                        Aloha.settings.plugins.textcolor.config = {
                            "${colorSettings.alohaSetting}": {
                                enabled: true,
                                palette: [],
                            },
                        };
                    `);
                    await openEditingPageInEditmode(page);

                    await test.step('Prepare editable content', async () => {
                        await mainEditable.click();
                        await mainEditable.clear();
                        await mainEditable.fill('text123');
                        await mainEditable.press('ControlOrMeta+a');
                    });

                    await test.step('Open text-color dropdown', async () => {
                        await selectEditorTab(page, 'formatting');
                        const button = findAlohaComponent(page, { slot: colorSettings.slot });
                        await button.click();
                    });

                    // Verify
                    const dropdown = findDynamicDropdown(page, colorSettings.slot);
                    const colorPicker = dropdown.locator('.context-menu-content gtx-aloha-color-picker-renderer');
                    const paletteEntries = colorPicker.locator('.palette-wrapper .palette-entry:not(.clear-entry)');
                    await expect(paletteEntries).not.toBeAttached();
                });

                test(`format ${colorSettings.label} without clear`, {
                    annotation: [{
                        type: 'ticket',
                        description: 'SUP-19597',
                    }],
                }, async ({ page }) => {
                    await overwriteAlohaConfigWith(page, `
                        if (Aloha.settings.plugins.textcolor == null) {
                            Aloha.settings.plugins.textcolor = {};
                        }

                        Aloha.settings.plugins.textcolor.config = {
                            "${colorSettings.alohaSetting}": {
                                enabled: true,
                                allowClear: false
                            },
                        };
                    `);
                    await openEditingPageInEditmode(page);

                    await test.step('Prepare editable content', async () => {
                        await mainEditable.click();
                        await mainEditable.clear();
                        await mainEditable.fill('text123');
                        await mainEditable.press('ControlOrMeta+a');
                    });

                    await test.step('Open text-color dropdown', async () => {
                        await selectEditorTab(page, 'formatting');
                        const button = findAlohaComponent(page, { slot: colorSettings.slot });
                        await button.click();
                    });

                    // Verify
                    const dropdown = findDynamicDropdown(page, colorSettings.slot);
                    const colorPicker = dropdown.locator('.context-menu-content gtx-aloha-color-picker-renderer');
                    const clearButton = colorPicker.locator('.palette-wrapper .clear-entry');
                    await expect(clearButton).not.toBeAttached();
                });

                test(`format ${colorSettings.label} with color disabled`, {
                    annotation: [{
                        type: 'ticket',
                        description: 'SUP-19597',
                    }],
                }, async ({ page }) => {
                    await overwriteAlohaConfigWith(page, `
                        if (Aloha.settings.plugins.textcolor == null) {
                            Aloha.settings.plugins.textcolor = {};
                        }

                        Aloha.settings.plugins.textcolor.config = {
                            "${colorSettings.alohaSetting}": {
                                enabled: false,
                            },
                        };
                    `);
                    await openEditingPageInEditmode(page);

                    await test.step('Prepare editable content', async () => {
                        await mainEditable.click();
                        await mainEditable.clear();
                        await mainEditable.fill('text123');
                        await mainEditable.press('ControlOrMeta+a');
                    });

                    await selectEditorTab(page, 'formatting');
                    const button = findAlohaComponent(page, { slot: colorSettings.slot });
                    await expect(button).not.toBeAttached();
                });
            }

            test.describe('toggle formats with keybinds', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-18814',
                }],
            }, () => {
                const KEYBINDS = [
                    { tag: 'b', combo: 'ControlOrMeta+b' },
                    { tag: 'i', combo: 'ControlOrMeta+i' },
                    { tag: 'u', combo: 'ControlOrMeta+u' },
                    // FIXME: Bugged
                    { tag: 'pre', combo: 'ControlOrMeta+p' },
                    // FIXME: Bugged
                    { tag: 'del', combo: 'ControlOrMeta+d' },
                    { tag: 'sub', combo: 'Alt+Shift+s' },
                    { tag: 'sup', combo: 'Control+Shift+s' },
                ];

                const TEXT = 'Test-Text';

                for (const bind of KEYBINDS) {
                    test(`should toggle format "${bind.tag}" with a keybind correctly`, async ({ page }) => {
                        await openEditingPageInEditmode(page);

                        await activateEditable(mainEditable);
                        await mainEditable.clear();
                        await mainEditable.fill(TEXT);

                        await mainEditable.press('ControlOrMeta+a');
                        await mainEditable.press(bind.combo);

                        // Verify format is applied
                        const formattedText = mainEditable.locator(bind.tag);
                        await expect(formattedText).toHaveText(TEXT);
                    });
                }
            });

            // FIXME: Bugged
            test('should switch typography with keybindings', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-18814',
                }],
            }, async ({ page }) => {
                const TEXT = 'Test-Text';

                await openEditingPageInEditmode(page);
                await activateEditable(mainEditable);
                await mainEditable.clear();
                await mainEditable.fill(TEXT);

                await mainEditable.press('ControlOrMeta+a');

                for (let i = 1; i < 6; i++) {
                    await test.step(`change to h${i}`, async () => {
                        await mainEditable.press(`ControlOrMeta+Alt+${i}`);

                        // Verify typography is applied
                        const formattedText = mainEditable.locator(`h${i}`);
                        await expect(formattedText).toHaveText(TEXT);
                    });
                }

                await test.step('Change back to paragraph', async () => {
                    await mainEditable.press('ControlOrMeta+Alt+0');

                    // Verify typography is applied
                    const formattedText = mainEditable.locator('p');
                    await expect(formattedText).toHaveText(TEXT);
                });
            });

            test('should add and remove quote formatting', async ({ page }) => {
                const TEXT = 'Hello World';

                await openEditingPageInEditmode(page);
                await mainEditable.click();
                await mainEditable.clear();
                await mainEditable.fill(TEXT);

                await mainEditable.press('ControlOrMeta+a');

                await selectEditorTab(page, 'formatting');
                let formatButton = findAlohaComponent(page, { slot: ACTION_FORMAT_QUOTE, type: 'toggle-button' });
                await formatButton.click();

                const quote = mainEditable.locator('q');
                await expect(quote).toContainText(TEXT);

                await mainEditable.press('ControlOrMeta+a');

                await selectEditorTab(page, 'formatting');
                formatButton = findAlohaComponent(page, { slot: ACTION_REMOVE_FORMAT, type: 'button' });
                await formatButton.click();

                const hasQuote = await mainEditable.locator('q').count();
                expect(hasQuote).toBe(0);
            });

            test.skip('should add abbreviation with title', async ({ page }) => {
                const TEXT = 'HTML';
                const TITLE = 'HyperText Markup Language';

                await openEditingPageInEditmode(page);
                await mainEditable.click();
                await mainEditable.clear();
                await mainEditable.fill(TEXT);

                await mainEditable.press('ControlOrMeta+a');

                await selectEditorTab(page, 'formatting');
                const formatButton = findAlohaComponent(page, { slot: ACTION_FORMAT_ABBR, type: 'toggle-button' });
                await formatButton.click();

                // Fill abbreviation form
                const modal = page.locator('gtx-dynamic-modal');
                await modal.locator('input[formcontrolname="title"]').fill(TITLE);
                await modal.locator('.modal-footer [data-action="confirm"]').click();

                // Verify abbreviation
                const abbr = mainEditable.locator('abbr');
                await expect(abbr).toHaveAttribute('title', TITLE);
                await expect(abbr).toContainText(TEXT);
            });

            test('should add citation with source', async ({ page }) => {
                const TEXT = 'The quote';
                const SOURCE = 'Famous Author';

                await openEditingPageInEditmode(page);
                await mainEditable.click();
                await mainEditable.clear();
                await mainEditable.fill(TEXT);

                await mainEditable.press('ControlOrMeta+a');

                await selectEditorTab(page, 'formatting');
                const formatButton = findAlohaComponent(page, { slot: ACTION_FORMAT_CITE, type: 'toggle-button' });
                await formatButton.click();

                // Verify citation
                const cite = mainEditable.locator('cite');
                // await expect(cite).toHaveAttribute('title', SOURCE);
                await expect(cite).toContainText(TEXT);
            });

            test('should be able to set link anchor for empty external link', async ({ page }) => {
                const TEXT_CONTENT = 'Hello ';
                const LINK_TEXT = 'World';
                const LINK_ANCHOR = 'test-anchor';

                await openEditingPageInEditmode(page);
                await test.step('Create link', async () => {
                    // Type content and select text for link
                    await mainEditable.click();
                    await mainEditable.clear();
                    await mainEditable.fill(TEXT_CONTENT + LINK_TEXT);

                    expect(await selectRangeIn(mainEditable, TEXT_CONTENT.length, TEXT_CONTENT.length + LINK_TEXT.length)).toBe(true);

                    await createExternalLink(page, async (form) => {
                        await form.locator('[data-slot="url"] .anchor-input input').fill(LINK_ANCHOR);
                    });
                });

                await test.step('Verify link was created', async () => {
                    const linkElement = mainEditable.locator('a');

                    await expect(linkElement).toHaveAttribute('href', `#${LINK_ANCHOR}`);
                    await expect(linkElement).toHaveAttribute('data-gentics-gcn-anchor', LINK_ANCHOR);
                    await expect(linkElement).toHaveText(LINK_TEXT);
                });

                await test.step('Verify anchor is set when re-opening dialog', async () => {
                    const insertLinkButton = findAlohaComponent(page, {
                        slot: 'insertLink',
                        action: 'secondary',
                        type: 'toggle-split-button',
                    });

                    await insertLinkButton.click();

                    const modal = page.locator('gtx-dynamic-form-modal');
                    const form = modal.locator('.form-wrapper');

                    await expect(form.locator('[data-slot="url"] .target-input input')).toHaveValue('');
                    await expect(form.locator('[data-slot="url"] .anchor-input input')).toHaveValue(LINK_ANCHOR);
                });
            });

            test('should be able to edit inline-editables with simple formatting', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-18800',
                }],
            }, async ({ page }) => {
                await openEditingPageInEditmode(page);

                let inlineEditable = iframe.locator('main p[contenteditable="true"]');

                // Enter some sample text in multiple lines
                const LINES = ['test content', 'foo bar', 'final text'];
                await activateEditable(inlineEditable);
                await inlineEditable.fill(LINES[0]);
                await inlineEditable.press('Enter');
                await inlineEditable.type(LINES[1]);
                await inlineEditable.press('Enter');
                await inlineEditable.type(LINES[2]);

                // Select some text
                await selectTextIn(inlineEditable, LINES[0]);

                // Certain formatting should not be available
                await selectEditorTab(page, 'formatting');
                await expect(findAlohaComponent(page, { slot: 'typography' })).toBeHidden();
                await expect(findAlohaComponent(page, { slot: 'listOrdered' })).toBeHidden();
                await expect(findAlohaComponent(page, { slot: 'listUnordered' })).toBeHidden();
                await expect(findAlohaComponent(page, { slot: 'listDefinition' })).toBeHidden();

                // Format selected text as bold
                await findAlohaComponent(page, { slot: 'bold' }).click();

                // Save the page and re-open the page in edit-mode
                const saveReq = page.waitForResponse(matchRequest('POST', `/rest/page/save/${editingPage.id}`));
                await editorAction(page, 'save');
                await saveReq;
                await editorAction(page, 'close');

                // Wait until content-frame is actually closed before trying to go to edit-mode
                await page.locator('content-frame').waitFor({ state: 'detached' });

                await itemAction(itemRow, 'edit');
                iframe = await getAlohaIFrame(page);
                inlineEditable = iframe.locator('main p[contenteditable="true"]');
                await inlineEditable.waitFor({ timeout: 60_000 });

                expect(await inlineEditable.innerHTML()).toEqual([`<b>${LINES[0]}</b>`, ...LINES.slice(1)].join('<br>'));
            });
        });

        test.describe('Links', () => {
            test.beforeEach(async ({ page }) => {
                editingPage = IMPORTER.get(PAGE_ONE);
                await openEditingPageInEditmode(page);
            });

            test('should be able to select an internal page as link', async ({ page }) => {
                const TEXT_CONTENT = 'Hello ';
                const LINK_TEXT = 'World';
                const LINK_ITEM = IMPORTER.get(MULTILANG_PAGE);
                const ITEM_NODE = IMPORTER.get(NODE_MINIMAL);
                const LINK_TITLE = 'My Link Title';
                const LINK_TARGET = '_blank';
                const LINK_ANCHOR = 'test-anchor';
                const LINK_LANGUAGE = LANGUAGE_EN;

                // Type content and select text for link
                await mainEditable.click();
                await mainEditable.clear();
                await mainEditable.fill(TEXT_CONTENT + LINK_TEXT);

                // Select text to make into link
                expect(await selectRangeIn(mainEditable, TEXT_CONTENT.length, TEXT_CONTENT.length + LINK_TEXT.length)).toBe(true);
                await createInternalLink(page, async (repoBrowser) => {
                    await repoBrowser.locator(`repository-browser-list[data-type="page"] [data-id="${LINK_ITEM.id}"] .item-checkbox label`).click();
                }, async (form) => {
                    // Validate that the picker already shows the correct language
                    const picker = form.locator('[data-slot="url"] .target-input.internal');
                    await expect(picker.locator('.page-language')).toHaveText(LINK_LANGUAGE);

                    await form.locator('[data-slot="url"] .anchor-input input').fill(LINK_ANCHOR);
                    await form.locator('[data-slot="title"] input').fill(LINK_TITLE);
                    await pickSelectValue(form.locator('[data-slot="target"]'), LINK_TARGET);
                    await form.locator('[data-slot="lang"] input').fill(LINK_LANGUAGE);
                });

                // Verify link was created
                const linkElement = mainEditable.locator('a');
                await expect(linkElement).toHaveAttribute('href', `/alohapage?real=newview&realid=${LINK_ITEM.id}&nodeid=${ITEM_NODE.id}`);
                await expect(linkElement).toHaveAttribute('hreflang', LINK_LANGUAGE);
                await expect(linkElement).toHaveAttribute('target', LINK_TARGET);
                await expect(linkElement).toHaveAttribute('title', LINK_TITLE);
                await expect(linkElement).toHaveAttribute('data-gentics-aloha-repository', 'com.gentics.aloha.GCN.Page');
                await expect(linkElement).toHaveAttribute('data-gcn-target-label', LINK_ITEM.name);
                await expect(linkElement).toHaveAttribute('data-gentics-aloha-object-id', `10007.${LINK_ITEM.id}`);
                await expect(linkElement).toHaveAttribute('data-gcn-channelid', `${ITEM_NODE.id}`);
                await expect(linkElement).toHaveText(LINK_TEXT);
            });

            test('should be able to select an internal page in a different language as link', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-19559',
                }],
            }, async ({ page }) => {
                const TEXT_CONTENT = 'Hello ';
                const LINK_TEXT = 'World';
                const LINK_ITEM = IMPORTER.get(MULTILANG_PAGE);
                const LINK_TARGET_ITEM = IMPORTER.get(MULTILANG_PAGE_DE);
                const ITEM_NODE = IMPORTER.get(NODE_MINIMAL);
                const LINK_TITLE = 'My Link Title';
                const LINK_TARGET = '_blank';
                const LINK_ANCHOR = 'test-anchor';
                const LINK_LANGUAGE = LANGUAGE_DE;

                // Type content and select text for link
                await mainEditable.click();
                await mainEditable.clear();
                await mainEditable.fill(TEXT_CONTENT + LINK_TEXT);

                // Select text to make into link
                expect(await selectRangeIn(mainEditable, TEXT_CONTENT.length, TEXT_CONTENT.length + LINK_TEXT.length)).toBe(true);
                await createInternalLink(page, async (repoBrowser) => {
                    const repoPageList = repoBrowser.locator('repository-browser-list[data-type="page"]');
                    await repoPageList.locator(`[data-id="${LINK_ITEM.id}"] [data-action="page-language"][data-id="${LINK_LANGUAGE}"]`).click();
                }, async (form) => {
                    // Validate that the picker already shows the correct language
                    const picker = form.locator('[data-slot="url"] .target-input.internal');
                    await expect(picker.locator('.page-language')).toHaveText(LINK_LANGUAGE);

                    await form.locator('[data-slot="url"] .anchor-input input').fill(LINK_ANCHOR);
                    await form.locator('[data-slot="title"] input').fill(LINK_TITLE);
                    await pickSelectValue(form.locator('[data-slot="target"]'), LINK_TARGET);
                    await form.locator('[data-slot="lang"] input').fill(LINK_LANGUAGE);
                });

                // Verify link was created
                const linkElement = mainEditable.locator('a');
                await expect(linkElement).toHaveAttribute('href', `/alohapage?real=newview&realid=${LINK_TARGET_ITEM.id}&nodeid=${ITEM_NODE.id}`);
                await expect(linkElement).toHaveAttribute('hreflang', LINK_LANGUAGE);
                await expect(linkElement).toHaveAttribute('target', LINK_TARGET);
                await expect(linkElement).toHaveAttribute('title', LINK_TITLE);
                await expect(linkElement).toHaveAttribute('data-gentics-aloha-repository', 'com.gentics.aloha.GCN.Page');
                await expect(linkElement).toHaveAttribute('data-gcn-target-label', LINK_TARGET_ITEM.name);
                await expect(linkElement).toHaveAttribute('data-gentics-aloha-object-id', `10007.${LINK_TARGET_ITEM.id}`);
                await expect(linkElement).toHaveAttribute('data-gcn-channelid', `${ITEM_NODE.id}`);
                await expect(linkElement).toHaveText(LINK_TEXT);
            });

            test('should show an alert and an inactive modal while IO error on opening a link editor', async ({ page }) => {
                const TEXT_CONTENT = 'Gen ';
                const LINK_TEXT = 'ticks';
                const LINK_ITEM = IMPORTER.get(PAGE_ONE);
                const ITEM_NODE = IMPORTER.get(NODE_MINIMAL);
                const LINK_TITLE = 'My Link Title';
                const LINK_TARGET = '_blank';
                const LINK_ANCHOR = 'test-anchor';
                const LINK_LANGUAGE = 'en';

                // Type content and select text for link
                await mainEditable.click();
                await mainEditable.clear();
                await mainEditable.fill(TEXT_CONTENT + LINK_TEXT);

                // Select text to make into link
                expect(await selectRangeIn(mainEditable, TEXT_CONTENT.length, TEXT_CONTENT.length + LINK_TEXT.length)).toBe(true);
                await createInternalLink(page, async (repoBrowser) => {
                    await repoBrowser.locator(`repository-browser-list[data-type="page"] [data-id="${LINK_ITEM.id}"] .item-checkbox label`).click();
                }, async (form) => {
                    await form.locator('[data-slot="url"] .anchor-input input').fill(LINK_ANCHOR);
                    await form.locator('[data-slot="title"] input').fill(LINK_TITLE);
                    await pickSelectValue(form.locator('[data-slot="target"]'), LINK_TARGET);
                    await form.locator('[data-slot="lang"] input').fill(LINK_LANGUAGE);
                });

                // Verify link was created
                const linkElement = mainEditable.locator('a');
                await expect(linkElement).toHaveAttribute('href', `/alohapage?real=newview&realid=${LINK_ITEM.id}&nodeid=${ITEM_NODE.id}`);
                await expect(linkElement).toHaveAttribute('hreflang', LINK_LANGUAGE);
                await expect(linkElement).toHaveAttribute('target', LINK_TARGET);
                await expect(linkElement).toHaveAttribute('title', LINK_TITLE);
                await expect(linkElement).toHaveAttribute('data-gentics-aloha-repository', 'com.gentics.aloha.GCN.Page');
                await expect(linkElement).toHaveAttribute('data-gcn-target-label', LINK_ITEM.name);
                await expect(linkElement).toHaveAttribute('data-gentics-aloha-object-id', `10007.${LINK_ITEM.id}`);
                await expect(linkElement).toHaveAttribute('data-gcn-channelid', `${ITEM_NODE.id}`);
                await expect(linkElement).toHaveText(LINK_TEXT);

                page.route((url) => matchesUrl(url, `/rest/page/load/${LINK_ITEM.id}`), (route) => {
                    route.abort('connectionreset');
                });

                await upsertLink(page, async () => {
                    await expect(findNotification(page)).toBeVisible();
                    await expect(page.locator('.modal-footer [data-action="confirm"] button[data-action="primary"]')).toHaveAttribute('disabled');
                }, 'secondary');
            });

            async function createLinkCopyPasteTest(page: Page, handler: () => Promise<void>): Promise<void> {
                const TEXT_CONTENT = 'Example Link';
                const TEMPLATE = IMPORTER.get(BASIC_TEMPLATE_ID) as Template;
                const TEMPLATE_TAGS = Object.keys(TEMPLATE.templateTags);

                // Copied tags are only created as new tags with this feature.
                // It is applied to the editor when the page is re-opened below.
                await IMPORTER.setupFeatures({
                    [Feature.COPY_TAGS]: true,
                });

                await test.step('Create internal link', async () => {
                    // Type content
                    await mainEditable.click();
                    await mainEditable.clear();
                    await mainEditable.fill(TEXT_CONTENT);

                    // Select text to make into link
                    expect(await selectTextIn(mainEditable, TEXT_CONTENT)).toBe(true);
                    await handler();
                });

                // We need to save the page first and re-open it,
                // as otherwise the links are not created as actual tags yet.
                await test.step('Save and re-open the page', async () => {
                    // Wait till properly saved
                    const saveReq = page.waitForResponse(matchRequest('POST', `/rest/page/save/${editingPage.id}`));
                    await editorAction(page, 'save');
                    const req = await saveReq;
                    const pageUpdate = await req.request().postDataJSON() as PageSaveRequest;

                    const tags = new Set<string>(Object.keys(pageUpdate.page.tags || {}));
                    // Remove template tags
                    TEMPLATE_TAGS.forEach((tagName) => tags.delete(tagName));

                    // Make sure we actually save only one link tag
                    expect(tags.size).toEqual(1);

                    // Wait till properly closed
                    await editorAction(page, 'close');
                    await page.locator('content-frame').waitFor({ state: 'detached' });

                    // Now open the page again
                    await openEditingPageInEditmode(page);
                });

                await test.step('Copy and paste the link', async () => {
                    // Select the text again
                    expect(await selectTextIn(mainEditable, TEXT_CONTENT)).toBe(true);

                    await mainEditable.press('ControlOrMeta+c');
                    await mainEditable.press('ArrowRight');
                    await mainEditable.press('Enter');
                    await mainEditable.press('ControlOrMeta+v');

                    // Wait for the content to be loaded and processed
                    await mainEditable.locator('img').waitFor({ state: 'detached' });
                    await page.waitForTimeout(1_000);

                    const linkIds = await mainEditable.evaluate((el) => {
                        return Array.from(el.querySelectorAll('a'))
                            .map((link) => link.getAttribute('data-gcn-tagid'));
                    });

                    expect(linkIds).toHaveLength(2);
                    expect(linkIds[0]).not.toEqual(linkIds[1]);

                    const saveReq = page.waitForRequest(matchRequest('POST', `/rest/page/save/${editingPage.id}`));
                    await editorAction(page, 'save');
                    const req = await saveReq;
                    const pageUpdate = await req.postDataJSON() as PageSaveRequest;

                    const tags = new Set<string>(Object.keys(pageUpdate.page.tags || {}));
                    // Remove template tags
                    TEMPLATE_TAGS.forEach((tagName) => tags.delete(tagName));

                    // Make sure we actually save 2 different tags
                    expect(tags.size).toEqual(2);
                });
            }

            // eslint-disable-next-line playwright/expect-expect
            test('should be possible to copy an internal link', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-18537',
                }],
            }, async ({ page }) => {
                const LINK_ITEM = IMPORTER.get(PAGE_ONE);
                await createLinkCopyPasteTest(page, async () => {
                    await createInternalLink(page, async (repoBrowser) => {
                        await repoBrowser.locator(`repository-browser-list[data-type="page"] [data-id="${LINK_ITEM.id}"] .item-checkbox label`).click();
                    }, async () => {
                        // nop
                    });
                });
            });

            // eslint-disable-next-line playwright/expect-expect
            test('should be possible to copy an external link', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-18537',
                }],
            }, async ({ page }) => {
                await createLinkCopyPasteTest(page, async () => {
                    await createExternalLink(page, async (form) => {
                        await form.locator('[data-slot="url"] .target-input input').fill('https://example.com');
                        await form.locator('[data-slot="title"] input').fill('A very interesting site');
                    });
                });
            });

            test('should be possible to insert a link with a keybind', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-18814',
                }],
            }, async ({ page }) => {
                const TEXT = 'Hello World';

                // Type and select text
                await mainEditable.click();
                await mainEditable.clear();
                await mainEditable.fill(TEXT);

                await mainEditable.press('ControlOrMeta+a');

                await mainEditable.press('Control+k');

                // Modal should be open now
                await expect(page.locator('gtx-dynamic-form-modal')).toBeVisible();
            });

            test('should be able to clear link parts', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-20240',
                }],
            }, async ({ page }) => {
                const TEXT_CONTENT = 'Hello ';
                const LINK_TEXT = 'World';
                const LINK_URL = 'http://example.com';
                const LINK_ANCHOR = 'example-anchor';
                const LINK_TITLE = 'Cool Title';
                const LINK_LANGUAGE = LANGUAGE_EN;

                // The link isn't part of the `content` tag itself, but gets extracted into its
                // own `gtxalohapagelink` tag (identifiable via its `anchor` part) when the page
                // is saved. See `cms-js-lib/src/main/js/page.js#getTagPartsFromLink`.
                function getLinkTagProperties(pageUpdate: PageSaveRequest): Record<string, StringTagPartProperty> {
                    const tags = pageUpdate.page.tags || {};
                    const linkTagName = Object.keys(tags).find((tagName) => tags[tagName]?.properties?.['anchor'] != null);
                    expect(linkTagName, 'Expected a link-tag with an "anchor" property to be present in the save payload').toBeTruthy();

                    return tags[linkTagName].properties as Record<string, StringTagPartProperty>;
                }

                async function reopenPageForEditing(): Promise<void> {
                    await editorAction(page, 'close');
                    await page.locator('content-frame').waitFor({ state: 'detached' });
                    await openEditingPageInEditmode(page);
                }

                async function saveAndGetLinkTagProperties(): Promise<Record<string, StringTagPartProperty>> {
                    const saveReq = page.waitForResponse(matchRequest('POST', `/rest/page/save/${editingPage.id}`));
                    await editorAction(page, 'save');
                    const res = await saveReq;
                    const data = await res.request().postDataJSON() as PageSaveRequest;
                    return getLinkTagProperties(data);
                }

                async function selectLinkAndOpenModal(): Promise<Locator> {
                    // Activate the editable first, as clicking the link in an inactive editable doesn't activate it.
                    await activateEditable(mainEditable);

                    const linkElement = mainEditable.locator('a');
                    await linkElement.click();

                    // After re-opening the page, the toolbar isn't guaranteed to be on the formatting tab
                    await selectEditorTab(page, 'formatting');
                    const insertLinkButton = findAlohaComponent(page, {
                        slot: 'insertLink',
                        action: 'secondary',
                        type: 'toggle-split-button',
                    });
                    await insertLinkButton.click();

                    const modal = page.locator('gtx-dynamic-form-modal');
                    await modal.waitFor();
                    return modal;
                }

                await test.step('Create link with all parts filled', async () => {
                    await mainEditable.click();
                    await mainEditable.clear();
                    await mainEditable.fill(TEXT_CONTENT + LINK_TEXT);

                    expect(await selectRangeIn(mainEditable, TEXT_CONTENT.length, TEXT_CONTENT.length + LINK_TEXT.length)).toBe(true);

                    await createExternalLink(page, async (form) => {
                        await form.locator('[data-slot="url"] .target-input input').fill(LINK_URL);
                        await form.locator('[data-slot="url"] .anchor-input input').fill(LINK_ANCHOR);
                        await form.locator('[data-slot="title"] input').fill(LINK_TITLE);
                        await form.locator('[data-slot="lang"] input').fill(LINK_LANGUAGE);
                    });

                    // Verify the link was created correctly, before it gets turned into an actual tag.
                    const linkElement = mainEditable.locator('a');
                    await expect(linkElement).toHaveAttribute('href', `${LINK_URL}#${LINK_ANCHOR}`);
                    await expect(linkElement).toHaveAttribute('hreflang', LINK_LANGUAGE);
                    await expect(linkElement).toHaveAttribute('title', LINK_TITLE);
                    await expect(linkElement).toHaveAttribute('data-gentics-gcn-anchor', LINK_ANCHOR);
                    await expect(linkElement).toHaveText(LINK_TEXT);
                });

                await test.step('Save and verify link properties are present in the save payload', async () => {
                    const properties = await saveAndGetLinkTagProperties();

                    expect(properties['anchor'].stringValue).toBe(LINK_ANCHOR);
                    expect(properties['title'].stringValue).toBe(LINK_TITLE);
                    expect(properties['language'].stringValue).toBe(LINK_LANGUAGE);
                    expect(properties['text'].stringValue).toBe(LINK_TEXT);
                });

                await test.step('Close and re-open the page', async () => {
                    await reopenPageForEditing();
                });

                await test.step('Select the link and clear anchor, title and language', async () => {
                    const modal = await selectLinkAndOpenModal();
                    const form = modal.locator('.form-wrapper');

                    // Sanity check that the previously saved values are actually loaded into the form.
                    await expect(form.locator('[data-slot="url"] .anchor-input input')).toHaveValue(LINK_ANCHOR);
                    await expect(form.locator('[data-slot="title"] input')).toHaveValue(LINK_TITLE);
                    await expect(form.locator('[data-slot="lang"] input')).toHaveValue(LINK_LANGUAGE);

                    await form.locator('[data-slot="url"] .anchor-input input').fill('');
                    await form.locator('[data-slot="title"] input').fill('');
                    await form.locator('[data-slot="lang"] input').fill('');

                    await clickModalAction(modal, 'confirm');
                });

                await test.step('Save and verify link properties are cleared in the save payload', async () => {
                    const properties = await saveAndGetLinkTagProperties();

                    expect(properties['anchor'].stringValue).toBe('');
                    expect(properties['title'].stringValue).toBe('');
                    expect(properties['language'].stringValue).toBe('');
                });

                await test.step('Close and re-open the page', async () => {
                    await reopenPageForEditing();
                });

                await test.step('Select the link and verify the fields are empty', async () => {
                    const modal = await selectLinkAndOpenModal();
                    const form = modal.locator('.form-wrapper');

                    await expect(form.locator('[data-slot="url"] .anchor-input input')).toHaveValue('');
                    await expect(form.locator('[data-slot="title"] input')).toHaveValue('');
                    await expect(form.locator('[data-slot="lang"] input')).toHaveValue('');
                });
            });

            async function createExternalLinkSaveAndReopen(page: Page, url: string): Promise<Locator> {
                const TEXT_CONTENT = 'Hello ';
                const LINK_TEXT = 'World';

                await mainEditable.click();
                await mainEditable.clear();
                await mainEditable.fill(TEXT_CONTENT + LINK_TEXT);

                expect(await selectRangeIn(mainEditable, TEXT_CONTENT.length, TEXT_CONTENT.length + LINK_TEXT.length)).toBe(true);

                await createExternalLink(page, async (form) => {
                    await form.locator('[data-slot="url"] .target-input input').fill(url);
                });

                // The link only becomes an actual `gtxalohapagelink` tag (rendered by the `gtx_alohalink` helper)
                // once the page is saved and loaded again.
                const saveReq = page.waitForResponse(matchRequest('POST', `/rest/page/save/${editingPage.id}`));
                await editorAction(page, 'save');
                await saveReq;
                await editorAction(page, 'close');
                await page.locator('content-frame').waitFor({ state: 'detached' });
                await openEditingPageInEditmode(page);

                const linkElement = mainEditable.locator('a');
                await expect(linkElement).toHaveText(LINK_TEXT);
                return linkElement;
            }

            test('should not add an empty anchor to a link without anchor', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-20359',
                }],
            }, async ({ page }) => {
                const LINK_URL = 'https://example.com/';

                const linkElement = await createExternalLinkSaveAndReopen(page, LINK_URL);

                await expect(linkElement).toHaveAttribute('href', LINK_URL);
                await expect(linkElement).not.toHaveAttribute('data-gentics-gcn-anchor');

                await test.step('Re-open the link dialog of the saved link and confirm it unchanged', async () => {
                    await linkElement.click();

                    const insertLinkButton = findAlohaComponent(page, {
                        slot: 'insertLink',
                        action: 'secondary',
                        type: 'toggle-split-button',
                    });
                    await insertLinkButton.click();

                    const modal = page.locator('gtx-dynamic-form-modal');
                    await expect(modal.locator('[data-slot="url"] .anchor-input input')).toHaveValue('');
                    await clickModalAction(modal, 'confirm');
                });

                await expect(linkElement).toHaveAttribute('href', LINK_URL);
                await expect(linkElement).not.toHaveAttribute('data-gentics-gcn-anchor');
            });

            for (const LINK_URL of ['mailto:info@example.com', 'tel:+49 1 234-567', '/relative/path.html']) {
                test(`should keep the external link "${LINK_URL}" after saving`, {
                    annotation: [{
                        type: 'ticket',
                        description: 'SUP-20359',
                    }],
                }, async ({ page }) => {
                    const linkElement = await createExternalLinkSaveAndReopen(page, LINK_URL);

                    await expect(linkElement).toHaveAttribute('href', LINK_URL);
                    await expect(linkElement).toHaveAttribute('data-gentics-gcn-url', encodeURIComponent(LINK_URL));
                });
            }

            test('should allow to clear the link target', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-20359',
                }],
            }, async ({ page }) => {
                const TEXT_CONTENT = 'Hello ';
                const LINK_TEXT = 'World';
                const LINK_URL = 'https://example.com/';
                const LINK_TARGET = '_blank';

                await mainEditable.click();
                await mainEditable.clear();
                await mainEditable.fill(TEXT_CONTENT + LINK_TEXT);

                expect(await selectRangeIn(mainEditable, TEXT_CONTENT.length, TEXT_CONTENT.length + LINK_TEXT.length)).toBe(true);

                await createExternalLink(page, async (form) => {
                    await form.locator('[data-slot="url"] .target-input input').fill(LINK_URL);

                    await pickSelectValue(form.locator('[data-slot="target"] gtx-select'), LINK_TARGET);
                });

                const linkElement = mainEditable.locator('a');
                await expect(linkElement).toHaveAttribute('target', LINK_TARGET);

                await test.step('Clear the target in the link dialog', async () => {
                    await linkElement.click();
                    await findAlohaComponent(page, {
                        slot: 'insertLink',
                        action: 'secondary',
                        type: 'toggle-split-button',
                    }).click();

                    const modal = page.locator('gtx-dynamic-form-modal');
                    await modal.locator('[data-slot="target"] gtx-select [data-action="clear"]').click();
                    await clickModalAction(modal, 'confirm');
                });

                await expect(linkElement).toHaveText(LINK_TEXT);
                await expect(linkElement).not.toHaveAttribute('target');
            });

            test('should not allow to clear the link target if the target part is required', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-20359',
                }],
            }, async ({ page }) => {
                const TEXT_CONTENT = 'Hello ';
                const LINK_TEXT = 'World';
                const LINK_URL = 'https://example.com/';
                const LINK_TARGET = '_blank';

                // `gtxalohapagelink`, which is the link tagtype used by the editor
                const construct = (await IMPORTER.client.construct.get(CONSTRUCT_ALOHA_LINK).send()).construct;
                const setTargetRequired = (required: boolean) => IMPORTER.client.construct.update(construct.id, {
                    parts: construct.parts.map((part) => part.keyword === 'target' ? { ...part, mandatory: required } : part),
                }).send();

                try {
                    await test.step('Make the target part required and re-open the page', async () => {
                        await setTargetRequired(true);
                        // The constructs are loaded when the page is opened
                        await editorAction(page, 'close');
                        await page.locator('content-frame').waitFor({ state: 'detached' });
                        await openEditingPageInEditmode(page);
                    });

                    await mainEditable.click();
                    await mainEditable.clear();
                    await mainEditable.fill(TEXT_CONTENT + LINK_TEXT);

                    expect(await selectRangeIn(mainEditable, TEXT_CONTENT.length, TEXT_CONTENT.length + LINK_TEXT.length)).toBe(true);

                    await createExternalLink(page, async (form) => {
                        await form.locator('[data-slot="url"] .target-input input').fill(LINK_URL);

                        const targetSelect = form.locator('[data-slot="target"]');
                        await expect(targetSelect.locator('gtx-select')).toBeVisible();
                        await pickSelectValue(targetSelect, LINK_TARGET);
                    });

                    await expect(mainEditable.locator('a')).toHaveAttribute('target', LINK_TARGET);
                } finally {
                    await setTargetRequired(construct.parts.find((part) => part.keyword === 'target')?.mandatory ?? false);
                }
            });

            test('should remove the target of a saved link when it is cleared', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-20359',
                }],
            }, async ({ page }) => {
                const TEXT_CONTENT = 'Hello ';
                const LINK_TEXT = 'World';
                const LINK_URL = 'https://example.com/';
                const LINK_TARGET = '_blank';

                // The link is only stored in the `gtxalohapagelink` tag once the page is saved,
                // and only rendered from it once the page is loaded again.
                async function saveAndReopen(): Promise<void> {
                    const saveReq = page.waitForResponse(matchRequest('POST', `/rest/page/save/${editingPage.id}`));
                    await editorAction(page, 'save');
                    await saveReq;
                    await editorAction(page, 'close');
                    await page.locator('content-frame').waitFor({ state: 'detached' });
                    await openEditingPageInEditmode(page);
                }

                await test.step('Create a link with a target and save it', async () => {
                    await mainEditable.click();
                    await mainEditable.clear();
                    await mainEditable.fill(TEXT_CONTENT + LINK_TEXT);

                    expect(await selectRangeIn(mainEditable, TEXT_CONTENT.length, TEXT_CONTENT.length + LINK_TEXT.length)).toBe(true);

                    await createExternalLink(page, async (form) => {
                        await form.locator('[data-slot="url"] .target-input input').fill(LINK_URL);
                        await pickSelectValue(form.locator('[data-slot="target"]'), LINK_TARGET);
                    });

                    await saveAndReopen();

                    const linkElement = mainEditable.locator('a');
                    await expect(linkElement).toHaveText(LINK_TEXT);
                    await expect(linkElement).toHaveAttribute('target', LINK_TARGET);
                });

                await test.step('Clear the target of the saved link', async () => {
                    const linkElement = mainEditable.locator('a');
                    await linkElement.click();
                    await findAlohaComponent(page, {
                        slot: 'insertLink',
                        action: 'secondary',
                        type: 'toggle-split-button',
                    }).click();

                    const modal = page.locator('gtx-dynamic-form-modal');
                    await modal.locator('[data-slot="target"] gtx-select [data-action="clear"]').click();
                    await clickModalAction(modal, 'confirm');

                    await expect(linkElement).not.toHaveAttribute('target');
                });

                await test.step('Save, re-open and check that the target is gone', async () => {
                    await saveAndReopen();

                    const linkElement = mainEditable.locator('a');
                    await expect(linkElement).toHaveText(LINK_TEXT);
                    await expect(linkElement).toHaveAttribute('href', LINK_URL);
                    await expect(linkElement).not.toHaveAttribute('target');
                });
            });
        });

        test.describe('Tables', () => {
            const SLOT_CELL_STYLE = 'tableCellStyle';
            const SLOT_CREATE_TABLE = 'createTable';
            const SLOT_TABLE_CAPTION = 'tableCaption';
            const ROW_COUNT = 3;
            const COLUMN_COUNT = 3;

            test('should be able to insert a table', async ({ page }) => {
                await editPageAndCreateTable(page);

                await expect(mainEditable.locator('table')).toBeVisible();
            });

            test('should not be able to style table without config', async ({ page }) => {
                await editPageAndCreateTable(page);

                const table = mainEditable.locator('table');
                await expect(table).toBeVisible();

                const topLeftCell = table.locator('.aloha-table-leftuppercorner');
                await topLeftCell.click();

                const styleToggle = findAlohaComponent(page, { slot: SLOT_CELL_STYLE });
                await expect(styleToggle).toBeDisabled();
            });

            test('should be able to style table with config', async ({ page }) => {
                const STYLE_NAME = 'table-style-1';

                await rerouteAlohaConfig(page, 'aloha-config-table-test.js');
                await editPageAndCreateTable(page);

                const table = mainEditable.locator('table');
                await expect(table).toBeVisible();

                const topLeftCell = table.locator('.aloha-table-leftuppercorner');
                await topLeftCell.click();

                const styleToggle = findAlohaComponent(page, { slot: SLOT_CELL_STYLE });
                await styleToggle.click();

                const styleOptionsContainer = findDynamicDropdown(page, SLOT_CELL_STYLE);
                const styleOptions = styleOptionsContainer.locator('.select-menu-entry');
                await expect(styleOptions).toHaveCount(8);

                const tableStyle = styleOptionsContainer.locator(`.select-menu-entry[data-id="${STYLE_NAME}"]`);
                await tableStyle.click();

                await expect(table).toContainClass(STYLE_NAME);
            });

            test('should be able to style column with config', async ({ page }) => {
                const STYLE_NAME = 'column-style-1';

                await rerouteAlohaConfig(page, 'aloha-config-table-test.js');
                await editPageAndCreateTable(page);

                const table = mainEditable.locator('table');
                const firstColumn = table.locator('.aloha-table-selectcolumn td:nth-child(2)');
                await firstColumn.click();

                const styleToggle = findAlohaComponent(page, { slot: SLOT_CELL_STYLE });
                await styleToggle.click();

                const styleOptionsContainer = findDynamicDropdown(page, SLOT_CELL_STYLE);
                const styleOptions = styleOptionsContainer.locator('.select-menu-entry');
                await expect(styleOptions).toHaveCount(4);

                const columnStyle = styleOptionsContainer.locator(`.select-menu-entry[data-id="${STYLE_NAME}"]`);
                await columnStyle.click();

                const cells = await mainEditable.locator('table tr:not(.aloha-table-selectcolumn) td:not(.aloha-table-selectrow):nth-child(2)').all();

                expect(cells).toHaveLength(COLUMN_COUNT);
                for (const cell of cells) {
                    await expect(cell).toContainClass(STYLE_NAME);
                }
            });

            test('should be able to style row with config', async ({ page }) => {
                const STYLE_NAME = 'row-style-1';

                await rerouteAlohaConfig(page, 'aloha-config-table-test.js');
                await editPageAndCreateTable(page);

                const table = mainEditable.locator('table');
                const firstRow = table.locator('tr:nth-child(2) .aloha-table-selectrow');
                await firstRow.click();

                const styleToggle = findAlohaComponent(page, { slot: SLOT_CELL_STYLE });
                await styleToggle.click();

                const styleOptionsContainer = findDynamicDropdown(page, SLOT_CELL_STYLE);
                const styleOptions = styleOptionsContainer.locator('.select-menu-entry');
                await expect(styleOptions).toHaveCount(4);

                const rowStyle = styleOptionsContainer.locator(`.select-menu-entry[data-id="${STYLE_NAME}"]`);
                await rowStyle.click();

                const cells = await mainEditable.locator('table tr:not(.aloha-table-selectcolumn):nth-child(2) td:not(.aloha-table-selectrow)').all();

                expect(cells).toHaveLength(ROW_COUNT);
                for (const cell of cells) {
                    await expect(cell).toContainClass(STYLE_NAME);
                }
            });

            test('should change scope to tables when adding a caption', async ({ page }) => {
                await rerouteAlohaConfig(page, 'aloha-config-table-test.js');
                await editPageAndCreateTable(page);

                await findAlohaComponent(page, { slot: SLOT_TABLE_CAPTION }).click();

                const tableTab = page.locator('gtx-page-editor-tabs button[data-id="table"]');

                await expect(tableTab).toContainClass('active');
            });

            test('should apply alignments to selected table cells only', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-19751',
                }],
            }, async ({ page }) => {
                const SLOT_ALIGN = 'alignMenu';
                const COLUMN_INDEX = 0;
                const ROW_INDEX = 1;
                const CELL_ROW_INDEX = 2;
                const CELL_COLUMN_INDEX = 0;

                // Matrix of the expected `text-align` value for each cell (`[row][column]`)
                const expected: string[][] = Array.from({ length: ROW_COUNT }, () => Array.from({ length: COLUMN_COUNT }, () => ''));

                await addTemporaryAlohaPlugin(page, ['common/table', 'common/align']);
                await editPageAndCreateTable(page);

                const table = mainEditable.locator('table');
                await expect(table).toBeVisible();

                const rows = table.locator('tr:not(.aloha-table-selectcolumn)');
                await expect(rows).toHaveCount(ROW_COUNT);

                function findCell(row: number, column: number): Locator {
                    return rows.nth(row).locator('td:not(.aloha-table-selectrow)').nth(column);
                }

                async function applyAlignment(alignment: string): Promise<void> {
                    await selectEditorTab(page, 'formatting');
                    await findAlohaComponent(page, { slot: SLOT_ALIGN }).click();
                    await findDynamicDropdown(page, SLOT_ALIGN).locator(`.select-menu-entry[data-id="${alignment}"]`).click();
                }

                async function verifyAlignments(): Promise<void> {
                    for (let row = 0; row < ROW_COUNT; row++) {
                        for (let column = 0; column < COLUMN_COUNT; column++) {
                            const cell = findCell(row, column);
                            // Check the inline style, as the computed `text-align` would be inherited by the content
                            await expect.poll(
                                () => cell.evaluate((el: HTMLElement) => el.style.textAlign),
                                { message: `text-align of cell [${row}, ${column}]` },
                            ).toBe(expected[row][column]);
                            // The alignment has to be applied to the cell itself, not to the content
                            await expect(cell.locator('[style*="text-align"]')).toHaveCount(0);
                        }
                    }
                }

                await test.step('Align a column', async () => {
                    await table.locator('.aloha-table-selectcolumn td').nth(COLUMN_INDEX + 1).click();
                    await applyAlignment('center');

                    for (let row = 0; row < ROW_COUNT; row++) {
                        expected[row][COLUMN_INDEX] = 'center';
                    }
                    await verifyAlignments();
                });

                await test.step('Align a row', async () => {
                    await rows.nth(ROW_INDEX).locator('.aloha-table-selectrow').click();
                    await applyAlignment('right');

                    for (let column = 0; column < COLUMN_COUNT; column++) {
                        expected[ROW_INDEX][column] = 'right';
                    }
                    await verifyAlignments();
                });

                await test.step('Align a single cell', async () => {
                    await findCell(CELL_ROW_INDEX, CELL_COLUMN_INDEX).locator('.aloha-table-cell-editable').click();
                    await applyAlignment('justify');

                    expected[CELL_ROW_INDEX][CELL_COLUMN_INDEX] = 'justify';
                    await verifyAlignments();
                });
            });

            async function editPageAndCreateTable(page) {
                editingPage = IMPORTER.get(PAGE_ONE);

                await openEditingPageInEditmode(page);
                await mainEditable.click();
                await mainEditable.clear();

                await selectEditorTab(page, 'insert');
                await findAlohaComponent(page, { slot: SLOT_CREATE_TABLE }).click();
                const dropdown = findDynamicDropdown(page, SLOT_CREATE_TABLE);

                await dropdown.locator(`gtx-table-size-select .grid-row:nth-child(${ROW_COUNT}) .cell:nth-child(${COLUMN_COUNT})`).click();
            }
        });

        test.describe('Constructs', () => {
            test.beforeEach(async ({ page }) => {
                editingPage = IMPORTER.get(PAGE_ONE);
                await openEditingPageInEditmode(page);
            });

            /*
             * Aloha's block drag is wired via jQuery UI's `.draggable()` (see `ui-draggable-disabled`
             * check in gcn-block.js and Aloha's `block/dragbehavior` module). jQuery UI Draggable
             * only reacts to native mouse events (mousedown/mousemove/mouseup) and ignores the
             * HTML5 drag events that Playwright's `locator.dragTo()` dispatches, which is why the
             * earlier `dragTo()`-based attempt did literally nothing. We therefore drive the drag
             * manually via `page.mouse`, with:
             *  (1) `boundingBox()` for main-viewport coordinates
             *      (the editable lives inside an iframe — `getBoundingClientRect()` would be iframe-local
             *      and off by the iframe offset)
             *  (2) a small initial nudge to clear jQuery UI's distance threshold
             *  (3) several intermediate `mousemove` steps so the Sortable reorder logic actually runs while
             *      the pointer travels to the drop target.
             */
            test('should be able to move a construct between two existing ones', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-19961',
                }],
            }, async ({ page }) => {
                const TEST_IMAGE = IMPORTER.get(IMAGE_ONE);

                // Clear the content
                await mainEditable.click();
                await mainEditable.clear();

                await selectEditorTab(page, 'gtx.constructs');
                const toolbar = page.locator('content-frame gtx-editor-toolbar');
                const controls = toolbar.locator('gtx-construct-controls');
                const category = controls.locator(`.construct-category[data-global-id="${CONSTRUCT_CATEGORY_TESTS}"]`);

                let imageCounter = 1;
                async function createImageTag(): Promise<void> {
                    await test.step(`Create Image ${imageCounter++}`, async () => {
                        const createReq = waitForResponseFrom(page, 'POST', `/rest/page/newtag/${editingPage.id}`);
                        const dropdown = await openContext(category);
                        await dropdown.locator(`[data-global-id="${CONSTRUCT_TEST_IMAGE}"]`).click();
                        await createReq;

                        const block = mainEditable.locator('.GENTICS_block').last();
                        await block.locator('.gcn-construct-button-edit').click();

                        const modal = page.locator('gtx-tag-editor-modal');
                        await expect(modal.locator('xpath=ancestor::gtx-dynamic-modal').locator('> .gtx-modal-dialog')).toContainClass('visible');
                        const editor = modal.locator('file-or-image-url-tag-property-editor');
                        await editor.locator('gtx-browse-box [data-action="browse"]').click();

                        const repoBrowser = page.locator('repository-browser');
                        const images = findRepoBrowserList(repoBrowser, ITEM_TYPE_IMAGE);
                        const targetImage = findRepoBrowserItem(images, TEST_IMAGE.id);
                        await targetImage.locator('gtx-checkbox label').click();
                        await clickModalAction(repoBrowser, 'confirm');

                        const renderReq = waitForResponseFrom(page, 'POST', '/rest/page/renderTag/*');
                        await modal.locator('[data-action="confirm"] button').click();
                        await renderReq;
                    });
                }

                await createImageTag();
                await createImageTag();
                await createImageTag();

                await test.step('Move image', async () => {
                    const blocks = mainEditable.locator('.GENTICS_block');

                    const idsBefore = await Promise.all((await blocks.all()).map((loc) => loc.getAttribute('id')));

                    const originImage = blocks.last();
                    const targetImage = blocks.first();

                    const blockId = await originImage.getAttribute('id');
                    // Make sure the origin handle is initialized and in view before grabbing it.
                    await originImage.hover();
                    const handle = originImage.locator('.aloha-block-handle .gcn-construct-drag-handle');
                    await handle.scrollIntoViewIfNeeded();

                    // `boundingBox()` returns coordinates relative to the main-frame viewport,
                    // which is what `page.mouse` operates in — even though the elements live
                    // inside the editor iframe.
                    const handleBox = await handle.boundingBox();
                    const targetBox = await targetImage.boundingBox();
                    expect(handleBox).not.toBeNull();
                    expect(targetBox).not.toBeNull();

                    const startX = handleBox.x + handleBox.width / 2;
                    const startY = handleBox.y + handleBox.height / 2;
                    // Aim for the middle of the target block — Aloha decides "insert before/after"
                    // based on where the pointer sits relative to the block centre. Edges are
                    // brittle (scroll/overlap).
                    const endX = targetBox.x + targetBox.width / 2;
                    const endY = targetBox.y + targetBox.height / 2;

                    await page.mouse.move(startX, startY);
                    await page.mouse.down();
                    // Small initial nudge to clear jQuery UI Draggable's distance threshold.
                    await page.mouse.move(startX + 6, startY + 6, { steps: 5 });
                    // Travel to the target with enough intermediate mousemove events for
                    // Sortable's reorder hit-tests to fire along the way.
                    await page.mouse.move(endX, endY, { steps: 25 });
                    // Brief pause so Aloha can settle the drop indicator before mouseup.
                    // eslint-disable-next-line playwright/no-wait-for-timeout
                    await page.waitForTimeout(150);
                    await page.mouse.up();

                    const idsAfter = await Promise.all((await blocks.all()).map((loc) => loc.getAttribute('id')));

                    // IDs should have changed
                    expect(idsBefore).not.toStrictEqual(idsAfter);
                    await expect(blocks.last()).not.toHaveAttribute('id', blockId);
                });
            });

            test('should render new tag after inserting into editable', async ({ page }) => {
                // Clear the content
                await mainEditable.click();
                await mainEditable.clear();

                await selectEditorTab(page, 'gtx.constructs');
                const toolbar = page.locator('content-frame gtx-editor-toolbar');
                const controls = toolbar.locator('gtx-construct-controls');
                const category = controls.locator(`.construct-category[data-global-id="${CONSTRUCT_CATEGORY_TESTS}"]`);

                const createReq = waitForResponseFrom(page, 'POST', `/rest/page/newtag/${editingPage.id}`);
                const renderReq = waitForResponseFrom(page, 'POST', '/rest/page/renderTag/*');
                const dropdown = await openContext(category);
                await dropdown.locator(`[data-global-id="${CONSTRUCT_TEST_IMAGE}"]`).click();

                const createResponse = await createReq;
                const createResponseBody = await createResponse.json();
                const tagName = createResponseBody.tag.name;

                const renderBody = (await renderReq).request().postDataJSON() as CmsPage<Raw>;
                const postedEditableContent = (renderBody.tags['content'].properties.text as StringTagPartProperty).stringValue;
                expect(postedEditableContent).toContain(`<node ${tagName}>`);
            });

            async function testEditButton(page: Page, tagId: string, showButton: boolean): Promise<void> {
                // Clear the content
                await mainEditable.click();
                await mainEditable.clear();

                await selectEditorTab(page, 'gtx.constructs');
                const toolbar = page.locator('content-frame gtx-editor-toolbar');
                const controls = toolbar.locator('gtx-construct-controls');
                const category = controls.locator(`.construct-category[data-global-id="${CONSTRUCT_CATEGORY_TESTS}"]`);

                const renderUrl = '/rest/page/renderTag/*';
                const createReq = waitForResponseFrom(page, 'POST', `/rest/page/newtag/${editingPage.id}`);
                const renderReq = waitForResponseFrom(page, 'POST', renderUrl);
                const dropdown = await openContext(category);
                await dropdown.locator(`[data-global-id="${tagId}"]`).click();
                const createResponse = await createReq;
                const createResponseBody = await createResponse.json();
                const tagName = createResponseBody.tag.name;
                await renderReq;

                const editButton = mainEditable.locator(`.aloha-block[data-gcn-tagname="${tagName}"] .aloha-block-handle .gcn-construct-button-edit`);
                if (showButton) {
                    await editButton.waitFor();
                    await expect(editButton).toBeVisible();
                } else {
                    await expect(editButton).not.toBeAttached();
                }
            }

            // eslint-disable-next-line playwright/expect-expect
            test('should render an editable tag with edit button', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-19578',
                }],
            }, async ({ page }) => {
                await testEditButton(page, CONSTRUCT_TEST_SELECT_COLOR, true);
            });

            // eslint-disable-next-line playwright/expect-expect
            test('should render a hidden tag with no edit button', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-19578',
                }],
            }, async ({ page }) => {
                await testEditButton(page, CONSTRUCT_TEST_SELECT_COLOR_HIDDEN, false);
            });

            // eslint-disable-next-line playwright/expect-expect
            test('should render an inline tag with no edit button', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-19578',
                }],
            }, async ({ page }) => {
                await testEditButton(page, CONSTRUCT_TEST_SELECT_COLOR_INLINE, false);
            });

            // eslint-disable-next-line playwright/expect-expect
            test('should render a non-editable tag with no edit button', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-19578',
                }],
            }, async ({ page }) => {
                await testEditButton(page, CONSTRUCT_TEST_SELECT_COLOR_UNEDITABLE, false);
            });

            /** Inserts the letter multi-select tag, opens its tag-editor and the options dropdown. */
            async function openLetterMultiSelect(page: Page): Promise<Locator> {
                // Clear the content
                await mainEditable.click();
                await mainEditable.clear();

                await selectEditorTab(page, 'gtx.constructs');
                const toolbar = page.locator('content-frame gtx-editor-toolbar');
                const controls = toolbar.locator('gtx-construct-controls');
                const category = controls.locator(`.construct-category[data-global-id="${CONSTRUCT_CATEGORY_TESTS}"]`);

                const createReq = waitForResponseFrom(page, 'POST', `/rest/page/newtag/${editingPage.id}`);
                const renderReq = waitForResponseFrom(page, 'POST', '/rest/page/renderTag/*');
                const dropdown = await openContext(category);
                await dropdown.locator(`[data-global-id="${CONSTRUCT_TEST_SELECT_LETTERS}"]`).click();
                const createResponse = await createReq;
                const createResponseBody = await createResponse.json();
                const tagName = createResponseBody.tag.name;
                await renderReq;

                await mainEditable.locator(`.aloha-block[data-gcn-tagname="${tagName}"] .aloha-block-handle .gcn-construct-button-edit`).click();

                const modal = page.locator('gtx-tag-editor-modal');
                await expect(modal.locator('xpath=ancestor::gtx-dynamic-modal').locator('> .gtx-modal-dialog')).toContainClass('visible');

                return openContext(modal.locator('select-tag-property-editor gtx-dropdown-list'));
            }

            function findLetterOption(options: Locator, letter: string): Locator {
                return options.locator('.select-option').filter({
                    has: options.page().locator('.option-label', { hasText: new RegExp(`^${letter}$`) }),
                });
            }

            test('should scroll to the first matching option when typing a letter in a multi-select', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-20523',
                }],
            }, async ({ page }) => {
                const options = await openLetterMultiSelect(page);
                const optionU = findLetterOption(options, 'U');
                // The list is longer than the viewport, so the option is initially scrolled out of view
                await expect(optionU).not.toBeInViewport();

                // The keyboard navigation of the opened dropdown is handled by the select itself (its focusable box),
                // so it has to have the focus. Otherwise the typed letter would never reach it.
                const selectBox = page.locator('gtx-tag-editor-modal select-tag-property-editor gtx-select gtx-form-element-container .box-wrapper');
                await expect(selectBox, 'The select of the opened dropdown should have the focus').toBeFocused();

                await page.keyboard.press('u');
                await expect(optionU).toContainClass('active');
                await expect(optionU).toBeInViewport();
            });

            test('should keep the keyboard navigation of a multi-select after clicking an option', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-20523',
                }],
            }, async ({ page }) => {
                const options = await openLetterMultiSelect(page);
                await findLetterOption(options, 'B').locator('.option-label').click();

                const optionU = findLetterOption(options, 'U');
                await expect(optionU).not.toBeInViewport();

                await page.keyboard.press('u');
                await expect(optionU).toBeInViewport();
            });

            test('should render the drag-handle correctly', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-19984',
                }],
            }, async ({ page }) => {
                // Clear the content
                await activateEditable(mainEditable);
                await mainEditable.clear();

                await selectEditorTab(page, 'gtx.constructs');
                const toolbar = page.locator('content-frame gtx-editor-toolbar');
                const controls = toolbar.locator('gtx-construct-controls');
                const category = controls.locator(`.construct-category[data-global-id="${CONSTRUCT_CATEGORY_TESTS}"]`);

                await test.step('Insert new tag', async () => {
                    const dropdown = await openContext(category);
                    await dropdown.locator(`[data-global-id="${CONSTRUCT_TEST_IMAGE}"]`).click();
                    const alohaBlock = mainEditable.locator('.aloha-block[data-gcn-tagname]');
                    await expect(alohaBlock).toHaveClass(/ui-draggable/);
                    const dragHandle = alohaBlock.locator('.aloha-block-handle .gcn-construct-drag-handle');
                    // After inserting a tag, the drag-handle should be displayed
                    await expect(dragHandle).toBeVisible();
                });

                await test.step('Save, and re-open the page', async () => {
                    // Save the page, close it, open it again
                    // Wait for the save to be done, as otherwise closing would prompt to discard the changes
                    const saveReq = page.waitForResponse(matchRequest('POST', `/rest/page/save/${editingPage.id}`));
                    await editorAction(page, 'save');
                    await saveReq;
                    await editorAction(page, 'close');
                    // Wait until content-frame is actually closed before trying to go to edit-mode
                    await page.locator('content-frame').waitFor({ state: 'detached' });
                    await openEditingPageInEditmode(page);

                    // We can't reuse the locator from the other step, as it's a new iframe
                    const alohaBlock = mainEditable.locator('.aloha-block[data-gcn-tagname]');
                    await expect(alohaBlock).toHaveClass(/ui-draggable/);
                    const dragHandle = alohaBlock.locator('.aloha-block-handle .gcn-construct-drag-handle');
                    // After inserting a tag, the drag-handle should be displayed
                    await expect(dragHandle).toBeVisible();
                });
            });

            test('should show delete dialogs correctly', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-19595',
                }],
            }, async ({ page }) => {
                // Mark as slow, since we have a lot of timeouts/waits since we hold down a key for prolonged time.
                test.slow();

                await activateEditable(mainEditable);
                await mainEditable.fill('text before');
                expect(await selectRangeIn(mainEditable, 11, 11)).toEqual(true);

                await selectEditorTab(page, 'gtx.constructs');
                const toolbar = page.locator('content-frame gtx-editor-toolbar');
                const controls = toolbar.locator('gtx-construct-controls');
                const category = controls.locator(`.construct-category[data-global-id="${CONSTRUCT_CATEGORY_TESTS}"]`);

                await test.step('Add first tag', async () => {
                    const dropdown = await openContext(category);
                    await dropdown.locator(`[data-global-id="${CONSTRUCT_TEST_IMAGE}"]`).click();
                });

                const alohaBlock = mainEditable.locator('.aloha-block[data-gcn-tagname]');
                // Wait for the attribute to be there
                await expect(alohaBlock).toHaveAttribute('data-aloha-block-id');
                const alohaBlockName = await alohaBlock.getAttribute('data-gcn-tagname');
                // Check the value. We also need it later on
                // eslint-disable-next-line playwright/prefer-web-first-assertions
                expect(alohaBlockName).toBeTruthy();

                // Enter text after the tag
                await mainEditable.pressSequentially('text after');

                const dialog = page.locator('gtx-modal-dialog');
                const pressableKeys = ['Space', 'Enter', 'a', 'Delete'];

                async function checkKeys(end: number | null): Promise<void> {
                    for (const key of pressableKeys) {
                        await test.step(`Key "${key}" should only open one dialog`, async () => {
                            // Select all of the content
                            await mainEditable.click();
                            expect(await selectRangeIn(mainEditable, 0, end)).toEqual(true);
                            // Single press
                            await mainEditable.press(key);

                            // Check the dialog
                            await expect(dialog).toBeVisible();
                            await expect(dialog).toHaveCount(1);
                            await expect(dialog.locator('.modal-content')).toContainText(alohaBlockName);

                            // Dismiss the dialog
                            await dialog.locator('.modal-footer gtx-button').first().click();
                            await expect(dialog).not.toBeAttached();

                            // Select again, since it lost focus due to dismissing
                            await mainEditable.click();
                            expect(await selectRangeIn(mainEditable, 0, end)).toEqual(true);

                            // Holding down the key for 2sec
                            await page.keyboard.down(key);
                            // eslint-disable-next-line playwright/no-wait-for-timeout
                            await page.waitForTimeout(2_000);
                            await page.keyboard.up(key);

                            // Check the dialog
                            await expect(dialog).toBeVisible();
                            await expect(dialog).toHaveCount(1);
                            await expect(dialog.locator('.modal-content')).toContainText(alohaBlockName);

                            // Dismiss the dialog
                            await dialog.locator('.modal-footer gtx-button').first().click();
                            await expect(dialog).not.toBeAttached();
                        });
                    }
                }

                await checkKeys(null);

                await test.step('Add another tag', async () => {
                    // Any large number will do, to get to the end
                    expect(await selectRangeIn(mainEditable, 10_000, 10_000)).toEqual(true);
                    const dropdown = await openContext(category);
                    await dropdown.locator(`[data-global-id="${CONSTRUCT_TEST_IMAGE}"]`).click();
                });

                // Check again now
                await checkKeys(14);
            });

            test('should insert and handle inline tags correctly', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-20135',
                }],
            }, async ({ page }) => {
                await activateEditable(mainEditable);
                await mainEditable.press('Enter');
                await mainEditable.fill('text beforetextafter');
                await expect(mainEditable.locator('p')).toHaveCount(1);
                expect(await selectRangeIn(mainEditable, 11, 11)).toEqual(true);

                await selectEditorTab(page, 'gtx.constructs');
                const toolbar = page.locator('content-frame gtx-editor-toolbar');
                const controls = toolbar.locator('gtx-construct-controls');
                const category = controls.locator(`.construct-category[data-global-id="${CONSTRUCT_CATEGORY_TESTS}"]`);

                await test.step('Add tag', async () => {
                    const dropdown = await openContext(category);
                    await dropdown.locator(`[data-global-id="${CONSTRUCT_TEST_INLINE_TEXT}"]`).click();
                });

                const actualMainEditable = mainEditable.first();

                // The placeholder should be a span, since that's what the element is gonna be
                const placeholder = actualMainEditable.locator('.gcn-tag-insert-placeholder');
                await expect(placeholder).toBeVisible();
                expect(await placeholder.evaluate((el) => el.nodeName)).toEqual('SPAN');

                await expect(actualMainEditable.locator('span[contenteditable]')).toBeAttached();
                // placeholder should be removed once the element has been added
                await expect(placeholder).not.toBeAttached();

                // It should still only have one paragraph - Just because we added a tag shouldn't split the content
                await expect(actualMainEditable.locator('p')).toHaveCount(1);
            });
        });
        test.describe('Character Picker', () => {
            const SLOT_CHARACTER_GRID = 'characterPicker';
            const CHARACTER_CELL = '.symbol-grid-cell';

            test('should display available characters and character should have a title', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-19600',
                }],
            }, async ({ page }) => {
                await editPageAndOpenCharacterGrid(page);

                const characterCells = page.locator(CHARACTER_CELL);

                await expect(characterCells.first()).toBeVisible();

                for (const character of await characterCells.all()) {
                    await expect(character).toHaveAttribute('title');
                }
            });

            test('should be able to select a icon character', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-19600',
                }],
            }, async ({ page }) => {
                await editPageAndOpenCharacterGrid(page);

                const characterCells = page.locator(CHARACTER_CELL);
                // select a 'regular' icon in that case the last in the roster
                // and check that it does not have an icon tag as a child
                const lastCharacterCell = characterCells.last();
                const lastCharacter = lastCharacterCell.locator('.symbol-grid-cell-content');
                const lastCharacterContent = await lastCharacter.textContent();

                await expect(lastCharacterCell.locator('icon')).not.toBeAttached();

                // select an 'invisible' icon like non-breaking space
                // and check if it has an icon tag as a child

                const nonBreakingSpaceCell = page.locator(`${CHARACTER_CELL}[title="Non-breaking space"]`);
                const nonBreakingSpaceCharacter = nonBreakingSpaceCell.locator('icon');

                await expect(nonBreakingSpaceCharacter).toBeVisible();

                // click on the 'regular' icon and check the content of the editor input
                await lastCharacter.click();

                await expect(mainEditable).toContainText(lastCharacterContent ?? '');

                // click on the non-breaking space symbol and check the content  of the editor input
                await clearEditable();
                await openCharacterGrid(page);

                await nonBreakingSpaceCell.click();

                await expect(mainEditable).toContainText(' ');
            });

            async function editPageAndOpenCharacterGrid(page) {
                await addTemporaryAlohaPlugin(page, 'common/characterpicker');
                editingPage = IMPORTER.get(PAGE_ONE);

                await openEditingPageInEditmode(page);
                await clearEditable();

                await openCharacterGrid(page);
            }

            async function openCharacterGrid(page) {
                await selectEditorTab(page, 'insert');
                await findAlohaComponent(page, { slot: SLOT_CHARACTER_GRID }).click();
            }

            async function clearEditable() {
                await mainEditable.click();
                await mainEditable.clear();
            }
        });

        test.describe('Text Color', () => {
            test.beforeEach(() => {
                editingPage = IMPORTER.get(PAGE_ONE);
            });

            test('should be able to select a palette color correctly', {
                annotation: [{
                    type: 'ticket',
                    description: 'SUP-19852',
                }],
            }, async ({ page }) => {
                const FIRST_COLOR = 'blue';
                const SECOND_COLOR = '#f00';

                await overwriteAlohaConfigWith(page, `
                    Aloha.settings.plugins ??= {};
                    Aloha.settings.plugins.textcolor = {
                        config: {
                            color: {
                                enabled: true,
                                palette: ${JSON.stringify([FIRST_COLOR, SECOND_COLOR])},
                            }
                        }
                    };
                `);
                await openEditingPageInEditmode(page);

                // Select the text
                await test.step('Fill content', async () => {
                    await mainEditable.click();
                    await mainEditable.fill('Some text');
                    await mainEditable.press('ControlOrMeta+a');
                });

                let textColorButton: Locator;
                let pickerDropdown: Locator;

                await test.step('Open text-color picker', async () => {
                    // Open the dropdown
                    await selectEditorTab(page, 'formatting');
                    textColorButton = findAlohaComponent(page, { slot: 'textColor', type: 'context-button' });
                    await textColorButton.click();
                    pickerDropdown = findDynamicDropdown(page, 'textColor');
                    await expect(pickerDropdown).toBeVisible();
                });

                let dropdownConfirm: Locator;
                let firstColorEntry: Locator;
                let secondColorEntry: Locator;

                await test.step('Apply the first color', async () => {
                    const colorPicker = pickerDropdown.locator('gtx-aloha-color-picker-renderer');
                    // The clear button + the two colors we defined
                    await expect(colorPicker.locator('.palette-wrapper .palette-entry')).toHaveCount(3);
                    // The blue color from the config
                    firstColorEntry = colorPicker.locator('.palette-wrapper .palette-entry[data-value="#0000ffff"]');
                    await expect(firstColorEntry).toBeVisible();
                    secondColorEntry = colorPicker.locator('.palette-wrapper .palette-entry[data-value="#ff0000ff"]');
                    await expect(secondColorEntry).toBeVisible();

                    await firstColorEntry.click();
                    dropdownConfirm = pickerDropdown.locator('.context-menu-header .header-confirm-button');
                    await dropdownConfirm.click();

                    // Verify it has applied the color correctly
                    await expect(mainEditable.locator('span')).toHaveCSS('color', 'rgb(0, 0, 255)');
                });

                await test.step('Apply the second color', async () => {
                    await mainEditable.click();
                    await mainEditable.press('ControlOrMeta+a');
                    await textColorButton.click();

                    // First one should be marked as active
                    await expect(firstColorEntry).toContainClass('active');

                    await secondColorEntry.click();
                    await dropdownConfirm.click();

                    // Verify it has applied the color correctly
                    await expect(mainEditable.locator('span')).toHaveCSS('color', 'rgb(255, 0, 0)');
                });
            });
        });
    });

    test('should load edit mode correctly when switching from preview mode', {
        annotation: [{
            type: 'ticket',
            description: 'SUP-19297',
        }],
    }, async ({ page }) => {
        // Setup aloha-page listener
        let calls = 0;
        page.route((url) => matchesUrl(url, '/alohapage'), async (route) => {
            if (route.request().method() === 'GET') {
                calls++;
                // Delay by 3 seconds to emulate rendering
                await wait(3_000);
            }
            return route.continue();
        });

        // Open page in preview
        const list = findList(page, ITEM_TYPE_PAGE);
        const item = findItem(list, IMPORTER.get(PAGE_ONE).id);
        await item.locator('.item-primary .item-name-only').click();

        // Wait for preview to be loaded completely
        const iframe = page.locator('content-frame iframe.master-frame[loaded="true"]');
        await iframe.waitFor({ timeout: 60_000 });
        await iframe.contentFrame().locator('main').waitFor({ timeout: 60_000 });

        // Now open edit-mode and wait for it to load
        await editorAction(page, 'edit');
        await iframe.waitFor({ timeout: 60_000 });
        await iframe.contentFrame().locator('main .container [contenteditable="true"]').waitFor({ timeout: 60_000 });

        expect(calls).toEqual(2);
    });

    test('should load constructs correctly when switching to edit mode', {
        annotation: {
            type: 'ticket',
            description: 'SUP-17542',
        },
    }, async ({ page }) => {
        // Admin request which shouldn't be used/called
        let adminEndpointCalled = false;
        onRequest(page, matchRequest('POST', '/rest/construct'), () => {
            adminEndpointCalled = true;
        });

        // Regular endpoint which should be used
        const constructLoadRequest = waitForResponseFrom(page, 'GET', '/rest/construct', {
            params: {
                nodeId: IMPORTER.get(NODE_MINIMAL).id.toString(),
                pageId: IMPORTER.get(PAGE_ONE).id.toString(),
            },
        });

        // Setup page for editing
        const list = findList(page, ITEM_TYPE_PAGE);
        const item = findItem(list, IMPORTER.get(PAGE_ONE).id);
        await itemAction(item, 'edit');

        // Switch to preview mode first
        // Wait for editor to be ready
        const iframe = page.locator('content-frame iframe.master-frame[loaded="true"]');
        await iframe.waitFor({ timeout: 60_000 });
        const editor = iframe.contentFrame().locator('main .container [contenteditable="true"]');
        await editor.waitFor({ timeout: 60_000 });

        // Wait for subscriptions to be set up
        await page.waitForTimeout(2000);

        await constructLoadRequest;
        expect(adminEndpointCalled).toBe(false);

        // Click in editor to activate constructs
        await editor.click();

        // Switch to constructs tab
        await selectEditorTab(page, TAB_ID_CONSTRUCTS);

        // Verify constructs are loaded
        const controls = page.locator('content-frame gtx-page-editor-controls');
        const noConstructs = controls.locator('gtx-construct-controls .no-constructs');
        await expect(noConstructs).toBeHidden();

        const constructCategories = controls.locator('gtx-construct-controls .groups-container .construct-category');
        await expect(constructCategories).toHaveCount(2);
    });
});
