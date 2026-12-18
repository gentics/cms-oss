import {
    AfterContentInit,
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    ContentChildren,
    EventEmitter,
    Input,
    OnChanges,
    Output,
    QueryList,
    SimpleChanges,
    TemplateRef,
} from '@angular/core';
import { randomId } from '@gentics/common';
import { isEqual } from 'lodash-es';
import { BehaviorSubject, combineLatest } from 'rxjs';
import { debounceTime, distinctUntilChanged, startWith } from 'rxjs/operators';
import { BaseComponent } from '../base-component/base.component';
import { TabGroupComponent } from '../tab-group/tab-group.component';
import { TabPaneComponent } from '../tab-pane/tab-pane.component';

/**
 * GroupedTabs supports tabs either with and without groups.
 *
 * Pure tabs will only change the active tab when the `activeId` property is updated.
 *
 * ## Tabs with simple labels
 * ```html
 * <gtx-grouped-tabs>
 *      <gtx-tab-pane label="First without Group">Content 1</gtx-tab-pane>
 *      <gtx-tab-group label="1st Group name" expanded="true">
 *          <gtx-tab-pane label="First">Content 2</gtx-tab-pane>
 *          <gtx-tab-pane label="Second">Content 3</gtx-tab-pane>
 *      </gtx-tab-group>
 *      <gtx-tab-group label="2nd Group name">
 *          <gtx-tab-pane label="First">Content 4</gtx-tab-pane>
 *          <gtx-tab-pane label="Second">Content 5</gtx-tab-pane>
 *      </gtx-tab-group>
 * </gtx-grouped-tabs>
 * ```
 *
 * ## Tabs with template labels
 * ```html
 * <gtx-grouped-tabs>
 *      <gtx-tab-pane>
 *          <ng-template gtx-tab-label>First without Group</ng-template>
 *          Implicit Content 1
 *      </gtx-tab-pane>
 *      <gtx-tab-group expanded="true">
 *          <ng-template gtx-tab-label>
 *              <icon>add</icon> 1st Group name
 *          </ng-template>
 *          <gtx-tab-pane>
 *              <ng-template gtx-tab-label>First</ng-template>
 *              <ng-template gtx-tab-content>
 *                  Content 2
 *              </ng-template>
 *          </gtx-tab-pane>
 *          <gtx-tab-pane label="Second">Content 3</gtx-tab-pane>
 *      </gtx-tab-group>
 *      <gtx-tab-group label="2nd Group name">
 *          <gtx-tab-pane label="First">Content 4</gtx-tab-pane>
 *          <gtx-tab-pane label="Second">Content 5</gtx-tab-pane>
 *      </gtx-tab-group>
 * </gtx-grouped-tabs>
 * ```
 *
 * ## Export components to use in templates
 * ```html
 * <gtx-grouped-tabs #groupedTabs="gtxGroupedTabs">
 *      <gtx-tab-pane label="First" #tab1>First content</gtx-tab-pane>
 *      <gtx-tab-pane label="Second">
 *          Seconds content
 *          <gtx-button (click)="groupedTabs.selectTab(tab1)">Switch to Tab 1</gtx-button>
 *      </gtx-tab-pane>
 * </gtx-grouped-tabs>
 * ```
 *
 */
@Component({
    selector: 'gtx-grouped-tabs',
    exportAs: 'gtxGroupedTabs',
    templateUrl: './grouped-tabs.component.html',
    styleUrls: ['./grouped-tabs.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false,
})
export class GroupedTabsComponent
    extends BaseComponent
    implements AfterContentInit, OnChanges {

    /** Unique id for this input. */
    public readonly UNIQUE_ID = `gtx-grouped-tabs-${randomId()}`;

    /**
     * The id of the active tab. Should only be used in pure (stateless) mode.
     */
    @Input()
    public activeId: string;

    /** Id of the grouped-tabs to differentiate between multiple instances. */
    @Input()
    public id: string = null;

    /**
     * When present, sets the tabs to pure (stateless) mode.
     */
    @Input()
    public pure = false;

    /**
     * When present (or set to true), tabs title will wrap onto a new line. Otherwise, tabs will remain on one line
     * and the contents will be elided if all the available space is filled.
     */
    @Input()
    public wrap = false;

    /**
     * If it should display the status-icons of the tab-panes.
     */
    @Input()
    public statusIcons = false;

    /**
     * Fires an event whenever the active tab changes. Argument is the id of the selected tab.
     */
    @Output()
    public tabChange = new EventEmitter<string>();

    /** All of the defined tab panes. */
    @ContentChildren(TabPaneComponent, { descendants: true })
    public tabPanes: QueryList<TabPaneComponent>;

    /** All of the defined groups of tab panes. */
    @ContentChildren(TabGroupComponent)
    public tabGroups: QueryList<TabGroupComponent>;

    /** The tabs/tab-groups of this component */
    public tabs$ = new BehaviorSubject<Array<TabPaneComponent | TabGroupComponent>>([]);

    private isInitialized = false;

    constructor(
        changeDetector: ChangeDetectorRef,
    ) {
        super(changeDetector);
        this.booleanInputs.push('pure', 'wrap', 'statusIcons');
    }

    ngAfterContentInit(): void {
        if (this.isInitialized) {
            return;
        }

        const tabChanges = combineLatest([
            // Only re-collect the tabs when the IDs of the tabs/groups actually changed.
            //
            // Important: `QueryList.changes` always emits the *same* QueryList instance,
            // which Angular updates in place. If the QueryList itself were remembered as the
            // "previous" value (e.g. by mapping the IDs inside a comparator function), it
            // would already contain the new tabs at comparison time, i.e. the list would be
            // compared with itself and changes would never be detected.
            //
            // The key selector (second argument) therefore copies the IDs into a new array
            // as soon as a value arrives. `distinctUntilChanged` stores that copy and
            // compares the next copy against it, so the old state is preserved.
            this.tabPanes.changes.pipe(
                startWith(this.tabPanes),
                distinctUntilChanged(isEqual, (panes: QueryList<TabPaneComponent>) => panes.map((pane) => pane.id)),
            ),
            this.tabGroups.changes.pipe(
                startWith(this.tabGroups),
                distinctUntilChanged(isEqual, (groups: QueryList<TabGroupComponent>) => groups.map((group) => group.id)),
            ),
        ]).pipe(
            debounceTime(5),
        );

        this.subscriptions.push(tabChanges.subscribe(() => {
            this.collectTabs(true);
            this.changeDetector.markForCheck();
        }));

        this.tabPanes.notifyOnChanges();
        this.tabGroups.notifyOnChanges();
        this.collectTabs(true);
        this.changeDetector.markForCheck();

        this.isInitialized = true;
    }

    ngOnChanges(changes: SimpleChanges): void {
        super.ngOnChanges(changes);

        if (changes.pure || changes.activeId) {
            this.setActiveTab();
        }
    }

    get currentTab(): TabPaneComponent {
        return this.tabPanes ? this.tabPanes.filter((tab) => tab.active === true)[0] : null;
    }

    collectTabs(activate: boolean = false): void {
        const tabs = Array<TabPaneComponent | TabGroupComponent>();

        // Collect all the available tabs and groups
        if (this.tabPanes) {
            this.tabPanes.map((item) => {
                const tabGroup = this.tabGroups.find((group) => group.tabs.some((tab) => tab === item));
                if (tabGroup !== undefined) {
                    if (tabs.indexOf(tabGroup) === -1) {
                        tabs.push(tabGroup);
                    }
                } else {
                    tabs.push(item);
                }
            });
        }

        // Activates the first tab if there are no active currently
        if (activate) {
            this.preActivateTab();
        }
        this.tabs$.next(tabs);
    }

    preActivateTab(): void {
        if (this.pure) {
            this.setActiveTab();
            return;
        }
        if (!this.tabPanes) {
            return;
        }

        const activeTabs = this.tabPanes.filter((tab) => tab.active);

        // if there is no active tab set, activate the first
        if (activeTabs.length === 0) {
            this.setAsActive(this.tabPanes.first);
        }
    }

    /**
     * Sets the tab with id === this.activeId to active.
     */
    setActiveTab(): void {
        if (this.tabPanes) {
            const tabToActivate = this.tabPanes.filter((t) => t.id === this.activeId)[0];
            this.setAsActive(tabToActivate);
        }
    }

    /**
     * Invoked when a tab link is clicked.
     */
    selectTab(tab: TabPaneComponent): void {
        if (tab.disabled) {
            return;
        }
        if (!this.pure) {
            this.setAsActive(tab);
        }
        tab.select.emit(tab.id);
        this.tabChange.emit(tab.id);
    }

    /**
     * Toggle TabGroup open/close state.
     */
    toggleGroup(group: TabPaneComponent | TabGroupComponent): void {
        if (!(group instanceof TabGroupComponent)) {
            return;
        }

        group.toggle();
    }

    public setAsActive(tabToActivate?: TabPaneComponent): void {
        if (this.tabPanes) {
            this.tabPanes.toArray().forEach((tab) => {
                if (tabToActivate != null) {
                    tab.active = tab.id == null && tabToActivate.id == null
                        ? tab === tabToActivate
                        : tab.id === tabToActivate.id;
                } else {
                    tab.active = false;
                }
                tab.changeDetector.markForCheck();
            });
        }

        if (tabToActivate != null && this.tabGroups) {
            this.tabGroups.forEach((group) => {
                if (group.tabs.some((currentTab) => currentTab.id == null && tabToActivate.id == null
                    ? currentTab === tabToActivate
                    : currentTab.id === tabToActivate.id,
                )) {
                    group.expanded = true;
                }
            });
        }

        this.changeDetector.markForCheck();

        this.collectTabs();
    }

    public isTabGroup(tab: TabPaneComponent | TabGroupComponent): tab is TabGroupComponent {
        return tab instanceof TabGroupComponent;
    }

    public get currentTemplate(): TemplateRef<any> | null {
        const content = this.currentTab?.content;

        if (!content) {
            return null;
        }

        return content instanceof TemplateRef
            ? content
            : content.template;
    }
}
