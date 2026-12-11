import { useTranslation } from 'react-i18next';

import styles from './StartPage.module.css';

/** The Studio's start page, the only route of the first version. */
export function StartPage() {
    const { t } = useTranslation();

    return (
        <main className={styles.page}>
            <h1 className={styles.title}>{t('studio.start.title')}</h1>
            <p className={styles.intro}>{t('studio.start.intro')}</p>
        </main>
    );
}
