import { expect, test } from '@playwright/test';

test.describe('App', () => {
    // Without CMS_PROXY_TARGET the dev server answers the logged-in user itself (devCmsStub), so there is no login.
    test('renders the overview of the template sets at /', async ({ page }) => {
        await page.goto('/');

        await expect(page.getByRole('heading', { level: 1, name: 'Template sets' })).toBeVisible();
    });

    // devCmsStub serves two template sets, each in its branch's directory of the package design-studio: one of node 41,
    // the first master node, and one of node 42.
    test('lists the template sets of the picked node', async ({ page }) => {
        await page.goto('/');

        const cards = page.getByRole('article');
        const node = page.getByRole('button', { name: 'Node: Stadtwerke' });

        await expect(node).toHaveText('Stadtwerke');
        await expect(cards).toHaveCount(1);
        await expect(cards.nth(0)).toHaveAccessibleName('stadtwerke-relaunch');
        await expect(cards.nth(0)).toContainText('Verified');

        await node.click();
        await page.getByRole('menuitemradio', { name: 'Messe' }).click();

        await expect(cards).toHaveCount(1);
        await expect(cards.nth(0)).toHaveAccessibleName('messe-2027');
        await expect(cards.nth(0)).toContainText('Draft');
    });
});
