import { Variant } from '@gentics/cms-models';
import { ENV_E2E_CMS_URL, isVariant } from '@gentics/e2e-utils';
import { expect, Page, test } from '@playwright/test';

/**
 * Tests the values which FormGen submits for `datetime` elements.
 * FormGen is loaded from the CMS, and rendered as it would be in a published page. The form preview can't be used,
 * as it is read-only. As there is no portal or forms-plugin in the test setup, the requests to it are mocked.
 *
 * The browser runs with the timezone `Europe/Vienna` (see playwright configuration).
 */
test.describe('FormGen: Submitted date values', {
    annotation: [{
        type: 'ticket',
        description: 'SUP-20560',
    }],
}, () => {
    test.skip(() => !isVariant(Variant.ENTERPRISE), 'Requires Enterpise features');

    const FORM_ID = 'e2e-formgen-date';
    const ELEMENT_ID = 'appointment';

    const FLOW = {
        id: 'default',
        nameTranslationKey: 'formgen_flow_translation_key',
        steps: [
            {
                reactClass: 'FormScreen',
                nameTranslationKey: 'form_flow_name_form',
                buttons: [{ reactClass: 'SubmitButton', labelTranslationKey: 'form_submit' }],
                variables: [],
            },
            {
                reactClass: 'SuccessScreen',
                nameTranslationKey: 'form_flow_name_success',
                buttons: [],
                variables: [],
            },
        ],
    };

    async function openForm(page: Page, schema: Record<string, unknown>): Promise<void> {
        const formgenUrl = new URL('/formgen/', process.env[ENV_E2E_CMS_URL]).toString();

        // Same attributes as rendered by the portal
        await page.route(formgenUrl, async (route) => {
            const response = await route.fetch();
            const body = (await response.text()).replace(
                '<div id="root">',
                `<div id="root" data-culture="de" data-formid="${FORM_ID}" data-plugin-name="forms">`,
            );
            await route.fulfill({ response, body });
        });

        await page.route('**/api/forms/translations/**', (route) => route.fulfill({
            json: { form_submit: 'Absenden' },
        }));
        await page.route(`**/api/forms/form/${FORM_ID}/load*`, (route) => route.fulfill({
            json: {
                schema: {
                    key: FORM_ID,
                    version: '1',
                    properties: { [ELEMENT_ID]: { name: ELEMENT_ID, ...schema } },
                },
                uiSchema: {
                    key: FORM_ID,
                    version: '1',
                    pages: [{
                        pagename: { de: 'Seite' },
                        elements: [{
                            id: ELEMENT_ID,
                            type: 'property',
                            label: { de: 'Termin' },
                            formGridOptions: { type: schema.type, numberOfColumns: 12, inForm: true },
                        }],
                    }],
                },
                data: {
                    formID: FORM_ID,
                    properties: {
                        [ELEMENT_ID]: { name: ELEMENT_ID, visible: true, editable: true, value: '' },
                    },
                },
                flowId: FLOW.id,
                flows: [FLOW],
            },
        }));
        // The data is validated before it is submitted, and returned by the plugin
        await page.route(`**/api/forms/form/${FORM_ID}/validate*`, (route) => route.fulfill({
            json: { ...route.request().postDataJSON(), hasValidationErrors: false },
        }));
        await page.route(`**/api/forms/form/${FORM_ID}/submit*`, (route) => route.fulfill({
            json: { formID: FORM_ID, properties: {}, hasValidationErrors: false },
        }));

        await page.goto(formgenUrl);
    }

    /** Fill in the value as an user would do, submit the form, and return the value which is sent to the plugin. */
    async function submitValue(page: Page, text: string): Promise<unknown> {
        const input = page.getByRole('combobox').first();
        await input.click();
        await input.fill(text);
        await input.press('Enter');
        await expect(input).toHaveValue(text);

        const submitRequest = page.waitForRequest((req) => req.url().includes(`/form/${FORM_ID}/submit`));
        await page.getByText('Absenden', { exact: true }).click();

        // Body is multipart, where the data is in the `formdata` part
        const body = (await submitRequest).postData();
        const formdata = /name="formdata"\r\n\r\n([\s\S]*?)\r\n--/.exec(body)[1];
        return JSON.parse(formdata).properties[ELEMENT_ID].value;
    }

    test('should submit the selected day for "dateOnly" elements (winter time)', async ({ page }) => {
        await openForm(page, { type: 'datetime', dateOnly: true });
        expect(await submitValue(page, '01.12.2026')).toBe('2026-12-01T00:00:00+01:00');
    });

    test('should submit the selected day for "dateOnly" elements (summer time)', async ({ page }) => {
        await openForm(page, { type: 'datetime', dateOnly: true });
        expect(await submitValue(page, '01.07.2026')).toBe('2026-07-01T00:00:00+02:00');
    });

    test('should submit the local date and time for elements with time', async ({ page }) => {
        await openForm(page, { type: 'datetime' });
        expect(await submitValue(page, '01.12.2026 00:30')).toBe('2026-12-01T00:30:00+01:00');
    });

    test('should submit the day picked in the calendar', async ({ page }) => {
        await openForm(page, { type: 'datetime', dateOnly: true });

        const input = page.getByRole('combobox').first();
        await input.click();
        // There must not be a possibility to select a time
        await expect(page.locator('.rdtPicker .rdtTimeToggle')).toHaveCount(0);
        await page.locator('.rdtPicker td.rdtDay:not(.rdtOld):not(.rdtNew)[data-value="15"]').click();

        const selected = await input.inputValue();
        expect(selected).toMatch(/^15\.\d{2}\.\d{4}$/);
        const [day, month, year] = selected.split('.');

        expect(await submitValue(page, selected)).toMatch(new RegExp(`^${year}-${month}-${day}T00:00:00\\+0[12]:00$`));
    });
});
