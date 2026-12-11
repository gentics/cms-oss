import { Component, NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ReactiveFormsModule, UntypedFormControl } from '@angular/forms';
import { MockI18nPipe } from '@gentics/cms-components/testing';
import { TagPartType } from '@gentics/cms-models';
import { GenticsUICoreModule } from '@gentics/ui-core';
import { of } from 'rxjs';
import { ConstructHandlerService } from '../../../../core';
import {
    TemplateTagPropertiesComponent,
    TemplateTagPropertiesMode,
    getEmbeddingRestrictableParts,
} from './template-tag-properties.component';

const CONTAINER_ID = 1;
const OTHER_CONTAINER_ID = 2;
const EMBEDDABLE_ID = 3;
const NOT_EMBEDDABLE_ID = 4;
const MAGIC_LINK_ID = 5;

function part(keyword: string, typeId: number): any {
    return { keyword, name: keyword, typeId };
}

const CONSTRUCTS: any[] = [
    {
        id: CONTAINER_ID,
        name: 'Container',
        keyword: 'container',
        mayBeSubtag: false,
        parts: [
            part('html', TagPartType.HtmlLong),
            part('text', TagPartType.TextShort),
            part('bool', TagPartType.Checkbox),
            part('json', TagPartType.Json),
        ],
    },
    {
        id: OTHER_CONTAINER_ID,
        name: 'Other Container',
        keyword: 'other',
        mayBeSubtag: false,
        parts: [
            part('text', TagPartType.Text),
        ],
    },
    {
        id: EMBEDDABLE_ID,
        name: 'Embeddable',
        keyword: 'embeddable',
        mayBeSubtag: true,
        parts: [],
    },
    {
        id: NOT_EMBEDDABLE_ID,
        name: 'Not Embeddable',
        keyword: 'notembeddable',
        mayBeSubtag: false,
        parts: [],
    },
    {
        id: MAGIC_LINK_ID,
        name: 'Link',
        keyword: 'gtxalohapagelink',
        mayBeSubtag: true,
        parts: [],
    },
];

class MockConstructHandler {
    listMapped = jasmine.createSpy('listMapped').and.returnValue(of({ items: CONSTRUCTS, totalItems: CONSTRUCTS.length }));
}

@Component({
    template: `<gtx-template-tag-properties [formControl]="control" [mode]="mode"></gtx-template-tag-properties>`,
    standalone: false,
})
class TestHostComponent {
    mode = TemplateTagPropertiesMode.CREATE;
    control = new UntypedFormControl({
        name: 'content',
        constructId: CONTAINER_ID,
        active: true,
        editableInPage: true,
        mandatory: false,
        allowedConstructs: {},
        properties: {},
    });
}

describe('TemplateTagPropertiesComponent', () => {
    let fixture: ComponentFixture<TestHostComponent>;
    let host: TestHostComponent;
    let component: TemplateTagPropertiesComponent;

    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [
                GenticsUICoreModule.forRoot(),
                ReactiveFormsModule,
            ],
            declarations: [
                MockI18nPipe,
                TestHostComponent,
                TemplateTagPropertiesComponent,
            ],
            providers: [
                { provide: ConstructHandlerService, useClass: MockConstructHandler },
            ],
            schemas: [NO_ERRORS_SCHEMA],
        }).compileComponents();

        fixture = TestBed.createComponent(TestHostComponent);
        host = fixture.componentInstance;
    });

    function init(): void {
        fixture.detectChanges();
        tick(10);
        fixture.detectChanges();
        component = fixture.debugElement.children[0].componentInstance;
    }

    it('should only consider text based parts with keyword as restrictable', () => {
        expect(getEmbeddingRestrictableParts(CONSTRUCTS[0]).map((p) => p.keyword)).toEqual(['html', 'text']);
        expect(getEmbeddingRestrictableParts(null)).toEqual([]);
        expect(getEmbeddingRestrictableParts({ parts: [part('', TagPartType.Text)] } as any)).toEqual([]);
    });

    it('should offer the restrictable parts of the selected construct and only embeddable constructs', fakeAsync(() => {
        init();

        expect(component.restrictableParts.map((p) => p.keyword)).toEqual(['html', 'text']);
        expect(component.embeddableConstructs.map((c) => c.id)).toEqual([EMBEDDABLE_ID]);

        const parts = fixture.nativeElement.querySelectorAll('.restriction-part');
        expect(Array.from(parts).map((el: HTMLElement) => el.getAttribute('data-part'))).toEqual(['html', 'text']);
    }));

    it('should not offer the magic link construct, because it is always allowed', fakeAsync(() => {
        init();

        expect(component.embeddableConstructs.map((c) => c.keyword)).not.toContain('gtxalohapagelink');
    }));

    it('should emit the restrictions when a part is restricted', fakeAsync(() => {
        init();

        component.setRestricted('text', true);
        fixture.detectChanges();
        tick(10);
        expect(component.isRestricted('text')).toBeTrue();
        expect(component.isRestricted('html')).toBeFalse();
        expect(host.control.value.allowedConstructs).toEqual({ text: [] });

        component.setRestricted('html', true);
        component.setAllowedConstructIds('html', [EMBEDDABLE_ID]);
        fixture.detectChanges();
        tick(10);
        expect(component.getAllowedConstructIds('html')).toEqual([EMBEDDABLE_ID]);
        expect(host.control.value.allowedConstructs).toEqual({ text: [], html: [EMBEDDABLE_ID] });

        component.setRestricted('text', false);
        fixture.detectChanges();
        tick(10);
        expect(host.control.value.allowedConstructs).toEqual({ html: [EMBEDDABLE_ID] });
    }));

    it('should drop restrictions of parts not existing in a newly selected construct', fakeAsync(() => {
        init();

        component.setRestricted('html', true);
        component.setAllowedConstructIds('html', [EMBEDDABLE_ID]);
        component.setRestricted('text', true);
        fixture.detectChanges();
        tick(10);

        component.form.get('constructId').setValue(OTHER_CONTAINER_ID);
        component.form.get('constructId').markAsDirty();
        fixture.detectChanges();
        tick(10);

        expect(component.restrictableParts.map((p) => p.keyword)).toEqual(['text']);
        expect(host.control.value.constructId).toEqual(OTHER_CONTAINER_ID);
        expect(host.control.value.allowedConstructs).toEqual({ text: [] });
    }));
});
