import type { FrontendPromptConfig } from '@shared/services/cmsApiService/cmsApiService';

/**
 * The label the browser extension puts on every session it starts from a prompt captured on the portal
 * (GPU-2792). The dashboard lists these sessions while their plan waits (`CapturedPrompts`).
 */
export const FRONTEND_PROMPT_LABEL = 'frontend-prompt';

// A Chrome extension ID: 32 characters a-p, as the CMS checks them (`FrontendPromptConfig`).
const EXTENSION_ID = /^[a-p]{32}$/;

/** Whether `extensionId` is a Chrome extension ID the CMS allows the current user to connect. */
export function isAllowedExtension(config: FrontendPromptConfig, extensionId: string | undefined): extensionId is string {
    return config.enabled && config.allowed && extensionId !== undefined && EXTENSION_ID.test(extensionId)
        && config.extensionIds.includes(extensionId);
}

/**
 * Where the Workspace hands the extension its CMS API token: the redirect URL of
 * `chrome.identity.launchWebAuthFlow`, which only the extension with that ID receives. Token and expiry
 * (Unix timestamp in seconds) go into the fragment, so they never reach a server.
 */
export function extensionRedirectUrl(extensionId: string, token: string, expires: number): string {
    const fragment = new URLSearchParams({ token, expires: String(expires) });

    return `https://${extensionId}.chromiumapp.org/#${fragment}`;
}

/** The name of the CMS API token the extension gets, so the user recognises it in the CMS. */
export function extensionTokenName(now: Date = new Date()): string {
    return `frontend-prompt-${now.toISOString().slice(0, 10)}`;
}
