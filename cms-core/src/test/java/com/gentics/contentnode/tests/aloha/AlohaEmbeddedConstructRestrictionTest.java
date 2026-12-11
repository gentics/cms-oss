package com.gentics.contentnode.tests.aloha;

import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.tests.rest.template.TemplateTagConstructRestrictionTest.HTML_PART;
import static com.gentics.contentnode.tests.rest.template.TemplateTagConstructRestrictionTest.TEXT_PART;
import static com.gentics.contentnode.tests.rest.template.TemplateTagConstructRestrictionTest.createContainerConstruct;
import static com.gentics.contentnode.tests.rest.template.TemplateTagConstructRestrictionTest.createSimpleConstruct;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.create;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.apache.commons.io.FileUtils;
import org.junit.After;
import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Test;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.aloha.AlohaRenderer;
import com.gentics.contentnode.runtime.NodeConfigRuntimeConfiguration;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.object.Construct;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.Page;
import com.gentics.contentnode.object.Part;
import com.gentics.contentnode.object.SystemUser;
import com.gentics.contentnode.object.Template;
import com.gentics.contentnode.object.TemplateTag;
import com.gentics.contentnode.render.RenderResult;
import com.gentics.contentnode.render.RenderType;
import com.gentics.contentnode.factory.RenderTypeTrx;
import com.gentics.contentnode.runtime.ConfigurationValue;
import com.gentics.contentnode.testutils.DBTestContext;

/**
 * Test cases for the restrictions of embedded constructs in the aloha settings
 */
public class AlohaEmbeddedConstructRestrictionTest {
	public static final String RESTRICTED_TAG = "restricted";

	public static final String UNRESTRICTED_TAG = "free";

	@ClassRule
	public static DBTestContext testContext = new DBTestContext();

	private static Node node;

	private static Construct containerConstruct;

	private static Construct allowedA;

	private static Construct allowedB;

	private static Page page;

	private static SystemUser systemUser;

	private String originalConfFiles;

	@BeforeClass
	public static void setupOnce() throws NodeException {
		testContext.getContext().getTransaction().commit();

		node = supply(() -> createNode());
		containerConstruct = createContainerConstruct("container");
		allowedA = createSimpleConstruct("allowed_a");
		allowedB = createSimpleConstruct("allowed_b");
		systemUser = supply(t -> t.getObject(SystemUser.class, 1));

		Template template = supply(() -> create(Template.class, tmpl -> {
			tmpl.setFolderId(node.getFolder().getId());
			tmpl.setName("Template");
			tmpl.setMlId(1);
			tmpl.setSource("<node " + RESTRICTED_TAG + "><node " + UNRESTRICTED_TAG + ">");

			TemplateTag restricted = create(TemplateTag.class, tTag -> {
				tTag.setConstructId(containerConstruct.getId());
				tTag.setEnabled(true);
				tTag.setName(RESTRICTED_TAG);
				tTag.setPublic(true);
			}, false);
			Map<Integer, Set<Integer>> allowed = new HashMap<>();
			for (Part part : restricted.getConstruct().getParts()) {
				if (HTML_PART.equals(part.getKeyname())) {
					allowed.put(part.getId(), Set.of(allowedA.getId(), allowedB.getId()));
				} else if (TEXT_PART.equals(part.getKeyname())) {
					allowed.put(part.getId(), Set.of());
				}
			}
			restricted.setAllowedConstructs(allowed);
			tmpl.getTemplateTags().put(RESTRICTED_TAG, restricted);

			tmpl.getTemplateTags().put(UNRESTRICTED_TAG, create(TemplateTag.class, tTag -> {
				tTag.setConstructId(containerConstruct.getId());
				tTag.setEnabled(true);
				tTag.setName(UNRESTRICTED_TAG);
				tTag.setPublic(true);
			}, false));
		}));

		page = supply(() -> create(Page.class, p -> {
			p.setFolderId(node.getFolder().getId());
			p.setTemplateId(template.getId());
			p.setName("Page");
		}));
	}

	@After
	public void restoreConfig() throws NodeException {
		if (originalConfFiles != null) {
			System.setProperty(ConfigurationValue.CONF_FILES.getSystemPropertyName(), originalConfFiles);
			NodeConfigRuntimeConfiguration.getDefault().reloadConfiguration();
			originalConfFiles = null;
		}
	}

	/**
	 * Use the given yaml configuration
	 * @param yaml configuration
	 * @throws IOException
	 * @throws NodeException
	 */
	protected void useConfig(String yaml) throws IOException, NodeException {
		File configFile = new File(testContext.getGcnBasePath(), "aloha_restriction_config.yml");
		FileUtils.write(configFile, yaml, "UTF-8");
		originalConfFiles = System.getProperty(ConfigurationValue.CONF_FILES.getSystemPropertyName());
		System.setProperty(ConfigurationValue.CONF_FILES.getSystemPropertyName(), configFile.getAbsolutePath());
		NodeConfigRuntimeConfiguration.getDefault().reloadConfiguration();
	}

	/**
	 * Get the editable HTML ID for the given tag and part
	 * @param tagName tag name
	 * @param partKeyword part keyword
	 * @return HTML ID
	 * @throws NodeException
	 */
	protected String htmlId(String tagName, String partKeyword) throws NodeException {
		return "GENTICS_EDITABLE_" + valueId(tagName, partKeyword);
	}

	/**
	 * Get the ID of the value for the given tag and part
	 * @param tagName tag name
	 * @param partKeyword part keyword
	 * @return value ID
	 * @throws NodeException
	 */
	protected String valueId(String tagName, String partKeyword) throws NodeException {
		return supply(t -> t.getObject(Page.class, page.getId()).getContentTag(tagName).getValues().getByKeyname(partKeyword).getId().toString());
	}

	/**
	 * Get the aloha settings for the page, when the editables of the html and text parts of both tags have been rendered
	 * @return aloha settings
	 * @throws NodeException
	 */
	protected JsonNode getSettings() throws NodeException {
		RenderResult result = new RenderResult();
		for (String tagName : List.of(RESTRICTED_TAG, UNRESTRICTED_TAG)) {
			for (String partKeyword : List.of(HTML_PART, TEXT_PART)) {
				result.addParameter(AlohaRenderer.PARAM_EDITABLE_HTML_IDS, htmlId(tagName, partKeyword));
				result.addParameter(AlohaRenderer.PARAM_EDITABLE_VALUE_IDS, valueId(tagName, partKeyword));
			}
		}

		try (Trx trx = new Trx(systemUser)) {
			Page p = trx.getTransaction().getObject(Page.class, page.getId());
			try (RenderTypeTrx rTTrx = new RenderTypeTrx(RenderType.EM_ALOHA, p, false, false, false)) {
				JsonNode settings = new AlohaRenderer().getAlohaSettings(p.getOwningNode(), result, rTTrx.get(), new ObjectMapper());
				p.unlock();
				trx.success();
				return settings;
			}
		}
	}

	/**
	 * Get the whitelist for the editable as list of keywords (null if not set)
	 * @param settings aloha settings
	 * @param tagName tag name
	 * @param partKeyword part keyword
	 * @return list of keywords or null
	 * @throws NodeException
	 */
	protected List<String> whitelist(JsonNode settings, String tagName, String partKeyword) throws NodeException {
		JsonNode whitelist = settings.path("plugins").path("gcn").path("editables").path("#" + htmlId(tagName, partKeyword)).path("tagtypeWhitelist");
		if (!whitelist.isArray()) {
			return null;
		}
		List<String> keywords = new ArrayList<>();
		whitelist.forEach(n -> keywords.add(n.asText()));
		return keywords;
	}

	@Test
	public void testWhitelistForRestrictedEditables() throws NodeException {
		JsonNode settings = getSettings();

		assertThat(whitelist(settings, RESTRICTED_TAG, HTML_PART)).as("Whitelist for restricted html part").containsExactly("allowed_a", "allowed_b");
		assertThat(whitelist(settings, RESTRICTED_TAG, TEXT_PART)).as("Whitelist for restricted text part").isEmpty();
		assertThat(whitelist(settings, UNRESTRICTED_TAG, HTML_PART)).as("Whitelist for unrestricted html part").isNull();
		assertThat(whitelist(settings, UNRESTRICTED_TAG, TEXT_PART)).as("Whitelist for unrestricted text part").isNull();
	}

	@Test
	public void testIntersectWithGlobalWhitelist() throws Exception {
		useConfig("global:\n  config:\n    aloha_settings:\n      plugins:\n        gcn:\n          config:\n            tagtypeWhitelist:\n              - allowed_b\n              - other\n");

		JsonNode settings = getSettings();

		assertThat(whitelist(settings, RESTRICTED_TAG, HTML_PART)).as("Whitelist for restricted html part").containsExactly("allowed_b");
		assertThat(whitelist(settings, RESTRICTED_TAG, TEXT_PART)).as("Whitelist for restricted text part").isEmpty();
		assertThat(whitelist(settings, UNRESTRICTED_TAG, HTML_PART)).as("Whitelist for unrestricted html part").isNull();
	}

	@Test
	public void testIntersectWithEditableWhitelist() throws Exception {
		String selector = "#" + htmlId(RESTRICTED_TAG, HTML_PART);
		useConfig("global:\n  config:\n    aloha_settings:\n      plugins:\n        gcn:\n          config:\n            tagtypeWhitelist:\n              - allowed_b\n"
				+ "          editables:\n            \"" + selector + "\":\n              tagtypeWhitelist:\n                - allowed_a\n");

		JsonNode settings = getSettings();

		// the editable specific whitelist takes precedence over the global whitelist
		assertThat(whitelist(settings, RESTRICTED_TAG, HTML_PART)).as("Whitelist for restricted html part").containsExactly("allowed_a");
	}
}
