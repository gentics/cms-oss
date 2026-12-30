import { AsteriskIcon, CheckIcon, ChevronLeftIcon, CircleCheckIcon, ComponentIcon, DatabaseIcon, InfoIcon, LinkIcon, type LucideIcon, MousePointerClickIcon, PencilIcon, PilcrowIcon, RefreshCcwDotIcon, SquareDashedIcon, TextCursorInputIcon, TrashIcon, UngroupIcon } from 'lucide-react';
import { type FocusEvent, type KeyboardEvent, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@shared/components/ui/tooltip';

import { canRemovePart, canSetKind, type ExternalRole, INPUT_TYPES, NAME_MAX_LENGTH, roleOf, type SettableKind } from '@/helper/tagTypeSettings/tagTypeSettings';
import type { TagType, TagTypePart } from '@/helper/tagTypeStructure/tagTypeStructure';
import type { useTagTypeSettings } from '@/hooks/useTagTypeSettings';

import styles from './TagTypeSettings.module.css';

interface TagTypeSettingsProps {
    settings: ReturnType<typeof useTagTypeSettings> & { tagType: TagType };
}

/** A tag type's icon by its kind (mockup `hIc`), as in the Tag types list. */
const ICONS: Record<TagType['kind'], LucideIcon> = { content: ComponentIcon, layout_only: SquareDashedIcon, integration: DatabaseIcon, list: ComponentIcon };

/** The kinds the switch offers (mockup `KIND`). */
const KINDS: { kind: SettableKind; icon: LucideIcon; label: string; hint: string }[] = [
    { kind: 'layout_only', icon: SquareDashedIcon, label: 'studio.tagTypes.kind.layout_only', hint: 'studio.tagTypes.settings.layoutHint' },
    { kind: 'content', icon: ComponentIcon, label: 'studio.tagTypes.kind.content', hint: 'studio.tagTypes.settings.contentHint' },
    { kind: 'integration', icon: DatabaseIcon, label: 'studio.tagTypes.kind.integration', hint: 'studio.tagTypes.settings.integrationHint' },
];

/** A role's icon (mockup `H_ROLE_IC`). */
const ROLE_ICONS: Record<ExternalRole['role'], LucideIcon> = { input: TextCursorInputIcon, button: MousePointerClickIcon, output: PilcrowIcon };

/** The value of a role in its select: `input:<type>`, `button` or `output` (mockup `hExternalHTML`). */
function roleValue(role: ExternalRole) {
    return role.role === 'input' ? `input:${role.inputType}` : role.role;
}

/** The role a select value stands for; an input field stays required while it stays an input field. */
function toRole(value: string, current: ExternalRole): ExternalRole {
    const type = INPUT_TYPES.find((candidate) => value === `input:${candidate}`);

    if (type) {
        return { role: 'input', inputType: type, isRequired: current.role === 'input' && current.isRequired };
    }

    return value === 'button' ? { role: 'button' } : { role: 'output' };
}

/** Applies a name field on Enter (by leaving it, which applies it on blur). */
function blurOnEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
        event.currentTarget.blur();
    }
}

/** A name field left: an empty one shows the name it keeps again; the name goes to `apply`. */
function applyName(event: FocusEvent<HTMLInputElement>, kept: string, apply: (name: string) => void) {
    const field = event.currentTarget;

    if (!field.value.trim()) {
        field.value = kept;
    }

    apply(field.value);
}

/**
 * A tag type's settings in the panel (mockup `hInspHTML`), in place of the layers while they are open: "All tag types"
 * goes back (and discards a draft, `useCloseTagTypeSettings`). The head: its kind's icon, its name (applied on Enter or
 * when leaving the field; empty keeps the old one) and, for content, "Reusable" (pressed: in the editors' toolkit; off:
 * only in this template). "Type" switches between Layout only, Content (needs parts) and External data (mockup
 * `setcls`: with the mockup's example connection, `setKind`); a list shows its kind. External data lists the fields the
 * service needs, which editors cannot change (mockup `hExternalHTML`): number, name, role (an input field of a type, a
 * submit button or a display; `roleOf`), Required for an input field, and Remove. Layout only says that it stays as it is; content lists its parts (mockup
 * `hInternalHTML`), one row each: number, name, what it may hold (or its fixed value), while editable its sample (the
 * template's text at first, shown in the preview; applied on Enter or when leaving the field, empty removes it),
 * Editable (off: fixed, keeps the template's text), Required (only while editable) and Remove (not the last part). The foot: "Dissolve “X”"
 * (not for a draft, mockup) and "Confirm" while it is a draft or unconfirmed.
 *
 * A part's row and its pin in the page go together (mockup `.hprow`, `hOpenPart`): hovering one marks the other, a
 * click on the pin opens the row (tinted, its number filled, scrolled into view), and so does the focus in the row.
 * After a change of a confirmed tag type the foot says "Tag type updated" for a moment (mockup `hUpdMsg`).
 */
export function TagTypeSettings({ settings }: TagTypeSettingsProps) {
    const { t } = useTranslation();
    const { tagType, isDraft } = settings;
    const Icon = ICONS[tagType.kind];
    const isSettable = tagType.kind !== 'list';
    const hasParts = tagType.kind !== 'layout_only';
    const isExternal = tagType.kind === 'integration';
    const isReusable = tagType.reusable ?? false;
    const partsRef = useRef<HTMLOListElement>(null);
    // The (i) beside "Type" (mockup `hInfoTip`): one paragraph per line, "Heading: text"; none for layout only.
    const info = tagType.kind === 'integration'
        ? [`${t('studio.tagTypes.settings.externalHead')}: ${t('studio.tagTypes.settings.externalInfo')}`, t('studio.tagTypes.settings.changeHint')]
        : tagType.kind === 'content'
            ? [
                `${t('studio.tagTypes.settings.change')}: ${t('studio.tagTypes.settings.changeHint')}`,
                `${t('studio.tagTypes.settings.reusable')}: ${t('studio.tagTypes.settings.reusableDescription')}`,
                `${t('studio.tagTypes.settings.only')}: ${t('studio.tagTypes.settings.onlyDescription')}`,
            ]
            : [];
    const reusableTitle = isReusable
        ? `${t('studio.tagTypes.settings.reusable')}: ${t('studio.tagTypes.settings.reusableDescription')}`
        : `${t('studio.tagTypes.settings.only')}: ${t('studio.tagTypes.settings.onlyDescription')}`;

    useEffect(() => {
        const row = settings.openPartId ? partsRef.current?.querySelector(`[data-part-id="${CSS.escape(settings.openPartId)}"]`) : null;

        // jsdom has no `scrollIntoView`.
        row?.scrollIntoView?.({ block: 'nearest' });
    }, [settings.openPartId]);

    function partSummary(part: TagTypePart) {
        if (part.editors === 'fixed') {
            return part.value ? `“${part.value}”` : t('studio.tagTypes.settings.fixed');
        }

        return (part.field_types ?? []).map((type) => t(`studio.tagTypes.fieldType.${type}`, { defaultValue: type })).join(', ');
    }

    // The role select's choices (mockup `hExternalHTML`: one per input type, then button and display).
    const roleItems: Record<string, string> = Object.fromEntries([
        ...INPUT_TYPES.map((type) => [`input:${type}`, `${t('studio.tagTypes.settings.roleInput')} · ${t(`studio.tagTypes.settings.inputTypes.${type}`)}`]),
        ['button', t('studio.tagTypes.settings.roleButton')],
        ['output', t('studio.tagTypes.settings.roleOutput')],
    ]);

    function partRow(part: TagTypePart, index: number) {
        const isEditable = part.editors !== 'fixed';
        const removeTitle = canRemovePart(tagType) ? t('studio.tagTypes.settings.removePart') : t('studio.tagTypes.settings.lastPart');
        const role = isExternal ? roleOf(part) : null;
        const RoleIcon = role ? ROLE_ICONS[role.role] : PilcrowIcon;

        return (
            <li
                key={part.id}
                className={styles.part}
                data-editors={part.editors}
                data-part-id={part.id}
                data-open={settings.openPartId === part.id || undefined}
                data-hovered={settings.hoveredPartId === part.id || undefined}
                onMouseEnter={() => settings.hoverPart(part.id)}
                onMouseLeave={() => settings.hoverPart(null)}
                onFocus={() => settings.openPart(part.id)}
            >
                <span className={styles.number} aria-hidden="true">{index + 1}</span>
                <span className={styles.partMain}>
                    <Input
                        variant="inline"
                        key={`${part.id}:${part.name}`}
                        defaultValue={part.name}
                        aria-label={t('studio.tagTypes.settings.partName')}
                        spellCheck={false}
                        onKeyDown={blurOnEnter}
                        onBlur={(event) => applyName(event, part.name, (name) => settings.renamePart(part.id, name))}
                    />
                    {role
                        ? (
                            <span className={styles.role}>
                                <RoleIcon size={14} aria-hidden="true" />
                                <Select items={roleItems} value={roleValue(role)} onValueChange={(value) => value && settings.setPartRole(part.id, toRole(value, role))}>
                                    <SelectTrigger size="compact" aria-label={t('studio.tagTypes.settings.role')} title={t('studio.tagTypes.settings.role')}>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {Object.entries(roleItems).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                            </span>
                        )
                        : <span className={styles.meta}>{partSummary(part)}</span>}
                    {!role && isEditable && (
                        <span className={styles.sample}>
                            <Input
                                key={`${part.id}:${part.value ?? ''}`}
                                defaultValue={part.value ?? ''}
                                placeholder={t('studio.tagTypes.settings.samplePlaceholder')}
                                aria-label={t('studio.tagTypes.settings.sample')}
                                title={t('studio.tagTypes.settings.sampleTitle')}
                                onKeyDown={blurOnEnter}
                                onBlur={(event) => settings.setPartValue(part.id, event.currentTarget.value)}
                            />
                        </span>
                    )}
                </span>
                <span className={styles.tools}>
                    {!isExternal && (
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-pressed={isEditable}
                            aria-label={t('studio.tagTypes.settings.editable')}
                            title={t('studio.tagTypes.settings.editable')}
                            onClick={() => settings.setPartEditors(part, isEditable ? 'fixed' : 'editable')}
                        >
                            <PencilIcon size={16} />
                        </Button>
                    )}
                    {role?.role === 'input' && (
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-pressed={role.isRequired}
                            aria-label={t('studio.tagTypes.settings.required')}
                            title={t('studio.tagTypes.settings.required')}
                            onClick={() => settings.setPartRole(part.id, { ...role, isRequired: !role.isRequired })}
                        >
                            <AsteriskIcon size={16} />
                        </Button>
                    )}
                    {!role && (
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-pressed={part.editors === 'required'}
                            aria-label={t('studio.tagTypes.settings.required')}
                            title={t('studio.tagTypes.settings.required')}
                            disabled={!isEditable}
                            focusableWhenDisabled
                            onClick={() => settings.setPartEditors(part, part.editors === 'required' ? 'editable' : 'required')}
                        >
                            <AsteriskIcon size={16} />
                        </Button>
                    )}
                    <Button
                        variant="ghost-danger"
                        size="icon"
                        aria-label={removeTitle}
                        title={removeTitle}
                        disabled={!canRemovePart(tagType)}
                        focusableWhenDisabled
                        onClick={() => settings.removePart(part.id)}
                    >
                        <TrashIcon size={16} />
                    </Button>
                </span>
            </li>
        );
    }

    return (
        <section className={styles.settings} data-kind={tagType.kind} aria-label={t('studio.tagTypes.settings.label', { name: tagType.name })}>
            <div>
                <Button variant="ghost" size="sm" onClick={settings.close}>
                    <ChevronLeftIcon size={14} />
                    {t('studio.tagTypes.settings.back')}
                </Button>
            </div>

            <div className={styles.head}>
                <span className={styles.chip} aria-hidden="true"><Icon size={18} /></span>
                <span className={styles.name}>
                    <Input
                        variant="inline"
                        key={`${tagType.id}:${tagType.name}`}
                        defaultValue={tagType.name}
                        maxLength={NAME_MAX_LENGTH}
                        aria-label={t('studio.tagTypes.settings.name')}
                        onKeyDown={blurOnEnter}
                        onBlur={(event) => applyName(event, tagType.name, settings.rename)}
                    />
                </span>
                {tagType.kind === 'content' && (
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-pressed={isReusable}
                        aria-label={t('studio.tagTypes.settings.reusable')}
                        title={reusableTitle}
                        onClick={() => settings.setReusable(!isReusable)}
                    >
                        <RefreshCcwDotIcon size={16} />
                    </Button>
                )}
            </div>

            {tagType.kind === 'content' && settings.lookAlikes.count > 0 && (
                <div>
                    <Button
                        variant="outline"
                        aria-pressed={settings.isLinkAllOn}
                        title={t('studio.tagTypes.settings.linkAllTitle', {
                            count: settings.lookAlikes.count,
                            template: settings.lookAlikes.count > 1 ? `${settings.lookAlikes.template} ×${settings.lookAlikes.count}` : settings.lookAlikes.template,
                        })}
                        onClick={settings.toggleLinkAll}
                    >
                        <LinkIcon size={14} />
                        {t('studio.tagTypes.settings.linkAll')}
                    </Button>
                </div>
            )}

            <div className={styles.group}>
                <span className={styles.label}>{t('studio.tagTypes.settings.type')}</span>
                {isSettable
                    ? (
                        <div className={styles.kindRow}>
                            <div className={styles.kinds} role="group" aria-label={t('studio.tagTypes.settings.type')}>
                                {KINDS.map(({ kind, icon: KindIcon, label, hint }) => {
                                    const isAllowed = canSetKind(tagType, kind);
                                    const title = isAllowed ? t(hint) : `${t(hint)} ${t('studio.tagTypes.settings.contentNeedsParts')}`;

                                    return (
                                        <Button
                                            key={kind}
                                            variant="segment"
                                            size="segment"
                                            aria-pressed={tagType.kind === kind}
                                            title={title}
                                            disabled={!isAllowed}
                                            focusableWhenDisabled
                                            onClick={() => settings.setKind(kind)}
                                        >
                                            <KindIcon size={14} />
                                            {t(label)}
                                        </Button>
                                    );
                                })}
                            </div>
                            {info.length > 0 && (
                                <Tooltip>
                                    <TooltipTrigger
                                        render={(
                                            <Button variant="ghost" size="icon" aria-label={t('studio.tagTypes.settings.info')}>
                                                <InfoIcon size={16} />
                                            </Button>
                                        )}
                                    />
                                    <TooltipContent side="bottom" align="end">
                                        {info.map((line) => <p key={line} className={styles.infoLine}>{line}</p>)}
                                    </TooltipContent>
                                </Tooltip>
                            )}
                        </div>
                    )
                    : <span className={styles.kind}>{t(`studio.tagTypes.kind.${tagType.kind}`)}</span>}
            </div>

            {tagType.kind === 'layout_only' && <p className={styles.note}>{t('studio.tagTypes.settings.staticBody')}</p>}

            {hasParts && (tagType.parts?.length ?? 0) > 0 && (
                <ol ref={partsRef} className={styles.parts} aria-label={t('studio.tagTypes.settings.parts')}>
                    {(tagType.parts ?? []).map(partRow)}
                </ol>
            )}

            <div className={styles.foot}>
                <div className={styles.buttons}>
                    {!isDraft && (
                        <Button variant="danger" fullWidth onClick={settings.dissolve}>
                            <UngroupIcon size={16} />
                            <span className={styles.buttonText}>{t('studio.tagTypes.settings.dissolve', { name: tagType.name })}</span>
                        </Button>
                    )}
                    {(isDraft || !tagType.confirmed || settings.isLinkAllOn) && (
                        <Button variant="primary" fullWidth onClick={settings.confirm}>
                            <CheckIcon size={16} />
                            {t('studio.tagTypes.settings.confirm')}
                        </Button>
                    )}
                </div>
                {settings.updated && tagType.confirmed && !isDraft && !settings.isLinkAllOn && (
                    <span key={settings.updated.count} className={styles.updated} role="status" data-leaving={settings.updated.isLeaving || undefined}>
                        <CircleCheckIcon size={16} />
                        {t('studio.tagTypes.settings.updated')}
                    </span>
                )}
            </div>
        </section>
    );
}
