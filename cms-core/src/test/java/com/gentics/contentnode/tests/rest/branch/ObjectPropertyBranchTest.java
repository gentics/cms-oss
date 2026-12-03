package com.gentics.contentnode.tests.rest.branch;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.perm.PermHandler.PERM_OBJPROP_UPDATE;
import static com.gentics.contentnode.perm.PermHandler.PERM_VIEW;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createConstruct;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createPage;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createTemplate;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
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
import com.gentics.contentnode.branch.BranchTrx;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.Construct;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.ObjectTag;
import com.gentics.contentnode.object.ObjectTagDefinition;
import com.gentics.contentnode.object.Page;
import com.gentics.contentnode.object.Template;
import com.gentics.contentnode.object.UserGroup;
import com.gentics.contentnode.object.parttype.ShortTextPartType;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.Permissions;
import com.gentics.contentnode.rest.model.BranchModel;
import com.gentics.contentnode.rest.model.ObjectProperty;
import com.gentics.contentnode.rest.model.request.BulkLinkUpdateRequest;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Conflict;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Reason;
import com.gentics.contentnode.rest.model.response.BranchResponse;
import com.gentics.contentnode.rest.model.response.ConstructLoadResponse;
import com.gentics.contentnode.rest.model.response.NodeList;
import com.gentics.contentnode.rest.model.response.ObjectPropertyListResponse;
import com.gentics.contentnode.rest.model.response.ObjectPropertyLoadResponse;
import com.gentics.contentnode.rest.model.response.PageRenderResponse;
import com.gentics.contentnode.testutils.Creator;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.RESTAppContext;
import com.gentics.contentnode.testutils.RESTAppContext.LoggedInClient;

/**
 * Test cases for handling object property definitions in branches (query parameter <code>branch</code> of the /objectproperty endpoints,
 * merging and deleting of branches, rendering in branches)
 */
public class ObjectPropertyBranchTest {
	private static DBTestContext testContext = new DBTestContext();

	private static RESTAppContext restContext = new RESTAppContext();

	@ClassRule
	public static RuleChain chain = RuleChain.outerRule(testContext).around(restContext);

	private final static String PATH = "objectproperty";

	/**
	 * Prefix of the keywords of all definitions created in the tests
	 */
	private final static String PREFIX = "opbt";

	/**
	 * Keyword of the part of the test constructs
	 */
	private final static String PART = "text";

	/**
	 * Admin user (member of the node group)
	 */
	private final static String ADMIN_LOGIN = "opbadmin";

	/**
	 * Restricted user (member of a subgroup of the node group)
	 */
	private final static String USER_LOGIN = "opbuser";

	private final static String PASSWORD = "test";

	private static UserGroup nodeGroup;

	private static UserGroup subGroup;

	private static Node node;

	/**
	 * ID of the construct used by the definitions
	 */
	private static int constructId;

	/**
	 * ID of another construct
	 */
	private static int otherConstructId;

	@BeforeClass
	public static void setupOnce() throws NodeException {
		if (TransactionManager.getCurrentTransactionOrNull() != null) {
			TransactionManager.getCurrentTransaction().commit();
		}

		nodeGroup = supply(t -> t.getObject(UserGroup.class, 2));
		subGroup = supply(() -> Creator.createUsergroup("OP Branch Subgroup", "", nodeGroup));
		supply(() -> Creator.createUser(ADMIN_LOGIN, PASSWORD, "OP Branch", "Admin", "", Arrays.asList(nodeGroup)));
		supply(() -> Creator.createUser(USER_LOGIN, PASSWORD, "OP Branch", "User", "", Arrays.asList(subGroup)));

		node = supply(() -> createNode());
		constructId = supply(() -> createConstruct(node, ShortTextPartType.class, PREFIX + "construct", PART));
		otherConstructId = supply(() -> createConstruct(node, ShortTextPartType.class, PREFIX + "other", PART));

		operate(() -> {
			PermHandler.setPermissions(ObjectTagDefinition.TYPE_OBJTAG_DEFS, Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
			PermHandler.setPermissions(ObjectTagDefinition.TYPE_OBJTAG_DEF_FOR_TYPE, Page.TYPE_PAGE, Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
			PermHandler.setPermissions(Construct.TYPE_CONSTRUCTS_INTEGER, Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
			PermHandler.setPermissions(Node.TYPE_NODE, node.getFolder().getId(), Arrays.asList(nodeGroup, subGroup), PermHandler.FULL_PERM);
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
		});
		operate(t -> {
			for (ObjectTag tag : t.getObjects(ObjectTag.class,
					DBUtils.select("SELECT id FROM objtag WHERE obj_id != 0 AND name LIKE 'object." + PREFIX + "%'", DBUtils.IDS))) {
				tag.delete();
			}
		});
		operate(t -> {
			for (ObjectTagDefinition def : t.getObjects(ObjectTagDefinition.class,
					DBUtils.select("SELECT id FROM objtag WHERE obj_id = 0 AND name LIKE 'object." + PREFIX + "%'", DBUtils.IDS))) {
				def.delete();
			}
		});

		// the subgroup may access the admin parts and view branches and definitions of pages in general
		operate(() -> {
			PermHandler.setPermissions(PermHandler.TYPE_ADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(PermHandler.TYPE_CONADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(Branch.TYPE_BRANCHES, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(ObjectTagDefinition.TYPE_OBJTAG_DEFS, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(ObjectTagDefinition.TYPE_OBJTAG_DEF_FOR_TYPE, Page.TYPE_PAGE, Arrays.asList(subGroup),
					Permissions.get(PERM_VIEW, PERM_OBJPROP_UPDATE).toString());
		});
	}

	/**
	 * Test that a definition created in a branch is only visible in the branch, that its keyword must be unique in the branch,
	 * and that objects do not get object tags of it
	 * @throws Exception
	 */
	@Test
	public void testCreateInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ObjectProperty created = create(client, branch, "new", "New");

			assertThat(listKeywords(client, null)).as("Keywords in default branch").doesNotContain(keyword("new"));
			assertThat(listKeywords(client, branch)).as("Keywords in branch").contains(keyword("new"));
			assertThat(status(target(client, null, created.getId()).request().get())).as("Status of get in default branch")
					.isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(get(client, branch, created.getId()).getKeyword()).as("Keyword in branch").isEqualTo(keyword("new"));

			assertThat(status(target(client, branch, null).request().post(Entity.json(model("new", "Other")))))
					.as("Status of creating a duplicate in the branch").isEqualTo(Status.CONFLICT.getStatusCode());
		}
		assertThat(countBranchRows(branch)).as("Number of definitions in branch").isEqualTo(1);

		Page page = createTestPage("[<node object." + PREFIX + "new>]");
		assertThat(instanceCount(page, "new")).as("Number of object tags of the definition of the branch").isEqualTo(0);
	}

	/**
	 * Test that modifying a definition in a branch copies it into the branch, keeps its keyword, does not change the default branch
	 * and the instances, and that further modifications change the same copy
	 * @throws Exception
	 */
	@Test
	public void testUpdateInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ObjectProperty def = create(client, null, "upd", "Upd");
			Page page = createTestPage("[<node object." + PREFIX + "upd>]");

			update(client, branch, def.getId(), new ObjectProperty().setName("Upd in branch").setRequired(true));

			ObjectProperty inBranch = get(client, branch, def.getId());
			assertThat(inBranch.getId()).as("ID in branch").isNotEqualTo(def.getId());
			assertThat(inBranch.getKeyword()).as("Keyword of copy").isEqualTo(keyword("upd"));
			assertThat(inBranch.getName()).as("Name of copy").isEqualTo("Upd in branch");
			assertThat(inBranch.getRequired()).as("Required of copy").isTrue();
			assertThat(get(client, null, def.getId()).getName()).as("Name in default branch").isEqualTo("Upd");
			assertThat(get(client, null, def.getId()).getRequired()).as("Required in default branch").isFalse();
			assertThat(instanceFlag(page, "upd", "required")).as("Required of instance").isFalse();

			update(client, branch, inBranch.getId(), new ObjectProperty().setName("Upd in branch 2"));
			assertThat(get(client, branch, def.getId()).getName()).as("Name in branch (by ID of original)").isEqualTo("Upd in branch 2");
			assertThat(listKeywords(client, branch)).as("Keywords in branch").containsOnlyOnce(keyword("upd"));
		}
		assertThat(countBranchRows(branch)).as("Number of definitions in branch").isEqualTo(1);
	}

	/**
	 * Test deleting definitions in a branch
	 * @throws Exception
	 */
	@Test
	public void testDeleteInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ObjectProperty unchanged = create(client, null, "unchanged", "Unchanged");
			ObjectProperty modified = create(client, null, "modified", "Modified");
			Page page = createTestPage("[<node object." + PREFIX + "unchanged>]");
			update(client, branch, modified.getId(), new ObjectProperty().setName("Modified in branch"));
			ObjectProperty created = create(client, branch, "created", "Created");

			for (int id : Arrays.asList(unchanged.getId(), modified.getId(), created.getId())) {
				assertThat(status(target(client, branch, id).request().delete())).as("Status of deletion of %d", id).isEqualTo(Status.OK.getStatusCode());
				assertThat(status(target(client, branch, id).request().get())).as("Status of get of %d in branch", id)
						.isEqualTo(Status.NOT_FOUND.getStatusCode());
			}

			assertThat(listKeywords(client, branch)).as("Keywords in branch").isEmpty();
			assertThat(listKeywords(client, null)).as("Keywords in default branch").containsExactlyInAnyOrder(keyword("unchanged"), keyword("modified"));
			assertThat(instanceCount(page, "unchanged")).as("Number of instances of definition deleted in branch").isEqualTo(1);
		}
		assertThat(countBranchRows(branch)).as("Number of deletion markers in branch").isEqualTo(2);
	}

	/**
	 * Test resetting definitions in a branch
	 * @throws Exception
	 */
	@Test
	public void testReset() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ObjectProperty def = create(client, null, "reset", "Reset");
			update(client, branch, def.getId(), new ObjectProperty().setName("Reset in branch"));
			ObjectProperty deleted = create(client, null, "deleted", "Deleted");
			assertThat(status(target(client, branch, deleted.getId()).request().delete())).as("Status of deletion").isEqualTo(Status.OK.getStatusCode());
			ObjectProperty created = create(client, branch, "created", "Created");

			for (int id : Arrays.asList(def.getId(), deleted.getId(), created.getId())) {
				assertThat(status(target(client, branch, id, "reset").request().post(Entity.json("")))).as("Status of reset of %d", id)
						.isEqualTo(Status.OK.getStatusCode());
			}

			assertThat(get(client, branch, def.getId()).getName()).as("Name in branch after reset").isEqualTo("Reset");
			assertThat(get(client, branch, def.getId()).getId()).as("ID in branch after reset").isEqualTo(def.getId());
			assertThat(listKeywords(client, branch)).as("Keywords in branch after reset").containsExactlyInAnyOrder(keyword("reset"), keyword("deleted"));

			assertThat(status(target(client, null, def.getId(), "reset").request().post(Entity.json("")))).as("Status of reset without branch")
					.isEqualTo(Status.BAD_REQUEST.getStatusCode());
		}
		assertThat(countBranchRows(branch)).as("Number of definitions in branch after reset").isEqualTo(0);
	}

	/**
	 * Test merging: modifications are applied to the original (which keeps its ID) and propagated to the instances,
	 * deleted definitions are deleted with their instances, created definitions are moved into the default branch
	 * @throws Exception
	 */
	@Test
	public void testMerge() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ObjectProperty modified = create(client, null, "modified", "Modified");
			ObjectProperty deleted = create(client, null, "deleted", "Deleted");
			Page page = createTestPage("[<node object." + PREFIX + "modified>]");
			assertThat(instanceCount(page, "modified")).as("Number of instances of modified definition before merge").isEqualTo(1);
			assertThat(instanceCount(page, "deleted")).as("Number of instances of deleted definition before merge").isEqualTo(1);

			update(client, branch, modified.getId(),
					new ObjectProperty().setName("Modified in branch").setRequired(true).setInheritable(true).setConstructId(otherConstructId));
			assertThat(status(target(client, branch, deleted.getId()).request().delete())).as("Status of deletion").isEqualTo(Status.OK.getStatusCode());
			ObjectProperty created = create(client, branch, "created", "Created");

			assertMergeSuccess(client, branch);

			ObjectProperty merged = get(client, null, modified.getId());
			assertThat(merged.getName()).as("Name after merge").isEqualTo("Modified in branch");
			assertThat(merged.getKeyword()).as("Keyword after merge").isEqualTo(keyword("modified"));
			assertThat(merged.getRequired()).as("Required after merge").isTrue();
			assertThat(merged.getConstructId()).as("Construct after merge").isEqualTo(otherConstructId);
			assertThat(instanceFlag(page, "modified", "required")).as("Required of instance after merge").isTrue();
			assertThat(instanceFlag(page, "modified", "inheritable")).as("Inheritable of instance after merge").isTrue();
			assertThat(instanceConstructId(page, "modified")).as("Construct of instance after merge").isEqualTo(otherConstructId);

			assertThat(status(target(client, null, deleted.getId()).request().get())).as("Status of get of deleted definition after merge")
					.isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(instanceCount(page, "deleted")).as("Number of instances of deleted definition after merge").isEqualTo(0);

			assertThat(get(client, null, created.getId()).getKeyword()).as("Created definition after merge").isEqualTo(keyword("created"));
			assertThat(listKeywords(client, null)).as("Keywords after merge").containsExactlyInAnyOrder(keyword("modified"), keyword("created"));
		}
		assertThat(countBranchRows(branch)).as("Number of definitions in branch after merge").isEqualTo(0);

		Page newPage = createTestPage("[<node object." + PREFIX + "created>]");
		assertThat(instanceCount(newPage, "created")).as("Number of object tags of merged definition in new page").isEqualTo(1);
	}

	/**
	 * Test the conflict "modified": the original was modified in the default branch after it was copied into the branch.
	 * Keeping the copy resolves the conflict.
	 * @throws Exception
	 */
	@Test
	public void testConflictModified() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ObjectProperty def = create(client, null, "def", "Def");
			update(client, branch, def.getId(), new ObjectProperty().setName("Def in branch"));
			update(client, null, def.getId(), new ObjectProperty().setName("Def in default"));

			assertMergeConflict(client, branch, def.getId(), keyword("def"), Reason.modified);

			assertThat(status(target(client, branch, def.getId(), "keep").request().post(Entity.json("")))).as("Status of keep")
					.isEqualTo(Status.OK.getStatusCode());
			assertMergeSuccess(client, branch);
			assertThat(get(client, null, def.getId()).getName()).as("Name after merge").isEqualTo("Def in branch");
		}
	}

	/**
	 * Test the conflict "deleted": the original was deleted in the default branch after it was copied into the branch.
	 * Keeping the copy resolves the conflict, the copy then becomes a new definition (with permissions).
	 * @throws Exception
	 */
	@Test
	public void testConflictDeleted() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ObjectProperty def = create(client, null, "def", "Def");
			update(client, branch, def.getId(), new ObjectProperty().setName("Def in branch"));
			int copyId = get(client, branch, def.getId()).getId();
			assertThat(status(target(client, null, def.getId()).request().delete())).as("Status of deletion in default branch")
					.isEqualTo(Status.OK.getStatusCode());

			assertMergeConflict(client, branch, def.getId(), keyword("def"), Reason.deleted);

			ObjectPropertyLoadResponse kept = target(client, branch, def.getId(), "keep").request().post(Entity.json(""), ObjectPropertyLoadResponse.class);
			client.get().assertResponse(kept);
			assertThat(permCount(copyId)).as("Number of permission entries of the kept copy").isGreaterThan(0);

			assertMergeSuccess(client, branch);
			assertThat(get(client, null, copyId).getName()).as("Name of kept definition after merge").isEqualTo("Def in branch");
		}
	}

	/**
	 * Test the conflict "duplicate": a definition created in the branch has the keyword of a definition created in the default branch afterwards
	 * @throws Exception
	 */
	@Test
	public void testConflictDuplicate() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ObjectProperty created = create(client, branch, "dup", "Dup in branch");
			create(client, null, "dup", "Dup in default");

			assertMergeConflict(client, branch, created.getId(), keyword("dup"), Reason.duplicate);
		}
	}

	/**
	 * Test that deleting a branch removes all its definitions (including names and node links)
	 * @throws Exception
	 */
	@Test
	public void testDeleteBranch() throws Exception {
		int dicuserBefore = supply(() -> DBUtils.select("SELECT COUNT(*) c FROM dicuser", DBUtils.firstInt("c")));
		int objtagBefore = supply(() -> DBUtils.select("SELECT COUNT(*) c FROM objtag WHERE obj_id = 0", DBUtils.firstInt("c")));
		BranchModel branch = createBranch("Feature");

		ObjectProperty def;
		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			def = create(client, null, "def", "Def");
			ObjectProperty deleted = create(client, null, "deleted", "Deleted");
			dicuserBefore = supply(() -> DBUtils.select("SELECT COUNT(*) c FROM dicuser", DBUtils.firstInt("c")));
			objtagBefore = supply(() -> DBUtils.select("SELECT COUNT(*) c FROM objtag WHERE obj_id = 0", DBUtils.firstInt("c")));

			update(client, branch, def.getId(), new ObjectProperty().setName("Def in branch"));
			assertThat(status(target(client, branch, deleted.getId()).request().delete())).as("Status of deletion").isEqualTo(Status.OK.getStatusCode());
			ObjectProperty created = create(client, branch, "created", "Created", true);
			assertThat(status(link(client, branch, created.getId(), true))).as("Status of linking").isEqualTo(Status.OK.getStatusCode());

			Response response = client.get().base().path("branch").path(Integer.toString(branch.getId())).request().delete();
			assertThat(response.getStatus()).as("Status of branch deletion").isEqualTo(Status.NO_CONTENT.getStatusCode());
			response.close();

			assertThat(get(client, null, def.getId()).getName()).as("Name in default branch").isEqualTo("Def");
			assertThat(listKeywords(client, null)).as("Keywords in default branch").containsExactlyInAnyOrder(keyword("def"), keyword("deleted"));
		}
		assertThat(countBranchRows(branch)).as("Number of definitions in deleted branch").isEqualTo(0);
		assertThat(supply(() -> DBUtils.select("SELECT COUNT(*) c FROM objtag WHERE obj_id = 0", DBUtils.firstInt("c"))))
				.as("Number of definition objtags").isEqualTo(objtagBefore);
		assertThat(supply(() -> DBUtils.select("SELECT COUNT(*) c FROM dicuser", DBUtils.firstInt("c")))).as("Number of dicuser entries")
				.isEqualTo(dicuserBefore);
		assertThat(supply(() -> DBUtils.select("SELECT COUNT(*) c FROM objprop_node WHERE objprop_id NOT IN (SELECT id FROM objprop)",
				DBUtils.firstInt("c")))).as("Number of orphaned node links").isEqualTo(0);
	}

	/**
	 * Test that the copy uses the permissions of the original, and that the permissions on the branch are required
	 * @throws Exception
	 */
	@Test
	public void testPermissions() throws Exception {
		BranchModel branch = createBranch("Feature");
		ObjectProperty visible;
		ObjectProperty hidden;
		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			visible = create(client, null, "visible", "Visible");
			hidden = create(client, null, "hidden", "Hidden");
		}
		int visibleId = visible.getId();
		operate(() -> PermHandler.setPermissions(ObjectTagDefinition.TYPE_OBJTAG_DEF, visibleId, Arrays.asList(subGroup),
				Permissions.get(PERM_VIEW, PERM_OBJPROP_UPDATE).toString()));
		operate(() -> PermHandler.setPermissions(ObjectTagDefinition.TYPE_OBJTAG_DEF, hidden.getId(), Arrays.asList(subGroup), PermHandler.EMPTY_PERM));

		try (LoggedInClient client = restContext.client(USER_LOGIN, PASSWORD)) {
			// without permissions on the branch
			assertThat(status(target(client, branch, visibleId).request().get())).as("Status of get without permission on branch")
					.isEqualTo(Status.FORBIDDEN.getStatusCode());

			// view permission on the branch is not sufficient for modifications
			operate(() -> PermHandler.setPermissions(Branch.TYPE_BRANCH, branch.getId(), Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString()));
			assertThat(status(target(client, branch, visibleId).request().put(Entity.json(new ObjectProperty().setName("Visible in branch")))))
					.as("Status of update with view permission on branch").isEqualTo(Status.FORBIDDEN.getStatusCode());

			// with edit permission on the branch, the copy can be modified and is visible with the permissions of the original
			operate(() -> PermHandler.setPermissions(Branch.TYPE_BRANCH, branch.getId(), Arrays.asList(subGroup), PermHandler.FULL_PERM));
			update(client, branch, visibleId, new ObjectProperty().setName("Visible in branch"));
			ObjectProperty copy = get(client, branch, visibleId);
			assertThat(copy.getId()).as("ID of copy").isNotEqualTo(visibleId);
			assertThat(get(client, branch, copy.getId()).getName()).as("Name of copy").isEqualTo("Visible in branch");
			assertThat(listKeywords(client, branch)).as("Keywords visible in branch").containsExactly(keyword("visible"));
			assertThat(status(target(client, branch, hidden.getId()).request().get())).as("Status of get of hidden definition in branch")
					.isEqualTo(Status.FORBIDDEN.getStatusCode());
		}
		int copyPermCount = supply(() -> DBUtils.select(
				"SELECT COUNT(*) c FROM perm WHERE o_type = ? AND o_id IN (SELECT objtag_id FROM objprop WHERE branch_id != 0)",
				ps -> ps.setInt(1, ObjectTagDefinition.TYPE_OBJTAG_DEF), DBUtils.firstInt("c")));
		assertThat(copyPermCount).as("Number of permission entries of copies").isEqualTo(0);
	}

	/**
	 * Test linking definitions to nodes in a branch: only definitions created in the branch can be linked, the links become effective with the merge.
	 * Copies use the nodes of their original.
	 * @throws Exception
	 */
	@Test
	public void testLinkInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ObjectProperty linked = create(client, null, "linked", "Linked", true);
			assertThat(status(link(client, null, linked.getId(), true))).as("Status of linking in default branch").isEqualTo(Status.OK.getStatusCode());
			update(client, branch, linked.getId(), new ObjectProperty().setName("Linked in branch"));
			assertThat(nodeIds(client, branch, linked.getId())).as("Nodes of copy").containsExactly(node.getId());

			assertThat(status(link(client, branch, linked.getId(), false))).as("Status of unlinking a definition of the default branch in the branch")
					.isEqualTo(Status.BAD_REQUEST.getStatusCode());

			ObjectProperty created = create(client, branch, "created", "Created", true);
			assertThat(status(link(client, branch, created.getId(), true))).as("Status of linking in branch").isEqualTo(Status.OK.getStatusCode());
			assertThat(nodeIds(client, branch, created.getId())).as("Nodes of created definition in branch").containsExactly(node.getId());

			Page before = createTestPage("[<node object." + PREFIX + "created>]");
			assertThat(instanceCount(before, "created")).as("Number of object tags of linked definition of the branch").isEqualTo(0);

			assertMergeSuccess(client, branch);

			assertThat(nodeIds(client, null, linked.getId())).as("Nodes of merged definition").containsExactly(node.getId());
			assertThat(nodeIds(client, null, created.getId())).as("Nodes of created definition after merge").containsExactly(node.getId());
		}

		Page after = createTestPage("[<node object." + PREFIX + "created>]");
		assertThat(instanceCount(after, "created")).as("Number of object tags of merged linked definition").isEqualTo(1);
	}

	/**
	 * Test that setting a construct copy of the branch as construct of a definition stores the ID of the original construct
	 * @throws Exception
	 */
	@Test
	public void testConstructCopy() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Construct constructModel = new com.gentics.contentnode.rest.model.Construct();
			constructModel.setDescription("modified in branch");
			Response rawResponse = client.get().base().path("construct").path(Integer.toString(otherConstructId)).queryParam("branch", branch.getId())
					.request().put(Entity.entity(constructModel, MediaType.APPLICATION_JSON_TYPE));
			assertThat(status(rawResponse)).as("Status of construct update in branch").isEqualTo(Status.OK.getStatusCode());
			ConstructLoadResponse constructResponse = client.get().base().path("construct").path(Integer.toString(otherConstructId))
					.queryParam("branch", branch.getId()).request().get(ConstructLoadResponse.class);
			client.get().assertResponse(constructResponse);
			int constructCopyId = constructResponse.getConstruct().getId();
			assertThat(constructCopyId).as("ID of construct copy").isNotEqualTo(otherConstructId);

			ObjectProperty created = create(client, branch, "created", "Created");
			update(client, branch, created.getId(), new ObjectProperty().setConstructId(constructCopyId));
			assertThat(get(client, branch, created.getId()).getConstructId()).as("Construct of definition").isEqualTo(otherConstructId);
		}
	}

	/**
	 * Test that object tags are filtered by the node restriction of their definition as visible in the branch
	 * @throws Exception
	 */
	@Test
	public void testRenderRestrictedInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ObjectProperty def = create(client, null, "render", "Render");
			Page page = createTestPage("[<node object." + PREFIX + "render>]");
			setValue(page, "render", "VALUE");

			update(client, branch, def.getId(), new ObjectProperty().setRestricted(true));

			assertThat(objectTagNames(page, null)).as("Object tags without branch").contains(PREFIX + "render");
			assertThat(objectTagNames(page, branch)).as("Object tags in branch").doesNotContain(PREFIX + "render");
			assertThat(render(client, null, page)).as("Rendered without branch").isEqualTo("[VALUE]");
			assertThat(render(client, branch, page)).as("Rendered in branch").isEqualTo("[]");
		}
	}

	/**
	 * Test that object tags, whose definition was deleted in the branch, are not available in the branch
	 * @throws Exception
	 */
	@Test
	public void testRenderDeletedInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ObjectProperty def = create(client, null, "render", "Render");
			Page page = createTestPage("[<node object." + PREFIX + "render>]");
			setValue(page, "render", "VALUE");

			assertThat(status(target(client, branch, def.getId()).request().delete())).as("Status of deletion").isEqualTo(Status.OK.getStatusCode());

			assertThat(objectTagNames(page, null)).as("Object tags without branch").contains(PREFIX + "render");
			assertThat(objectTagNames(page, branch)).as("Object tags in branch").doesNotContain(PREFIX + "render");
			assertThat(render(client, null, page)).as("Rendered without branch").isEqualTo("[VALUE]");
			assertThat(render(client, branch, page)).as("Rendered in branch").isEqualTo("[]");
		}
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
	 * Get the target for the object property resource
	 * @param client client
	 * @param branch optional branch
	 * @param id optional ID of the definition (null for the resource itself)
	 * @param path optional further path segments
	 * @return target
	 * @throws Exception
	 */
	protected static WebTarget target(LoggedInClient client, BranchModel branch, Integer id, String... path) throws Exception {
		WebTarget target = client.get().base().path(PATH);
		if (id != null) {
			target = target.path(Integer.toString(id));
		}
		for (String segment : path) {
			target = target.path(segment);
		}
		if (branch != null) {
			target = target.queryParam("branch", branch.getId());
		}
		return target;
	}

	/**
	 * Get the full keyword for the given short keyword
	 * @param shortKeyword short keyword (without prefixes)
	 * @return keyword (with "object." and the test prefix)
	 */
	protected static String keyword(String shortKeyword) {
		return "object." + PREFIX + shortKeyword;
	}

	/**
	 * Create the model of a definition for pages
	 * @param shortKeyword short keyword
	 * @param name name
	 * @return model
	 */
	protected static ObjectProperty model(String shortKeyword, String name) {
		return new ObjectProperty().setKeyword(PREFIX + shortKeyword).setName(name).setType(Page.TYPE_PAGE).setConstructId(constructId);
	}

	/**
	 * Create a definition for pages
	 * @param client client
	 * @param branch optional branch
	 * @param shortKeyword short keyword
	 * @param name name
	 * @return created definition
	 * @throws Exception
	 */
	protected static ObjectProperty create(LoggedInClient client, BranchModel branch, String shortKeyword, String name) throws Exception {
		return create(client, branch, shortKeyword, name, false);
	}

	/**
	 * Create a definition for pages
	 * @param client client
	 * @param branch optional branch
	 * @param shortKeyword short keyword
	 * @param name name
	 * @param restricted true to restrict the definition to linked nodes
	 * @return created definition
	 * @throws Exception
	 */
	protected static ObjectProperty create(LoggedInClient client, BranchModel branch, String shortKeyword, String name, boolean restricted)
			throws Exception {
		ObjectPropertyLoadResponse response = target(client, branch, null).request()
				.post(Entity.json(model(shortKeyword, name).setRestricted(restricted)), ObjectPropertyLoadResponse.class);
		client.get().assertResponse(response);
		return response.getObjectProperty();
	}

	/**
	 * Get the definition
	 * @param client client
	 * @param branch optional branch
	 * @param id ID
	 * @return definition
	 * @throws Exception
	 */
	protected static ObjectProperty get(LoggedInClient client, BranchModel branch, int id) throws Exception {
		ObjectPropertyLoadResponse response = target(client, branch, id).request().get(ObjectPropertyLoadResponse.class);
		client.get().assertResponse(response);
		return response.getObjectProperty();
	}

	/**
	 * Update the definition
	 * @param client client
	 * @param branch optional branch
	 * @param id ID
	 * @param model model containing the changes
	 * @throws Exception
	 */
	protected static void update(LoggedInClient client, BranchModel branch, int id, ObjectProperty model) throws Exception {
		Response rawResponse = target(client, branch, id).request().put(Entity.json(model));
		String body = rawResponse.readEntity(String.class);
		assertThat(rawResponse.getStatus()).as("Status of update (response: %s)", body).isEqualTo(Status.OK.getStatusCode());
	}

	/**
	 * List the keywords of the test definitions
	 * @param client client
	 * @param branch optional branch
	 * @return list of keywords
	 * @throws Exception
	 */
	protected static List<String> listKeywords(LoggedInClient client, BranchModel branch) throws Exception {
		ObjectPropertyListResponse response = target(client, branch, null).request().get(ObjectPropertyListResponse.class);
		client.get().assertResponse(response);
		return response.getItems().stream().map(ObjectProperty::getKeyword).filter(k -> k.startsWith("object." + PREFIX)).collect(Collectors.toList());
	}

	/**
	 * Link (or unlink) the definition to (from) the test node
	 * @param client client
	 * @param branch optional branch
	 * @param id definition ID
	 * @param add true to link, false to unlink
	 * @return response
	 * @throws Exception
	 */
	protected static Response link(LoggedInClient client, BranchModel branch, int id, boolean add) throws Exception {
		BulkLinkUpdateRequest request = new BulkLinkUpdateRequest().setIds(new HashSet<>(Arrays.asList(node.getId())))
				.setTargetIds(new HashSet<>(Arrays.asList(Integer.toString(id))));
		WebTarget target = client.get().base().path(PATH).path(add ? "link" : "unlink").path("nodes");
		if (branch != null) {
			target = target.queryParam("branch", branch.getId());
		}
		return target.request().post(Entity.json(request));
	}

	/**
	 * Get the IDs of the nodes linked to the definition
	 * @param client client
	 * @param branch optional branch
	 * @param id definition ID
	 * @return list of node IDs
	 * @throws Exception
	 */
	protected static List<Integer> nodeIds(LoggedInClient client, BranchModel branch, int id) throws Exception {
		NodeList response = target(client, branch, id, "nodes").request().get(NodeList.class);
		client.get().assertResponse(response);
		return response.getItems().stream().map(com.gentics.contentnode.rest.model.Node::getId).collect(Collectors.toList());
	}

	/**
	 * Create a page in the test node with a new template
	 * @param templateSource template source
	 * @return page
	 * @throws NodeException
	 */
	protected static Page createTestPage(String templateSource) throws NodeException {
		Page page = supply(() -> {
			Template template = createTemplate(node.getFolder(), templateSource, "Template");
			return createPage(node.getFolder(), template, "Page");
		});
		operate(t -> t.getObject(Page.class, page.getId()).unlock());
		return page;
	}

	/**
	 * Set the value of the object tag of the page
	 * @param page page
	 * @param shortKeyword short keyword of the definition
	 * @param value value
	 * @throws NodeException
	 */
	protected static void setValue(Page page, String shortKeyword, String value) throws NodeException {
		operate(t -> {
			Page editable = t.getObject(Page.class, page.getId(), true);
			ObjectTag tag = editable.getObjectTag(PREFIX + shortKeyword);
			assertThat(tag).as("Object tag " + shortKeyword).isNotNull();
			tag.getValues().getByKeyname(PART).setValueText(value);
			tag.setEnabled(true);
			editable.save();
			editable.unlock();
		});
	}

	/**
	 * Get the names of the object tags of the page (loaded with the given branch set)
	 * @param page page
	 * @param branch optional branch
	 * @return set of names (without "object.")
	 * @throws NodeException
	 */
	protected static Set<String> objectTagNames(Page page, BranchModel branch) throws NodeException {
		return supply(t -> {
			Branch nodeBranch = branch != null ? t.getObject(Branch.class, branch.getId()) : null;
			try (BranchTrx bTrx = new BranchTrx(nodeBranch)) {
				return new HashSet<>(t.getObject(Page.class, page.getId()).getObjectTags().keySet());
			}
		});
	}

	/**
	 * Render the page via REST
	 * @param client client
	 * @param branch optional branch
	 * @param page page
	 * @return rendered content
	 * @throws Exception
	 */
	protected static String render(LoggedInClient client, BranchModel branch, Page page) throws Exception {
		WebTarget target = client.get().base().path("page").path("render").path(Integer.toString(page.getId()));
		if (branch != null) {
			target = target.queryParam("branch", branch.getId());
		}
		PageRenderResponse response = target.request().get(PageRenderResponse.class);
		client.get().assertResponse(response);
		return response.getContent();
	}

	/**
	 * Count the object tags of the page for the definition
	 * @param page page
	 * @param shortKeyword short keyword
	 * @return number of object tags
	 * @throws NodeException
	 */
	protected static int instanceCount(Page page, String shortKeyword) throws NodeException {
		return supply(() -> DBUtils.select("SELECT COUNT(*) c FROM objtag WHERE obj_type = ? AND obj_id = ? AND name = ?", ps -> {
			ps.setInt(1, Page.TYPE_PAGE);
			ps.setInt(2, page.getId());
			ps.setString(3, keyword(shortKeyword));
		}, DBUtils.firstInt("c")));
	}

	/**
	 * Get a flag of the object tag of the page
	 * @param page page
	 * @param shortKeyword short keyword
	 * @param column column (required or inheritable)
	 * @return flag
	 * @throws NodeException
	 */
	protected static boolean instanceFlag(Page page, String shortKeyword, String column) throws NodeException {
		return supply(() -> DBUtils.select("SELECT " + column + " c FROM objtag WHERE obj_type = ? AND obj_id = ? AND name = ?", ps -> {
			ps.setInt(1, Page.TYPE_PAGE);
			ps.setInt(2, page.getId());
			ps.setString(3, keyword(shortKeyword));
		}, DBUtils.firstInt("c"))) != 0;
	}

	/**
	 * Get the construct ID of the object tag of the page
	 * @param page page
	 * @param shortKeyword short keyword
	 * @return construct ID
	 * @throws NodeException
	 */
	protected static int instanceConstructId(Page page, String shortKeyword) throws NodeException {
		return supply(() -> DBUtils.select("SELECT construct_id c FROM objtag WHERE obj_type = ? AND obj_id = ? AND name = ?", ps -> {
			ps.setInt(1, Page.TYPE_PAGE);
			ps.setInt(2, page.getId());
			ps.setString(3, keyword(shortKeyword));
		}, DBUtils.firstInt("c")));
	}

	/**
	 * Merge the branch
	 * @param client client
	 * @param branch branch
	 * @return response
	 * @throws Exception
	 */
	protected static Response merge(LoggedInClient client, BranchModel branch) throws Exception {
		return client.get().base().path("branch").path(Integer.toString(branch.getId())).path("merge").request().post(Entity.json(""));
	}

	/**
	 * Merge the branch and assert success
	 * @param client client
	 * @param branch branch
	 * @throws Exception
	 */
	protected static void assertMergeSuccess(LoggedInClient client, BranchModel branch) throws Exception {
		Response response = merge(client, branch);
		BranchMergeResponse mergeResponse = response.readEntity(BranchMergeResponse.class);
		assertThat(response.getStatus()).as("Status of merge (message: %s, conflicts: %s)", mergeResponse.getResponseInfo().getResponseMessage(),
				mergeResponse.getConflicts()).isEqualTo(Status.OK.getStatusCode());
	}

	/**
	 * Merge the branch and assert that exactly the given conflict is reported
	 * @param client client
	 * @param branch branch
	 * @param id expected ID
	 * @param keyword expected keyword
	 * @param reason expected reason
	 * @throws Exception
	 */
	protected static void assertMergeConflict(LoggedInClient client, BranchModel branch, int id, String keyword, Reason reason) throws Exception {
		Response response = merge(client, branch);
		assertThat(response.getStatus()).as("Status of merge").isEqualTo(Status.CONFLICT.getStatusCode());
		List<Conflict> conflicts = response.readEntity(BranchMergeResponse.class).getConflicts();
		assertThat(conflicts).as("Merge conflicts").hasSize(1);
		Conflict conflict = conflicts.get(0);
		assertThat(conflict.getType()).as("Conflict type").isEqualTo("objectproperty");
		assertThat(conflict.getId()).as("Conflict ID").isEqualTo(id);
		assertThat(conflict.getKeyword()).as("Conflict keyword").isEqualTo(keyword);
		assertThat(conflict.getReason()).as("Conflict reason").isEqualTo(reason);
	}

	/**
	 * Get the status of the response and close it
	 * @param response response
	 * @return status
	 */
	protected static int status(Response response) {
		int status = response.getStatus();
		response.close();
		return status;
	}

	/**
	 * Count the definitions of the branch
	 * @param branch branch
	 * @return number of rows
	 * @throws NodeException
	 */
	protected static int countBranchRows(BranchModel branch) throws NodeException {
		return supply(() -> DBUtils.select("SELECT COUNT(*) c FROM objprop WHERE branch_id = ?", ps -> ps.setInt(1, branch.getId()), DBUtils.firstInt("c")));
	}

	/**
	 * Count the permission entries of the definition
	 * @param id definition ID
	 * @return number of permission entries
	 * @throws NodeException
	 */
	protected static int permCount(int id) throws NodeException {
		return supply(() -> DBUtils.select("SELECT COUNT(*) c FROM perm WHERE o_type = ? AND o_id = ?", ps -> {
			ps.setInt(1, ObjectTagDefinition.TYPE_OBJTAG_DEF);
			ps.setInt(2, id);
		}, DBUtils.firstInt("c")));
	}
}
