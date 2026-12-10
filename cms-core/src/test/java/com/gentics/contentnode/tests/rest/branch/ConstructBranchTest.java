package com.gentics.contentnode.tests.rest.branch;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.perm.PermHandler.PERM_VIEW;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.create;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createConstruct;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createTemplate;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.getPartTypeId;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.stream.Collectors;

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
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.Page;
import com.gentics.contentnode.object.Template;
import com.gentics.contentnode.object.UserGroup;
import com.gentics.contentnode.object.parttype.ShortTextPartType;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.Permissions;
import com.gentics.contentnode.rest.model.BranchModel;
import com.gentics.contentnode.rest.model.Construct;
import com.gentics.contentnode.rest.model.Part;
import com.gentics.contentnode.rest.model.request.BulkLinkUpdateRequest;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Conflict;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Reason;
import com.gentics.contentnode.rest.model.response.BranchResponse;
import com.gentics.contentnode.rest.model.response.ConstructLoadResponse;
import com.gentics.contentnode.rest.model.response.GenericResponse;
import com.gentics.contentnode.rest.model.response.NodeList;
import com.gentics.contentnode.rest.model.response.PagedConstructListResponse;
import com.gentics.contentnode.testutils.Creator;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.RESTAppContext;
import com.gentics.contentnode.testutils.RESTAppContext.LoggedInClient;

/**
 * Test cases for handling constructs in branches (query parameter <code>branch</code> of the /construct endpoints and merging of branches)
 */
public class ConstructBranchTest {
	private static DBTestContext testContext = new DBTestContext();

	private static RESTAppContext restContext = new RESTAppContext();

	@ClassRule
	public static RuleChain chain = RuleChain.outerRule(testContext).around(restContext);

	/**
	 * Prefix for the keywords of all constructs created in the tests
	 */
	private final static String PREFIX = "branchtest";

	/**
	 * Admin user (member of the node group)
	 */
	private final static String ADMIN_LOGIN = "cbadmin";

	/**
	 * Restricted user (member of a subgroup of the node group)
	 */
	private final static String USER_LOGIN = "cbuser";

	private final static String PASSWORD = "test";

	private static UserGroup nodeGroup;

	private static UserGroup subGroup;

	private static Node node;

	private static Node node2;

	private static Template template;

	@BeforeClass
	public static void setupOnce() throws NodeException {
		if (TransactionManager.getCurrentTransactionOrNull() != null) {
			TransactionManager.getCurrentTransaction().commit();
		}

		nodeGroup = supply(t -> t.getObject(UserGroup.class, 2));
		subGroup = supply(() -> Creator.createUsergroup("Construct Branch Subgroup", "", nodeGroup));
		supply(() -> Creator.createUser(ADMIN_LOGIN, PASSWORD, "Construct Branch", "Admin", "", Arrays.asList(nodeGroup)));
		supply(() -> Creator.createUser(USER_LOGIN, PASSWORD, "Construct Branch", "User", "", Arrays.asList(subGroup)));

		node = supply(() -> createNode());
		node2 = supply(() -> createNode());
		template = supply(() -> createTemplate(node.getFolder(), "Template"));

		// the node group may view and modify constructs in general and in the node
		operate(() -> {
			PermHandler.setPermissions(com.gentics.contentnode.object.Construct.TYPE_CONSTRUCTS_INTEGER, Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
			PermHandler.setPermissions(Node.TYPE_NODE, node.getFolder().getId(), Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
			PermHandler.setPermissions(Node.TYPE_NODE, node2.getFolder().getId(), Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
		});
	}

	@Before
	public void setup() throws NodeException {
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

		// the subgroup has access to the admin parts and may view branches in general, but has no permissions on single branches
		operate(() -> {
			PermHandler.setPermissions(PermHandler.TYPE_ADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(PermHandler.TYPE_CONADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(Branch.TYPE_BRANCHES, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			// permissions on constructs are only set by single tests
			PermHandler.setPermissions(com.gentics.contentnode.object.Construct.TYPE_CONSTRUCTS_INTEGER, Arrays.asList(subGroup), PermHandler.EMPTY_PERM);
		});
	}

	/**
	 * Test that a construct created in a branch is only visible in the branch
	 * @throws Exception
	 */
	@Test
	public void testCreateInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct created = createViaRest(client, branch, PREFIX + "_new");
			assertThat(created.getKeyword()).as("Keyword of created construct").isEqualTo(PREFIX + "_new");

			assertThat(listKeywords(client, null)).as("Constructs in default branch").doesNotContain(PREFIX + "_new");
			assertThat(listKeywords(client, branch)).as("Constructs in branch").contains(PREFIX + "_new");

			assertThat(status(client, null, created.getId())).as("Status of get in default branch").isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(status(client, branch, created.getId())).as("Status of get in branch").isEqualTo(Status.OK.getStatusCode());
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch").isEqualTo(1);
	}

	/**
	 * Test that the branch can be selected by local ID, global ID and name, and that an unknown branch is rejected
	 * @throws Exception
	 */
	@Test
	public void testSelectBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct created = createViaRest(client, branch, PREFIX + "_select");

			for (String selector : Arrays.asList(Integer.toString(branch.getId()), branch.getGlobalId(), branch.getName())) {
				PagedConstructListResponse response = target(client, null).queryParam("branch", selector).request().get(PagedConstructListResponse.class);
				client.get().assertResponse(response);
				assertThat(response.getItems()).as("Constructs in branch selected by '%s'", selector).extracting(Construct::getKeyword)
						.contains(PREFIX + "_select");

				Response getResponse = target(client, null, Integer.toString(created.getId())).queryParam("branch", selector).request().get();
				assertThat(getResponse.getStatus()).as("Status of get in branch selected by '%s'", selector).isEqualTo(Status.OK.getStatusCode());
				getResponse.close();
			}

			Response unknown = target(client, null).queryParam("branch", "Unknown branch").request().get();
			assertThat(unknown.getStatus()).as("Status of list in unknown branch").isEqualTo(Status.NOT_FOUND.getStatusCode());
			unknown.close();
		}
	}

	/**
	 * Test that updating a construct in a branch copies it into the branch (copy-on-write), leaves the default branch unchanged,
	 * and that further updates modify the same copy
	 * @throws Exception
	 */
	@Test
	public void testUpdateInBranch() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_mod");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct original = get(client, null, origId);
			int origPartId = original.getParts().get(0).getId();

			// update with the model loaded from the default branch (references the parts of the original)
			Construct model = get(client, branch, origId);
			model.setLiveEditorTagName("span");
			model.getParts().get(0).setExternalEditorUrl("https://branch.example/part");
			Construct copy = update(client, branch, Integer.toString(origId), model);

			assertThat(copy.getId()).as("ID of the copy").isNotEqualTo(origId);
			assertThat(copy.getKeyword()).as("Keyword of the copy").isEqualTo(PREFIX + "_mod");
			assertThat(copy.getNameI18n()).as("Names of the copy").isEqualTo(original.getNameI18n());
			assertThat(copy.getLiveEditorTagName()).as("Live editor tag name of the copy").isEqualTo("span");
			assertThat(copy.getParts()).as("Parts of the copy").hasSize(1);
			assertThat(copy.getParts().get(0).getId()).as("Part ID of the copy").isNotEqualTo(origPartId);
			assertThat(copy.getParts().get(0).getExternalEditorUrl()).as("Part external editor URL of the copy").isEqualTo("https://branch.example/part");

			// the default branch is unchanged
			Construct unchanged = get(client, null, origId);
			assertThat(unchanged.getLiveEditorTagName()).as("Live editor tag name in default branch").isEqualTo(original.getLiveEditorTagName());
			assertThat(unchanged.getParts()).as("Parts in default branch").hasSize(1);
			assertThat(unchanged.getParts().get(0).getId()).as("Part ID in default branch").isEqualTo(origPartId);
			assertThat(unchanged.getParts().get(0).getExternalEditorUrl()).as("Part external editor URL in default branch")
					.isEqualTo(original.getParts().get(0).getExternalEditorUrl());

			// the copy is not visible in the default branch, the original ID resolves to the copy in the branch
			assertThat(status(client, null, copy.getId())).as("Status of get copy in default branch").isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(get(client, branch, origId).getId()).as("ID resolved in branch").isEqualTo(copy.getId());

			// the construct is listed exactly once in both branches
			assertThat(listKeywords(client, null)).as("Constructs in default branch").containsOnlyOnce(PREFIX + "_mod");
			assertThat(listKeywords(client, branch)).as("Constructs in branch").containsOnlyOnce(PREFIX + "_mod");

			// a second update modifies the same copy
			copy.setLiveEditorTagName("div");
			Construct updatedCopy = update(client, branch, Integer.toString(copy.getId()), copy);
			assertThat(updatedCopy.getId()).as("ID after second update").isEqualTo(copy.getId());
			assertThat(updatedCopy.getLiveEditorTagName()).as("Live editor tag name after second update").isEqualTo("div");
			assertThat(updatedCopy.getParts()).as("Parts after second update").hasSize(1);
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch").isEqualTo(1);
	}

	/**
	 * Test that a partial update (only the changed attributes) in a branch works and keeps the other attributes and the parts
	 * @throws Exception
	 */
	@Test
	public void testPartialUpdateInBranch() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_partial");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct original = get(client, null, origId);

			Construct copy = update(client, branch, Integer.toString(origId), new Construct().setLiveEditorTagName("span"));
			assertThat(copy.getLiveEditorTagName()).as("Live editor tag name of the copy").isEqualTo("span");
			assertThat(copy.getKeyword()).as("Keyword of the copy").isEqualTo(original.getKeyword());
			assertThat(copy.getNameI18n()).as("Names of the copy").isEqualTo(original.getNameI18n());
			assertThat(copy.getParts()).as("Parts of the copy").hasSize(1);
			assertThat(copy.getParts().get(0).getKeyword()).as("Part keyword of the copy").isEqualTo(original.getParts().get(0).getKeyword());

			assertThat(get(client, null, origId).getLiveEditorTagName()).as("Live editor tag name in default branch")
					.isEqualTo(original.getLiveEditorTagName());
		}
	}

	/**
	 * Test that linking and unlinking constructs to/from nodes in a branch only changes the node assignment in the branch
	 * @throws Exception
	 */
	@Test
	public void testNodeAssignmentInBranch() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_link");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			changeLink(client, branch, "link", node2, origId);
			assertThat(nodeIds(client, branch, origId)).as("Nodes in branch after link").containsExactlyInAnyOrder(node.getId(), node2.getId());
			assertThat(nodeIds(client, null, origId)).as("Nodes in default branch after link").containsExactly(node.getId());

			assertThat(listKeywords(client, branch, node2)).as("Constructs of node2 in branch").contains(PREFIX + "_link");
			assertThat(listKeywords(client, null, node2)).as("Constructs of node2 in default branch").doesNotContain(PREFIX + "_link");

			changeLink(client, branch, "unlink", node, origId);
			assertThat(nodeIds(client, branch, origId)).as("Nodes in branch after unlink").containsExactly(node2.getId());
			assertThat(nodeIds(client, null, origId)).as("Nodes in default branch after unlink").containsExactly(node.getId());
			assertThat(listKeywords(client, branch, node)).as("Constructs of node in branch").doesNotContain(PREFIX + "_link");
			assertThat(listKeywords(client, null, node)).as("Constructs of node in default branch").contains(PREFIX + "_link");
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch").isEqualTo(1);
	}

	/**
	 * Test that deleting a part (addressed by the ID of the part of the original construct) in a branch only deletes it in the branch
	 * @throws Exception
	 */
	@Test
	public void testDeletePartInBranch() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_part");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			int origPartId = get(client, null, origId).getParts().get(0).getId();

			Response response = target(client, branch, "delete", Integer.toString(origId), Integer.toString(origPartId)).request()
					.post(Entity.entity("", MediaType.APPLICATION_JSON_TYPE));
			assertThat(response.getStatus()).as("Status of deleting the part in branch").isEqualTo(Status.OK.getStatusCode());
			response.close();

			assertThat(get(client, branch, origId).getParts()).as("Parts in branch").isEmpty();
			Construct unchanged = get(client, null, origId);
			assertThat(unchanged.getParts()).as("Parts in default branch").hasSize(1);
			assertThat(unchanged.getParts().get(0).getId()).as("Part ID in default branch").isEqualTo(origPartId);
		}
	}

	/**
	 * Test that deleting a construct in a branch hides it in the branch, but not in the default branch
	 * @throws Exception
	 */
	@Test
	public void testDeleteInBranch() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_del");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Response response = target(client, branch, Integer.toString(origId)).request().delete();
			assertThat(response.getStatus()).as("Status of delete in branch").isEqualTo(Status.OK.getStatusCode());
			response.close();

			assertThat(status(client, branch, origId)).as("Status of get in branch").isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(status(client, null, origId)).as("Status of get in default branch").isEqualTo(Status.OK.getStatusCode());
			assertThat(listKeywords(client, branch)).as("Constructs in branch").doesNotContain(PREFIX + "_del");
			assertThat(listKeywords(client, null)).as("Constructs in default branch").contains(PREFIX + "_del");
		}
	}

	/**
	 * Test that deleting a branch removes all modifications of constructs made in the branch
	 * @throws Exception
	 */
	@Test
	public void testDeleteBranch() throws Exception {
		int modId = createDefaultConstruct(PREFIX + "_mod");
		int delId = createDefaultConstruct(PREFIX + "_del");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct model = get(client, branch, modId);
			model.setLiveEditorTagName("span");
			update(client, branch, Integer.toString(modId), model);
			target(client, branch, Integer.toString(delId)).request().delete().close();
			createViaRest(client, branch, PREFIX + "_new");
			assertThat(countBranchRows(branch)).as("Number of constructs in branch before deleting the branch").isEqualTo(3);

			Response response = client.get().base().path("branch").path(Integer.toString(branch.getId())).request().delete();
			assertThat(response.getStatus()).as("Status of deleting the branch").isEqualTo(Status.NO_CONTENT.getStatusCode());

			assertThat(countBranchRows(branch)).as("Number of constructs in branch after deleting the branch").isEqualTo(0);
			assertThat(get(client, null, modId).getLiveEditorTagName()).as("Live editor tag name in default branch").isNotEqualTo("span");
			assertThat(status(client, null, delId)).as("Status of get deleted in default branch").isEqualTo(Status.OK.getStatusCode());
			assertThat(listKeywords(client, null)).as("Constructs in default branch").containsExactlyInAnyOrder(PREFIX + "_mod", PREFIX + "_del");
		}
	}

	/**
	 * Test merging a branch with a created, a modified and a deleted construct
	 * @throws Exception
	 */
	@Test
	public void testMerge() throws Exception {
		int modId = createDefaultConstruct(PREFIX + "_mod");
		int delId = createDefaultConstruct(PREFIX + "_del");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			int origPartId = get(client, null, modId).getParts().get(0).getId();

			Construct model = get(client, branch, modId);
			model.setLiveEditorTagName("span");
			model.getParts().get(0).setExternalEditorUrl("https://branch.example/part");
			update(client, branch, Integer.toString(modId), model);
			target(client, branch, Integer.toString(delId)).request().delete().close();
			Construct created = createViaRest(client, branch, PREFIX + "_new");

			BranchMergeResponse mergeResponse = merge(client, branch).readEntity(BranchMergeResponse.class);
			client.get().assertResponse(mergeResponse);
			assertThat(mergeResponse.getConflicts()).as("Merge conflicts").isEmpty();

			// the modified construct keeps its ID and the ID of its part
			Construct merged = get(client, null, modId);
			assertThat(merged.getLiveEditorTagName()).as("Live editor tag name after merge").isEqualTo("span");
			assertThat(merged.getParts()).as("Parts after merge").hasSize(1);
			assertThat(merged.getParts().get(0).getId()).as("Part ID after merge").isEqualTo(origPartId);
			assertThat(merged.getParts().get(0).getExternalEditorUrl()).as("Part external editor URL after merge").isEqualTo("https://branch.example/part");

			// the deleted construct is gone, the created construct exists in the default branch (with its ID)
			assertThat(status(client, null, delId)).as("Status of get deleted after merge").isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(get(client, null, created.getId()).getKeyword()).as("Keyword of created construct after merge").isEqualTo(PREFIX + "_new");
			assertThat(listKeywords(client, null)).as("Constructs in default branch after merge").containsExactlyInAnyOrder(PREFIX + "_mod",
					PREFIX + "_new");

			// the branch is empty, but still exists
			assertThat(countBranchRows(branch)).as("Number of constructs in branch after merge").isEqualTo(0);
			BranchResponse branchResponse = client.get().base().path("branch").path(Integer.toString(branch.getId())).request().get(BranchResponse.class);
			client.get().assertResponse(branchResponse);
		}
	}

	/**
	 * Test that merging is rejected as a whole, if a construct was modified in the default branch after it was modified in the branch
	 * @throws Exception
	 */
	@Test
	public void testMergeConflictModified() throws Exception {
		int modId = createDefaultConstruct(PREFIX + "_mod");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct model = get(client, branch, modId);
			model.setLiveEditorTagName("span");
			update(client, branch, Integer.toString(modId), model);
			createViaRest(client, branch, PREFIX + "_new");

			// modify in the default branch
			Construct defaultModel = get(client, null, modId);
			defaultModel.setLiveEditorTagName("div");
			update(client, null, Integer.toString(modId), defaultModel);

			Response response = merge(client, branch);
			assertThat(response.getStatus()).as("Status of merge").isEqualTo(Status.CONFLICT.getStatusCode());
			List<Conflict> conflicts = response.readEntity(BranchMergeResponse.class).getConflicts();
			assertThat(conflicts).as("Merge conflicts").hasSize(1);
			assertConflict(conflicts.get(0), modId, PREFIX + "_mod", Reason.modified);

			// nothing was merged
			assertThat(get(client, null, modId).getLiveEditorTagName()).as("Live editor tag name in default branch").isEqualTo("div");
			assertThat(listKeywords(client, null)).as("Constructs in default branch").doesNotContain(PREFIX + "_new");
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch").isEqualTo(2);
	}

	/**
	 * Test that merging is rejected, if a construct created in the branch has a keyword, which was used in the default branch in the meantime
	 * @throws Exception
	 */
	@Test
	public void testMergeConflictDuplicateKeyword() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct created = createViaRest(client, branch, PREFIX + "_dup");

			// constructs in branches do not influence the keywords in the default branch
			int defaultId = createDefaultConstruct(PREFIX + "_dup");
			assertThat(get(client, null, defaultId).getKeyword()).as("Keyword in default branch").isEqualTo(PREFIX + "_dup");

			Response response = merge(client, branch);
			assertThat(response.getStatus()).as("Status of merge").isEqualTo(Status.CONFLICT.getStatusCode());
			List<Conflict> conflicts = response.readEntity(BranchMergeResponse.class).getConflicts();
			assertThat(conflicts).as("Merge conflicts").hasSize(1);
			assertConflict(conflicts.get(0), created.getId(), PREFIX + "_dup", Reason.duplicate);

			assertThat(status(client, null, created.getId())).as("Status of get created in default branch").isEqualTo(Status.NOT_FOUND.getStatusCode());
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch").isEqualTo(1);
	}

	/**
	 * Test that merging is rejected, if a construct deleted in the branch is still used in the default branch
	 * @throws Exception
	 */
	@Test
	public void testMergeConflictInUse() throws Exception {
		int usedId = createDefaultConstruct(PREFIX + "_used");
		supply(() -> create(Page.class, p -> {
			p.setFolderId(node.getFolder().getId());
			p.setTemplateId(template.getId());
			p.setName("Page");
			p.getContent().addContentTag(usedId);
		}));
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Response response = target(client, branch, Integer.toString(usedId)).request().delete();
			assertThat(response.getStatus()).as("Status of delete in branch").isEqualTo(Status.OK.getStatusCode());
			response.close();

			response = merge(client, branch);
			assertThat(response.getStatus()).as("Status of merge").isEqualTo(Status.CONFLICT.getStatusCode());
			List<Conflict> conflicts = response.readEntity(BranchMergeResponse.class).getConflicts();
			assertThat(conflicts).as("Merge conflicts").hasSize(1);
			assertConflict(conflicts.get(0), usedId, PREFIX + "_used", Reason.inuse);

			assertThat(status(client, null, usedId)).as("Status of get in default branch").isEqualTo(Status.OK.getStatusCode());
		}
	}

	/**
	 * Test that resetting a modified construct (addressed by the ID of the copy) removes the copy, so that the original is visible in the branch again
	 * @throws Exception
	 */
	@Test
	public void testResetModified() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_reset");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct original = get(client, null, origId);
			Construct copy = update(client, branch, Integer.toString(origId), new Construct().setLiveEditorTagName("span"));
			assertThat(countBranchRows(branch)).as("Number of constructs in branch before reset").isEqualTo(1);

			assertThat(reset(client, branch, copy.getId())).as("Status of reset").isEqualTo(Status.OK.getStatusCode());

			Construct inBranch = get(client, branch, origId);
			assertThat(inBranch.getId()).as("ID in branch after reset").isEqualTo(origId);
			assertThat(inBranch.getLiveEditorTagName()).as("Live editor tag name in branch after reset").isEqualTo(original.getLiveEditorTagName());
			assertThat(inBranch.getParts()).as("Parts in branch after reset").extracting(com.gentics.contentnode.rest.model.Part::getId)
					.containsExactly(original.getParts().get(0).getId());
			assertThat(status(client, branch, copy.getId())).as("Status of get copy in branch after reset").isEqualTo(Status.NOT_FOUND.getStatusCode());
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch after reset").isEqualTo(0);
	}

	/**
	 * Test that resetting a construct deleted in the branch (addressed by the ID of the original) makes it visible in the branch again
	 * @throws Exception
	 */
	@Test
	public void testResetDeleted() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_reset");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Response response = target(client, branch, Integer.toString(origId)).request().delete();
			assertThat(response.getStatus()).as("Status of delete in branch").isEqualTo(Status.OK.getStatusCode());
			response.close();
			assertThat(status(client, branch, origId)).as("Status of get in branch before reset").isEqualTo(Status.NOT_FOUND.getStatusCode());

			assertThat(reset(client, branch, origId)).as("Status of reset").isEqualTo(Status.OK.getStatusCode());

			assertThat(get(client, branch, origId).getId()).as("ID in branch after reset").isEqualTo(origId);
			assertThat(listKeywords(client, branch)).as("Constructs in branch after reset").containsOnlyOnce(PREFIX + "_reset");
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch after reset").isEqualTo(0);
	}

	/**
	 * Test that resetting a construct created in the branch deletes it
	 * @throws Exception
	 */
	@Test
	public void testResetCreated() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct created = createViaRest(client, branch, PREFIX + "_new");

			assertThat(reset(client, branch, created.getId())).as("Status of reset").isEqualTo(Status.OK.getStatusCode());

			assertThat(status(client, branch, created.getId())).as("Status of get in branch after reset").isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(listKeywords(client, branch)).as("Constructs in branch after reset").doesNotContain(PREFIX + "_new");
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch after reset").isEqualTo(0);
	}

	/**
	 * Test that resetting a construct created in the branch fails, when the construct is used
	 * @throws Exception
	 */
	@Test
	public void testResetCreatedUsed() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct created = createViaRest(client, branch, PREFIX + "_new");
			supply(() -> create(Page.class, p -> {
				p.setFolderId(node.getFolder().getId());
				p.setTemplateId(template.getId());
				p.setName("Page");
				p.getContent().addContentTag(created.getId());
			}));

			assertThat(reset(client, branch, created.getId())).as("Status of reset").isEqualTo(Status.CONFLICT.getStatusCode());

			assertThat(status(client, branch, created.getId())).as("Status of get in branch after failed reset").isEqualTo(Status.OK.getStatusCode());
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch after failed reset").isEqualTo(1);
	}

	/**
	 * Test that resetting a construct, which was not modified in the branch, does not change anything
	 * @throws Exception
	 */
	@Test
	public void testResetUnmodified() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_reset");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			assertThat(reset(client, branch, origId)).as("Status of reset").isEqualTo(Status.OK.getStatusCode());
			assertThat(get(client, branch, origId).getId()).as("ID in branch after reset").isEqualTo(origId);
			assertThat(get(client, null, origId).getId()).as("ID in default branch after reset").isEqualTo(origId);
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch after reset").isEqualTo(0);
	}

	/**
	 * Test that resetting requires a branch and fails for unknown constructs
	 * @throws Exception
	 */
	@Test
	public void testResetInvalid() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_reset");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			assertThat(reset(client, null, origId)).as("Status of reset without branch").isEqualTo(Status.BAD_REQUEST.getStatusCode());
			assertThat(reset(client, branch, 4711_0000)).as("Status of reset of unknown construct").isEqualTo(Status.NOT_FOUND.getStatusCode());
		}
	}

	/**
	 * Test that resetting a construct, which was modified in the branch and deleted in the default branch afterwards (merge conflict "deleted"),
	 * removes the copy from the branch
	 * @throws Exception
	 */
	@Test
	public void testResetAfterOriginDeleted() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_reset");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct copy = update(client, branch, Integer.toString(origId), new Construct().setLiveEditorTagName("span"));

			Response response = target(client, null, Integer.toString(origId)).request().delete();
			assertThat(response.getStatus()).as("Status of delete in default branch").isEqualTo(Status.OK.getStatusCode());
			response.close();

			assertThat(reset(client, branch, copy.getId())).as("Status of reset").isEqualTo(Status.OK.getStatusCode());
			assertThat(status(client, branch, copy.getId())).as("Status of get copy in branch after reset").isEqualTo(Status.NOT_FOUND.getStatusCode());
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch after reset").isEqualTo(0);
	}

	/**
	 * Test that resetting a construct, which was deleted in the default branch after it was modified in the branch, also works with the ID of the deleted
	 * original (which is reported in the merge conflict)
	 * @throws Exception
	 */
	@Test
	public void testResetAfterOriginDeletedByOriginId() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_reset");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			update(client, branch, Integer.toString(origId), new Construct().setLiveEditorTagName("span"));
			deleteInDefault(client, origId);

			assertThat(reset(client, branch, origId)).as("Status of reset").isEqualTo(Status.OK.getStatusCode());
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch after reset").isEqualTo(0);
	}

	/**
	 * Test that keeping a construct, which was modified in the default branch after it was copied into the branch, resolves the merge conflict
	 * and the merge applies the version of the branch (keeping the IDs of the original and its part)
	 * @throws Exception
	 */
	@Test
	public void testKeepModified() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_keep");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			int origPartId = get(client, null, origId).getParts().get(0).getId();
			Construct copy = update(client, branch, Integer.toString(origId), new Construct().setLiveEditorTagName("span"));
			update(client, null, Integer.toString(origId), new Construct().setLiveEditorTagName("b"));

			assertMergeConflict(client, branch, origId, PREFIX + "_keep", Reason.modified);

			Construct kept = keep(client, branch, origId);
			assertThat(kept.getId()).as("ID of the kept construct").isEqualTo(copy.getId());
			assertThat(kept.getLiveEditorTagName()).as("Live editor tag name of the kept construct").isEqualTo("span");

			Response response = merge(client, branch);
			assertThat(response.getStatus()).as("Status of merge").isEqualTo(Status.OK.getStatusCode());
			response.close();

			Construct merged = get(client, null, origId);
			assertThat(merged.getLiveEditorTagName()).as("Live editor tag name after merge").isEqualTo("span");
			assertThat(merged.getParts()).as("Parts after merge").extracting(com.gentics.contentnode.rest.model.Part::getId).containsExactly(origPartId);
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch after merge").isEqualTo(0);
	}

	/**
	 * Test that modifying the construct in the default branch again after keeping it, causes a new merge conflict
	 * @throws Exception
	 */
	@Test
	public void testKeepModifiedAgain() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_keep");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			update(client, branch, Integer.toString(origId), new Construct().setLiveEditorTagName("span"));
			update(client, null, Integer.toString(origId), new Construct().setLiveEditorTagName("b"));
			keep(client, branch, origId);
			update(client, null, Integer.toString(origId), new Construct().setLiveEditorTagName("i"));

			assertMergeConflict(client, branch, origId, PREFIX + "_keep", Reason.modified);
			assertThat(get(client, null, origId).getLiveEditorTagName()).as("Live editor tag name in default branch").isEqualTo("i");
		}
	}

	/**
	 * Test that keeping a construct, which was deleted in the default branch after it was copied into the branch, resolves the merge conflict
	 * and the merge creates the construct in the default branch with the ID of the copy
	 * @throws Exception
	 */
	@Test
	public void testKeepDeleted() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_keep");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct copy = update(client, branch, Integer.toString(origId), new Construct().setLiveEditorTagName("span"));
			deleteInDefault(client, origId);

			assertMergeConflict(client, branch, origId, PREFIX + "_keep", Reason.deleted);

			// the merge conflict contains the ID of the deleted original, which is used here
			Construct kept = keep(client, branch, origId);
			assertThat(kept.getId()).as("ID of the kept construct").isEqualTo(copy.getId());

			Response response = merge(client, branch);
			assertThat(response.getStatus()).as("Status of merge").isEqualTo(Status.OK.getStatusCode());
			response.close();

			Construct merged = get(client, null, copy.getId());
			assertThat(merged.getKeyword()).as("Keyword after merge").isEqualTo(PREFIX + "_keep");
			assertThat(merged.getLiveEditorTagName()).as("Live editor tag name after merge").isEqualTo("span");
			assertThat(merged.getParts()).as("Parts after merge").hasSize(1);
			assertThat(status(client, null, origId)).as("Status of get original after merge").isEqualTo(Status.NOT_FOUND.getStatusCode());
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch after merge").isEqualTo(0);
	}

	/**
	 * Test that keeping a construct, which was deleted in the default branch, causes a merge conflict, when its keyword was used again in the default branch
	 * @throws Exception
	 */
	@Test
	public void testKeepDeletedDuplicateKeyword() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_keep");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct copy = update(client, branch, Integer.toString(origId), new Construct().setLiveEditorTagName("span"));
			deleteInDefault(client, origId);
			createDefaultConstruct(PREFIX + "_keep");

			keep(client, branch, origId);

			assertMergeConflict(client, branch, copy.getId(), PREFIX + "_keep", Reason.duplicate);
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch after failed merge").isEqualTo(1);
	}

	/**
	 * Test the errors of keeping a construct
	 * @throws Exception
	 */
	@Test
	public void testKeepInvalid() throws Exception {
		int unmodifiedId = createDefaultConstruct(PREFIX + "_unmodified");
		int deletedId = createDefaultConstruct(PREFIX + "_deleted");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Construct created = createViaRest(client, branch, PREFIX + "_new");
			Response response = target(client, branch, Integer.toString(deletedId)).request().delete();
			assertThat(response.getStatus()).as("Status of delete in branch").isEqualTo(Status.OK.getStatusCode());
			response.close();

			assertThat(keepStatus(client, null, unmodifiedId)).as("Status of keep without branch").isEqualTo(Status.BAD_REQUEST.getStatusCode());
			assertThat(keepStatus(client, branch, unmodifiedId)).as("Status of keep of unmodified construct").isEqualTo(Status.BAD_REQUEST.getStatusCode());
			assertThat(keepStatus(client, branch, created.getId())).as("Status of keep of construct created in branch")
					.isEqualTo(Status.BAD_REQUEST.getStatusCode());
			assertThat(keepStatus(client, branch, deletedId)).as("Status of keep of construct deleted in branch").isEqualTo(Status.BAD_REQUEST.getStatusCode());
			assertThat(keepStatus(client, branch, 4711_0000)).as("Status of keep of unknown construct").isEqualTo(Status.NOT_FOUND.getStatusCode());
		}
	}

	/**
	 * Test that keeping a construct requires the permission to edit the original construct
	 * @throws Exception
	 */
	@Test
	public void testKeepPermission() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_keep");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			update(client, branch, Integer.toString(origId), new Construct().setLiveEditorTagName("span"));
			update(client, null, Integer.toString(origId), new Construct().setLiveEditorTagName("b"));
		}

		// the user may edit the branch and view (but not edit) constructs
		operate(() -> {
			PermHandler.setPermissions(Branch.TYPE_BRANCH, branch.getId(), Arrays.asList(subGroup), PermHandler.FULL_PERM);
			PermHandler.setPermissions(com.gentics.contentnode.object.Construct.TYPE_CONSTRUCTS_INTEGER, Arrays.asList(subGroup),
					Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(Node.TYPE_NODE, node.getFolder().getId(), Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
		});

		try (LoggedInClient client = restContext.client(USER_LOGIN, PASSWORD)) {
			assertThat(keepStatus(client, branch, origId)).as("Status of keep without edit permission on construct")
					.isEqualTo(Status.FORBIDDEN.getStatusCode());
		}
		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			assertMergeConflict(client, branch, origId, PREFIX + "_keep", Reason.modified);
		}
	}

	/**
	 * Test that removing a part of a copy in a branch (with the endpoint for deleting a part or by updating with fewer parts) marks the part as deleted
	 * (tombstone), which is not visible, and that merging deletes the part of the original
	 * @throws Exception
	 */
	@Test
	public void testDeletedPartTombstone() throws Exception {
		int viaEndpointId = createDefaultConstruct(PREFIX + "_endpoint");
		int viaUpdateId = createDefaultConstruct(PREFIX + "_update");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Response response = target(client, branch, "delete", Integer.toString(viaEndpointId), "text").request()
					.post(Entity.entity("", MediaType.APPLICATION_JSON_TYPE));
			assertThat(response.getStatus()).as("Status of deleting the part in branch").isEqualTo(Status.OK.getStatusCode());
			response.close();

			Construct model = get(client, branch, viaUpdateId);
			model.setParts(new ArrayList<>());
			update(client, branch, Integer.toString(viaUpdateId), model);

			for (int origId : Arrays.asList(viaEndpointId, viaUpdateId)) {
				Construct copy = get(client, branch, origId);
				assertThat(copy.getParts()).as("Visible parts of the copy of %d", origId).isEmpty();
				assertThat(countParts(copy.getId(), true)).as("Parts of the copy of %d marked as deleted", origId).isEqualTo(1);
				assertThat(get(client, null, origId).getParts()).as("Parts of %d in default branch", origId).hasSize(1);
			}

			response = merge(client, branch);
			assertThat(response.getStatus()).as("Status of merge").isEqualTo(Status.OK.getStatusCode());
			response.close();

			for (int origId : Arrays.asList(viaEndpointId, viaUpdateId)) {
				assertThat(get(client, null, origId).getParts()).as("Parts of %d after merge", origId).isEmpty();
				assertThat(countParts(origId, false) + countParts(origId, true)).as("Stored parts of %d after merge", origId).isEqualTo(0);
			}
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch after merge").isEqualTo(0);
		assertThat(countBranchParts(branch)).as("Number of parts in branch after merge").isEqualTo(0);
	}

	/**
	 * Test that parts marked as deleted are removed, when the construct is reset or the branch is deleted
	 * @throws Exception
	 */
	@Test
	public void testTombstonesRemoved() throws Exception {
		int resetId = createDefaultConstruct(PREFIX + "_reset");
		int branchDeleteId = createDefaultConstruct(PREFIX + "_branchdelete");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			for (int origId : Arrays.asList(resetId, branchDeleteId)) {
				Response response = target(client, branch, "delete", Integer.toString(origId), "text").request()
						.post(Entity.entity("", MediaType.APPLICATION_JSON_TYPE));
				assertThat(response.getStatus()).as("Status of deleting the part in branch").isEqualTo(Status.OK.getStatusCode());
				response.close();
			}
			assertThat(countBranchParts(branch)).as("Number of parts in branch before reset").isEqualTo(2);

			assertThat(reset(client, branch, resetId)).as("Status of reset").isEqualTo(Status.OK.getStatusCode());
			assertThat(countBranchParts(branch)).as("Number of parts in branch after reset").isEqualTo(1);

			Response response = client.get().base().path("branch").path(Integer.toString(branch.getId())).request().delete();
			assertThat(response.getStatus()).as("Status of deleting the branch").isIn(Status.OK.getStatusCode(), Status.NO_CONTENT.getStatusCode());
			response.close();
		}
		assertThat(countBranchParts(branch)).as("Number of parts in branch after deleting the branch").isEqualTo(0);
	}

	/**
	 * Test that keeping a construct adds the parts, which were added to the original in the default branch, to the copy,
	 * so that merging keeps them (with their IDs and the values of tags)
	 * @throws Exception
	 */
	@Test
	public void testKeepAdoptsNewPart() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_keep");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			int origPartId = get(client, null, origId).getParts().get(0).getId();
			update(client, branch, Integer.toString(origId), new Construct().setLiveEditorTagName("span"));

			// add a part in the default branch and use it in a page
			int addedPartId = addPartInDefault(client, origId, "added");
			Page page = supply(() -> create(Page.class, p -> {
				p.setFolderId(node.getFolder().getId());
				p.setTemplateId(template.getId());
				p.setName("Page");
				p.getContent().addContentTag(origId).getValues().getByKeyname("added").setValueText("value of added part");
			}));

			assertMergeConflict(client, branch, origId, PREFIX + "_keep", Reason.modified);

			Construct kept = keep(client, branch, origId);
			assertThat(kept.getParts()).as("Parts of the kept construct").extracting(Part::getKeyword).containsExactlyInAnyOrder("text", "added");

			Response response = merge(client, branch);
			assertThat(response.getStatus()).as("Status of merge").isEqualTo(Status.OK.getStatusCode());
			response.close();

			Construct merged = get(client, null, origId);
			assertThat(merged.getLiveEditorTagName()).as("Live editor tag name after merge").isEqualTo("span");
			assertThat(merged.getParts()).as("Parts after merge").extracting(Part::getId).containsExactlyInAnyOrder(origPartId, addedPartId);
			assertThat(supply(() -> DBUtils.select("SELECT value_text FROM value WHERE part_id = ? AND contenttag_id > 0", ps -> ps.setInt(1, addedPartId),
					DBUtils.firstString("value_text")))).as("Value of the added part in the page %d", page.getId()).isEqualTo("value of added part");
		}
		assertThat(countBranchParts(branch)).as("Number of parts in branch after merge").isEqualTo(0);
	}

	/**
	 * Test that keeping a construct does not restore a part, which was deleted in the branch
	 * @throws Exception
	 */
	@Test
	public void testKeepDoesNotRestoreDeletedPart() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_keep");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			int secondPartId = addPartInDefault(client, origId, "second");

			Response response = target(client, branch, "delete", Integer.toString(origId), "second").request()
					.post(Entity.entity("", MediaType.APPLICATION_JSON_TYPE));
			assertThat(response.getStatus()).as("Status of deleting the part in branch").isEqualTo(Status.OK.getStatusCode());
			response.close();

			update(client, null, Integer.toString(origId), new Construct().setLiveEditorTagName("b"));

			Construct kept = keep(client, branch, origId);
			assertThat(kept.getParts()).as("Parts of the kept construct").extracting(Part::getKeyword).containsExactly("text");

			response = merge(client, branch);
			assertThat(response.getStatus()).as("Status of merge").isEqualTo(Status.OK.getStatusCode());
			response.close();

			assertThat(get(client, null, origId).getParts()).as("Parts after merge").extracting(Part::getKeyword).containsExactly("text");
			com.gentics.contentnode.object.Part deletedPart = supply(t -> t.getObject(com.gentics.contentnode.object.Part.class, secondPartId));
			assertThat(deletedPart).as("Deleted part after merge").isNull();
		}
	}

	/**
	 * Test that keeping a construct, which was deleted in the default branch, removes the parts marked as deleted in the copy
	 * @throws Exception
	 */
	@Test
	public void testKeepDeletedRemovesTombstones() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_keep");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			addPartInDefault(client, origId, "second");
			Response response = target(client, branch, "delete", Integer.toString(origId), "second").request()
					.post(Entity.entity("", MediaType.APPLICATION_JSON_TYPE));
			assertThat(response.getStatus()).as("Status of deleting the part in branch").isEqualTo(Status.OK.getStatusCode());
			response.close();
			int copyId = get(client, branch, origId).getId();

			deleteInDefault(client, origId);
			keep(client, branch, origId);
			assertThat(countParts(copyId, true)).as("Parts of the copy marked as deleted after keep").isEqualTo(0);

			response = merge(client, branch);
			assertThat(response.getStatus()).as("Status of merge").isEqualTo(Status.OK.getStatusCode());
			response.close();

			assertThat(get(client, null, copyId).getParts()).as("Parts after merge").extracting(Part::getKeyword).containsExactly("text");
			assertThat(countParts(copyId, false)).as("Stored parts after merge").isEqualTo(1);
		}
	}

	/**
	 * Test that working with constructs in a branch requires the permission to view (for reading) and update (for modifying) the branch
	 * @throws Exception
	 */
	@Test
	public void testBranchPermissions() throws Exception {
		int origId = createDefaultConstruct(PREFIX + "_mod");
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(USER_LOGIN, PASSWORD)) {
			// no permission on the branch
			Response response = target(client, branch).request().get();
			assertThat(response.getStatus()).as("Status of list without view permission").isEqualTo(Status.FORBIDDEN.getStatusCode());
			response.close();

			// view permission on the branch
			operate(() -> PermHandler.setPermissions(Branch.TYPE_BRANCH, branch.getId(), Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString()));

			response = target(client, branch).request().get();
			assertThat(response.getStatus()).as("Status of list with view permission").isEqualTo(Status.OK.getStatusCode());
			response.close();

			response = target(client, branch, Integer.toString(origId)).request()
					.put(Entity.entity(new Construct().setLiveEditorTagName("span"), MediaType.APPLICATION_JSON_TYPE));
			assertThat(response.getStatus()).as("Status of update without update permission").isEqualTo(Status.FORBIDDEN.getStatusCode());
			response.close();

			response = target(client, branch, Integer.toString(origId)).request().delete();
			assertThat(response.getStatus()).as("Status of delete without update permission").isEqualTo(Status.FORBIDDEN.getStatusCode());
			response.close();
		}
		assertThat(countBranchRows(branch)).as("Number of constructs in branch").isEqualTo(0);
	}

	/**
	 * Create a construct with a single short text part in the default branch (assigned to the test node)
	 * @param keyword keyword
	 * @return construct ID
	 * @throws NodeException
	 */
	protected static int createDefaultConstruct(String keyword) throws NodeException {
		return supply(() -> createConstruct(node, ShortTextPartType.class, keyword, "text"));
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
	 * Create a construct with a single short text part via the REST API
	 * @param client client
	 * @param branch optional branch
	 * @param keyword keyword
	 * @return created construct
	 * @throws Exception
	 */
	protected static Construct createViaRest(LoggedInClient client, BranchModel branch, String keyword) throws Exception {
		int partTypeId = supply(() -> getPartTypeId(ShortTextPartType.class));
		List<Part> parts = new ArrayList<>();
		parts.add(new Part().setKeyword("text").setName("text").setTypeId(partTypeId).setEditable(true).setPartOrder(1));
		Construct model = new Construct().setKeyword(keyword).setName(keyword).setParts(parts);

		ConstructLoadResponse response = target(client, branch).queryParam("nodeId", node.getId()).request()
				.post(Entity.entity(model, MediaType.APPLICATION_JSON_TYPE), ConstructLoadResponse.class);
		client.get().assertResponse(response);
		return response.getConstruct();
	}

	/**
	 * Get the target for the construct resource
	 * @param client client
	 * @param branch optional branch
	 * @param path optional path segments
	 * @return target
	 */
	protected static WebTarget target(LoggedInClient client, BranchModel branch, String... path) throws Exception {
		WebTarget target = client.get().base().path("construct");
		for (String segment : path) {
			target = target.path(segment);
		}
		if (branch != null) {
			target = target.queryParam("branch", branch.getId());
		}
		return target;
	}

	/**
	 * Get the construct
	 * @param client client
	 * @param branch optional branch
	 * @param id construct ID
	 * @return construct
	 * @throws Exception
	 */
	protected static Construct get(LoggedInClient client, BranchModel branch, int id) throws Exception {
		ConstructLoadResponse response = target(client, branch, Integer.toString(id)).request().get(ConstructLoadResponse.class);
		client.get().assertResponse(response);
		return response.getConstruct();
	}

	/**
	 * Get the response status for loading the construct
	 * @param client client
	 * @param branch optional branch
	 * @param id construct ID
	 * @return response status
	 * @throws Exception
	 */
	protected static int status(LoggedInClient client, BranchModel branch, int id) throws Exception {
		Response response = target(client, branch, Integer.toString(id)).request().get();
		int status = response.getStatus();
		response.close();
		return status;
	}

	/**
	 * Update the construct
	 * @param client client
	 * @param branch optional branch
	 * @param id construct ID
	 * @param model model
	 * @return updated construct
	 * @throws Exception
	 */
	protected static Construct update(LoggedInClient client, BranchModel branch, String id, Construct model) throws Exception {
		Response rawResponse = target(client, branch, id).request().put(Entity.entity(model, MediaType.APPLICATION_JSON_TYPE));
		String body = rawResponse.readEntity(String.class);
		assertThat(rawResponse.getStatus()).as("Status of update (response: %s)", body).isEqualTo(Status.OK.getStatusCode());
		ConstructLoadResponse response = new com.fasterxml.jackson.databind.ObjectMapper().readValue(body, ConstructLoadResponse.class);
		client.get().assertResponse(response);
		return response.getConstruct();
	}

	/**
	 * Get the keywords of the test constructs, which are listed in the branch
	 * @param client client
	 * @param branch optional branch
	 * @return list of keywords
	 * @throws Exception
	 */
	protected static List<String> listKeywords(LoggedInClient client, BranchModel branch) throws Exception {
		PagedConstructListResponse response = target(client, branch).request().get(PagedConstructListResponse.class);
		client.get().assertResponse(response);
		return response.getItems().stream().map(Construct::getKeyword).filter(keyword -> keyword.startsWith(PREFIX)).collect(Collectors.toList());
	}

	/**
	 * Get the keywords of the test constructs, which are listed for the node in the branch
	 * @param client client
	 * @param branch optional branch
	 * @param filterNode node
	 * @return list of keywords
	 * @throws Exception
	 */
	protected static List<String> listKeywords(LoggedInClient client, BranchModel branch, Node filterNode) throws Exception {
		PagedConstructListResponse response = target(client, branch).queryParam("nodeId", filterNode.getId()).request()
				.get(PagedConstructListResponse.class);
		client.get().assertResponse(response);
		return response.getItems().stream().map(Construct::getKeyword).filter(keyword -> keyword.startsWith(PREFIX)).collect(Collectors.toList());
	}

	/**
	 * Link or unlink the construct to/from the node
	 * @param client client
	 * @param branch optional branch
	 * @param action "link" or "unlink"
	 * @param linkNode node
	 * @param constructId construct ID
	 * @throws Exception
	 */
	protected static void changeLink(LoggedInClient client, BranchModel branch, String action, Node linkNode, int constructId) throws Exception {
		BulkLinkUpdateRequest request = new BulkLinkUpdateRequest().setIds(new HashSet<>(Arrays.asList(linkNode.getId())))
				.setTargetIds(new HashSet<>(Arrays.asList(Integer.toString(constructId))));
		GenericResponse response = target(client, branch, action, "nodes").request().post(Entity.entity(request, MediaType.APPLICATION_JSON_TYPE),
				GenericResponse.class);
		client.get().assertResponse(response);
	}

	/**
	 * Get the IDs of the nodes, the construct is linked to
	 * @param client client
	 * @param branch optional branch
	 * @param constructId construct ID
	 * @return list of node IDs
	 * @throws Exception
	 */
	protected static List<Integer> nodeIds(LoggedInClient client, BranchModel branch, int constructId) throws Exception {
		NodeList response = target(client, branch, Integer.toString(constructId), "nodes").request().get(NodeList.class);
		client.get().assertResponse(response);
		return response.getItems().stream().map(com.gentics.contentnode.rest.model.Node::getId).collect(Collectors.toList());
	}

	/**
	 * Merge the branch
	 * @param client client
	 * @param branch branch
	 * @return response
	 * @throws Exception
	 */
	protected static Response merge(LoggedInClient client, BranchModel branch) throws Exception {
		return client.get().base().path("branch").path(Integer.toString(branch.getId())).path("merge").request()
				.post(Entity.entity("", MediaType.APPLICATION_JSON_TYPE));
	}

	/**
	 * Reset the construct in the branch
	 * @param client client
	 * @param branch optional branch
	 * @param id construct ID
	 * @return response status
	 * @throws Exception
	 */
	protected static int reset(LoggedInClient client, BranchModel branch, int id) throws Exception {
		Response response = target(client, branch, Integer.toString(id), "reset").request().post(Entity.entity("", MediaType.APPLICATION_JSON_TYPE));
		int status = response.getStatus();
		response.close();
		return status;
	}

	/**
	 * Keep the construct in the branch and assert success
	 * @param client client
	 * @param branch branch
	 * @param id construct ID
	 * @return kept construct
	 * @throws Exception
	 */
	protected static Construct keep(LoggedInClient client, BranchModel branch, int id) throws Exception {
		Response response = target(client, branch, Integer.toString(id), "keep").request().post(Entity.entity("", MediaType.APPLICATION_JSON_TYPE));
		ConstructLoadResponse loadResponse = response.readEntity(ConstructLoadResponse.class);
		assertThat(response.getStatus()).as("Status of keep (message: %s)", loadResponse.getResponseInfo().getResponseMessage())
				.isEqualTo(Status.OK.getStatusCode());
		return loadResponse.getConstruct();
	}

	/**
	 * Keep the construct in the branch
	 * @param client client
	 * @param branch optional branch
	 * @param id construct ID
	 * @return response status
	 * @throws Exception
	 */
	protected static int keepStatus(LoggedInClient client, BranchModel branch, int id) throws Exception {
		Response response = target(client, branch, Integer.toString(id), "keep").request().post(Entity.entity("", MediaType.APPLICATION_JSON_TYPE));
		int status = response.getStatus();
		response.close();
		return status;
	}

	/**
	 * Delete the construct in the default branch
	 * @param client client
	 * @param id construct ID
	 * @throws Exception
	 */
	protected static void deleteInDefault(LoggedInClient client, int id) throws Exception {
		Response response = target(client, null, Integer.toString(id)).request().delete();
		assertThat(response.getStatus()).as("Status of delete in default branch").isEqualTo(Status.OK.getStatusCode());
		response.close();
	}

	/**
	 * Merge the branch and assert that exactly the given conflict is reported
	 * @param client client
	 * @param branch branch
	 * @param id expected construct ID
	 * @param keyword expected keyword
	 * @param reason expected reason
	 * @throws Exception
	 */
	protected static void assertMergeConflict(LoggedInClient client, BranchModel branch, int id, String keyword, Reason reason) throws Exception {
		Response response = merge(client, branch);
		assertThat(response.getStatus()).as("Status of merge").isEqualTo(Status.CONFLICT.getStatusCode());
		List<Conflict> conflicts = response.readEntity(BranchMergeResponse.class).getConflicts();
		assertThat(conflicts).as("Merge conflicts").hasSize(1);
		assertConflict(conflicts.get(0), id, keyword, reason);
	}

	/**
	 * Add a short text part to the construct in the default branch
	 * @param client client
	 * @param constructId construct ID
	 * @param keyword keyword of the new part
	 * @return ID of the new part
	 * @throws Exception
	 */
	protected static int addPartInDefault(LoggedInClient client, int constructId, String keyword) throws Exception {
		int partTypeId = supply(() -> getPartTypeId(ShortTextPartType.class));
		Construct model = get(client, null, constructId);
		model.getParts().add(new Part().setKeyword(keyword).setName(keyword).setTypeId(partTypeId).setEditable(true).setPartOrder(model.getParts().size() + 1));
		Construct updated = update(client, null, Integer.toString(constructId), model);
		return updated.getParts().stream().filter(p -> keyword.equals(p.getKeyword())).findFirst().orElseThrow().getId();
	}

	/**
	 * Count the parts stored for the construct
	 * @param constructId construct ID
	 * @param deleted true to count the parts marked as deleted, false to count the other parts
	 * @return number of parts
	 * @throws NodeException
	 */
	protected static int countParts(int constructId, boolean deleted) throws NodeException {
		return supply(() -> DBUtils.select("SELECT id FROM part WHERE construct_id = ? AND branch_deleted = ?", ps -> {
			ps.setInt(1, constructId);
			ps.setBoolean(2, deleted);
		}, DBUtils.IDS).size());
	}

	/**
	 * Count the parts of all constructs stored for the branch (including parts marked as deleted)
	 * @param branch branch
	 * @return number of parts
	 * @throws NodeException
	 */
	protected static int countBranchParts(BranchModel branch) throws NodeException {
		return supply(() -> DBUtils.select("SELECT part.id FROM part, construct WHERE part.construct_id = construct.id AND construct.branch_id = ?",
				ps -> ps.setInt(1, branch.getId()), DBUtils.IDS).size());
	}

	/**
	 * Count the constructs stored for the branch
	 * @param branch branch
	 * @return number of constructs
	 * @throws NodeException
	 */
	protected static int countBranchRows(BranchModel branch) throws NodeException {
		return supply(() -> DBUtils.select("SELECT id FROM construct WHERE branch_id = ?", ps -> ps.setInt(1, branch.getId()), DBUtils.IDS).size());
	}

	/**
	 * Assert the conflict
	 * @param conflict conflict
	 * @param id expected ID
	 * @param keyword expected keyword
	 * @param reason expected reason
	 */
	protected static void assertConflict(Conflict conflict, int id, String keyword, Reason reason) {
		assertThat(conflict.getType()).as("Conflict type").isEqualTo("construct");
		assertThat(conflict.getId()).as("Conflict ID").isEqualTo(id);
		assertThat(conflict.getKeyword()).as("Conflict keyword").isEqualTo(keyword);
		assertThat(conflict.getReason()).as("Conflict reason").isEqualTo(reason);
	}
}
