# Form Translations Custom Tool

Custom Tool to manage translations for all forms in Gentics CMS.

## Integration into Gentics CMS

The custom tool is already bundled into the CMS (Enterprise Edition),
and is registered automatically, when the `forms` feature is properly licensed and enabled.
No `custom_tools` configuration is necessary.
See https://www.gentics.com/Content.Node/cmp8/guides/admin_custom_tools.html for more information about custom tools.

The automatically registered tool corresponds to the following configuration.
If a custom tool with the key `form_translations` is configured in `custom_tools`,
the configured tool is used instead and no tool is registered automatically.

```yml
custom_tools:
  - # These settings have to be set exactly like this, otherwise it won't work correctly.
    # The id must be numeric, permissions on the tool are stored for this id.
    id: 90501
    key: form_translations
    toolUrl: /tools/form-translations/?sid=${SID}
    newtab: false
    # These can be changed if needed, but should stay the same for consistency
    iconUrl: language
    name:
      de: Formular-Übersetzungen
      en: Form Translations
```

## Local development

Starting the development server works just like for any other app, by running `npm start ct-form-translations`.
Make sure the `proxy.conf.json` in the root is properly configured before starting.

Since this custom tool expects to be run in the editor-ui with already handles the authentication, you need to manually set the `GCMSUI_sid` into the localStorage.
The easiest way is to open the editor- or admin-ui, login, get the `GCMSUI_sid` from there, open the local instance http://localhost:4200, and set the sid into the localStorage, then reload the page.
