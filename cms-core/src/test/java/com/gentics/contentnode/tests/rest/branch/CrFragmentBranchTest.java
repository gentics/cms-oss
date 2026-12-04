package com.gentics.contentnode.tests.rest.branch;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.perm.PermHandler.PERM_CONTENTREPOSITORY_UPDATE;
import static com.gentics.contentnode.perm.PermHandler.PERM_VIEW;
import static org.assertj.core.api.Assertions.assertThat;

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
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.ContentRepository;
import com.gentics.contentnode.object.UserGroup;
import com.gentics.contentnode.object.cr.CrFragment;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.Permissions;
import com.gentics.contentnode.rest.model.BranchModel;
import com.gentics.contentnode.rest.model.ContentRepositoryFragmentEntryListResponse;
import com.gentics.contentnode.rest.model.ContentRepositoryFragmentEntryModel;
import com.gentics.contentnode.rest.model.ContentRepositoryFragmentListResponse;
import com.gentics.contentnode.rest.model.ContentRepositoryFragmentModel;
import com.gentics.contentnode.rest.model.ContentRepositoryModel.Type;
import com.gentics.contentnode.rest.model.TagmapEntryListResponse;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Conflict;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Reason;
import com.gentics.contentnode.rest.model.response.BranchResponse;
import com.gentics.contentnode.rest.model.response.ContentRepositoryFragmentEntryResponse;
import com.gentics.contentnode.rest.model.response.ContentRepositoryFragmentResponse;
import com.gentics.contentnode.testutils.Creator;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.RESTAppContext;
import com.gentics.contentnode.testutils.RESTAppContext.LoggedInClient;
import com.gentics.contentnode.tests.utils.Builder;

/**
 * Test cases for handling CR fragments in branches (query parameter <code>branch</code> of the /cr_fragments endpoints and merging of branches)
 */
public class CrFragmentBranchTest {
	private static DBTestContext testContext = new DBTestContext();

	private static RESTAppContext restContext = new RESTAppContext();

	@ClassRule
	public static RuleChain chain = RuleChain.outerRule(testContext).around(restContext);

	private final static String PATH = "cr_fragments";

	/**
	 * Object type of pages (used for the entries)
	 */
	private final static int OBJ_TYPE = 10007;

	/**
	 * Admin user (member of the node group)
	 */
	private final static String ADMIN_LOGIN = "crfbadmin";

	/**
	 * Restricted user (member of a subgroup of the node group)
	 */
	private final static String USER_LOGIN = "crfbuser";

	private final static String PASSWORD = "test";

	private static UserGroup nodeGroup;

	private static UserGroup subGroup;

	/**
	 * Highest CR fragment ID before the tests (CR fragments of the test data are not removed between the tests)
	 */
	private static int maxFragmentId;

	/**
	 * Highest ContentRepository ID before the tests
	 */
	private static int maxCrId;

	@BeforeClass
	public static void setupOnce() throws NodeException {
		if (TransactionManager.getCurrentTransactionOrNull() != null) {
			TransactionManager.getCurrentTransaction().commit();
		}

		nodeGroup = supply(t -> t.getObject(UserGroup.class, 2));
		subGroup = supply(() -> Creator.createUsergroup("CRF Branch Subgroup", "", nodeGroup));
		supply(() -> Creator.createUser(ADMIN_LOGIN, PASSWORD, "CRF Branch", "Admin", "", Arrays.asList(nodeGroup)));
		supply(() -> Creator.createUser(USER_LOGIN, PASSWORD, "CRF Branch", "User", "", Arrays.asList(subGroup)));

		maxFragmentId = supply(() -> DBUtils.select("SELECT MAX(id) c FROM cr_fragment", DBUtils.firstInt("c")));
		maxCrId = supply(() -> DBUtils.select("SELECT MAX(id) c FROM contentrepository", DBUtils.firstInt("c")));

		operate(() -> {
			PermHandler.setPermissions(CrFragment.TYPE_CR_FRAGMENTS, Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
			PermHandler.setPermissions(ContentRepository.TYPE_CONTENTREPOSITORIES, Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
		});
	}

	@Before
	public void setup() throws NodeException {
		operate(t -> {
			for (Branch branch : t.getObjects(Branch.class, DBUtils.select("SELECT id FROM branch", DBUtils.IDS))) {
				branch.delete(true);
			}
			for (ContentRepository cr : t.getObjects(ContentRepository.class,
					DBUtils.select("SELECT id FROM contentrepository WHERE id > ?", ps -> ps.setInt(1, maxCrId), DBUtils.IDS))) {
				cr.delete(true);
			}
			for (CrFragment fragment : t.getObjects(CrFragment.class,
					DBUtils.select("SELECT id FROM cr_fragment WHERE id > ?", ps -> ps.setInt(1, maxFragmentId), DBUtils.IDS))) {
				fragment.delete(true);
			}
		});

		// the subgroup may access the admin parts and view branches and CR fragments in general
		operate(() -> {
			PermHandler.setPermissions(PermHandler.TYPE_ADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(PermHandler.TYPE_CONADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(Branch.TYPE_BRANCHES, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(CrFragment.TYPE_CR_FRAGMENTS, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
		});
	}

	/**
	 * Test that a CR fragment created in a branch is only visible in the branch
	 * @throws Exception
	 */
	@Test
	public void testCreateInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel created = create(client, branch, "New");
			addEntry(client, branch, created.getId(), "a", "A");

			assertThat(listNames(client, null)).as("CR fragments in default branch").doesNotContain("New");
			assertThat(listNames(client, branch)).as("CR fragments in branch").contains("New");
			assertThat(status(target(client, null, created.getId()).request().get())).as("Status of get in default branch")
					.isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(entries(client, branch, created.getId())).as("Entries in branch").containsExactly("a:A");
		}
		assertThat(countBranchRows(branch)).as("Number of CR fragments in branch").isEqualTo(1);
	}

	/**
	 * Test that modifying a CR fragment in a branch copies it (with all entries) into the branch, keeps its name,
	 * leaves the default branch unchanged, and that further modifications change the same copy
	 * @throws Exception
	 */
	@Test
	public void testUpdateInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel fragment = create(client, null, "Fragment");
			addEntry(client, null, fragment.getId(), "a", "A");
			addEntry(client, null, fragment.getId(), "b", "B");

			addEntry(client, branch, fragment.getId(), "c", "C");

			assertThat(entries(client, null, fragment.getId())).as("Entries in default branch").containsExactlyInAnyOrder("a:A", "b:B");
			assertThat(entries(client, branch, fragment.getId())).as("Entries in branch").containsExactlyInAnyOrder("a:A", "b:B", "c:C");

			ContentRepositoryFragmentModel inBranch = get(client, branch, fragment.getId());
			assertThat(inBranch.getId()).as("ID in branch").isNotEqualTo(fragment.getId());
			assertThat(inBranch.getName()).as("Name of copy").isEqualTo("Fragment");

			update(client, branch, fragment.getId(), "Fragment in branch");
			assertThat(get(client, branch, inBranch.getId()).getName()).as("Name in branch (by ID of copy)").isEqualTo("Fragment in branch");
			assertThat(listNames(client, null)).as("Names in default branch").containsExactly("Fragment");
			assertThat(listNames(client, branch)).as("Names in branch").containsExactly("Fragment in branch");
		}
		assertThat(countBranchRows(branch)).as("Number of CR fragments in branch").isEqualTo(1);
	}

	/**
	 * Test that the entries of a copy can be addressed with the IDs of the entries of the original
	 * @throws Exception
	 */
	@Test
	public void testEntryIdsOfOriginal() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel fragment = create(client, null, "Fragment");
			int aId = addEntry(client, null, fragment.getId(), "a", "A").getId();
			int bId = addEntry(client, null, fragment.getId(), "b", "B").getId();

			// the first modification (via the ID of an original entry) creates the copy
			ContentRepositoryFragmentEntryModel changed = new ContentRepositoryFragmentEntryModel();
			changed.setMapname("A2");
			ContentRepositoryFragmentEntryResponse updated = target(client, branch, fragment.getId(), "entries", Integer.toString(aId)).request()
					.put(Entity.json(changed), ContentRepositoryFragmentEntryResponse.class);
			client.get().assertResponse(updated);
			assertThat(updated.getEntry().getId()).as("ID of updated entry").isNotEqualTo(aId);

			ContentRepositoryFragmentEntryResponse loaded = target(client, branch, fragment.getId(), "entries", Integer.toString(bId)).request()
					.get(ContentRepositoryFragmentEntryResponse.class);
			client.get().assertResponse(loaded);
			assertThat(loaded.getEntry().getMapname()).as("Mapname of entry loaded by original ID").isEqualTo("B");

			assertThat(status(target(client, branch, fragment.getId(), "entries", Integer.toString(bId)).request().delete()))
					.as("Status of deleting entry by original ID").isEqualTo(Status.NO_CONTENT.getStatusCode());

			assertThat(entries(client, branch, fragment.getId())).as("Entries in branch").containsExactly("a:A2");
			assertThat(entries(client, null, fragment.getId())).as("Entries in default branch").containsExactlyInAnyOrder("a:A", "b:B");
		}
	}

	/**
	 * Test deleting CR fragments in a branch
	 * @throws Exception
	 */
	@Test
	public void testDeleteInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel unchanged = create(client, null, "Unchanged");
			ContentRepositoryFragmentModel modified = create(client, null, "Modified");
			addEntry(client, branch, modified.getId(), "a", "A");
			ContentRepositoryFragmentModel created = create(client, branch, "Created");

			for (int id : Arrays.asList(unchanged.getId(), modified.getId(), created.getId())) {
				assertThat(status(target(client, branch, id).request().delete())).as("Status of deletion of %d", id).isEqualTo(Status.NO_CONTENT.getStatusCode());
				assertThat(status(target(client, branch, id).request().get())).as("Status of get of %d in branch", id)
						.isEqualTo(Status.NOT_FOUND.getStatusCode());
			}

			assertThat(listNames(client, branch)).as("CR fragments in branch").isEmpty();
			assertThat(listNames(client, null)).as("CR fragments in default branch").containsExactlyInAnyOrder("Unchanged", "Modified");
		}
		assertThat(countBranchRows(branch)).as("Number of deletion markers in branch").isEqualTo(2);
	}

	/**
	 * Test resetting CR fragments in a branch
	 * @throws Exception
	 */
	@Test
	public void testReset() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel fragment = create(client, null, "Fragment");
			addEntry(client, null, fragment.getId(), "a", "A");
			addEntry(client, branch, fragment.getId(), "b", "B");
			ContentRepositoryFragmentModel deleted = create(client, null, "Deleted");
			assertThat(status(target(client, branch, deleted.getId()).request().delete())).as("Status of deletion").isEqualTo(Status.NO_CONTENT.getStatusCode());
			ContentRepositoryFragmentModel created = create(client, branch, "Created");

			for (int id : Arrays.asList(fragment.getId(), deleted.getId(), created.getId())) {
				assertThat(status(target(client, branch, id, "reset").request().post(Entity.json("")))).as("Status of reset of %d", id)
						.isEqualTo(Status.NO_CONTENT.getStatusCode());
			}

			assertThat(entries(client, branch, fragment.getId())).as("Entries in branch after reset").containsExactly("a:A");
			assertThat(listNames(client, branch)).as("CR fragments in branch after reset").containsExactlyInAnyOrder("Fragment", "Deleted");

			assertThat(status(target(client, null, fragment.getId(), "reset").request().post(Entity.json("")))).as("Status of reset without branch")
					.isEqualTo(Status.BAD_REQUEST.getStatusCode());
		}
		assertThat(countBranchRows(branch)).as("Number of CR fragments in branch after reset").isEqualTo(0);
	}

	/**
	 * Test merging modifications: entries changed, deleted and added in the branch are applied to the original, which keeps its ID and the IDs of its entries
	 * @throws Exception
	 */
	@Test
	public void testMerge() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel fragment = create(client, null, "Fragment");
			int aId = addEntry(client, null, fragment.getId(), "a", "A").getId();
			int bId = addEntry(client, null, fragment.getId(), "b", "B").getId();
			ContentRepositoryFragmentModel created = create(client, branch, "Created");
			addEntry(client, branch, created.getId(), "x", "X");

			update(client, branch, fragment.getId(), "Renamed");
			ContentRepositoryFragmentEntryModel changed = new ContentRepositoryFragmentEntryModel();
			changed.setMapname("A2");
			ContentRepositoryFragmentEntryResponse updated = target(client, branch, fragment.getId(), "entries", Integer.toString(aId)).request()
					.put(Entity.json(changed), ContentRepositoryFragmentEntryResponse.class);
			client.get().assertResponse(updated);
			assertThat(status(target(client, branch, fragment.getId(), "entries", Integer.toString(bId)).request().delete())).as("Status of entry deletion")
					.isEqualTo(Status.NO_CONTENT.getStatusCode());
			addEntry(client, branch, fragment.getId(), "c", "C");

			assertMergeSuccess(client, branch);

			assertThat(get(client, null, fragment.getId()).getName()).as("Name after merge").isEqualTo("Renamed");
			assertThat(entries(client, null, fragment.getId())).as("Entries after merge").containsExactlyInAnyOrder("a:A2", "c:C");
			assertThat(entryIds(client, null, fragment.getId())).as("Entry IDs after merge").contains(aId).doesNotContain(bId);
			assertThat(get(client, null, created.getId()).getName()).as("Created CR fragment after merge").isEqualTo("Created");
			assertThat(entries(client, null, created.getId())).as("Entries of created CR fragment after merge").containsExactly("x:X");
		}
		assertThat(countBranchRows(branch)).as("Number of CR fragments in branch after merge").isEqualTo(0);
	}

	/**
	 * Test that the assignments to ContentRepositories are not branched: CRs use the CR fragments of the default branch, until the branch is merged.
	 * CR fragments of a branch cannot be assigned. After merging, a modified CR fragment is still assigned, a deleted one is not.
	 * @throws Exception
	 */
	@Test
	public void testContentRepositoryAssignment() throws Exception {
		BranchModel branch = createBranch("Feature");
		ContentRepository cr = Builder.create(ContentRepository.class, c -> {
			c.setCrType(Type.mesh);
			c.setName("CR Fragment Branch Test");
		}).build();
		operate(() -> PermHandler.setPermissions(ContentRepository.TYPE_CONTENTREPOSITORY, cr.getId(), Arrays.asList(nodeGroup), PermHandler.FULL_PERM));

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel modified = create(client, null, "Modified");
			addEntry(client, null, modified.getId(), "a", "A");
			ContentRepositoryFragmentModel deleted = create(client, null, "Deleted");
			addEntry(client, null, deleted.getId(), "d", "D");
			assertThat(status(assign(client, cr.getId(), modified.getId()))).as("Status of assigning").isEqualTo(Status.CREATED.getStatusCode());
			assertThat(status(assign(client, cr.getId(), deleted.getId()))).as("Status of assigning").isEqualTo(Status.CREATED.getStatusCode());

			addEntry(client, branch, modified.getId(), "b", "B");
			int copyId = get(client, branch, modified.getId()).getId();
			assertThat(status(target(client, branch, deleted.getId()).request().delete())).as("Status of deletion in branch")
					.isEqualTo(Status.NO_CONTENT.getStatusCode());
			ContentRepositoryFragmentModel created = create(client, branch, "Created");

			assertThat(status(assign(client, cr.getId(), copyId))).as("Status of assigning a copy").isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(status(assign(client, cr.getId(), created.getId()))).as("Status of assigning a CR fragment created in the branch")
					.isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(crMapnames(client, cr.getId())).as("Entries of the CR before merge").containsExactlyInAnyOrder("A", "D");

			assertMergeSuccess(client, branch);

			assertThat(crMapnames(client, cr.getId())).as("Entries of the CR after merge").containsExactlyInAnyOrder("A", "B");
			assertThat(status(assign(client, cr.getId(), created.getId()))).as("Status of assigning the merged CR fragment")
					.isEqualTo(Status.CREATED.getStatusCode());
		}
	}

	/**
	 * Test assigning a CR fragment created in a branch to a ContentRepository in the branch: the assignment is only visible in the branch,
	 * survives changes of the assignments in the default branch and becomes effective with the merge
	 * @throws Exception
	 */
	@Test
	public void testAssignInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");
		int crId = createCr();

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel assigned = create(client, null, "Assigned");
			addEntry(client, null, assigned.getId(), "a", "A");
			assertThat(status(assign(client, null, crId, assigned.getId()))).as("Status of assigning").isEqualTo(Status.CREATED.getStatusCode());
			ContentRepositoryFragmentModel other = create(client, null, "Other");
			addEntry(client, null, other.getId(), "o", "O");

			// modify the assigned CR fragment in the branch
			addEntry(client, branch, assigned.getId(), "b", "B");
			int copyId = get(client, branch, assigned.getId()).getId();

			ContentRepositoryFragmentModel created = create(client, branch, "Created");
			addEntry(client, branch, created.getId(), "c", "C");
			assertThat(status(assign(client, branch, crId, created.getId()))).as("Status of assigning in the branch")
					.isEqualTo(Status.CREATED.getStatusCode());
			assertThat(status(assign(client, branch, crId, created.getId()))).as("Status of assigning in the branch again")
					.isEqualTo(Status.CONFLICT.getStatusCode());

			assertThat(crFragmentIds(client, branch, crId)).as("Assigned CR fragments in the branch").containsExactlyInAnyOrder(copyId, created.getId());
			assertThat(crFragmentIds(client, null, crId)).as("Assigned CR fragments in the default branch").containsExactly(assigned.getId());
			assertThat(status(crTarget(client, branch, crId, created.getId()).request().get())).as("Status of getting the assigned CR fragment in the branch")
					.isEqualTo(Status.OK.getStatusCode());
			assertThat(status(crTarget(client, null, crId, created.getId()).request().get()))
					.as("Status of getting the CR fragment assigned in the branch without branch").isEqualTo(Status.NOT_FOUND.getStatusCode());
			ContentRepositoryFragmentResponse copyResponse = crTarget(client, branch, crId, assigned.getId()).request()
					.get(ContentRepositoryFragmentResponse.class);
			client.get().assertResponse(copyResponse);
			assertThat(copyResponse.getContentRepositoryFragment().getId()).as("ID of CR fragment got with the ID of the original in the branch")
					.isEqualTo(copyId);
			assertThat(crMapnames(client, crId)).as("Entries of the CR before merge").containsExactly("A");

			// change the assignments in the default branch
			assertThat(status(assign(client, null, crId, other.getId()))).as("Status of assigning in the default branch")
					.isEqualTo(Status.CREATED.getStatusCode());
			assertThat(crFragmentIds(client, branch, crId)).as("Assigned CR fragments in the branch after assigning in the default branch")
					.containsExactlyInAnyOrder(copyId, other.getId(), created.getId());

			assertMergeSuccess(client, branch);

			assertThat(crFragmentIds(client, null, crId)).as("Assigned CR fragments after merge")
					.containsExactlyInAnyOrder(assigned.getId(), other.getId(), created.getId());
			assertThat(crMapnames(client, crId)).as("Entries of the CR after merge").containsExactlyInAnyOrder("A", "B", "O", "C");
		}
	}

	/**
	 * Test that in a branch, only CR fragments created in the branch can be assigned and unassigned
	 * @throws Exception
	 */
	@Test
	public void testAssignInBranchRefused() throws Exception {
		BranchModel branch = createBranch("Feature");
		int crId = createCr();

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel assigned = create(client, null, "Assigned");
			assertThat(status(assign(client, null, crId, assigned.getId()))).as("Status of assigning").isEqualTo(Status.CREATED.getStatusCode());
			ContentRepositoryFragmentModel unassigned = create(client, null, "Unassigned");
			ContentRepositoryFragmentModel modified = create(client, null, "Modified");
			addEntry(client, branch, modified.getId(), "b", "B");
			int copyId = get(client, branch, modified.getId()).getId();

			assertThat(status(assign(client, branch, crId, unassigned.getId()))).as("Status of assigning a CR fragment of the default branch in the branch")
					.isEqualTo(Status.BAD_REQUEST.getStatusCode());
			assertThat(status(assign(client, branch, crId, copyId))).as("Status of assigning a copy in the branch")
					.isEqualTo(Status.BAD_REQUEST.getStatusCode());
			assertThat(status(unassign(client, branch, crId, assigned.getId())))
					.as("Status of unassigning a CR fragment of the default branch in the branch").isEqualTo(Status.BAD_REQUEST.getStatusCode());
			assertThat(crFragmentIds(client, null, crId)).as("Assigned CR fragments").containsExactly(assigned.getId());
		}
	}

	/**
	 * Test unassigning a CR fragment created in a branch in the branch
	 * @throws Exception
	 */
	@Test
	public void testUnassignInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");
		int crId = createCr();

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel created = create(client, branch, "Created");
			assertThat(status(assign(client, branch, crId, created.getId()))).as("Status of assigning in the branch")
					.isEqualTo(Status.CREATED.getStatusCode());
			assertThat(status(unassign(client, branch, crId, created.getId()))).as("Status of unassigning in the branch")
					.isEqualTo(Status.NO_CONTENT.getStatusCode());
			assertThat(crFragmentIds(client, branch, crId)).as("Assigned CR fragments in the branch").isEmpty();
		}
		assertThat(assignmentRows(crId)).as("Assignment rows").isEmpty();
	}

	/**
	 * Test that assigning in a branch does not remove the assignment of a CR fragment, which is deleted in the branch,
	 * and that the merge removes it together with the CR fragment
	 * @throws Exception
	 */
	@Test
	public void testAssignInBranchWithDeleted() throws Exception {
		BranchModel branch = createBranch("Feature");
		int crId = createCr();
		ContentRepositoryFragmentModel created;

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel deleted = create(client, null, "Deleted");
			assertThat(status(assign(client, null, crId, deleted.getId()))).as("Status of assigning").isEqualTo(Status.CREATED.getStatusCode());
			assertThat(status(target(client, branch, deleted.getId()).request().delete())).as("Status of deletion in branch")
					.isEqualTo(Status.NO_CONTENT.getStatusCode());

			created = create(client, branch, "Created");
			assertThat(status(assign(client, branch, crId, created.getId()))).as("Status of assigning in the branch")
					.isEqualTo(Status.CREATED.getStatusCode());

			assertThat(crFragmentIds(client, branch, crId)).as("Assigned CR fragments in the branch").containsExactly(created.getId());
			assertThat(crFragmentIds(client, null, crId)).as("Assigned CR fragments in the default branch").containsExactly(deleted.getId());
			assertThat(assignmentRows(crId)).as("Assignment rows").containsExactlyInAnyOrder(deleted.getId(), created.getId());

			assertMergeSuccess(client, branch);

			assertThat(crFragmentIds(client, null, crId)).as("Assigned CR fragments after merge").containsExactly(created.getId());
		}
		assertThat(assignmentRows(crId)).as("Assignment rows after merge").containsExactly(created.getId());
	}

	/**
	 * Test that deleting the branch removes the assignments of the CR fragments created in the branch
	 * @throws Exception
	 */
	@Test
	public void testDeleteBranchWithAssignment() throws Exception {
		BranchModel branch = createBranch("Feature");
		int crId = createCr();

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel created = create(client, branch, "Created");
			assertThat(status(assign(client, branch, crId, created.getId()))).as("Status of assigning in the branch")
					.isEqualTo(Status.CREATED.getStatusCode());
			assertThat(assignmentRows(crId)).as("Assignment rows").containsExactly(created.getId());

			Response response = client.get().base().path("branch").path(Integer.toString(branch.getId())).request().delete();
			assertThat(response.getStatus()).as("Status of branch deletion").isEqualTo(Status.NO_CONTENT.getStatusCode());
			response.close();
		}
		assertThat(assignmentRows(crId)).as("Assignment rows after branch deletion").isEmpty();
	}

	/**
	 * Test the conflict "modified" and keeping the copy: entries added to the original are adopted, entries deleted in the branch are not restored
	 * @throws Exception
	 */
	@Test
	public void testConflictModifiedAndKeep() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel fragment = create(client, null, "Fragment");
			int aId = addEntry(client, null, fragment.getId(), "a", "A").getId();
			int xId = addEntry(client, null, fragment.getId(), "x", "X").getId();
			assertThat(status(target(client, branch, fragment.getId(), "entries", Integer.toString(aId)).request().delete()))
					.as("Status of entry deletion in branch").isEqualTo(Status.NO_CONTENT.getStatusCode());
			addEntry(client, branch, fragment.getId(), "b", "B");
			addEntry(client, null, fragment.getId(), "c", "C");

			assertMergeConflict(client, branch, fragment.getId(), "Fragment", Reason.modified);

			ContentRepositoryFragmentResponse kept = target(client, branch, fragment.getId(), "keep").request().post(Entity.json(""),
					ContentRepositoryFragmentResponse.class);
			client.get().assertResponse(kept);
			assertThat(entries(client, branch, fragment.getId())).as("Entries in branch after keep").containsExactlyInAnyOrder("x:X", "b:B", "c:C");

			assertMergeSuccess(client, branch);
			assertThat(entries(client, null, fragment.getId())).as("Entries after merge").containsExactlyInAnyOrder("x:X", "b:B", "c:C");
			assertThat(entryIds(client, null, fragment.getId())).as("Entry IDs after merge").contains(xId).doesNotContain(aId);
		}
	}

	/**
	 * Test the conflict "deleted" and keeping the copy, which is then created in the default branch (with its own permissions)
	 * @throws Exception
	 */
	@Test
	public void testConflictDeletedAndKeep() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel fragment = create(client, null, "Fragment");
			addEntry(client, branch, fragment.getId(), "a", "A");
			int copyId = get(client, branch, fragment.getId()).getId();
			assertThat(status(target(client, null, fragment.getId()).request().delete())).as("Status of deletion in default branch")
					.isEqualTo(Status.NO_CONTENT.getStatusCode());

			assertMergeConflict(client, branch, fragment.getId(), "Fragment", Reason.deleted);

			ContentRepositoryFragmentResponse kept = target(client, branch, fragment.getId(), "keep").request().post(Entity.json(""),
					ContentRepositoryFragmentResponse.class);
			client.get().assertResponse(kept);
			assertThat(permCount(copyId)).as("Number of permission entries of the kept copy").isGreaterThan(0);

			assertMergeSuccess(client, branch);
			assertThat(entries(client, null, copyId)).as("Entries of kept CR fragment after merge").containsExactly("a:A");
		}
	}

	/**
	 * Test the conflict "duplicate": a CR fragment created in the branch has the name of a CR fragment created in the default branch afterwards
	 * @throws Exception
	 */
	@Test
	public void testConflictDuplicate() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel created = create(client, branch, "Fragment");
			create(client, null, "Fragment");

			assertMergeConflict(client, branch, created.getId(), "Fragment", Reason.duplicate);
		}
	}

	/**
	 * Test that deleting a branch removes its CR fragments and the recorded entry deletions
	 * @throws Exception
	 */
	@Test
	public void testDeleteBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			ContentRepositoryFragmentModel fragment = create(client, null, "Fragment");
			int aId = addEntry(client, null, fragment.getId(), "a", "A").getId();
			addEntry(client, branch, fragment.getId(), "b", "B");
			assertThat(status(target(client, branch, fragment.getId(), "entries", Integer.toString(aId)).request().delete()))
					.as("Status of entry deletion in branch").isEqualTo(Status.NO_CONTENT.getStatusCode());
			create(client, branch, "Created");

			Response response = client.get().base().path("branch").path(Integer.toString(branch.getId())).request().delete();
			assertThat(response.getStatus()).as("Status of branch deletion").isEqualTo(Status.NO_CONTENT.getStatusCode());
			response.close();

			assertThat(entries(client, null, fragment.getId())).as("Entries in default branch").containsExactly("a:A");
			assertThat(listNames(client, null)).as("CR fragments in default branch").containsExactly("Fragment");
		}
		assertThat(countBranchRows(branch)).as("Number of CR fragments in deleted branch").isEqualTo(0);
		assertThat(supply(() -> DBUtils.select("SELECT COUNT(*) c FROM cr_fragment_entry_branch_deleted", DBUtils.firstInt("c"))))
				.as("Number of recorded entry deletions").isEqualTo(0);
	}

	/**
	 * Test that the copy uses the permissions of the original, and that the permissions on the branch are required
	 * @throws Exception
	 */
	@Test
	public void testPermissions() throws Exception {
		BranchModel branch = createBranch("Feature");
		ContentRepositoryFragmentModel visible;
		ContentRepositoryFragmentModel hidden;
		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			visible = create(client, null, "Visible");
			addEntry(client, null, visible.getId(), "a", "A");
			hidden = create(client, null, "Hidden");
		}
		int visibleId = visible.getId();
		operate(() -> PermHandler.setPermissions(CrFragment.TYPE_CR_FRAGMENT, visibleId, Arrays.asList(subGroup),
				Permissions.get(PERM_VIEW, PERM_CONTENTREPOSITORY_UPDATE).toString()));
		operate(() -> PermHandler.setPermissions(CrFragment.TYPE_CR_FRAGMENT, hidden.getId(), Arrays.asList(subGroup), PermHandler.EMPTY_PERM));

		try (LoggedInClient client = restContext.client(USER_LOGIN, PASSWORD)) {
			// without permissions on the branch
			assertThat(status(target(client, branch, visibleId).request().get())).as("Status of get without permission on branch")
					.isEqualTo(Status.FORBIDDEN.getStatusCode());

			// view permission on the branch is not sufficient for modifications
			operate(() -> PermHandler.setPermissions(Branch.TYPE_BRANCH, branch.getId(), Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString()));
			assertThat(status(target(client, branch, visibleId, "entries").request().post(Entity.json(entry("b", "B")))))
					.as("Status of adding an entry with view permission on branch").isEqualTo(Status.FORBIDDEN.getStatusCode());

			// with edit permission on the branch, the copy can be modified and is visible with the permissions of the original
			operate(() -> PermHandler.setPermissions(Branch.TYPE_BRANCH, branch.getId(), Arrays.asList(subGroup), PermHandler.FULL_PERM));
			addEntry(client, branch, visibleId, "b", "B");
			int copyId = get(client, branch, visibleId).getId();
			assertThat(entries(client, branch, copyId)).as("Entries of copy").containsExactlyInAnyOrder("a:A", "b:B");
			assertThat(listNames(client, branch)).as("CR fragments visible in branch").containsExactly("Visible");
		}
		int copyPermCount = supply(() -> DBUtils.select(
				"SELECT COUNT(*) c FROM perm WHERE o_type = ? AND o_id IN (SELECT id FROM cr_fragment WHERE branch_id != 0)",
				ps -> ps.setInt(1, CrFragment.TYPE_CR_FRAGMENT), DBUtils.firstInt("c")));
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
	 * Get the target for the CR fragment resource
	 * @param client client
	 * @param branch optional branch
	 * @param id optional ID of the CR fragment (null for the resource itself)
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
	 * Create a CR fragment
	 * @param client client
	 * @param branch optional branch
	 * @param name name
	 * @return created CR fragment
	 * @throws Exception
	 */
	protected static ContentRepositoryFragmentModel create(LoggedInClient client, BranchModel branch, String name) throws Exception {
		ContentRepositoryFragmentModel model = new ContentRepositoryFragmentModel();
		model.setName(name);
		ContentRepositoryFragmentResponse response = target(client, branch, null).request().post(Entity.json(model), ContentRepositoryFragmentResponse.class);
		client.get().assertResponse(response);
		return response.getContentRepositoryFragment();
	}

	/**
	 * Get the CR fragment
	 * @param client client
	 * @param branch optional branch
	 * @param id ID
	 * @return CR fragment
	 * @throws Exception
	 */
	protected static ContentRepositoryFragmentModel get(LoggedInClient client, BranchModel branch, int id) throws Exception {
		ContentRepositoryFragmentResponse response = target(client, branch, id).request().get(ContentRepositoryFragmentResponse.class);
		client.get().assertResponse(response);
		return response.getContentRepositoryFragment();
	}

	/**
	 * Change the name of the CR fragment
	 * @param client client
	 * @param branch optional branch
	 * @param id ID
	 * @param name new name
	 * @throws Exception
	 */
	protected static void update(LoggedInClient client, BranchModel branch, int id, String name) throws Exception {
		ContentRepositoryFragmentModel model = new ContentRepositoryFragmentModel();
		model.setName(name);
		ContentRepositoryFragmentResponse response = target(client, branch, id).request().put(Entity.json(model), ContentRepositoryFragmentResponse.class);
		client.get().assertResponse(response);
	}

	/**
	 * Create an entry model
	 * @param tagname tagname
	 * @param mapname mapname
	 * @return entry model
	 */
	protected static ContentRepositoryFragmentEntryModel entry(String tagname, String mapname) {
		ContentRepositoryFragmentEntryModel model = new ContentRepositoryFragmentEntryModel();
		model.setTagname(tagname);
		model.setMapname(mapname);
		model.setObjType(OBJ_TYPE);
		model.setAttributeType(1);
		return model;
	}

	/**
	 * Add an entry
	 * @param client client
	 * @param branch optional branch
	 * @param id CR fragment ID
	 * @param tagname tagname
	 * @param mapname mapname
	 * @return created entry
	 * @throws Exception
	 */
	protected static ContentRepositoryFragmentEntryModel addEntry(LoggedInClient client, BranchModel branch, int id, String tagname, String mapname)
			throws Exception {
		ContentRepositoryFragmentEntryResponse response = target(client, branch, id, "entries").request().post(Entity.json(entry(tagname, mapname)),
				ContentRepositoryFragmentEntryResponse.class);
		client.get().assertResponse(response);
		return response.getEntry();
	}

	/**
	 * Get the entries as "tagname:mapname"
	 * @param client client
	 * @param branch optional branch
	 * @param id CR fragment ID
	 * @return list of entries
	 * @throws Exception
	 */
	protected static List<String> entries(LoggedInClient client, BranchModel branch, int id) throws Exception {
		return entryModels(client, branch, id).stream().map(e -> e.getTagname() + ":" + e.getMapname()).collect(Collectors.toList());
	}

	/**
	 * Get the entry IDs
	 * @param client client
	 * @param branch optional branch
	 * @param id CR fragment ID
	 * @return list of entry IDs
	 * @throws Exception
	 */
	protected static List<Integer> entryIds(LoggedInClient client, BranchModel branch, int id) throws Exception {
		return entryModels(client, branch, id).stream().map(ContentRepositoryFragmentEntryModel::getId).collect(Collectors.toList());
	}

	/**
	 * Get the entries
	 * @param client client
	 * @param branch optional branch
	 * @param id CR fragment ID
	 * @return list of entries
	 * @throws Exception
	 */
	protected static List<ContentRepositoryFragmentEntryModel> entryModels(LoggedInClient client, BranchModel branch, int id) throws Exception {
		ContentRepositoryFragmentEntryListResponse response = target(client, branch, id, "entries").request().get(ContentRepositoryFragmentEntryListResponse.class);
		client.get().assertResponse(response);
		return response.getItems();
	}

	/**
	 * List the names of the CR fragments created in the tests (CR fragments of the test data are ignored)
	 * @param client client
	 * @param branch optional branch
	 * @return list of names
	 * @throws Exception
	 */
	protected static List<String> listNames(LoggedInClient client, BranchModel branch) throws Exception {
		ContentRepositoryFragmentListResponse response = target(client, branch, null).request().get(ContentRepositoryFragmentListResponse.class);
		client.get().assertResponse(response);
		return response.getItems().stream().filter(f -> f.getId() > maxFragmentId).map(ContentRepositoryFragmentModel::getName).collect(Collectors.toList());
	}

	/**
	 * Assign the CR fragment to the ContentRepository
	 * @param client client
	 * @param crId ContentRepository ID
	 * @param fragmentId CR fragment ID
	 * @return response
	 * @throws Exception
	 */
	protected static Response assign(LoggedInClient client, int crId, int fragmentId) throws Exception {
		return client.get().base().path("contentrepositories").path(Integer.toString(crId)).path("cr_fragments").path(Integer.toString(fragmentId)).request()
				.put(Entity.json(""));
	}

	/**
	 * Create a Mesh ContentRepository, on which the node group has all permissions
	 * @return ContentRepository ID
	 * @throws NodeException
	 */
	protected static int createCr() throws NodeException {
		ContentRepository cr = Builder.create(ContentRepository.class, c -> {
			c.setCrType(Type.mesh);
			c.setName("CR Fragment Branch Test");
		}).build();
		operate(() -> PermHandler.setPermissions(ContentRepository.TYPE_CONTENTREPOSITORY, cr.getId(), Arrays.asList(nodeGroup), PermHandler.FULL_PERM));
		return cr.getId();
	}

	/**
	 * Get the target for the CR fragments of the ContentRepository
	 * @param client client
	 * @param branch optional branch
	 * @param crId ContentRepository ID
	 * @param fragmentId optional CR fragment ID
	 * @return target
	 * @throws Exception
	 */
	protected static WebTarget crTarget(LoggedInClient client, BranchModel branch, int crId, Integer fragmentId) throws Exception {
		WebTarget target = client.get().base().path("contentrepositories").path(Integer.toString(crId)).path("cr_fragments");
		if (fragmentId != null) {
			target = target.path(Integer.toString(fragmentId));
		}
		if (branch != null) {
			target = target.queryParam("branch", branch.getId());
		}
		return target;
	}

	/**
	 * Assign the CR fragment to the ContentRepository
	 * @param client client
	 * @param branch optional branch
	 * @param crId ContentRepository ID
	 * @param fragmentId CR fragment ID
	 * @return response
	 * @throws Exception
	 */
	protected static Response assign(LoggedInClient client, BranchModel branch, int crId, int fragmentId) throws Exception {
		return crTarget(client, branch, crId, fragmentId).request().put(Entity.json(""));
	}

	/**
	 * Remove the CR fragment from the ContentRepository
	 * @param client client
	 * @param branch optional branch
	 * @param crId ContentRepository ID
	 * @param fragmentId CR fragment ID
	 * @return response
	 * @throws Exception
	 */
	protected static Response unassign(LoggedInClient client, BranchModel branch, int crId, int fragmentId) throws Exception {
		return crTarget(client, branch, crId, fragmentId).request().delete();
	}

	/**
	 * Get the IDs of the CR fragments assigned to the ContentRepository
	 * @param client client
	 * @param branch optional branch
	 * @param crId ContentRepository ID
	 * @return list of IDs
	 * @throws Exception
	 */
	protected static List<Integer> crFragmentIds(LoggedInClient client, BranchModel branch, int crId) throws Exception {
		ContentRepositoryFragmentListResponse response = crTarget(client, branch, crId, null).request().get(ContentRepositoryFragmentListResponse.class);
		client.get().assertResponse(response);
		return response.getItems().stream().map(ContentRepositoryFragmentModel::getId).collect(Collectors.toList());
	}

	/**
	 * Get the IDs of the CR fragments in the assignment table for the ContentRepository
	 * @param crId ContentRepository ID
	 * @return list of CR fragment IDs
	 * @throws NodeException
	 */
	protected static List<Integer> assignmentRows(int crId) throws NodeException {
		return supply(() -> DBUtils.select("SELECT cr_fragment_id id FROM contentrepository_cr_fragment WHERE contentrepository_id = ?",
				ps -> ps.setInt(1, crId), DBUtils.IDLIST));
	}

	/**
	 * Get the mapnames of the entries, which the ContentRepository gets from its CR fragments
	 * @param client client
	 * @param crId ContentRepository ID
	 * @return list of mapnames
	 * @throws Exception
	 */
	protected static List<String> crMapnames(LoggedInClient client, int crId) throws Exception {
		TagmapEntryListResponse response = client.get().base().path("contentrepositories").path(Integer.toString(crId)).path("entries")
				.queryParam("fragments", true).request().get(TagmapEntryListResponse.class);
		client.get().assertResponse(response);
		return response.getItems().stream().filter(e -> e.getFragmentName() != null).map(e -> e.getMapname()).collect(Collectors.toList());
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
		assertThat(conflict.getType()).as("Conflict type").isEqualTo("cr_fragment");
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
	 * Count the CR fragments of the branch
	 * @param branch branch
	 * @return number of rows
	 * @throws NodeException
	 */
	protected static int countBranchRows(BranchModel branch) throws NodeException {
		return supply(() -> DBUtils.select("SELECT id FROM cr_fragment WHERE branch_id = ?", ps -> ps.setInt(1, branch.getId()), DBUtils.IDS).size());
	}

	/**
	 * Count the permission entries of the CR fragment
	 * @param id CR fragment ID
	 * @return number of permission entries
	 * @throws NodeException
	 */
	protected static int permCount(int id) throws NodeException {
		return supply(() -> DBUtils.select("SELECT COUNT(*) c FROM perm WHERE o_type = ? AND o_id = ?", ps -> {
			ps.setInt(1, CrFragment.TYPE_CR_FRAGMENT);
			ps.setInt(2, id);
		}, DBUtils.firstInt("c")));
	}
}
