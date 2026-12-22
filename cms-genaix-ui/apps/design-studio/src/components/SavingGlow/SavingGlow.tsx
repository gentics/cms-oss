import { useTranslation } from 'react-i18next';

import { ThinkingDots } from '@shared/components/ThinkingDots/ThinkingDots';

import { SAVE_MORPH_NAME } from '@/helper/saveMorph/saveMorph';

import styles from './SavingGlow.module.css';

/**
 * Over the canvas's top right while "Save" runs (design.md §12 "Speichern-Glow", an exception decided 2026-12-22): a
 * glow of moving blues, white over them, and on a soft veil the "Thinking" dots, what is happening and that work
 * can go on meanwhile (no pill, decided 2026-12-22).
 * `isBuilding`: GenAIx builds what is saved, else the Studio saves alone. A live region; clicks go through it.
 */
export function SavingGlow({ isBuilding }: { isBuilding: boolean }) {
    const { t } = useTranslation();

    return (
        <div className={styles.glow} style={{ viewTransitionName: SAVE_MORPH_NAME }} role="status">
            <span className={styles.aura} aria-hidden />
            <span className={`${styles.aura} ${styles.secondAura}`} aria-hidden />
            <span className={styles.light} aria-hidden />
            <span className={`${styles.light} ${styles.secondLight}`} aria-hidden />
            <span className={styles.content}>
                <ThinkingDots />
                <span className={styles.text}>
                    <span className={styles.title}>{t(isBuilding ? 'studio.save.glow.building' : 'studio.save.glow.saving')}</span>
                    <span className={styles.hint}>{t('studio.save.glow.hint')}</span>
                </span>
            </span>
        </div>
    );
}
