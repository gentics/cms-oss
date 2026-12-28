import { useMutation, useQuery } from '@tanstack/react-query';
import { PlugIcon } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';
import { errorMessageKey } from '@shared/helper/errorMapper/errorMapper';
import { createCmsToken, getFrontendPromptConfig } from '@shared/services/cmsApiService/cmsApiService';

import { Topbar } from '@/components/Topbar/Topbar';
import { extensionRedirectUrl, extensionTokenName, isAllowedExtension } from '@/helper/frontendPrompt/frontendPrompt';

import styles from './ConnectExtensionPage.module.css';

// Query key of the frontend prompt settings (`GET /rest/frontendprompt/config`).
const FRONTEND_PROMPT_CONFIG_QUERY_KEY = ['cms', 'frontendPrompt', 'config'] as const;

interface ConnectExtensionPageProps {
    /** The ID of the extension that asks to be connected (`?extension=`). */
    extensionId?: string;
    /** Leaves for the extension's redirect URL; `window.location.replace` unless a test passes another. */
    leave?: (url: string) => void;
}

/**
 * The page at `/connect-extension` (GPU-2792), opened by the browser extension of the frontend prompt
 * capture through `chrome.identity.launchWebAuthFlow`. `LoginGate` has logged the user in already. If
 * the CMS allows the user to connect this extension (`GET /rest/frontendprompt/config`), "Connect"
 * creates a CMS API token of the user with the configured lifetime and hands it to the extension through
 * its redirect URL (`extensionRedirectUrl`). Nothing happens without the user's click: a link to this page
 * alone never issues a token.
 */
export function ConnectExtensionPage({ extensionId, leave = (url) => window.location.replace(url) }: ConnectExtensionPageProps) {
    const { t } = useTranslation();
    const headlineId = useId();
    const config = useQuery({ queryKey: FRONTEND_PROMPT_CONFIG_QUERY_KEY, queryFn: getFrontendPromptConfig, retry: false });
    const connect = useMutation({
        mutationFn: async ({ id, lifetime }: { id: string; lifetime: number }) => {
            const { token, expires } = await createCmsToken(extensionTokenName(), lifetime);

            return extensionRedirectUrl(id, token, expires);
        },
        onSuccess: leave,
    });

    let body;

    if (config.isPending) {
        body = <p className={styles.text}>{t('connectExtension.loading')}</p>;
    } else if (config.isError) {
        body = <p className={styles.text} role="alert">{t(errorMessageKey(config.error))}</p>;
    } else if (!config.data.enabled) {
        body = <p className={styles.text} role="alert">{t('connectExtension.disabled')}</p>;
    } else if (!config.data.allowed) {
        body = <p className={styles.text} role="alert">{t('connectExtension.notAllowed')}</p>;
    } else if (!isAllowedExtension(config.data, extensionId)) {
        body = <p className={styles.text} role="alert">{t('connectExtension.unknownExtension')}</p>;
    } else {
        const id = extensionId;
        const days = Math.round(config.data.tokenLifetime / 86400);

        body = (
            <>
                <p className={styles.text}>{t('connectExtension.explanation', { count: days })}</p>
                {connect.isError && <p className={styles.error} role="alert">{t('connectExtension.failed')}</p>}
                <div className={styles.actions}>
                    <Button
                        variant="primary"
                        disabled={connect.isPending || connect.isSuccess}
                        onClick={() => connect.mutate({ id, lifetime: config.data.tokenLifetime })}
                    >
                        {t('connectExtension.connect')}
                    </Button>
                    <Button variant="ghost" disabled={connect.isPending || connect.isSuccess} onClick={() => window.close()}>
                        {t('connectExtension.cancel')}
                    </Button>
                </div>
            </>
        );
    }

    return (
        <div className={styles.page}>
            <Topbar />
            <main className={styles.scroll}>
                <section className={styles.content} aria-labelledby={headlineId}>
                    <span className={styles.mark} aria-hidden>
                        <PlugIcon size={22} />
                    </span>
                    <h1 id={headlineId} className={styles.headline}>{t('connectExtension.title')}</h1>
                    {body}
                </section>
            </main>
        </div>
    );
}
