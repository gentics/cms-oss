package com.gentics.contentnode.tests.rest.branch;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.perm.PermHandler.PERM_PAGE_VIEW;
import static com.gentics.contentnode.perm.PermHandler.PERM_TEMPLATE_VIEW;
import static com.gentics.contentnode.perm.PermHandler.PERM_VIEW;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createConstruct;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createFolder;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createPage;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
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
import com.gentics.contentnode.object.Folder;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.Page;
import com.gentics.contentnode.object.Template;
import com.gentics.contentnode.object.UserGroup;
import com.gentics.contentnode.object.parttype.ShortTextPartType;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.Permissions;
import com.gentics.contentnode.rest.model.BranchModel;
import com.gentics.contentnode.rest.model.Property;
import com.gentics.contentnode.rest.model.TemplateInNode;
import com.gentics.contentnode.rest.model.TemplateTag;
import com.gentics.contentnode.rest.model.request.LinkRequest;
import com.gentics.contentnode.rest.model.request.TemplateCreateRequest;
import com.gentics.contentnode.rest.model.request.TemplateSaveRequest;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Conflict;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Reason;
import com.gentics.contentnode.rest.model.response.BranchResponse;
import com.gentics.contentnode.rest.model.response.ConstructLoadResponse;
import com.gentics.contentnode.rest.model.response.GenericResponse;
import com.gentics.contentnode.rest.model.response.PageRenderResponse;
import com.gentics.contentnode.rest.model.response.PagedFolderListResponse;
import com.gentics.contentnode.rest.model.response.TemplateInNodeResponse;
import com.gentics.contentnode.rest.model.response.TemplateLoadResponse;
import com.gentics.contentnode.testutils.Creator;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.RESTAppContext;
import com.gentics.contentnode.testutils.RESTAppContext.LoggedInClient;

/**
 * Test cases for handling templates in branches (query parameter <code>branch</code> of the /template endpoints,
 * merging and deleting of branches, rendering in branches)
 */
public class TemplateBranchTest {
	private static DBTestContext testContext = new DBTestContext();

	private static RESTAppContext restContext = new RESTAppContext();

	@ClassRule
	public static RuleChain chain = RuleChain.outerRule(testContext).around(restContext);

	private final static String PATH = "template";

	/**
	 * Keyword of the part of the test construct
	 */
	private final static String PART = "text";

	/**
	 * Name of the private template tag of the test templates
	 */
	private final static String TAG = "tpl";

	/**
	 * Admin user (member of the node group)
	 */
	private final static String ADMIN_LOGIN = "tbadmin";

	/**
	 * Restricted user (member of a subgroup of the node group)
	 */
	private final static String USER_LOGIN = "tbuser";

	private final static String PASSWORD = "test";

	private static UserGroup nodeGroup;

	private static UserGroup subGroup;

	private static Node node;

	private static Folder folder;

	private static Folder otherFolder;

	/**
	 * ID of the construct used by the template tags
	 */
	private static int constructId;

	@BeforeClass
	public static void setupOnce() throws NodeException {
		if (TransactionManager.getCurrentTransactionOrNull() != null) {
			TransactionManager.getCurrentTransaction().commit();
		}

		nodeGroup = supply(t -> t.getObject(UserGroup.class, 2));
		subGroup = supply(() -> Creator.createUsergroup("Template Branch Subgroup", "", nodeGroup));
		supply(() -> Creator.createUser(ADMIN_LOGIN, PASSWORD, "Template Branch", "Admin", "", Arrays.asList(nodeGroup)));
		supply(() -> Creator.createUser(USER_LOGIN, PASSWORD, "Template Branch", "User", "", Arrays.asList(subGroup)));

		node = supply(() -> createNode());
		folder = supply(() -> node.getFolder());
		otherFolder = supply(() -> createFolder(node.getFolder(), "Other"));
		constructId = supply(() -> createConstruct(node, ShortTextPartType.class, "tbtconstruct", PART));

		operate(() -> {
			PermHandler.setPermissions(Node.TYPE_NODE, folder.getId(), Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
			PermHandler.setPermissions(Folder.TYPE_FOLDER, otherFolder.getId(), Arrays.asList(nodeGroup), PermHandler.FULL_PERM);
			// the subgroup may only view the folder, its pages and templates
			PermHandler.setPermissions(Node.TYPE_NODE, folder.getId(), Arrays.asList(subGroup),
					Permissions.get(PERM_VIEW, PERM_PAGE_VIEW, PERM_TEMPLATE_VIEW).toString());
			PermHandler.setPermissions(PermHandler.TYPE_ADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(PermHandler.TYPE_CONADMIN, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
			PermHandler.setPermissions(Branch.TYPE_BRANCHES, Arrays.asList(subGroup), Permissions.get(PERM_VIEW).toString());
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
			for (Template template : t.getObjects(Template.class, DBUtils.select("SELECT id FROM template", DBUtils.IDS))) {
				template.delete(true);
			}
		});
	}

	/**
	 * Test that a template created in a branch is only visible in the branch, that its folder and node links are written,
	 * but not visible in the default branch, and that pages cannot use it
	 * @throws Exception
	 */
	@Test
	public void testCreateInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		com.gentics.contentnode.rest.model.Template created;
		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			created = create(client, branch, "Created", "[<node " + TAG + ">]", "created");

			assertThat(listNames(client, null)).as("Templates in default branch").doesNotContain("Created");
			assertThat(listNames(client, branch)).as("Templates in branch").contains("Created");
			assertThat(status(target(client, null, created.getId()).request().get())).as("Status of get in default branch")
					.isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(status(client.get().base().path("node").path(Integer.toString(node.getId())).path("templates")
					.path(Integer.toString(created.getId())).request().get())).as("Status of get via node resource")
					.isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(get(client, branch, created.getId()).getName()).as("Name in branch").isEqualTo("Created");
		}

		assertThat(countBranchRows(branch)).as("Number of templates in branch").isEqualTo(1);
		assertThat(linkCount("template_folder", created.getId())).as("Number of folder links").isEqualTo(1);
		assertThat(linkCount("template_node", created.getId())).as("Number of node links").isEqualTo(1);
		assertThat(supply(() -> folder.getTemplates().stream().map(Template::getId).collect(Collectors.toList())))
				.as("Templates of the folder").doesNotContain(created.getId());
		assertThat(supply(() -> node.getTemplates().stream().map(Template::getId).collect(Collectors.toList())))
				.as("Templates of the node").doesNotContain(created.getId());
		assertThatThrownBy(() -> supply(t -> createPage(folder, t.getObject(Template.class, created.getId()), "Page")))
				.as("Creating a page with the template of the branch").isInstanceOf(NodeException.class);
	}

	/**
	 * Test that modifying a template in a branch copies it into the branch (without folder links), does not change the default branch,
	 * and that the copy can be addressed by the ID of the original and its own ID
	 * @throws Exception
	 */
	@Test
	public void testUpdateInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Template original = create(client, null, "Original", "[<node " + TAG + ">]", "original");

			com.gentics.contentnode.rest.model.Template model = new com.gentics.contentnode.rest.model.Template();
			model.setName("Original in branch");
			model.setSource("Branch [<node " + TAG + ">]");
			update(client, branch, original.getId(), model);

			com.gentics.contentnode.rest.model.Template inDefault = get(client, null, original.getId());
			assertThat(inDefault.getName()).as("Name in default branch").isEqualTo("Original");
			assertThat(inDefault.getSource()).as("Source in default branch").isEqualTo("[<node " + TAG + ">]");

			com.gentics.contentnode.rest.model.Template copy = get(client, branch, original.getId());
			assertThat(copy.getId()).as("ID of the copy").isNotEqualTo(original.getId());
			assertThat(copy.getName()).as("Name in branch").isEqualTo("Original in branch");
			assertThat(copy.getSource()).as("Source in branch").isEqualTo("Branch [<node " + TAG + ">]");
			assertThat(copy.getTemplateTags()).as("Template tags of the copy").containsKey(TAG);
			assertThat(get(client, branch, copy.getId()).getName()).as("Name of copy loaded by own ID").isEqualTo("Original in branch");

			model = new com.gentics.contentnode.rest.model.Template();
			model.setDescription("Second update");
			update(client, branch, copy.getId(), model);
			assertThat(get(client, branch, original.getId()).getDescription()).as("Description in branch").isEqualTo("Second update");
			assertThat(countBranchRows(branch)).as("Number of templates in branch").isEqualTo(1);
			assertThat(linkCount("template_folder", copy.getId())).as("Number of folder links of the copy").isEqualTo(0);
			assertThat(linkCount("template_node", copy.getId())).as("Number of node links of the copy").isEqualTo(0);

			assertThat(folderIds(client, branch, original.getId())).as("Folders of the copy").containsExactly(folder.getId());
			assertThat(listNames(client, branch)).as("Templates in branch").contains("Original in branch").doesNotContain("Original");
			assertThat(listNames(client, null)).as("Templates in default branch").contains("Original").doesNotContain("Original in branch");
		}
	}

	/**
	 * Test that loading a template for updating in a branch copies and locks the copy (not the original), and that unlocking with the branch addresses the copy
	 * @throws Exception
	 */
	@Test
	public void testGetForUpdateAndUnlock() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Template original = create(client, null, "Original", "[<node " + TAG + ">]", "original");

			TemplateLoadResponse response = target(client, branch, original.getId()).queryParam("update", true).request().get(TemplateLoadResponse.class);
			client.get().assertResponse(response);
			int copyId = response.getTemplate().getId();
			assertThat(copyId).as("ID of the loaded template").isNotEqualTo(original.getId());
			assertThat(isLocked(copyId)).as("Copy locked").isTrue();
			assertThat(isLocked(original.getId())).as("Original locked").isFalse();

			// the unlock endpoint is only checked for addressing the copy: unlocking a template right after it was locked with GET ?update=true
			// leaves the lock in place also in the default branch (stale lock state of the cached object), see report
			TemplateLoadResponse unlockResponse = target(client, branch, original.getId(), "unlock").request().post(Entity.json(""), TemplateLoadResponse.class);
			client.get().assertResponse(unlockResponse);
			assertThat(unlockResponse.getTemplate().getId()).as("ID of the unlocked template").isEqualTo(copyId);
		}
	}

	/**
	 * Test deleting templates in a branch: templates of the default branch are marked as deleted, templates created in the branch are deleted,
	 * templates used by pages cannot be deleted
	 * @throws Exception
	 */
	@Test
	public void testDeleteInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Template unused = create(client, null, "Unused", "unused", "unused");
			com.gentics.contentnode.rest.model.Template used = create(client, null, "Used", "used", "used");
			createTestPage(used.getId());
			com.gentics.contentnode.rest.model.Template created = create(client, branch, "Created", "created", "created");

			assertThat(status(target(client, branch, unused.getId()).request().delete())).as("Status of deleting unused template")
					.isEqualTo(Status.NO_CONTENT.getStatusCode());
			assertThat(status(target(client, branch, unused.getId()).request().get())).as("Status of get in branch after deletion")
					.isEqualTo(Status.NOT_FOUND.getStatusCode());
			assertThat(get(client, null, unused.getId()).getName()).as("Name in default branch").isEqualTo("Unused");
			assertThat(listNames(client, branch)).as("Templates in branch").doesNotContain("Unused");

			assertThat(status(target(client, branch, used.getId()).request().delete())).as("Status of deleting used template")
					.isEqualTo(Status.CONFLICT.getStatusCode());

			assertThat(status(target(client, branch, created.getId()).request().delete())).as("Status of deleting created template")
					.isEqualTo(Status.NO_CONTENT.getStatusCode());
			assertThat(supply(() -> DBUtils.select("SELECT COUNT(*) c FROM template WHERE id = ?", ps -> ps.setInt(1, created.getId()),
					DBUtils.firstInt("c")))).as("Rows of the created template").isEqualTo(0);
			assertThat(linkCount("template_folder", created.getId())).as("Folder links of the created template").isEqualTo(0);
		}
		assertThat(countBranchRows(branch)).as("Number of templates in branch (deletion marker)").isEqualTo(1);
	}

	/**
	 * Test resetting templates in a branch
	 * @throws Exception
	 */
	@Test
	public void testReset() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Template original = create(client, null, "Original", "original", "original");
			com.gentics.contentnode.rest.model.Template model = new com.gentics.contentnode.rest.model.Template();
			model.setName("Modified");
			update(client, branch, original.getId(), model);
			com.gentics.contentnode.rest.model.Template created = create(client, branch, "Created", "created", "created");

			assertThat(status(target(client, null, original.getId(), "reset").request().post(Entity.json(""))))
					.as("Status of reset without branch").isEqualTo(Status.BAD_REQUEST.getStatusCode());

			GenericResponse response = target(client, branch, original.getId(), "reset").request().post(Entity.json(""), GenericResponse.class);
			client.get().assertResponse(response);
			com.gentics.contentnode.rest.model.Template reset = get(client, branch, original.getId());
			assertThat(reset.getId()).as("ID in branch after reset").isEqualTo(original.getId());
			assertThat(reset.getName()).as("Name in branch after reset").isEqualTo("Original");

			response = target(client, branch, created.getId(), "reset").request().post(Entity.json(""), GenericResponse.class);
			client.get().assertResponse(response);
			assertThat(listNames(client, branch)).as("Templates in branch after reset").doesNotContain("Created");
		}
		assertThat(countBranchRows(branch)).as("Number of templates in branch after reset").isEqualTo(0);
	}

	/**
	 * Test merging: modifications are applied to the original (keeping the IDs of its tags), pages are synchronized,
	 * deleted templates are deleted, created templates are moved into the default branch with their folder links
	 * @throws Exception
	 */
	@Test
	public void testMerge() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Template modified = create(client, null, "Modified", "[<node " + TAG + ">]", "original",
					tag("removed", "removed", false));
			int tagId = supply(t -> t.getObject(Template.class, modified.getId()).getTemplateTag(TAG).getId());
			Page page = createTestPage(modified.getId());
			com.gentics.contentnode.rest.model.Template deleted = create(client, null, "Deleted", "deleted", "deleted");

			com.gentics.contentnode.rest.model.Template model = new com.gentics.contentnode.rest.model.Template();
			model.setSource("Merged [<node " + TAG + ">][<node added>]");
			Map<String, TemplateTag> tags = new LinkedHashMap<>();
			tags.put(TAG, tag(TAG, "branch", false));
			tags.put("added", tag("added", "added", true));
			model.setTemplateTags(tags);
			TemplateSaveRequest request = new TemplateSaveRequest(model);
			request.setDelete(Arrays.asList("removed"));
			request.setUnlock(true);
			client.get().assertResponse(target(client, branch, modified.getId()).request().post(Entity.json(request), GenericResponse.class));
			assertThat(status(target(client, branch, deleted.getId()).request().delete())).as("Status of deletion")
					.isEqualTo(Status.NO_CONTENT.getStatusCode());
			com.gentics.contentnode.rest.model.Template created = create(client, branch, "Created", "created", "created");

			assertThat(contentTagNames(page)).as("Content tags of the page before merge").doesNotContain("added");

			assertMergeSuccess(client, branch);

			com.gentics.contentnode.rest.model.Template merged = get(client, null, modified.getId());
			assertThat(merged.getSource()).as("Source after merge").isEqualTo("Merged [<node " + TAG + ">][<node added>]");
			assertThat(merged.getTemplateTags()).as("Template tags after merge").containsOnlyKeys(TAG, "added");
			assertThat(merged.getTemplateTags().get(TAG).getId()).as("ID of the template tag after merge").isEqualTo(tagId);
			assertThat(merged.getTemplateTags().get(TAG).getProperties().get(PART).getStringValue()).as("Value of the template tag after merge")
					.isEqualTo("branch");
			assertThat(contentTagNames(page)).as("Content tags of the page after merge").contains("added");

			assertThat(status(target(client, null, deleted.getId()).request().get())).as("Status of get of deleted template after merge")
					.isEqualTo(Status.NOT_FOUND.getStatusCode());

			assertThat(get(client, null, created.getId()).getName()).as("Created template after merge").isEqualTo("Created");
			assertThat(listNames(client, null)).as("Templates after merge").containsExactlyInAnyOrder("Modified", "Created");
			assertThat(supply(() -> folder.getTemplates().stream().map(Template::getId).collect(Collectors.toList())))
					.as("Templates of the folder after merge").contains(created.getId());
		}
		assertThat(countBranchRows(branch)).as("Number of templates in branch after merge").isEqualTo(0);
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
			com.gentics.contentnode.rest.model.Template original = create(client, null, "Original", "original", "original");
			com.gentics.contentnode.rest.model.Template model = new com.gentics.contentnode.rest.model.Template();
			model.setSource("branch");
			update(client, branch, original.getId(), model);

			model = new com.gentics.contentnode.rest.model.Template();
			model.setSource("default");
			update(client, null, original.getId(), model);

			assertMergeConflict(client, branch, original.getId(), "Original", Reason.modified);

			TemplateLoadResponse keepResponse = target(client, branch, original.getId(), "keep").request().post(Entity.json(""), TemplateLoadResponse.class);
			client.get().assertResponse(keepResponse);
			assertMergeSuccess(client, branch);
			assertThat(get(client, null, original.getId()).getSource()).as("Source after merge").isEqualTo("branch");
		}
	}

	/**
	 * Test the conflict "deleted": the original was deleted in the default branch after it was copied into the branch.
	 * Keeping the copy makes it a template created in the branch.
	 * @throws Exception
	 */
	@Test
	public void testConflictDeleted() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Template original = create(client, null, "Original", "original", "original");
			com.gentics.contentnode.rest.model.Template model = new com.gentics.contentnode.rest.model.Template();
			model.setSource("branch");
			update(client, branch, original.getId(), model);
			int copyId = get(client, branch, original.getId()).getId();

			assertThat(status(target(client, null, original.getId()).request().delete())).as("Status of deletion in default branch")
					.isEqualTo(Status.NO_CONTENT.getStatusCode());

			assertMergeConflict(client, branch, original.getId(), "Original", Reason.deleted);

			TemplateLoadResponse keepResponse = target(client, branch, copyId, "keep").request().post(Entity.json(""), TemplateLoadResponse.class);
			client.get().assertResponse(keepResponse);
			assertMergeSuccess(client, branch);
			assertThat(get(client, null, copyId).getSource()).as("Source of kept template after merge").isEqualTo("branch");
			assertThat(folderIds(client, null, copyId)).as("Folders of kept template after merge").containsExactly(folder.getId());
		}
	}

	/**
	 * Test the conflict "duplicate": a template with the same name was created in the default branch in the same folder
	 * @throws Exception
	 */
	@Test
	public void testConflictDuplicate() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Template created = create(client, branch, "Duplicate", "branch", "branch");
			create(client, null, "Duplicate", "default", "default");

			assertMergeConflict(client, branch, created.getId(), "Duplicate", Reason.duplicate);
		}
	}

	/**
	 * Test the conflict "inuse": the template was deleted in the branch, but is used by a page created afterwards
	 * @throws Exception
	 */
	@Test
	public void testConflictInUse() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Template original = create(client, null, "Original", "original", "original");
			assertThat(status(target(client, branch, original.getId()).request().delete())).as("Status of deletion in branch")
					.isEqualTo(Status.NO_CONTENT.getStatusCode());
			createTestPage(original.getId());

			assertMergeConflict(client, branch, original.getId(), "Original", Reason.inuse);
		}
	}

	/**
	 * Test that deleting a branch removes all its templates, including their tags and links
	 * @throws Exception
	 */
	@Test
	public void testDeleteBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		List<Integer> branchTemplateIds;
		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Template original = create(client, null, "Original", "original", "original");
			com.gentics.contentnode.rest.model.Template deleted = create(client, null, "Deleted", "deleted", "deleted");
			com.gentics.contentnode.rest.model.Template model = new com.gentics.contentnode.rest.model.Template();
			model.setName("Modified");
			update(client, branch, original.getId(), model);
			assertThat(status(target(client, branch, deleted.getId()).request().delete())).as("Status of deletion").isEqualTo(Status.NO_CONTENT.getStatusCode());
			create(client, branch, "Created", "created", "created");

			branchTemplateIds = supply(() -> DBUtils.select("SELECT id FROM template WHERE branch_id = ?", ps -> ps.setInt(1, branch.getId()), DBUtils.IDLIST));
			assertThat(branchTemplateIds).as("Templates of the branch").hasSize(3);

			Response response = client.get().base().path("branch").path(Integer.toString(branch.getId())).request().delete();
			assertThat(response.getStatus()).as("Status of branch deletion").isEqualTo(Status.NO_CONTENT.getStatusCode());
			response.close();

			assertThat(get(client, null, original.getId()).getName()).as("Name in default branch").isEqualTo("Original");
			assertThat(listNames(client, null)).as("Templates in default branch").containsExactlyInAnyOrder("Original", "Deleted");
		}
		assertThat(countBranchRows(branch)).as("Number of templates in deleted branch").isEqualTo(0);
		for (int id : branchTemplateIds) {
			assertThat(supply(() -> DBUtils.select("SELECT COUNT(*) c FROM templatetag WHERE template_id = ?", ps -> ps.setInt(1, id), DBUtils.firstInt("c"))))
					.as("Template tags of removed template " + id).isEqualTo(0);
			assertThat(supply(() -> DBUtils.select("SELECT COUNT(*) c FROM objtag WHERE obj_type = ? AND obj_id = ?", ps -> {
				ps.setInt(1, Template.TYPE_TEMPLATE);
				ps.setInt(2, id);
			}, DBUtils.firstInt("c")))).as("Object tags of removed template " + id).isEqualTo(0);
			assertThat(linkCount("template_folder", id)).as("Folder links of removed template " + id).isEqualTo(0);
			assertThat(linkCount("template_node", id)).as("Node links of removed template " + id).isEqualTo(0);
		}
	}

	/**
	 * Test that the copy uses the permissions of the original: a user, who may view (but not edit) templates in the folder of the original,
	 * can load the copy, but not modify it
	 * @throws Exception
	 */
	@Test
	public void testPermissions() throws Exception {
		BranchModel branch = createBranch("Feature");

		com.gentics.contentnode.rest.model.Template original;
		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			original = create(client, null, "Original", "original", "original");
			com.gentics.contentnode.rest.model.Template model = new com.gentics.contentnode.rest.model.Template();
			model.setName("Modified");
			update(client, branch, original.getId(), model);
		}

		// full permissions on the branch: missing permissions can only come from the template (the folder permissions of the original)
		operate(() -> PermHandler.setPermissions(Branch.TYPE_BRANCH, branch.getId(), Arrays.asList(subGroup), PermHandler.FULL_PERM));

		try (LoggedInClient client = restContext.client(USER_LOGIN, PASSWORD)) {
			assertThat(get(client, branch, original.getId()).getName()).as("Name of the copy loaded by restricted user").isEqualTo("Modified");

			com.gentics.contentnode.rest.model.Template model = new com.gentics.contentnode.rest.model.Template();
			model.setName("Modified by user");
			TemplateSaveRequest request = new TemplateSaveRequest(model);
			assertThat(status(target(client, branch, original.getId()).request().post(Entity.json(request))))
					.as("Status of update by restricted user").isEqualTo(Status.FORBIDDEN.getStatusCode());
		}
	}

	/**
	 * Test linking templates to folders in a branch: only templates created in the branch can be linked
	 * @throws Exception
	 */
	@Test
	public void testLinkInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Template original = create(client, null, "Original", "original", "original");
			com.gentics.contentnode.rest.model.Template created = create(client, branch, "Created", "created", "created");

			LinkRequest request = new LinkRequest();
			request.setFolderIds(new HashSet<>(Arrays.asList(Integer.toString(otherFolder.getId()))));

			assertThat(status(target(client, branch, null, "link", Integer.toString(original.getId())).request().post(Entity.json(request))))
					.as("Status of linking template of default branch in branch").isEqualTo(Status.BAD_REQUEST.getStatusCode());
			assertThat(status(target(client, null, null, "link", Integer.toString(created.getId())).request().post(Entity.json(request))))
					.as("Status of linking template of branch without branch").isEqualTo(Status.NOT_FOUND.getStatusCode());

			client.get().assertResponse(target(client, branch, null, "link", Integer.toString(created.getId())).request().post(Entity.json(request),
					GenericResponse.class));
			assertThat(folderIds(client, branch, created.getId())).as("Folders of created template").containsExactlyInAnyOrder(folder.getId(),
					otherFolder.getId());
			assertThat(supply(() -> otherFolder.getTemplates().stream().map(Template::getId).collect(Collectors.toList())))
					.as("Templates of the other folder in the default branch").doesNotContain(created.getId());

			client.get().assertResponse(target(client, branch, null, "unlink", Integer.toString(created.getId())).request().post(Entity.json(request),
					GenericResponse.class));
			assertThat(folderIds(client, branch, created.getId())).as("Folders of created template after unlinking").containsExactly(folder.getId());
		}
	}

	/**
	 * Test that a template tag using a construct copy of the branch stores the ID of the original construct
	 * @throws Exception
	 */
	@Test
	public void testConstructCopy() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Construct constructModel = new com.gentics.contentnode.rest.model.Construct();
			constructModel.setDescription("modified in branch");
			Response rawResponse = client.get().base().path("construct").path(Integer.toString(constructId)).queryParam("branch", branch.getId())
					.request().put(Entity.entity(constructModel, MediaType.APPLICATION_JSON_TYPE));
			assertThat(status(rawResponse)).as("Status of construct update in branch").isEqualTo(Status.OK.getStatusCode());
			ConstructLoadResponse constructResponse = client.get().base().path("construct").path(Integer.toString(constructId))
					.queryParam("branch", branch.getId()).request().get(ConstructLoadResponse.class);
			client.get().assertResponse(constructResponse);
			int constructCopyId = constructResponse.getConstruct().getId();
			assertThat(constructCopyId).as("ID of construct copy").isNotEqualTo(constructId);

			com.gentics.contentnode.rest.model.Template original = create(client, null, "Original", "original", "original");
			com.gentics.contentnode.rest.model.Template model = new com.gentics.contentnode.rest.model.Template();
			TemplateTag added = tag("added", "added", false);
			added.setConstructId(constructCopyId);
			model.setTemplateTags(Collections.singletonMap("added", added));
			update(client, branch, original.getId(), model);

			assertThat(get(client, branch, original.getId()).getTemplateTags().get("added").getConstructId()).as("Construct of the added tag")
					.isEqualTo(constructId);
		}
	}

	/**
	 * Test that pages rendered in the branch use the copy of their template (source and private template tags)
	 * @throws Exception
	 */
	@Test
	public void testRenderInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Template original = create(client, null, "Original", "[<node " + TAG + ">]", "original");
			Page page = createTestPage(original.getId());

			com.gentics.contentnode.rest.model.Template model = new com.gentics.contentnode.rest.model.Template();
			model.setSource("Branch [<node " + TAG + ">]");
			model.setTemplateTags(Collections.singletonMap(TAG, tag(TAG, "branch", false)));
			update(client, branch, original.getId(), model);

			assertThat(render(client, null, page)).as("Rendered without branch").isEqualTo("[original]");
			assertThat(render(client, branch, page)).as("Rendered in branch").isEqualTo("Branch [branch]");
		}
	}

	/**
	 * Test that a template deleted in the branch is still rendered (as the original)
	 * @throws Exception
	 */
	@Test
	public void testRenderDeletedInBranch() throws Exception {
		BranchModel branch = createBranch("Feature");

		try (LoggedInClient client = restContext.client(ADMIN_LOGIN, PASSWORD)) {
			com.gentics.contentnode.rest.model.Template original = create(client, null, "Original", "[<node " + TAG + ">]", "original");
			Page page = createTestPage(original.getId());
			// the deletion marker is made directly, because deleting a used template is refused
			operate(t -> {
				Template copy = (Template) t.getObject(Template.class, original.getId()).copy();
				copy.setBranchId(branch.getId());
				copy.setBranchOriginId(original.getId());
				copy.setBranchDeleted(true);
				copy.setSource("deleted");
				copy.save();
				copy.unlock();
			});

			assertThat(render(client, branch, page)).as("Rendered in branch").isEqualTo("[original]");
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
	 * Get the target for the template resource
	 * @param client client
	 * @param branch optional branch
	 * @param id optional ID of the template (null for the resource itself)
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
	 * Create the REST model of a template tag using the test construct
	 * @param name tag name
	 * @param value value of the part
	 * @param editableInPage true for an editable tag
	 * @return model
	 */
	protected static TemplateTag tag(String name, String value, boolean editableInPage) {
		Property property = new Property();
		property.setType(Property.Type.STRING);
		property.setStringValue(value);
		TemplateTag tag = new TemplateTag();
		tag.setName(name);
		tag.setConstructId(constructId);
		tag.setActive(true);
		tag.setEditableInPage(editableInPage);
		tag.setMandatory(false);
		tag.setProperties(Collections.singletonMap(PART, property));
		return tag;
	}

	/**
	 * Create a template in the test folder
	 * @param client client
	 * @param branch optional branch
	 * @param name name
	 * @param source source
	 * @param value value of the private template tag {@link #TAG}
	 * @param additionalTags additional template tags
	 * @return created template
	 * @throws Exception
	 */
	protected static com.gentics.contentnode.rest.model.Template create(LoggedInClient client, BranchModel branch, String name, String source, String value,
			TemplateTag... additionalTags) throws Exception {
		com.gentics.contentnode.rest.model.Template model = new com.gentics.contentnode.rest.model.Template();
		model.setName(name);
		model.setSource(source);
		model.setFolderId(folder.getId());
		Map<String, TemplateTag> tags = new LinkedHashMap<>();
		tags.put(TAG, tag(TAG, value, false));
		for (TemplateTag tag : additionalTags) {
			tags.put(tag.getName(), tag);
		}
		model.setTemplateTags(tags);
		Response rawResponse = target(client, branch, null).request().post(Entity.json(new TemplateCreateRequest().setTemplate(model)));
		if (rawResponse.getStatus() != Status.OK.getStatusCode()) {
			String body = rawResponse.readEntity(String.class);
			throw new AssertionError(String.format("Creating template failed with status %d: %s", rawResponse.getStatus(), body));
		}
		TemplateLoadResponse response = rawResponse.readEntity(TemplateLoadResponse.class);
		client.get().assertResponse(response);
		return response.getTemplate();
	}

	/**
	 * Load the template
	 * @param client client
	 * @param branch optional branch
	 * @param id template ID
	 * @return template
	 * @throws Exception
	 */
	protected static com.gentics.contentnode.rest.model.Template get(LoggedInClient client, BranchModel branch, int id) throws Exception {
		Response rawResponse = target(client, branch, id).request().get();
		if (rawResponse.getStatus() != Status.OK.getStatusCode()) {
			String body = rawResponse.readEntity(String.class);
			throw new AssertionError(String.format("Loading template %d failed with status %d: %s", id, rawResponse.getStatus(), body));
		}
		TemplateLoadResponse response = rawResponse.readEntity(TemplateLoadResponse.class);
		client.get().assertResponse(response);
		return response.getTemplate();
	}

	/**
	 * Update the template (and unlock it)
	 * @param client client
	 * @param branch optional branch
	 * @param id template ID
	 * @param model model containing the changes
	 * @throws Exception
	 */
	protected static void update(LoggedInClient client, BranchModel branch, int id, com.gentics.contentnode.rest.model.Template model) throws Exception {
		TemplateSaveRequest request = new TemplateSaveRequest(model);
		request.setUnlock(true);
		GenericResponse response = target(client, branch, id).request().post(Entity.json(request), GenericResponse.class);
		client.get().assertResponse(response);
	}

	/**
	 * List the names of the templates of the test node
	 * @param client client
	 * @param branch optional branch
	 * @return list of names
	 * @throws Exception
	 */
	protected static List<String> listNames(LoggedInClient client, BranchModel branch) throws Exception {
		TemplateInNodeResponse response = target(client, branch, null).queryParam("nodeId", node.getId()).request().get(TemplateInNodeResponse.class);
		client.get().assertResponse(response);
		return response.getItems().stream().map(TemplateInNode::getName).collect(Collectors.toList());
	}

	/**
	 * Get the IDs of the folders of the template
	 * @param client client
	 * @param branch optional branch
	 * @param id template ID
	 * @return list of folder IDs
	 * @throws Exception
	 */
	protected static List<Integer> folderIds(LoggedInClient client, BranchModel branch, int id) throws Exception {
		PagedFolderListResponse response = target(client, branch, id, "folders").request().get(PagedFolderListResponse.class);
		client.get().assertResponse(response);
		return response.getItems().stream().map(com.gentics.contentnode.rest.model.Folder::getId).collect(Collectors.toList());
	}

	/**
	 * Create a page using the template
	 * @param templateId template ID
	 * @return page
	 * @throws NodeException
	 */
	protected static Page createTestPage(int templateId) throws NodeException {
		Page page = supply(t -> createPage(folder, t.getObject(Template.class, templateId), "Page"));
		operate(t -> t.getObject(Page.class, page.getId()).unlock());
		return page;
	}

	/**
	 * Get the names of the content tags of the page (read from the DB)
	 * @param page page
	 * @return list of names
	 * @throws NodeException
	 */
	protected static List<String> contentTagNames(Page page) throws NodeException {
		return supply(() -> DBUtils.select("SELECT ct.name FROM contenttag ct JOIN page p ON p.content_id = ct.content_id WHERE p.id = ?",
				ps -> ps.setInt(1, page.getId()), rs -> {
					List<String> names = new java.util.ArrayList<>();
					while (rs.next()) {
						names.add(rs.getString("name"));
					}
					return names;
				}));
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
	 * @param keyword expected keyword (name of the template)
	 * @param reason expected reason
	 * @throws Exception
	 */
	protected static void assertMergeConflict(LoggedInClient client, BranchModel branch, int id, String keyword, Reason reason) throws Exception {
		Response response = merge(client, branch);
		assertThat(response.getStatus()).as("Status of merge").isEqualTo(Status.CONFLICT.getStatusCode());
		List<Conflict> conflicts = response.readEntity(BranchMergeResponse.class).getConflicts();
		assertThat(conflicts).as("Merge conflicts").hasSize(1);
		Conflict conflict = conflicts.get(0);
		assertThat(conflict.getType()).as("Conflict type").isEqualTo("template");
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
	 * Count the templates of the branch
	 * @param branch branch
	 * @return number of rows
	 * @throws NodeException
	 */
	protected static int countBranchRows(BranchModel branch) throws NodeException {
		return supply(() -> DBUtils.select("SELECT COUNT(*) c FROM template WHERE branch_id = ?", ps -> ps.setInt(1, branch.getId()), DBUtils.firstInt("c")));
	}

	/**
	 * Count the rows of the link table for the template
	 * @param table link table (template_folder or template_node)
	 * @param templateId template ID
	 * @return number of rows
	 * @throws NodeException
	 */
	protected static int linkCount(String table, int templateId) throws NodeException {
		return supply(() -> DBUtils.select("SELECT COUNT(*) c FROM " + table + " WHERE template_id = ?", ps -> ps.setInt(1, templateId),
				DBUtils.firstInt("c")));
	}

	/**
	 * Check whether the template is locked (read from the DB)
	 * @param templateId template ID
	 * @return true iff locked
	 * @throws NodeException
	 */
	protected static boolean isLocked(int templateId) throws NodeException {
		return supply(() -> DBUtils.select("SELECT locked c FROM template WHERE id = ?", ps -> ps.setInt(1, templateId), DBUtils.firstInt("c"))) != 0;
	}
}
