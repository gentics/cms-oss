import { expect, test } from '@playwright/test';

test.describe('App', () => {
    // Without CMS_PROXY_TARGET the dev server answers the logged-in user itself (devCmsStub), so there is no login.
    test('renders the start page at /', async ({ page }) => {
        await page.goto('/');

        await expect(page.getByRole('heading', { level: 1, name: 'Design Studio' })).toBeVisible();
    });
});
