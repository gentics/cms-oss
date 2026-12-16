import { NO_ERRORS_SCHEMA, Pipe, PipeTransform } from '@angular/core';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { GenticsUICoreModule } from '@gentics/ui-core';
import { EntityExistsValidator, GroupDataService } from '../../providers';
import { CreateUserModalComponent } from './create-user-modal.component';

@Pipe({
    name: 'gtxI18n',
    standalone: false,
})
class MockI18nPipe implements PipeTransform {
    transform(value: string): string {
        return value;
    }
}

describe('CreateUserModalComponent', () => {

    let fixture: ComponentFixture<CreateUserModalComponent>;

    function getTabLinks(): HTMLElement[] {
        return Array.from(fixture.nativeElement.querySelectorAll('.tab-link'));
    }

    /** Needs to be called inside of `fakeAsync()`. */
    function updateView(): void {
        fixture.detectChanges();
        // The tabs are updated in a `setTimeout()`.
        tick();
        fixture.detectChanges();
    }

    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [
                GenticsUICoreModule.forRoot(),
                ReactiveFormsModule,
            ],
            declarations: [
                CreateUserModalComponent,
                MockI18nPipe,
            ],
            providers: [
                { provide: GroupDataService, useValue: {} },
                {
                    provide: EntityExistsValidator,
                    useValue: {
                        configure: () => {},
                        validate: () => null,
                    },
                },
            ],
            schemas: [NO_ERRORS_SCHEMA],
        });
        fixture = TestBed.createComponent(CreateUserModalComponent);
        // Styles are only computed for elements which are part of the document.
        document.body.appendChild(fixture.nativeElement);
    });

    afterEach(() => {
        fixture.destroy();
        fixture.nativeElement.remove();
    });

    it('does not react to the mouse on the tab headers, as they are not clickable', fakeAsync(() => {
        updateView();

        const tabLinks = getTabLinks();
        expect(tabLinks.length).toBe(2);

        tabLinks.forEach((tabLink) => {
            const label = tabLink.querySelector('span');
            label.scrollIntoView();
            const { left, top, width, height } = label.getBoundingClientRect();
            expect(width * height).toBeGreaterThan(0);

            // The element which gets the mouse events, the hover styles and which defines the cursor.
            const hovered = document.elementFromPoint(left + width / 2, top + height / 2);
            expect(hovered).not.toBeNull();
            expect(tabLink.contains(hovered)).toBeFalse();
            expect(getComputedStyle(hovered).cursor).not.toBe('pointer');
        });

        tabLinks[1].click();
        updateView();

        expect(fixture.componentInstance.currentTab).toBe('1');
    }));

});
