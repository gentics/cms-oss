package com.gentics.contentnode.tests.rest.branch;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.perm.PermHandler.PERM_VIEW;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.getPartTypeId;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.Arrays;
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
import com.gentics.contentnode.branch.BranchTrx;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.etc.Feature;
import com.gentics.contentnode.factory.FeatureClosure;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.Datasource;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.UserGroup;
import com.gentics.contentnode.object.parttype.SingleSelectPartType;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.Permissions;
import com.gentics.contentnode.rest.model.BranchModel;
import com.gentics.contentnode.rest.model.Construct;
import com.gentics.contentnode.rest.model.DatasourceEntryModel;
import com.gentics.contentnode.rest.model.DatasourceType;
import com.gentics.contentnode.rest.model.Part;
import com.gentics.contentnode.rest.model.SelectSetting;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Conflict;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Reason;
import com.gentics.contentnode.rest.model.response.BranchResponse;
import com.gentics.contentnode.rest.model.response.ConstructLoadResponse;
import com.gentics.contentnode.rest.model.response.DatasourceEntryListResponse;
import com.gentics.contentnode.rest.model.response.DatasourceEntryResponse;
import com.gentics.contentnode.rest.model.response.DatasourceLoadResponse;
import com.gentics.contentnode.rest.model.response.PagedDatasourceListResponse;
import com.gentics.contentnode.testutils.Creator;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.RESTAppContext;
import com.gentics.contentnode.testutils.RESTAppContext.LoggedInClient;

/**
 * Test cases for handling datasources in branches (query parameter <code>branch</code> of the /datasource endpoints and merging of branches)
 */
public class DatasourceBranchTest {
	private static DBTestContext testContext = new DBTestContext();

	private static RESTAppContext restContext = new RESTAppContext();

	@ClassRule
	public static RuleChain chain = RuleChain.outerRule(testContext).around(restContext);

	private final static String PATH = "datasource";

	/**
	 * Prefix for the keywords of all constructs created in the tests
	 */
	private final static String CONSTRUCT_PREFIX = "dsbranchtest";

	/**
	 * Admin user (member of the node group)
	 */
	private final static String ADMIN_LOGIN = "dsbadmin";

	/**
	 * Restricted user (member of a subgroup of the node group)
	 */
	private final static String USER_LOGIN = "dsbuser";

	private final static String PASSWORD = "test";

	private static UserGroup nodeGroup;

	private static UserGroup subGroup;

	private static Node node;

	/**
	 * Highest datasource ID before the tests (datasources of the test data are not removed between the tests)
	 */
	private static int maxDatasourceId;

	@BeforeClass
	public static void setupOnce() throws NodeException {
		if (TransactionManager.getCurrentTransactionOrNull() != null) {
			TransactionManager.getCurrentTransaction().commit();
		}

		nodeGroup = supply(t -> t.getObject(UserGroup.class, 2));
		subGroup = supply(() -> Creator.createUsergroup("DS Branch Subgroup", "", nodeGroup));
		supply(() -> Creator.createUser(ADMIN_LOGIN, PASSWORD, "DS Branch", "Admin", "", Arrays.asList(nodeGroup)));
		supply(() -> Creator.createUser(USER_LOGIN, PASSWORD, "DS Branch", "User", "", Arrays.asList(subGroup)));

		node = supply(() -> createNode());
		maxDatasourceId = supply(() -> DBUtils.select("SELECT MAX(id) c FROM datasource", DBUtils.firstInt("c")));

		operate(() -> {
			PermHandler.setPermissions(Datasource.TYPE_DATASOURCE, Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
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
			for (com.gentics.contentnode.object.Construct construct : t.getObjects(com.gentics.contentnode.object.Construct.class,
					DBUtils.select("SELECT id FROM construct WHERE keyword LIKE '" + CONSTRUCT_PREFIX + "%'", DBUtils.IDS))) {
				construct.delete();
			}
			for (Datasource datasource : t.getObjects(Datasource.class, DBUtils.select("SELECT id FROM datasource WHERE id > ?", ps -> ps.setInt(1, maxDatasourceId), DBUtils.IDS))) {
				datasource.delete(true);
			}
		});

		// the subgroup may access the admin parts and view branches and datasources in general
		operate(() -> {
			PermHandler.setPermissions(PermHandler.TYPE_ADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(PermHandler.TYPE_CONADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(Branch.TYPE_BRANCHES, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(Datasource.TYPE_DATASOURCE, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
		});
	}

	/**
	 * Test that a datasource created in a branch is only visible in the branch
	 * @throws Exception
	 */
	@Test
	public void testCreateInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Datasource created = create(client, branch, "New");
			addEntry(client, branch, created.getId(), "a", "A");

			assertThat(listNames(client, null)).as("Datasources in default branch").doesNotContain("New");
			assertThat(listNames(client, branch)).as("Datasources in branch").contains("New");
			assertThat(status(target(client, null, created.getId()).request().get())).as("Status of get in default branch")
					.isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(entries(client, branch, created.getId())).as("Entries in branch").containsExactly("1:a=A");
		}
		assertThat(countBranchRows(branch)).as("Number of datasources in branch").isEqualTo(1);
	}

	/**
	 * Test that modifying a datasource in a branch copies it (with all entries and their dsids) into the branch, keeps its name,
	 * leaves the default branch unchanged, and that further modifications change the same copy
	 * @throws Exception
	 */
	@Test
	public void testUpdateInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Datasource ds = create(client, null, "Colors");
			addEntry(client, null, ds.getId(), "red", "Red");
			addEntry(client, null, ds.getId(), "green", "Green");

			addEntry(client, branch, ds.getId(), "blue", "Blue");

			assertThat(entries(client, null, ds.getId())).as("Entries in default branch").containsExactly("1:red=Red", "2:green=Green");
			assertThat(entries(client, branch, ds.getId())).as("Entries in branch").containsExactly("1:red=Red", "2:green=Green", "3:blue=Blue");

			com.gentics.contentnode.rest.model.Datasource inBranch = get(client, branch, ds.getId());
			assertThat(inBranch.getId()).as("ID in branch").isNotEqualTo(ds.getId());
			assertThat(inBranch.getName()).as("Name of copy").isEqualTo("Colors");

			update(client, branch, ds.getId(), new com.gentics.contentnode.rest.model.Datasource().setName("Colors in branch"));
			assertThat(get(client, branch, inBranch.getId()).getName()).as("Name in branch (by ID of copy)").isEqualTo("Colors in branch");
			assertThat(listNames(client, null)).as("Names in default branch").containsExactly("Colors");
			assertThat(listNames(client, branch)).as("Names in branch").containsExactly("Colors in branch");
		}
		assertThat(countBranchRows(branch)).as("Number of datasources in branch").isEqualTo(1);
	}

	/**
	 * Test that the entries of a copy can be addressed with the IDs of the entries of the original
	 * @throws Exception
	 */
	@Test
	public void testEntryIdsOfOriginal() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Datasource ds = create(client, null, "Colors");
			int redId = addEntry(client, null, ds.getId(), "red", "Red").getId();
			int greenId = addEntry(client, null, ds.getId(), "green", "Green").getId();
			int blueId = addEntry(client, null, ds.getId(), "blue", "Blue").getId();

			// the first modification creates the copy
			DatasourceEntryResponse updated = target(client, branch, ds.getId(), "entries", Integer.toString(redId)).request()
					.put(Entity.json(new DatasourceEntryModel().setValue("Rot")), DatasourceEntryResponse.class);
			client.get().assertResponse(updated);
			assertThat(updated.getEntry().getId()).as("ID of updated entry").isNotEqualTo(redId);

			DatasourceEntryResponse fetched = target(client, branch, ds.getId(), "entries", Integer.toString(redId)).request()
					.get(DatasourceEntryResponse.class);
			client.get().assertResponse(fetched);
			assertThat(fetched.getEntry().getValue()).as("Entry fetched with ID of original").isEqualTo("Rot");

			assertThat(status(target(client, branch, ds.getId(), "entries", Integer.toString(greenId)).request().delete()))
					.as("Status of deleting entry with ID of original").isEqualTo(Status.NO_CONTENT.getStatusCode());

			List<DatasourceEntryModel> list = new ArrayList<>();
			list.add(new DatasourceEntryModel().setId(blueId).setKey("blue").setValue("Blau"));
			list.add(new DatasourceEntryModel().setId(redId).setKey("red").setValue("Rot"));
			DatasourceEntryListResponse listResponse = target(client, branch, ds.getId(), "entries").request().put(Entity.json(list),
					DatasourceEntryListResponse.class);
			client.get().assertResponse(listResponse);

			assertThat(entries(client, branch, ds.getId())).as("Entries in branch").containsExactly("3:blue=Blau", "1:red=Rot");
			assertThat(entries(client, null, ds.getId())).as("Entries in default branch").containsExactly("1:red=Red", "2:green=Green", "3:blue=Blue");
		}
	}

	/**
	 * Test deleting datasources in a branch
	 * @throws Exception
	 */
	@Test
	public void testDeleteInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Datasource unchanged = create(client, null, "Unchanged");
			com.gentics.contentnode.rest.model.Datasource modified = create(client, null, "Modified");
			addEntry(client, branch, modified.getId(), "a", "A");
			com.gentics.contentnode.rest.model.Datasource created = create(client, branch, "Created");

			for (int id : Arrays.asList(unchanged.getId(), modified.getId(), created.getId())) {
				assertThat(status(target(client, branch, id).request().delete())).as("Status of deletion of %d", id).isEqualTo(Status.NO_CONTENT.getStatusCode());
				assertThat(status(target(client, branch, id).request().get())).as("Status of get of %d in branch", id)
						.isEqualTo(Status.NOT_FOUND.getStatusCode());
			}

			assertThat(listNames(client, branch)).as("Datasources in branch").isEmpty();
			assertThat(listNames(client, null)).as("Datasources in default branch").containsExactlyInAnyOrder("Unchanged", "Modified");
		}
		assertThat(countBranchRows(branch)).as("Number of deletion markers in branch").isEqualTo(2);
	}

	/**
	 * Test that a datasource, which is used by a construct visible in the branch, cannot be deleted in the branch
	 * @throws Exception
	 */
	@Test
	public void testDeleteUsedInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Datasource ds = create(client, null, "Used");
			createSelectConstruct(client, null, "used", ds.getId());
			com.gentics.contentnode.rest.model.Datasource created = create(client, branch, "Created");
			createSelectConstruct(client, branch, "createdused", created.getId());

			assertThat(status(target(client, branch, ds.getId()).request().delete())).as("Status of deletion of datasource used in default branch")
					.isEqualTo(Status.CONFLICT.getStatusCode());
			assertThat(status(target(client, branch, created.getId()).request().delete())).as("Status of deletion of datasource used in branch")
					.isEqualTo(Status.CONFLICT.getStatusCode());
			assertThat(status(target(client, branch, created.getId(), "reset").request().post(Entity.json(""))))
					.as("Status of resetting datasource used in branch").isEqualTo(Status.CONFLICT.getStatusCode());

			assertThat(constructKeywords(client, branch, created.getId())).as("Constructs using the datasource in branch")
					.containsExactly(CONSTRUCT_PREFIX + "createdused");
			assertThat(constructKeywords(client, branch, ds.getId())).as("Constructs using the datasource (of default branch) in branch")
					.containsExactly(CONSTRUCT_PREFIX + "used");
		}
	}

	/**
	 * Test resetting datasources in a branch
	 * @throws Exception
	 */
	@Test
	public void testReset() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Datasource ds = create(client, null, "Colors");
			addEntry(client, null, ds.getId(), "red", "Red");
			addEntry(client, branch, ds.getId(), "blue", "Blue");
			com.gentics.contentnode.rest.model.Datasource deleted = create(client, null, "Deleted");
			assertThat(status(target(client, branch, deleted.getId()).request().delete())).as("Status of deletion").isEqualTo(Status.NO_CONTENT.getStatusCode());
			com.gentics.contentnode.rest.model.Datasource created = create(client, branch, "Created");

			for (int id : Arrays.asList(ds.getId(), deleted.getId(), created.getId())) {
				assertThat(status(target(client, branch, id, "reset").request().post(Entity.json("")))).as("Status of reset of %d", id)
						.isEqualTo(Status.NO_CONTENT.getStatusCode());
			}

			assertThat(entries(client, branch, ds.getId())).as("Entries in branch after reset").containsExactly("1:red=Red");
			assertThat(listNames(client, branch)).as("Datasources in branch after reset").containsExactlyInAnyOrder("Colors", "Deleted");

			assertThat(status(target(client, null, ds.getId(), "reset").request().post(Entity.json("")))).as("Status of reset without branch")
					.isEqualTo(Status.BAD_REQUEST.getStatusCode());
		}
		assertThat(countBranchRows(branch)).as("Number of datasources in branch after reset").isEqualTo(0);
	}

	/**
	 * Test merging modifications: entries changed, deleted and added in the branch are applied to the original, which keeps its ID, the IDs of its entries and their dsids
	 * @throws Exception
	 */
	@Test
	public void testMerge() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Datasource ds = create(client, null, "Colors");
			int redId = addEntry(client, null, ds.getId(), "red", "Red").getId();
			int greenId = addEntry(client, null, ds.getId(), "green", "Green").getId();
			com.gentics.contentnode.rest.model.Datasource created = create(client, branch, "Created");
			addEntry(client, branch, created.getId(), "x", "X");

			update(client, branch, ds.getId(), new com.gentics.contentnode.rest.model.Datasource().setName("Colours"));
			DatasourceEntryResponse updated = target(client, branch, ds.getId(), "entries", Integer.toString(redId)).request()
					.put(Entity.json(new DatasourceEntryModel().setValue("Rot")), DatasourceEntryResponse.class);
			client.get().assertResponse(updated);
			assertThat(status(target(client, branch, ds.getId(), "entries", Integer.toString(greenId)).request().delete())).as("Status of entry deletion")
					.isEqualTo(Status.NO_CONTENT.getStatusCode());
			addEntry(client, branch, ds.getId(), "blue", "Blue");

			assertMergeSuccess(client, branch);

			com.gentics.contentnode.rest.model.Datasource merged = get(client, null, ds.getId());
			assertThat(merged.getName()).as("Name after merge").isEqualTo("Colours");
			assertThat(entries(client, null, ds.getId())).as("Entries after merge").containsExactly("1:red=Rot", "2:blue=Blue");
			assertThat(entryIds(client, null, ds.getId())).as("Entry IDs after merge").contains(redId).doesNotContain(greenId);
			assertThat(get(client, null, created.getId()).getName()).as("Created datasource after merge").isEqualTo("Created");
			assertThat(entries(client, null, created.getId())).as("Entries of created datasource after merge").containsExactly("1:x=X");
		}
		assertThat(countBranchRows(branch)).as("Number of datasources in branch after merge").isEqualTo(0);
	}

	/**
	 * Test that parts referencing a copy are changed to reference the original, when the branch is merged
	 * @throws Exception
	 */
	@Test
	public void testMergeRewritesParts() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Datasource ds = create(client, null, "Colors");
			addEntry(client, branch, ds.getId(), "red", "Red");
			int copyId = get(client, branch, ds.getId()).getId();
			createSelectConstruct(client, branch, "select", copyId);
			assertThat(partDatasourceIds(CONSTRUCT_PREFIX + "select")).as("Datasource referenced by part before merge").containsExactly(copyId);

			assertMergeSuccess(client, branch);

			assertThat(partDatasourceIds(CONSTRUCT_PREFIX + "select")).as("Datasource referenced by part after merge").containsExactly(ds.getId());
		}
	}

	/**
	 * Test the conflict "modified" and keeping the copy: entries added to the original are adopted (an entry created in the branch with the same dsid gets a new one)
	 * @throws Exception
	 */
	@Test
	public void testConflictModifiedAndKeep() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Datasource ds = create(client, null, "Colors");
			addEntry(client, null, ds.getId(), "red", "Red");
			addEntry(client, branch, ds.getId(), "blue", "Blue");
			addEntry(client, null, ds.getId(), "green", "Green");

			assertMergeConflict(client, branch, ds.getId(), "Colors", Reason.modified);

			DatasourceLoadResponse kept = target(client, branch, ds.getId(), "keep").request().post(Entity.json(""), DatasourceLoadResponse.class);
			client.get().assertResponse(kept);
			assertThat(entries(client, branch, ds.getId())).as("Entries in branch after keep").containsExactly("1:red=Red", "3:blue=Blue", "2:green=Green");

			assertMergeSuccess(client, branch);
			assertThat(entries(client, null, ds.getId())).as("Entries after merge").containsExactly("1:red=Red", "3:blue=Blue", "2:green=Green");
		}
	}

	/**
	 * Test the conflict "deleted" and keeping the copy, which is then created in the default branch
	 * @throws Exception
	 */
	@Test
	public void testConflictDeletedAndKeep() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Datasource ds = create(client, null, "Colors");
			addEntry(client, branch, ds.getId(), "red", "Red");
			int copyId = get(client, branch, ds.getId()).getId();
			assertThat(status(target(client, null, ds.getId()).request().delete())).as("Status of deletion in default branch")
					.isEqualTo(Status.NO_CONTENT.getStatusCode());

			assertMergeConflict(client, branch, ds.getId(), "Colors", Reason.deleted);

			DatasourceLoadResponse kept = target(client, branch, ds.getId(), "keep").request().post(Entity.json(""), DatasourceLoadResponse.class);
			client.get().assertResponse(kept);

			assertMergeSuccess(client, branch);
			assertThat(entries(client, null, copyId)).as("Entries of kept datasource after merge").containsExactly("1:red=Red");
		}
	}

	/**
	 * Test the conflict "duplicate": a datasource created in the branch has the name of a datasource created in the default branch afterwards
	 * @throws Exception
	 */
	@Test
	public void testConflictDuplicate() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Datasource created = create(client, branch, "Colors");
			create(client, null, "Colors");

			assertMergeConflict(client, branch, created.getId(), "Colors", Reason.duplicate);
		}
	}

	/**
	 * Test the conflict "inuse": a datasource deleted in the branch is used by a construct created in the default branch afterwards
	 * @throws Exception
	 */
	@Test
	public void testConflictInUse() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Datasource ds = create(client, null, "Colors");
			assertThat(status(target(client, branch, ds.getId()).request().delete())).as("Status of deletion in branch")
					.isEqualTo(Status.NO_CONTENT.getStatusCode());
			createSelectConstruct(client, null, "select", ds.getId());

			assertMergeConflict(client, branch, ds.getId(), "Colors", Reason.inuse);
			assertThat(get(client, null, ds.getId()).getName()).as("Datasource in default branch after rejected merge").isEqualTo("Colors");
		}
	}

	/**
	 * Test that deleting a branch removes its datasources and changes parts referencing copies to the originals
	 * @throws Exception
	 */
	@Test
	public void testDeleteBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Datasource ds = create(client, null, "Colors");
			addEntry(client, null, ds.getId(), "red", "Red");
			addEntry(client, branch, ds.getId(), "blue", "Blue");
			create(client, branch, "Created");

			Response response = client.get().base().path("branch").path(Integer.toString(branch.getId())).request().delete();
			assertThat(response.getStatus()).as("Status of branch deletion").isEqualTo(Status.NO_CONTENT.getStatusCode());
			response.close();

			assertThat(entries(client, null, ds.getId())).as("Entries in default branch").containsExactly("1:red=Red");
			assertThat(listNames(client, null)).as("Datasources in default branch").containsExactly("Colors");
		}
		assertThat(countBranchRows(branch)).as("Number of datasources in deleted branch").isEqualTo(0);
		assertThat(supply(() -> DBUtils.select("SELECT COUNT(*) c FROM datasource_value_branch_deleted", DBUtils.firstInt("c"))))
				.as("Number of recorded entry deletions").isEqualTo(0);
	}

	/**
	 * Test that the copy is used, when a branch is set into the transaction (e.g. for rendering pages in the branch)
	 * @throws Exception
	 */
	@Test
	public void testRenderVariant() throws Exception {
		BranchModel branch = createBranch("Feature");
		com.gentics.contentnode.rest.model.Datasource ds;
		com.gentics.contentnode.rest.model.Datasource deleted;

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ds = create(client, null, "Colors");
			addEntry(client, null, ds.getId(), "red", "Red");
			addEntry(client, branch, ds.getId(), "blue", "Blue");
			deleted = create(client, null, "Deleted");
			assertThat(status(target(client, branch, deleted.getId()).request().delete())).as("Status of deletion").isEqualTo(Status.NO_CONTENT.getStatusCode());
		}

		List<String> values = supply(t -> {
			Branch nodeBranch = t.getObject(Branch.class, branch.getId());
			try (BranchTrx bTrx = new BranchTrx(nodeBranch)) {
				Datasource variant = t.getObject(Datasource.class, ds.getId());
				assertThat(t.getObject(Datasource.class, deleted.getId())).as("Datasource deleted in branch").isNull();
				return variant.getEntries().stream().map(e -> e.getValue()).collect(Collectors.toList());
			}
		});
		assertThat(values).as("Entry values in branch").containsExactly("Red", "Blue");

		List<String> defaultValues = supply(t -> t.getObject(Datasource.class, ds.getId()).getEntries().stream().map(e -> e.getValue())
				.collect(Collectors.toList()));
		assertThat(defaultValues).as("Entry values without branch").containsExactly("Red");
	}

	/**
	 * Test that with individual datasource permissions, the copy uses the permissions of the original, and that the permissions on the branch are required
	 * @throws Exception
	 */
	@Test
	public void testPermissions() throws Exception {
		try (FeatureClosure fc = new FeatureClosure(Feature.DATASOURCE_PERM, true)) {
			BranchModel branch = createBranch("Feature");
			com.gentics.contentnode.rest.model.Datasource ds;
			com.gentics.contentnode.rest.model.Datasource hidden;
			try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
				ds = create(client, null, "Visible");
				addEntry(client, null, ds.getId(), "red", "Red");
				hidden = create(client, null, "Hidden");
			}
			int dsId = ds.getId();
			operate(() -> PermHandler.setPermissions(Datasource.TYPE_SINGLE_DATASOURCE, dsId, Arrays.asList(subGroup),
					Permissions.get(PERM_VIEW).toString()));
			operate(() -> PermHandler.setPermissions(Datasource.TYPE_SINGLE_DATASOURCE, hidden.getId(), Arrays.asList(subGroup), PermHandler.EMPTY_PERM));

			try (LoggedInClient client = restContext.client(USER_LOGIN, PASSWORD)) {
				// without permissions on the branch
				assertThat(status(target(client, branch, dsId).request().get())).as("Status of get without permission on branch")
						.isEqualTo(Status.FORBIDDEN.getStatusCode());

				// view permission on the branch is not sufficient for modifications
				operate(() -> PermHandler.setPermissions(Branch.TYPE_BRANCH, branch.getId(), Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString()));
				assertThat(status(target(client, branch, dsId, "entries").request().post(Entity.json(new DatasourceEntryModel().setKey("blue").setValue("Blue")))))
						.as("Status of adding an entry with view permission on branch").isEqualTo(Status.FORBIDDEN.getStatusCode());

				// with edit permission on the branch, the copy can be modified and is visible with the permissions of the original
				operate(() -> PermHandler.setPermissions(Branch.TYPE_BRANCH, branch.getId(), Arrays.asList(subGroup), PermHandler.FULL_PERM));
				addEntry(client, branch, dsId, "blue", "Blue");
				int copyId = get(client, branch, dsId).getId();
				assertThat(entries(client, branch, copyId)).as("Entries of copy").containsExactly("1:red=Red", "2:blue=Blue");
				assertThat(listNames(client, branch)).as("Datasources visible in branch").containsExactly("Visible");
			}
		}
		int copyPermCount = supply(() -> DBUtils.select(
				"SELECT COUNT(*) c FROM perm WHERE o_type = ? AND o_id IN (SELECT id FROM datasource WHERE branch_id != 0)",
				ps -> ps.setInt(1, Datasource.TYPE_SINGLE_DATASOURCE), DBUtils.firstInt("c")));
		assertThat(copyPermCount).as("Number of permission entries of copies").isEqualTo(0);
	}

	/**
	 * Test that internal datasources (without name) cannot be modified in a branch
	 * @throws Exception
	 */
	@Test
	public void testInternalDatasource() throws Exception {
		BranchModel branch = createBranch("Feature");
		int internalId = supply(t -> {
			Datasource internal = t.createObject(Datasource.class);
			internal.setSourceType(Datasource.SourceType.staticDS);
			internal.save();
			return internal.getId();
		});

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			assertThat(status(target(client, branch, internalId, "entries").request().post(Entity.json(new DatasourceEntryModel().setKey("a").setValue("A")))))
					.as("Status of modifying internal datasource in branch").isEqualTo(Status.BAD_REQUEST.getStatusCode());
		}
		assertThat(countBranchRows(branch)).as("Number of datasources in branch").isEqualTo(0);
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
	 * Get the target for the datasource resource
	 * @param client client
	 * @param branch optional branch
	 * @param id optional ID of the datasource (null for the resource itself)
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
	 * Create a static datasource
	 * @param client client
	 * @param branch optional branch
	 * @param name name
	 * @return created datasource
	 * @throws Exception
	 */
	protected static com.gentics.contentnode.rest.model.Datasource create(LoggedInClient client, BranchModel branch, String name) throws Exception {
		DatasourceLoadResponse response = target(client, branch, null).request()
				.post(Entity.json(new com.gentics.contentnode.rest.model.Datasource().setName(name).setType(DatasourceType.STATIC)), DatasourceLoadResponse.class);
		client.get().assertResponse(response);
		return response.getDatasource();
	}

	/**
	 * Get the datasource
	 * @param client client
	 * @param branch optional branch
	 * @param id ID
	 * @return datasource
	 * @throws Exception
	 */
	protected static com.gentics.contentnode.rest.model.Datasource get(LoggedInClient client, BranchModel branch, int id) throws Exception {
		DatasourceLoadResponse response = target(client, branch, id).request().get(DatasourceLoadResponse.class);
		client.get().assertResponse(response);
		return response.getDatasource();
	}

	/**
	 * Update the datasource
	 * @param client client
	 * @param branch optional branch
	 * @param id ID
	 * @param model data
	 * @throws Exception
	 */
	protected static void update(LoggedInClient client, BranchModel branch, int id, com.gentics.contentnode.rest.model.Datasource model) throws Exception {
		DatasourceLoadResponse response = target(client, branch, id).request().put(Entity.json(model), DatasourceLoadResponse.class);
		client.get().assertResponse(response);
	}

	/**
	 * Add an entry
	 * @param client client
	 * @param branch optional branch
	 * @param id datasource ID
	 * @param key key
	 * @param value value
	 * @return created entry
	 * @throws Exception
	 */
	protected static DatasourceEntryModel addEntry(LoggedInClient client, BranchModel branch, int id, String key, String value) throws Exception {
		DatasourceEntryResponse response = target(client, branch, id, "entries").request()
				.post(Entity.json(new DatasourceEntryModel().setKey(key).setValue(value)), DatasourceEntryResponse.class);
		client.get().assertResponse(response);
		return response.getEntry();
	}

	/**
	 * Get the entries as "dsid:key=value" in their order
	 * @param client client
	 * @param branch optional branch
	 * @param id datasource ID
	 * @return list of entries
	 * @throws Exception
	 */
	protected static List<String> entries(LoggedInClient client, BranchModel branch, int id) throws Exception {
		return entryModels(client, branch, id).stream().map(e -> e.getDsId() + ":" + e.getKey() + "=" + e.getValue()).collect(Collectors.toList());
	}

	/**
	 * Get the entry IDs
	 * @param client client
	 * @param branch optional branch
	 * @param id datasource ID
	 * @return list of entry IDs
	 * @throws Exception
	 */
	protected static List<Integer> entryIds(LoggedInClient client, BranchModel branch, int id) throws Exception {
		return entryModels(client, branch, id).stream().map(DatasourceEntryModel::getId).collect(Collectors.toList());
	}

	/**
	 * Get the entries
	 * @param client client
	 * @param branch optional branch
	 * @param id datasource ID
	 * @return list of entries
	 * @throws Exception
	 */
	protected static List<DatasourceEntryModel> entryModels(LoggedInClient client, BranchModel branch, int id) throws Exception {
		DatasourceEntryListResponse response = target(client, branch, id, "entries").request().get(DatasourceEntryListResponse.class);
		client.get().assertResponse(response);
		return response.getItems();
	}

	/**
	 * List the names of the datasources created in the tests (datasources of the test data are ignored)
	 * @param client client
	 * @param branch optional branch
	 * @return list of names
	 * @throws Exception
	 */
	protected static List<String> listNames(LoggedInClient client, BranchModel branch) throws Exception {
		PagedDatasourceListResponse response = target(client, branch, null).request().get(PagedDatasourceListResponse.class);
		client.get().assertResponse(response);
		return response.getItems().stream().filter(ds -> ds.getId() > maxDatasourceId).map(com.gentics.contentnode.rest.model.Datasource::getName)
				.collect(Collectors.toList());
	}

	/**
	 * Get the keywords of the constructs using the datasource
	 * @param client client
	 * @param branch optional branch
	 * @param id datasource ID
	 * @return list of keywords
	 * @throws Exception
	 */
	protected static List<String> constructKeywords(LoggedInClient client, BranchModel branch, int id) throws Exception {
		com.gentics.contentnode.rest.model.response.ConstructList response = target(client, branch, id, "constructs").request()
				.get(com.gentics.contentnode.rest.model.response.ConstructList.class);
		client.get().assertResponse(response);
		return response.getItems().stream().map(Construct::getKeyword).collect(Collectors.toList());
	}

	/**
	 * Create a construct with a single select part using the given datasource
	 * @param client client
	 * @param branch optional branch
	 * @param keyword keyword suffix
	 * @param datasourceId datasource ID
	 * @throws Exception
	 */
	protected static void createSelectConstruct(LoggedInClient client, BranchModel branch, String keyword, int datasourceId) throws Exception {
		int partTypeId = supply(() -> getPartTypeId(SingleSelectPartType.class));
		SelectSetting setting = new SelectSetting();
		setting.setDatasourceId(datasourceId);
		List<Part> parts = new ArrayList<>();
		parts.add(new Part().setKeyword("select").setName("select").setTypeId(partTypeId).setEditable(true).setPartOrder(1).setSelectSettings(setting));
		WebTarget target = client.get().base().path("construct").queryParam("nodeId", node.getId());
		if (branch != null) {
			target = target.queryParam("branch", branch.getId());
		}
		ConstructLoadResponse response = target.request()
				.post(Entity.json(new Construct().setKeyword(CONSTRUCT_PREFIX + keyword).setName(CONSTRUCT_PREFIX + keyword).setParts(parts)),
						ConstructLoadResponse.class);
		client.get().assertResponse(response);
	}

	/**
	 * Get the datasource IDs referenced by the parts of the constructs with given keyword (in all branches)
	 * @param keyword construct keyword
	 * @return list of datasource IDs
	 * @throws NodeException
	 */
	protected static List<Integer> partDatasourceIds(String keyword) throws NodeException {
		return supply(() -> DBUtils.select("SELECT p.info_int id FROM part p INNER JOIN construct c ON p.construct_id = c.id WHERE c.keyword = ? AND p.type_id = 29",
				ps -> ps.setString(1, keyword), DBUtils.IDLIST));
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
	 * @param name expected name (reported as keyword)
	 * @param reason expected reason
	 * @throws Exception
	 */
	protected static void assertMergeConflict(LoggedInClient client, BranchModel branch, int id, String name, Reason reason) throws Exception {
		Response response = merge(client, branch);
		assertThat(response.getStatus()).as("Status of merge").isEqualTo(Status.CONFLICT.getStatusCode());
		List<Conflict> conflicts = response.readEntity(BranchMergeResponse.class).getConflicts();
		assertThat(conflicts).as("Merge conflicts").hasSize(1);
		Conflict conflict = conflicts.get(0);
		assertThat(conflict.getType()).as("Conflict type").isEqualTo("datasource");
		assertThat(conflict.getId()).as("Conflict ID").isEqualTo(id);
		assertThat(conflict.getKeyword()).as("Conflict keyword").isEqualTo(name);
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
	 * Count the datasources of the branch
	 * @param branch branch
	 * @return number of rows
	 * @throws NodeException
	 */
	protected static int countBranchRows(BranchModel branch) throws NodeException {
		return supply(() -> DBUtils.select("SELECT id FROM datasource WHERE branch_id = ?", ps -> ps.setInt(1, branch.getId()), DBUtils.IDS).size());
	}
}
