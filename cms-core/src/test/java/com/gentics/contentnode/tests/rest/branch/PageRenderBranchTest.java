package com.gentics.contentnode.tests.rest.branch;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.perm.PermHandler.PERM_VIEW;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createTemplate;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.getPartTypeId;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import jakarta.ws.rs.client.Entity;
import jakarta.ws.rs.client.WebTarget;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.Response.Status;

import org.junit.Before;
import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Test;
import org.junit.rules.RuleChain;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.ContentTag;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.Page;
import com.gentics.contentnode.object.UserGroup;
import com.gentics.contentnode.object.parttype.ShortTextPartType;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.Permissions;
import com.gentics.contentnode.rest.model.BranchModel;
import com.gentics.contentnode.rest.model.Construct;
import com.gentics.contentnode.rest.model.Part;
import com.gentics.contentnode.rest.model.Property;
import com.gentics.contentnode.rest.model.request.PagePreviewRequest;
import com.gentics.contentnode.rest.model.request.TemplateCreateRequest;
import com.gentics.contentnode.rest.model.response.BranchResponse;
import com.gentics.contentnode.rest.model.response.ConstructLoadResponse;
import com.gentics.contentnode.rest.model.response.PageLoadResponse;
import com.gentics.contentnode.rest.model.response.PagePreviewResponse;
import com.gentics.contentnode.rest.model.response.PageRenderResponse;
import com.gentics.contentnode.rest.model.response.TemplateLoadResponse;
import com.gentics.contentnode.tests.utils.Builder;
import com.gentics.contentnode.testutils.Creator;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.RESTAppContext;
import com.gentics.contentnode.testutils.RESTAppContext.LoggedInClient;

/**
 * Test cases for rendering pages in branches (query parameter "branch" of the page render endpoints)
 */
public class PageRenderBranchTest {
	private static DBTestContext testContext = new DBTestContext();

	private static RESTAppContext restContext = new RESTAppContext();

	@ClassRule
	public static RuleChain chain = RuleChain.outerRule(testContext).around(restContext);

	/**
	 * Prefix for the keywords of all constructs created in the tests
	 */
	private final static String PREFIX = "renderbranchtest";

	/**
	 * Admin user (member of the node group)
	 */
	private final static String ADMIN_LOGIN = "rbadmin";

	/**
	 * Restricted user (member of a subgroup of the node group)
	 */
	private final static String USER_LOGIN = "rbuser";

	private final static String PASSWORD = "test";

	/**
	 * Name of the content tag in the test page
	 */
	private final static String TAG_NAME = "ctag";

	/**
	 * Value of the editable part in the page
	 */
	private final static String PAGE_VALUE = "page value";

	/**
	 * Default value of the non-editable part in the default branch
	 */
	private final static String DEFAULT_STATIC = "default static";

	/**
	 * Default value of the non-editable part in the branch
	 */
	private final static String BRANCH_STATIC = "branch static";

	/**
	 * Template source, which renders both parts of the tag
	 */
	private final static String TEMPLATE_SOURCE = "[<node page.tags." + TAG_NAME + ".parts.text>|<node page.tags." + TAG_NAME + ".parts.static>]";

	/**
	 * Expected output in the default branch
	 */
	private final static String DEFAULT_OUTPUT = "[" + PAGE_VALUE + "|" + DEFAULT_STATIC + "]";

	/**
	 * Expected output in the branch (with modified default value of the non-editable part)
	 */
	private final static String BRANCH_OUTPUT = "[" + PAGE_VALUE + "|" + BRANCH_STATIC + "]";

	private static UserGroup nodeGroup;

	private static UserGroup subGroup;

	private static Node node;

	/**
	 * ID of the test construct
	 */
	private int constructId;

	@BeforeClass
	public static void setupOnce() throws NodeException {
		if (TransactionManager.getCurrentTransactionOrNull() != null) {
			TransactionManager.getCurrentTransaction().commit();
		}

		nodeGroup = supply(t -> t.getObject(UserGroup.class, 2));
		subGroup = supply(() -> Creator.createUsergroup("Render Branch Subgroup", "", nodeGroup));
		supply(() -> Creator.createUser(ADMIN_LOGIN, PASSWORD, "Render Branch", "Admin", "", Arrays.asList(nodeGroup)));
		supply(() -> Creator.createUser(USER_LOGIN, PASSWORD, "Render Branch", "User", "", Arrays.asList(subGroup)));

		node = supply(() -> createNode());

		operate(() -> {
			PermHandler.setPermissions(com.gentics.contentnode.object.Construct.TYPE_CONSTRUCTS_INTEGER, Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
			PermHandler.setPermissions(Node.TYPE_NODE, node.getFolder().getId(), Arrays.asList(nodeGroup, subGroup), PermHandler.FULL_PERM);
			// the subgroup may view branches in general, but has no permissions on single branches
			PermHandler.setPermissions(PermHandler.TYPE_ADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(PermHandler.TYPE_CONADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(Branch.TYPE_BRANCHES, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
		});
	}

	@Before
	public void setup() throws Exception {
		operate(t -> {
			for (Branch branch : t.getObjects(Branch.class, DBUtils.select("SELECT id FROM branch", DBUtils.IDS))) {
				branch.delete(true);
			}
			for (Page page : t.getObjects(Page.class, DBUtils.select("SELECT id FROM page", DBUtils.IDS))) {
				page.delete(true);
			}
			for (com.gentics.contentnode.object.Construct construct : t.getObjects(com.gentics.contentnode.object.Construct.class,
					DBUtils.select("SELECT id FROM construct WHERE keyword LIKE '" + PREFIX + "%'", DBUtils.IDS))) {
				construct.delete();
			}
		});

		int partTypeId = supply(() -> getPartTypeId(ShortTextPartType.class));
		List<Part> parts = new ArrayList<>();
		parts.add(new Part().setKeyword("text").setName("text").setTypeId(partTypeId).setEditable(true).setPartOrder(1));
		parts.add(new Part().setKeyword("static").setName("static").setTypeId(partTypeId).setEditable(false).setPartOrder(2)
				.setDefaultProperty(stringProperty(DEFAULT_STATIC)));
		Construct model = new Construct().setKeyword(PREFIX).setName(PREFIX).setParts(parts);

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ConstructLoadResponse response = constructTarget(client, null).queryParam("nodeId", node.getId()).request()
					.post(Entity.entity(model, MediaType.APPLICATION_JSON_TYPE), ConstructLoadResponse.class);
			client.get().assertResponse(response);
			constructId = response.getConstruct().getId();
		}
	}

	/**
	 * Test rendering a page with GET /page/render/{id}
	 * @throws Exception
	 */
	@Test
	public void testRenderById() throws Exception {
		assertRendering(TEMPLATE_SOURCE, (client, branch, page) -> renderById(client, branch, page, ""));
	}

	/**
	 * Test rendering a posted page with POST /page/render
	 * @throws Exception
	 */
	@Test
	public void testRenderPosted() throws Exception {
		assertRendering(TEMPLATE_SOURCE, (client, branch, page) -> {
			PageRenderResponse response = branchParam(pageTarget(client, "render"), branch).request()
					.post(Entity.entity(loadModel(client, page), MediaType.APPLICATION_JSON_TYPE), PageRenderResponse.class);
			client.get().assertResponse(response);
			return response.getContent();
		});
	}

	/**
	 * Test rendering the content with GET /page/render/content/{id}
	 * @throws Exception
	 */
	@Test
	public void testRenderContent() throws Exception {
		assertRendering(TEMPLATE_SOURCE, (client, branch, page) -> branchParam(pageTarget(client, "render", "content", page), branch).request()
				.get(String.class));
	}

	/**
	 * Test rendering a tag of a posted page with POST /page/renderTag/{tag}
	 * @throws Exception
	 */
	@Test
	public void testRenderTagPosted() throws Exception {
		assertRendering(TEMPLATE_SOURCE, (client, branch, page) -> {
			PageRenderResponse response = branchParam(pageTarget(client, "renderTag", TAG_NAME), branch).request()
					.post(Entity.entity(loadModel(client, page), MediaType.APPLICATION_JSON_TYPE), PageRenderResponse.class);
			client.get().assertResponse(response);
			return response.getContent();
		}, "<node " + TAG_NAME + ">");
	}

	/**
	 * Test rendering a tag of a page with GET /page/renderTag/{id}/{tag}
	 * @throws Exception
	 */
	@Test
	public void testRenderTagById() throws Exception {
		assertRendering(TEMPLATE_SOURCE, (client, branch, page) -> {
			PageRenderResponse response = branchParam(pageTarget(client, "renderTag", page, TAG_NAME), branch).request()
					.get(PageRenderResponse.class);
			client.get().assertResponse(response);
			return response.getContent();
		}, "<node " + TAG_NAME + ">");
	}

	/**
	 * Test rendering a posted page with POST /page/preview
	 * @throws Exception
	 */
	@Test
	public void testPreview() throws Exception {
		assertRendering(TEMPLATE_SOURCE, (client, branch, page) -> {
			PagePreviewResponse response = branchParam(pageTarget(client, "preview"), branch).request()
					.post(Entity.entity(new PagePreviewRequest(loadModel(client, page)), MediaType.APPLICATION_JSON_TYPE), PagePreviewResponse.class);
			client.get().assertResponse(response);
			return response.getPreview();
		});
	}

	/**
	 * Test rendering a new (not yet existing) page with POST /page/preview in a branch, when the page uses a template, which was created in the branch
	 * @throws Exception
	 */
	@Test
	public void testPreviewNewPageWithTemplateCreatedInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");
		int folderId = supply(() -> node.getFolder().getId());

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Template template = new com.gentics.contentnode.rest.model.Template();
			template.setName("Branch Template");
			template.setSource("Branch template source");
			template.setFolderId(folderId);
			Response rawResponse = branchParam(client.get().base().path("template"), branch).request()
					.post(Entity.json(new TemplateCreateRequest().setTemplate(template)));
			assertStatusOk(rawResponse, "Template creation");
			TemplateLoadResponse templateResponse = rawResponse.readEntity(TemplateLoadResponse.class);
			client.get().assertResponse(templateResponse);

			com.gentics.contentnode.rest.model.Page model = new com.gentics.contentnode.rest.model.Page();
			model.setFolderId(folderId);
			model.setTemplateId(templateResponse.getTemplate().getId());
			model.setName("New Page");

			rawResponse = branchParam(pageTarget(client, "preview"), branch).request()
					.post(Entity.entity(new PagePreviewRequest(model), MediaType.APPLICATION_JSON_TYPE));
			assertStatusOk(rawResponse, "Preview");
			PagePreviewResponse response = rawResponse.readEntity(PagePreviewResponse.class);
			client.get().assertResponse(response);
			assertThat(response.getPreview()).as("Preview").contains("Branch template source");
		}
	}

	/**
	 * Test rendering the diff between two versions of a page with GET /page/diff/versions/{id}
	 * @throws Exception
	 */
	@Test
	public void testDiffVersions() throws Exception {
		int newVersion = (int) (System.currentTimeMillis() / 1000L);
		int oldVersion = newVersion - 100;
		Page page = Builder.create(Page.class, p -> {
			p.setFolderId(node.getFolder().getId());
			p.setTemplateId(createTemplate(node.getFolder(), TEMPLATE_SOURCE, "Template").getId());
			p.setName("Page");
			addTag(p, "old value");
		}).at(oldVersion).build();
		page = Builder.update(page, p -> {
			p.getContentTag(TAG_NAME).getValues().getByKeyname("text").setValueText(PAGE_VALUE);
		}).at(newVersion).build();
		unlock(page);
		BranchModel branch = createModifiedBranch();
		int pageId = page.getId();

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			BranchFunction diff = b -> branchParam(pageTarget(client, "diff", "versions", pageId), b).queryParam("old", oldVersion)
					.queryParam("new", newVersion).queryParam("source", true).request().get(String.class);

			assertThat(diff.apply(null)).as("Diff in default branch").contains(DEFAULT_STATIC).doesNotContain(BRANCH_STATIC);
			assertThat(diff.apply(branch)).as("Diff in branch").contains(BRANCH_STATIC).doesNotContain(DEFAULT_STATIC);
		}
	}

	/**
	 * Test rendering the diff between two pages with GET /page/diff/{id}
	 * @throws Exception
	 */
	@Test
	public void testDiffWithOtherPage() throws Exception {
		Page page = createPage(TEMPLATE_SOURCE, PAGE_VALUE);
		Page otherPage = createPage(TEMPLATE_SOURCE, "other value");
		BranchModel branch = createModifiedBranch();

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			BranchFunction diff = b -> branchParam(pageTarget(client, "diff", page.getId()), b).queryParam("otherPageId", otherPage.getId())
					.queryParam("source", true).request().get(String.class);

			assertThat(diff.apply(null)).as("Diff in default branch").contains(DEFAULT_STATIC).doesNotContain(BRANCH_STATIC);
			assertThat(diff.apply(branch)).as("Diff in branch").contains(BRANCH_STATIC).doesNotContain(DEFAULT_STATIC);
		}
	}

	/**
	 * Test rendering in publish mode
	 * @throws Exception
	 */
	@Test
	public void testRenderPublishMode() throws Exception {
		assertRendering(TEMPLATE_SOURCE, (client, branch, page) -> renderById(client, branch, page, "publish"));
	}

	/**
	 * Test rendering in edit mode
	 * @throws Exception
	 */
	@Test
	public void testRenderEditMode() throws Exception {
		assertRendering(TEMPLATE_SOURCE, (client, branch, page) -> renderById(client, branch, page, "edit"), null, false);
	}

	/**
	 * Test that a part, which was deleted in the branch, is not rendered in the branch
	 * @throws Exception
	 */
	@Test
	public void testPartDeletedInBranch() throws Exception {
		Page page = createPage(TEMPLATE_SOURCE, PAGE_VALUE);
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Response response = constructTarget(client, branch, "delete", Integer.toString(constructId), "text").request()
					.post(Entity.entity("", MediaType.APPLICATION_JSON_TYPE));
			assertThat(response.getStatus()).as("Status of deleting the part in branch").isEqualTo(Status.OK.getStatusCode());
			response.close();

			assertThat(renderById(client, null, page, "")).as("Rendered in default branch").contains(DEFAULT_OUTPUT);
			assertThat(renderById(client, branch, page, "")).as("Rendered in branch").contains("[|" + DEFAULT_STATIC + "]").doesNotContain(PAGE_VALUE);
		}
	}

	/**
	 * Test that a part, which was added in the branch, is rendered in the branch, and that a renamed part can be accessed with the new keyword in the branch
	 * @throws Exception
	 */
	@Test
	public void testPartAddedAndRenamedInBranch() throws Exception {
		Page page = createPage("[<node page.tags." + TAG_NAME + ".parts.added>|<node page.tags." + TAG_NAME + ".parts.renamed>]", PAGE_VALUE);
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct model = getConstruct(client, branch);
			int partTypeId = supply(() -> getPartTypeId(ShortTextPartType.class));
			model.getParts().stream().filter(p -> "text".equals(p.getKeyword())).findFirst().get().setKeyword("renamed");
			model.getParts().add(new Part().setKeyword("added").setName("added").setTypeId(partTypeId).setEditable(false)
					.setPartOrder(3).setDefaultProperty(stringProperty("added default")));
			updateConstruct(client, branch, model);

			assertThat(renderById(client, null, page, "")).as("Rendered in default branch").contains("[|]");
			assertThat(renderById(client, branch, page, "")).as("Rendered in branch").contains("[added default|" + PAGE_VALUE + "]");
		}
	}

	/**
	 * Test that a tag, whose construct was deleted in the branch, is rendered in the branch like a tag with a missing construct
	 * @throws Exception
	 */
	@Test
	public void testConstructDeletedInBranch() throws Exception {
		Page page = createPage(TEMPLATE_SOURCE, PAGE_VALUE);
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Response response = constructTarget(client, branch, Integer.toString(constructId)).request().delete();
			assertThat(response.getStatus()).as("Status of deleting the construct in branch").isEqualTo(Status.OK.getStatusCode());
			response.close();

			assertThat(renderById(client, null, page, "")).as("Rendered in default branch").contains(DEFAULT_OUTPUT);

			// a tag with a missing construct is rendered empty (the error is logged by TagFactory.getConstruct(), the rendering itself succeeds)
			assertThat(renderById(client, branch, page, "")).as("Rendered in branch").isEqualTo("[|]");
		}
	}

	/**
	 * Test that rendering in a branch does not affect subsequent renderings in the default branch (and vice versa)
	 * @throws Exception
	 */
	@Test
	public void testNoCachePollution() throws Exception {
		Page page = createPage(TEMPLATE_SOURCE, PAGE_VALUE);
		BranchModel branch = createModifiedBranch();

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			for (int i = 0; i < 2; i++) {
				assertThat(renderById(client, null, page, "")).as("Rendered in default branch (%d)", i).contains(DEFAULT_OUTPUT);
				assertThat(renderById(client, branch, page, "")).as("Rendered in branch (%d)", i).contains(BRANCH_OUTPUT);
			}
		}
	}

	/**
	 * Test selecting the branch by name
	 * @throws Exception
	 */
	@Test
	public void testBranchByName() throws Exception {
		Page page = createPage(TEMPLATE_SOURCE, PAGE_VALUE);
		BranchModel branch = createModifiedBranch();

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			PageRenderResponse response = pageTarget(client, "render", page).queryParam("branch", branch.getName()).request().get(PageRenderResponse.class);
			client.get().assertResponse(response);
			assertThat(response.getContent()).as("Rendered in branch selected by name").contains(BRANCH_OUTPUT);
		}
	}

	/**
	 * Test rendering in an unknown branch
	 * @throws Exception
	 */
	@Test
	public void testUnknownBranch() throws Exception {
		Page page = createPage(TEMPLATE_SOURCE, PAGE_VALUE);

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Response response = pageTarget(client, "render", page).queryParam("branch", "doesnotexist").request().get();
			assertThat(response.getStatus()).as("Status of rendering in unknown branch").isEqualTo(Status.NOT_FOUND.getStatusCode());
			response.close();
		}
	}

	/**
	 * Test rendering in a branch without permission to view the branch
	 * @throws Exception
	 */
	@Test
	public void testNoPermissionOnBranch() throws Exception {
		Page page = createPage(TEMPLATE_SOURCE, PAGE_VALUE);
		BranchModel branch = createModifiedBranch();

		try (LoggedInClient client = restContext.client(USER_LOGIN, PASSWORD)) {
			Response response = pageTarget(client, "render", page).request().get();
			assertThat(response.getStatus()).as("Status of rendering in default branch").isEqualTo(Status.OK.getStatusCode());
			response.close();

			response = branchParam(pageTarget(client, "render", page), branch).request().get();
			assertThat(response.getStatus()).as("Status of rendering in branch").isEqualTo(Status.FORBIDDEN.getStatusCode());
			response.close();
		}
	}

	/**
	 * Function rendering something in the given branch (in the default branch, if the branch is null)
	 */
	@FunctionalInterface
	protected static interface BranchFunction {
		String apply(BranchModel branch) throws Exception;
	}

	/**
	 * Function rendering the page (in the default branch, if the branch is null)
	 */
	@FunctionalInterface
	protected static interface Renderer {
		String render(LoggedInClient client, BranchModel branch, Page page) throws Exception;
	}

	/**
	 * Create a page with the given template source, create a branch, in which the default value of the non-editable part is modified,
	 * and assert that the page is rendered with the original values without branch, and with the modified value in the branch
	 * @param templateSource template source
	 * @param renderer renderer
	 * @throws Exception
	 */
	protected void assertRendering(String templateSource, Renderer renderer) throws Exception {
		assertRendering(templateSource, renderer, null);
	}

	/**
	 * Variant of {@link #assertRendering(String, Renderer)}, which renders the given tag template (if not null) instead of the template source
	 * @param templateSource template source
	 * @param renderer renderer
	 * @param tagTemplate optional template of the tag (only used to describe the test case)
	 * @throws Exception
	 */
	protected void assertRendering(String templateSource, Renderer renderer, String tagTemplate) throws Exception {
		assertRendering(templateSource, renderer, tagTemplate, true);
	}

	/**
	 * Variant of {@link #assertRendering(String, Renderer, String)}
	 * @param templateSource template source
	 * @param renderer renderer
	 * @param tagTemplate optional template of the tag (if not null, the tag is rendered, which renders all parts)
	 * @param exact true to expect the exact output (including the separator), false to only check the contained values
	 * @throws Exception
	 */
	protected void assertRendering(String templateSource, Renderer renderer, String tagTemplate, boolean exact) throws Exception {
		Page page = createPage(templateSource, PAGE_VALUE);
		BranchModel branch = createModifiedBranch();

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			String defaultOutput = renderer.render(client, null, page);
			String branchOutput = renderer.render(client, branch, page);

			if (tagTemplate == null && exact) {
				assertThat(defaultOutput).as("Rendered in default branch").contains(DEFAULT_OUTPUT);
				assertThat(branchOutput).as("Rendered in branch").contains(BRANCH_OUTPUT);
			} else {
				assertThat(defaultOutput).as("Rendered in default branch").contains(PAGE_VALUE, DEFAULT_STATIC).doesNotContain(BRANCH_STATIC);
				assertThat(branchOutput).as("Rendered in branch").contains(PAGE_VALUE, BRANCH_STATIC).doesNotContain(DEFAULT_STATIC);
			}
		}
	}

	/**
	 * Create a page using the test construct (in a tag named {@link #TAG_NAME}) with a template with the given source
	 * @param templateSource template source
	 * @param value value of the editable part
	 * @return page
	 * @throws NodeException
	 */
	protected Page createPage(String templateSource, String value) throws NodeException {
		Page page = supply(() -> {
			int templateId = createTemplate(node.getFolder(), templateSource, "Template").getId();
			return com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.create(Page.class, p -> {
				p.setFolderId(node.getFolder().getId());
				p.setTemplateId(templateId);
				p.setName("Page");
				addTag(p, value);
			});
		});
		unlock(page);
		return page;
	}

	/**
	 * Unlock the page (which is locked by the system user after creation), so that the test users can render it in edit mode
	 * @param page page
	 * @throws NodeException
	 */
	protected void unlock(Page page) throws NodeException {
		operate(t -> t.getObject(Page.class, page.getId()).unlock());
	}

	/**
	 * Add the tag using the test construct to the page
	 * @param page page
	 * @param value value of the editable part
	 * @throws NodeException
	 */
	protected void addTag(Page page, String value) throws NodeException {
		ContentTag tag = page.getContent().addContentTag(constructId);
		tag.setName(TAG_NAME);
		tag.setEnabled(true);
		tag.getValues().getByKeyname("text").setValueText(value);
	}

	/**
	 * Create a branch, in which the default value of the non-editable part of the test construct is changed to {@link #BRANCH_STATIC}
	 * @return branch
	 * @throws Exception
	 */
	protected BranchModel createModifiedBranch() throws Exception {
		BranchModel branch = createBranch("Feature");
		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct model = getConstruct(client, branch);
			model.getParts().stream().filter(p -> "static".equals(p.getKeyword())).findFirst().get().setDefaultProperty(stringProperty(BRANCH_STATIC));
			updateConstruct(client, branch, model);
		}
		return branch;
	}

	/**
	 * Create a branch as admin
	 * @param name name
	 * @return branch
	 * @throws Exception
	 */
	protected static BranchModel createBranch(String name) throws Exception {
		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			BranchResponse response = client.get().base().path("branch").request()
					.post(Entity.entity(new BranchModel().setName(name), MediaType.APPLICATION_JSON_TYPE), BranchResponse.class);
			client.get().assertResponse(response);
			return response.getBranch();
		}
	}

	/**
	 * Get the test construct
	 * @param client client
	 * @param branch optional branch
	 * @return construct model
	 * @throws Exception
	 */
	protected Construct getConstruct(LoggedInClient client, BranchModel branch) throws Exception {
		ConstructLoadResponse response = constructTarget(client, branch, Integer.toString(constructId)).request().get(ConstructLoadResponse.class);
		client.get().assertResponse(response);
		return response.getConstruct();
	}

	/**
	 * Update the test construct
	 * @param client client
	 * @param branch optional branch
	 * @param model model
	 * @throws Exception
	 */
	protected void updateConstruct(LoggedInClient client, BranchModel branch, Construct model) throws Exception {
		Response rawResponse = constructTarget(client, branch, Integer.toString(constructId)).request().put(Entity.entity(model, MediaType.APPLICATION_JSON_TYPE));
		String body = rawResponse.readEntity(String.class);
		assertThat(rawResponse.getStatus()).as("Status of update (response: %s)", body).isEqualTo(Status.OK.getStatusCode());
	}

	/**
	 * Load the REST model of the page
	 * @param client client
	 * @param page page
	 * @return REST model
	 * @throws Exception
	 */
	protected com.gentics.contentnode.rest.model.Page loadModel(LoggedInClient client, Page page) throws Exception {
		PageLoadResponse response = pageTarget(client, "load", page).request().get(PageLoadResponse.class);
		client.get().assertResponse(response);
		return response.getPage();
	}

	/**
	 * Render the page with GET /page/render/{id} and return the content
	 * @param client client
	 * @param branch optional branch
	 * @param page page
	 * @param flag optional flag ("edit" or "publish")
	 * @return rendered content
	 * @throws Exception
	 */
	protected String renderById(LoggedInClient client, BranchModel branch, Page page, String flag) throws Exception {
		WebTarget target = branchParam(pageTarget(client, "render", page), branch);
		if (!flag.isEmpty()) {
			target = target.queryParam(flag, true);
		}
		PageRenderResponse response = target.request().get(PageRenderResponse.class);
		client.get().assertResponse(response);
		return response.getContent();
	}

	/**
	 * Assert that the response has status 200 (if not, the body is read and included in the failure message)
	 * @param rawResponse response
	 * @param description description of the request
	 */
	protected static void assertStatusOk(Response rawResponse, String description) {
		if (rawResponse.getStatus() != Status.OK.getStatusCode()) {
			String body = rawResponse.readEntity(String.class);
			throw new AssertionError(String.format("%s failed with status %d: %s", description, rawResponse.getStatus(), body));
		}
	}

	/**
	 * Get the target for the page resource
	 * @param client client
	 * @param path path segments (pages are replaced by their IDs)
	 * @return target
	 */
	protected static WebTarget pageTarget(LoggedInClient client, Object... path) throws Exception {
		WebTarget target = client.get().base().path("page");
		for (Object segment : path) {
			target = target.path(segment instanceof Page ? Integer.toString(((Page) segment).getId()) : segment.toString());
		}
		return target;
	}

	/**
	 * Get the target for the construct resource
	 * @param client client
	 * @param branch optional branch
	 * @param path path segments
	 * @return target
	 */
	protected static WebTarget constructTarget(LoggedInClient client, BranchModel branch, String... path) throws Exception {
		WebTarget target = client.get().base().path("construct");
		for (String segment : path) {
			target = target.path(segment);
		}
		return branchParam(target, branch);
	}

	/**
	 * Add the branch query parameter (by ID), if a branch is given
	 * @param target target
	 * @param branch optional branch
	 * @return target
	 */
	protected static WebTarget branchParam(WebTarget target, BranchModel branch) {
		return branch != null ? target.queryParam("branch", branch.getId()) : target;
	}

	/**
	 * Create a string property
	 * @param value value
	 * @return property
	 */
	protected static Property stringProperty(String value) {
		Property property = new Property();
		property.setType(Property.Type.STRING);
		property.setStringValue(value);
		return property;
	}

}
