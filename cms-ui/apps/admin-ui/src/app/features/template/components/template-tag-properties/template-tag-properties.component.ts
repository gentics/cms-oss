import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnInit } from '@angular/core';
import { FormGroup, UntypedFormControl, UntypedFormGroup, Validators } from '@angular/forms';
import { TagEditorChange } from '@gentics/cms-integration-api-models';
import { Raw, TagPart, TagPartType, TagType, TemplateTag } from '@gentics/cms-models';
import { BaseFormPropertiesComponent, generateFormProvider, generateValidatorProvider } from '@gentics/ui-core';
import { environment } from '../../../../../environments/environment';
import { ConstructHandlerService } from '../../../../core';

export enum TemplateTagPropertiesMode {
    CREATE = 'create',
    UPDATE = 'update',
}

/**
 * IDs of the part types, for which the embedding of constructs can be restricted.
 * Must match `TemplateTag.isEmbeddingRestrictable` in the backend (text based parts, but not JSON, Handlebars or Groovy).
 */
export const EMBEDDING_RESTRICTABLE_PART_TYPES: number[] = [
    TagPartType.Text,
    TagPartType.TextHtml,
    TagPartType.Html,
    TagPartType.TextShort,
    TagPartType.TextHtmlLong,
    TagPartType.HtmlLong,
    26, // Java Editor
    27, // DHTML Editor
    TagPartType.HTMLCustomForm,
    TagPartType.TextCustomForm,
];

/**
 * Keyword of the (default) magic link construct, which is used for links created in the Aloha Editor.
 * Embedding tags of this construct is always allowed, so it is not offered for restrictions.
 */
export const MAGIC_LINK_CONSTRUCT_KEYWORD = 'gtxalohapagelink';

/**
 * Get the parts of the construct, for which the embedding of constructs can be restricted
 * @param construct construct (may be null)
 * @returns list of parts (with keyword)
 */
export function getEmbeddingRestrictableParts(construct: TagType<Raw> | null | undefined): TagPart[] {
    return (construct?.parts || []).filter((part) => !!part.keyword && EMBEDDING_RESTRICTABLE_PART_TYPES.includes(part.typeId));
}

@Component({
    selector: 'gtx-template-tag-properties',
    templateUrl: './template-tag-properties.component.html',
    styleUrls: ['./template-tag-properties.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [
        generateFormProvider(TemplateTagPropertiesComponent),
        generateValidatorProvider(TemplateTagPropertiesComponent),
    ],
    standalone: false,
})
export class TemplateTagPropertiesComponent extends BaseFormPropertiesComponent<TemplateTag> implements OnInit {

    readonly TemplateTagPropertiesMode = TemplateTagPropertiesMode;

    @Input()
    public mode: TemplateTagPropertiesMode = TemplateTagPropertiesMode.UPDATE;

    @Input()
    public nodeId: number;

    @Input()
    public templateId: string | number;

    @Input()
    public tagName: string;

    public constructs: TagType<Raw>[] = [];
    public tagEditorBaseUrl: URL;

    /** Parts of the selected construct, for which the embedding of constructs can be restricted */
    public restrictableParts: TagPart[] = [];

    /** Constructs, which may be embedded into other tags */
    public embeddableConstructs: TagType<Raw>[] = [];

    private propertiesAreValid = true;

    constructor(
        changeDectector: ChangeDetectorRef,
        private constructHandler: ConstructHandlerService,
    ) {
        super(changeDectector);
    }

    ngOnInit(): void {
        super.ngOnInit();

        this.subscriptions.push(this.constructHandler.listMapped().subscribe((constructs) => {
            this.constructs = constructs.items;
            this.embeddableConstructs = this.constructs
                .filter((construct) => construct.mayBeSubtag && construct.keyword !== MAGIC_LINK_CONSTRUCT_KEYWORD);
            this.updateRestrictableParts(this.form?.value?.constructId);
            this.changeDetector.markForCheck();
        }));

        if (!environment.production) {
            this.tagEditorBaseUrl = new URL(environment.editorUrl, window.location.toString());
        }
    }

    protected createForm(): FormGroup<any> {
        return new UntypedFormGroup({
            name: new UntypedFormControl('', Validators.required),
            constructId: new UntypedFormControl(null, Validators.required),
            active: new UntypedFormControl(true),
            editableInPage: new UntypedFormControl(true),
            mandatory: new UntypedFormControl(false),
            allowedConstructs: new UntypedFormControl({}),
            properties: new UntypedFormControl({}, () => {
                if (this.propertiesAreValid) {
                    return null;
                }
                return { properties: 'invalid' };
            }),
        });
    }

    protected configureForm(value: TemplateTag, loud?: boolean): void {
        if (this.mode !== TemplateTagPropertiesMode.CREATE) {
            this.form.get('name').disable({ emitEvent: false });
        }
        this.updateRestrictableParts(value?.constructId);
    }

    protected assembleValue(value: TemplateTag): TemplateTag {
        // only keep restrictions for parts of the selected construct (the construct might have been changed)
        const construct = this.constructs.find((c) => c.id === value?.constructId);
        if (!construct || !value.allowedConstructs) {
            return value;
        }
        const keywords = getEmbeddingRestrictableParts(construct).map((part) => part.keyword);
        const allowedConstructs: Record<string, number[]> = {};
        Object.entries(value.allowedConstructs).forEach(([keyword, constructIds]) => {
            if (keywords.includes(keyword) && Array.isArray(constructIds)) {
                allowedConstructs[keyword] = constructIds;
            }
        });
        return {
            ...value,
            allowedConstructs,
        };
    }

    /**
     * Update the list of restrictable parts for the construct with given ID
     * @param constructId construct ID
     */
    protected updateRestrictableParts(constructId: number | null | undefined): void {
        const construct = this.constructs.find((c) => c.id === constructId);
        this.restrictableParts = getEmbeddingRestrictableParts(construct);
        this.changeDetector.markForCheck();
    }

    /**
     * Check whether embedding is restricted for the part with given keyword
     * @param keyword part keyword
     */
    public isRestricted(keyword: string): boolean {
        return Array.isArray(this.form?.get('allowedConstructs')?.value?.[keyword]);
    }

    /**
     * Get the IDs of the constructs allowed for the part with given keyword
     * @param keyword part keyword
     */
    public getAllowedConstructIds(keyword: string): number[] {
        return this.form?.get('allowedConstructs')?.value?.[keyword] ?? [];
    }

    /**
     * Toggle the restriction for the part with given keyword. A new restriction initially allows no constructs.
     * @param keyword part keyword
     * @param restricted true to restrict
     */
    public setRestricted(keyword: string, restricted: boolean): void {
        const current = { ...(this.form.get('allowedConstructs').value ?? {}) };
        if (restricted) {
            current[keyword] = current[keyword] ?? [];
        } else {
            delete current[keyword];
        }
        this.updateAllowedConstructs(current);
    }

    /**
     * Set the IDs of the constructs allowed for the part with given keyword
     * @param keyword part keyword
     * @param constructIds construct IDs
     */
    public setAllowedConstructIds(keyword: string, constructIds: number[]): void {
        const current = { ...(this.form.get('allowedConstructs').value ?? {}) };
        current[keyword] = [...(constructIds ?? [])];
        this.updateAllowedConstructs(current);
    }

    private updateAllowedConstructs(allowedConstructs: Record<string, number[]>): void {
        const ctrl = this.form.get('allowedConstructs');
        // mark as dirty first, because changes of a pristine form are not propagated
        ctrl.markAsDirty();
        ctrl.setValue(allowedConstructs);
        this.triggerTouch();
    }

    onTagEditorChange(change: TagEditorChange): void {
        // Seems to be a change for a different tag
        if (change.tagName !== this.tagName
          || change.entityId !== this.templateId
          || change.entityType !== 'template'
          || change.nodeId !== this.nodeId
        ) {
            return;
        }

        const ctrl = this.form.get('properties');
        ctrl.setValue(change.tag.properties ?? {});
        this.propertiesAreValid = change.valid;
        if (change.modified) {
            ctrl.markAsDirty();
        } else {
            ctrl.markAsPristine();
        }
    }
}
