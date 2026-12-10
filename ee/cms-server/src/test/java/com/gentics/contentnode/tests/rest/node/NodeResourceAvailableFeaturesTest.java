package com.gentics.contentnode.tests.rest.node;

import static com.gentics.contentnode.factory.Trx.operate;

import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

import org.apache.commons.lang3.tuple.Pair;
import org.junit.runners.Parameterized.Parameters;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.dataformat.yaml.YAMLMapper;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.configuration.FormTypeConfiguration;
import com.gentics.contentnode.configuration.FormTypeConfigurationMap;
import com.gentics.contentnode.etc.Feature;
import com.gentics.contentnode.etc.FormConfigProvider;
import com.gentics.contentnode.etc.MapPreferences;
import com.gentics.contentnode.forms.Migration;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.rest.model.NodeFeature;
import com.gentics.contentnode.rest.model.NodeFeatureModel;
import com.gentics.contentnode.rest.model.formtype.ControlConfig;
import com.gentics.contentnode.rest.model.formtype.Controls;
import com.gentics.contentnode.rest.model.formtype.FormGenTranslations;
import com.gentics.contentnode.rest.model.formtype.StringSetting;
import com.gentics.contentnode.rest.model.response.AbstractListResponse;
import com.gentics.contentnode.rest.resource.NodeResource;
import com.gentics.contentnode.rest.resource.impl.NodeResourceImpl;
import com.gentics.contentnode.rest.resource.parameter.FilterParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PagingParameterBean;
import com.gentics.contentnode.rest.resource.parameter.SortParameterBean;
import com.gentics.contentnode.rest.util.ModelBuilder;
import com.gentics.contentnode.tests.rest.AbstractListSortAndFilterTest;
import com.gentics.contentnode.testutils.ConfigBy;
import com.gentics.contentnode.testutils.ConfigModifier;
import com.gentics.contentnode.testutils.GCNFeature;
import com.gentics.contentnode.translation.TestTranslationService;

/**
 * Sorting and filtering tests for {@link NodeResource#availableFeatures(FilterParameterBean, SortParameterBean, PagingParameterBean)}
 */
@GCNFeature(set = { Feature.CONTENTFILE_AUTO_OFFLINE, Feature.ALWAYS_LOCALIZE, Feature.DISABLE_INSTANT_DELETE,
		Feature.PUBLISH_FOLDER_STARTPAGE, Feature.LIVE_URLS_PER_NODE, Feature.LINK_CHECKER,
		Feature.FORMS, Feature.ASSET_MANAGEMENT, Feature.WEBP_CONVERSION, Feature.UPLOAD_FILE_PROPERTIES,
		Feature.UPLOAD_IMAGE_PROPERTIES, Feature.AUTOMATIC_TRANSLATION, Feature.MULTICHANNELLING,
		Feature.PARTIAL_MULTICHANNELLING })
@ConfigBy(NodeResourceAvailableFeaturesTest.class)
public class NodeResourceAvailableFeaturesTest extends AbstractListSortAndFilterTest<NodeFeatureModel> implements ConfigModifier {
	/**
	 * Key of the injected form type configuration
	 */
	public final static String GENERIC_TYPE = "generic";

	public final static String ANDP_TYPE = "andp";

	@Parameters(name = "{index}: sortBy {0}, ascending {2}, filter {3}")
	public static Collection<Object[]> data() {
		// "id", "name", "description"
		List<Pair<String, Function<NodeFeatureModel, String>>> sortAttributes = Arrays.asList(
				Pair.of("id", item -> addLeadingZeros(item.getId().ordinal())),
				Pair.of("name", NodeFeatureModel::getName),
				Pair.of("description", NodeFeatureModel::getDescription)
		);
		List<Pair<String, Function<NodeFeatureModel, String>>> filterAttributes = Arrays.asList(
				Pair.of("id", item -> item.getId().name()),
				Pair.of("name", NodeFeatureModel::getName),
				Pair.of("description", NodeFeatureModel::getDescription)
		);
		return data(sortAttributes, filterAttributes);
	}

	@Override
	protected NodeFeatureModel createItem() throws NodeException {
		return null;
	}

	@Override
	protected void fillItemsList(List<? super NodeFeatureModel> items) throws NodeException {
		operate(() -> {
			for (Feature feature : Feature.values()) {
				if (feature.isPerNode()) {
					NodeFeature f = ModelBuilder.getFeature(feature);
					items.add(new NodeFeatureModel().setId(f).setName(I18NHelper.get("feature." + f.name()))
							.setDescription(I18NHelper.get("feature." + f.name() + ".help")));
				}
			}
		});
	}

	@Override
	protected AbstractListResponse<NodeFeatureModel> getResult(SortParameterBean sort, FilterParameterBean filter, PagingParameterBean paging)
			throws NodeException {
		return new NodeResourceImpl().availableFeatures(filter, sort, paging);
	}

	@Override
	public void accept(MapPreferences prefs) throws NodeException {
		ObjectMapper mapper = new ObjectMapper();
		YAMLMapper yamlMapper = new YAMLMapper();

		FormTypeConfigurationMap formTypeConfiguration = new FormTypeConfigurationMap();

		// prepare forms config
		FormTypeConfiguration formsConfig = new FormTypeConfiguration(Map.of("de", "CMS Formular", "en", "CMS Form"),
				"forms");
		ControlConfig stringControl = new ControlConfig(Map.of("de", "Eingabefeld"));

		StringSetting stringSetting = new StringSetting("rich", Map.of("de", "Reicher Text"));
		stringSetting.backend = true;
		stringSetting.richContent = true;
		stringControl.settings = Arrays.asList(stringSetting);

		formsConfig.controls = new Controls(Map.of("string", stringControl));

		try {
			formsConfig.pluginConfiguration = mapper.readValue("{\"password\": \"supersecret\"}", ObjectNode.class);
		} catch (JsonProcessingException e) {
			throw new NodeException(e);
		}
		formTypeConfiguration.put(GENERIC_TYPE, formsConfig);

		// prepare andp config
		FormTypeConfiguration andpConfig = new FormTypeConfiguration(Map.of("de", "ANDP Formular", "en", "ANDP Form"), "acta-nova");
		andpConfig.external = true;
		try {
			andpConfig.pluginConfiguration = mapper.readValue("{\"password\": \"supersecret\"}", ObjectNode.class);
		} catch (JsonProcessingException e) {
			throw new NodeException(e);
		}
		formTypeConfiguration.put(ANDP_TYPE, andpConfig);

		prefs.set(FormConfigProvider.TYPES_CONFIG_PATH, formTypeConfiguration);

		// add default translations
		try (InputStream in = Migration.class.getResourceAsStream(Migration.FORMGEN_TRANSLATIONS_FILENAME)) {
			prefs.set(FormConfigProvider.TRANSLATIONS_CONFIG_PATH, yamlMapper.readValue(in, FormGenTranslations.class));
		} catch (IOException e) {
			throw new NodeException("Error while reading translations", e);
		}

		// add dummy translation service class
		prefs.set("automatic_translation.implementation", TestTranslationService.class.getName());
	}
}
