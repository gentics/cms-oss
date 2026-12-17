import {
    Construct,
    Form,
    NodeFeature,
    Page as CmsPage,
    TagPartType,
    TagPropertyType,
    Template,
    Variant,
} from '@gentics/cms-models';
import {
    BASIC_TEMPLATE_ID,
    EntityImporter,
    FORM_ONE,
    FormImportData,
    IMPORT_ID,
    isVariant,
    ITEM_TYPE_PAGE,
    LANGUAGE_DE,
    loginWithForm,
    navigateToApp,
    NODE_MINIMAL,
    PAGE_ONE,
    TestSize,
} from '@gentics/e2e-utils';
import { expect, FrameLocator, Page, test } from '@playwright/test';
import { AUTH } from './common';
import { findItem, findList, openPageForEditing, selectNode } from './helpers';

/**
 * Pages which embed a form, that has no translation for the page language, must not render an unlabeled form,
 * but a warning instead.
 */
test.describe('Form without translation for the page language', {
    annotation: [{
        type: 'ticket',
        description: 'SUP-20518',
    }],
}, () => {
    test.skip(() => !isVariant(Variant.ENTERPRISE), 'Requires Enterpise features');

    const IMPORTER = new EntityImporter();

    const FORM_TYPE_GENERIC = 'generic';
    const CONSTRUCT_KEYWORD = 'e2e_form_render';
    const FORM_TAG_NAME = 'e2eformrender1';

    /** Form, which only has a german translation (the tested page is english) */
    const FORM_DE_ONLY: FormImportData = {
        ...FORM_ONE,
        [IMPORT_ID]: 'formSup20518DeOnly',
        languages: [LANGUAGE_DE],
        name: 'Form German only',
        description: 'Form without english translation',
    };

    /** The warning, in either of the UI languages. The page language code is part of the message. */
    const WARNING_FOR_EN = /(The embedded form has no translation for the language en\.|Das eingebundene Formular hat keine Übersetzung für die Sprache en\.)/;
    /** Common part of the warning, used to check that it is absent. */
    const ANY_WARNING = /(has no translation for the language|hat keine Übersetzung für die Sprache)/;
    /** The edit-mode placeholder for forms, in either of the UI languages */
    const EDIT_PLACEHOLDER = /(Forms are not available in edit mode\.|Formulare stehen im Bearbeitungsmodus nicht zur Verfügung\.)/;

    let editingPage: CmsPage;
    let createdConstruct: Construct | null = null;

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
            await IMPORTER.setupTest(TestSize.MINIMAL);
            await IMPORTER.syncTag(BASIC_TEMPLATE_ID, 'content');
        });

        await test.step('Form Setup', async () => {
            await IMPORTER.setupFeatures(TestSize.MINIMAL, {
                [NodeFeature.FORMS]: true,
            });
            await IMPORTER.client.form.assignConfiguration(FORM_TYPE_GENERIC, IMPORTER.get(NODE_MINIMAL).id).send();
            await IMPORTER.importData([FORM_ONE, FORM_DE_ONLY]);
        });

        await test.step('Open Editor-UI', async () => {
            await navigateToApp(page);
            await loginWithForm(page, AUTH.admin);
            await selectNode(page, IMPORTER.get(NODE_MINIMAL).id);
        });
    });

    test.afterEach(async () => {
        // The importer cleanup can't delete a construct which is still used by a page,
        // so remove the tag from the page and the construct here.
        if (editingPage) {
            await IMPORTER.client.page.update(editingPage.id, {
                unlock: true,
                page: {},
                delete: [FORM_TAG_NAME],
            }).send();
            editingPage = null;
        }
        if (createdConstruct) {
            await IMPORTER.client.construct.delete(createdConstruct.id).send();
            createdConstruct = null;
        }
    });

    /**
     * Create a construct, which renders the selected form with the `gtx_form` helper, and embed a tag of it,
     * referencing the given form, into the content of the english page.
     */
    async function embedFormInPage(form: Form): Promise<void> {
        const node = IMPORTER.get(NODE_MINIMAL);

        createdConstruct = (await IMPORTER.client.construct.create({
            keyword: CONSTRUCT_KEYWORD,
            nameI18n: { de: 'E2E Formular', en: 'E2E Form' },
            mayBeSubtag: true,
            liveEditorTagName: 'div',
            parts: [
                {
                    keyword: 'form',
                    nameI18n: { de: 'Formular', en: 'Form' },
                    type: TagPropertyType.CMSFORM,
                    typeId: TagPartType.CmsForm,
                    editable: true,
                    // only provides the value, which is rendered by the template part
                    hidden: true,
                    liveEditable: false,
                    mandatory: false,
                    hideInEditor: false,
                },
                {
                    keyword: 'template',
                    nameI18n: { de: 'Template', en: 'Template' },
                    type: TagPropertyType.RICHTEXT,
                    typeId: TagPartType.Handlebars,
                    editable: false,
                    // the visible part is the one rendered for the tag
                    hidden: false,
                    liveEditable: false,
                    mandatory: false,
                    hideInEditor: true,
                    defaultProperty: {
                        type: TagPropertyType.RICHTEXT,
                        stringValue: '{{{gtx_form cms.tag.parts.form}}}',
                    } as any,
                },
            ],
        }, { nodeId: [node.id] }).send()).construct;

        // Load the page fresh, the imported entity still has the construct of the fixture for the content tag.
        const basePage = (await IMPORTER.client.page.get(IMPORTER.get(PAGE_ONE).id).send()).page;
        const template = IMPORTER.get(BASIC_TEMPLATE_ID) as Template;
        editingPage = basePage;

        await IMPORTER.client.page.update(basePage.id, {
            unlock: true,
            page: {
                tags: {
                    content: {
                        ...basePage.tags.content,
                        constructId: template.templateTags.content.constructId,
                        properties: {
                            ...basePage.tags.content.properties,
                            text: {
                                ...basePage.tags.content.properties.text,
                                type: TagPropertyType.RICHTEXT,
                                stringValue: `<p>Page with embedded form</p><node ${FORM_TAG_NAME}>`,
                            },
                        },
                    },
                    [FORM_TAG_NAME]: {
                        name: FORM_TAG_NAME,
                        constructId: createdConstruct.id,
                        active: true,
                        type: 'CONTENTTAG',
                        properties: {
                            form: {
                                type: TagPropertyType.CMSFORM,
                                formId: form.id,
                            },
                        },
                    } as any,
                },
            },
        }).send();

        editingPage = (await IMPORTER.client.page.get(basePage.id).send()).page;
    }

    async function openPreview(page: Page): Promise<FrameLocator> {
        const list = findList(page, ITEM_TYPE_PAGE);
        const item = findItem(list, editingPage.id);
        await item.locator('.item-primary .item-name-only').click();

        const iframe = page.locator('content-frame iframe.master-frame[loaded="true"]');
        await iframe.waitFor({ timeout: 60_000 });
        const frame = iframe.contentFrame();
        await frame.locator('main').waitFor({ timeout: 60_000 });
        return frame;
    }

    test('should show a warning instead of the form in the preview', async ({ page }) => {
        await embedFormInPage(IMPORTER.get(FORM_DE_ONLY));

        const frame = await openPreview(page);
        const main = frame.locator('main');

        await expect(main).toContainText(WARNING_FOR_EN);
        // The form itself must not be prepared for rendering
        expect(await frame.locator('script').evaluateAll((scripts) =>
            scripts.some((s) => (s.textContent || '').includes('window.formPreviewData')),
        )).toBe(false);
    });

    test('should show the warning and the edit-mode placeholder in edit mode', async ({ page }) => {
        await embedFormInPage(IMPORTER.get(FORM_DE_ONLY));

        const { iframe } = await openPageForEditing(page, editingPage);
        const main = iframe.locator('main');

        await expect(main).toContainText(WARNING_FOR_EN);
        await expect(main).toContainText(EDIT_PLACEHOLDER);
    });

    test('should not show a warning when the form has the page language', async ({ page }) => {
        await embedFormInPage(IMPORTER.get(FORM_ONE));

        const frame = await openPreview(page);
        const main = frame.locator('main');

        await expect(main).toContainText('Page with embedded form');
        await expect(main).not.toContainText(ANY_WARNING);
        expect(await frame.locator('script').evaluateAll((scripts) =>
            scripts.some((s) => (s.textContent || '').includes('window.formPreviewData')),
        )).toBe(true);
    });
});
