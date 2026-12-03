import { CommonModule } from '@angular/common';
import { inject, ModuleWithProviders, NgModule, provideAppInitializer } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CmsComponentsModule } from '@gentics/cms-components';
import { AlohaModule } from '@gentics/cms-components/aloha';
import { GenticsUICoreModule } from '@gentics/ui-core';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import * as DE_TRANSLATIONS from '../public/i18n/de.json';
import * as EN_TRANSLATIONS from '../public/i18n/en.json';
import {
    DynamicFormSettingsComponent,
    DynamicFormTranslationsComponent,
    FormConditionInputComponent,
    FormElementDefinitionComponent,
    FormElementSettingsComponent,
    FormElementTranslationComponent,
    FormElementValidationIndicatorComponent,
    FormGridComponent,
    FormGridElementsContainerComponent,
    FormOptionsInputComponent,
    FormPageManagerComponent,
    FormPreviewComponent,
} from './components';

const COMPONENTS = [
    DynamicFormSettingsComponent,
    DynamicFormTranslationsComponent,
    FormConditionInputComponent,
    FormElementDefinitionComponent,
    FormElementSettingsComponent,
    FormElementTranslationComponent,
    FormElementValidationIndicatorComponent,
    FormGridComponent,
    FormGridElementsContainerComponent,
    FormOptionsInputComponent,
    FormPageManagerComponent,
    FormPreviewComponent,
];

@NgModule({
    imports: [
        CommonModule,
        FormsModule,
        ReactiveFormsModule,
        GenticsUICoreModule,
        CmsComponentsModule,
        TranslateModule,
        AlohaModule,
    ],
    declarations: [...COMPONENTS],
    providers: [],
    exports: [...COMPONENTS],
})
export class FormGridModule {
    static forRoot(): ModuleWithProviders<FormGridModule> {
        return {
            ngModule: FormGridModule,
            providers: [
                provideAppInitializer(() => {
                    const translations = inject(TranslateService);
                    translations.setTranslation('de', DE_TRANSLATIONS, true);
                    translations.setTranslation('en', EN_TRANSLATIONS, true);
                }),
            ],
        };
    }
}
