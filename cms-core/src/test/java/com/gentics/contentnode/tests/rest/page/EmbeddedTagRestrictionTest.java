package com.gentics.contentnode.tests.rest.page;

import static com.gentics.contentnode.factory.Trx.consume;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.tests.rest.template.TemplateTagConstructRestrictionTest.HTML_PART;
import static com.gentics.contentnode.tests.rest.template.TemplateTagConstructRestrictionTest.TEXT_PART;
import static com.gentics.contentnode.tests.rest.template.TemplateTagConstructRestrictionTest.createContainerConstruct;
import static com.gentics.contentnode.tests.rest.template.TemplateTagConstructRestrictionTest.createSimpleConstruct;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.create;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.util.HashMap;
import java.util.Map;
import java.util.Set;

import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Test;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.aloha.AlohaRenderer;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.object.Construct;
import com.gentics.contentnode.object.ContentTag;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.Page;
import com.gentics.contentnode.object.Part;
import com.gentics.contentnode.object.Template;
import com.gentics.contentnode.object.TemplateTag;
import com.gentics.contentnode.object.Value;
import com.gentics.contentnode.rest.model.Property;
import com.gentics.contentnode.rest.model.Tag;
import com.gentics.contentnode.rest.model.request.PageSaveRequest;
import com.gentics.contentnode.rest.model.response.GenericResponse;
import com.gentics.contentnode.rest.model.response.Message;
import com.gentics.contentnode.rest.model.response.ResponseCode;
import com.gentics.contentnode.rest.resource.impl.PageResourceImpl;
import com.gentics.contentnode.tests.utils.ContentNodeRESTUtils;
import com.gentics.contentnode.testutils.DBTestContext;


/**
 * Test cases for the enforcement of restrictions for embedded constructs when saving pages
 */
public class EmbeddedTagRestrictionTest {
	public static final String RESTRICTED_TAG = "restricted";

	public static final String UNRESTRICTED_TAG = "free";

	@ClassRule
	public static DBTestContext testContext = new DBTestContext();

	private static Node node;

	private static Construct containerConstruct;

	private static Construct allowedConstruct;

	private static Construct forbiddenConstruct;

	private static Construct magicLinkConstruct;

	private static Template template;

	@BeforeClass
	public static void setupOnce() throws NodeException {
		testContext.getContext().getTransaction().commit();

		node = supply(() -> createNode());
		containerConstruct = createContainerConstruct("container");
		allowedConstruct = createSimpleConstruct("allowed");
		forbiddenConstruct = createSimpleConstruct("forbidden");
		magicLinkConstruct = createSimpleConstruct(AlohaRenderer.MAGICLINK_KEYWORD);

		template = supply(() -> create(Template.class, tmpl -> {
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
					allowed.put(part.getId(), Set.of(allowedConstruct.getId()));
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
	}

	/**
	 * Create a new page using the template
	 * @return page
	 * @throws NodeException
	 */
	protected Page createPage() throws NodeException {
		return supply(() -> create(Page.class, p -> {
			p.setFolderId(node.getFolder().getId());
			p.setTemplateId(template.getId());
			p.setName("Page");
		}));
	}

	/**
	 * Create a REST tag
	 * @param name tag name
	 * @param construct construct
	 * @param partKeyword keyword of the text part to set (may be null)
	 * @param text text of the part
	 * @return REST tag
	 */
	protected Tag restTag(String name, Construct construct, String partKeyword, String text) {
		Tag tag = new Tag();
		tag.setName(name);
		tag.setConstructId(construct.getId());
		tag.setType(Tag.Type.CONTENTTAG);
		tag.setActive(true);
		Map<String, Property> properties = new HashMap<>();
		if (partKeyword != null) {
			Property prop = new Property();
			prop.setType(HTML_PART.equals(partKeyword) ? Property.Type.RICHTEXT : Property.Type.STRING);
			prop.setStringValue(text);
			properties.put(partKeyword, prop);
		}
		tag.setProperties(properties);
		return tag;
	}

	/**
	 * Save the page with the given tags via REST
	 * @param page page
	 * @param tags tags
	 * @return response
	 * @throws NodeException
	 */
	protected GenericResponse save(Page page, Tag... tags) throws NodeException {
		Map<String, Tag> tagMap = new HashMap<>();
		for (Tag tag : tags) {
			tagMap.put(tag.getName(), tag);
		}
		com.gentics.contentnode.rest.model.Page restPage = new com.gentics.contentnode.rest.model.Page();
		restPage.setId(page.getId());
		restPage.setTags(tagMap);
		PageSaveRequest request = new PageSaveRequest();
		request.setPage(restPage);
		return supply(() -> new PageResourceImpl().save(page.getId().toString(), request));
	}

	/**
	 * Get the stored text of a part of a content tag
	 * @param page page
	 * @param tagName tag name
	 * @param partKeyword part keyword
	 * @return text (null if tag does not exist)
	 * @throws NodeException
	 */
	protected String storedText(Page page, String tagName, String partKeyword) throws NodeException {
		return supply(t -> {
			ContentTag tag = t.getObject(Page.class, page.getId()).getContentTag(tagName);
			if (tag == null) {
				return null;
			}
			Value value = tag.getValues().getByKeyname(partKeyword);
			return value != null ? value.getValueText() : null;
		});
	}

	/**
	 * Assert that the response rejects the not allowed embedded tag. Like the other validation errors of saving a page,
	 * the rejection must be a response (not an exception, which would be mapped to an HTTP error status),
	 * so that clients like the Aloha Editor get the message (response message and messages) and can show it.
	 * @param response response
	 * @param embeddedName name of the embedded tag
	 * @param construct construct of the embedded tag
	 * @param partKeyword keyword of the restricted part
	 * @throws NodeException
	 */
	protected void assertNotAllowed(GenericResponse response, String embeddedName, Construct construct, String partKeyword) throws NodeException {
		assertThat(response).as("Response").isNotNull();
		assertThat(response.getResponseInfo().getResponseCode()).as("Response code").isEqualTo(ResponseCode.INVALIDDATA);
		String expected = supply(t -> I18NHelper.get("page.embeddedtag.notallowed", embeddedName, t.getObject(construct).getName().toString(),
				partKeyword, RESTRICTED_TAG));
		assertThat(response.getResponseInfo().getResponseMessage()).as("Response message").isEqualTo(expected);
		assertThat(response.getMessages()).as("Messages").extracting(Message::getType, Message::getMessage)
				.containsExactly(tuple(Message.Type.CRITICAL, expected));
	}

	@Test
	public void testAllowedConstruct() throws NodeException {
		Page page = createPage();

		GenericResponse response = save(page, restTag(RESTRICTED_TAG, containerConstruct, HTML_PART, "<node emb1>"),
				restTag("emb1", allowedConstruct, HTML_PART, "embedded"));

		ContentNodeRESTUtils.assertResponseOK(response);
		assertThat(storedText(page, RESTRICTED_TAG, HTML_PART)).as("Stored text").isEqualTo("<node emb1>");
		assertThat(storedText(page, "emb1", HTML_PART)).as("Stored embedded text").isEqualTo("embedded");
	}

	@Test
	public void testForbiddenConstruct() throws NodeException {
		Page page = createPage();

		GenericResponse response = save(page,
				restTag(RESTRICTED_TAG, containerConstruct, HTML_PART, "before <node emb2> after"), restTag("emb2", forbiddenConstruct, HTML_PART, "x"));

		assertNotAllowed(response, "emb2", forbiddenConstruct, HTML_PART);
		assertThat(storedText(page, RESTRICTED_TAG, HTML_PART)).as("Stored text").isNullOrEmpty();
		assertThat(storedText(page, "emb2", HTML_PART)).as("Embedded tag").isNull();
	}

	@Test
	public void testEmptyWhitelist() throws NodeException {
		Page page = createPage();

		GenericResponse response = save(page,
				restTag(RESTRICTED_TAG, containerConstruct, TEXT_PART, "<node emb3>"), restTag("emb3", allowedConstruct, HTML_PART, "x"));

		assertNotAllowed(response, "emb3", allowedConstruct, TEXT_PART);
		assertThat(storedText(page, RESTRICTED_TAG, TEXT_PART)).as("Stored text").isNullOrEmpty();
	}

	@Test
	public void testUnrestrictedTag() throws NodeException {
		Page page = createPage();

		GenericResponse response = save(page, restTag(UNRESTRICTED_TAG, containerConstruct, TEXT_PART, "<node emb4>"),
				restTag("emb4", forbiddenConstruct, HTML_PART, "x"));

		ContentNodeRESTUtils.assertResponseOK(response);
		assertThat(storedText(page, UNRESTRICTED_TAG, TEXT_PART)).as("Stored text").isEqualTo("<node emb4>");
	}

	@Test
	public void testMagicLinkAlwaysAllowed() throws NodeException {
		Page page = createPage();

		GenericResponse response = save(page, restTag(RESTRICTED_TAG, containerConstruct, TEXT_PART, "see <node link1>"),
				restTag("link1", magicLinkConstruct, HTML_PART, "link"));

		ContentNodeRESTUtils.assertResponseOK(response);
		assertThat(storedText(page, RESTRICTED_TAG, TEXT_PART)).as("Stored text").isEqualTo("see <node link1>");
	}

	@Test
	public void testNestedTagsNotChecked() throws NodeException {
		Page page = createPage();

		GenericResponse response = save(page, restTag(RESTRICTED_TAG, containerConstruct, HTML_PART, "<node emb5>"),
				restTag("emb5", allowedConstruct, HTML_PART, "<node inner5>"), restTag("inner5", forbiddenConstruct, HTML_PART, "x"));

		ContentNodeRESTUtils.assertResponseOK(response);
		assertThat(storedText(page, "emb5", HTML_PART)).as("Stored text of embedded tag").isEqualTo("<node inner5>");
	}

	@Test
	public void testExistingViolationNotPosted() throws NodeException {
		Page page = createPage();
		// create a violation directly (not via REST)
		consume(p -> {
			Page editable = TransactionManager.getCurrentTransaction().getObject(Page.class, p.getId(), true);
			ContentTag forbiddenTag = editable.getContent().addContentTag(forbiddenConstruct.getId());
			editable.getContentTag(RESTRICTED_TAG).getValues().getByKeyname(HTML_PART).setValueText("<node " + forbiddenTag.getName() + ">");
			editable.save();
			editable.unlock();
		}, page);

		GenericResponse response = save(page, restTag(UNRESTRICTED_TAG, containerConstruct, TEXT_PART, "changed"));

		ContentNodeRESTUtils.assertResponseOK(response);
		assertThat(storedText(page, UNRESTRICTED_TAG, TEXT_PART)).as("Stored text").isEqualTo("changed");
	}
}
