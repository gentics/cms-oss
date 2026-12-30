import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ArrowUpIcon, ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, LinkIcon, MicIcon, PencilIcon, PlusIcon, QuoteIcon, SaveIcon, SlidersHorizontalIcon, TrashIcon, Undo2Icon, XIcon } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';
import { CardLayoutBody, CardLayoutFooter, CardLayoutHeader } from '@shared/components/ui/card-layout';
import { Checkbox } from '@shared/components/ui/checkbox';
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@shared/components/ui/dialog';
import { Drawer, DrawerBody, DrawerClose, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle, DrawerTrigger } from '@shared/components/ui/drawer';
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from '@shared/components/ui/dropdown-menu';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import { Popover, PopoverClose, PopoverContent, PopoverTitle, PopoverTrigger } from '@shared/components/ui/popover';
import { Radio, RadioGroup } from '@shared/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@shared/components/ui/tabs';
import { Textarea } from '@shared/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@shared/components/ui/tooltip';
import { useToast } from '@shared/components/ui/use-toast';

import { PartRenderer } from '@/components/MessageParts/MessageParts';

import { partSampleGroups } from './partSamples';

import styles from './Catalogue.module.css';

type Theme = 'light' | 'dark' | 'system';

// The catalogue has no server: the parts that ask one (a guideline reference) never send a query and
// show as they do while it loads.
const offlineQueryClient = new QueryClient({ defaultOptions: { queries: { enabled: false } } });

const variants = ['primary', 'secondary', 'ghost', 'danger', 'solid'] as const;

const inputStates: { state: string; defaultValue: string; invalid?: boolean; disabled?: boolean }[] = [
    { state: 'placeholder', defaultValue: '' },
    { state: 'filled', defaultValue: 'editor' },
    { state: 'invalid', defaultValue: 'editor', invalid: true },
    { state: 'disabled', defaultValue: 'editor', disabled: true },
];

const selectStates: { state: string; defaultValue: string | null; invalid?: boolean; disabled?: boolean }[] = [
    { state: 'placeholder', defaultValue: null },
    { state: 'selected', defaultValue: 'news' },
    { state: 'invalid', defaultValue: 'news', invalid: true },
    { state: 'disabled', defaultValue: 'news', disabled: true },
];

function applyTheme(theme: Theme) {
    if (theme === 'system') {
        delete document.documentElement.dataset.theme;
    } else {
        document.documentElement.dataset.theme = theme;
    }
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
    return (
        <section className={styles.section} aria-labelledby={id}>
            <h2 id={id} className={styles.sectionTitle}>
                {title}
            </h2>
            {children}
        </section>
    );
}

function State({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className={styles.state}>
            <span className={styles.stateLabel}>{label}</span>
            <div className={styles.stateDemo}>{children}</div>
        </div>
    );
}

/**
 * Shows every component of `src/components/ui` in its states, and every message part type with mock
 * data in its variants (`partSamples`), in the light and dark theme.
 */
export function Catalogue() {
    const { t, i18n } = useTranslation();
    const toast = useToast();
    const [theme, setTheme] = useState<Theme>('system');
    const [showLineNumbers, setShowLineNumbers] = useState(true);
    const [layout, setLayout] = useState('tree');
    const anchoredMenuAnchor = useRef<HTMLSpanElement>(null);
    const [isAnchoredMenuOpen, setIsAnchoredMenuOpen] = useState(false);

    const pageItems = { home: t('catalogue.select.home'), news: t('catalogue.select.news'), contact: t('catalogue.select.contact') };
    const languageItems = { en: 'English', de: 'Deutsch' };

    function changeTheme(next: Theme) {
        setTheme(next);
        applyTheme(next);
    }

    return (
        <div className={styles.page}>
            <header className={styles.header}>
                <h1 className={styles.title}>{t('catalogue.title')}</h1>
                <div className={styles.headerControls}>
                    <div role="group" aria-label={t('catalogue.theme.label')} className={styles.segments}>
                        {(['light', 'dark', 'system'] as const).map((option) => (
                            <Button
                                key={option}
                                size="sm"
                                variant={theme === option ? 'secondary' : 'ghost'}
                                aria-pressed={theme === option}
                                onClick={() => changeTheme(option)}
                            >
                                {t(`catalogue.theme.${option}`)}
                            </Button>
                        ))}
                    </div>
                    <div className={styles.field}>
                        <Label htmlFor="catalogue-language">{t('catalogue.language')}</Label>
                        <Select
                            items={languageItems}
                            value={i18n.language}
                            onValueChange={(value) => {
                                if (value) {
                                    document.documentElement.lang = value;
                                    void i18n.changeLanguage(value);
                                }
                            }}
                        >
                            <SelectTrigger id="catalogue-language">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="en">English</SelectItem>
                                <SelectItem value="de">Deutsch</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </div>
            </header>

            <main className={styles.main}>
                <Section id="catalogue-buttons" title={t('catalogue.buttons.title')}>
                    <div className={styles.grid}>
                        {variants.map((variant) => (
                            <State key={variant} label={t(`catalogue.buttons.${variant}`)}>
                                <Button variant={variant}>
                                    <SaveIcon />
                                    {t('catalogue.buttons.save')}
                                </Button>
                                <Button variant={variant} size="sm">
                                    {t('catalogue.buttons.save')}
                                </Button>
                                <Button variant={variant} disabled>
                                    {t('catalogue.states.disabled')}
                                </Button>
                            </State>
                        ))}
                        <State label={t('catalogue.buttons.icon')}>
                            <Button variant="ghost" size="icon" aria-label={t('catalogue.buttons.add')}>
                                <PlusIcon />
                            </Button>
                            <Button variant="secondary" size="icon" aria-label={t('catalogue.buttons.edit')}>
                                <PencilIcon />
                            </Button>
                            <Button variant="ghost" size="icon" aria-label={t('catalogue.buttons.add')} disabled>
                                <PlusIcon />
                            </Button>
                            <Button variant="primary" size="icon-lg" aria-label={t('catalogue.buttons.send')}>
                                <ArrowUpIcon />
                            </Button>
                            <Button variant="ghost-danger" size="icon" aria-label={t('catalogue.buttons.delete')}>
                                <TrashIcon size={16} />
                            </Button>
                        </State>
                        <State label={t('catalogue.buttons.link')}>
                            <Button variant="ghost" nativeButton={false} role={undefined} render={<a href="#catalogue-buttons" />}>
                                {t('catalogue.buttons.linkText')}
                            </Button>
                            <Button variant="ghost" size="brand" nativeButton={false} role={undefined} render={<a href="#catalogue-buttons" />}>
                                {t('topbar.brand')}
                            </Button>
                            <Button size="sm" nativeButton={false} role={undefined} render={<a href="#catalogue-buttons" />}>
                                <PlusIcon size={14} />
                                {t('catalogue.buttons.linkText')}
                            </Button>
                        </State>
                        <State label={t('catalogue.buttons.iconXl')}>
                            <Button variant="primary" size="icon-xl" aria-label={t('catalogue.buttons.speak')}>
                                <MicIcon size={28} />
                            </Button>
                        </State>
                        <State label={t('catalogue.buttons.iconXs')}>
                            <Button variant="ghost" size="icon-xs" aria-label={t('catalogue.buttons.remove')}>
                                <XIcon size={12} />
                            </Button>
                        </State>
                        <State label={t('catalogue.buttons.quiet')}>
                            <Button variant="quiet" size="text" aria-expanded={false}>
                                {t('catalogue.buttons.sources')}
                                <ChevronDownIcon size={12} />
                            </Button>
                            <Button variant="quiet" size="text" aria-expanded>
                                {t('catalogue.buttons.sources')}
                                <ChevronUpIcon size={12} />
                            </Button>
                        </State>
                        <State label={t('catalogue.buttons.disclosure')}>
                            <Button variant="disclosure" aria-expanded>
                                <ChevronDownIcon size={16} />
                                {t('catalogue.buttons.section')}
                            </Button>
                            <Button variant="disclosure" aria-expanded={false}>
                                <ChevronRightIcon size={16} />
                                {t('catalogue.buttons.section')}
                            </Button>
                        </State>
                        <State label={t('catalogue.buttons.row')}>
                            <div className={styles.panelList}>
                                <Button variant="row" size="row" aria-expanded>
                                    <ChevronDownIcon size={16} />
                                    {t('catalogue.buttons.rowText')}
                                </Button>
                                <Button variant="row" size="row" aria-expanded={false}>
                                    <ChevronRightIcon size={16} />
                                    {t('catalogue.buttons.rowText')}
                                </Button>
                            </div>
                        </State>
                        <State label={t('catalogue.buttons.tile')}>
                            <Button variant="tile">
                                <PlusIcon />
                                {t('catalogue.buttons.tileText')}
                            </Button>
                            <Button variant="tile" disabled>
                                <PlusIcon />
                                {t('catalogue.states.disabled')}
                            </Button>
                        </State>
                        <State label={t('catalogue.buttons.outline')}>
                            <Button variant="outline" aria-pressed={false}>
                                <LinkIcon size={14} />
                                {t('catalogue.buttons.outlineText')}
                            </Button>
                            <Button variant="outline" aria-pressed>
                                <LinkIcon size={14} />
                                {t('catalogue.buttons.outlineText')}
                            </Button>
                            <Button variant="outline" disabled>{t('catalogue.states.disabled')}</Button>
                        </State>
                        <State label={t('catalogue.buttons.segment')}>
                            <div className={styles.segments} role="group" aria-label={t('catalogue.buttons.segment')}>
                                <Button variant="segment" size="segment" aria-pressed>{t('catalogue.buttons.segmentContent')}</Button>
                                <Button variant="segment" size="segment" aria-pressed={false}>{t('catalogue.buttons.segmentLayout')}</Button>
                                <Button variant="segment" size="segment" aria-pressed={false} disabled>{t('catalogue.states.disabled')}</Button>
                            </div>
                        </State>
                        <State label={t('catalogue.buttons.fullWidth')}>
                            <div className={styles.panelList}>
                                <Button variant="primary" size="sm" fullWidth>{t('catalogue.buttons.save')}</Button>
                            </div>
                        </State>
                        <State label={t('catalogue.buttons.pressed')}>
                            <Button variant="ghost" size="sm" aria-pressed>
                                <QuoteIcon size={16} />
                                {t('catalogue.buttons.verbatim')}
                            </Button>
                        </State>
                    </div>
                </Section>

                <Section id="catalogue-checkbox" title={t('catalogue.checkbox.title')}>
                    <div className={styles.grid}>
                        <State label={t('catalogue.states.default')}>
                            <Label>
                                <Checkbox />
                                {t('catalogue.checkbox.label')}
                            </Label>
                        </State>
                        <State label={t('catalogue.states.checked')}>
                            <Label>
                                <Checkbox defaultChecked />
                                {t('catalogue.checkbox.label')}
                            </Label>
                        </State>
                        <State label={t('catalogue.states.indeterminate')}>
                            <Label>
                                <Checkbox indeterminate />
                                {t('catalogue.checkbox.label')}
                            </Label>
                        </State>
                        <State label={t('catalogue.states.invalid')}>
                            <Label>
                                <Checkbox aria-invalid />
                                {t('catalogue.checkbox.label')}
                            </Label>
                        </State>
                        <State label={t('catalogue.states.disabled')}>
                            <Label>
                                <Checkbox disabled />
                                {t('catalogue.checkbox.label')}
                            </Label>
                            <Label>
                                <Checkbox disabled defaultChecked />
                                {t('catalogue.checkbox.label')}
                            </Label>
                        </State>
                    </div>
                </Section>

                <Section id="catalogue-radio" title={t('catalogue.radio.title')}>
                    <div className={styles.grid}>
                        <State label={t('catalogue.states.default')}>
                            <RadioGroup aria-label={t('catalogue.radio.title')} defaultValue="17">
                                <Label>
                                    <Radio value="17" />
                                    {t('catalogue.radio.campaign')}
                                </Label>
                                <Label>
                                    <Radio value="21" />
                                    {t('catalogue.radio.topic')}
                                </Label>
                            </RadioGroup>
                        </State>
                        <State label={t('catalogue.states.disabled')}>
                            <RadioGroup aria-label={t('catalogue.radio.title')} defaultValue="17" disabled>
                                <Label>
                                    <Radio value="17" />
                                    {t('catalogue.radio.campaign')}
                                </Label>
                                <Label>
                                    <Radio value="21" />
                                    {t('catalogue.radio.topic')}
                                </Label>
                            </RadioGroup>
                        </State>
                    </div>
                </Section>

                <Section id="catalogue-input" title={t('catalogue.input.title')}>
                    <div className={styles.grid}>
                        {inputStates.map(({ state, defaultValue, invalid, disabled }) => (
                            <State key={state} label={t(`catalogue.states.${state}`)}>
                                <div className={styles.field}>
                                    <Label htmlFor={`catalogue-input-${state}`}>{t('catalogue.input.label')}</Label>
                                    <Input
                                        id={`catalogue-input-${state}`}
                                        defaultValue={defaultValue}
                                        placeholder={t('catalogue.input.placeholder')}
                                        aria-invalid={invalid}
                                        disabled={disabled}
                                    />
                                </div>
                            </State>
                        ))}
                        <State label={t('catalogue.input.inline')}>
                            <div className={styles.panelList}>
                                <Input variant="inline" aria-label={t('catalogue.input.label')} defaultValue={t('catalogue.input.inlineValue')} />
                            </div>
                        </State>
                    </div>
                </Section>

                <Section id="catalogue-textarea" title={t('catalogue.textarea.title')}>
                    <div className={styles.grid}>
                        {inputStates.map(({ state, defaultValue, invalid, disabled }) => (
                            <State key={state} label={t(`catalogue.states.${state}`)}>
                                <div className={styles.field}>
                                    <Label htmlFor={`catalogue-textarea-${state}`}>{t('catalogue.textarea.label')}</Label>
                                    <Textarea
                                        id={`catalogue-textarea-${state}`}
                                        defaultValue={defaultValue && t('catalogue.textarea.value')}
                                        placeholder={t('catalogue.textarea.placeholder')}
                                        aria-invalid={invalid}
                                        disabled={disabled}
                                    />
                                </div>
                            </State>
                        ))}
                        <State label={t('catalogue.textarea.fill')}>
                            <div className={`${styles.field} ${styles.fillField}`}>
                                <Label htmlFor="catalogue-textarea-fill">{t('catalogue.textarea.label')}</Label>
                                <Textarea id="catalogue-textarea-fill" variant="fill" defaultValue={t('catalogue.textarea.value')} />
                            </div>
                        </State>
                    </div>
                </Section>

                <Section id="catalogue-select" title={t('catalogue.select.title')}>
                    <div className={styles.grid}>
                        {selectStates.map(({ state, defaultValue, invalid, disabled }) => (
                            <State key={state} label={t(`catalogue.states.${state}`)}>
                                <div className={styles.field}>
                                    <Label htmlFor={`catalogue-select-${state}`}>{t('catalogue.select.label')}</Label>
                                    <Select items={pageItems} defaultValue={defaultValue} disabled={disabled}>
                                        <SelectTrigger id={`catalogue-select-${state}`} aria-invalid={invalid}>
                                            <SelectValue placeholder={t('catalogue.select.placeholder')} />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {Object.entries(pageItems).map(([value, label]) => (
                                                <SelectItem key={value} value={value}>
                                                    {label}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            </State>
                        ))}
                        <State label={t('catalogue.select.fullWidth')}>
                            <div className={styles.field}>
                                <Label htmlFor="catalogue-select-full">{t('catalogue.select.label')}</Label>
                                <Select items={pageItems} defaultValue="news">
                                    <SelectTrigger id="catalogue-select-full" fullWidth>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {Object.entries(pageItems).map(([value, label]) => (
                                            <SelectItem key={value} value={value}>
                                                {label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        </State>
                        <State label={t('catalogue.select.compact')}>
                            <p className={styles.compactLine}>
                                {t('catalogue.select.compactText')}
                                <Select items={pageItems} defaultValue="news">
                                    <SelectTrigger aria-label={t('catalogue.select.label')} size="compact">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {Object.entries(pageItems).map(([value, label]) => (
                                            <SelectItem key={value} value={value}>
                                                {label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </p>
                        </State>
                    </div>
                </Section>

                <Section id="catalogue-tabs" title={t('catalogue.tabs.title')}>
                    <Tabs defaultValue="preview">
                        <TabsList aria-label={t('catalogue.tabs.title')}>
                            <TabsTrigger value="preview">{t('catalogue.tabs.preview')}</TabsTrigger>
                            <TabsTrigger value="history">{t('catalogue.tabs.history')}</TabsTrigger>
                            <TabsTrigger value="settings" disabled>
                                {t('catalogue.tabs.settings')}
                            </TabsTrigger>
                        </TabsList>
                        <TabsContent value="preview">{t('catalogue.tabs.previewContent')}</TabsContent>
                        <TabsContent value="history">{t('catalogue.tabs.historyContent')}</TabsContent>
                        <TabsContent value="settings">{t('catalogue.tabs.settingsContent')}</TabsContent>
                    </Tabs>
                </Section>

                <Section id="catalogue-tooltip" title={t('catalogue.tooltip.title')}>
                    <Tooltip>
                        <TooltipTrigger
                            render={(
                                <Button variant="ghost" size="icon" aria-label={t('catalogue.tooltip.undo')}>
                                    <Undo2Icon />
                                </Button>
                            )}
                        />
                        <TooltipContent>{t('catalogue.tooltip.undo')}</TooltipContent>
                    </Tooltip>
                </Section>

                <Section id="catalogue-menu" title={t('catalogue.menu.title')}>
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="secondary" />}>
                            <SlidersHorizontalIcon />
                            {t('catalogue.menu.trigger')}
                        </DropdownMenuTrigger>
                        <DropdownMenuContent>
                            <DropdownMenuGroup>
                                <DropdownMenuLabel>{t('catalogue.menu.page')}</DropdownMenuLabel>
                                <DropdownMenuItem>
                                    <PencilIcon size={16} />
                                    {t('catalogue.menu.rename')}
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled>
                                    <SaveIcon size={16} />
                                    {t('catalogue.menu.save')}
                                </DropdownMenuItem>
                                <DropdownMenuSub>
                                    <DropdownMenuSubTrigger>{t('catalogue.menu.more')}</DropdownMenuSubTrigger>
                                    <DropdownMenuSubContent>
                                        <DropdownMenuItem>{t('catalogue.menu.duplicate')}</DropdownMenuItem>
                                        <DropdownMenuItem>{t('catalogue.menu.move')}</DropdownMenuItem>
                                    </DropdownMenuSubContent>
                                </DropdownMenuSub>
                            </DropdownMenuGroup>
                            <DropdownMenuSeparator />
                            <DropdownMenuGroup>
                                <DropdownMenuLabel>{t('catalogue.menu.view')}</DropdownMenuLabel>
                                <DropdownMenuCheckboxItem checked={showLineNumbers} onCheckedChange={setShowLineNumbers}>
                                    {t('catalogue.menu.lineNumbers')}
                                </DropdownMenuCheckboxItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuRadioGroup value={layout} onValueChange={setLayout}>
                                    <DropdownMenuRadioItem value="tree">{t('catalogue.menu.tree')}</DropdownMenuRadioItem>
                                    <DropdownMenuRadioItem value="table">{t('catalogue.menu.table')}</DropdownMenuRadioItem>
                                </DropdownMenuRadioGroup>
                            </DropdownMenuGroup>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="danger">
                                <TrashIcon size={16} />
                                {t('catalogue.menu.delete')}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    {/* Without a trigger: opened by the page, at an element (`anchor`), as the preview's element menu. */}
                    <div className={styles.row}>
                        <span ref={anchoredMenuAnchor}>{t('catalogue.menu.anchor')}</span>
                        <Button variant="secondary" onClick={() => setIsAnchoredMenuOpen(true)}>{t('catalogue.menu.openAtAnchor')}</Button>
                    </div>
                    <DropdownMenu open={isAnchoredMenuOpen} onOpenChange={setIsAnchoredMenuOpen}>
                        <DropdownMenuContent anchor={anchoredMenuAnchor}>
                            <DropdownMenuGroup>
                                <DropdownMenuLabel>{t('catalogue.menu.anchor')}</DropdownMenuLabel>
                                <DropdownMenuItem>{t('catalogue.menu.rename')}</DropdownMenuItem>
                            </DropdownMenuGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </Section>

                <Section id="catalogue-popover" title={t('catalogue.popover.title')}>
                    <Popover>
                        <PopoverTrigger render={<Button variant="secondary" />}>{t('catalogue.popover.open')}</PopoverTrigger>
                        <PopoverContent>
                            <div className={styles.popover}>
                                <PopoverTitle>{t('catalogue.popover.heading')}</PopoverTitle>
                                <Label htmlFor="catalogue-popover-field">{t('catalogue.textarea.label')}</Label>
                                <Textarea id="catalogue-popover-field" placeholder={t('catalogue.textarea.placeholder')} />
                                <PopoverClose render={<Button variant="secondary" size="sm" />}>{t('catalogue.popover.close')}</PopoverClose>
                            </div>
                        </PopoverContent>
                    </Popover>
                </Section>

                <Section id="catalogue-card-layout" title={t('catalogue.cardLayout.title')}>
                    <Popover>
                        <PopoverTrigger render={<Button variant="secondary" />}>{t('catalogue.cardLayout.open')}</PopoverTrigger>
                        <PopoverContent>
                            <CardLayoutHeader>
                                <PencilIcon size={16} aria-hidden="true" />
                                <PopoverTitle>{t('catalogue.cardLayout.heading')}</PopoverTitle>
                                <PopoverClose render={<Button variant="ghost" size="icon" aria-label={t('catalogue.cardLayout.cancel')} title={t('catalogue.cardLayout.cancel')} />}>
                                    <XIcon size={16} />
                                </PopoverClose>
                            </CardLayoutHeader>
                            <CardLayoutBody>
                                <Label htmlFor="catalogue-card-layout-field">{t('catalogue.cardLayout.label')}</Label>
                                <Input id="catalogue-card-layout-field" defaultValue={t('catalogue.cardLayout.value')} />
                            </CardLayoutBody>
                            <CardLayoutFooter>
                                <PopoverClose render={<Button variant="primary" size="sm" />}>{t('catalogue.cardLayout.apply')}</PopoverClose>
                            </CardLayoutFooter>
                        </PopoverContent>
                    </Popover>
                </Section>

                <Section id="catalogue-dialog" title={t('catalogue.dialog.title')}>
                    <Dialog>
                        <DialogTrigger render={<Button variant="secondary" />}>{t('catalogue.dialog.open')}</DialogTrigger>
                        <DialogContent>
                            <DialogHeader>
                                <DialogTitle>{t('catalogue.dialog.heading')}</DialogTitle>
                                <DialogDescription>{t('catalogue.dialog.description')}</DialogDescription>
                            </DialogHeader>
                            <DialogBody>
                                <Label>
                                    <Checkbox defaultChecked />
                                    {t('catalogue.dialog.option')}
                                </Label>
                            </DialogBody>
                            <DialogFooter>
                                <DialogClose render={<Button variant="secondary" />}>{t('catalogue.dialog.cancel')}</DialogClose>
                                <DialogClose render={<Button variant="primary" />}>{t('catalogue.dialog.confirm')}</DialogClose>
                            </DialogFooter>
                        </DialogContent>
                    </Dialog>
                </Section>

                <Section id="catalogue-drawer" title={t('catalogue.drawer.title')}>
                    <div className={styles.row}>
                        <Drawer>
                            <DrawerTrigger render={<Button variant="secondary" />}>{t('catalogue.drawer.open')}</DrawerTrigger>
                            <DrawerContent>
                                <DrawerHeader>
                                    <DrawerTitle>{t('catalogue.drawer.heading')}</DrawerTitle>
                                    <DrawerDescription>{t('catalogue.drawer.description')}</DrawerDescription>
                                </DrawerHeader>
                                <DrawerBody>
                                    <Label>
                                        <Checkbox />
                                        {t('catalogue.drawer.option')}
                                    </Label>
                                </DrawerBody>
                                <DrawerFooter>
                                    <DrawerClose render={<Button variant="secondary" />}>{t('catalogue.drawer.close')}</DrawerClose>
                                </DrawerFooter>
                            </DrawerContent>
                        </Drawer>
                        <Drawer side="right">
                            <DrawerTrigger render={<Button variant="secondary" />}>{t('catalogue.drawer.openRight')}</DrawerTrigger>
                            <DrawerContent size="wide">
                                <DrawerHeader>
                                    <DrawerTitle>{t('catalogue.drawer.headingRight')}</DrawerTitle>
                                </DrawerHeader>
                                <DrawerBody>{t('catalogue.drawer.bodyRight')}</DrawerBody>
                            </DrawerContent>
                        </Drawer>
                    </div>
                </Section>

                <Section id="catalogue-toast" title={t('catalogue.toast.title')}>
                    <div className={styles.row}>
                        <Button variant="secondary" onClick={() => toast.add({ title: t('catalogue.toast.info') })}>
                            {t('catalogue.toast.showInfo')}
                        </Button>
                        <Button variant="secondary" onClick={() => toast.add({ title: t('catalogue.toast.success'), type: 'success' })}>
                            {t('catalogue.toast.showSuccess')}
                        </Button>
                        <Button
                            variant="secondary"
                            // Like the app's error toasts (`ErrorNotifications`): stays until dismissed.
                            onClick={() => toast.add({ title: t('catalogue.toast.error'), description: t('catalogue.toast.errorDetail'), type: 'error', timeout: 0 })}
                        >
                            {t('catalogue.toast.showError')}
                        </Button>
                        <Button
                            variant="secondary"
                            onClick={() => {
                                const id = toast.add({
                                    title: t('catalogue.toast.deleted'),
                                    timeout: 0,
                                    actionProps: { children: t('catalogue.toast.undo'), onClick: () => toast.close(id) },
                                });
                            }}
                        >
                            {t('catalogue.toast.showAction')}
                        </Button>
                    </div>
                </Section>

                {/* Every part type of the registry with mock data, through the chat's own dispatcher. */}
                <Section id="catalogue-parts" title={t('catalogue.parts.title')}>
                    <QueryClientProvider client={offlineQueryClient}>
                        {partSampleGroups.map(({ type, samples }) => (
                            <div key={type} className={styles.parts}>
                                <h3 className={styles.partType}>{type === 'fallback' ? t('catalogue.parts.fallback') : type}</h3>
                                {samples.map(({ id, part }) => (
                                    <State key={id} label={t(`catalogue.parts.variants.${id}`)}>
                                        <div className={styles.partDemo}>
                                            <PartRenderer part={part} sessionId="catalogue" />
                                        </div>
                                    </State>
                                ))}
                            </div>
                        ))}
                    </QueryClientProvider>
                </Section>
            </main>
        </div>
    );
}
