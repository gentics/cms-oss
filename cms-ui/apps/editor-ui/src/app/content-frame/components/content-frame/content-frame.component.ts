import {
    AfterViewInit,
    ChangeDetectorRef,
    Component,
    ElementRef,
    HostListener,
    NgZone,
    OnDestroy,
    OnInit,
    ViewChild,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { I18nNotificationService, I18nService } from '@gentics/cms-components';
import { AlohaIntegrationService } from '@gentics/cms-components/aloha';
import { CNParentWindow, CNWindow, EditMode } from '@gentics/cms-integration-api-models';
import {
    File as FileModel,
    Folder,
    FolderItemOrNodeType,
    FolderItemType,
    Form,
    FormSchema,
    FormTypeConfiguration,
    FormUISchema,
    Image,
    InheritableItem,
    ItemNormalized,
    ItemPermissions,
    ItemWithObjectTags,
    Language,
    LocalizationType,
    Node,
    Normalized,
    Page,
    Raw,
    User,
} from '@gentics/cms-models';
import { GCMSRestClientRequestError } from '@gentics/cms-rest-client';
import { GCMSRestClientService } from '@gentics/cms-rest-client-angular';
import { FormGridEditMode, FormGridViewMode } from '@gentics/form-grid';
import { FilePickerComponent, ModalService } from '@gentics/ui-core';
import { debounce, isEqual } from 'lodash-es';
import {
    Observable,
    Subject,
    SubscribableOrPromise,
    Subscription,
    combineLatest,
    forkJoin,
    of,
    throwError,
} from 'rxjs';
import {
    catchError,
    debounceTime,
    distinctUntilChanged,
    filter,
    map,
    mergeMap,
    publishReplay,
    refCount,
    switchMap,
    tap,
    withLatestFrom,
} from 'rxjs/operators';
import {
    EditorState,
    EditorTab,
    ITEM_PROPERTIES_TAB,
    ITEM_TAG_LIST_TAB,
    PropertiesTab,
    SaveBehaviour,
    noItemPermissions,
} from '../../../common/models';
import { parentFolderOfItem } from '../../../common/utils/parent-folder-of-item';
import { FormListLoaderService } from '../../../core/providers';
import { DecisionModalsService } from '../../../core/providers/decision-modals/decision-modals.service';
import { EntityResolver } from '../../../core/providers/entity-resolver/entity-resolver';
import { ErrorHandler } from '../../../core/providers/error-handler/error-handler.service';
import { NavigationService } from '../../../core/providers/navigation/navigation.service';
import { PermissionService } from '../../../core/providers/permissions/permission.service';
import { ResourceUrlBuilder } from '../../../core/providers/resource-url-builder/resource-url-builder';
import { PublishTimeManagedPagesModal } from '../../../shared/components/publish-time-managed-pages-modal/publish-time-managed-pages-modal.component';
import { TimeManagementModal } from '../../../shared/components/time-management-modal/time-management-modal.component';
import { PublishableStateUtil } from '../../../shared/util/entity-states';
import {
    AddEditedEntityToRecentItemsAction,
    ApplicationStateService,
    CancelEditingAction,
    CloseEditorAction,
    ComparePageVersionSourcesAction,
    ComparePageVersionsAction,
    EditorActionsService,
    EditorStateUrlOptions,
    EditorStateUrlParams,
    FolderActionsService,
    ListSavingErrorAction,
    MarkContentAsModifiedAction,
    MarkObjectPropertiesAsModifiedAction,
    PreviewPageVersionAction,
    ResetPageLockAction,
    SaveErrorAction,
    SaveSuccessAction,
    StartSavingAction,
} from '../../../state';
import { TagEditorService } from '../../../tag-editor';
import { BLANK_PAGE, createDefaultFormPageName } from '../../models/content-frame';
import { CustomScriptHostService } from '../../providers/custom-script-host/custom-script-host.service';
import { CustomerScriptService } from '../../providers/customer-script/customer-script.service';
import { CombinedPropertiesEditorComponent } from '../combined-properties-editor/combined-properties-editor.component';
import { ConfirmApplyToSubitemsModalComponent } from '../confirm-apply-to-subitems-modal/confirm-apply-to-subitems-modal.component';
import { ConfirmNavigationModal } from '../confirm-navigation-modal/confirm-navigation-modal.component';

/**
 * This component wraps the GCMS content in an iframe, and provides the means for interacting with
 * the content of the frame.
 */
@Component({
    selector: 'content-frame',
    templateUrl: './content-frame.component.html',
    styleUrls: ['./content-frame.component.scss'],
    providers: [CustomScriptHostService],
    standalone: false,
})
export class ContentFrameComponent implements OnInit, AfterViewInit, OnDestroy {

    /**
     * Lodash debounce function used by the ContentFrame.
     * It is stored as a static property to allow overriding in unit tests.
     */
    // eslint-disable-next-line @typescript-eslint/naming-convention
    static _debounce = debounce;
    public readonly ITEM_PROPERTIES_TAB = ITEM_PROPERTIES_TAB;
    public readonly EditMode = EditMode;
    public readonly LocalizationType = LocalizationType;
    public readonly FormGridEditMode = FormGridEditMode;

    @ViewChild('iframe', { static: true })
    private iframe: ElementRef<HTMLIFrameElement>;

    @ViewChild('diffFrame', { static: true })
    private diffFrame: ElementRef<HTMLIFrameElement>;

    @ViewChild(CombinedPropertiesEditorComponent)
    private combinedPropertiesEditor: CombinedPropertiesEditorComponent;

    @ViewChild(FilePickerComponent, { static: true })
    filePicker: FilePickerComponent;

    @ViewChild('filePickerWrapper', { static: true })
    filePickerWrapper: ElementRef<HTMLDivElement>;

    contentModified = false;
    imageResizedOrCropped = false;
    objectPropertyModified = false;
    modifiedObjectPropertyValid: boolean;
    currentItem: ItemNormalized | Form;
    currentItemPath = '';
    currentItemClean = true;

    editorNodeId: number;
    currentNode: Node;
    editorIsOpen = false;
    editMode: EditMode;
    // currently only used by form editor (not properties editing)
    itemValid = false;

    // Form properties
    currentFormConfig: FormTypeConfiguration;
    formPageIndex = 0;
    formViewMode: FormGridViewMode = FormGridViewMode.EDITOR;

    iframeUrl: string;
    /** Hacky subject to debounce too fast URL changes, which may mess up the edit mode. */
    private frameUrlSub = new Subject<string>();
    comparePageId = -1;
    comparePageUrl: string;
    // Flags if it should ignore scroll events
    ignoreNextDiffScroll = false;
    ignoreNextMasterScroll = false;

    activeNode$: Observable<Node>;
    isInherited$: Observable<boolean>;
    editorState$: Observable<EditorState>;
    propertiesTab$: Observable<EditorTab>;
    openPropertiesTab: PropertiesTab;
    alohaReady = false;
    alohaWindowLoaded = false;
    windowLoaded = false;

    activeUiLanguageCode$: Observable<string>;
    activeFormLanguageCode$: Observable<string>;

    itemLanguage: Language | undefined = undefined;
    pageComparisonLanguage: Language | undefined = undefined;

    // Tag-Inheritance
    modifiedTags: Record<string, boolean> | null = null;

    saveAsCopyButtonIsDisabled = false;
    saveButtonVisible = true;
    saveButtonIsDisabled = false;
    isLocked = false;
    /** IDs of the forms, which have been locked on the server by this editor and have to be unlocked again. */
    private lockedFormIds = new Set<number>();

    /** If has permission to publish and state is planned return true */
    isInQueue$: Observable<boolean> = undefined;

    private onLoadListener: EventListener;
    public itemPermissions: ItemPermissions = noItemPermissions;
    private subscriptions: Subscription[] = [];
    public masterFrameLoaded = false;
    private contentModifiedByExternalScript = false;
    private childFrameInitTimer: any;
    private childFrameInitialized = false;
    private constructsSubscription: Subscription;

    // eslint-disable-next-line no-underscore-dangle
    private cancelEditingDebounced: (item: Page | FileModel | Folder | Form | Image | Node) => void = ContentFrameComponent._debounce(
        (item: Page | FileModel | Folder | Form | Image | Node) => {
            if (item && item.type === 'page') {
                this.editorActions.cancelEditing(item.id);
            } else if (item && item.type === 'form' && this.lockedFormIds.has(item.id)) {
                this.unlockForm(item.id);
            }
        }, 250, { leading: true, trailing: false },
    );

    constructor(
        private appState: ApplicationStateService,
        private route: ActivatedRoute,
        private navigationService: NavigationService,
        private modalService: ModalService,
        private errorHandler: ErrorHandler,
        private decisionModals: DecisionModalsService,
        private changeDetector: ChangeDetectorRef,
        private ngZone: NgZone,
        private editorActions: EditorActionsService,
        private folderActions: FolderActionsService,
        private entityResolver: EntityResolver,
        private permissions: PermissionService,
        private i18n: I18nService,
        private notification: I18nNotificationService,
        private customScriptHostService: CustomScriptHostService,
        private customerScriptService: CustomerScriptService,
        private client: GCMSRestClientService,
        private tagEditorService: TagEditorService,
        private aloha: AlohaIntegrationService,
        private urlBuilder: ResourceUrlBuilder,
        private formListLoader: FormListLoaderService,
    ) { }

    ngOnInit(): void {
        this.customScriptHostService.initialize(this);
        (window as unknown as CNParentWindow).GCMSUI_childIFrameInit = (iFrameWindow, iFrameDocument) => {
            if (this.childFrameInitTimer != null) {
                window.clearTimeout(this.childFrameInitTimer);
            }
            this.childFrameInitialized = true;
            return this.customerScriptService.createGCMSUIObject(this.customScriptHostService, iFrameWindow, iFrameDocument);
        };

        this.subscriptions.push(
            this.appState.select((state) => state.editor.contentModified).subscribe((modified) => {
                this.contentModified = modified;
                this.changeDetector.markForCheck();
            }),
            this.appState.select((state) => state.editor.objectPropertiesModified).subscribe((modified) => {
                this.objectPropertyModified = modified;
                this.saveButtonIsDisabled = this.determineSaveButtonIsDisabled();
                this.changeDetector.markForCheck();
            }),
            this.appState.select((state) => state.editor.modifiedObjectPropertiesValid).subscribe((valid) => {
                this.modifiedObjectPropertyValid = valid;
                this.saveButtonIsDisabled = this.determineSaveButtonIsDisabled();
                this.changeDetector.markForCheck();
            }),
            this.appState.select((state) => state.editor.openPropertiesTab).subscribe((openPropertiesTab) => {
                this.openPropertiesTab = openPropertiesTab;
                this.changeDetector.markForCheck();
            }),
        );

        const onLogin$ = this.appState.select((state) => state.auth).pipe(
            distinctUntilChanged(isEqual, (state) => state.user?.id),
            filter((state) => state.isLoggedIn === true),
        );

        let prevEditMode: EditMode = null;
        let prevItemID: number = null;
        let prevItemType: FolderItemType = null;
        this.subscriptions.push(onLogin$.pipe(
            switchMap((state) => this.route.params),
            switchMap((params: EditorStateUrlParams) => {
                // We always fetch the item to make sure that we have the current state,
                // except if the item is already open in the content-frame and we have not switched to edit mode.
                const reqItemId = Number(params.itemId);
                const reqNodeId = Number(params.nodeId);

                // IDs are invalid, skip
                if (!Number.isInteger(reqItemId) || !Number.isInteger(reqNodeId)) {
                    return of(false);
                }

                const requireLoadForUpdate = (params.type as FolderItemOrNodeType) !== 'node'
                  && (
                      prevEditMode !== params.editMode
                      || prevItemID !== reqItemId
                      || prevItemType !== params.type
                  ) && (params.editMode === EditMode.EDIT
                    || params.editMode === EditMode.EDIT_INHERITANCE
                    || params.editMode === EditMode.EDIT_PROPERTIES
                );
                prevEditMode = params.editMode;
                prevItemID = reqItemId;
                prevItemType = params.type;

                if (!requireLoadForUpdate
                  && this.currentItem
                  && this.allTagsHaveConstructs(this.currentItem)
                  && reqItemId === this.currentItem.id
                  && ((params.type as FolderItemOrNodeType) !== 'node' || (this.currentNode && reqNodeId === this.currentNode.id))
                ) {
                    return of(params);
                }

                // Set the window as unloaded, as we're reloading everything here.
                this.windowLoaded = false;
                this.masterFrameLoaded = false;
                this.changeDetector.markForCheck();

                const options = { nodeId: params.nodeId };

                if (requireLoadForUpdate) {
                    options['update'] = true;
                }
                if (params.type === 'page') {
                    options['langvars'] = true;
                    options['template'] = true;
                }
                if (<FolderItemOrNodeType> params.type !== 'node') {
                    options['construct'] = true;
                }

                const itemLoaded = (item: InheritableItem | Form) => {
                    if (this.currentItem && this.currentItem?.id !== item?.id) {
                        this.cancelEditingDebounced(this.currentItem);
                    }
                    if (item.type === 'form') {
                        if ((item as Form).data == null) {
                            (item as Form).data = {};
                        }

                        if ((item as Form).data.schema == null) {
                            (item as Form).data.schema = {
                                key: '',
                                version: '',
                                properties: {},
                            };
                        }
                        if ((item as Form).data['ui-schema'] == null) {
                            (item as Form).data['ui-schema'] = {
                                key: '',
                                version: '',
                                pages: [],
                            };
                        };
                        if (!Array.isArray((item as Form).data['ui-schema'].pages)) {
                            (item as Form).data['ui-schema'].pages = [];
                        }
                        if ((item as Form).data['ui-schema'].pages.length === 0) {
                            (item as Form).data['ui-schema'].pages.push({
                                pagename: createDefaultFormPageName(),
                                elements: [],
                            });
                        }

                        // Always valid
                        this.setItemValidity(true);
                    }

                    this.currentItem = item as any;
                    this.currentItemClean = true;
                    this.onItemUpdate();
                    this.changeDetector.markForCheck();

                    if (item) {
                        return params;
                    } else {
                        return false;
                    }
                };

                // Forms are not locked by loading them with update=true, so they have to be locked explicitly
                const editable = params.type === 'form' && requireLoadForUpdate
                    ? this.lockForm(reqItemId)
                    : Promise.resolve(true);

                return editable.then((canEdit) => {
                    if (!canEdit) {
                        this.openLockedFormPreview(reqNodeId, reqItemId);
                        return false;
                    }

                    return this.folderActions.getItem(params.itemId, params.type, options, true)
                        .then(itemLoaded)
                        .catch((error) => {
                            // If there is an error, the user might not have edit permissions, so we try loading again without update=true.
                            // This MUST be changed after the REST API can deliver all object property definitions without using update=true.
                            if (!options['update']) {
                                this.errorHandler.catch(error);
                                return;
                            }

                            delete options['update'];
                            return this.folderActions.getItem(params.itemId, params.type, options)
                                .then(itemLoaded);
                        });
                });
            }),
        ).subscribe((params) => {
            if (typeof params !== 'boolean') {
                this.updateEditorState(params);
            }
        }));

        this.activeNode$ = combineLatest([
            this.appState.select((state) => state.editor.nodeId),
            this.appState.select((state) => state.entities.node),
        ]).pipe(
            map(([nodeId, loadedNodes]) => loadedNodes[nodeId]),
            filter((node) => node != null),
        );

        this.isInherited$ = this.activeNode$.pipe(
            map((activeNode) => activeNode && activeNode.inheritedFromId !== activeNode.id),
        );

        this.aloha.loadResources();

        this.subscriptions.push(this.aloha.ready$.subscribe((ready) => {
            this.alohaReady = ready;
            this.changeDetector.markForCheck();
        }));
        this.subscriptions.push(this.aloha.windowLoaded$.subscribe((loaded) => {
            this.alohaWindowLoaded = loaded;
            this.changeDetector.markForCheck();
        }));

        const editorState$ = this.editorState$ = this.appState.select((state) => state.editor).pipe(
            map((state) => {
                // eslint-disable-next-line @typescript-eslint/naming-convention, @typescript-eslint/no-unused-vars
                const { modifiedObjectPropertiesValid, objectPropertiesModified, saving, ...actualState } = state;
                return actualState;
            }),
            distinctUntilChanged(isEqual),
            // If the editor is not open yet, the editorState may still contain the IDs from the last time it was open.
            filter((editorState) => editorState.editorIsOpen),
            publishReplay(1),
            refCount(),
        );

        this.propertiesTab$ = editorState$.pipe(
            map((state) => state.openTab),
            distinctUntilChanged(isEqual),
        );

        const localStateSubscription = editorState$.pipe(
            switchMap((state) => {
                if (!state.editorIsOpen || !state.itemId) {
                    return of(state);
                }

                this.comparePageId = state.compareWithId;
                if (this.comparePageId) {
                    this.comparePageUrl = this.urlBuilder.pagePreview(this.comparePageId, state.nodeId);
                    this.updateDiffFrame();
                }

                // If the entity is not yet in the app store, we need to fetch it first.
                const entity = this.entityResolver.getEntity(state.itemType, state.itemId);
                const node = this.entityResolver.getEntity('node', state.nodeId);
                const fetchEntities: SubscribableOrPromise<any>[] = [];

                if (!entity) {
                    if (state.itemType === 'node') {
                        fetchEntities.push(this.folderActions.getNode(state.itemId));
                    } else {
                        fetchEntities.push(this.folderActions.getItem(state.itemId, state.itemType));
                    }
                }
                if (!node) {
                    fetchEntities.push(
                        this.folderActions.getNode(state.nodeId),
                    );
                }
                if (0 < fetchEntities.length) {
                    return forkJoin(fetchEntities).pipe(
                        map(() => state),
                    );
                }

                return of(state);
            }),
            tap((state) => {
                if (this.currentItem && state.itemId !== this.currentItem.id) {
                    this.cancelEditingDebounced(this.currentItem);
                }
                this.setLocalStateVars(state);
            }),
            // Permissions need to be fetched for a specific language, node, folder and item type
            distinctUntilChanged((a, b) =>
                a.itemType === b.itemType
                && a.itemId === b.itemId
                && a.nodeId === b.nodeId,
            ),
            filter((state) => state.itemId != null && state.itemType != null),
            switchMap((state) => {
                if (state.itemType === 'form') {
                    return this.client.form.getConfiguration((this.currentItem as Form).formType).pipe(
                        map((res) => {
                            this.currentFormConfig = res.item;
                            this.changeDetector.markForCheck();
                            return state;
                        }),
                    );
                }
                return of(state);
            }),
            withLatestFrom(this.appState.select((state) => state.folder.activeNodeLanguages.list)),
            filter(([, langs]) => langs?.length > 0),
            switchMap(([state]) => {
                this.itemLanguage = this.getItemLanguage();
                this.changeDetector.markForCheck();

                const langId: number = this.itemLanguage ? this.itemLanguage.id : null;

                if (state.itemType === 'node') {
                    const node = this.entityResolver.getNode(state.nodeId);
                    return this.permissions.forItem(node.folderId, 'folder', node.id);
                } else if (state.itemType === 'folder') {
                    const node = this.entityResolver.getNode(state.nodeId);
                    return this.permissions.forFolder(state.itemId, node.id).pipe(
                        map((permissions) => permissions.folder),
                    );
                } else {
                    return this.permissions.forItemInLanguage(state.itemType, state.itemId, state.nodeId, langId);
                }
            }),
        ).subscribe((fetchedPermissions) => {
            this.itemPermissions = fetchedPermissions;
            this.changeDetector.markForCheck();
        });
        this.subscriptions.push(localStateSubscription);

        this.activeUiLanguageCode$ = this.appState.select((state) => state.ui.language);

        this.activeFormLanguageCode$ = this.appState.select((state) => state.folder.activeFormLanguage).pipe(
            mergeMap((activeLanguageId) => this.appState.select((state) => state.entities.language[activeLanguageId])),
            map((activeLanguage) => activeLanguage && activeLanguage.code),
        );

        this.subscriptions.push(this.frameUrlSub.pipe(
            distinctUntilChanged<string>(isEqual), // Ignore the URL if it's the same
            debounceTime(100), // Debounce it, as otherwise the iframe may load the wrong one (depends on browser)
        ).subscribe((newUrl) => {
            this.iframeUrl = newUrl.toString();

            if (this.iframe?.nativeElement?.contentWindow?.location) {
                this.iframe.nativeElement.contentWindow.location.replace(newUrl);
            }

            this.changeDetector.markForCheck();
        }));
    }

    ngAfterViewInit(): void {
        const masterFrame = this.iframe.nativeElement;
        this.updateDiffFrame();

        masterFrame.addEventListener('error', (error) => {
            console.log('Error while loading Aloha-Page', error);
            this.windowLoaded = true;
            // We also have to set this one here manually, because the window is never getting initialized
            this.alohaWindowLoaded = true;
            this.changeDetector.markForCheck();
        });

        this.aloha.iframeElement = masterFrame;
        masterFrame.addEventListener('load', () => {
            // This is browser dependend. Sometimes it'll load a blank page first,
            // and then the actual aloha page.
            if (
                masterFrame.contentWindow.location.toString() === BLANK_PAGE
                || masterFrame.contentDocument.readyState !== 'complete'
            ) {
                return;
            }

            this.masterFrameLoaded = true;
            this.windowLoaded = true;

            if (this.currentItem?.type === 'page') {
                this.reloadPageConstructs();
            }

            // We only need to wait/check for Aloha, if we're in the edit-mode.
            if (!this.childFrameInitialized
              && (this.editMode === EditMode.EDIT)
              && this.currentItem?.type === 'page'
            ) {
                // Similiar to the error handler above, but with a timeout instead
                this.childFrameInitTimer = window.setTimeout(() => {
                    console.warn('UI was not properly initialized in the Aloha-Page!');
                    this.alohaWindowLoaded = true;
                    this.changeDetector.markForCheck();
                }, 10_000);
            } else {
                // Clear the timeout just in case it's still here
                if (this.childFrameInitTimer != null) {
                    window.clearTimeout(this.childFrameInitTimer);
                    this.childFrameInitTimer = null;
                }
                this.alohaWindowLoaded = true;
            }

            const styleElem = masterFrame.contentDocument.createElement('style');
            styleElem.textContent = `
del.gtx-diff {
  background: rgba(255, 0, 0, 0.2);
}
ins.gtx-diff {
  background: rgba(0, 255, 0, 0.2);
}
span.diff-html-removed {
  text-decoration: line-through;
  background: rgba(255, 0, 0, 0.2);
}
span.diff-html-added {
  background: rgba(0, 255, 0, 0.2);
}
`;
            masterFrame.contentDocument.head.appendChild(styleElem);

            this.changeDetector.markForCheck();

            masterFrame.contentDocument.addEventListener('scroll', () => {
                if (!this.comparePageId) {
                    return;
                }
                if (this.ignoreNextMasterScroll) {
                    this.ignoreNextMasterScroll = false;
                    return;
                }
                this.ignoreNextDiffScroll = true;
                this.diffFrame.nativeElement.contentWindow.scroll({ top: masterFrame.contentWindow.scrollY });
            });
        });
    }

    /**
     * Remove the iframe's load event listener, unsubscribe from streams.
     */
    ngOnDestroy(): void {
        const iframe = this.iframe?.nativeElement;
        if (iframe) {
            iframe.removeEventListener('load', this.onLoadListener);
        }
        this.subscriptions.forEach((s) => s.unsubscribe());
        this.cancelEditingDebounced(this.currentItem);
        this.appState.dispatch(new CloseEditorAction());
        this.aloha.iframeElement = null;
        (window as unknown as CNParentWindow).GCMSUI_childIFrameInit = null;
        if (this.constructsSubscription != null) {
            this.constructsSubscription.unsubscribe();
            this.constructsSubscription = null;
        }
    }

    /**
     * In-app navigation is handled by the CanDeactiveContentFrame guard, but in the case that the user
     * e.g. presses the "refresh" button in the browser, then this confirmation dialog will still prevent
     * unwanted loss of unsaved data.
     */
    @HostListener('window:beforeunload', ['$event'])
    windowBeforeUnload(e: BeforeUnloadEvent): string | undefined {
        if (this.contentModified || this.objectPropertyModified) {
            const message = 'Leave page without saving?';
            e.returnValue = message;
            return message;
        }
        this.cancelEditingDebounced(this.currentItem);
        return;
    }

    onItemUpdate(): void {
        this.tagEditorService.forceCloseTagEditor();
        this.isLocked = this.isLockedByAnother();
        this.currentItemPath = this.getItemPath(this.currentItem);
        this.updateIframeUrl(this.appState.now.editor);
        this.changeDetector.detectChanges();
    }

    protected reloadPageConstructs(): void {
        if (this.constructsSubscription != null) {
            this.constructsSubscription.unsubscribe();
        }

        if (this.currentItem == null || this.currentNode == null) {
            return;
        }

        this.constructsSubscription = this.client.construct.listForEditor({
            pageId: this.currentItem.id,
            nodeId: this.currentNode.id,
            embed: 'category',
        }).subscribe((res) => {
            this.aloha.constructs$.next(res.items);
        });
    }

    getItemPath(item: Page | FileModel | Folder | Form | Image | Node): string {
        if (item && item.type !== 'node' && item.type !== 'channel' && item.type !== 'form') {
            const currentPath = (item as Page | Image | FileModel | Folder).path.slice(1);
            if (item.type === 'folder') {
                return currentPath.slice(0, -1);
            } else {
                return currentPath + item.name;
            }
        }
        return '';
    }

    updateDiffFrame(): void {
        if (!this.diffFrame || !this.comparePageUrl) {
            return;
        }
        const frame = this.diffFrame.nativeElement;
        frame.contentWindow.location.replace(this.comparePageUrl);
        frame.addEventListener('load', () => {
            frame.contentDocument.addEventListener('scroll', () => {
                if (this.ignoreNextDiffScroll) {
                    this.ignoreNextDiffScroll = false;
                    return;
                }
                this.ignoreNextMasterScroll = true;
                this.iframe.nativeElement.contentWindow.scroll({ top: frame?.contentWindow?.scrollY });
            });
        });
    }

    /**
     * Returns the language object for the given page.
     */
    getItemLanguage(): Language | undefined {
        if (!this.currentItem) {
            return null;
        }
        if (this.currentItem.type !== 'page') {
            return null;
        }

        return this.entityResolver.getLanguage((this.currentItem as Page).contentGroupId);
    }

    /**
     * Returns the language of the language variant which a page is being compared to.
     */
    getPageComparisonLanguage(): Language | undefined {
        const editorState = this.appState.now.editor;
        if (editorState.compareWithId) {
            const variant = this.entityResolver.getPage(editorState.compareWithId);
            if (variant) {
                return this.entityResolver.getLanguage(variant.contentGroupId);
            }
        }
    }

    /**
     * Set the value of contentModified and run change detection.
     * @param modified - sets the value of contentModified
     * @param modifiedByExternalScript - Indicates that this change was called from an external
     * script from within the iframe via the GCMSUI.setContentModified() method.
     */
    setContentModified(modified: boolean, modifiedByExternalScript: boolean = false): void {
        if (
            this.editMode === EditMode.EDIT
            || this.editMode === EditMode.EDIT_PROPERTIES
        ) {
            if (modified && modifiedByExternalScript) {
                this.contentModifiedByExternalScript = true;
            }
            if (!modified) {
                this.imageResizedOrCropped = false;
            }
            this.markContentAsModifiedInState(modified);
            this.changeDetector.markForCheck();
        }
    }

    updateTagInheritance(tags: Record<string, boolean>): void {
        this.modifiedTags = tags;
        this.markContentAsModifiedInState(tags != null);
    }

    /**
     * Sets the validity status of the current item
     */
    setItemValidity(valid: boolean): void {
        this.itemValid = valid;
        this.setLocalStateVars(this.appState.now.editor);
    }

    setImageResizedOrCropped(resizedOrCropped: boolean): void {
        this.imageResizedOrCropped = resizedOrCropped;
    }

    markContentAsModifiedInState(modified: boolean): void {
        this.appState.dispatch(new MarkContentAsModifiedAction(modified));
    }

    markObjectPropertiesAsModifiedInState(modified: boolean): void {
        this.appState.dispatch(new MarkObjectPropertiesAsModifiedAction(modified, true));
    }

    /**
     * Used by IFrame scripts to trigger a change detection cycle when one of this component's properties
     * get updated.
     */
    runChangeDetection(): void {
        this.ngZone.run(() => {
            this.changeDetector.markForCheck();
            this.changeDetector.detectChanges();
        });
    }

    /**
     * User wants to switch tabs of item properties.
     * If the item is inherited, we need to ask the user which item they want to edit. The inheritance check only
     * makes sense for images or files, where they can be previewed in an inherited state and then transitioned to
     * a localized/original edit view.
     */
    changePropertiesTab(newTab: EditorTab): void {
        const itemType = this.currentItem.type;
        if ((itemType === 'file' || itemType === 'image') && newTab !== 'preview') {
            this.decisionModals.showInheritedDialog(this.currentItem, this.currentNode.id)
                .then(({ item, nodeId }) =>
                    this.navigationService
                        .detailOrModal(nodeId, itemType, item.id, EditMode.EDIT_PROPERTIES, { openTab: newTab })
                        .navigate(),
                );
        } else {
            this.navigationService
                .detailOrModal(this.currentNode.id, itemType, this.currentItem.id, EditMode.EDIT_PROPERTIES, { openTab: newTab })
                .navigate();
        }
    }

    determineSaveAsCopyButtonIsDisabled(): boolean {
        return this.determineSaveButtonIsDisabled()
          || (this.currentItem && this.currentItem.type === 'image' && !this.imageResizedOrCropped);
    }

    determineSaveButtonIsDisabled(): boolean {

        /** If properties of any entity is being edited: */
        if (
            this.editMode === EditMode.EDIT_PROPERTIES
            && (!this.modifiedObjectPropertyValid || !this.combinedPropertiesEditor)
        ) {
            return true;
        }

        if (this.editMode === EditMode.EDIT_INHERITANCE) {
            return this.modifiedTags == null;
        }

        /** If entity is being edited: */
        if (this.editMode !== EditMode.EDIT_PROPERTIES && this.currentItem) {

            /**
             * Implementation explanation:
             * Since it is presumed that backend will verify item validity PUT/POST requests,
             * there is is no client-side validity checking for `page`, `image`, `file` data.
             * But for `form` there is, since `form` contains data maintained by application
             * `libs/form-generator/src/lib/form-generator.module.ts` which is not validated by backend.
             *
             * Also:
             * Property `locked` is only provided and checked for `page` and `form`.
             */

            /** If is Folder, Page, Image or File and not yet loaded or locked: */
            if (
                this.currentItem.type !== 'form'
                && ((!this.alohaReady && !this.masterFrameLoaded) || this.isLockedByAnother())
            ) {
                return true;
            }
            /** If is Form and is not valid: */
            if (
                this.currentItem.type === 'form'
                && (!this.itemValid || this.isLockedByAnother())
            ) {
                return true;
            }
        }

        return false;
    }

    /**
     * Returns true if the item is locked by a different user than the current logged in user.
     * If this is the case, the item should not be editable.
     */
    isLockedByAnother(): boolean {
        // Invalid item/type
        if (!this.currentItem || (this.currentItem.type !== 'page' && this.currentItem.type !== 'form')) {
            return false;
        }

        const item = this.currentItem as Page | Form;

        if (!item.locked || item.lockedBy == null) {
            return false;
        }

        const currentUserId = this.appState.now.auth.user?.id;

        return typeof item.lockedBy === 'number'
            ? item.lockedBy !== currentUserId
            : (item.lockedBy as User)?.id !== currentUserId;
    }

    public updateFormSchema(changes: FormSchema): void {
        (this.currentItem as Form).data.schema = changes;
        this.markContentAsModifiedInState(true);
    }

    public updateFormUiSchema(changes: FormUISchema): void {
        (this.currentItem as Form).data['ui-schema'] = changes;
        this.markContentAsModifiedInState(true);
    }

    /**
     * Locks the form on the server.
     * Resolves to false if the form is locked by another user, otherwise to true.
     */
    private lockForm(formId: number): Promise<boolean> {
        return this.client.form.lock(formId).toPromise()
            .then(() => {
                this.lockedFormIds.add(formId);
                return true;
            })
            .catch((error) => {
                if (error instanceof GCMSRestClientRequestError && error.responseCode === 409) {
                    return false;
                }
                // Other errors (e.g. missing permissions) are handled when loading the form
                return true;
            });
    }

    /**
     * Opens the preview of a form, which could not be edited because it is locked by another user.
     */
    private openLockedFormPreview(nodeId: number, formId: number): void {
        this.notification.show({
            type: 'warning',
            message: 'message.form_locked_by_other',
        });
        this.navigationService.detailOrModal(nodeId, 'form', formId, EditMode.PREVIEW).navigate();
    }

    /**
     * Unlocks a form, which has been locked by this editor.
     */
    private unlockForm(formId: number): void {
        this.lockedFormIds.delete(formId);
        this.client.form.unlock(formId).pipe(
            catchError((error) => {
                if (error instanceof GCMSRestClientRequestError && error.responseCode === 404) {
                    // We tried to unlock a form that was deleted. We can ignore the error
                    return of(null);
                }
                return throwError(error);
            }),
        ).subscribe(() => {
            this.appState.dispatch(new CancelEditingAction());
            this.appState.dispatch(new ResetPageLockAction(formId, 'form'));
        });
    }

    public handleItemSave(behaviour: SaveBehaviour): Promise<any> | undefined {
        switch (behaviour) {
            case SaveBehaviour.REGULAR:
                return this.saveChanges();
            case SaveBehaviour.APPLY_TO_LANGUAGE_VARIANTS:
                return this.saveChangesAndApplyToLanguageVariants();
            case SaveBehaviour.APPLY_TO_SUBFOLDERS:
                return this.saveChangesAndApplyToSubfolders();
            case SaveBehaviour.SAVE_AS_COPY:
                return this.cropAndResizeImage(true);
            case SaveBehaviour.SAVE_AND_PUBLISH:
                this.saveAndPublishItem();
                break;
        }
    }

    /**
     * Use the GCN JavaScript API to save the current page, or the CombinedPropertiesEditor for simple properties and object properties.
     * @param fromNavigation If the save was prompted from the navigation handler (i.E. tries to close before saving).
     * Used to prevent to ask the user twice if tey want to save.
     */
    saveChanges(fromNavigation: boolean = false): Promise<boolean> {
        switch (this.editMode) {
            case EditMode.EDIT_PROPERTIES:
                return this.savePropertiesChanges();
            case EditMode.EDIT:
                return this.saveEditModeChanges()
                    .then(() => true);
            case EditMode.EDIT_INHERITANCE:
                return this.saveTagInheritanceChanges(fromNavigation);
            default:
                return Promise.resolve(false);
        }
    }

    saveTagInheritanceChanges(fromNavigation: boolean = false): Promise<boolean> {
        const toLocalize: string[] = [];
        const toInherit: string[] = [];

        Object.entries(this.modifiedTags).forEach(([tagName, inherited]) => {
            if (inherited) {
                toLocalize.push(tagName);
            } else {
                toInherit.push(tagName);
            }
        });

        let choice: Promise<boolean>;

        if (fromNavigation) {
            choice = Promise.resolve(true);
        } else {
            const localizeInfo = toLocalize.length === 0
                ? ''
                : this.i18n.instant('modal.save_tag_inheritance_localize', {
                    tags: '<b>' + toLocalize.join('</b>, <b>') + '</b>',
                });
            const inheritInfo = toInherit.length === 0
                ? ''
                : this.i18n.instant('modal.save_tag_inheritance_inherit', {
                    tags: '<b>' + toInherit.join('</b>, <b>') + '</b>',
                });

            choice = this.modalService.dialog({
                title: this.i18n.instant('modal.save_tag_inheritance_title'),
                body: this.i18n.instant('modal.save_tag_inheritance_body', {
                    info: (localizeInfo === '' ? '' : (localizeInfo + '<br>')) + inheritInfo,
                }),
                buttons: [
                    {
                        id: 'cancel',
                        type: 'secondary',
                        label: this.i18n.instant('common.cancel_button'),
                        returnValue: false,
                    },
                    {
                        id: 'confirm',
                        type: 'default',
                        label: this.i18n.instant('common.save_button'),
                        returnValue: true,
                    },
                ],
            })
                .then((dialog) => dialog.open());
        }

        return choice.then((accept) => {
            if (!accept) {
                return Promise.resolve(false);
            }

            return forkJoin([
                ...toLocalize.map((tagName) => this.client.page.localizeTag(this.currentItem.id, tagName)),
                ...toInherit.map((tagName) => this.client.page.unlocalizeTag(this.currentItem.id, tagName, { channelId: this.currentNode.id })),
            ]).pipe(
                map(() => {
                    this.notification.show({
                        id: `tag-inheritance-save-success:${this.currentItem.id}`,
                        type: 'success',
                        message: 'tag_inheritance.save_success',
                    });
                    this.modifiedTags = null;
                    this.markContentAsModifiedInState(false);

                    return true;
                }),
                catchError((err) => {
                    this.errorHandler.catch(err);
                    return throwError(() => err);
                }),
            ).toPromise();
        });
    }

    savePropertiesChanges(): Promise<boolean> {
        // Do nothing if there's no changes
        if (!this.appState.now.editor.modifiedObjectPropertiesValid) {
            // No idea why this message is supposed to be displayed
            this.notification.show({
                type: 'alert',
                message: 'message.invalid_image_property',
            });

            return Promise.resolve(false);
        }

        // for pages and forms, we suppress the general save notification
        // and show a save notification containing a "publish" button
        switch (this.currentItem.type) {
            case 'page':
                return this.combinedPropertiesEditor.saveChanges({}, {
                    fetchForConstruct: true,
                    fetchForUpdate: true,
                    showNotification: false,
                })
                    .then(() => {
                        this.currentItemClean = true;
                        this.changeDetector.markForCheck();

                        this.notification.show({
                            id: `page-save-success-with-publish:${this.currentItem.id}`,
                            message: 'message.page_saved',
                            type: 'success',
                            action: {
                                label: 'common.publish_button',
                                onClick: () => {
                                    this.publishPage(true);
                                },
                            },
                        });

                        return true;
                    });

            case 'form':
                return this.combinedPropertiesEditor.saveChanges({}, {
                    fetchForConstruct: true,
                    fetchForUpdate: true,
                    showNotification: false,
                })
                    .then(() => {
                        this.currentItemClean = true;
                        this.formListLoader.reload();
                        this.changeDetector.markForCheck();

                        this.notification.show({
                            id: `form-save-success-with-publish:${this.currentItem.id}`,
                            message: 'message.form_saved',
                            type: 'success',
                            action: {
                                label: 'common.publish_button',
                                onClick: () => {
                                    this.publishForm(true);
                                },
                            },
                        });

                        return true;
                    });
            default:
                return this.combinedPropertiesEditor.saveChanges()
                    .then(() => {
                        this.currentItemClean = true;
                        this.changeDetector.markForCheck();
                        return true;
                    });
        }
    }

    saveEditModeChanges(): Promise<void> {
        switch (this.currentItem.type) {
            case 'page':
                return this.savePage().then(() => {
                    this.contentModifiedByExternalScript = false;
                    this.setContentModified(false);

                    this.folderActions.getPage(this.currentItem.id, { langvars: true });
                });

            case 'form':
                return this.saveForm().then(() => {
                    this.contentModifiedByExternalScript = false;

                    this.folderActions.getForm(this.currentItem.id)
                        .then(() => this.setContentModified(false));
                });

            case 'image': {
                if (this.imageResizedOrCropped) {
                    return this.cropAndResizeImage(false);
                }
                this.appState.dispatch(new StartSavingAction());
                const focalPoint = this.customScriptHostService.getFocalPoint();

                return this.folderActions.updateImageProperties(this.currentItem.id, focalPoint, { showNotification: true, fetchForUpdate: false })
                    .then(() => {
                        this.appState.dispatch(new SaveSuccessAction());
                        this.markContentAsModifiedInState(false);
                    });
            }

            default:
                return Promise.reject('Invalid mode to save');
        }
    }

    /**
     * Saves the current object property and applies it to all subfolders.
     * This is only available if the current item is a folder.
     */
    saveChangesAndApplyToSubfolders(): Promise<void> {
        const options = {
            closeOnOverlayClick: false,
        };
        return this.modalService.fromComponent(ConfirmApplyToSubitemsModalComponent, options, {
            item: this.currentItem as ItemWithObjectTags,
            objPropId: this.openPropertiesTab,
        }).then((dialog) => dialog.open())
            .then(() => this.combinedPropertiesEditor.saveChanges({ applyToSubfolders: true }))
            .catch(() => {});
    }

    /**
     * Saves the current object property and applies it to all language variants.
     * This is only available if the current item is a page.
     */
    saveChangesAndApplyToLanguageVariants(): Promise<void> {
        const options = {
            closeOnOverlayClick: false,
        };
        const languageVariants = Object.values((this.currentItem as Page).languageVariants);
        return this.modalService.fromComponent(ConfirmApplyToSubitemsModalComponent, options, {
            item: this.currentItem as ItemWithObjectTags,
            objPropId: this.openPropertiesTab,
        }).then((dialog) => dialog.open())
            .then(() => this.combinedPropertiesEditor.saveChanges({ applyToLanguageVariants: languageVariants }))
            .catch(() => {});
    }

    /** This is used to reset the modified flags in the EditorState. */
    onChangesDiscarded(): void {
        this.appState.dispatch(new MarkContentAsModifiedAction(false));
        this.appState.dispatch(new MarkObjectPropertiesAsModifiedAction(false, false));
    }

    /**
     * Saves the current page if necessary and then publishes it.
     */
    saveAndPublishItem(): void {
        switch (this.currentItem.type) {
            case 'page':
                if (
                    this.editMode === EditMode.EDIT
                    || this.editMode === EditMode.EDIT_INHERITANCE
                    || (
                        this.editMode === EditMode.EDIT_PROPERTIES
                        && this.contentModified === true
                    )
                ) {
                    this.saveChanges()
                        .then<Page>(() => {
                            if (this.contentModifiedByExternalScript) {
                                this.contentModifiedByExternalScript = false;
                                // if an external script modified the content, then the page entity we have in
                                // the state may contain stale data. Therefore we should fetch the page newly
                                // before publishing, since the publishPageSuccess state action reads the entity
                                // data to decide how to e.g. update the time management status.
                                return this.folderActions.getPage(this.currentItem.id);
                            } else {
                                return this.currentItem as Page;
                            }
                        })
                        .then(() => this.publishPage(true));
                } else {
                    this.publishPage(true);
                }
                break;

            case 'form':
                if (this.editMode === EditMode.EDIT || (this.editMode === EditMode.EDIT_PROPERTIES && this.contentModified === true)) {
                    this.saveChanges()
                        .then<Form>(() => this.folderActions.getForm(this.currentItem.id))
                        .then(() => this.publishForm(true));
                } else {
                    this.publishForm(true);
                }
                break;
            default:
                throw new Error(`Undefined entity type "${this.currentItem.type}" with ID ${this.currentItem.id}.`);
        }
    }

    navigateToParentFolder(): Promise<boolean> {
        const currentItem = this.currentItem;
        if (currentItem.type === 'node' || currentItem.type === 'channel') {
            // Navigate to the node's root folder
            return this.navigationService.list(currentItem.id, currentItem.folderId).navigate();
        }

        const nodeId = this.appState.now.editor.nodeId;

        // Reload the item from the server (in case it was moved) and navigate to it
        return this.folderActions
            .getItem(currentItem.id, currentItem.type, { nodeId })
            .then((item) => {
                let folderToNavigateTo = parentFolderOfItem(item);
                if (!folderToNavigateTo && currentItem.type === 'folder') {
                    folderToNavigateTo = currentItem.id;
                }
                return this.navigationService.list(nodeId, folderToNavigateTo).navigate();
            });
    }

    private publishPage(closeEditor: boolean): Promise<void> {
        const page = this.currentItem as Page;
        let publishReq: Promise<any>;
        // if page has timemanagement set or timemanagement setting request in queue so that publishing it would override those settings
        if ((PublishableStateUtil.statePlanned(page) && PublishableStateUtil.statePlannedOnline(page)) || PublishableStateUtil.stateInQueue(page)) {
            // The modal will handle refreshing the item list and closing the editor.
            publishReq = this.modalService.fromComponent(
                PublishTimeManagedPagesModal,
                {},
                { pages: [page], allPages: 1, closeEditor },
            )
                .then((modal) => modal.open())
                .catch((err) => this.errorHandler.catch(err));
        } else {
            publishReq = this.folderActions.publishPages([page])
                .then(() => {
                    // refresh content list to update state changes
                    this.folderActions.refreshList('page');
                    if (closeEditor) {
                        this.closeEditor();
                    }
                });
        }

        // Set content modified state right before closing editor to avoid content changed modal.
        return publishReq.then(() => this.setContentModified(false));
    }

    private publishForm(closeEditor: boolean): Promise<void> {
        const form = this.currentItem as Form;
        return this.folderActions.publishForms([form])
            .then(() => {
                this.formListLoader.reload();
                if (closeEditor) {
                    this.closeEditor();
                }
            })
            .then(() => this.setContentModified(false));
    }

    /**
     * Takes the "detail" aux route params and uses these to call the correct editorActions method.
     */
    private updateEditorState(urlParams: EditorStateUrlParams): void {
        // eslint-disable-next-line prefer-const
        let { itemId, nodeId, type, editMode } = urlParams;
        itemId = Number(itemId);
        nodeId = Number(nodeId);

        const options = this.navigationService.deserializeOptions<EditorStateUrlOptions>(urlParams.options);
        switch (editMode) {
            case EditMode.PREVIEW:
                switch (type) {
                    case 'page':
                        this.editorActions.previewPage(itemId, nodeId);
                        break;
                    case 'form':
                        this.editorActions.previewForm(itemId, nodeId);
                        break;
                    default:
                        throw new Error(`Type ${type} does not support content frame action ${editMode}.`);
                }
                break;

            case EditMode.EDIT_PROPERTIES:
                this.editorActions.editProperties(itemId, type, nodeId, options.openTab, options.propertiesTab);
                break;

            case EditMode.PREVIEW_VERSION:
                this.appState.dispatch(new PreviewPageVersionAction(itemId, nodeId, options.version));
                this.appState.dispatch(new AddEditedEntityToRecentItemsAction());
                break;

            case EditMode.COMPARE_VERSION_CONTENTS:
                this.appState.dispatch(new ComparePageVersionsAction(itemId, nodeId, options.oldVersion, options.version));
                this.appState.dispatch(new AddEditedEntityToRecentItemsAction());
                break;

            case EditMode.COMPARE_VERSION_SOURCES:
                this.appState.dispatch(new ComparePageVersionSourcesAction(itemId, nodeId, options.oldVersion, options.version));
                this.appState.dispatch(new AddEditedEntityToRecentItemsAction());
                break;

            case EditMode.EDIT:
                switch (type) {
                    case 'page':
                        this.editorActions.editPage(itemId, nodeId, options.compareWithId);
                        break;

                    case 'form':
                        this.editorActions.editForm(itemId, nodeId);
                        break;

                    case 'image':
                        this.editorActions.editImage(itemId, nodeId);
                        break;

                    default:
                        throw new Error(`Type "${type}" does not support content frame action "${editMode}".`);
                }
                break;

            case EditMode.EDIT_INHERITANCE:
                this.editorActions.editPageInheritance(itemId, nodeId);
                break;

            default:
                break;
        }
    }

    /**
     * Tell the IFrameManager that the user initiated a close action.
     */
    closeEditor(): void {
        this.navigationService.instruction({ detail: null }).navigate();
    }

    /**
     * Save the page via the Aloha GCN plugin.
     * TODO: It would be more consistent to do this via the REST API, but this works for now.
     * Would need to discover how to get the edited page contents as a JS object which could be
     * posted to the `pages/save/id` endpoint.
     */
    private savePage(): Promise<any> {
        const win = this.iframe.nativeElement.contentWindow as CNWindow;
        this.customScriptHostService.pageStartsSaving();
        this.appState.dispatch(new StartSavingAction());

        return new Promise((resolve, reject) => {
            win.Aloha.GCN.savePage({
                createVersion: true,
                unlock: false,
                onsuccess: (returnValue: any) => {
                    this.appState.dispatch(new SaveSuccessAction());
                    this.customScriptHostService.pageWasSaved();
                    // refresh content list to update state changes
                    this.folderActions.refreshList('page');

                    this.notification.show({
                        id: `page-save-success-with-publish:${this.currentItem.id}`,
                        message: 'message.page_saved',
                        type: 'success',
                        action: {
                            label: 'common.publish_button',
                            onClick: () => {
                                this.publishPage(true);
                            },
                        },
                    });

                    resolve(returnValue);
                },
                onfailure: (_data: any, error: any) => {
                    this.appState.dispatch(new ListSavingErrorAction('page', error.errorMessage));
                    this.appState.dispatch(new SaveErrorAction(error.errorMessage));
                    this.errorHandler.catch(error, { notification: true });
                    reject(error);
                },
            });
        });
    }

    /**
     * Save current form object.
     */
    private saveForm(): Promise<any> {
        const id = this.currentItem.id;
        const currentForm = this.currentItem as Form;
        this.appState.dispatch(new StartSavingAction());

        return this.client.form.update(id, {
            data: {
                ...currentForm.data,
            },
            name: currentForm.name,
            description: currentForm.description,
            languages: currentForm.languages,
        }).pipe(
            tap(() => {
                this.appState.dispatch(new SaveSuccessAction());
                this.formListLoader.reload();

                this.notification.show({
                    id: `form-save-success-with-publish:${this.currentItem.id}`,
                    message: 'message.form_saved',
                    type: 'success',
                    action: {
                        label: 'common.publish_button',
                        onClick: () => {
                            this.publishForm(true);
                        },
                    },
                });
            }),
            catchError((error) => {
                this.appState.dispatch(new ListSavingErrorAction('form', error.errorMessage));
                this.appState.dispatch(new SaveErrorAction(error.errorMessage));
                this.errorHandler.catch(error, { notification: true });
                return of(error);
            }),
        ).toPromise();
    }

    /**
     * Crop and resize the image, either modifying the original or creating a modified copy.
     */
    private cropAndResizeImage(createCopy: boolean): Promise<void> | undefined {
        const imageParams = this.customScriptHostService.getCropResizeParams();
        if (imageParams) {
            imageParams.copyFile = createCopy;
            this.appState.dispatch(new StartSavingAction());

            return this.folderActions.cropAndResizeImage(this.currentItem as Image<Normalized>, imageParams)
                .then((image: Image<Raw>) => {
                    this.appState.dispatch(new SaveSuccessAction());
                    this.markContentAsModifiedInState(false);
                    if (image) {
                        if (createCopy) {
                            // a new image was created, so reload this image now into the editor
                            this.editorActions.editImage(image.id, this.currentNode.id);
                        } else {
                            // we need to force a reload, else the gcnImagePlugin will start to
                            // error on subsequent saves.
                            if (this.iframe?.nativeElement) {
                                this.iframe.nativeElement.contentWindow.location.reload();
                            }
                        }
                    }
                })
                .catch((error) => {
                    this.appState.dispatch(new SaveErrorAction(error.message));
                    this.markContentAsModifiedInState(false);
                });
        }
    }

    /**
     * Open Timemanagement modal
     * @param item to set timemanagement configuration for
     */
    showTimeManagement(item: Page | Form): void {
        let promise: Promise<boolean | null> = Promise.resolve(true);

        if (this.contentModified) {
            // Before time management can be configured, a page just created needs to be saved at least once
            promise = this.modalService.fromComponent(
                ConfirmNavigationModal,
                { closeOnOverlayClick: false },
                { contentFrame: this, allowSaving: true },
            )
                .then((modal) => modal.open());
        }

        promise.then((result) => {
            if (typeof result !== 'boolean' || !result) {
                return;
            }

            this.modalService.fromComponent(TimeManagementModal, {}, { item, currentNodeId: this.currentNode.id })
                .then((modal) => modal.open())
                .then(() => {
                    // prevent ConfirmNavigationModal pop up a second time triggered by route guard when TimeManagementModal closes editor
                    this.contentModified = false;
                    this.markContentAsModifiedInState(false);
                    // refresh folder content list to display new TimeManagement settings
                    this.folderActions.refreshList('page');
                    // then close content frame
                    this.navigationService.instruction({ detail: null }).navigate();
                })
                .catch((err) => this.errorHandler.catch(err));
        });
    }

    /**
     * We need to keep track of a few things in the local state of this component.
     */
    private setLocalStateVars(state: EditorState): void {
        this.editorIsOpen = state.editorIsOpen;
        this.editorNodeId = state.nodeId;
        this.currentNode = this.entityResolver.getNode(state.nodeId);
        this.editMode = state.editMode;

        this.itemLanguage = this.getItemLanguage();
        this.pageComparisonLanguage = this.getPageComparisonLanguage();
        this.saveAsCopyButtonIsDisabled = this.determineSaveAsCopyButtonIsDisabled();
        this.saveButtonIsDisabled = this.determineSaveButtonIsDisabled();
        this.saveButtonVisible = this.editMode === EditMode.EDIT
          || this.editMode === EditMode.EDIT_INHERITANCE
          || (this.editMode === EditMode.EDIT_PROPERTIES
            && state.openTab === 'properties'
            && state.openPropertiesTab !== ITEM_TAG_LIST_TAB
          );
        this.isLocked = this.isLockedByAnother();

        if (state.editorIsOpen && state.itemId) {
            const item = this.entityResolver.getEntity(state.itemType, state.itemId);
            // Without the following check, saving a change that results in no update (e.g., deleting a file's extension)
            // would cause the first subsequent change to be restored immediately because of the following assignment.

            // Specific logic for Form entity
            // In 'edit' mode we do not update the form properties, just in 'editProperties' mode.
            if (
                this.currentItem && this.currentItem.id === state.itemId
                // ( this.contentModified || this.editorIsOpen ) &&
                && this.currentItem.type === 'form' && state.editMode === EditMode.EDIT
            ) {
                return;
            }

            if (
                this.currentItem.type !== 'image'
                && this.currentItem.type !== 'file'
                && this.currentItem !== item
                && !isEqual(this.currentItem, item)
            ) {
                this.currentItem = {
                    ...this.currentItem,
                    ...structuredClone(item),
                } as any;
            }
        }
        this.updateIframeUrl(state);

        this.changeDetector.markForCheck();
    }

    private updateIframeUrl(state: EditorState): void {
        this.frameUrlSub.next(new URL(this.urlBuilder.stateToUrl(state, this.currentItem), window.location as any).toString());
    }

    private allTagsHaveConstructs(item: ItemWithObjectTags<Normalized> | Form | Node<Normalized>): boolean {
        const constructs = [];
        if (item.type === 'node' || item.type === 'form') {
            return true;
        }

        if ((item as ItemWithObjectTags).tags) {
            const itemWithTags = item as ItemWithObjectTags;
            for (const key of Object.keys(itemWithTags.tags)) {
                const tag = itemWithTags.tags[key];
                if (tag.construct) {
                    constructs.push(true);
                } else {
                    constructs.push(false);
                }
            }
        }

        return constructs.every((hasConstruct) => hasConstruct);
    }
}
