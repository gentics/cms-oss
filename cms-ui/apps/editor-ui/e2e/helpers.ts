/* eslint-disable import-x/no-nodejs-modules */
/// <reference lib="dom"/>
import { File as CMSFile, Image as CMSImage, Page as CmsPage, FileOrImage } from '@gentics/cms-models';
import {
    clickButton,
    clickModalAction,
    dismissNotifications,
    FixtureFile,
    ITEM_TYPE_FORM,
    ITEM_TYPE_FOLDER,
    ITEM_TYPE_PAGE,
    matchRequest,
    onResponse,
    openContext,
    reroute,
    selectDateInPicker,
    wait,
    waitForResponseFrom,
    uploadFileFromInput,
} from '@gentics/e2e-utils';
import { Disposable, expect, Frame, Locator, Page, Response, test } from '@playwright/test';
import { basename } from 'node:path';
import { HelperWindow, RENDERABLE_ALOHA_COMPONENTS, UploadOptions } from './common';
import { readFileSync } from 'node:fs';

export function findList(page: Page, type: string): Locator {
    if (type === ITEM_TYPE_FORM) {
        return page.locator('gtx-form-list');
    } else {
        return page.locator(`item-list .content-list[data-item-type="${type}"]`);
    }
}

export function findRepoBrowserList(repoBrowser: Locator, type: string): Locator {
    return repoBrowser.locator(`repository-browser-list[data-type="${type}"]`);
}

export function findItem(list: Locator, id: string | number): Locator {
    return list.locator(`gtx-contents-list-item[data-id="${id}"], masonry-item[data-id="${id}"]`);
}

/**
 * `Locator#isVisible()` doesn't wait/poll, which makes it race-prone right after pagination changes.
 * This waits like `expect(...).toBeVisible()`, but returns a boolean instead of throwing.
 */
async function isItemVisible(item: Locator, timeout: number): Promise<boolean> {
    try {
        await expect(item).toBeVisible({ timeout });
        return true;
    } catch {
        return false;
    }
}

/**
 * Waits for the list to have finished (re-)loading after a pagination change.
 * @param list The list to check.
 * @param previousFirst The `data-id` of the first item before the pagination change, if any.
 * When provided, this waits until the first item's `data-id` differs from it.
 * @returns The `data-id` of the (new) first item.
 */
function itemListLoaded(list: Locator, previousFirst?: string): Promise<string> {
    const items = list.locator('.list-body item-list-row > gtx-contents-list-item, .list-body masonry-item');

    if (previousFirst == null) {
        return items.first().getAttribute('data-id');
    }

    return items.and(list.locator(`:not([data-id="${previousFirst}"])`)).first().getAttribute('data-id');
}

/**
 * Ensures that the specified item of an `item-list` is visible, navigating through the list's
 * pagination to find it if it isn't visible on the currently displayed page.
 * @param list The list which contains the item (see {@link findList}).
 * @param item The item to make visible (see {@link findItem}).
 * @param options Options for the visibility checks.
 * @param options.timeout How long to wait for the item to become visible on a given page,
 * before considering it not present there and moving on. Default `2_000`.
 */
export async function ensureItemVisible(
    list: Locator,
    item: Locator,
    options: { timeout?: number } = { timeout: 2_000 },
): Promise<void> {
    const timeout = options.timeout ?? 2_000;
    if (await isItemVisible(item, timeout)) {
        return;
    }

    await test.step('Looking for item in pagination', async () => {
        const pagination = list.locator('.paginate-wrapper paging-controls');
        const nextButton = pagination.locator('.pagination-next:not(.disabled) a');
        let previousFirst: string;

        // In case that we aren't on the first page, we move there and then iterate
        // through all the pages until we find our item.
        if (await pagination.locator('.pagination-previous.disabled').count() === 0) {
            const currentFirst = await itemListLoaded(list);
            await pagination.locator('li:not(.current) a', { hasText: /^\s*1\s*$/ }).click();
            previousFirst = await itemListLoaded(list, currentFirst);
            if (await isItemVisible(item, timeout)) {
                return;
            }
        } else {
            // Still need to get the initial first item id for later checks
            previousFirst = await itemListLoaded(list);
        }

        while (await nextButton.count() > 0) {
            await nextButton.click();
            previousFirst = await itemListLoaded(list, previousFirst);

            // On the last page, we skip the manual check and let the expect below fail
            // if the item is still not visible.
            if (await nextButton.count() > 0 && await isItemVisible(item, timeout)) {
                return;
            }
        }

        await expect(item).toBeVisible();
    });
}

export function findRepoBrowserItem(list: Locator, id: string | number): Locator {
    return list.locator(`gtx-contents-list-item[data-id="${id}"], repository-browser-list-thumbnail[data-id="${id}"]`);
}

export async function selectNode(element: Page | Locator, nodeId: number | string): Promise<void> {
    await test.step(`Select Node "${nodeId}"`, async () => {
        const context = await openContext(element.locator('node-selector > gtx-dropdown-list'));
        await context.locator(`.node-selector-list [data-id="${nodeId}"], [data-global-id="${nodeId}"]`).click();
        // TODO: In rare cases in jenkins, the click doesn't actually navigate to the node/channel.
        // Therefore add a check here that it actually changed the node
    });
}

export async function selectItem(item: Locator): Promise<void> {
    await item.locator('icon-checkbox gtx-checkbox label').click();
}

export async function itemAction(item: Locator, action: string): Promise<void> {
    await test.step(`Perform item action "${action}"`, async () => {
        const dropdown = await openContext(item.locator('[data-action="item-context"]'));
        await dropdown.locator(`[data-action="${action}"]`).click();
    });
}

export async function listAction(list: Locator, action: string): Promise<void> {
    await test.step(`Perform list action "${action}"`, async () => {
        const dropdown = await openContext(list.locator('[data-action="open-list-context"]'));
        await dropdown.locator(`[data-action="${action}"]`).click();
    });
}

export async function findImage(list: Locator, id: string | number): Promise<Locator> {
    await list.locator('.list-body').waitFor();
    const listItems = await list.locator('gtx-contents-list-item').count();
    if (listItems < 1) {
        await list.locator('.list-header .header-controls gtx-dropdown-trigger gtx-button').click();
        await list.page().locator('gtx-dropdown-content gtx-dropdown-item[data-action="toggle-display-type"]').waitFor();
        await list.page().locator('gtx-dropdown-content gtx-dropdown-item[data-action="toggle-display-type"]').click();
    }
    return list.locator(`gtx-contents-list-item[data-id="${id}"]`);
}

export async function uploadFiles(
    page: Page,
    type: 'file' | 'image',
    files: FixtureFile[],
    options?: UploadOptions,
): Promise<Record<string, CMSFile | CMSImage>> {
    const output: Record<string, CMSFile | CMSImage> = {};
    const baseNames: Record<string, FixtureFile> = files.reduce((acc, fixture) => {
        acc[basename(fixture.fixturePath)] = fixture;
        return acc;
    }, {});

    await test.step(`Uploading ${files.length} ${type[0].toUpperCase()}${type.substring(1)}${files.length !== 1 ? 's' : ''}`, async () => {
        const uploadReq: Promise<Response[]> = new Promise((resolve) => {
            const responses: Response[] = [];
            let done = false;

            onResponse(page, matchRequest('POST', /\/rest\/(file|image)\/create/), (_req, res) => {
                if (done) {
                    return;
                }

                responses.push(res);
                done = responses.length === files.length;
                if (done) {
                    resolve(responses);
                }
            });
        });

        if (options?.dragAndDrop) {
            // First we need to load the files, and read the buffer as base64, since we can't directly send
            // the file-contents to the window. Inefficient, but the only way I could find to transfer them correctly.
            const data = files.map((f) => {
                const buffer = readFileSync(f.fixturePath).toString('base64');

                return {
                    bufferData: `data:application/octet-stream;base64,${buffer}`,
                    name: f.name ?? basename(f.fixturePath),
                    type: f.type,
                };
            });

            // Create the transfer data from the base64 data in the test-window, so we can send it as event.
            // Also because in the node context, there's no DataTransfer object, as it's DOM only.
            const dataTransfer = await page.evaluateHandle(async (data) => {
                const transfer = new DataTransfer();
                // Put the binaries/Files into the transfer
                for (const file of Object.values(data)) {
                    const blobData = await fetch(file.bufferData).then((res) => res.blob());
                    transfer.items.add(new File([blobData], file.name, { type: file.type }));
                }
                return transfer;
            }, data);

            await page.dispatchEvent('folder-contents > [data-action="file-drop"]', 'drop', { dataTransfer }, { strict: true });
        } else {
            const uploadButton = page.locator(`item-list.${type} .list-header .header-controls [data-action="upload-item"] gtx-button button`);
            await uploadFileFromInput(page, uploadButton, files.map((f) => f.fixturePath));
        }

        // Wait for upload to complete and return response
        const responses = await uploadReq;
        for (const fileRes of responses) {
            const responseData = await fileRes.json();
            const obj: FileOrImage = responseData.file || responseData.image;

            output[baseNames[obj.name].fixturePath] = responseData.file || responseData.image;
        }
    });

    return output;
}

export async function openFilePropertiesTab(page: Page): Promise<void> {
    await test.step('Open file properties-tab', async () => {
        await page.waitForSelector('content-frame .content-frame-container');

        // This is for images and files, which open in the "preview" tab initially
        const tabs = page.locator('content-frame .content-frame-container > .properties-tabs');
        const previewActivated = await tabs.locator('.tab-link[data-id="preview"].is-active').count();

        // If the image/file is in preview, then we need to open the "properties" tab
        if (previewActivated > 0) {
            await tabs.locator('.tab-link[data-id="properties"] a').click();
        }
    });
}

export async function ensureObjectPropertyGroupExpanded(group: Locator): Promise<void> {
    const isExpanded = await group.evaluate((el) => el.classList.contains('expanded'));
    if (!isExpanded) {
        await group.locator('.collapsible-header').click();
    }
}

export function getPropertiesTabs(page: Page): Locator {
    return page.locator('content-frame combined-properties-editor .properties-editor-wrapper > .properties-tabs');
}

export async function openObjectPropertyEditor(page: Page, categoryId: string | number, name: string): Promise<void> {
    await openFilePropertiesTab(page);

    await test.step('Open properties editor', async () => {
        const group = getPropertiesTabs(page).locator(`.tab-group[data-id="${categoryId}"]`);
        await ensureObjectPropertyGroupExpanded(group);

        const tab = group.locator(`.tab-link[data-id="object.${name}"]`);
        await tab.click();
    });
}

export async function openTagList(page: Page): Promise<void> {
    await getPropertiesTabs(page).locator('.tab-link[data-id="item-tag-list"]').click();
}

export async function closeObjectPropertyEditor(page: Page, force: boolean = true): Promise<void> {
    await page.locator('content-frame gtx-editor-toolbar gtx-button.close-button').click();
    const unsavedChanges = await page.locator('confirm-navigation-modal gtx-button[type="alert"] button').count();
    if (unsavedChanges > 0 && force) {
        await page.click('confirm-navigation-modal gtx-button[type="alert"] button');
    }
}

export function getEditorToolbarContext(page: Page): Locator {
    return page.locator('content-frame gtx-editor-toolbar [data-action="editor-context"]');
}

export async function editorAction(page: Page, action: string): Promise<void> {
    // Some fantastic notifications are blocking the buttons, causing everything to lock up
    await dismissNotifications(page);
    await page.click(`content-frame gtx-editor-toolbar [data-action="${action}"] button[data-action="primary"]`);
}

export async function selectOption(element: Locator, value: number | string | (string | number)[]): Promise<void> {
    const dropdown = element.locator('> gtx-dropdown-list');
    const context = await openContext(dropdown);

    if (!Array.isArray(value)) {
        await context.locator(`[data-id="${value}"]`).click();
        return;
    }

    for (const singleValue of value) {
        const option = context.locator(`[data-id="${singleValue}"]`);
        if (await option.count() !== 1) {
            throw new Error(`Could not find any select option for value "${singleValue}"!`);
        }
        await option.click();
    }
}

export function findAlohaComponent(page: Page, options?: { slot?: string; action?: string; type?: string }, subject?: Locator): Locator {
    const root = subject || page.locator('project-editor content-frame gtx-page-editor-controls');
    const slotSelector = options?.slot ? `[slot="${options.slot}"]` : '';
    const actionSelector = `[data-action="${options.action ? options.action : 'primary'}"]`;
    const childSelector = (options?.type ? RENDERABLE_ALOHA_COMPONENTS[options.type] : '*') || '*';

    const aloha = root.locator(`gtx-aloha-component-renderer${slotSelector} > ${childSelector} button${actionSelector}`);
    return aloha;
}

export function selectRangeIn(element: Locator, start: number, end?: number): Promise<boolean> {
    return element.evaluate((el, context) => {
        window.getSelection().removeAllRanges();
        const applied = (window as unknown as HelperWindow).selectRange(
            el as HTMLElement,
            context.start,
            context.end,
        );

        if (applied) {
            (window as unknown as HelperWindow).updateAlohaRange(window, window.getSelection().getRangeAt(0));
        }

        return applied;
    }, { start, end });
}

export function selectTextIn(element: Locator, textToSelect: string): Promise<boolean> {
    return element.evaluate((el, context) => {
        window.getSelection().removeAllRanges();
        const win = window as any as HelperWindow;
        const applied = win.selectText(el as HTMLElement, context.textToSelect);

        if (applied) {
            win.updateAlohaRange(win, win.getSelection().getRangeAt(0));
        }

        return applied;
    }, { textToSelect });
}

/**
 * Clicks the editable and waits until Aloha has activated it.
 * Only then are keys and the toolbar handled by Aloha. As Aloha may not be ready to handle
 * the click yet (i.E. right after opening the page), the click is retried until it is active.
 */
export async function activateEditable(editable: Locator): Promise<void> {
    await expect(async () => {
        await editable.click();
        await expect(editable).toContainClass('aloha-editable-active', { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
}

export function selectEditorTab(page: Page, id: string): Promise<void> {
    return page.locator(`gtx-page-editor-tabs button[data-id="${id}"]`).click();
}

export async function upsertLink(page: Page, handler: (form: Locator) => Promise<void>, action: string = 'primary'): Promise<Locator> {
    await selectEditorTab(page, 'formatting');

    const linkButton = findAlohaComponent(page, { slot: 'insertLink', type: 'toggle-split-button', action: action });
    await linkButton.click();

    // Fill link form
    const modal = page.locator('gtx-dynamic-form-modal');
    const form = modal.locator('.form-wrapper');

    await handler(form);

    return modal;
}

export async function createExternalLink(
    page: Page,
    formHandler: (form: Locator) => Promise<void>,
): Promise<void> {
    const modal = await upsertLink(page, async (form) => {
        // Fill out rest of the form
        await formHandler(form);
    });
    await clickModalAction(modal, 'confirm');
}

export async function createInternalLink(
    page: Page,
    repoHandler: (repoBrowser: Locator) => Promise<void>,
    formHandler: (form: Locator) => Promise<void>,
): Promise<void> {
    const modal = await upsertLink(page, async (form) => {
        // Select internal page
        await form.locator('[data-slot="url"] .target-wrapper .internal-target-picker').click();
        const repoBrowser = page.locator('repository-browser');
        await repoHandler(repoBrowser);

        // Wait a bit, as the handler could have closed the repo-browser on it's own
        await wait(50);

        // If the handler didn't confirm/close the modal, we do it now
        if (await repoBrowser.isVisible()) {
            await repoBrowser.locator('.modal-footer [data-action="confirm"] button').click();
        }

        // Fill out rest of the form
        await formHandler(form);
    });
    await clickModalAction(modal, 'confirm');
}

export function findDynamicDropdown(page: Page, ref: string): Locator {
    return page.locator(`gtx-dynamic-dropdown .gtx-context-menu[data-ref="${ref}"]`);
}

export async function findDynamicFormModal(page: Page, ref?: string): Promise<Locator> {
    const refSelector = ref ? `[data-ref="${ref}"]` : '';
    const modal = page.locator(`gtx-dynamic-modal gtx-dynamic-form-modal${refSelector}`);
    await modal.waitFor();
    return modal;
}

export async function getAlohaIFrame(page: Page): Promise<Frame> {
    const iframeSelector = '[name="master-frame"][loaded="true"]';
    await page.locator('iframe' + iframeSelector).waitFor({ timeout: 60_000 });
    // The loading overlay is still fading out when the iframe is loaded, and would swallow the
    // first click into the iframe. Playwright doesn't detect this, as it's outside of the iframe.
    await page.locator('content-frame .content-frame-container gtx-loading-spinner .gtx-loading-overlay').waitFor({ state: 'hidden' });
    return page.frame({ name: 'master-frame' });
}

export async function openPageForEditing(page: Page, pageToEdit: CmsPage): Promise<{
    row: Locator;
    iframe: Frame;
    editable: Locator;
}> {
    // Setup page for editing
    const list = findList(page, ITEM_TYPE_PAGE);
    const row = findItem(list, pageToEdit.id);
    await itemAction(row, 'edit');

    // Wait for editor to be ready
    const iframe = await getAlohaIFrame(page);
    const editable = iframe.locator('main .container [contenteditable="true"]');
    await editable.waitFor({ timeout: 60_000 });

    return {
        row,
        iframe,
        editable,
    };
}

export async function setupHelperWindowFunctions(page: Page): Promise<void> {
    // annoying copy paste from e2e-utils, as context is mounted into the runtime
    // from playwright, where only serializable objects can be passed.
    // since functions are not serializable, we have to define them here.
    await page.addInitScript(() => {
        /**
         * Attempts to create a range from the provided infos, and will then add it to the
         * windows selection.
         * If you wish to replace the selection, then call the `window.getSelection().removeAllRanges()`,
         * to clear the previous selection before calling this function.
         * @param element The element in which the selection should be applied
         * @param start The starting index/offset from where the selection should start
         * @param end The ending index/offset until where the selection should be set.
         * If left empty/`null`, then it'll apply the selection util the end of the container `element`.
         * You may also provide a negative value, to count from the end instead.
         * @returns The range if it was possible to create, otherwise `null`.
         */
        function createRange(element: HTMLElement, start: number, end: number | null = null): Range | null {
            if (!element || !element.textContent) {
                return null;
            }

            const size = element.textContent.length;

            // Clip the start inbounds
            if (start > size) {
                start = size;
            }

            // When a positive end is provided, it has to be greater than the start position.
            if (end != null && end > -1 && end < start) {
                return null;
                // When a negative value is provided, we have to check the bounds from the other side.
            } else if (end != null && end < 0 && (size + end) < start) {
                return null;
            }

            const doc = element.ownerDocument;
            const win = doc.defaultView;
            let offset = 0;

            const walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
            const range = new win.Range();
            const nodesAfterStart: globalThis.Node[] = [];

            while (walker.nextNode() != null) {
                // Start has been set already, simply accumulate the nodes now
                if (range.startContainer !== doc) {
                    nodesAfterStart.push(walker.currentNode);
                    continue;
                }

                const len = walker.currentNode.textContent.length;
                // The range has to start with this element
                if ((len + offset) < start) {
                    offset += len;
                    continue;
                }
                range.setStart(walker.currentNode, start - offset);

                // If the end position is in this same node
                nodesAfterStart.push(walker.currentNode);
            }

            if (!end) {
                const last = nodesAfterStart.pop();
                range.setEnd(last, last.textContent.length);
            } else if (end === start) {
                // If it's the same position, it's actually just a cursor position/collapsed range.
                range.collapse(true);
            } else if (end < 0) {
                // Since we start backwards from the "beginning", we have to reset the offset
                offset = 0;
                // Convert it back to a positive number, to make calculations with the offset easier
                const posEnd = end * -1;
                for (const node of nodesAfterStart.reverse()) {
                    const len = node.textContent.length;
                    if ((offset + len) < posEnd) {
                        offset += len;
                        continue;
                    }

                    range.setEnd(node, len + end);
                    break;
                }
            } else {
                for (const node of nodesAfterStart) {
                    const len = node.textContent.length;

                    if ((len + offset) >= end) {
                        range.setEnd(node, end - offset);
                        break;
                    }

                    offset += len;
                }
            }

            // If the end container has not been set, then we don't want to apply the range at all
            if (range.endContainer === doc) {
                return null;
            }

            return range;
        }

        /**
         * @see {@link createRange}
         * @returns If the range could be created and applied to the window's selection.
         */
        function selectRange(element: HTMLElement, start: number, end: number | null = null): boolean {
            const range = createRange(element, start, end);

            if (!range) {
                return false;
            }

            element.ownerDocument.defaultView.getSelection().addRange(range);
            return true;
        }

        /**
         * Wrapper for `selectRange`, where the `start` and `end` position are based on the
         * `indexOf` from the `element`'s `textContent`.
         * If the text can't be found at all (i.E. `indexOf` === -1), then it returns `false`.
         * @param element The element in which the selection should be applied
         * @param text The text to search and select.
         * @returns If the text was successfully selected.
         * @see {@link selectRange}
         * @see {@link createRange}
         */
        function selectText(element: HTMLElement, text: string): boolean {
            const idx = element.textContent.indexOf(text);
            if (idx === -1) {
                return false;
            }

            return selectRange(element, idx, idx + text.length);
        }

        /**
         * Updates the selection handler in Aloha to properly select the range.
         * @param win Window object where the Aloha object is available.
         * @param range The new range that should be applied/updated.
         */
        function updateAlohaRange(win: Window, range: Range): void {
            const aloha = (win as any).Aloha;
            // eslint-disable-next-line no-underscore-dangle, @typescript-eslint/no-unsafe-call
            aloha.Selection._updateSelection(null, new aloha.Selection.SelectionRange(range));
        }

        (window as any as HelperWindow).createRange = createRange;
        (window as any as HelperWindow).selectRange = selectRange;
        (window as any as HelperWindow).selectText = selectText;
        (window as any as HelperWindow).updateAlohaRange = updateAlohaRange;
    });
}

export async function expectItemOffline(item: Locator): Promise<void> {
    await expect(item.locator('item-status-label .status-label')).toContainClass('offline');
}

export async function expectItemPublished(item: Locator): Promise<void> {
    await expect(item.locator('item-status-label .status-label')).toContainClass('published');
}

export async function expectItemLanguageCode(item: Locator, languageCode: string): Promise<void> {
    await expect(item.locator('> .current-language-container > gtx-language-state .language-code')).toHaveText(languageCode);
}

export function pageListRowLanguage(item: Locator, lang: string): Locator {
    return item.locator(`page-language-indicator [data-action="page-language"][data-id="${lang}"]`);
}

export async function setListLanguage(list: Locator, lang: string): Promise<void> {
    const langSelector = list.locator('language-context-selector');
    const dropdown = await openContext(langSelector.locator('gtx-dropdown-list'));
    await dropdown.locator(`gtx-dropdown-item[data-id="${lang}"]`).click();
}

export async function openToolOrAction(page: Page, id: string): Promise<void> {
    const context = await openContext(page.locator('gtx-top-bar gtx-actions-selector gtx-dropdown-list'));
    const btn = context.locator(`.action-button[data-tool-id="${id}"], .action-button[data-action-id="${id}"]`);
    await btn.click();
}

export function rerouteAlohaConfig(page: Page, configFilename: string): Promise<Disposable> {
    return page.route('/internal/minimal/files/js/aloha-config.js', reroute('GET', `/internal/minimal/files/js/${configFilename}`));
}

export function overwriteAlohaConfigWith(page: Page, content: string): Promise<Disposable> {
    return page.route('/internal/minimal/files/js/aloha-config.js', (route) => {
        route.fulfill({
            status: 200,
            contentType: 'text/javascript',
            body: `
"use strict";

(() => {
    // Only load, when Aloha is actually defined/loaded.
    if (
        Aloha == null
        || typeof Aloha !== "object"
        || typeof Aloha.settings !== "object"
        || typeof Aloha.settings.plugins !== "object"
    ) {
        return;
    }

    ${content}
})();`,
        });
    });
}

export async function addSearchChip(searchBar: Locator, filter: string): Promise<Locator> {
    const properties = searchBar.locator('.gtx-chipsearchbar-menu-filter-properties');
    await clickButton(properties.locator('.trigger-content [data-action="open-context"]'));
    const dropdown = searchBar.locator('.custom-content-menu');
    await dropdown.locator(`.custom-content-menu-button[data-value="${filter}"]`).click();

    return searchBar.locator(`.gtx-chip[data-id="${filter}"]`);
}

export async function setChipOperator(chip: Locator, operatorId: string): Promise<void> {
    await chip.locator('.gtx-chip-operator .default-trigger').click();
    await chip.locator(`.custom-content-menu .custom-content-menu-button[data-value="${operatorId}"]`).click();
}

export async function setStringChipValue(chip: Locator, value: string | number): Promise<void> {
    await chip.locator('input.gtx-chip-input-value-inner-string').fill(`${value}`);
}

export async function setDateChipValue(chip: Locator, value: Date): Promise<void> {
    await chip.locator('.gtx-chip-input-value-inner-date .box-wrapper').click();
    const datePickerModal = chip.page().locator('gtx-date-time-picker-modal');
    await selectDateInPicker(datePickerModal, value);
    await clickModalAction(datePickerModal, 'confirm');
}

export function findColorPickerPaletteColor(picker: Locator, color: string): Locator {
    return picker.locator(`.palette .palette-entry[data-value="${color.toLowerCase()}"]`);
}

export function findNthColorPickerPaletteColor(picker: Locator, index: number): Locator {
    return picker.locator('.palette .palette-entry').nth(index);
}

export async function pickPaletteColor(page: Page, slot: string, colorOrIndex: string | number): Promise<string> {
    return test.step(`Pick palette color ${typeof colorOrIndex === 'number' ? 'on index ' + colorOrIndex : colorOrIndex}`, async () => {
        const dropdown = findDynamicDropdown(page, slot);
        const colorPicker = dropdown.locator('.context-menu-content gtx-aloha-color-picker-renderer');
        const paletteColor = typeof colorOrIndex === 'number'
            ? findNthColorPickerPaletteColor(colorPicker, colorOrIndex)
            : findColorPickerPaletteColor(colorPicker, colorOrIndex);
        const pickedHexColor = await paletteColor.getAttribute('data-value');
        await paletteColor.click();

        // If the dropdown needs a confirmation, then we have to click the confirm button
        if (await dropdown.evaluate((el) => el.classList.contains('with-confirm'))) {
            await dropdown.locator('.context-menu-header .header-confirm-button').click();
        }

        return pickedHexColor;
    });
}

export async function fgFindPaletteItem(grid: Locator, paletteId: string, isControl: boolean): Promise<Locator> {
    const leftSidePanel = grid.locator('.editor-panel.editor-panel--left');

    // If it isn't expanded, we have to open it, otherwise we can't see the controls
    if (!await leftSidePanel.evaluate((el) => el.classList.contains('expanded'))) {
        await leftSidePanel.locator('.panel-header .panel-toggle-btn').click();
    }

    return leftSidePanel.locator(`.palette .palette-item[data-element-type="${paletteId}"][data-is-control="${isControl ? 'true' : 'false'}"]`);
}

interface FGDropTarget {
    position?: number;
    containerId?: string;
}

interface FGElement {
    id: string;
    rect: DOMRect;
}

const DRAG_THRESHOLD = 2;

export function fgFindDropContainer(grid: Locator, containerId?: string): Locator {
    if (!containerId) {
        return grid.locator('.editor-main .editor-drop-container.editor-drop-container--root');
    }

    return grid.locator(`.editor-main .editor-drop-container[data-drop-container-id="${containerId}"]`);
}

/**
 * Finds the form-item of an element which is a direct child of the given container
 * (root container, if no `containerId` is given). This is needed as element ids may not
 * be unique across the whole form, i.E. elements nested in an aggregate may re-use ids from
 * outside the aggregate.
 */
export function fgFindElement(grid: Locator, elementId: string, containerId?: string): Locator {
    return fgFindDropContainer(grid, containerId).locator(`> .form-item[data-element-id="${elementId}"]`);
}

async function fgComputeDropTarget(grid: Locator, target?: FGDropTarget): Promise<{
    containerEl: Locator;
    targetPosition: { x: number; y: number };
    entries: FGElement[];
}> {
    // The layout of the grid is animated (i.E. the columns when a sidebar opens after selecting/adding an element).
    // The positions have to be measured once the layout settled, as the drop would otherwise land on a wrong element.
    // Playwright doesn't wait for it, since the drags are forced (which skips the stable check).
    await grid.evaluate((el) => Promise.all(el.getAnimations({ subtree: true })
        .filter((anim) => anim.effect?.getComputedTiming().iterations !== Infinity)
        .map((anim) => anim.finished.catch(() => null)),
    ));

    const containerEl = fgFindDropContainer(grid, target?.containerId);

    const containerRect = await containerEl.evaluate((el) => el.getBoundingClientRect());
    const entries: FGElement[] = await containerEl.evaluate((el) => {
        return Array.from(el.children).map((child) => {
            return {
                id: child.getAttribute('data-element-id'),
                rect: child.getBoundingClientRect(),
            };
        });
    });

    let targetPosition: { x: number; y: number };
    // If no position was provided, or it out of bounds, we default to adding it to the end
    // of the container.
    if (
        target?.position == null
        || (target.position >= entries.length)
        || entries.length === 0
    ) {
        if (entries.length > 0) {
            const ent = entries[entries.length - 1];
            // Target a point well within the last entry itself (roughly its top-left third),
            // rather than past its edge: Most containers/aggregates span the full row/container
            // width & height, so aiming beside/below them would place the point outside of the
            // container's actual bounds. Landing solidly inside the entry (rather than right at
            // its edge, which may be a layout gap between its header and its own nested elements
            // container that is actually still part of an ANCESTOR element) also reliably avoids
            // being interpreted as hovering over any of ITS OWN nested elements/ancestors.
            targetPosition = {
                x: (ent.rect.x - containerRect.x) + (ent.rect.width * 0.3),
                y: (ent.rect.y - containerRect.y) + (ent.rect.height * 0.3),
            };
        } else {
            targetPosition = {
                x: DRAG_THRESHOLD,
                y: DRAG_THRESHOLD,
            };
        }
    } else {
        const ent = entries[target.position];
        targetPosition = {
            // Stay horizontally well within the entry: Its left edge may be overlapped by the
            // (expanded) palette panel, which would then receive the drop instead.
            x: (ent.rect.x - containerRect.x) + (ent.rect.width * 0.3),
            y: (ent.rect.y - containerRect.y) + DRAG_THRESHOLD,
        };
    }

    return { containerEl, targetPosition, entries };
}

export async function fgAddPaletteItemToGrid(grid: Locator, item: Locator, target?: FGDropTarget): Promise<Locator> {
    const { containerEl, targetPosition, entries } = await fgComputeDropTarget(grid, target);

    await item.dragTo(containerEl, {
        targetPosition,
    });

    if (entries.length === 0) {
        return containerEl.locator('> .form-item');
    }

    // Exclude the elements which were already present, so only the newly added one remains.
    // Note: `filter({ hasNot })` can't be used for this, as it only checks descendants, not the element itself.
    return containerEl.locator(`> .form-item${entries.map((ent) => `:not([data-element-id="${ent.id}"])`).join('')}`);
}

export async function fgAddControl(grid: Locator, controlId: string, target?: FGDropTarget): Promise<Locator> {
    const item = await fgFindPaletteItem(grid, controlId, true);
    if (item == null) {
        return null;
    }

    return fgAddPaletteItemToGrid(grid, item, target);
}

/**
 * Drags an existing element (already present in the grid) to a different position/container.
 * Does not report whether the move was actually applied or blocked - inspect the resulting DOM
 * (i.E. via {@link fgFindElement}) to determine that.
 */
export async function fgMoveElement(grid: Locator, source: Locator, target?: FGDropTarget): Promise<void> {
    const { containerEl, targetPosition } = await fgComputeDropTarget(grid, target);

    await source.dragTo(containerEl, {
        // The source element's bounding box includes all of its own nested elements (if it is a
        // container/aggregate), so its default (center) grab point may actually be located over a
        // NESTED child rather than over the element itself. Grab it near its own header instead.
        sourcePosition: { x: 20, y: 20 },
        targetPosition,
        // Deeply/newly nested drop-containers may be very small (e.g. empty) or visually overlap
        // with an ancestor's own chrome, which Playwright's actionability check interprets as the
        // ancestor "intercepting" the pointer. The actual drop is handled by SortableJS via the
        // real mouse coordinates (verified to correctly resolve to the intended container), so it
        // is safe to skip that check here.
        force: true,
    });
}

/**
 * Drags an existing root-level element (already present in the grid) onto the tab of another page,
 * to move it to that page.
 */
export async function fgMoveElementToPage(grid: Locator, source: Locator, pageIndex: number): Promise<void> {
    // Target the label of the tab instead of the tab itself: The children of the page tab are treated as
    // sortable items, and SortableJS only inserts the dragged item when hovering one of them.
    // The center of the tab itself may be a gap between them, in which case the drop is ignored.
    const pageTabLabel = grid.locator(`gtx-form-page-manager .page-tab[data-page-index="${pageIndex}"] .page-tab-label`);
    const page = grid.page();

    // The source element's bounding box includes all of its own nested elements (if it is a
    // container/aggregate), so its center may actually be located over a NESTED child rather
    // than over the element itself. Grab it near its own header instead.
    const sourceBox = await source.boundingBox();

    // `dragTo` jumps straight to the target and drops, which only emits a `dragenter` and `drop`.
    // SortableJS however only moves the item into the target list on `dragover`, so without it the
    // drop onto the page tab is ignored. Therefore, move the mouse manually in steps over the tab.
    await page.mouse.move(sourceBox.x + 20, sourceBox.y + 20);
    await page.mouse.down();
    await page.mouse.move(sourceBox.x + 20 + (DRAG_THRESHOLD * 5), sourceBox.y + 20, { steps: 5 });

    // The page tabs change their styling once a drag has started, so only measure the tab afterwards.
    const targetBox = await pageTabLabel.boundingBox();
    await page.mouse.move(targetBox.x + (targetBox.width / 2), targetBox.y + (targetBox.height / 2), { steps: 10 });
    await page.mouse.move(targetBox.x + (targetBox.width / 2) + DRAG_THRESHOLD, targetBox.y + (targetBox.height / 2), { steps: 5 });
    // SortableJS animates the insertion (and ignores events while doing so), so give it a moment before dropping.
    await page.waitForTimeout(200);
    await page.mouse.up();
}

/**
 * Starts dragging an existing element and keeps holding it, so the state of the grid *during* a
 * drag (i.E. which containers are blocked) can be inspected in the `whileDragging` callback.
 * The element is released at the position it was picked up from afterwards.
 */
export async function fgHoldDrag(grid: Locator, source: Locator, whileDragging: () => Promise<void>): Promise<void> {
    const page = grid.page();
    // The grid is animated when it's opened or when the mode changes. Hovering waits until the element
    // doesn't move anymore, as we'd otherwise get an outdated position and miss the element.
    await source.hover({ position: { x: 20, y: 20 } });
    // Grab it near its own header, for the same reasons as in `fgMoveElement`.
    const sourceBox = await source.boundingBox();
    const startX = sourceBox.x + 20;
    const startY = sourceBox.y + 20;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + (DRAG_THRESHOLD * 5), startY + (DRAG_THRESHOLD * 5), { steps: 5 });

    try {
        await whileDragging();
    } finally {
        await page.mouse.move(startX, startY, { steps: 5 });
        await page.mouse.up();
    }
}

/**
 * Attempts to resize an element by dragging its right edge (where the resize-handle is located) by the
 * given amount of columns. Intentionally doesn't use the handle itself, so it can also be used to verify
 * that resizing is not possible when there is no handle.
 */
export async function fgDragElementEdge(grid: Locator, element: Locator, columns: number): Promise<void> {
    const page = grid.page();
    await element.hover();

    const elementBox = await element.boundingBox();
    const containerBox = await element.locator('xpath=..').boundingBox();
    const startX = elementBox.x + elementBox.width - (DRAG_THRESHOLD * 2);
    const y = elementBox.y + (elementBox.height / 2);

    await page.mouse.move(startX, y);
    await page.mouse.down();
    await page.mouse.move(startX + ((containerBox.width / 12) * columns), y, { steps: 10 });
    await page.mouse.up();
}

export async function fgAddBlock(grid: Locator, blockId: string, target: FGDropTarget): Promise<Locator> {
    const item = await fgFindPaletteItem(grid, blockId, false);
    if (item == null) {
        return null;
    }

    return fgAddPaletteItemToGrid(grid, item, target);
}

export function fgFindEditSidebar(grid: Locator): Locator {
    return grid.locator('.editor-panel.editor-panel--right');
}

export async function fgSelectElementTab(sidebar: Locator, tab: 'definition' | 'settings' | 'translations'): Promise<Locator> {
    await sidebar.locator(`.element-tabs > .tab-links > .tab-link[data-id="${tab}"]`).click();
    return sidebar.locator(`.element-tabs .tab-content[data-id="${tab}"]`);
}

export async function toggleDisplayAllCheckbox(
    page: Page,
    elements: Locator,
    dataAction: 'toggle-wastebin' | 'toggle-language-display',
    toggled: boolean,
): Promise<void> {
    const itemDropdown = elements.locator('item-list-header gtx-dropdown-list').last();
    const formDropdown = elements.locator('gtx-form-list-header gtx-dropdown-list').last();

    // if the itemsDropdown element doesn't exist, it is a form so the formDropdown element should be used
    const dropdown = await itemDropdown.count() > 0
        ? await openContext(itemDropdown)
        : await openContext(formDropdown);

    await expect(dropdown.locator(`[data-action="${dataAction}"] input[type="checkbox"]`)).toHaveAttribute('data-state', `${toggled}`);

    const [request] = await Promise.all([
        waitForResponseFrom(page, 'POST', dataAction.indexOf('wastebin') >= 0 ? 'rest/user/me/data/displayDeleted' : 'rest/user/me/data/displayAllLanguages'),
        dropdown.locator(`[data-action="${dataAction}"]`).click(),
    ]);

    const body = request.request().postDataJSON();

    expect(body).toBe(!toggled);

    await expect(dropdown).toBeHidden();
}

/**
 * Helper function to add plugins temporarily to the end of the data-aloha-plugins string.
 * Plugins which are already loaded are not added again.
 * @param page - The current page.
 * @param plugin - The plugin source(s) (example: "common/characterpicker").
 */
export function addTemporaryAlohaPlugin(page: Page, plugin: string | string[]): Promise<Disposable> {
    const toAdd = Array.isArray(plugin) ? plugin : [plugin];

    // The aloha-page must not be intercepted and fulfilled by playwright: A fulfilled document has no server IP,
    // which chromium treats as a public address space. All requests of it to the CMS (private address space)
    // are then blocked by the "Local Network Access" checks, and Aloha is never initialized.
    // Instead, the attribute is updated in the page itself. Aloha only reads it once `aloha.js` is executed,
    // which can only happen after the (parser inserted) script element has been observed here.
    return page.addInitScript((pluginsToAdd: string[]) => {
        if (!window.location.pathname.includes('alohapage')) {
            return;
        }

        const ATTR = 'data-aloha-plugins';
        const addPlugins = (script: Element): void => {
            const plugins = script.getAttribute(ATTR);
            const loaded = plugins.split(',').map((name) => name.trim());
            const missing = pluginsToAdd.filter((name) => !loaded.includes(name));
            if (missing.length > 0) {
                script.setAttribute(ATTR, [plugins, ...missing].join(','));
            }
        };

        const observer = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                for (const node of Array.from(mutation.addedNodes)) {
                    if (node instanceof HTMLScriptElement && node.hasAttribute(ATTR)) {
                        addPlugins(node);
                        observer.disconnect();
                        return;
                    }
                }
            }
        });
        observer.observe(document, { childList: true, subtree: true });
    }, toAdd);
}

export async function navigateToFolder(page: Page, folderId: string | number): Promise<void> {
    await test.step(`Navigating to folder: ${folderId}`, async () => {
        const list = findList(page, ITEM_TYPE_FOLDER);
        const folder = findItem(list, folderId);
        // Use the wildcard here instead, since if we used a globalId for the selector, the breadcrumb would
        // still be loaded with the local ID, causing this to fail otherwise.
        const breadcrumbReq = waitForResponseFrom(page, 'GET', '/rest/folder/breadcrumb/*');
        await folder.locator('.item-primary .item-name-router-link').click();
        await breadcrumbReq;
    });
}
