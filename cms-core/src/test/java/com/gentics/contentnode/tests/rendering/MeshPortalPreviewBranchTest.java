package com.gentics.contentnode.tests.rendering;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.tests.utils.Builder.update;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.glassfish.jersey.server.ResourceConfig;
import org.glassfish.jersey.server.model.Resource;
import org.junit.After;
import org.junit.Before;
import org.junit.ClassRule;
import org.junit.Test;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.branch.BranchTrx;
import com.gentics.contentnode.branch.CrFragmentBranchHandler;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.etc.Feature;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.ContentRepository;
import com.gentics.contentnode.object.Page;
import com.gentics.contentnode.object.cr.CrFragment;
import com.gentics.contentnode.object.cr.CrFragmentEntry;
import com.gentics.contentnode.render.RenderType;
import com.gentics.contentnode.render.RenderUtils;
import com.gentics.contentnode.testutils.GCNFeature;
import com.gentics.contentnode.testutils.RESTAppContext;
import com.gentics.lib.content.GenticsContentAttribute;
import com.gentics.mesh.core.rest.node.NodeResponse;
import com.gentics.mesh.json.JsonUtil;

/**
 * Test cases for the portal preview of pages in a branch: the entries of the CR fragments, which are posted to the portal,
 * are taken from the variants of the CR fragments in the branch
 */
@GCNFeature(set = { Feature.MESH_CONTENTREPOSITORY, Feature.PUB_DIR_SEGMENT })
public class MeshPortalPreviewBranchTest extends MeshPortalPreviewTestBase {
	/**
	 * REST Application used as "preview" portal
	 */
	@ClassRule
	public static RESTAppContext appContext = new RESTAppContext(new ResourceConfig().registerResources(Resource.builder(PreviewResource.class).build()));

	/**
	 * Branch
	 */
	protected Branch branch;

	/**
	 * CR fragment, which is modified in the branch
	 */
	protected CrFragment modified;

	/**
	 * CR fragment, which is deleted in the branch
	 */
	protected CrFragment deleted;

	@Override
	protected RESTAppContext getRestAppContext() {
		return appContext;
	}

	/**
	 * Create two CR fragments assigned to the CR and a branch, which modifies one of them and deletes the other
	 * @throws NodeException
	 */
	@Before
	public void setupBranch() throws NodeException {
		modified = supply(() -> createFragment("Modified", "fragtag", "page.tags.tag"));
		deleted = supply(() -> createFragment("Deleted", "fragdeleted", "page.name"));
		operate(t -> {
			ContentRepository cr = t.getObject(ContentRepository.class, meshCrId, true);
			cr.getAssignedFragments().add(modified);
			cr.getAssignedFragments().add(deleted);
			cr.save();
		});

		branch = supply(t -> {
			Branch b = t.createObject(Branch.class);
			b.setName("Portal preview branch");
			b.save();
			return t.getObject(Branch.class, b.getId());
		});

		operate(t -> {
			CrFragment copy = CrFragmentBranchHandler.getForModification(branch, modified);
			CrFragment editable = t.getObject(copy, true);
			editable.getEntries().add(createEntry("fragbranch", "page.name"));
			editable.save();

			CrFragmentBranchHandler.delete(branch, deleted);
		});
	}

	/**
	 * Remove the branch and the CR fragments (which also removes the assignments)
	 * @throws NodeException
	 */
	@After
	public void cleanBranch() throws NodeException {
		operate(t -> {
			if (branch != null) {
				t.getObject(Branch.class, branch.getId(), true).delete(true);
			}
			for (CrFragment fragment : List.of(modified, deleted)) {
				if (fragment != null) {
					t.getObject(CrFragment.class, fragment.getId(), true).delete(true);
				}
			}
		});
		assertThat(supply(() -> DBUtils.select("SELECT COUNT(*) c FROM cr_fragment WHERE branch_id != 0", DBUtils.firstInt("c"))))
				.as("Number of CR fragments in branches after cleanup").isEqualTo(0);
	}

	/**
	 * Test that without branch, the portal gets the fields of the CR fragments of the default branch
	 * @throws NodeException
	 */
	@Test
	public void testPreviewWithoutBranch() throws NodeException {
		NodeResponse sentNode = preview(null);
		assertThat(sentNode.getFields().getStringField("fragtag")).as("Field of modified CR fragment").isNotNull();
		assertThat(sentNode.getFields().getStringField("fragbranch")).as("Field added in branch").isNull();
		assertThat(sentNode.getFields().getStringField("fragdeleted")).as("Field of CR fragment deleted in branch").isNotNull();
		assertThat(sentNode.getFields().getStringField("fragdeleted").getString()).as("Value of field of CR fragment deleted in branch")
				.isEqualTo("Testpage");
	}

	/**
	 * Test that in the branch, the portal gets the fields of the CR fragments in the branch
	 * @throws NodeException
	 */
	@Test
	public void testPreviewInBranch() throws NodeException {
		NodeResponse sentNode = preview(branch);
		assertThat(sentNode.getFields().getStringField("fragtag")).as("Field of modified CR fragment").isNotNull();
		assertThat(sentNode.getFields().getStringField("fragtag").getString()).as("Value of field of modified CR fragment").isEqualTo("This is the content");
		assertThat(sentNode.getFields().getStringField("fragbranch")).as("Field added in branch").isNotNull();
		assertThat(sentNode.getFields().getStringField("fragbranch").getString()).as("Value of field added in branch").isEqualTo("Testpage");
		assertThat(sentNode.getFields().getStringField("fragdeleted")).as("Field of CR fragment deleted in branch").isNull();
	}

	/**
	 * Test that the assignments of the CR are not changed by rendering in the branch
	 * @throws NodeException
	 */
	@Test
	public void testAssignmentsUnchanged() throws NodeException {
		preview(branch);
		List<Integer> assigned = supply(() -> DBUtils.select("SELECT cr_fragment_id id FROM contentrepository_cr_fragment WHERE contentrepository_id = ?",
				ps -> ps.setInt(1, meshCrId), DBUtils.IDLIST));
		assertThat(assigned).as("Assigned CR fragments").containsExactlyInAnyOrder(modified.getId(), deleted.getId());
	}

	/**
	 * Test that a CR fragment created in the branch and assigned to the CR in the branch is used for the preview in the branch only,
	 * and that the assignment (done on the CR in the branch) keeps the other assignments unchanged
	 * @throws NodeException
	 */
	@Test
	public void testAssignedInBranch() throws NodeException {
		CrFragment created = supply(t -> {
			CrFragment fragment = t.createObject(CrFragment.class);
			fragment.setName("Created");
			fragment.setBranchId(branch.getId());
			fragment.getEntries().add(createEntry("fragcreated", "page.name"));
			fragment.save();
			return t.getObject(CrFragment.class, fragment.getId());
		});
		operate(t -> {
			try (BranchTrx bTrx = new BranchTrx(branch)) {
				ContentRepository cr = t.getObject(ContentRepository.class, meshCrId, true);
				cr.getAssignedFragments().add(created);
				cr.save();
			}
		});

		List<Integer> assigned = supply(() -> DBUtils.select("SELECT cr_fragment_id id FROM contentrepository_cr_fragment WHERE contentrepository_id = ?",
				ps -> ps.setInt(1, meshCrId), DBUtils.IDLIST));
		assertThat(assigned).as("Assigned CR fragments").containsExactlyInAnyOrder(modified.getId(), deleted.getId(), created.getId());

		NodeResponse branchNode = preview(branch);
		assertThat(branchNode.getFields().getStringField("fragcreated")).as("Field of CR fragment assigned in branch").isNotNull();
		assertThat(branchNode.getFields().getStringField("fragcreated").getString()).as("Value of field of CR fragment assigned in branch")
				.isEqualTo("Testpage");

		NodeResponse defaultNode = preview(null);
		assertThat(defaultNode.getFields().getStringField("fragcreated")).as("Field of CR fragment assigned in branch without branch").isNull();
	}

	/**
	 * Test that the preview URL contains the global ID of the branch as parameter cmsBranch, when rendered in the branch
	 * @throws NodeException
	 */
	@Test
	public void testPreviewUrlParameter() throws NodeException {
		update(node, n -> {
			setMeshPreviewUrl(n, getRestAppContext().getBaseUri() + "preview/query");
		}).build();
		String globalId = supply(() -> branch.getGlobalId().toString());

		String query = supply(() -> {
			try (BranchTrx bTrx = new BranchTrx(branch)) {
				return RenderUtils.getPreviewTemplate(page, RenderType.EM_ALOHA_READONLY);
			}
		});
		assertThat(query).as("Posted query in branch").isEqualTo("{renderMode=[preview], cmsBranch=[" + globalId + "]}");

		query = supply(() -> RenderUtils.getPreviewTemplate(page, RenderType.EM_ALOHA_READONLY));
		assertThat(query).as("Posted query without branch").isEqualTo("{renderMode=[preview]}");
	}

	/**
	 * Render the portal preview of the page (the portal echoes the posted node)
	 * @param branch optional branch, which is set into the transaction
	 * @return node posted to the portal
	 * @throws NodeException
	 */
	protected NodeResponse preview(Branch branch) throws NodeException {
		String preview = supply(() -> {
			try (BranchTrx bTrx = new BranchTrx(branch)) {
				return RenderUtils.getPreviewTemplate(page, RenderType.EM_ALOHA_READONLY);
			}
		});
		assertThat(preview).as("Preview").isNotNull();
		return JsonUtil.readValue(preview, NodeResponse.class);
	}

	/**
	 * Create a CR fragment with a single text entry for pages
	 * @param name name
	 * @param mapname map name
	 * @param tagname tag name
	 * @return CR fragment
	 * @throws NodeException
	 */
	protected static CrFragment createFragment(String name, String mapname, String tagname) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		CrFragment fragment = t.createObject(CrFragment.class);
		fragment.setName(name);
		fragment.getEntries().add(createEntry(mapname, tagname));
		fragment.save();
		return t.getObject(CrFragment.class, fragment.getId());
	}

	/**
	 * Create a new (unsaved) text entry for pages
	 * @param mapname map name
	 * @param tagname tag name
	 * @return entry
	 * @throws NodeException
	 */
	protected static CrFragmentEntry createEntry(String mapname, String tagname) throws NodeException {
		CrFragmentEntry entry = TransactionManager.getCurrentTransaction().createObject(CrFragmentEntry.class);
		entry.setObjType(Page.TYPE_PAGE);
		entry.setMapname(mapname);
		entry.setTagname(tagname);
		entry.setAttributeTypeId(GenticsContentAttribute.ATTR_TYPE_TEXT);
		return entry;
	}
}
