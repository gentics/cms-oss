import { expect, test } from '@playwright/test';

test.describe('App', () => {
    // Without CMS_PROXY_TARGET the dev server answers the logged-in user itself (devCmsStub), so there is no login.
    test('renders the overview of the template sets at /', async ({ page }) => {
        await page.goto('/');

        await expect(page.getByRole('heading', { level: 1, name: 'Template sets' })).toBeVisible();
    });

    // devCmsStub serves two template sets, each in its branch's directory of the package design-studio.
    test('lists the design targets of the CMS as template sets, last changed first', async ({ page }) => {
        await page.goto('/');

        const cards = page.getByRole('article');

        await expect(cards).toHaveCount(2);
        await expect(cards.nth(0)).toHaveAccessibleName('stadtwerke-relaunch');
        await expect(cards.nth(0)).toContainText('Verified');
        await expect(cards.nth(1)).toHaveAccessibleName('messe-2027');
        await expect(cards.nth(1)).toContainText('Draft');
    });
});
