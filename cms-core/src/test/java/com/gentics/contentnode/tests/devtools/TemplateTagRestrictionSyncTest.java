package com.gentics.contentnode.tests.devtools;

import static com.gentics.contentnode.factory.Trx.consume;
import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.tests.devtools.DevToolTestUtils.getStructureFile;
import static com.gentics.contentnode.tests.devtools.DevToolTestUtils.jsonToFile;
import static com.gentics.contentnode.tests.rest.template.TemplateTagConstructRestrictionTest.HTML_PART;
import static com.gentics.contentnode.tests.rest.template.TemplateTagConstructRestrictionTest.TEXT_PART;
import static com.gentics.contentnode.tests.rest.template.TemplateTagConstructRestrictionTest.createContainerConstruct;
import static com.gentics.contentnode.tests.rest.template.TemplateTagConstructRestrictionTest.createSimpleConstruct;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.create;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.After;
import org.junit.Before;
import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Rule;
import org.junit.Test;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.devtools.MainPackageSynchronizer;
import com.gentics.contentnode.devtools.Synchronizer;
import com.gentics.contentnode.etc.Feature;
import com.gentics.contentnode.object.Construct;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.Part;
import com.gentics.contentnode.object.Template;
import com.gentics.contentnode.object.TemplateTag;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.GCNFeature;

/**
 * Test cases for synchronizing the restrictions for embedded constructs of template tags with devtool packages
 */
@GCNFeature(set = { Feature.DEVTOOLS })
public class TemplateTagRestrictionSyncTest {
	public final static String PACKAGE_NAME = "restrictionpackage";

	public final static String TAG_NAME = "content";

	@ClassRule
	public static DBTestContext testContext = new DBTestContext();

	@Rule
	public PackageSynchronizerContext syncContext = new PackageSynchronizerContext();

	private static Node node;

	private static Construct containerConstruct;

	private static Construct allowedA;

	private static Construct allowedB;

	private MainPackageSynchronizer pack;

	@BeforeClass
	public static void setupOnce() throws NodeException {
		testContext.getContext().getTransaction().commit();

		node = supply(() -> createNode());
		containerConstruct = createContainerConstruct("container");
		allowedA = createSimpleConstruct("allowed_a");
		allowedB = createSimpleConstruct("allowed_b");
	}

	@Before
	public void setup() throws NodeException {
		Synchronizer.addPackage(PACKAGE_NAME);
		// disable the automatic synchronization (file monitor), so that changing files in the tests does not trigger
		// concurrent synchronizations, which would let the explicit synchronization in the tests be omitted
		Synchronizer.disable();
		pack = Synchronizer.getPackage(PACKAGE_NAME);
		assertThat(pack).as("package synchronizer").isNotNull();
	}

	@After
	public void teardown() throws NodeException {
		Synchronizer.removePackage(PACKAGE_NAME);
	}

	/**
	 * Create a template with the template tag {@link #TAG_NAME} with the given restrictions (by part keyword)
	 * @param restrictions restrictions (may be null)
	 * @return template
	 * @throws NodeException
	 */
	protected Template createTemplate(Map<String, Set<Integer>> restrictions) throws NodeException {
		return supply(() -> create(Template.class, tmpl -> {
			tmpl.setName("Template");
			tmpl.setSource("<node " + TAG_NAME + ">");
			tmpl.addFolder(node.getFolder());

			TemplateTag tag = create(TemplateTag.class, tTag -> {
				tTag.setConstructId(containerConstruct.getId());
				tTag.setEnabled(true);
				tTag.setName(TAG_NAME);
				tTag.setPublic(true);
			}, false);
			if (restrictions != null) {
				Map<Integer, Set<Integer>> allowed = new HashMap<>();
				for (Part part : tag.getConstruct().getParts()) {
					if (restrictions.containsKey(part.getKeyname())) {
						allowed.put(part.getId(), restrictions.get(part.getKeyname()));
					}
				}
				tag.setAllowedConstructs(allowed);
			}
			tmpl.getTemplateTags().put(TAG_NAME, tag);
		}));
	}

	/**
	 * Get the restrictions of the template tag {@link #TAG_NAME} by part keyword
	 * @param template template
	 * @return restrictions
	 * @throws NodeException
	 */
	protected Map<String, Set<Integer>> restrictions(Template template) throws NodeException {
		return supply(t -> {
			TemplateTag tag = t.getObject(Template.class, template.getId()).getTemplateTag(TAG_NAME);
			Map<String, Set<Integer>> result = new HashMap<>();
			for (Part part : tag.getConstruct().getParts()) {
				Set<Integer> allowed = tag.getAllowedConstructs().get(part.getId());
				if (allowed != null) {
					result.put(part.getKeyname(), allowed);
				}
			}
			return result;
		});
	}

	/**
	 * Get the JSON node of the template tag {@link #TAG_NAME} from the structure file
	 * @param structure structure file contents
	 * @return JSON node of the tag
	 */
	protected ObjectNode tagNode(JsonNode structure) {
		for (JsonNode tag : structure.get("templateTags")) {
			if (TAG_NAME.equals(tag.get("name").asText())) {
				return (ObjectNode) tag;
			}
		}
		throw new AssertionError("Tag " + TAG_NAME + " not found in structure file");
	}

	/**
	 * Get the global ID of the construct
	 * @param construct construct
	 * @return global ID
	 * @throws NodeException
	 */
	protected String globalId(Construct construct) throws NodeException {
		return supply(t -> t.getObject(construct).getGlobalId().toString());
	}

	@Test
	public void testExport() throws NodeException, IOException {
		Template template = createTemplate(Map.of(HTML_PART, Set.of(allowedA.getId(), allowedB.getId()), TEXT_PART, Set.of()));

		consume(t -> pack.synchronize(t, true), template);

		File structureFile = getStructureFile(pack.getPackagePath().toFile(), template);
		ObjectNode tag = tagNode(new ObjectMapper().readTree(structureFile));
		JsonNode allowed = tag.get("allowedConstructs");
		assertThat(allowed).as("allowedConstructs in structure file").isNotNull();

		List<String> expectedHtml = new ArrayList<>(List.of(globalId(allowedA), globalId(allowedB)));
		expectedHtml.sort(null);
		List<String> html = new ArrayList<>();
		allowed.get(HTML_PART).forEach(n -> html.add(n.asText()));
		assertThat(html).as("Allowed constructs for html part").containsExactlyElementsOf(expectedHtml);
		assertThat(allowed.get(TEXT_PART).isArray()).as("Text part is restricted").isTrue();
		assertThat(allowed.get(TEXT_PART).size()).as("Allowed constructs for text part").isEqualTo(0);
	}

	@Test
	public void testExportUnrestricted() throws NodeException, IOException {
		Template template = createTemplate(null);

		consume(t -> pack.synchronize(t, true), template);

		File structureFile = getStructureFile(pack.getPackagePath().toFile(), template);
		ObjectNode tag = tagNode(new ObjectMapper().readTree(structureFile));
		assertThat(tag.has("allowedConstructs")).as("Structure file contains allowedConstructs").isFalse();
	}

	@Test
	public void testExportIgnoresRestrictionsOfFormerConstruct() throws NodeException, IOException {
		Template template = createTemplate(Map.of(HTML_PART, Set.of(allowedA.getId())));

		// change the construct of the tag (the stored restriction refers to a part of the former construct)
		operate(t -> {
			Template editable = t.getObject(Template.class, template.getId(), true);
			editable.getTemplateTag(TAG_NAME).setConstructId(allowedB.getId());
			editable.save();
			editable.unlock();
		});

		consume(t -> pack.synchronize(t, true), template);

		File structureFile = getStructureFile(pack.getPackagePath().toFile(), template);
		ObjectNode tag = tagNode(new ObjectMapper().readTree(structureFile));
		assertThat(tag.has("allowedConstructs")).as("Structure file contains allowedConstructs").isFalse();
	}

	@Test
	public void testImport() throws NodeException, IOException {
		Template template = createTemplate(null);
		consume(t -> pack.synchronize(t, true), template);

		File structureFile = getStructureFile(pack.getPackagePath().toFile(), template);
		ObjectMapper mapper = new ObjectMapper();
		JsonNode structure = mapper.readTree(structureFile);
		ObjectNode allowed = tagNode(structure).putObject("allowedConstructs");
		allowed.putArray(TEXT_PART).add(globalId(allowedB));
		allowed.putArray(HTML_PART);
		jsonToFile(structure, structureFile);

		supply(() -> pack.syncAllFromFilesystem(Template.class));

		assertThat(restrictions(template)).as("Restrictions after import").containsOnly(
				Map.entry(TEXT_PART, Set.of(allowedB.getId())),
				Map.entry(HTML_PART, Set.of()));
	}

	@Test
	public void testImportWithoutRestrictions() throws NodeException, IOException {
		Template template = createTemplate(Map.of(HTML_PART, Set.of(allowedA.getId())));
		consume(t -> pack.synchronize(t, true), template);

		File structureFile = getStructureFile(pack.getPackagePath().toFile(), template);
		ObjectMapper mapper = new ObjectMapper();
		JsonNode structure = mapper.readTree(structureFile);
		tagNode(structure).remove("allowedConstructs");
		jsonToFile(structure, structureFile);

		supply(() -> pack.syncAllFromFilesystem(Template.class));

		assertThat(restrictions(template)).as("Restrictions after import").isEmpty();
	}

	@Test
	public void testImportMissingConstruct() throws NodeException, IOException {
		Template template = createTemplate(Map.of(HTML_PART, Set.of(allowedA.getId())));
		consume(t -> pack.synchronize(t, true), template);

		File structureFile = getStructureFile(pack.getPackagePath().toFile(), template);
		ObjectMapper mapper = new ObjectMapper();
		JsonNode structure = mapper.readTree(structureFile);
		ObjectNode allowed = tagNode(structure).putObject("allowedConstructs");
		allowed.putArray(HTML_PART).add("AAAA.00000000-0000-0000-0000-000000000000");
		jsonToFile(structure, structureFile);

		Throwable thrown = catchThrowable(() -> supply(() -> pack.syncAllFromFilesystem(Template.class)));

		assertThat(thrown).as("Thrown exception").isInstanceOf(NodeException.class)
				.hasMessageContaining("Construct AAAA.00000000-0000-0000-0000-000000000000 does not exist");
		assertThat(restrictions(template)).as("Restrictions after failed import").containsOnly(Map.entry(HTML_PART, Set.of(allowedA.getId())));
	}
}
