import { SparklesIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { ThinkingDots } from '@shared/components/ThinkingDots/ThinkingDots';
import { Button } from '@shared/components/ui/button';

import { useDecompose } from '@/hooks/useDecompose';
import { useTemplateSet } from '@/hooks/useTemplateSetQueries';
import { useDecomposeStore } from '@/store/useDecomposeStore';
import { useTagTypeStore } from '@/store/useTagTypeStore';

import styles from './DecomposeAi.module.css';

/**
 * The panel's AI decomposition (mockup `hHeadHTML`, `.hhead .hwide`): a full-width button with sparkles, "Decompose with
 * AI" while the set has no tag types, "AI: propose the rest" while it has some, all by hand; gone once it has tag types
 * GenAIx proposed (mockup `cur.hand.ai`). Disabled until the set's tag types are loaded, and for a set without a node,
 * which GenAIx cannot work on (its title says so). While GenAIx works: its latest status (else "GenAIx is decomposing
 * …") with the dots of "Thinking" and "Cancel"; while the proposed tag types appear: "Decomposing … n of m tag types"
 * (mockup `dec.progress`). See `useDecompose`.
 */
export function DecomposeAi({ setId }: { setId: string }) {
    const { t } = useTranslation();
    const { data: set } = useTemplateSet(setId);
    const isLoaded = useTagTypeStore((state) => state.setId === setId);
    const tagTypes = useTagTypeStore((state) => state.tagTypes);
    const phase = useDecomposeStore((state) => state.phase);
    const statusText = useDecomposeStore((state) => state.statusText);
    const runId = useDecomposeStore((state) => state.runId);
    const reveal = useDecomposeStore((state) => state.reveal);
    const { start, cancel } = useDecompose(setId);

    if (phase === 'running') {
        return (
            <div className={styles.progress}>
                <span className={styles.status} role="status">
                    <ThinkingDots />
                    <span>{statusText || t('studio.decompose.working')}</span>
                </span>
                <Button variant="secondary" size="sm" disabled={!runId} onClick={() => void cancel()}>{t('studio.decompose.cancel')}</Button>
            </div>
        );
    }

    if (phase === 'revealing' && reveal) {
        return (
            <div className={styles.progress}>
                <span className={styles.status} role="status">
                    <ThinkingDots />
                    <span>{t('studio.decompose.progress', { n: reveal.shown, m: reveal.ids.length })}</span>
                </span>
            </div>
        );
    }

    if (tagTypes.some((tagType) => tagType.source === 'ai')) {
        return null;
    }

    const hasNoNode = set?.nodeId === null;

    return (
        <div className={styles.head}>
            <Button
                variant="primary"
                fullWidth
                disabled={!set || !isLoaded || hasNoNode}
                title={hasNoNode ? t('studio.decompose.noNode') : undefined}
                onClick={() => void start(tagTypes.length > 0 ? 'propose_rest' : 'decompose')}
            >
                <SparklesIcon size={14} />
                {tagTypes.length > 0 ? t('studio.decompose.proposeRest') : t('studio.decompose.decompose')}
            </Button>
        </div>
    );
}
