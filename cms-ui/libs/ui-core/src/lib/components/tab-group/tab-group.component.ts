import { Component, ContentChildren, EventEmitter, Input, Output, QueryList, TemplateRef, booleanAttribute } from '@angular/core';
import { randomId } from '@gentics/common';
import { TabLabelDirective } from '../../directives/tab-label/tab-label.directive';
import { TabPaneComponent } from '../tab-pane/tab-pane.component';

/**
 * For documentation, see the GroupedTabs
 */
@Component({
    selector: 'gtx-tab-group',
    exportAs: 'gtxTabGroup',
    template: '',
    standalone: false,
})
export class TabGroupComponent {

    /** Unique id for the tab group. */
    private readonly UNIQUE_ID = `gtx-tag-group-${randomId()}`;

    /** Plain text label for the tab, used when there is no template label. */
    @Input()
    public label = '';

    @Input({ transform: booleanAttribute })
    public expanded: boolean;

    @Input()
    public id = this.UNIQUE_ID;

    /**
     * Fires an event whenever the tab group is toggled. Argument is the id and state of the tab group.
     */
    @Output()
    public readonly tabGroupToggle = new EventEmitter<{ id: string; expand: boolean }>();

    /** Content for the tab label given by `<ng-template gtx-tab-label>`. */
    @ContentChildren(TabLabelDirective, { read: TemplateRef, descendants: false })
    templateLabels: QueryList<TabLabelDirective>;

    /** All of the defined tab panes. */
    @ContentChildren(TabPaneComponent, { descendants: false })
    tabs: QueryList<TabPaneComponent>;

    get templateLabel(): TabLabelDirective {
        return this.templateLabels.first || null;
    }

    get hasActiveChild(): boolean {
        return this.tabs.some((tab) => tab.active);
    }

    toggle(): void {
        this.expanded = !this.expanded;
        this.tabGroupToggle.emit({ id: this.id, expand: this.expanded });
    }
}
