package com.gentics.contentnode.tests.rest.branch;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.perm.PermHandler.PERM_CONTENTREPOSITORY_UPDATE;
import static com.gentics.contentnode.perm.PermHandler.PERM_VIEW;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createConstruct;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.getPartTypeId;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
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
import com.gentics.contentnode.factory.object.PortalImplementationFileFactory;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.PortalImplementation;
import com.gentics.contentnode.object.UserGroup;
import com.gentics.contentnode.object.parttype.ShortTextPartType;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.Permissions;
import com.gentics.contentnode.rest.model.BranchModel;
import com.gentics.contentnode.rest.model.Construct;
import com.gentics.contentnode.rest.model.Part;
import com.gentics.contentnode.rest.model.PortalImplementationFileModel;
import com.gentics.contentnode.rest.model.PortalImplementationListResponse;
import com.gentics.contentnode.rest.model.PortalImplementationModel;
import com.gentics.contentnode.rest.model.PortalImplementationModel.Type;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Conflict;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Reason;
import com.gentics.contentnode.rest.model.response.BranchResponse;
import com.gentics.contentnode.rest.model.response.ConstructLoadResponse;
import com.gentics.contentnode.rest.model.response.PortalImplementationFileResponse;
import com.gentics.contentnode.rest.model.response.PortalImplementationResponse;
import com.gentics.contentnode.runtime.ConfigurationValue;
import com.gentics.contentnode.testutils.Creator;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.RESTAppContext;
import com.gentics.contentnode.testutils.RESTAppContext.LoggedInClient;

/**
 * Test cases for handling Portal Implementations in branches (query parameter <code>branch</code> of the /portalimplementations endpoints and merging of branches)
 */
public class PortalImplementationBranchTest {
	private static DBTestContext testContext = new DBTestContext();

	private static RESTAppContext restContext = new RESTAppContext();

	@ClassRule
	public static RuleChain chain = RuleChain.outerRule(testContext).around(restContext);

	private final static String PATH = "portalimplementations";

	/**
	 * Prefix for the keywords of all constructs created in the tests
	 */
	private final static String CONSTRUCT_PREFIX = "pibranchtest";

	/**
	 * Admin user (member of the node group)
	 */
	private final static String ADMIN_LOGIN = "pibadmin";

	/**
	 * Restricted user (member of a subgroup of the node group)
	 */
	private final static String USER_LOGIN = "pibuser";

	private final static String PASSWORD = "test";

	private static UserGroup nodeGroup;

	private static UserGroup subGroup;

	private static Node node;

	@BeforeClass
	public static void setupOnce() throws NodeException {
		if (TransactionManager.getCurrentTransactionOrNull() != null) {
			TransactionManager.getCurrentTransaction().commit();
		}

		nodeGroup = supply(t -> t.getObject(UserGroup.class, 2));
		subGroup = supply(() -> Creator.createUsergroup("PI Branch Subgroup", "", nodeGroup));
		supply(() -> Creator.createUser(ADMIN_LOGIN, PASSWORD, "PI Branch", "Admin", "", Arrays.asList(nodeGroup)));
		supply(() -> Creator.createUser(USER_LOGIN, PASSWORD, "PI Branch", "User", "", Arrays.asList(subGroup)));

		node = supply(() -> createNode());

		operate(() -> {
			PermHandler.setPermissions(PortalImplementation.TYPE_PORTAL_IMPLEMENTATIONS, Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
			PermHandler.setPermissions(com.gentics.contentnode.object.Construct.TYPE_CONSTRUCTS_INTEGER, Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
			PermHandler.setPermissions(Node.TYPE_NODE, node.getFolder().getId(), Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
		});
	}

	@Before
	public void setup() throws NodeException {
		operate(t -> {
			for (Branch branch : t.getObjects(Branch.class, DBUtils.select("SELECT id FROM branch", DBUtils.IDS))) {
				branch.delete(true);
			}
			for (PortalImplementation impl : t.getObjects(PortalImplementation.class, DBUtils.select("SELECT id FROM portal_implementation", DBUtils.IDS))) {
				impl.delete(true);
			}
			for (com.gentics.contentnode.object.Construct construct : t.getObjects(com.gentics.contentnode.object.Construct.class,
					DBUtils.select("SELECT id FROM construct WHERE keyword LIKE '" + CONSTRUCT_PREFIX + "%'", DBUtils.IDS))) {
				construct.delete();
			}
		});

		// the subgroup may access the admin parts and view branches and portal implementations in general, but has no permissions on single objects
		operate(() -> {
			PermHandler.setPermissions(PermHandler.TYPE_ADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(PermHandler.TYPE_CONADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(Branch.TYPE_BRANCHES, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(PortalImplementation.TYPE_PORTAL_IMPLEMENTATIONS, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
		});
	}

	/**
	 * Test that a Portal Implementation created in a branch is only visible in the branch
	 * @throws Exception
	 */
	@Test
	public void testCreateInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			PortalImplementationModel created = create(client, branch, "new", "New");
			upload(client, branch, created.getId(), "index.php", "new");

			assertThat(listKeywords(client, null)).as("Portal Implementations in default branch").doesNotContain("new");
			assertThat(listKeywords(client, branch)).as("Portal Implementations in branch").contains("new");
			assertThat(status(target(client, null, created.getId()).request().get())).as("Status of get in default branch")
					.isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(download(client, branch, created.getId(), "index.php")).as("Contents in branch").isEqualTo("new");
		}
		assertThat(countBranchRows(branch)).as("Number of Portal Implementations in branch").isEqualTo(1);
	}

	/**
	 * Test that modifying a Portal Implementation in a branch copies it into the branch including all files, leaves the default branch unchanged,
	 * and that further modifications change the same copy
	 * @throws Exception
	 */
	@Test
	public void testUpdateInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			PortalImplementationModel impl = create(client, null, "portal", "Portal");
			upload(client, null, impl.getId(), "index.php", "index");
			upload(client, null, impl.getId(), "lib/util.php", "util");

			update(client, branch, impl.getId(), new PortalImplementationModel().setName("Portal in branch"));

			assertThat(get(client, null, impl.getId()).getName()).as("Name in default branch").isEqualTo("Portal");
			PortalImplementationModel inBranch = get(client, branch, impl.getId());
			assertThat(inBranch.getName()).as("Name in branch").isEqualTo("Portal in branch");
			assertThat(inBranch.getId()).as("ID in branch").isNotEqualTo(impl.getId());
			assertThat(get(client, branch, inBranch.getId()).getName()).as("Name in branch (by ID of copy)").isEqualTo("Portal in branch");

			// the files were copied
			assertThat(filePaths(client, branch, impl.getId())).as("Files in branch").containsExactly("index.php", "lib/util.php");
			assertThat(download(client, branch, impl.getId(), "lib/util.php")).as("Copied contents").isEqualTo("util");

			// changing the contents in the branch only changes the copy
			upload(client, branch, impl.getId(), "index.php", "index in branch");
			assertThat(download(client, branch, impl.getId(), "index.php")).as("Contents in branch").isEqualTo("index in branch");
			assertThat(download(client, null, impl.getId(), "index.php")).as("Contents in default branch").isEqualTo("index");

			assertThat(listNames(client, null)).as("Names in default branch").containsExactly("Portal");
			assertThat(listNames(client, branch)).as("Names in branch").containsExactly("Portal in branch");
		}
		assertThat(countBranchRows(branch)).as("Number of Portal Implementations in branch").isEqualTo(1);
	}

	/**
	 * Test merging modified files: changed contents, new, moved (also swapped) and deleted files. The files of the original keep their IDs.
	 * @throws Exception
	 */
	@Test
	public void testMergeFiles() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			PortalImplementationModel impl = create(client, null, "portal", "Portal");
			int indexId = upload(client, null, impl.getId(), "index.php", "index").getId();
			int aId = upload(client, null, impl.getId(), "a.txt", "A").getId();
			int bId = upload(client, null, impl.getId(), "b.txt", "B").getId();
			upload(client, null, impl.getId(), "old/obsolete.php", "obsolete");
			int movedId = upload(client, null, impl.getId(), "lib/moved.php", "moved").getId();

			upload(client, branch, impl.getId(), "index.php", "index in branch");
			upload(client, branch, impl.getId(), "new.php", "new");
			moveFile(client, branch, impl.getId(), "a.txt", "tmp.txt");
			moveFile(client, branch, impl.getId(), "b.txt", "a.txt");
			moveFile(client, branch, impl.getId(), "tmp.txt", "b.txt");
			deleteFolder(client, branch, impl.getId(), "old");
			moveFile(client, branch, impl.getId(), "lib/moved.php", "src/moved.php");
			update(client, branch, impl.getId(), new PortalImplementationModel().setKeyword("portal2").setName("Portal 2"));

			// default branch unchanged
			assertThat(contents(client, null, impl.getId())).as("Files in default branch before merge").containsExactly(
					"a.txt=A", "b.txt=B", "index.php=index", "lib/moved.php=moved", "old/obsolete.php=obsolete");

			assertMergeSuccess(client, branch);

			PortalImplementationModel merged = get(client, null, impl.getId());
			assertThat(merged.getKeyword()).as("Keyword after merge").isEqualTo("portal2");
			assertThat(merged.getName()).as("Name after merge").isEqualTo("Portal 2");
			assertThat(contents(client, null, impl.getId())).as("Files in default branch after merge").containsExactly(
					"a.txt=B", "b.txt=A", "index.php=index in branch", "new.php=new", "src/moved.php=moved");
			Map<String, Integer> ids = fileIds(client, null, impl.getId());
			assertThat(ids).as("File IDs after merge").containsEntry("index.php", indexId).containsEntry("a.txt", bId).containsEntry("b.txt", aId)
					.containsEntry("src/moved.php", movedId);
		}
		assertThat(countBranchRows(branch)).as("Number of Portal Implementations in branch after merge").isEqualTo(0);
		assertThat(countFileRows()).as("Number of files after merge").isEqualTo(5);
	}

	/**
	 * Test deleting a Portal Implementation in a branch and merging the deletion
	 * @throws Exception
	 */
	@Test
	public void testDeleteInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			PortalImplementationModel impl = create(client, null, "portal", "Portal");
			upload(client, null, impl.getId(), "index.php", "index");

			assertThat(status(target(client, branch, impl.getId()).request().delete())).as("Status of delete in branch")
					.isEqualTo(Status.NO_CONTENT.getStatusCode());

			assertThat(listKeywords(client, branch)).as("Portal Implementations in branch").doesNotContain("portal");
			assertThat(listKeywords(client, null)).as("Portal Implementations in default branch").contains("portal");
			assertThat(status(target(client, branch, impl.getId()).request().get())).as("Status of get in branch").isEqualTo(Status.NOT_FOUND.getStatusCode());

			// a new Portal Implementation with the same keyword and name can be created in the branch
			create(client, branch, "portal", "Portal");

			assertMergeSuccess(client, branch);

			assertThat(status(target(client, null, impl.getId()).request().get())).as("Status of get after merge").isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(listKeywords(client, null)).as("Portal Implementations in default branch after merge").containsExactly("portal");
		}
		assertThat(countBranchRows(branch)).as("Number of Portal Implementations in branch after merge").isEqualTo(0);
	}

	/**
	 * Test resetting modified, deleted and new Portal Implementations
	 * @throws Exception
	 */
	@Test
	public void testReset() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			PortalImplementationModel modified = create(client, null, "modified", "Modified");
			upload(client, null, modified.getId(), "index.php", "index");
			PortalImplementationModel deleted = create(client, null, "deleted", "Deleted");
			upload(client, branch, modified.getId(), "index.php", "index in branch");
			target(client, branch, deleted.getId()).request().delete().close();
			PortalImplementationModel created = create(client, branch, "created", "Created");

			for (int id : Arrays.asList(modified.getId(), deleted.getId(), created.getId())) {
				assertThat(status(target(client, branch, id, "reset").request().post(Entity.json("")))).as("Status of reset of %d", id)
						.isEqualTo(Status.NO_CONTENT.getStatusCode());
			}

			assertThat(download(client, branch, modified.getId(), "index.php")).as("Contents in branch after reset").isEqualTo("index");
			assertThat(listKeywords(client, branch)).as("Portal Implementations in branch after reset").containsOnly("modified", "deleted");

			assertThat(status(target(client, null, modified.getId(), "reset").request().post(Entity.json("")))).as("Status of reset without branch")
					.isEqualTo(Status.BAD_REQUEST.getStatusCode());
		}
		assertThat(countBranchRows(branch)).as("Number of Portal Implementations in branch after reset").isEqualTo(0);
		assertThat(countFileRows()).as("Number of files after reset").isEqualTo(1);
	}

	/**
	 * Test the conflict "modified" and resolving it by keeping the modification in the branch. Files added in the default branch are adopted into the copy.
	 * @throws Exception
	 */
	@Test
	public void testConflictModifiedAndKeep() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			PortalImplementationModel impl = create(client, null, "portal", "Portal");
			upload(client, null, impl.getId(), "index.php", "index");
			upload(client, null, impl.getId(), "deleted.php", "deleted");

			upload(client, branch, impl.getId(), "index.php", "index in branch");
			deleteFile(client, branch, impl.getId(), "deleted.php");

			// modify in the default branch
			upload(client, null, impl.getId(), "added.php", "added");

			assertMergeConflict(client, branch, impl.getId(), "portal", Reason.modified);

			PortalImplementationResponse kept = target(client, branch, impl.getId(), "keep").request().post(Entity.json(""), PortalImplementationResponse.class);
			client.get().assertResponse(kept);

			// the added file is adopted, the file deleted in the branch is not restored
			assertThat(contents(client, branch, impl.getId())).as("Files in branch after keep").containsExactly("added.php=added", "index.php=index in branch");

			assertMergeSuccess(client, branch);
			assertThat(contents(client, null, impl.getId())).as("Files after merge").containsExactly("added.php=added", "index.php=index in branch");
		}
	}

	/**
	 * Test the conflict "deleted" and resolving it by keeping the copy, which becomes a new Portal Implementation
	 * @throws Exception
	 */
	@Test
	public void testConflictDeletedAndKeep() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			PortalImplementationModel impl = create(client, null, "portal", "Portal");
			upload(client, null, impl.getId(), "index.php", "index");
			upload(client, branch, impl.getId(), "index.php", "index in branch");
			int copyId = get(client, branch, impl.getId()).getId();

			target(client, null, impl.getId()).request().delete().close();

			assertMergeConflict(client, branch, impl.getId(), "portal", Reason.deleted);

			// keeping is done with the ID of the deleted original (as reported in the conflict)
			PortalImplementationResponse kept = target(client, branch, impl.getId(), "keep").request().post(Entity.json(""), PortalImplementationResponse.class);
			client.get().assertResponse(kept);
			assertThat(kept.getPortalImplementation().getId()).as("ID of kept Portal Implementation").isEqualTo(copyId);

			assertMergeSuccess(client, branch);
			assertThat(get(client, null, copyId).getKeyword()).as("Keyword of merged Portal Implementation").isEqualTo("portal");
			assertThat(contents(client, null, copyId)).as("Files after merge").containsExactly("index.php=index in branch");
		}
	}

	/**
	 * Test the conflict "duplicate" for keywords and names
	 * @throws Exception
	 */
	@Test
	public void testConflictDuplicate() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			PortalImplementationModel keywordDup = create(client, branch, "samekeyword", "Branch name");
			create(client, null, "samekeyword", "Default name");

			assertMergeConflict(client, branch, keywordDup.getId(), "samekeyword", Reason.duplicate);

			target(client, branch, keywordDup.getId(), "reset").request().post(Entity.json("")).close();
			PortalImplementationModel nameDup = create(client, branch, "otherkeyword", "Same name");
			create(client, null, "defaultkeyword", "Same name");

			assertMergeConflict(client, branch, nameDup.getId(), "otherkeyword", Reason.duplicate);
		}
	}

	/**
	 * Test that conflicts of other object types prevent merging Portal Implementations
	 * @throws Exception
	 */
	@Test
	public void testMergeIsAtomic() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			PortalImplementationModel impl = create(client, null, "portal", "Portal");
			update(client, branch, impl.getId(), new PortalImplementationModel().setName("Portal in branch"));

			// a construct created in the branch, which gets a duplicate in the default branch
			int partTypeId = supply(() -> getPartTypeId(ShortTextPartType.class));
			List<Part> parts = new ArrayList<>();
			parts.add(new Part().setKeyword("text").setName("text").setTypeId(partTypeId).setEditable(true).setPartOrder(1));
			ConstructLoadResponse constructResponse = client.get().base().path("construct").queryParam("branch", branch.getId()).queryParam("nodeId", node.getId())
					.request().post(Entity.json(new Construct().setKeyword(CONSTRUCT_PREFIX + "_dup").setName(CONSTRUCT_PREFIX + "_dup").setParts(parts)),
							ConstructLoadResponse.class);
			client.get().assertResponse(constructResponse);
			supply(() -> createConstruct(node, ShortTextPartType.class, CONSTRUCT_PREFIX + "_dup", "text"));

			Response response = merge(client, branch);
			assertThat(response.getStatus()).as("Status of merge").isEqualTo(Status.CONFLICT.getStatusCode());
			List<Conflict> conflicts = response.readEntity(BranchMergeResponse.class).getConflicts();
			assertThat(conflicts).as("Merge conflicts").hasSize(1);
			assertThat(conflicts.get(0).getType()).as("Conflict type").isEqualTo("construct");

			assertThat(get(client, null, impl.getId()).getName()).as("Name in default branch after rejected merge").isEqualTo("Portal");
		}
		assertThat(countBranchRows(branch)).as("Number of Portal Implementations in branch after rejected merge").isEqualTo(1);
	}

	/**
	 * Test that deleting a branch removes its Portal Implementations including the contents of the files
	 * @throws Exception
	 */
	@Test
	public void testDeleteBranch() throws Exception {
		BranchModel branch = createBranch("Feature");
		List<Integer> branchFileIds = new ArrayList<>();

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			PortalImplementationModel impl = create(client, null, "portal", "Portal");
			upload(client, null, impl.getId(), "index.php", "index");
			upload(client, branch, impl.getId(), "index.php", "index in branch");
			PortalImplementationModel created = create(client, branch, "created", "Created");
			upload(client, branch, created.getId(), "new.php", "new");
			branchFileIds.addAll(fileIds(client, branch, impl.getId()).values());
			branchFileIds.addAll(fileIds(client, branch, created.getId()).values());

			Response response = client.get().base().path("branch").path(Integer.toString(branch.getId())).request().delete();
			assertThat(response.getStatus()).as("Status of branch deletion").isEqualTo(Status.NO_CONTENT.getStatusCode());
			response.close();

			assertThat(contents(client, null, impl.getId())).as("Files in default branch").containsExactly("index.php=index");
		}
		assertThat(countBranchRows(branch)).as("Number of Portal Implementations in deleted branch").isEqualTo(0);
		assertThat(countFileRows()).as("Number of files").isEqualTo(1);
		assertThat(branchFileIds).as("Files of the branch").hasSize(2);
		for (int fileId : branchFileIds) {
			assertThat(binFile(fileId)).as("Contents of file %d", fileId).doesNotExist();
		}
	}

	/**
	 * Test that the copy uses the permissions of the original, and that the permissions on the branch are required
	 * @throws Exception
	 */
	@Test
	public void testPermissions() throws Exception {
		BranchModel branch = createBranch("Feature");
		PortalImplementationModel impl;
		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			impl = create(client, null, "portal", "Portal");
			upload(client, null, impl.getId(), "index.php", "index");
		}
		int implId = impl.getId();
		operate(() -> PermHandler.setPermissions(PortalImplementation.TYPE_PORTAL_IMPLEMENTATION, implId, Arrays.asList(subGroup),
				Permissions.get(PERM_VIEW, PERM_CONTENTREPOSITORY_UPDATE).toString()));

		try (LoggedInClient client = restContext.client(USER_LOGIN, PASSWORD)) {
			// without permissions on the branch
			assertThat(status(target(client, branch, implId).request().get())).as("Status of get without permission on branch")
					.isEqualTo(Status.FORBIDDEN.getStatusCode());

			// view permission on the branch is not sufficient for modifications
			operate(() -> PermHandler.setPermissions(Branch.TYPE_BRANCH, branch.getId(), Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString()));
			assertThat(status(target(client, branch, implId).request().put(Entity.json(new PortalImplementationModel().setName("Changed")))))
					.as("Status of update with view permission on branch").isEqualTo(Status.FORBIDDEN.getStatusCode());

			// with edit permission on the branch, the copy can be modified with the permissions on the original
			operate(() -> PermHandler.setPermissions(Branch.TYPE_BRANCH, branch.getId(), Arrays.asList(subGroup), PermHandler.FULL_PERM));
			update(client, branch, implId, new PortalImplementationModel().setName("Changed"));
			int copyId = get(client, branch, implId).getId();
			assertThat(get(client, branch, copyId).getName()).as("Name of copy").isEqualTo("Changed");
			assertThat(download(client, branch, copyId, "index.php")).as("Contents of copy").isEqualTo("index");

			assertThat(status(target(client, null, implId).queryParam("branch", "Unknown branch").request().get())).as("Status of get in unknown branch")
					.isEqualTo(Status.NOT_FOUND.getStatusCode());
		}
		int copyPermCount = supply(() -> DBUtils.select(
				"SELECT COUNT(*) c FROM perm WHERE o_type = ? AND o_id IN (SELECT id FROM portal_implementation WHERE branch_id != 0)",
				ps -> ps.setInt(1, PortalImplementation.TYPE_PORTAL_IMPLEMENTATION), rs -> {
					rs.next();
					return rs.getInt("c");
				}));
		assertThat(copyPermCount).as("Number of permission entries of copies").isEqualTo(0);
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
	 * Get the target for the portal implementation resource
	 * @param client client
	 * @param branch optional branch
	 * @param id optional ID of the Portal Implementation (null for the resource itself)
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
	 * Create a Portal Implementation
	 * @param client client
	 * @param branch optional branch
	 * @param keyword keyword
	 * @param name name
	 * @return created Portal Implementation
	 * @throws Exception
	 */
	protected static PortalImplementationModel create(LoggedInClient client, BranchModel branch, String keyword, String name) throws Exception {
		PortalImplementationResponse response = target(client, branch, null).request()
				.post(Entity.json(new PortalImplementationModel().setKeyword(keyword).setName(name).setType(Type.PHP)), PortalImplementationResponse.class);
		client.get().assertResponse(response);
		return response.getPortalImplementation();
	}

	/**
	 * Get the Portal Implementation
	 * @param client client
	 * @param branch optional branch
	 * @param id ID
	 * @return Portal Implementation
	 * @throws Exception
	 */
	protected static PortalImplementationModel get(LoggedInClient client, BranchModel branch, int id) throws Exception {
		PortalImplementationResponse response = target(client, branch, id).request().get(PortalImplementationResponse.class);
		client.get().assertResponse(response);
		return response.getPortalImplementation();
	}

	/**
	 * Update the Portal Implementation
	 * @param client client
	 * @param branch optional branch
	 * @param id ID
	 * @param model model with the changed attributes
	 * @throws Exception
	 */
	protected static void update(LoggedInClient client, BranchModel branch, int id, PortalImplementationModel model) throws Exception {
		PortalImplementationResponse response = target(client, branch, id).request().put(Entity.json(model), PortalImplementationResponse.class);
		client.get().assertResponse(response);
	}

	/**
	 * Upload the contents of a file
	 * @param client client
	 * @param branch optional branch
	 * @param id ID of the Portal Implementation
	 * @param path path of the file
	 * @param contents contents
	 * @return file
	 * @throws Exception
	 */
	protected static PortalImplementationFileModel upload(LoggedInClient client, BranchModel branch, int id, String path, String contents) throws Exception {
		PortalImplementationFileResponse response = target(client, branch, id, "content", path).request()
				.put(Entity.entity(contents.getBytes(StandardCharsets.UTF_8), "text/plain"), PortalImplementationFileResponse.class);
		client.get().assertResponse(response);
		return response.getFile();
	}

	/**
	 * Download the contents of a file
	 * @param client client
	 * @param branch optional branch
	 * @param id ID of the Portal Implementation
	 * @param path path of the file
	 * @return contents
	 * @throws Exception
	 */
	protected static String download(LoggedInClient client, BranchModel branch, int id, String path) throws Exception {
		return new String(target(client, branch, id, "content", path).request().get(byte[].class), StandardCharsets.UTF_8);
	}

	/**
	 * Move a file
	 * @param client client
	 * @param branch optional branch
	 * @param id ID of the Portal Implementation
	 * @param from current path
	 * @param to new path
	 * @throws Exception
	 */
	protected static void moveFile(LoggedInClient client, BranchModel branch, int id, String from, String to) throws Exception {
		PortalImplementationFileResponse response = target(client, branch, id, "files", from).request()
				.put(Entity.json(new PortalImplementationFileModel().setPath(to)), PortalImplementationFileResponse.class);
		client.get().assertResponse(response);
	}

	/**
	 * Delete a file
	 * @param client client
	 * @param branch optional branch
	 * @param id ID of the Portal Implementation
	 * @param path path of the file
	 * @throws Exception
	 */
	protected static void deleteFile(LoggedInClient client, BranchModel branch, int id, String path) throws Exception {
		assertThat(status(target(client, branch, id, "files", path).request().delete())).as("Status of file deletion").isEqualTo(Status.NO_CONTENT.getStatusCode());
	}

	/**
	 * Delete a folder
	 * @param client client
	 * @param branch optional branch
	 * @param id ID of the Portal Implementation
	 * @param path path of the folder
	 * @throws Exception
	 */
	protected static void deleteFolder(LoggedInClient client, BranchModel branch, int id, String path) throws Exception {
		assertThat(status(target(client, branch, id, "folders", path).request().delete())).as("Status of folder deletion")
				.isEqualTo(Status.NO_CONTENT.getStatusCode());
	}

	/**
	 * Get the paths of all files (sorted)
	 * @param client client
	 * @param branch optional branch
	 * @param id ID of the Portal Implementation
	 * @return sorted list of paths
	 * @throws Exception
	 */
	protected static List<String> filePaths(LoggedInClient client, BranchModel branch, int id) throws Exception {
		return new ArrayList<>(fileIds(client, branch, id).keySet());
	}

	/**
	 * Get the IDs of all files by path
	 * @param client client
	 * @param branch optional branch
	 * @param id ID of the Portal Implementation
	 * @return sorted map of paths to file IDs
	 * @throws Exception
	 */
	protected static Map<String, Integer> fileIds(LoggedInClient client, BranchModel branch, int id) throws Exception {
		com.gentics.contentnode.rest.model.PortalImplementationFileListResponse response = target(client, branch, id, "files").request()
				.get(com.gentics.contentnode.rest.model.PortalImplementationFileListResponse.class);
		client.get().assertResponse(response);
		Map<String, Integer> ids = new TreeMap<>();
		for (PortalImplementationFileModel file : response.getItems()) {
			ids.put(file.getPath(), file.getId());
		}
		return ids;
	}

	/**
	 * Get all files with their contents as "path=contents" (sorted by path)
	 * @param client client
	 * @param branch optional branch
	 * @param id ID of the Portal Implementation
	 * @return sorted list
	 * @throws Exception
	 */
	protected static List<String> contents(LoggedInClient client, BranchModel branch, int id) throws Exception {
		List<String> result = new ArrayList<>();
		for (String path : filePaths(client, branch, id)) {
			result.add(path + "=" + download(client, branch, id, path));
		}
		return result;
	}

	/**
	 * List the keywords of the Portal Implementations
	 * @param client client
	 * @param branch optional branch
	 * @return list of keywords
	 * @throws Exception
	 */
	protected static List<String> listKeywords(LoggedInClient client, BranchModel branch) throws Exception {
		return list(client, branch).stream().map(PortalImplementationModel::getKeyword).collect(Collectors.toList());
	}

	/**
	 * List the names of the Portal Implementations
	 * @param client client
	 * @param branch optional branch
	 * @return list of names
	 * @throws Exception
	 */
	protected static List<String> listNames(LoggedInClient client, BranchModel branch) throws Exception {
		return list(client, branch).stream().map(PortalImplementationModel::getName).collect(Collectors.toList());
	}

	/**
	 * List the Portal Implementations
	 * @param client client
	 * @param branch optional branch
	 * @return list
	 * @throws Exception
	 */
	protected static List<PortalImplementationModel> list(LoggedInClient client, BranchModel branch) throws Exception {
		PortalImplementationListResponse response = target(client, branch, null).request().get(PortalImplementationListResponse.class);
		client.get().assertResponse(response);
		return response.getItems();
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
		assertThat(conflict.getType()).as("Conflict type").isEqualTo("portalimplementation");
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
	 * Count the Portal Implementations of the branch
	 * @param branch branch
	 * @return number of rows
	 * @throws NodeException
	 */
	protected static int countBranchRows(BranchModel branch) throws NodeException {
		return supply(() -> DBUtils.select("SELECT id FROM portal_implementation WHERE branch_id = ?", ps -> ps.setInt(1, branch.getId()), DBUtils.IDS).size());
	}

	/**
	 * Count all files of all Portal Implementations
	 * @return number of rows
	 * @throws NodeException
	 */
	protected static int countFileRows() throws NodeException {
		return supply(() -> DBUtils.select("SELECT id FROM portal_implementation_file", DBUtils.IDS).size());
	}

	/**
	 * Get the file holding the contents
	 * @param fileId file ID
	 * @return file
	 */
	protected static File binFile(int fileId) {
		return new File(new File(ConfigurationValue.DBFILES_PATH.get(), PortalImplementationFileFactory.DBFILES_SUBFOLDER), fileId + ".bin");
	}
}
