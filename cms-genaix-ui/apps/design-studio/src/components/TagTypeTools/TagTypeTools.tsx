import { GroupIcon, LinkIcon, type LucideIcon, MergeIcon, PencilIcon, PlusIcon, ScissorsIcon, UngroupIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';

import type { TagTypeOffer, useTagTypeActions } from '@/hooks/useTagTypeActions';

import styles from './TagTypeTools.module.css';

interface TagTypeToolsProps {
    actions: ReturnType<typeof useTagTypeActions>;
}

/**
 * The tag type operations in the selection bar (mockup `hRenderSelBar`): Create tag type, or split it off when the
 * selection lies in one (G); Combine; Add to “X”; Same as X (L); Take out (Del); Dissolve (Shift+G); Edit, the settings
 * of the one tag type the selection lies in, all of it or a part (mockup `editPick`, `allIn`). Only those the
 * selection allows (`useTagTypeActions.offers`); one a rule refuses is disabled, its reason in its title and label, and
 * stays hoverable for it.
 */
export function TagTypeTools({ actions }: TagTypeToolsProps) {
    const { t } = useTranslation();
    const { offers } = actions;

    function tool(key: string, offer: TagTypeOffer | null, label: string, Icon: LucideIcon, onClick: () => void, text?: string) {
        if (!offer) {
            return null;
        }

        const reason = offer.blocked ? t(`studio.tagTypes.blocked.${offer.blocked}`, { name: offer.name ?? '' }) : '';
        const title = reason ? `${label} · ${reason}` : label;

        return (
            <Button key={key} variant="ghost" size={text ? 'sm' : 'icon'} aria-label={title} title={title} disabled={Boolean(reason)} focusableWhenDisabled onClick={onClick}>
                <Icon size={16} />
                {text && <span className={styles.text}>{text}</span>}
            </Button>
        );
    }

    const create = offers.group?.name ? t('studio.tagTypes.splitOff', { name: offers.group.name }) : t('studio.tagTypes.group');
    const tools = [
        tool('group', offers.group, create, GroupIcon, () => actions.groupSelection()),
        tool('combine', offers.combine, t('studio.tagTypes.combineTitle', { count: actions.info.owners.length }), MergeIcon, () => actions.combineSelection(), t('studio.tagTypes.combine')),
        tool('addTo', offers.addTo, t('studio.tagTypes.addTo', { name: offers.addTo?.name ?? '' }), PlusIcon, () => actions.addToSelection(), t('studio.tagTypes.addTo', { name: offers.addTo?.name ?? '' })),
        tool('link', offers.link, t('studio.tagTypes.sameAs', { name: offers.link?.name ?? '' }), LinkIcon, () => actions.linkSelection(), offers.link?.name),
        tool('takeOut', offers.takeOut, t('studio.tagTypes.takeOut'), ScissorsIcon, () => actions.takeOutSelection()),
        tool('dissolve', offers.dissolve, t('studio.tagTypes.dissolve'), UngroupIcon, () => actions.dissolveSelection()),
        tool('edit', offers.edit, t('studio.tagTypes.edit'), PencilIcon, () => actions.editSelection()),
    ].filter(Boolean);

    return tools.length > 0 && (
        <>
            <span className={styles.separator} aria-hidden="true" />
            {tools}
            <span className={styles.separator} aria-hidden="true" />
        </>
    );
}
