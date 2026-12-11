package com.gentics.contentnode.tests.rest.template;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.create;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.getPartTypeId;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Test;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.object.Construct;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.Part;
import com.gentics.contentnode.object.Template;
import com.gentics.contentnode.object.TemplateTag;
import com.gentics.contentnode.object.Value;
import com.gentics.contentnode.object.parttype.CheckboxPartType;
import com.gentics.contentnode.object.parttype.LongHTMLPartType;
import com.gentics.contentnode.object.parttype.ShortTextPartType;
import com.gentics.contentnode.rest.model.request.TemplateCopyRequest;
import com.gentics.contentnode.rest.model.request.TemplateSaveRequest;
import com.gentics.contentnode.rest.model.response.GenericResponse;
import com.gentics.contentnode.rest.model.response.Message;
import com.gentics.contentnode.rest.model.response.ResponseCode;
import com.gentics.contentnode.rest.model.response.TemplateLoadResponse;
import com.gentics.contentnode.rest.resource.impl.TemplateResourceImpl;
import com.gentics.contentnode.tests.utils.ContentNodeRESTUtils;
import com.gentics.contentnode.testutils.DBTestContext;

/**
 * Test cases for storing/loading the restrictions of constructs, which may be embedded into parts of template tags
 */
public class TemplateTagConstructRestrictionTest {
	public static final String TAG_NAME = "content";

	public static final String HTML_PART = "html";

	public static final String TEXT_PART = "text";

	public static final String BOOL_PART = "bool";

	@ClassRule
	public static DBTestContext testContext = new DBTestContext();

	private static Node node;

	private static Construct containerConstruct;

	private static Construct allowedA;

	private static Construct allowedB;

	@BeforeClass
	public static void setupOnce() throws NodeException {
		testContext.getContext().getTransaction().commit();

		node = supply(() -> createNode());
		containerConstruct = createContainerConstruct("container");
		allowedA = createSimpleConstruct("allowed_a");
		allowedB = createSimpleConstruct("allowed_b");
	}

	/**
	 * Create a construct with a long html part "html", a short text part "text" and a checkbox part "bool"
	 * @param keyword construct keyword
	 * @return construct
	 * @throws NodeException
	 */
	public static Construct createContainerConstruct(String keyword) throws NodeException {
		return supply(() -> create(Construct.class, c -> {
			c.setAutoEnable(true);
			c.setKeyword(keyword);
			c.setName(keyword, 1);
			c.setMayContainSubtags(true);
			c.getParts().add(createPart(HTML_PART, getPartTypeId(LongHTMLPartType.class)));
			c.getParts().add(createPart(TEXT_PART, getPartTypeId(ShortTextPartType.class)));
			c.getParts().add(createPart(BOOL_PART, getPartTypeId(CheckboxPartType.class)));
		}));
	}

	/**
	 * Create a construct with a single long html part "html", which may be embedded
	 * @param keyword construct keyword
	 * @return construct
	 * @throws NodeException
	 */
	public static Construct createSimpleConstruct(String keyword) throws NodeException {
		return supply(() -> create(Construct.class, c -> {
			c.setAutoEnable(true);
			c.setKeyword(keyword);
			c.setName(keyword, 1);
			c.setMayBeSubtag(true);
			c.getParts().add(createPart(HTML_PART, getPartTypeId(LongHTMLPartType.class)));
		}));
	}

	/**
	 * Create an (unsaved) editable part
	 * @param keyword part keyword
	 * @param partTypeId part type ID
	 * @return part
	 * @throws NodeException
	 */
	public static Part createPart(String keyword, int partTypeId) throws NodeException {
		return create(Part.class, p -> {
			p.setEditable(1);
			p.setHidden(false);
			p.setKeyname(keyword);
			p.setName(keyword, 1);
			p.setPartTypeId(partTypeId);
			p.setDefaultValue(create(Value.class, v -> {}, false));
		}, false);
	}

	/**
	 * Create a template with the template tag {@link #TAG_NAME} using the container construct
	 * @return template
	 * @throws NodeException
	 */
	protected Template createTemplate() throws NodeException {
		return supply(() -> create(Template.class, tmpl -> {
			tmpl.setFolderId(node.getFolder().getId());
			tmpl.setName("Template");
			tmpl.setMlId(1);
			tmpl.setSource("<node " + TAG_NAME + ">");
			tmpl.getTemplateTags().put(TAG_NAME, create(TemplateTag.class, tTag -> {
				tTag.setConstructId(containerConstruct.getId());
				tTag.setEnabled(true);
				tTag.setName(TAG_NAME);
				tTag.setPublic(true);
			}, false));
		}));
	}

	/**
	 * Update the template tag {@link #TAG_NAME} via REST
	 * @param template template
	 * @param allowedConstructs restrictions to set
	 * @return response
	 * @throws NodeException
	 */
	protected GenericResponse update(Template template, Map<String, List<Integer>> allowedConstructs) throws NodeException {
		com.gentics.contentnode.rest.model.TemplateTag restTag = new com.gentics.contentnode.rest.model.TemplateTag();
		restTag.setName(TAG_NAME);
		restTag.setConstructId(containerConstruct.getId());
		restTag.setEditableInPage(true);
		restTag.setAllowedConstructs(allowedConstructs);

		com.gentics.contentnode.rest.model.Template restTemplate = new com.gentics.contentnode.rest.model.Template();
		restTemplate.setTemplateTags(Collections.singletonMap(TAG_NAME, restTag));
		TemplateSaveRequest request = new TemplateSaveRequest(restTemplate);
		return supply(() -> new TemplateResourceImpl().update(template.getId().toString(), request));
	}

	/**
	 * Load the restrictions of the template tag {@link #TAG_NAME} via REST
	 * @param template template
	 * @return restrictions
	 * @throws NodeException
	 */
	protected Map<String, List<Integer>> loadRest(Template template) throws NodeException {
		TemplateLoadResponse response = supply(() -> new TemplateResourceImpl().get(template.getId().toString(), null, false, false));
		ContentNodeRESTUtils.assertResponseOK(response);
		return response.getTemplate().getTemplateTags().get(TAG_NAME).getAllowedConstructs();
	}

	/**
	 * Load the restrictions of the template tag {@link #TAG_NAME} from the node object
	 * @param template template
	 * @return restrictions
	 * @throws NodeException
	 */
	protected Map<Integer, Set<Integer>> loadNode(Template template) throws NodeException {
		return supply(t -> new HashMap<>(t.getObject(Template.class, template.getId()).getTemplateTag(TAG_NAME).getAllowedConstructs()));
	}

	/**
	 * Get the ID of the part of the container construct
	 * @param keyword part keyword
	 * @return part ID
	 * @throws NodeException
	 */
	protected Integer partId(String keyword) throws NodeException {
		return supply(t -> t.getObject(containerConstruct).getParts().stream().filter(p -> keyword.equals(p.getKeyname())).findFirst()
				.orElseThrow(() -> new NodeException("Part not found")).getId());
	}

	/**
	 * Assert that saving the template failed with the expected message.
	 * Saving templates is done in a background job, which transforms the thrown {@link com.gentics.contentnode.exception.RestMappedException}
	 * into its response (response code and localized message).
	 * @param response response
	 * @param messageKey expected message key
	 * @param parameters expected message parameters
	 * @throws NodeException
	 */
	protected void assertFailure(GenericResponse response, String messageKey, String... parameters) throws NodeException {
		assertThat(response.getResponseInfo().getResponseCode()).as("Response code").isEqualTo(ResponseCode.INVALIDDATA);
		String expected = supply(() -> I18NHelper.get(messageKey, parameters));
		assertThat(response.getMessages()).as("Response messages").extracting(Message::getType, Message::getMessage)
				.containsExactly(tuple(Message.Type.CRITICAL, expected));
	}

	@Test
	public void testUnrestrictedByDefault() throws NodeException {
		Template template = createTemplate();
		assertThat(loadRest(template)).as("REST restrictions").isNull();
		assertThat(loadNode(template)).as("Node restrictions").isEmpty();
	}

	@Test
	public void testSaveAndLoad() throws NodeException {
		Template template = createTemplate();

		Map<String, List<Integer>> restrictions = new HashMap<>();
		restrictions.put(HTML_PART, Arrays.asList(allowedB.getId(), allowedA.getId()));
		restrictions.put(TEXT_PART, Collections.emptyList());
		ContentNodeRESTUtils.assertResponseOK(update(template, restrictions));

		assertThat(loadRest(template)).as("REST restrictions").containsOnly(
				Map.entry(HTML_PART, Arrays.asList(allowedA.getId(), allowedB.getId())),
				Map.entry(TEXT_PART, Collections.emptyList()));
		assertThat(loadNode(template)).as("Node restrictions").containsOnly(
				Map.entry(partId(HTML_PART), Set.of(allowedA.getId(), allowedB.getId())),
				Map.entry(partId(TEXT_PART), Collections.emptySet()));
	}

	@Test
	public void testNullLeavesUnchanged() throws NodeException {
		Template template = createTemplate();
		ContentNodeRESTUtils.assertResponseOK(update(template, Map.of(HTML_PART, List.of(allowedA.getId()))));

		ContentNodeRESTUtils.assertResponseOK(update(template, null));

		assertThat(loadRest(template)).as("REST restrictions").containsOnly(Map.entry(HTML_PART, List.of(allowedA.getId())));
	}

	@Test
	public void testEmptyMapRemovesRestrictions() throws NodeException {
		Template template = createTemplate();
		ContentNodeRESTUtils.assertResponseOK(update(template, Map.of(HTML_PART, List.of(allowedA.getId()))));

		ContentNodeRESTUtils.assertResponseOK(update(template, Collections.emptyMap()));

		assertThat(loadRest(template)).as("REST restrictions").isNull();
		assertThat(loadNode(template)).as("Node restrictions").isEmpty();
		assertThat(countRows(templateTagId(template))).as("Stored rows").isEqualTo(0);
	}

	@Test
	public void testNullValueRemovesPartRestriction() throws NodeException {
		Template template = createTemplate();
		ContentNodeRESTUtils.assertResponseOK(update(template, Map.of(HTML_PART, List.of(allowedA.getId()), TEXT_PART, List.of())));

		Map<String, List<Integer>> restrictions = new HashMap<>();
		restrictions.put(HTML_PART, null);
		restrictions.put(TEXT_PART, List.of(allowedB.getId()));
		ContentNodeRESTUtils.assertResponseOK(update(template, restrictions));

		assertThat(loadRest(template)).as("REST restrictions").containsOnly(Map.entry(TEXT_PART, List.of(allowedB.getId())));
	}

	@Test
	public void testUnknownConstruct() throws NodeException {
		Template template = createTemplate();
		assertFailure(update(template, Map.of(HTML_PART, List.of(allowedA.getId(), 999999))), "templatetag.allowedconstructs.construct.notfound",
				TAG_NAME, "999999");
		assertThat(loadRest(template)).as("REST restrictions").isNull();
	}

	@Test
	public void testUnknownPart() throws NodeException {
		Template template = createTemplate();
		assertFailure(update(template, Map.of("unknown", List.of(allowedA.getId()))), "templatetag.allowedconstructs.part.notfound", TAG_NAME,
				"unknown");
		assertThat(loadRest(template)).as("REST restrictions").isNull();
	}

	@Test
	public void testNotRestrictablePart() throws NodeException {
		Template template = createTemplate();
		assertFailure(update(template, Map.of(BOOL_PART, List.of(allowedA.getId()))), "templatetag.allowedconstructs.part.notrestrictable",
				TAG_NAME, BOOL_PART);
		assertThat(loadRest(template)).as("REST restrictions").isNull();
	}

	@Test
	public void testCopyTemplate() throws NodeException {
		Template template = createTemplate();
		ContentNodeRESTUtils.assertResponseOK(update(template, Map.of(HTML_PART, List.of(allowedA.getId()), TEXT_PART, List.of())));

		Integer copyId;
		try (Trx trx = new Trx()) {
			TemplateCopyRequest request = new TemplateCopyRequest();
			request.setFolderId(node.getFolder().getId());
			TemplateLoadResponse response = new TemplateResourceImpl().copy(template.getId().toString(), request);
			ContentNodeRESTUtils.assertResponseOK(response);
			copyId = response.getTemplate().getId();
			trx.success();
		}
		Template copy = supply(t -> t.getObject(Template.class, copyId));

		assertThat(templateTagId(copy)).as("Copied template tag ID").isNotEqualTo(templateTagId(template));
		assertThat(loadRest(copy)).as("REST restrictions of copy").containsOnly(
				Map.entry(HTML_PART, List.of(allowedA.getId())),
				Map.entry(TEXT_PART, List.of()));
	}

	@Test
	public void testDeleteAllowedConstruct() throws NodeException {
		Construct toBeDeleted = createSimpleConstruct("to_be_deleted");
		Template template = createTemplate();
		ContentNodeRESTUtils.assertResponseOK(update(template, Map.of(HTML_PART, List.of(toBeDeleted.getId()))));

		operate(t -> t.getObject(Construct.class, toBeDeleted.getId(), true).delete());

		// the restriction must still exist (now allowing no constructs at all)
		assertThat(loadRest(template)).as("REST restrictions").containsOnly(Map.entry(HTML_PART, List.of()));
	}

	@Test
	public void testDeleteTemplateTag() throws NodeException {
		Template template = createTemplate();
		ContentNodeRESTUtils.assertResponseOK(update(template, Map.of(HTML_PART, List.of(allowedA.getId()))));
		int tagId = templateTagId(template);

		operate(t -> {
			Template editable = t.getObject(Template.class, template.getId(), true);
			editable.getTemplateTags().remove(TAG_NAME);
			editable.save();
		});

		assertThat(countRows(tagId)).as("Stored rows").isEqualTo(0);
	}

	/**
	 * Count the stored restriction rows for the template tag
	 * @param templateTagId template tag ID
	 * @return number of rows
	 * @throws NodeException
	 */
	protected int countRows(int templateTagId) throws NodeException {
		Integer count = supply(() -> DBUtils.select("SELECT COUNT(*) c FROM templatetag_part_construct WHERE templatetag_id = ?",
				ps -> ps.setInt(1, templateTagId), rs -> rs.next() ? rs.getInt("c") : -1));
		return count;
	}

	/**
	 * Get the ID of the template tag {@link #TAG_NAME}
	 * @param template template
	 * @return ID
	 * @throws NodeException
	 */
	protected int templateTagId(Template template) throws NodeException {
		return supply(() -> {
			Transaction t = TransactionManager.getCurrentTransaction();
			return t.getObject(Template.class, template.getId()).getTemplateTag(TAG_NAME).getId();
		});
	}
}
