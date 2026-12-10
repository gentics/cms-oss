package com.gentics.contentnode.tests;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.perm.PermHandler.PERM_VIEW;
import static com.gentics.contentnode.tests.utils.ContentNodeRESTUtils.assertResponseOK;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.NODE_GROUP_ID;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createTemplate;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.getPartTypeId;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import org.junit.Before;
import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Test;
import org.junit.rules.RuleChain;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.ContentTag;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.Page;
import com.gentics.contentnode.object.SystemUser;
import com.gentics.contentnode.object.UserGroup;
import com.gentics.contentnode.object.parttype.ShortTextPartType;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.Permissions;
import com.gentics.contentnode.rest.model.BranchModel;
import com.gentics.contentnode.rest.model.Construct;
import com.gentics.contentnode.rest.model.Part;
import com.gentics.contentnode.rest.model.Property;
import com.gentics.contentnode.rest.model.request.LoginRequest;
import com.gentics.contentnode.rest.model.response.BranchResponse;
import com.gentics.contentnode.rest.model.response.ConstructLoadResponse;
import com.gentics.contentnode.rest.resource.impl.BranchResourceImpl;
import com.gentics.contentnode.rest.resource.impl.ConstructResourceImpl;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;
import com.gentics.contentnode.rest.resource.parameter.EmbedParameterBean;
import com.gentics.contentnode.server.OSSRunner;
import com.gentics.contentnode.server.OSSRunnerContext;
import com.gentics.contentnode.testutils.Creator;
import com.gentics.contentnode.testutils.DBTestContext;

import okhttp3.Cookie;
import okhttp3.CookieJar;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/**
 * Test cases for rendering pages in a branch with the {@link com.gentics.contentnode.servlets.AlohaPageServlet} (parameter "branch")
 */
public class AlohaPageServletBranchTest {
	private static DBTestContext testContext = new DBTestContext();

	private static OSSRunnerContext ossRunnerContext = new OSSRunnerContext();

	@ClassRule
	public static RuleChain chain = RuleChain.outerRule(testContext).around(ossRunnerContext);

	/**
	 * Admin user (member of the node group)
	 */
	private final static String ADMIN_LOGIN = "abadmin";

	/**
	 * Restricted user (member of a subgroup of the node group without permissions on single branches)
	 */
	private final static String USER_LOGIN = "abuser";

	private final static String PASSWORD = "test";

	private final static String TAG_NAME = "ctag";

	private final static String PAGE_VALUE = "page value";

	private final static String DEFAULT_STATIC = "default static";

	private final static String BRANCH_STATIC = "branch static";

	private final static String TEMPLATE_SOURCE = "[<node page.tags." + TAG_NAME + ".parts.text>|<node page.tags." + TAG_NAME + ".parts.static>]";

	private final static String DEFAULT_OUTPUT = "[" + PAGE_VALUE + "|" + DEFAULT_STATIC + "]";

	private final static String BRANCH_OUTPUT = "[" + PAGE_VALUE + "|" + BRANCH_STATIC + "]";

	private static ObjectMapper mapper = new ObjectMapper();

	private static Page page;

	private static BranchModel branch;

	private OkHttpClient client;

	private List<Cookie> storedCookies = Collections.synchronizedList(new ArrayList<>());

	@BeforeClass
	public static void setupOnce() throws Exception {
		testContext.getContext().getTransaction().commit();

		UserGroup nodeGroup = supply(t -> t.getObject(UserGroup.class, NODE_GROUP_ID));
		UserGroup subGroup = supply(() -> Creator.createUsergroup("Aloha Branch Subgroup", "", nodeGroup));
		SystemUser admin = supply(() -> Creator.createUser(ADMIN_LOGIN, PASSWORD, "Aloha Branch", "Admin", "", Arrays.asList(nodeGroup)));
		supply(() -> Creator.createUser(USER_LOGIN, PASSWORD, "Aloha Branch", "User", "", Arrays.asList(subGroup)));

		Node node = supply(() -> createNode());

		operate(() -> {
			PermHandler.setPermissions(com.gentics.contentnode.object.Construct.TYPE_CONSTRUCTS_INTEGER, Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
			PermHandler.setPermissions(Node.TYPE_NODE, node.getFolder().getId(), Arrays.asList(nodeGroup, subGroup), PermHandler.FULL_PERM);
			PermHandler.setPermissions(com.gentics.contentnode.object.Folder.TYPE_FOLDER, node.getFolder().getId(), Arrays.asList(nodeGroup, subGroup),
					PermHandler.FULL_PERM);
			// the subgroup may view branches in general, but has no permissions on single branches
			PermHandler.setPermissions(Branch.TYPE_BRANCHES, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
		});

		// construct with an editable part and a non-editable part with a default value
		int partTypeId = supply(() -> getPartTypeId(ShortTextPartType.class));
		List<Part> parts = new ArrayList<>();
		parts.add(new Part().setKeyword("text").setName("text").setTypeId(partTypeId).setEditable(true).setPartOrder(1));
		parts.add(new Part().setKeyword("static").setName("static").setTypeId(partTypeId).setEditable(false).setPartOrder(2)
				.setDefaultProperty(stringProperty(DEFAULT_STATIC)));
		Construct model = new Construct().setKeyword("alohabranchtest").setName("alohabranchtest").setParts(parts);
		ConstructLoadResponse createResponse = supply(() -> new ConstructResourceImpl().create(model, Arrays.asList(node.getId()), null));
		assertResponseOK(createResponse);
		int constructId = createResponse.getConstruct().getId();

		// page using the construct
		page = supply(() -> {
			int templateId = createTemplate(node.getFolder(), TEMPLATE_SOURCE, "Template").getId();
			return com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.create(Page.class, p -> {
				p.setFolderId(node.getFolder().getId());
				p.setTemplateId(templateId);
				p.setName("Page");
				ContentTag tag = p.getContent().addContentTag(constructId);
				tag.setName(TAG_NAME);
				tag.setEnabled(true);
				tag.getValues().getByKeyname("text").setValueText(PAGE_VALUE);
			});
		});
		operate(t -> t.getObject(Page.class, page.getId()).unlock());

		// branch (created by the admin, so that the node group gets the permissions on it), in which the default value of the non-editable part is modified
		BranchResponse branchResponse = supply(admin, () -> new BranchResourceImpl().create(new BranchModel().setName("Aloha Feature")));
		assertResponseOK(branchResponse);
		branch = branchResponse.getBranch();

		BranchParameterBean branchParam = new BranchParameterBean().setBranch(Integer.toString(branch.getId()));
		ConstructLoadResponse loadResponse = supply(admin,
				() -> new ConstructResourceImpl().load(constructId, new EmbedParameterBean(), branchParam));
		assertResponseOK(loadResponse);
		Construct branchModel = loadResponse.getConstruct();
		branchModel.getParts().stream().filter(p -> "static".equals(p.getKeyword())).findFirst().get()
				.setDefaultProperty(stringProperty(BRANCH_STATIC));
		assertResponseOK(supply(admin, () -> new ConstructResourceImpl().update(Integer.toString(constructId), branchModel, null, branchParam)));
	}

	@Before
	public void setup() throws IOException {
		client = new OkHttpClient.Builder()
			.callTimeout(Duration.ofSeconds(10))
			.connectTimeout(Duration.ofSeconds(10))
			.writeTimeout(Duration.ofSeconds(10))
			.readTimeout(Duration.ofSeconds(10))
			.cookieJar(new CookieJar() {
				@Override
				public void saveFromResponse(HttpUrl url, List<Cookie> cookies) {
					storedCookies.addAll(cookies);
				}

				@Override
				public List<Cookie> loadForRequest(HttpUrl url) {
					return storedCookies;
				}
			})
			.build();
	}

	/**
	 * Without the branch parameter, the page is rendered with the default construct
	 * @throws Exception
	 */
	@Test
	public void testWithoutBranch() throws Exception {
		login(ADMIN_LOGIN);
		Response response = render("view", null);
		assertThat(response.code()).as("Response code").isEqualTo(200);
		assertThat(response.body().string()).as("Rendered page").contains(DEFAULT_OUTPUT);
	}

	/**
	 * With the branch ID, the page is rendered with the construct modified in the branch (and the value of the page)
	 * @throws Exception
	 */
	@Test
	public void testBranchById() throws Exception {
		login(ADMIN_LOGIN);
		Response response = render("view", Integer.toString(branch.getId()));
		assertThat(response.code()).as("Response code").isEqualTo(200);
		assertThat(response.body().string()).as("Rendered page").contains(BRANCH_OUTPUT);
	}

	/**
	 * The branch can be selected by name
	 * @throws Exception
	 */
	@Test
	public void testBranchByName() throws Exception {
		login(ADMIN_LOGIN);
		Response response = render("view", branch.getName());
		assertThat(response.code()).as("Response code").isEqualTo(200);
		assertThat(response.body().string()).as("Rendered page").contains(BRANCH_OUTPUT);
	}

	/**
	 * In edit mode, the page is also rendered with the construct modified in the branch
	 * @throws Exception
	 */
	@Test
	public void testEditMode() throws Exception {
		login(ADMIN_LOGIN);
		Response response = render("edit", Integer.toString(branch.getId()));
		assertThat(response.code()).as("Response code").isEqualTo(200);
		assertThat(response.body().string()).as("Rendered page").contains(PAGE_VALUE, BRANCH_STATIC).doesNotContain(DEFAULT_STATIC);
		operate(t -> t.getObject(Page.class, page.getId()).unlock());
	}

	/**
	 * After rendering in the branch, rendering without the branch uses the default construct again
	 * @throws Exception
	 */
	@Test
	public void testNoCachePollution() throws Exception {
		login(ADMIN_LOGIN);
		assertThat(render("view", Integer.toString(branch.getId())).body().string()).as("Rendered page in branch").contains(BRANCH_OUTPUT);
		assertThat(render("view", null).body().string()).as("Rendered page without branch").contains(DEFAULT_OUTPUT);
	}

	/**
	 * An unknown branch results in 404
	 * @throws Exception
	 */
	@Test
	public void testUnknownBranch() throws Exception {
		login(ADMIN_LOGIN);
		Response response = render("view", "doesnotexist");
		assertThat(response.code()).as("Response code").isEqualTo(404);
		assertThat(response.body().string()).as("Response").doesNotContain(PAGE_VALUE);
	}

	/**
	 * Without permission to view the branch, the request fails with 403
	 * @throws Exception
	 */
	@Test
	public void testNoPermissionOnBranch() throws Exception {
		login(USER_LOGIN);
		Response withoutBranch = render("view", null);
		assertThat(withoutBranch.code()).as("Response code without branch").isEqualTo(200);
		assertThat(withoutBranch.body().string()).as("Rendered page without branch").contains(DEFAULT_OUTPUT);

		Response response = render("view", Integer.toString(branch.getId()));
		assertThat(response.code()).as("Response code").isEqualTo(403);
		assertThat(response.body().string()).as("Response").doesNotContain(PAGE_VALUE);
	}

	/**
	 * Render the page with the AlohaPageServlet
	 * @param real "view" or "edit"
	 * @param branch optional branch parameter
	 * @return response
	 * @throws IOException
	 */
	protected Response render(String real, String branch) throws IOException {
		HttpUrl.Builder urlBuilder = new HttpUrl.Builder().scheme("http").host("localhost").port(OSSRunner.getPort()).encodedPath("/alohapage")
				.addQueryParameter("real", real).addQueryParameter("realid", Integer.toString(page.getId()));
		if (branch != null) {
			urlBuilder.addQueryParameter("branch", branch);
		}
		return client.newCall(new Request.Builder().url(urlBuilder.build()).build()).execute();
	}

	/**
	 * Login as the given user (the session cookies are stored in the client)
	 * @param login login
	 * @throws IOException
	 */
	protected void login(String login) throws IOException {
		storedCookies.clear();
		LoginRequest loginRequest = new LoginRequest();
		loginRequest.setLogin(login);
		loginRequest.setPassword(PASSWORD);
		HttpUrl url = new HttpUrl.Builder().scheme("http").host("localhost").port(OSSRunner.getPort()).encodedPath("/rest/auth/login").build();
		Response response = client.newCall(new Request.Builder().url(url)
				.post(RequestBody.create(mapper.writeValueAsBytes(loginRequest), MediaType.parse("application/json"))).build()).execute();
		assertThat(response.code()).as("Login response code").isEqualTo(200);
		response.close();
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
