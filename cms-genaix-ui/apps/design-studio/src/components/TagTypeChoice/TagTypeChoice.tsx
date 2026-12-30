import { GroupIcon, MergeIcon, Repeat2Icon } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';

import type { useTagTypeActions } from '@/hooks/useTagTypeActions';

import styles from './TagTypeChoice.module.css';

interface TagTypeChoiceProps {
    actions: ReturnType<typeof useTagTypeActions>;
    /** Where it floats in the frame, as the selection bar would. */
    style?: CSSProperties;
}

/**
 * What the selection bar offers to choose in its place before an operation (`useTagTypeActions.choice`). Repetition detected
 * (mockup `he.repTitle`): group statically, or save the items as a repetition, recommended and in focus.
 * Combining tag types that appear alone on other pages (`gr.alsoOn`): which ones and where, then Combine. Cancel, or
 * Esc, goes back to the bar.
 */
export function TagTypeChoice({ actions, style }: TagTypeChoiceProps) {
    const { t } = useTranslation();
    const { choice } = actions;

    if (!choice) {
        return null;
    }

    const title = t(choice.kind === 'repeat' ? 'studio.tagTypes.repeatTitle' : 'studio.tagTypes.combineTitle', { count: actions.info.owners.length });

    return (
        <div role="group" aria-label={title} className={styles.card} style={style}>
            <div className={styles.head}>
                <span className={styles.title}>{title}</span>
                <Button variant="ghost" size="sm" onClick={actions.cancelChoice}>{t('studio.tagTypes.cancel')}</Button>
            </div>
            {choice.kind === 'repeat'
                ? <p className={styles.notice}>{t('studio.tagTypes.repeatListDescription', { count: choice.items.length })}</p>
                : choice.notices.map(({ name, pages }) => (
                    <p key={name} className={styles.notice}>{t('studio.tagTypes.alsoAloneOn', { name, pages: pages.join(', ') })}</p>
                ))}
            <div className={styles.choices}>
                {choice.kind === 'repeat'
                    ? (
                        <>
                            <Button variant="ghost" size="sm" onClick={() => actions.groupSelection(true)}>
                                <GroupIcon size={16} />
                                {t('studio.tagTypes.repeatPlain')}
                            </Button>
                            <Button variant="primary" size="sm" autoFocus onClick={actions.makeList}>
                                <Repeat2Icon size={16} />
                                {t('studio.tagTypes.repeatList')}
                            </Button>
                        </>
                    )
                    : (
                        <Button variant="primary" size="sm" autoFocus onClick={() => actions.combineSelection(true)}>
                            <MergeIcon size={16} />
                            {t('studio.tagTypes.combine')}
                        </Button>
                    )}
            </div>
        </div>
    );
}
