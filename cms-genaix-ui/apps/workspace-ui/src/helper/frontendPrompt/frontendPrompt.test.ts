import { describe, expect, it } from 'vitest';

import type { FrontendPromptConfig } from '@shared/services/cmsApiService/cmsApiService';

import { extensionRedirectUrl, extensionTokenName, isAllowedExtension } from './frontendPrompt';

const ID = 'abcdefghijklmnopabcdefghijklmnop';

const config: FrontendPromptConfig = { enabled: true, allowed: true, extensionIds: [ID], tokenLifetime: 3600 };

describe('isAllowedExtension', () => {
    it('allows a configured extension', () => {
        expect(isAllowedExtension(config, ID)).toBe(true);
    });

    it('refuses an extension that is not configured, a malformed ID and a missing one', () => {
        expect(isAllowedExtension(config, 'ponmlkjihgfedcbaponmlkjihgfedcba')).toBe(false);
        expect(isAllowedExtension({ ...config, extensionIds: ['not-an-id'] }, 'not-an-id')).toBe(false);
        expect(isAllowedExtension(config, undefined)).toBe(false);
    });

    it('refuses everything when the user is not allowed or the feature is off', () => {
        expect(isAllowedExtension({ ...config, allowed: false }, ID)).toBe(false);
        expect(isAllowedExtension({ ...config, enabled: false }, ID)).toBe(false);
    });
});

describe('extensionRedirectUrl', () => {
    it('puts token and expiry into the fragment of the extension\'s redirect URL', () => {
        const url = new URL(extensionRedirectUrl(ID, 'a+b/c', 1_800_000_000));

        expect(url.origin).toBe(`https://${ID}.chromiumapp.org`);
        expect(url.search).toBe('');

        const fragment = new URLSearchParams(url.hash.slice(1));

        expect(fragment.get('token')).toBe('a+b/c');
        expect(fragment.get('expires')).toBe('1800000000');
    });
});

describe('extensionTokenName', () => {
    it('names the token with the day it was created', () => {
        expect(extensionTokenName(new Date('2026-12-28T13:00:00Z'))).toBe('frontend-prompt-2026-12-28');
    });
});
