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
        await expect(cards.nth(0)).toContainText('Decomposed');

        await node.click();
        await page.getByRole('menuitemradio', { name: 'Messe' }).click();

        await expect(cards).toHaveCount(1);
        await expect(cards.nth(0)).toHaveAccessibleName('messe-2027');
        await expect(cards.nth(0)).toContainText('Reviewed');
    });

    // devCmsStub's stadtwerke-relaunch (branch 12) is at revision r0002-7f3a, written 2 hours before the dev server
    // started.
    test('opens a set from the overview, shows it below the Studio\'s topbar and leads back to all sets', async ({ page }) => {
        await page.goto('/');
        await page.getByRole('link', { name: 'stadtwerke-relaunch' }).click();

        await expect(page).toHaveURL(/#\/sets\/12$/);
        await expect(page.getByRole('main', { name: 'stadtwerke-relaunch' })).toBeVisible();

        await page.getByRole('banner').getByRole('link', { name: 'Gentics Design Studio' }).click();

        await expect(page.getByRole('heading', { level: 1, name: 'Template sets' })).toBeVisible();
    });

    // devCmsStub's stadtwerke-relaunch has the templates home (de, en), kontakt (de) and news (de).
    test('shows the templates of a set: overview, one template, previous/next, Esc, desktop/mobile', async ({ page }) => {
        await page.goto('/#/sets/12');

        await expect(page.getByRole('tablist', { name: 'Templates' }).getByRole('tab')).toHaveText(['home', 'kontakt', 'news']);
        await expect(page.getByRole('button', { name: /^Open / })).toHaveCount(3);

        await page.getByRole('button', { name: 'Open kontakt' }).click();
        await expect(page.getByText('2/3')).toBeVisible();
        await expect(page.getByRole('tab', { name: 'kontakt' })).toHaveAttribute('aria-selected', 'true');

        await page.keyboard.press('ArrowRight');
        await expect(page.getByText('3/3')).toBeVisible();
        await page.keyboard.press('ArrowRight');
        await expect(page.getByText('1/3')).toBeVisible();

        // The page runs in its sandbox: its HTML in the UI language, and its own script has filled in the year.
        const home = page.frameLocator('iframe[title="Template home"]');

        await expect(home.getByRole('heading', { level: 1, name: 'Energy for the region' })).toBeVisible();
        await expect(home.locator('#year')).toHaveText(String(new Date().getFullYear()));

        // With its files from the CMS (12 §6), as blob: URLs the frame made in its opaque origin: the hero image, the
        // stylesheet, and the pattern the stylesheet refers to.
        const hero = home.locator('img[src^="blob:"]');

        await expect.poll(() => hero.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(800);
        expect(await hero.evaluate(() => self.origin)).toBe('null');
        await expect(home.locator('link[rel="stylesheet"]')).toHaveAttribute('href', /^blob:null\//);
        await expect.poll(() => home.locator('footer').evaluate((footer) => getComputedStyle(footer).backgroundImage)).toMatch(/^url\("blob:null\//);

        await page.getByRole('button', { name: 'Mobile' }).click();
        await expect(page.getByRole('button', { name: 'Mobile' })).toHaveAttribute('aria-pressed', 'true');
        // The page 390 px wide, in its 6 px device frame (design.md §11); the stylesheet's rules stack its columns.
        await expect.poll(async () => (await page.locator('iframe[title="Template home"]').boundingBox())?.width).toBe(390);
        await expect.poll(() => home.locator('section').first().evaluate((section) => getComputedStyle(section).gridTemplateColumns.split(' ').length)).toBe(1);

        await page.keyboard.press('Escape');
        await expect(page.getByRole('button', { name: /^Open / })).toHaveCount(3);
        await expect(page.getByText('1/3')).toHaveCount(0);
    });

    // devCmsStub's pages: the brand links to `/`, the navigation to `#`, another site, `kontakt.html` and `#footer`.
    test('follows the links of a template within the set, and never leaves the template for another address', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 500 });
        await page.goto('/#/sets/12');
        await page.getByRole('button', { name: 'Open home' }).click();
        // Links are followed only outside editing mode, which a template opens in.
        await page.getByRole('button', { name: 'Edit' }).click();

        const home = page.frameLocator('iframe[title="Template home"]');
        const headline = home.getByRole('heading', { level: 1, name: 'Energy for the region' });

        await home.getByRole('link', { name: 'Private' }).click();
        await home.getByRole('link', { name: 'Business' }).click();
        await expect(page.getByText('1/3')).toBeVisible();
        await expect(headline).toBeVisible();

        await expect(home.locator('footer')).not.toBeInViewport();
        await home.getByRole('link', { name: 'About us' }).click();
        await expect(home.locator('footer')).toBeInViewport();

        await home.getByRole('link', { name: 'Service' }).click();
        await expect(page.getByRole('tab', { name: 'kontakt' })).toHaveAttribute('aria-selected', 'true');

        await page.frameLocator('iframe[title="Template kontakt"]').getByRole('link', { name: 'Stadtwerke' }).click();
        await expect(page.getByRole('tab', { name: 'home' })).toHaveAttribute('aria-selected', 'true');
        await expect(headline).toBeVisible();
    });

    test('goes to the place a link names, and leaves links the page handles itself to the page', async ({ page }) => {
        const filler = '<div style="height:2000px"></div>';

        await page.route('**/pages/home.en.html', (route) => route.fulfill({
            contentType: 'text/html',
            body: `<html lang="en"><h1>Home</h1><a href="kontakt.html#form">Form</a> <a href="home.html#end">End</a> <a href="kontakt.html" onclick="this.textContent = 'Modal open'; return false">Modal</a> <a href="#end" id="tab">Tab</a>${filler}<p id="end">The end</p>
<script>document.getElementById('tab').addEventListener('click', function (event) { event.preventDefault(); event.stopPropagation(); this.textContent = 'Tab open'; });</script></html>`,
        }));
        await page.route('**/pages/kontakt.de.html', (route) => route.fulfill({ contentType: 'text/html', body: `<html lang="de"><h1>Kontakt</h1>${filler}<form id="form">Formular</form></html>` }));
        await page.setViewportSize({ width: 1280, height: 500 });
        await page.goto('/#/sets/12');
        await page.getByRole('button', { name: 'Open home' }).click();
        // Links are followed only outside editing mode, which a template opens in.
        await page.getByRole('button', { name: 'Edit' }).click();

        const home = page.frameLocator('iframe[title="Template home"]');

        await home.getByRole('link', { name: 'Modal' }).click();
        await expect(home.getByRole('link', { name: 'Modal open' })).toBeVisible();
        await home.getByRole('link', { name: 'Tab' }).click();
        await expect(home.getByRole('link', { name: 'Tab open' })).toBeInViewport();
        await expect(home.getByText('The end')).not.toBeInViewport();
        await expect(page.getByText('1/3')).toBeVisible();

        await home.getByRole('link', { name: 'End' }).click();
        await expect(home.getByText('The end')).toBeInViewport();

        await home.getByRole('link', { name: 'Form' }).click();
        await expect(page.getByText('2/3')).toBeVisible();
        await expect(page.frameLocator('iframe[title="Template kontakt"]').getByText('Formular')).toBeInViewport();
    });

    test('selects the elements of a template in editing mode: click, Shift+click, container, parent, drag, all, Esc', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto('/#/sets/12');
        await page.getByRole('button', { name: 'Open home' }).click();
        await expect(page.getByRole('button', { name: 'Edit' })).toHaveAttribute('aria-pressed', 'true');

        const home = page.frameLocator('iframe[title="Template home"]');
        const headline = home.getByRole('heading', { level: 1, name: 'Energy for the region' });
        const bar = page.getByRole('toolbar');

        await headline.click();
        await expect(bar).toHaveAccessibleName('1 selected');
        await headline.click();
        await expect(bar).toBeHidden();

        // A link is selected, not followed; Shift+click adds the same way.
        await home.getByRole('link', { name: 'Private' }).click();
        await expect(page.getByText('1/3')).toBeVisible();
        await expect(bar).toHaveAccessibleName('1 selected');
        await home.getByRole('link', { name: 'Business' }).click({ modifiers: ['Shift'] });
        await expect(bar).toHaveAccessibleName('2 selected');

        // The navigation with its four links, then the header with its brand link, the navigation and the links.
        await bar.getByRole('button', { name: 'Select parent' }).click();
        await expect(bar).toHaveAccessibleName('5 selected');
        await bar.getByRole('button', { name: 'Select parent' }).click();
        await expect(bar).toHaveAccessibleName('7 selected');
        await bar.getByRole('button', { name: 'Clear selection' }).click();
        await expect(bar).toBeHidden();

        // A layout container comes with everything inside it: a click in the gap between two of its links.
        const first = (await home.getByRole('link', { name: 'Private' }).boundingBox())!;
        const second = (await home.getByRole('link', { name: 'Business' }).boundingBox())!;
        const gap = { x: (first.x + first.width + second.x) / 2, y: first.y + first.height / 2 };

        await page.mouse.click(gap.x, gap.y);
        await expect(bar).toHaveAccessibleName('5 selected');
        await page.mouse.click(gap.x, gap.y);
        await expect(bar).toBeHidden();

        // A frame around two links adds just those two: the navigation sticks out of it.

        await page.mouse.move(first.x - 3, first.y - 3);
        await page.mouse.down();
        await page.mouse.move(first.x + 20, first.y + 10, { steps: 3 });
        await page.mouse.move(second.x + second.width + 3, second.y + second.height + 3, { steps: 3 });
        await page.mouse.up();
        await expect(bar).toHaveAccessibleName('2 selected');

        await page.keyboard.press('a');
        await expect(bar).toHaveAccessibleName(/^\d{2,} selected$/);

        await page.keyboard.press('Escape');
        await expect(bar).toBeHidden();
        await expect(page.getByText('1/3')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByText('1/3')).toBeHidden();
        await expect(page.getByRole('button', { name: 'Open home' })).toBeVisible();
    });

    test('lists the elements of a template in the panel, linked with the selection and the hover in the preview', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto('/#/sets/12');
        await page.getByRole('button', { name: 'Open home' }).click();

        const tree = page.getByRole('complementary', { name: 'Panel' }).getByRole('tree', { name: 'Elements of the template' });
        const home = page.frameLocator('iframe[title="Template home"]');
        const bar = page.getByRole('toolbar');
        const header = tree.getByRole('treeitem', { name: 'Header bar' });

        await expect(header).toHaveAttribute('aria-expanded', 'false');
        await header.click();
        await tree.getByRole('treeitem', { name: 'Navigation' }).click();
        await tree.getByRole('treeitem', { name: 'Private, Link' }).click();
        await expect(bar).toHaveAccessibleName('1 selected');
        await expect(tree.getByRole('treeitem', { name: 'Private, Link' })).toHaveAttribute('aria-selected', 'true');

        // Shift+click on a container selects it with its contents: the navigation and its four links.
        await tree.getByRole('treeitem', { name: 'Navigation' }).click({ modifiers: ['Shift'] });
        await expect(bar).toHaveAccessibleName('5 selected');
        await expect(tree.getByRole('treeitem', { name: 'Navigation' })).toHaveAttribute('aria-selected', 'true');

        // Selected and hovered in the preview: marked in the tree.
        await bar.getByRole('button', { name: 'Clear selection' }).click();
        await expect(tree.getByRole('treeitem', { selected: true })).toHaveCount(0);
        await home.getByRole('link', { name: 'Business' }).click();
        await expect(tree.getByRole('treeitem', { name: 'Business, Link' })).toHaveAttribute('aria-selected', 'true');
        await home.getByRole('link', { name: 'Service' }).hover();
        await expect(tree.getByRole('treeitem', { name: 'Service, Link' })).toHaveAttribute('data-hovered', 'true');

        // Editing off: no tree.
        await page.getByRole('button', { name: 'Edit' }).click();
        await expect(tree).toBeHidden();
        await expect(page.getByRole('complementary', { name: 'Panel' }).getByText('No tag types yet.')).toBeVisible();
    });

    test('floats the selection bar 8 px above the selection', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto('/#/sets/12');
        await page.getByRole('button', { name: 'Open home' }).click();

        const heading = page.frameLocator('iframe[title="Template home"]').getByRole('heading', { level: 1, name: 'Energy for the region' });

        await heading.click();

        const bar = (await page.getByRole('toolbar', { name: '1 selected' }).boundingBox())!;
        const selection = (await heading.boundingBox())!;

        expect(Math.round(selection.y - (bar.y + bar.height))).toBe(8);
    });

    test('adds what a drag frame begun beside the page covers of it', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto('/#/sets/12');
        await page.getByRole('button', { name: 'Open home' }).click();

        const home = page.frameLocator('iframe[title="Template home"]');
        const frame = (await page.locator('iframe[title="Template home"]').boundingBox())!;
        const heading = (await home.getByRole('heading', { level: 1, name: 'Energy for the region' }).boundingBox())!;
        const text = (await home.getByText('Power, gas and water from one source').boundingBox())!;

        // From the stage, left of the page, over the heading and the text below it: those two, not the column
        // around them, which reaches further down.
        await page.mouse.move(frame.x - 20, heading.y - 4);
        await page.mouse.down();
        await page.mouse.move(frame.x + 40, heading.y + 40, { steps: 3 });
        await page.mouse.move(text.x + text.width + 4, text.y + text.height + 4, { steps: 3 });
        await page.mouse.up();

        await expect(page.getByRole('toolbar')).toHaveAccessibleName('2 selected');
    });

    test('groups a teaser into a tag type, links the look-alikes with a click, takes an element out and undoes it', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 1400 });
        await page.goto('/#/sets/12');
        await page.getByRole('button', { name: 'Open home' }).click();

        const home = page.frameLocator('iframe[title="Template home"]');
        const bar = page.getByRole('toolbar');
        const panel = page.getByRole('complementary', { name: 'Panel' });
        const list = panel.getByRole('list', { name: 'Tag types of the set' });
        const teasers = home.getByRole('article');

        // The first teaser with everything in it (its picture, the box around its heading and text): its heading, then its
        // parents up to the card.
        await teasers.first().getByRole('heading').click();
        await bar.getByRole('button', { name: 'Select parent' }).click();
        await bar.getByRole('button', { name: 'Select parent' }).click();
        await expect(bar).toHaveAccessibleName('5 selected');
        await page.keyboard.press('g');
        await expect(bar).toBeHidden();
        // Its settings open as a draft: "created" comes with Confirm.
        await panel.getByRole('button', { name: 'Confirm' }).click();
        await expect(page.getByText('“Tag type 1” created')).toBeVisible();

        await panel.getByRole('tab', { name: /Tag types/ }).last().click();
        await expect(list.getByRole('button', { name: 'Tag type 1 · 1 place · Content · Confirmed' })).toBeVisible();

        // The other two teasers are built alike: their labels, at their frames' top right, link them.
        for (const index of [1, 2]) {
            const box = (await teasers.nth(index).boundingBox())!;

            await page.mouse.click(box.x + box.width - 10, box.y + 4);
            await expect(page.getByText('Linked with “Tag type 1”')).toHaveCount(index);
        }

        await expect(list.getByRole('button', { name: 'Tag type 1 · 3 places · Content · Confirmed' })).toBeVisible();

        // Its places, named after their headings.
        const places = list.getByRole('list', { name: 'Tag type 1' }).getByRole('button');
        const headings = (await teasers.getByRole('heading').allTextContents()).map((text) => text.trim());

        await expect(places).toHaveText(headings);

        // Hovering a place lets only its frame glow in the page (drawn in the frame's closed overlay, so compared as pixels).
        const around = async (index: number) => {
            const box = (await teasers.nth(index).boundingBox())!;

            return page.screenshot({ clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 } });
        };
        const [first, second] = [await around(0), await around(1)];

        await places.nth(1).hover();
        await expect.poll(async () => (await around(1)).equals(second)).toBe(false);
        expect((await around(0)).equals(first)).toBe(true);
        await page.mouse.move(0, 0);
        await expect.poll(async () => (await around(1)).equals(second)).toBe(true);

        // Taken out of the tag type, which keeps it for its other places; undone.
        await teasers.first().getByRole('heading').click();
        await expect(bar.getByRole('button', { name: 'Take out of the tag type (Del)' })).toBeVisible();
        await page.keyboard.press('Delete');

        const toast = page.locator('[data-slot="toast"]', { hasText: '1 element taken out' });

        await toast.getByRole('button', { name: 'Undo' }).click();
        await expect(toast).toBeHidden();
        await expect(places).toHaveText(headings);

        // Grouping the heading alone splits it off.
        await teasers.first().getByRole('heading').click();
        await expect(bar).toHaveAccessibleName('1 selected');
        await expect(bar.getByRole('button', { name: 'Split off from “Tag type 1” into a tag type of its own (G)' })).toBeVisible();
        await page.keyboard.press('g');
        await panel.getByRole('button', { name: 'Confirm' }).click();
        await expect(page.getByText('“Tag type 2” split off from “Tag type 1”')).toBeVisible();
        await expect(list.locator('button[aria-expanded]')).toHaveCount(2);

        // Dissolved with Shift+G.
        await teasers.first().getByRole('heading').click();
        await expect(bar.getByRole('button', { name: 'Dissolve tag type (Shift+G)' })).toBeVisible();
        await page.keyboard.press('Shift+G');
        await expect(page.getByText('“Tag type 2” dissolved')).toBeVisible();
    });

    test('makes repeated teasers a list, and combines two tag types', async ({ page }) => {
        // The teasers lie completely inside the page's visible part, as a drag frame covers only that.
        await page.setViewportSize({ width: 1280, height: 1400 });
        await page.goto('/#/sets/12');
        await page.getByRole('button', { name: 'Open home' }).click();

        const home = page.frameLocator('iframe[title="Template home"]');
        const bar = page.getByRole('toolbar');
        const panel = page.getByRole('complementary', { name: 'Panel' });
        const list = panel.getByRole('list', { name: 'Tag types of the set' });
        const teasers = home.getByRole('article');
        const confirm = panel.getByRole('button', { name: 'Confirm' });

        // A frame around the three teasers.
        const first = (await teasers.first().boundingBox())!;
        const last = (await teasers.last().boundingBox())!;

        await page.mouse.move(first.x - 4, first.y - 4);
        await page.mouse.down();
        await page.mouse.move(first.x + 40, first.y + 40, { steps: 3 });
        await page.mouse.move(last.x + last.width + 4, last.y + last.height + 4, { steps: 3 });
        await page.mouse.up();
        await expect(bar).toHaveAccessibleName(/selected/);
        await bar.getByRole('button', { name: 'Create tag type (G)' }).click();

        const question = page.getByRole('group', { name: 'Repetition detected' });

        await expect(question).toContainText('One tag type for all 3 items – extendable as a list.');
        await question.getByRole('button', { name: 'Save as repetition' }).click();
        await confirm.click();
        await expect(page.getByText('“Tag type 1 list” created')).toBeVisible();

        await page.getByRole('complementary', { name: 'Panel' }).getByRole('tab', { name: /Tag types/ }).last().click();
        // Confirm confirms the list; its item's tag type is still to be confirmed (mockup `hMakeRepeatList`), so it comes
        // first, as unconfirmed ones do.
        const rows = list.locator('button[aria-expanded]');

        await expect(rows.nth(0)).toHaveAccessibleName('Tag type 1 · 3 places · Content · Review');
        await expect(rows.nth(1)).toHaveAccessibleName('Tag type 1 list · 1 place · Content · Repeats · Confirmed');

        // The hero's heading and its text, each a tag type, combined into one.
        const hero = home.getByRole('heading', { level: 1 });

        const intro = home.getByText('Power, gas and water', { exact: false }).first();

        // Each key once the Studio knows the selection, which the page reports after the click.
        await hero.click();
        await expect(bar).toHaveAccessibleName('1 selected');
        await page.keyboard.press('g');
        await confirm.click();
        await expect(page.getByText('“Tag type 3” created')).toBeVisible();
        await intro.click();
        await expect(bar).toHaveAccessibleName('1 selected');
        await page.keyboard.press('g');
        await confirm.click();
        await expect(page.getByText('“Tag type 4” created')).toBeVisible();
        await hero.click();
        await intro.click({ modifiers: ['Shift'] });
        await bar.getByRole('button', { name: 'Combine 2 tag types into one' }).click();
        // Named after the first.
        await expect(page.getByText('2 tag types combined into “Tag type 3”')).toBeVisible();
        // Its settings open (mockup `hMergePicked`); back to the list.
        await expect(panel.getByRole('region', { name: 'Settings of “Tag type 3”' })).toBeVisible();
        await panel.getByRole('button', { name: 'All tag types' }).click();
        await expect(rows).toHaveCount(3);
    });

    test('saves the tag types as a new version of the set, which opens with them', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 900 });
        // The second set, as saving changes the dev server's files until it restarts; set back at the end.
        await page.goto('/#/sets/15');
        await page.getByRole('button', { name: 'Open home' }).click();

        const heading = page.frameLocator('iframe[title="Template home"]').getByRole('heading', { level: 1, name: 'Fair 2027' });
        const bar = page.getByRole('toolbar');
        const panel = page.getByRole('complementary', { name: 'Panel' });
        // The one Save above the canvas.
        const save = page.getByRole('button', { name: 'Save', exact: true });

        await heading.click();
        await expect(bar).toHaveAccessibleName('1 selected');
        await page.keyboard.press('g');
        await panel.getByRole('button', { name: 'Confirm' }).click();
        await expect(page.getByText('“Tag type 1” created')).toBeVisible();
        await panel.getByRole('tab', { name: /Tag types/ }).last().click();
        await save.click();
        // The set's first save, which also creates its templates in the CMS.
        await expect(page.getByText(/^\d+ templates saved to the CMS$/)).toBeVisible();
        await expect(save).toBeHidden();

        await page.reload();
        await page.getByRole('button', { name: 'Open home' }).click();
        await panel.getByRole('tab', { name: /Tag types/ }).last().click();
        await expect(panel.getByRole('list', { name: 'Tag types of the set' }).getByRole('button', { name: 'Tag type 1 · 1 place · Content · Confirmed' })).toBeVisible();
        await expect(save).toBeHidden();

        // Dissolved and saved again: none.
        await heading.click();
        await expect(bar).toHaveAccessibleName('1 selected');
        await page.keyboard.press('Shift+G');
        await save.click();
        await expect(page.getByText('Template set saved')).toBeVisible();
        await page.reload();
        await page.getByRole('button', { name: 'Open home' }).click();
        await panel.getByRole('tab', { name: /Tag types/ }).last().click();
        await expect(panel.getByRole('tabpanel', { name: 'Tag types' })).toContainText('No tag types yet.');
    });

    test('decomposes a set with AI: GenAIx\'s status, its tag types appearing, then to review', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 900 });
        // The second set, after the test that saves it, as GenAIx (the dev server's stand-in, `devGenaixDesign`) writes a
        // new revision of it, which stays until the dev server restarts.
        await page.goto('/#/sets/15');

        const panel = page.getByRole('complementary', { name: 'Panel' });
        const decompose = panel.getByRole('button', { name: 'Decompose with AI' });

        await decompose.click();
        await expect(panel.getByRole('status')).toContainText(/Reading the templates|Proposing tag types/);
        await expect(panel.getByRole('button', { name: 'Cancel' })).toBeVisible();
        // The canvas is locked meanwhile, under an overlay.
        await expect(page.getByRole('main').getByText('Please wait a moment.')).toBeVisible();
        await expect(page.getByText('Set decomposed')).toBeVisible();
        await expect(page.getByText('Please wait a moment.')).toBeHidden();
        await expect(decompose).toBeHidden();
        // GenAIx only proposed them: Save has it build them.
        await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
        await expect(panel.getByRole('button', { name: 'AI: propose the rest' })).toBeHidden();

        await page.getByRole('button', { name: 'Open home' }).click();
        await panel.getByRole('tab', { name: /Tag types/ }).last().click();

        const list = panel.getByRole('list', { name: 'Tag types of the set' });

        await expect(list.getByRole('button', { name: 'Hero · 1 place · Content · Review' })).toBeVisible();
        await expect(list.getByRole('button', { name: 'Teaser · 3 places · Content · Review' })).toBeVisible();
        await expect(list.getByRole('button', { name: 'Header · 1 place · Layout only · Review' })).toBeVisible();
    });

    test('shows the panel on the left, resizes and collapses it', async ({ page }) => {
        await page.goto('/#/sets/12');

        const panel = page.getByRole('complementary', { name: 'Panel' });
        const splitter = panel.getByRole('separator', { name: 'Resize the panel (drag or arrow keys)' });
        const viewport = page.viewportSize()!;
        const box = async () => (await panel.boundingBox())!;

        // No tabs, as nothing feeds Checks and Publishing yet: a title, the templates with their number.
        await expect(panel.getByRole('tab')).toHaveCount(0);
        await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Templates3');
        await expect(panel.getByText('No tag types yet.')).toBeVisible();
        // On the left, 380 px wide; the canvas beside it.
        await expect.poll(async () => (await box()).width).toBe(380);
        expect((await box()).x).toBe(0);
        expect((await page.getByRole('tablist', { name: 'Templates' }).boundingBox())!.x).toBeGreaterThanOrEqual(380);

        // Dragged wider, at most up to 320 px before the window's edge.
        const edge = (await splitter.boundingBox())!;
        await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
        await page.mouse.down();
        await page.mouse.move(500, edge.y + edge.height / 2, { steps: 4 });
        await page.mouse.up();
        await expect.poll(async () => Math.round((await box()).width)).toBe(500);
        await page.mouse.move(edge.x + 120, edge.y + edge.height / 2);
        await page.mouse.down();
        await page.mouse.move(viewport.width - 10, edge.y + edge.height / 2, { steps: 4 });
        await page.mouse.up();
        await expect.poll(async () => Math.round((await box()).width)).toBe(viewport.width - 320);

        // ← narrows it by 32 px; Home resets it.
        await splitter.focus();
        await page.keyboard.press('ArrowLeft');
        await expect.poll(async () => Math.round((await box()).width)).toBe(viewport.width - 352);
        await page.keyboard.press('Home');
        await expect.poll(async () => Math.round((await box()).width)).toBe(380);

        // The chevron collapses it to a column with only the chevron, which opens it again.
        const toggle = panel.getByRole('button', { name: 'Expand / collapse panel' });

        await toggle.click();
        await expect.poll(async () => Math.round((await box()).width)).toBe(48);
        await expect(panel.getByRole('button')).toHaveCount(1);
        await toggle.click();
        await expect.poll(async () => Math.round((await box()).width)).toBe(380);
        await expect(panel.getByText('No tag types yet.')).toBeVisible();
    });

    // The name's link covers the whole card (TemplateCard.module.css, `.open::after`); delete stays its own button.
    // 12 §6: the page runs with an opaque origin, so it cannot read the Studio, the CMS's cookies or storage, or call
    // the CMS REST API with the designer's session. The dev stub sets no session cookie; a stand-in plays it here.
    test('runs a template without the same origin: no access to the Studio, its storage or the CMS session', async ({ page, context, baseURL }) => {
        await context.addCookies([{ name: 'cms_session_stand_in', value: 'secret', url: baseURL! }]);
        const cookies: Record<string, string | undefined> = {};

        page.on('request', async (request) => {
            if (request.url().endsWith('/rest/user/me')) {
                cookies[request.frame() === page.mainFrame() ? 'studio' : 'template'] = (await request.allHeaders()).cookie;
            }
        });

        await page.goto('/#/sets/12');
        await page.getByRole('button', { name: 'Open home' }).click();

        const frameElement = page.locator('iframe[title="Template home"]');

        await expect(frameElement).toHaveAttribute('sandbox', 'allow-scripts');
        await expect(frameElement.contentFrame().getByRole('heading', { level: 1, name: 'Energy for the region' })).toBeVisible();

        // In the page's own realm, after its document replaced the bootstrap.
        const frame = await (await frameElement.elementHandle())!.contentFrame();
        const probe = await frame!.evaluate(async () => {
            const refused = (attempt: () => unknown) => {
                try {
                    attempt();

                    return false;
                } catch {
                    return true;
                }
            };
            let restAnswer: string;

            try {
                const response = await fetch('/rest/user/me', { credentials: 'include' });

                restAnswer = `read ${response.status}: ${await response.text()}`;
            } catch {
                restAnswer = 'refused';
            }

            return {
                origin: self.origin,
                studioDocument: refused(() => parent.document.title),
                studioStorage: refused(() => parent.localStorage.length),
                cookies: refused(() => document.cookie),
                localStorage: refused(() => localStorage.length),
                sessionStorage: refused(() => sessionStorage.length),
                restAnswer,
            };
        });

        expect(probe).toEqual({ origin: 'null', studioDocument: true, studioStorage: true, cookies: true, localStorage: true, sessionStorage: true, restAnswer: 'refused' });
        // The Studio's own call carries the session cookie; the template's call to the same route does not.
        expect(cookies.studio).toContain('cms_session_stand_in=secret');
        expect(Object.keys(cookies)).toContain('template');
        expect(cookies.template ?? '').not.toContain('cms_session_stand_in');
    });

    test('opens a set by a click anywhere on its card, but not by its delete button', async ({ page }) => {
        await page.goto('/');

        const card = page.getByRole('article', { name: 'stadtwerke-relaunch' });

        await card.hover();
        await card.getByRole('button', { name: 'Delete set “stadtwerke-relaunch”' }).click();
        await expect(page.getByRole('dialog', { name: 'Delete template set' })).toBeVisible();
        await expect(page).not.toHaveURL(/#\/sets\//);
        await page.getByRole('button', { name: 'Cancel' }).click();

        // The preview area, away from the name and the delete button.
        await card.click({ position: { x: 40, y: 75 } });

        await expect(page).toHaveURL(/#\/sets\/12$/);
        await expect(page.getByRole('main', { name: 'stadtwerke-relaunch' })).toBeVisible();
    });
});

// The phone layout (≤ 640 px), as the mockup's "Responsive: phone".
test.describe('App on a phone', () => {
    test.use({ viewport: { width: 390, height: 780 } });

    test('shows a set: the panel instead of the canvas, the templates at the phone\'s width', async ({ page }) => {
        await page.goto('/#/sets/12');

        const panel = page.getByRole('complementary', { name: 'Panel' });

        // As the Workspace's left column: the panel hidden at first; the canvas's panel button shows it at full
        // width in the canvas's place, without the splitter, and its own button hides it again.
        await expect(page.getByRole('main', { name: 'stadtwerke-relaunch' })).toBeVisible();
        await expect(panel).toBeHidden();
        await page.getByRole('button', { name: 'Show the panel' }).click();
        await expect(panel.getByText('No tag types yet.')).toBeVisible();
        await expect(panel.getByRole('separator')).toHaveCount(0);
        await expect(page.getByRole('tablist', { name: 'Templates' })).toBeHidden();
        const main = (await page.getByRole('main').boundingBox())!;
        await expect.poll(async () => (await panel.boundingBox())!.width).toBe(390);
        expect((await panel.boundingBox())!.height).toBe(main.height);
        await page.getByRole('button', { name: 'Hide the panel' }).click();
        await expect(panel).toBeHidden();
        await expect(page.getByRole('tablist', { name: 'Templates' })).toBeVisible();

        // A template at Mobile fills the stage's width (390 px less 8 px padding on each side) ...
        await page.getByRole('button', { name: 'Open kontakt' }).click();
        await expect(page.getByRole('button', { name: 'Mobile' })).toHaveAttribute('aria-pressed', 'true');
        const frame = page.locator('iframe[title="Template kontakt"]');
        await expect.poll(async () => Math.round((await frame.boundingBox())!.width)).toBe(374);

        // ... and at Desktop it is laid out 1100 px wide, zoomed to the same width.
        await page.getByRole('button', { name: 'Desktop' }).click();
        await expect.poll(async () => Math.round((await frame.boundingBox())!.width)).toBe(374);
        await expect(page.frameLocator('iframe[title="Template kontakt"]').getByRole('heading', { level: 1, name: 'Kontakt' })).toBeVisible();
    });

    test('keeps the selection bar\'s size over a zoomed desktop page, inside the page', async ({ page }) => {
        await page.goto('/#/sets/12');
        await page.getByRole('button', { name: 'Open kontakt' }).click();
        await page.getByRole('button', { name: 'Desktop' }).click();

        const frame = page.locator('iframe[title="Template kontakt"]');

        await expect.poll(async () => Math.round((await frame.boundingBox())!.width)).toBe(374);

        // Playwright's own click misses under the frame's CSS zoom: the mouse goes to the heading's place on the
        // screen, its place in the page (1100 px wide) times the zoom.
        const sheet = (await frame.boundingBox())!;
        const heading = await page.frameLocator('iframe[title="Template kontakt"]').getByRole('heading', { level: 1, name: 'Kontakt' })
            .evaluate((element) => element.getBoundingClientRect().toJSON() as { x: number; y: number; width: number; height: number });
        const zoom = sheet.width / 1100;

        await page.mouse.click(sheet.x + (heading.x + heading.width / 2) * zoom, sheet.y + (heading.y + heading.height / 2) * zoom);

        const bar = page.getByRole('toolbar', { name: '1 selected' });
        const box = (await bar.boundingBox())!;

        // As on a desktop: 36 px inside, with its padding and border 44 px.
        expect(Math.round(box.height)).toBe(44);
        expect(box.x).toBeGreaterThanOrEqual(sheet.x);
        expect(box.x + box.width).toBeLessThanOrEqual(sheet.x + sheet.width);
        expect(box.y).toBeGreaterThanOrEqual(sheet.y);
    });
});
