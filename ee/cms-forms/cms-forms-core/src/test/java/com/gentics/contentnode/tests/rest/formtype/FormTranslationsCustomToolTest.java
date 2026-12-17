package com.gentics.contentnode.tests.rest.formtype;

import static com.gentics.contentnode.tests.utils.FormTypeConfigurationModifier.GENERIC_TYPE;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.Before;
import org.junit.ClassRule;
import org.junit.Test;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.configuration.FormTypeConfiguration;
import com.gentics.contentnode.configuration.FormTypeConfigurationMap;
import com.gentics.contentnode.etc.Feature;
import com.gentics.contentnode.etc.FormConfigProvider;
import com.gentics.contentnode.etc.MapPreferences;
import com.gentics.contentnode.etc.NodePreferences;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.rest.model.response.admin.CustomTool;
import com.gentics.contentnode.rest.resource.impl.AdminResourceImpl;
import com.gentics.contentnode.rest.resource.impl.FormResourceImpl;
import com.gentics.contentnode.runtime.NodeConfigRuntimeConfiguration;
import com.gentics.contentnode.testutils.ConfigBy;
import com.gentics.contentnode.testutils.ConfigModifier;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.GCNFeature;

/**
 * Test cases for the automatic registration of the custom tool for form translations (SUP-20065)
 */
@GCNFeature(set = { Feature.FORMS })
@ConfigBy(FormTranslationsCustomToolTest.class)
public class FormTranslationsCustomToolTest implements ConfigModifier {
	/**
	 * ID of a manually configured custom tool for form translations
	 */
	private final static int CONFIGURED_TOOL_ID = 47;

	@ClassRule
	public static DBTestContext testContext = new DBTestContext();

	private NodePreferences preferences;

	@Before
	public void setup() {
		preferences = NodeConfigRuntimeConfiguration.getPreferences();
		preferences.setPropertyObject(FormConfigProvider.CUSTOM_TOOLS_CONFIG_NAME, new ArrayList<>());
		preferences.setFeature(Feature.FORMS, true);
	}

	/**
	 * With feature FORMS activated and no custom tool configured, the custom tool must be registered and returned by the REST API
	 * @throws NodeException
	 */
	@Test
	public void testRegisteredWhenFeatureActivated() throws NodeException {
		new FormConfigProvider().init(preferences);

		List<CustomTool> tools = getTranslationsTools();
		assertThat(tools).as("Registered translation tools").hasSize(1);
		CustomTool tool = tools.get(0);
		assertThat(tool.getId()).as("Tool ID").isEqualTo(FormConfigProvider.TRANSLATIONS_CUSTOM_TOOL_ID);
		assertThat(tool.getIconUrl()).as("Tool icon").isEqualTo("language");
		assertThat(tool.isNewtab()).as("Tool opened in new tab").isFalse();
		assertThat(tool.getToolUrl()).as("Tool URL").startsWith("/tools/form-translations/?sid=");
		assertThat(tool.getName()).as("Tool name").containsEntry("de", "Formular-Übersetzungen")
				.containsEntry("en", "Form Translations");
	}

	/**
	 * With feature FORMS not activated, the custom tool must not be registered
	 * @throws NodeException
	 */
	@Test
	public void testNotRegisteredWhenFeatureNotActivated() throws NodeException {
		preferences.setFeature(Feature.FORMS, false);
		new FormConfigProvider().init(preferences);

		assertThat(getTranslationsTools()).as("Registered translation tools").isEmpty();
	}

	/**
	 * When the custom tool is already configured, the configuration must not be changed
	 * @throws NodeException
	 */
	@Test
	public void testConfiguredToolWins() throws NodeException {
		List<Object> customTools = preferences.getPropertyObject(FormConfigProvider.CUSTOM_TOOLS_CONFIG_NAME);
		customTools.add(Map.of("id", CONFIGURED_TOOL_ID, "key", FormResourceImpl.TRANSLATIONS_CUSTOM_TOOL_KEY, "name",
				Map.of("de", "Konfiguriert", "en", "Configured")));

		new FormConfigProvider().init(preferences);

		List<CustomTool> tools = getTranslationsTools();
		assertThat(tools).as("Registered translation tools").hasSize(1);
		assertThat(tools.get(0).getId()).as("Tool ID").isEqualTo(CONFIGURED_TOOL_ID);
	}

	/**
	 * Initializing the configuration multiple times must register the custom tool only once
	 * @throws NodeException
	 */
	@Test
	public void testRegisteredOnlyOnce() throws NodeException {
		new FormConfigProvider().init(preferences);
		new FormConfigProvider().init(preferences);

		assertThat(getTranslationsTools()).as("Registered translation tools").hasSize(1);
	}

	/**
	 * Get the custom tools for form translations returned by the REST API
	 * @return list of tools
	 * @throws NodeException
	 */
	protected List<CustomTool> getTranslationsTools() throws NodeException {
		List<CustomTool> tools = Trx.supply(() -> new AdminResourceImpl().tools().getTools());
		return tools.stream().filter(tool -> FormResourceImpl.TRANSLATIONS_CUSTOM_TOOL_KEY.equals(tool.getKey())).toList();
	}

	@Override
	public void accept(MapPreferences prefs) throws NodeException {
		FormTypeConfigurationMap formTypeConfiguration = new FormTypeConfigurationMap();
		formTypeConfiguration.put(GENERIC_TYPE, new FormTypeConfiguration(Map.of("de", "CMS Formular", "en", "CMS Form"), "forms"));
		prefs.set(FormConfigProvider.TYPES_CONFIG_PATH, formTypeConfiguration);
		prefs.set(FormConfigProvider.CUSTOM_TOOLS_CONFIG_NAME, new ArrayList<>());
	}
}
