import { useTranslation } from 'react-i18next';

import { ThinkingDots } from '@shared/components/ThinkingDots/ThinkingDots';

import styles from './SavingOverlay.module.css';

/**
 * Over the whole canvas while the set is saved (design.md §12 "Speichern-Overlay", decided 2026-12-23): says what is
 * going on and asks to wait. Nothing can be edited meanwhile, as GenAIx's new revision replaces the tag types worked
 * on; the canvas and the panel are `inert` for that (`useSavingTemplateSet`), the overlay itself only covers.
 * `isBuilding`: GenAIx builds what is saved, else the Studio saves alone. `isDecomposing`: GenAIx decomposes the set
 * instead (`useDecompose`), which locks the canvas for the same reason; the panel keeps its "Cancel".
 */
export function SavingOverlay({ isBuilding, isDecomposing = false }: { isBuilding: boolean; isDecomposing?: boolean }) {
    const { t } = useTranslation();

    return (
        <div className={styles.overlay}>
            <div className={styles.panel} role="status">
                <ThinkingDots isLarge />
                <span className={styles.title}>{t(isDecomposing ? 'studio.decompose.working' : isBuilding ? 'studio.save.overlay.building' : 'studio.save.overlay.saving')}</span>
                <span className={styles.hint}>{t('studio.save.overlay.hint')}</span>
            </div>
        </div>
    );
}
