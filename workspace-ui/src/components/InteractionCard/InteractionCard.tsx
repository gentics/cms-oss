import { CheckIcon, CircleCheckIcon, CircleQuestionMarkIcon, MessageSquareIcon, SlidersHorizontalIcon, SparklesIcon, TimerOffIcon, XIcon } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { FormReferenceField } from '@/components/FormReferenceField/FormReferenceField';
import { ImageReferenceField, type ImageReferenceType } from '@/components/ImageReferenceField/ImageReferenceField';
import { PartCard } from '@/components/MessageParts/PartCard';
import { SelectableList } from '@/components/MessageParts/SelectableList';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { constructRequestTask, isConstructRequest, requestsConstruct } from '@/helper/constructRequest/constructRequest';
import { errorMessageKey } from '@/helper/errorMapper/errorMapper';
import { useCreateCmsTask } from '@/hooks/useCmsTasks';
import { useAnswerInteraction } from '@/hooks/useGenaixQueries';
import { lockAfterFailure, useInteractionLock } from '@/hooks/useInteractionLock';
import type { ConstructDraftPart, ContextReference, Interaction, InteractionAnswer, UserSettingPart } from '@/services/apiService/genaix/types';
import { constructRequestGroupId } from '@/services/cmsApiService/cmsTaskApi';
import { useErrorNotificationStore } from '@/store/useErrorNotificationStore';
import { useInteractionDraftStore } from '@/store/useInteractionDraftStore';

import { interactionCardId } from './focusInteractionCard';
import { type Option, OptionSelect } from './OptionSelect';
import { SettingField, type SettingRow } from './SettingField';

import styles from './InteractionCard.module.css';

type Submit = (answer: InteractionAnswer) => void;

// Shares the answer filled in so far (none while incomplete), so the composer can send it as
// `reply_to_interaction`. `answer` must keep its identity while the fields do not change.
function useDraft(interactionId: string, answer: InteractionAnswer | undefined) {
    useEffect(() => {
        useInteractionDraftStore.getState().setDraft(interactionId, answer);
    }, [interactionId, answer]);
}

interface KindProps {
    interaction: Interaction;
    onSubmit: Submit;
    disabled: boolean;
    sessionId: string;
}

/** One property of a flat `form` schema (contract `Interaction.schema`: one property, one field). */
interface SchemaProperty {
    type?: string;
    title?: string;
    description?: string;
    enum?: unknown[];
    format?: string;
    'x-reference-types'?: unknown;
}

const IMAGE_REFERENCE_TYPES: readonly ImageReferenceType[] = ['image', 'session_file'];

// `ask_user`: free text, at most 4000 characters (contract `TextAnswer`).
function AskUser({ interaction, onSubmit, disabled }: KindProps) {
    const { t } = useTranslation();
    const [text, setText] = useState('');
    const id = `interaction-${interaction.id}-text`;

    useDraft(interaction.id, useMemo(() => (text.trim() ? { text: text.trim() } : undefined), [text]));

    return (
        <form onSubmit={(event) => { event.preventDefault(); onSubmit({ text: text.trim() }); }} className={styles.fields}>
            <label className={styles.field} htmlFor={id}>
                <span className={styles.fieldLabel}>{t('chat.interaction.answer')}</span>
                <textarea id={id} className={styles.input} value={text} maxLength={4000} onChange={(event) => setText(event.target.value)} disabled={disabled} />
            </label>
            <div className={styles.actions}>
                <Button type="submit" variant="primary" size="sm" disabled={disabled || text.trim() === ''}>{t('chat.interaction.send')}</Button>
            </div>
        </form>
    );
}

// The option ids GenAIx recommends that the choice offers, one unless `multi` (rc.5 addition).
function recommendedOf(interaction: Interaction): string[] {
    const offered = new Set((interaction.options ?? []).map(({ id }) => id));
    const recommended = (interaction.recommended ?? []).filter((id) => offered.has(id));

    return interaction.multi ? recommended : recommended.slice(0, 1);
}

// `choice`: one option, several when `multi` (contract `ChoiceAnswer`). Like the settings review (rc.5
// addition): what GenAIx recommends first, preselected, with a "Recommended" badge, and every option with
// why it is offered (`reason`). With `other_allowed`, "Something else" takes the user's own text, sent as
// `other`: instead of the option in a single choice (`selected` then empty), besides those chosen in a
// multiple one. With `reference_types` naming `form` (rc.6, e.g. the form a page embeds), a form picker below the
// options takes another existing form, sent as `reference`, in the same way.
function Choice({ interaction, onSubmit, disabled, sessionId }: KindProps) {
    const { t } = useTranslation();
    const recommended = useMemo(() => recommendedOf(interaction), [interaction]);
    const items = useMemo(() => {
        const options = (interaction.options ?? []).map((option) => ({
            ...option,
            ...(recommended.includes(option.id) && { badge: t('chat.interaction.recommended') }),
        }));

        return [...options.filter(({ id }) => recommended.includes(id)), ...options.filter(({ id }) => !recommended.includes(id))];
    }, [interaction, recommended, t]);
    const [selected, setSelected] = useState<string[]>(recommended);
    const [isOther, setIsOther] = useState(false);
    const [otherText, setOtherText] = useState('');
    const [reference, setReference] = useState<ContextReference | undefined>(undefined);
    const isMulti = interaction.multi ?? false;
    const other = interaction.other_allowed && isOther ? otherText.trim() : '';
    const picksForm = interaction.reference_types?.includes('form') ?? false;
    const pickLabel = t('chat.interaction.pickForm');
    const answer = useMemo(() => {
        if (other || reference) {
            return { selected, ...(other && { other }), ...(reference && { reference }) };
        }

        return selected.length > 0 ? { selected } : undefined;
    }, [selected, other, reference]);

    // Requesting a construct creates a CMS task first (`InteractionCard`), which a reply from the composer would skip.
    useDraft(interaction.id, isConstructRequest(interaction) && requestsConstruct(answer) ? undefined : answer);

    // In a single choice an option, "Something else" and a picked form each replace the others.
    function select(ids: string[]) {
        setSelected(ids);

        if (!isMulti) {
            setReference(undefined);
        }
    }

    function selectOther(isSelected: boolean) {
        setIsOther(isSelected);

        if (isSelected && !isMulti) {
            setSelected([]);
            setReference(undefined);
        }
    }

    function pickReference(picked: ContextReference) {
        setReference(picked);

        if (!isMulti) {
            setSelected([]);
            setIsOther(false);
        }
    }

    return (
        <div className={styles.fields}>
            <SelectableList
                items={items}
                multi={isMulti}
                value={selected}
                onChange={select}
                label={interaction.prompt}
                other={interaction.other_allowed
                    ? {
                        label: t('chat.interaction.other'),
                        fieldLabel: t('chat.interaction.otherAnswer'),
                        placeholder: t('chat.interaction.otherPlaceholder'),
                        isSelected: isOther,
                        text: otherText,
                        onSelect: selectOther,
                        onTextChange: setOtherText,
                        disabled,
                    }
                    : undefined}
            />
            {picksForm && (
                <div className={styles.field}>
                    <span className={styles.fieldLabel}>{pickLabel}</span>
                    <FormReferenceField sessionId={sessionId} value={reference} onChange={pickReference} label={pickLabel} disabled={disabled} />
                </div>
            )}
            <div className={styles.actions}>
                <Button variant="primary" size="sm" disabled={disabled || !answer} onClick={() => answer && onSubmit(answer)}>
                    {t('chat.interaction.send')}
                </Button>
            </div>
        </div>
    );
}

// `confirm`: yes or no (contract `ConfirmAnswer`), as two buttons in their full size on the right, yes
// last, as the main action of a card's foot (design.md §12 "Chat-Karte"). The optional
// comment is asked for only when the user wants to add one ("Add a comment"), which opens its field
// above them; yes or no then send it along.
function Confirm({ interaction, onSubmit, disabled }: KindProps) {
    const { t } = useTranslation();
    const [comment, setComment] = useState('');
    const [isCommenting, setIsCommenting] = useState(false);
    const commentRef = useRef<HTMLTextAreaElement>(null);
    const id = `interaction-${interaction.id}-comment`;

    // The opened field takes the focus, for the user to write right away.
    useEffect(() => {
        if (isCommenting) {
            commentRef.current?.focus();
        }
    }, [isCommenting]);

    function answer(approved: boolean) {
        onSubmit(comment.trim() ? { approved, comment: comment.trim() } : { approved });
    }

    return (
        <div className={styles.fields}>
            {isCommenting && (
                <label className={styles.field} htmlFor={id}>
                    <span className={styles.fieldLabel}>{t('chat.interaction.comment')}</span>
                    <textarea ref={commentRef} id={id} className={styles.input} value={comment} maxLength={4000} onChange={(event) => setComment(event.target.value)} disabled={disabled} />
                </label>
            )}
            <div className={styles.decision}>
                {!isCommenting && (
                    <Button variant="quiet" size="text" disabled={disabled} onClick={() => setIsCommenting(true)}>
                        <MessageSquareIcon size={12} />
                        {t('chat.interaction.addComment')}
                    </Button>
                )}
                <Button variant="secondary" disabled={disabled} onClick={() => answer(false)}>
                    <XIcon size={16} />
                    {t('chat.interaction.reject')}
                </Button>
                <Button variant="primary" disabled={disabled} onClick={() => answer(true)}>
                    <CheckIcon size={16} />
                    {t('chat.interaction.approve')}
                </Button>
            </div>
        </div>
    );
}

/**
 * What a reference field may name, as far as an image picker can offer it; `null` for any other field. A reference
 * field is `type: 'object'` with `format: 'context-reference'` and the allowed `ContextReference` types in
 * `x-reference-types`; its value is a `ContextReference` (`FormAnswer.values`).
 * Contract since `1.0.0-rc.6` (`openapi.yaml`, `Interaction.schema`, "A reference field"); this function,
 * `isFormReference` and their tests are the only places that read the marker. Other reference types than images and
 * forms still fall through to a text input, which rc.6 rules out (separate ticket, `TODO-reference-field-types.md`).
 */
function referenceTypes(property: SchemaProperty): ImageReferenceType[] | null {
    const allowed = property['x-reference-types'];

    if (property.type !== 'object' || property.format !== 'context-reference' || !Array.isArray(allowed)) {
        return null;
    }

    const types = IMAGE_REFERENCE_TYPES.filter((type) => allowed.includes(type));

    return types.length > 0 ? types : null;
}

/** Whether a reference field may name a CMS form (`x-reference-types` lists `form`): it is then a form picker. */
function isFormReference(property: SchemaProperty): boolean {
    const allowed = property['x-reference-types'];

    return property.type === 'object' && property.format === 'context-reference' && Array.isArray(allowed) && allowed.includes('form');
}

function schemaOf(interaction: Interaction): { properties: [string, SchemaProperty][]; required: string[] } {
    const schema = interaction.schema ?? {};
    const properties = typeof schema.properties === 'object' && schema.properties !== null ? schema.properties as Record<string, SchemaProperty> : {};
    const required = Array.isArray(schema.required) ? schema.required.filter((key): key is string => typeof key === 'string') : [];

    return { properties: Object.entries(properties), required };
}

// `form`: one field per property of the flat schema (contract `FormAnswer`); GenAIx validates the values. A field that
// asks for a form (`isFormReference`) is a form picker (`FormReferenceField`), one that asks for an image
// (`referenceTypes`) an image picker (`ImageReferenceField`); the value of either is a reference.
function Form({ interaction, onSubmit, disabled, sessionId }: KindProps) {
    const { t } = useTranslation();
    const { properties, required } = useMemo(() => schemaOf(interaction), [interaction]);
    const [values, setValues] = useState<Record<string, string | boolean | ContextReference | undefined>>({});

    function set(key: string, value: string | boolean | ContextReference | undefined) {
        setValues((current) => ({ ...current, [key]: value }));
    }

    const isComplete = required.every((key) => {
        const value = values[key];

        return value !== undefined && value !== '';
    });
    const answer = useMemo(() => ({
        values: Object.fromEntries(properties.flatMap(([key, property]) => {
            const value = values[key];

            if (value === undefined || value === '') {
                return [];
            }

            const isNumber = property.type === 'number' || property.type === 'integer';

            return [[key, isNumber && typeof value === 'string' ? Number(value) : value]];
        })),
    }), [properties, values]);

    useDraft(interaction.id, isComplete ? answer : undefined);

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        onSubmit(answer);
    }

    return (
        <form onSubmit={handleSubmit} className={styles.fields}>
            {properties.map(([key, property]) => {
                const id = `interaction-${interaction.id}-${key}`;
                const label = property.title || key;
                const isRequired = required.includes(key);
                const mark = isRequired ? <span className={styles.required} aria-hidden>*</span> : null;
                const references = referenceTypes(property);

                if (isFormReference(property)) {
                    const value = values[key];

                    return (
                        <div key={key} className={styles.field}>
                            <span id={id} className={styles.fieldLabel}>{label}{mark}</span>
                            <FormReferenceField
                                sessionId={sessionId}
                                value={typeof value === 'object' ? value : undefined}
                                onChange={(reference) => set(key, reference)}
                                label={label}
                                disabled={disabled}
                            />
                            {property.description && <span className={styles.hint}>{property.description}</span>}
                        </div>
                    );
                }

                if (references) {
                    return (
                        <div key={key} className={styles.field}>
                            <span id={id} className={styles.fieldLabel}>{label}{mark}</span>
                            <ImageReferenceField sessionId={sessionId} types={references} onChange={(reference) => set(key, reference)} labelledBy={id} disabled={disabled} />
                            {property.description && <span className={styles.hint}>{property.description}</span>}
                        </div>
                    );
                }

                if (property.type === 'boolean') {
                    return (
                        <label key={key} className={styles.checkboxField}>
                            <Checkbox checked={values[key] === true} onCheckedChange={(checked) => set(key, checked)} disabled={disabled} />
                            <span className={styles.fieldLabel}>{label}{mark}</span>
                        </label>
                    );
                }

                const value = typeof values[key] === 'string' ? values[key] : '';

                return (
                    <div key={key} className={styles.field}>
                        <label className={styles.fieldLabel} htmlFor={id}>{label}{mark}</label>
                        {property.enum
                            ? (
                                <OptionSelect
                                    id={id}
                                    options={property.enum.map((option) => ({ value: String(option), label: String(option) }))}
                                    value={value}
                                    onChange={(next) => set(key, next)}
                                    disabled={disabled}
                                />
                            )
                            : (
                                <input
                                    id={id}
                                    className={styles.input}
                                    type={property.type === 'number' || property.type === 'integer' ? 'number' : 'text'}
                                    value={value}
                                    required={isRequired}
                                    onChange={(event) => set(key, event.target.value)}
                                    disabled={disabled}
                                />
                            )}
                        {property.description && <span className={styles.hint}>{property.description}</span>}
                    </div>
                );
            })}
            <div className={styles.actions}>
                <Button type="submit" variant="primary" size="sm" disabled={disabled || !isComplete}>{t('chat.interaction.send')}</Button>
            </div>
        </form>
    );
}

// `settings_review` (contract §9.1): every `proposed` setting prefilled, every `missing` one to fill or
// preselected with what GenAIx recommends, answered with one `setting` part per key. Always the same list,
// one setting per row: its name, with "Selection required" beside it while it has no value; its field
// (`SettingField`: a select for what is chosen, a text field for what is typed; the recommended option
// says so in its select, `OptionSelect`); and under a proposed value where it came from. Confirm is enabled once every setting has a value; until then the
// foot says which are still to choose. A different folder keeps the chosen template; its field then
// offers the new folder's templates beside it.
function SettingsReview({ interaction, onSubmit, disabled }: KindProps) {
    const { t } = useTranslation();
    const rows = useMemo((): SettingRow[] => [
        ...(interaction.proposed ?? []).map((item) => ({
            key: item.key,
            options: item.options,
            source: item.source,
            evidence: item.evidence,
            proposed: { value: item.value, label: item.label, ref: item.ref },
            canChooseOther: true,
        })),
        ...(interaction.missing ?? []).map((item) => ({
            key: item.key,
            name: item.label,
            options: item.options,
            recommended: item.options?.find((option) => option.value === item.recommended),
            reason: item.reason,
            canChooseOther: item.other_allowed ?? false,
        })),
    ], [interaction]);
    // The chosen value per key: the CMS id or code with its wording, and for a folder the folder (`ref`).
    const [values, setValues] = useState<Record<string, Option>>(() => Object.fromEntries(
        rows.flatMap((row) => {
            const initial = row.proposed ?? row.recommended;

            return initial ? [[row.key, { value: initial.value, label: initial.label, ref: initial.ref }]] : [];
        }),
    ));
    const nameOf = (row: SettingRow) => row.name || t(`chat.interaction.setting.${row.key}`, { defaultValue: row.key });
    const toChoose = rows.filter((row) => (values[row.key]?.value ?? '') === '');
    const isComplete = toChoose.length === 0;
    const answer = useMemo(() => ({
        settings: rows.map((row): UserSettingPart => ({ type: 'setting', key: row.key, value: values[row.key]?.value ?? '', label: values[row.key]?.label ?? '' })),
    }), [rows, values]);

    useDraft(interaction.id, isComplete ? answer : undefined);

    function choose(row: SettingRow, option: Option) {
        setValues((current) => ({ ...current, [row.key]: option }));
    }

    // One setting: its name and state, its field, and where a proposed value came from.
    function settingRow(row: SettingRow) {
        const id = `interaction-${interaction.id}-${row.key}`;
        const value = values[row.key];
        const isMissing = !value?.value;
        // Where the proposed value came from, while it is still that value.
        const source = row.source && value?.value === row.proposed?.value
            ? `${t(`chat.interaction.source.${row.source}`)}${row.evidence ? ` · „${row.evidence}“` : ''}`
            : undefined;

        return (
            <div key={row.key} className={styles.setting}>
                <div className={styles.settingHead}>
                    <label className={styles.settingName} htmlFor={id}>{nameOf(row)}</label>
                    {isMissing && <span className={styles.requiredBadge}>{t('chat.interaction.required')}</span>}
                </div>
                <SettingField id={id} row={row} value={value} onChange={(option) => choose(row, option)} disabled={disabled} folder={values.folder} />
                {source && (
                    <span className={styles.source}>
                        <SparklesIcon size={12} aria-hidden />
                        {source}
                    </span>
                )}
            </div>
        );
    }

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        onSubmit(answer);
    }

    return (
        <form onSubmit={handleSubmit} className={styles.fields}>
            <div className={styles.settings}>{rows.map(settingRow)}</div>
            <div className={styles.foot}>
                <span className={styles.footCaption}>
                    {!isComplete && t('chat.interaction.stillToChoose', { names: toChoose.map(nameOf).join(', ') })}
                </span>
                <Button type="submit" variant="primary" size="sm" disabled={disabled || !isComplete}>{t('chat.interaction.confirm')}</Button>
            </div>
        </form>
    );
}

/**
 * A `settings_review` the user confirmed, from the user message GenAIx stored for it
 * (`Message.interaction_id`): the review's card, read-only, with the confirmed settings and the status
 * as icon and word (design.md §3.3). That message holds only the `setting` parts, not the question.
 */
export function ConfirmedSettingsCard({ settings }: { settings: UserSettingPart[] }) {
    const { t } = useTranslation();

    return (
        <div className={styles.card}>
            <PartCard
                icon={SlidersHorizontalIcon}
                title={t('chat.interaction.title.settings_review')}
                footer={(
                    <span className={styles.confirmed}>
                        <CircleCheckIcon size={14} aria-hidden />
                        {t('chat.interaction.confirmed')}
                    </span>
                )}
            >
                <dl className={styles.fields}>
                    {settings.map((setting) => (
                        <div key={setting.key} className={styles.field}>
                            <dt className={styles.fieldLabel}>{t(`chat.interaction.setting.${setting.key}`, { defaultValue: setting.key })}</dt>
                            <dd className={styles.settingValue}>{setting.label || setting.value}</dd>
                        </div>
                    ))}
                </dl>
            </PartCard>
        </div>
    );
}

// Why the card is locked, as icon and word (design.md §3.3).
function LockStatus({ lock }: { lock: 'answered' | 'expired' }) {
    const { t } = useTranslation();

    if (lock === 'expired') {
        return (
            <span className={styles.expired}>
                <TimerOffIcon size={14} aria-hidden />
                {t('chat.interaction.expired')}
            </span>
        );
    }

    return (
        <span className={styles.confirmed}>
            <CircleCheckIcon size={14} aria-hidden />
            {t('chat.interaction.answered')}
        </span>
    );
}

const KINDS: Record<Interaction['kind'], (props: KindProps) => ReactNode> = {
    ask_user: AskUser,
    choice: Choice,
    confirm: Confirm,
    form: Form,
    settings_review: SettingsReview,
};

/**
 * A pending interaction (contract §9): the agent's question as a chat card, with the controls its
 * `kind` needs, answered through `POST …/interactions/{interaction_id}`, or by a message from the
 * composer that carries what the card holds as `reply_to_interaction` (`useInteractionDraftStore`). The run continues on the
 * stream, whose `interaction.resolved` removes the card.
 *
 * It is answered once: the controls lock while an answer from the card or the composer is on its way,
 * and stay locked after it was accepted (`Answered`) or once `expires_at` has passed (`Expired`), until
 * `interaction.resolved` comes (`useInteractionLock`). A refused answer is shown as an error
 * notification; `409` already answered and `410` expired keep the card locked, any other failure
 * unlocks it.
 *
 * A construct request (`isConstructRequest`) answered with its request option first creates a task with
 * `constructDraft` for the group set up for it (`constructRequestGroupId`), and answers only once the CMS has
 * it: without a group, a draft or the task, GenAIx gets no answer and the card stays open.
 */
export function InteractionCard({ interaction, sessionId, constructDraft }: { interaction: Interaction; sessionId: string; constructDraft?: ConstructDraftPart }) {
    const { t, i18n } = useTranslation();
    const answer = useAnswerInteraction(sessionId);
    const createTask = useCreateCmsTask();
    const lock = useInteractionLock(interaction);
    const Kind = KINDS[interaction.kind];

    useEffect(() => () => useInteractionDraftStore.getState().clearDraft(interaction.id), [interaction.id]);

    function submit(value: InteractionAnswer) {
        const drafts = useInteractionDraftStore.getState();

        // The store, not `lock`: a second click can come before the card re-renders.
        if (lock || drafts.locks[interaction.id]) {
            return;
        }

        drafts.lock(interaction.id, 'sending');

        if (isConstructRequest(interaction) && 'selected' in value && requestsConstruct(value)) {
            requestConstruct(value);
        } else {
            send(value);
        }
    }

    function requestConstruct(value: InteractionAnswer) {
        const groupId = constructRequestGroupId();
        const fail = (messageKey: string, detailKey?: string) => {
            useInteractionDraftStore.getState().unlock(interaction.id);
            useErrorNotificationStore.getState().addError({ messageKey, detailKey });
        };

        if (groupId === undefined) {
            fail('chat.constructRequest.noGroup');

            return;
        }

        if (!constructDraft) {
            fail('chat.constructRequest.noDraft');

            return;
        }

        const language = i18n.language.split('-')[0] ?? 'en';

        createTask.mutate(constructRequestTask(constructDraft, interaction, groupId, t, language), {
            onSuccess: () => send(value),
            onError: (error) => fail('chat.constructRequest.failed', errorMessageKey(error)),
        });
    }

    // Sends the answer; the card is already locked as `sending`.
    function send(value: InteractionAnswer) {
        answer.mutate({ interactionId: interaction.id, answer: value }, {
            onSuccess: () => useInteractionDraftStore.getState().lock(interaction.id, 'answered'),
            onError: (error) => {
                lockAfterFailure(interaction.id, error);
                useErrorNotificationStore.getState().addError({ messageKey: 'chat.interaction.answerFailed', detailKey: errorMessageKey(error) });
            },
        });
    }

    if (!Kind) {
        return null;
    }

    // Focusable from script only, for "Answer" on the plan (`focusInteractionCard`).
    return (
        <div id={interactionCardId(interaction.id)} className={styles.card} tabIndex={-1}>
            <PartCard
                icon={interaction.kind === 'settings_review' ? SlidersHorizontalIcon : CircleQuestionMarkIcon}
                title={t(`chat.interaction.title.${interaction.kind}`)}
                footer={lock === 'answered' || lock === 'expired' ? <LockStatus lock={lock} /> : undefined}
            >
                {/* A settings review is its fields alone; its prompt is not shown. */}
                {interaction.kind !== 'settings_review' && <p className={styles.prompt}>{interaction.prompt}</p>}
                <Kind interaction={interaction} onSubmit={submit} disabled={Boolean(lock)} sessionId={sessionId} />
            </PartCard>
        </div>
    );
}
