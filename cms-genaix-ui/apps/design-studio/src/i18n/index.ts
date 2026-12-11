import i18n from '@shared/i18n';

import de from './locales/de/common.json';
import en from './locales/en/common.json';

// The shared instance holds the library's keys (login, errors, ui); the Studio adds its own to the
// same `common` namespace, merged deeply, so `t('…')` finds both. `topbar.brand` replaces the
// library's, so the login names the Studio.
i18n.addResourceBundle('en', 'common', en, true, true);
i18n.addResourceBundle('de', 'common', de, true, true);

export default i18n;
