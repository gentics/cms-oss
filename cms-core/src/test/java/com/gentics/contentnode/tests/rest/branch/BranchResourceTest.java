package com.gentics.contentnode.tests.rest.branch;

import static com.gentics.contentnode.perm.PermHandler.PERM_CHANGE_PERM;
import static com.gentics.contentnode.perm.PermHandler.PERM_CONTENTREPOSITORY_CREATE;
import static com.gentics.contentnode.perm.PermHandler.PERM_CONTENTREPOSITORY_DELETE;
import static com.gentics.contentnode.perm.PermHandler.PERM_CONTENTREPOSITORY_UPDATE;
import static com.gentics.contentnode.perm.PermHandler.PERM_VIEW;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import jakarta.ws.rs.client.Entity;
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
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.SystemUser;
import com.gentics.contentnode.object.UserGroup;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.Permissions;
import com.gentics.contentnode.rest.client.exceptions.RestException;
import com.gentics.contentnode.rest.model.BranchListResponse;
import com.gentics.contentnode.rest.model.BranchModel;
import com.gentics.contentnode.rest.model.request.SetPermsRequest;
import com.gentics.contentnode.rest.model.response.BranchResponse;
import com.gentics.contentnode.rest.model.response.GenericResponse;
import com.gentics.contentnode.rest.model.response.Message;
import com.gentics.contentnode.rest.model.response.ResponseCode;
import com.gentics.contentnode.tests.assertj.GCNAssertions;
import com.gentics.contentnode.testutils.Creator;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.RESTAppContext;
import com.gentics.contentnode.testutils.RESTAppContext.LoggedInClient;

/**
 * Test cases for the management of branches via the REST resource /branch
 */
public class BranchResourceTest {
	private static DBTestContext testContext = new DBTestContext();

	private static RESTAppContext restContext = new RESTAppContext();

	@ClassRule
	public static RuleChain chain = RuleChain.outerRule(testContext).around(restContext);

	private final static String PATH = "branch";

	/**
	 * Admin user (member of the node group)
	 */
	private final static String ADMIN_LOGIN = "branchadmin";

	/**
	 * Restricted user (member of a subgroup of the node group)
	 */
	private final static String USER_LOGIN = "branchuser";

	private final static String PASSWORD = "test";

	private static UserGroup nodeGroup;

	private static UserGroup subGroup;

	private static SystemUser admin;

	private static SystemUser user;

	/**
	 * Initial permissions on the admin type for the node group, as set by the changelog
	 */
	private static String initialNodeGroupPerm;

	@BeforeClass
	public static void setupOnce() throws NodeException {
		if (TransactionManager.getCurrentTransactionOrNull() != null) {
			TransactionManager.getCurrentTransaction().commit();
		}

		// read the initial permissions before any test changes them
		initialNodeGroupPerm = Trx.supply(() -> DBUtils.select(
				"SELECT perm FROM perm WHERE usergroup_id = 2 AND o_type = " + Branch.TYPE_BRANCHES, rs -> {
					return rs.next() ? rs.getString("perm") : null;
				}));

		nodeGroup = Trx.supply(t -> t.getObject(UserGroup.class, 2));
		subGroup = Trx.supply(() -> Creator.createUsergroup("Branch Subgroup", "", nodeGroup));
		admin = Trx.supply(() -> Creator.createUser(ADMIN_LOGIN, PASSWORD, "Branch", "Admin", "", Arrays.asList(nodeGroup)));
		user = Trx.supply(() -> Creator.createUser(USER_LOGIN, PASSWORD, "Branch", "User", "", Arrays.asList(subGroup)));
	}

	@Before
	public void setup() throws NodeException {
		Trx.operate(() -> {
			Transaction t = TransactionManager.getCurrentTransaction();
			for (Branch branch : t.getObjects(Branch.class, DBUtils.select("SELECT id FROM branch", DBUtils.IDS))) {
				branch.delete(true);
			}
		});

		// the node group has all permissions, the subgroup has only access to the admin parts (but not on branches)
		Trx.operate(() -> {
			PermHandler.setPermissions(Branch.TYPE_BRANCHES, Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
			PermHandler.setPermissions(PermHandler.TYPE_ADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(PermHandler.TYPE_CONADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(Branch.TYPE_BRANCHES, Arrays.asList(subGroup), PermHandler.EMPTY_PERM);
		});
	}

	/**
	 * Test that the changelog grants the node group the same permissions on branches as on contentrepositories
	 * @throws NodeException
	 */
	@Test
	public void testInitialAdminPermissions() throws NodeException {
		String crPerm = Trx.supply(() -> DBUtils.select(
				"SELECT perm FROM perm WHERE usergroup_id = 2 AND o_type = 10207", rs -> {
					return rs.next() ? rs.getString("perm") : null;
				}));
		assertThat(crPerm).as("Permissions on ContentRepositories").isNotNull();
		assertThat(initialNodeGroupPerm).as("Initial permissions on Branches").isEqualTo(crPerm);
	}

	/**
	 * Test creating a branch with all attributes
	 * @throws Exception
	 */
	@Test
	public void testCreate() throws Exception {
		int before = (int) (System.currentTimeMillis() / 1000);
		BranchModel created = create(ADMIN_LOGIN, model("Feature A").setDescription("The description"));
		int after = (int) (System.currentTimeMillis() / 1000);

		assertThat(created.getId()).as("ID").isNotNull().isPositive();
		assertThat(created.getGlobalId()).as("Global ID").isNotBlank();
		assertThat(created.getName()).as("Name").isEqualTo("Feature A");
		assertThat(created.getDescription()).as("Description").isEqualTo("The description");
		assertThat(created.getCreator()).as("Creator").isNotNull();
		assertThat(created.getCreator().getId()).as("Creator ID").isEqualTo(admin.getId());
		assertThat(created.getEditor()).as("Editor").isNotNull();
		assertThat(created.getEditor().getId()).as("Editor ID").isEqualTo(admin.getId());
		assertThat(created.getCdate()).as("Creation date").isBetween(before, after);
		assertThat(created.getEdate()).as("Edit date").isBetween(before, after);

		// get it again
		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			BranchResponse response = client.get().base().path(PATH).path(Integer.toString(created.getId())).request().get(BranchResponse.class);
			client.get().assertResponse(response);
			BranchModel loaded = response.getBranch();
			assertThat(loaded.getName()).as("Loaded name").isEqualTo("Feature A");
			assertThat(loaded.getDescription()).as("Loaded description").isEqualTo("The description");
			assertThat(loaded.getGlobalId()).as("Loaded global ID").isEqualTo(created.getGlobalId());
			assertThat(loaded.getCreator().getId()).as("Loaded creator ID").isEqualTo(admin.getId());

			// get by global ID
			response = client.get().base().path(PATH).path(created.getGlobalId()).request().get(BranchResponse.class);
			client.get().assertResponse(response);
			assertThat(response.getBranch().getId()).as("ID loaded by global ID").isEqualTo(created.getId());
		}
	}

	/**
	 * Test listing branches
	 * @throws Exception
	 */
	@Test
	public void testList() throws Exception {
		create(ADMIN_LOGIN, model("Feature A"));
		create(ADMIN_LOGIN, model("Feature B"));

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			BranchListResponse list = client.get().base().path(PATH).queryParam("sort", "name").request().get(BranchListResponse.class);
			client.get().assertResponse(list);
			assertThat(list.getItems().stream().map(BranchModel::getName).collect(Collectors.toList())).as("Listed names")
					.containsExactly("Feature A", "Feature B");
		}
	}

	/**
	 * Test that the name must be unique
	 * @throws Exception
	 */
	@Test
	public void testDuplicateName() throws Exception {
		create(ADMIN_LOGIN, model("Feature A"));

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Response response = post(client, model("Feature A"));
			assertThat(response.getStatus()).as("Response status").isEqualTo(Status.CONFLICT.getStatusCode());
			GenericResponse body = response.readEntity(GenericResponse.class);
			assertThat(body.getResponseInfo().getResponseCode()).as("Response code").isEqualTo(ResponseCode.INVALIDDATA);
			GCNAssertions.assertThat(body).containsMessage(Message.Type.CRITICAL, "branch.duplicate.name", "Feature A");
		}
		assertThat(countBranches()).as("Number of branches").isEqualTo(1);
	}

	/**
	 * Test that updating to the name of another branch fails
	 * @throws Exception
	 */
	@Test
	public void testUpdateDuplicateName() throws Exception {
		create(ADMIN_LOGIN, model("Feature A"));
		BranchModel other = create(ADMIN_LOGIN, model("Feature B"));

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Response response = client.get().base().path(PATH).path(Integer.toString(other.getId())).request()
					.put(Entity.entity(new BranchModel().setName("Feature A"), MediaType.APPLICATION_JSON_TYPE));
			assertThat(response.getStatus()).as("Response status").isEqualTo(Status.CONFLICT.getStatusCode());
		}
	}

	/**
	 * Test that the name is mandatory
	 * @throws Exception
	 */
	@Test
	public void testMandatoryName() throws Exception {
		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			for (BranchModel invalid : Arrays.asList(model(null), model("  "))) {
				Response response = post(client, invalid);
				assertThat(response.getStatus()).as("Response status").isEqualTo(Status.BAD_REQUEST.getStatusCode());
				response.close();
			}
		}
		assertThat(countBranches()).as("Number of branches").isEqualTo(0);
	}

	/**
	 * Test updating a branch: name and description are changed, editor and edit date are updated, creator is unchanged
	 * @throws Exception
	 */
	@Test
	public void testUpdate() throws Exception {
		// create as the restricted user (who gets create permission for that)
		Trx.operate(() -> PermHandler.setPermissions(Branch.TYPE_BRANCHES, Arrays.asList(subGroup),
				Permissions.get(PERM_VIEW, PERM_CONTENTREPOSITORY_CREATE).toString()));
		BranchModel created = create(USER_LOGIN, model("Feature A").setDescription("Old description"));

		// make the creation date and edit date older, so that the update can be detected
		Trx.operate(() -> DBUtils.update("UPDATE branch SET cdate = 1000, edate = 1000 WHERE id = ?", created.getId()));
		Trx.operate(t -> t.dirtObjectCache(Branch.class, created.getId()));

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			BranchResponse response = client.get().base().path(PATH).path(Integer.toString(created.getId())).request()
					.put(Entity.entity(new BranchModel().setName("Feature B").setDescription("New description"), MediaType.APPLICATION_JSON_TYPE),
							BranchResponse.class);
			client.get().assertResponse(response);
			BranchModel updated = response.getBranch();

			assertThat(updated.getName()).as("Name").isEqualTo("Feature B");
			assertThat(updated.getDescription()).as("Description").isEqualTo("New description");
			assertThat(updated.getCdate()).as("Creation date").isEqualTo(1000);
			assertThat(updated.getEdate()).as("Edit date").isGreaterThan(1000);
			assertThat(updated.getCreator().getId()).as("Creator ID").isEqualTo(user.getId());
			assertThat(updated.getEditor().getId()).as("Editor ID").isEqualTo(admin.getId());
		}
	}

	/**
	 * Test deleting a branch, which also removes its permissions
	 * @throws Exception
	 */
	@Test
	public void testDelete() throws Exception {
		BranchModel created = create(ADMIN_LOGIN, model("Feature A"));
		assertThat(countPerms(created.getId())).as("Number of permission entries before deletion").isPositive();

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			Response response = client.get().base().path(PATH).path(Integer.toString(created.getId())).request().delete();
			assertThat(response.getStatus()).as("Response status").isEqualTo(Status.NO_CONTENT.getStatusCode());

			response = client.get().base().path(PATH).path(Integer.toString(created.getId())).request().get();
			assertThat(response.getStatus()).as("Response status of get after delete").isEqualTo(Status.NOT_FOUND.getStatusCode());
		}

		assertThat(countBranches()).as("Number of branches").isEqualTo(0);
		assertThat(countPerms(created.getId())).as("Number of permission entries after deletion").isEqualTo(0);
	}

	/**
	 * Test that the creating groups get initial permissions (without the grant permission, if the group may not grant permissions on the admin type)
	 * @throws Exception
	 */
	@Test
	public void testInitialPermissions() throws Exception {
		Trx.operate(() -> PermHandler.setPermissions(Branch.TYPE_BRANCHES, Arrays.asList(subGroup),
				Permissions.get(PERM_VIEW, PERM_CONTENTREPOSITORY_CREATE).toString()));
		BranchModel created = create(USER_LOGIN, model("Feature A"));

		assertPermBits(subGroup, created.getId(), PERM_VIEW, PERM_CONTENTREPOSITORY_UPDATE, PERM_CONTENTREPOSITORY_DELETE);
		// node group may grant permissions on the admin type (FULL_PERM)
		assertPermBits(nodeGroup, created.getId(), PERM_VIEW, PERM_CHANGE_PERM, PERM_CONTENTREPOSITORY_UPDATE, PERM_CONTENTREPOSITORY_DELETE);
	}

	/**
	 * Test that a user without create permission cannot create branches
	 * @throws Exception
	 */
	@Test
	public void testCreateWithoutPermission() throws Exception {
		Trx.operate(() -> PermHandler.setPermissions(Branch.TYPE_BRANCHES, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString()));

		try (LoggedInClient client = restContext.client(USER_LOGIN, PASSWORD)) {
			Response response = post(client, model("Feature A"));
			assertThat(response.getStatus()).as("Response status").isEqualTo(Status.FORBIDDEN.getStatusCode());
		}
		assertThat(countBranches()).as("Number of branches").isEqualTo(0);
	}

	/**
	 * Test that a user without view permission on the admin type cannot list branches
	 * @throws Exception
	 */
	@Test
	public void testListWithoutAdminPermission() throws Exception {
		try (LoggedInClient client = restContext.client(USER_LOGIN, PASSWORD)) {
			Response response = client.get().base().path(PATH).request().get();
			assertThat(response.getStatus()).as("Response status").isEqualTo(Status.FORBIDDEN.getStatusCode());
		}
	}

	/**
	 * Test that permissions on single branches can be set via the /perm resource, and are respected for list, get, update, delete and merge
	 * @throws Exception
	 */
	@Test
	public void testInstancePermissions() throws Exception {
		BranchModel visible = create(ADMIN_LOGIN, model("Feature A"));
		BranchModel hidden = create(ADMIN_LOGIN, model("Feature B"));

		// user may view the admin type
		Trx.operate(() -> PermHandler.setPermissions(Branch.TYPE_BRANCHES, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString()));

		// admin grants view permission on the first one via the REST API
		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			GenericResponse response = client.get().base().path("perm").path("branch").path(Integer.toString(visible.getId()))
					.request().post(Entity.entity(new SetPermsRequest().setGroupId(subGroup.getId()).setPerm(Permissions.get(PERM_VIEW).toString()),
							MediaType.APPLICATION_JSON_TYPE), GenericResponse.class);
			client.get().assertResponse(response);
		}

		try (LoggedInClient client = restContext.client(USER_LOGIN, PASSWORD)) {
			BranchListResponse list = client.get().base().path(PATH).request().get(BranchListResponse.class);
			client.get().assertResponse(list);
			List<String> names = list.getItems().stream().map(BranchModel::getName).collect(Collectors.toList());
			assertThat(names).as("Listed names").containsExactly("Feature A");

			Response response = client.get().base().path(PATH).path(Integer.toString(visible.getId())).request().get();
			assertThat(response.getStatus()).as("Status of get visible").isEqualTo(Status.OK.getStatusCode());
			response.close();

			response = client.get().base().path(PATH).path(Integer.toString(hidden.getId())).request().get();
			assertThat(response.getStatus()).as("Status of get hidden").isEqualTo(Status.FORBIDDEN.getStatusCode());
			response.close();

			response = client.get().base().path(PATH).path(Integer.toString(visible.getId())).request()
					.put(Entity.entity(new BranchModel().setName("Changed"), MediaType.APPLICATION_JSON_TYPE));
			assertThat(response.getStatus()).as("Status of update without update permission").isEqualTo(Status.FORBIDDEN.getStatusCode());
			response.close();

			response = client.get().base().path(PATH).path(Integer.toString(visible.getId())).path("merge").request()
					.post(Entity.entity("", MediaType.APPLICATION_JSON_TYPE));
			assertThat(response.getStatus()).as("Status of merge without update permission").isEqualTo(Status.FORBIDDEN.getStatusCode());
			response.close();

			response = client.get().base().path(PATH).path(Integer.toString(visible.getId())).request().delete();
			assertThat(response.getStatus()).as("Status of delete without delete permission").isEqualTo(Status.FORBIDDEN.getStatusCode());
			response.close();
		}
		assertThat(countBranches()).as("Number of branches").isEqualTo(2);
	}

	/**
	 * Create a model
	 * @param name name
	 * @return model
	 */
	protected static BranchModel model(String name) {
		return new BranchModel().setName(name);
	}

	/**
	 * Post the model to create a branch
	 * @param client client
	 * @param model model
	 * @return response
	 */
	protected static Response post(LoggedInClient client, BranchModel model) throws RestException {
		return client.get().base().path(PATH).request().post(Entity.entity(model, MediaType.APPLICATION_JSON_TYPE));
	}

	/**
	 * Create a branch as the given user and assert success
	 * @param login login
	 * @param model model
	 * @return created model
	 * @throws RestException
	 */
	protected static BranchModel create(String login, BranchModel model) throws RestException {
		try (LoggedInClient client = restContext.client(login, PASSWORD)) {
			BranchResponse response = client.get().base().path(PATH).request().post(Entity.entity(model, MediaType.APPLICATION_JSON_TYPE),
					BranchResponse.class);
			client.get().assertResponse(response);
			assertThat(response.getBranch()).as("Created branch").isNotNull();
			return response.getBranch();
		}
	}

	/**
	 * Count the branches in the DB
	 * @return count
	 * @throws NodeException
	 */
	protected static int countBranches() throws NodeException {
		return Trx.supply(() -> DBUtils.select("SELECT id FROM branch", DBUtils.IDS).size());
	}

	/**
	 * Count the permission entries of the branch
	 * @param id ID
	 * @return count
	 * @throws NodeException
	 */
	protected static int countPerms(int id) throws NodeException {
		return Trx.supply(() -> DBUtils.select("SELECT usergroup_id id FROM perm WHERE o_type = ? AND o_id = ?", ps -> {
			ps.setInt(1, Branch.TYPE_BRANCH);
			ps.setInt(2, id);
		}, DBUtils.IDS).size());
	}

	/**
	 * Assert that the group has exactly the given permission bits on the branch
	 * @param group group
	 * @param id branch ID
	 * @param bits expected bits
	 * @throws NodeException
	 */
	protected static void assertPermBits(UserGroup group, int id, Integer... bits) throws NodeException {
		Set<Integer> expected = new HashSet<>(Arrays.asList(bits));
		Trx.operate(t -> {
			PermHandler groupPermHandler = t.getGroupPermHandler(group.getId());
			for (int bit = 0; bit < 32; bit++) {
				assertThat(groupPermHandler.checkPermissionBit(Branch.TYPE_BRANCH, id, bit))
						.as(String.format("Permission bit %d for group %s", bit, group.getName())).isEqualTo(expected.contains(bit));
			}
		});
	}
}
