package com.gentics.contentnode.tests.publish.mesh;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.tests.utils.ContentNodeMeshCRUtils.cleanMesh;
import static com.gentics.contentnode.tests.utils.ContentNodeMeshCRUtils.crResource;
import static com.gentics.contentnode.tests.utils.ContentNodeMeshCRUtils.createMeshCR;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.update;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import org.junit.After;
import org.junit.Before;
import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Rule;
import org.junit.Test;
import org.junit.experimental.categories.Category;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.branch.PortalImplementationBranchHandler;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.etc.Feature;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.ContentRepository;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.PortalImplementation;
import com.gentics.contentnode.object.PortalImplementationFile;
import com.gentics.contentnode.publish.mesh.MeshPortalImplementationPublisher;
import com.gentics.contentnode.publish.mesh.MeshPublisher;
import com.gentics.contentnode.rest.model.ContentRepositoryModel;
import com.gentics.contentnode.rest.model.ContentRepositoryModel.PasswordType;
import com.gentics.contentnode.rest.model.ContentRepositoryModel.Status;
import com.gentics.contentnode.rest.model.PortalImplementationModel;
import com.gentics.contentnode.rest.model.response.ContentRepositoryResponse;
import com.gentics.contentnode.tests.category.MeshTest;
import com.gentics.contentnode.tests.utils.Builder;
import com.gentics.contentnode.tests.utils.ContentNodeRESTUtils;
import com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.PublishTarget;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.GCNFeature;
import com.gentics.contentnode.testutils.mesh.MeshContext;
import com.gentics.contentnode.testutils.mesh.MeshTestRule;
import com.gentics.mesh.core.rest.branch.BranchResponse;
import com.gentics.mesh.core.rest.node.NodeListResponse;
import com.gentics.mesh.core.rest.node.NodeResponse;
import com.gentics.mesh.core.rest.project.ProjectResponse;
import com.gentics.mesh.core.rest.tag.TagReference;
import com.gentics.mesh.parameter.client.NodeParametersImpl;
import com.gentics.mesh.parameter.client.VersioningParametersImpl;
import com.gentics.mesh.rest.client.MeshBinaryResponse;

/**
 * Test cases for publishing the versions of Portal Implementations in CMS branches into separate Mesh branches
 */
@GCNFeature(set = { Feature.MESH_CONTENTREPOSITORY })
@Category(MeshTest.class)
public class MeshPublishPortalImplementationBranchTest {
	/**
	 * Name of the mesh project
	 */
	public final static String MESH_PROJECT_NAME = "portalbranchproject";

	@ClassRule
	public static DBTestContext context = new DBTestContext();

	@ClassRule
	public static MeshContext mesh = new MeshContext();

	@Rule
	public MeshTestRule meshTestRule = new MeshTestRule(mesh);

	/**
	 * Counter for unique keywords
	 */
	private static AtomicInteger counter = new AtomicInteger();

	private static Node node;

	private static Integer crId;

	private static String meshCrUrl;

	/**
	 * CMS branch of the test
	 */
	private Branch cmsBranch;

	/**
	 * Portal implementation assigned to the node
	 */
	private PortalImplementation impl;

	@BeforeClass
	public static void setupOnce() throws Exception {
		context.getContext().getTransaction().commit();
		node = supply(() -> createNode("branchnode", "Branch Node", PublishTarget.CONTENTREPOSITORY));
		crId = createMeshCR(mesh, MESH_PROJECT_NAME);
		meshCrUrl = supply(t -> t.getObject(ContentRepository.class, crId).getEffectiveUrl());

		operate(() -> update(node, n -> n.setContentrepositoryId(crId)));
	}

	@Before
	public void setup() throws Exception {
		cleanMesh(mesh.client());

		operate(t -> {
			for (PortalImplementation existing : t.getObjects(PortalImplementation.class,
					DBUtils.select("SELECT id FROM portal_implementation WHERE branch_id = 0", DBUtils.IDS))) {
				existing.delete(true);
			}
		});

		ContentRepositoryModel crModel = new ContentRepositoryModel();
		crModel.setInstantPublishing(false);
		crModel.setProjectPerNode(false);
		crModel.setUsername("admin");
		crModel.setPassword("admin");
		crModel.setPasswordType(PasswordType.value);
		crModel.setUrl(meshCrUrl);
		crResource.update(Integer.toString(crId), crModel);

		impl = createWithFiles(Map.of("index.php", "original"));
		operate(t -> t.getObject(node).addPortalImplementation(impl));

		cmsBranch = supply(t -> {
			Branch b = t.createObject(Branch.class);
			b.setName("Portal branch " + counter.incrementAndGet());
			b.save();
			return t.getObject(Branch.class, b.getId());
		});
	}

	@After
	public void tearDown() throws Exception {
		if (cmsBranch == null) {
			return;
		}
		operate(t -> {
			Branch existing = t.getObject(Branch.class, cmsBranch.getId(), true);
			if (existing != null) {
				existing.delete(true);
			}
		});
	}

	/**
	 * Test that no Mesh branch is created for a CMS branch, which does not change any assigned portal implementation
	 * @throws Exception
	 */
	@Test
	public void testNoMeshBranchWithoutChanges() throws Exception {
		publish();

		assertThat(getCmsBranchMeshBranches()).as("Mesh branches for CMS branches").isEmpty();
		assertThat(downloadPackage(null, impl)).as("Package in default branch").containsExactlyEntriesOf(Map.of("index.php", "original"));
	}

	/**
	 * Test that a portal implementation modified in the CMS branch is published into a separate, tagged Mesh branch, and the default branch is unchanged
	 * @throws Exception
	 */
	@Test
	public void testPublishChangedInBranch() throws Exception {
		changeInBranch("changed");
		publish();

		String globalId = supply(() -> cmsBranch.getGlobalId().toString());
		BranchResponse meshBranch = getMeshBranch();
		assertThat(meshBranch.getName()).as("Name of Mesh branch").isEqualTo(MESH_PROJECT_NAME + " cmsbranch " + globalId);
		assertThat(meshBranch.getLatest()).as("Latest flag").isFalse();
		assertThat(meshBranch.getTags().stream().map(tag -> tag.getTagFamily() + ":" + tag.getName()).collect(Collectors.toList())).as("Tags of Mesh branch")
				.containsOnly(MeshPublisher.CMS_BRANCH_TAGFAMILY + ":" + globalId,
						MeshPublisher.CHANNEL_UUID_TAGFAMILY + ":" + MeshPublisher.CMS_BRANCH_CHANNEL_PREFIX + globalId);

		assertThat(downloadPackage(meshBranch.getName(), impl)).as("Package in Mesh branch").containsExactlyEntriesOf(Map.of("index.php", "changed"));
		assertThat(downloadPackage(null, impl)).as("Package in default branch").containsExactlyEntriesOf(Map.of("index.php", "original"));

		// the default branch of the project is still the default branch
		assertThat(check().getContentRepository().getCheckStatus()).as("Check status after publishing").isEqualTo(Status.ok);
	}

	/**
	 * Test that a portal implementation deleted in the CMS branch is removed from the Mesh branch only
	 * @throws Exception
	 */
	@Test
	public void testDeletedInBranch() throws Exception {
		operate(() -> PortalImplementationBranchHandler.delete(cmsBranch, impl));
		publish();

		// the node is deleted in the Mesh branch only, so it still exists in the project, but is no child of the root node in the Mesh branch
		BranchResponse meshBranch = getMeshBranch();
		String uuid = getMeshUuid(impl);
		assertThat(getRootChildren(meshBranch.getName())).as("Children of the root node in Mesh branch").doesNotContain(uuid);
		assertThat(getRootChildren(null)).as("Children of the root node in default branch").contains(uuid);
		assertThat(findNode(null, impl)).as("Node in default branch").isNotNull();
	}

	/**
	 * Test that after resetting the portal implementation in the CMS branch, the existing Mesh branch gets the version of the default branch again
	 * @throws Exception
	 */
	@Test
	public void testResetInBranch() throws Exception {
		changeInBranch("changed");
		publish();
		BranchResponse meshBranch = getMeshBranch();
		assertThat(downloadPackage(meshBranch.getName(), impl)).as("Package in Mesh branch before reset").containsExactlyEntriesOf(Map.of("index.php", "changed"));

		operate(() -> PortalImplementationBranchHandler.reset(cmsBranch, Integer.toString(impl.getId())));
		publish();

		assertThat(downloadPackage(meshBranch.getName(), impl)).as("Package in Mesh branch after reset").containsExactlyEntriesOf(Map.of("index.php", "original"));
	}

	/**
	 * Test that the check (without repair) reports an outdated portal implementation in the Mesh branch and a missing Mesh branch
	 * @throws Exception
	 */
	@Test
	public void testCheck() throws Exception {
		repair();
		changeInBranch("changed");

		ContentRepositoryResponse response = check();
		assertThat(response.getContentRepository().getCheckStatus()).as("Check status with missing Mesh branch").isEqualTo(Status.error);
		assertThat(response.getContentRepository().getCheckResult()).as("Check result with missing Mesh branch")
				.contains("Branch for CMS branch " + cmsBranch.getName());

		repair();
		assertThat(check().getContentRepository().getCheckStatus()).as("Check status after repair").isEqualTo(Status.ok);
		BranchResponse meshBranch = getMeshBranch();

		changeInBranch("changed again");
		response = check();
		assertThat(response.getContentRepository().getCheckStatus()).as("Check status with outdated node").isEqualTo(Status.error);
		assertThat(response.getContentRepository().getCheckResult()).as("Check result with outdated node")
				.contains(String.format("Portal implementation %s is outdated in project %s, branch %s", impl.getKeyword(), MESH_PROJECT_NAME,
						meshBranch.getName()));

		repair();
		assertThat(downloadPackage(meshBranch.getName(), impl)).as("Package in Mesh branch after repair")
				.containsExactlyEntriesOf(Map.of("index.php", "changed again"));
	}

	/**
	 * Test that publishing still works after the CMS branch was deleted, and that the Mesh branch is left unchanged
	 * @throws Exception
	 */
	@Test
	public void testBranchDeleted() throws Exception {
		changeInBranch("changed");
		publish();
		BranchResponse meshBranch = getMeshBranch();

		operate(t -> t.getObject(Branch.class, cmsBranch.getId(), true).delete(true));
		publish();

		assertThat(getCmsBranchMeshBranches()).as("Mesh branches for CMS branches").extracting(BranchResponse::getUuid).containsExactly(meshBranch.getUuid());
		assertThat(downloadPackage(meshBranch.getName(), impl)).as("Package in Mesh branch").containsExactlyEntriesOf(Map.of("index.php", "changed"));
		assertThat(check().getContentRepository().getCheckStatus()).as("Check status").isEqualTo(Status.ok);
	}

	/**
	 * Change the contents of the file index.php of the portal implementation in the CMS branch
	 * @param contents new contents
	 * @throws NodeException
	 */
	protected void changeInBranch(String contents) throws NodeException {
		operate(t -> {
			PortalImplementation resolved = PortalImplementationBranchHandler.resolve(cmsBranch, t.getObject(PortalImplementation.class, impl.getId()));
			PortalImplementation copy = PortalImplementationBranchHandler.getForModification(cmsBranch, resolved);
			PortalImplementationFile file = t.getObject(copy.getFile("index.php"), true);
			file.setContents(new ByteArrayInputStream(contents.getBytes(StandardCharsets.UTF_8)));
			file.save();
		});
	}

	/**
	 * Get the Mesh branches, which are tagged for CMS branches
	 * @return list of branches
	 */
	protected List<BranchResponse> getCmsBranchMeshBranches() {
		return mesh.client().findBranches(MESH_PROJECT_NAME).blockingGet().getData().stream()
				.filter(b -> b.getTags().stream().map(TagReference::getTagFamily).anyMatch(MeshPublisher.CMS_BRANCH_TAGFAMILY::equals))
				.collect(Collectors.toList());
	}

	/**
	 * Get the single Mesh branch for the CMS branch
	 * @return Mesh branch
	 * @throws NodeException
	 */
	protected BranchResponse getMeshBranch() throws NodeException {
		String globalId = supply(() -> cmsBranch.getGlobalId().toString());
		List<BranchResponse> branches = getCmsBranchMeshBranches().stream()
				.filter(b -> b.getTags().stream().anyMatch(tag -> globalId.equals(tag.getName()))).collect(Collectors.toList());
		assertThat(branches).as("Mesh branches for CMS branch " + globalId).hasSize(1);
		return branches.get(0);
	}

	/**
	 * Repair the CR
	 * @throws Exception
	 */
	protected void repair() throws Exception {
		ContentRepositoryResponse response = crResource.repair(Integer.toString(crId), 0);
		ContentNodeRESTUtils.assertResponseOK(response);
		assertThat(response.getContentRepository().getCheckStatus()).as("Status after repair: " + response.getContentRepository().getCheckResult())
				.isEqualTo(Status.ok);
	}

	/**
	 * Check the CR (without repairing)
	 * @return response
	 * @throws Exception
	 */
	protected ContentRepositoryResponse check() throws Exception {
		ContentRepositoryResponse response = crResource.check(Integer.toString(crId), 0);
		ContentNodeRESTUtils.assertResponseOK(response);
		return response;
	}

	/**
	 * Run a publish process
	 * @throws Exception
	 */
	protected void publish() throws Exception {
		try (Trx trx = new Trx()) {
			context.publish(false);
			trx.success();
		}
	}

	/**
	 * Create a portal implementation with the given files
	 * @param files map of paths to contents
	 * @return portal implementation
	 * @throws NodeException
	 */
	protected PortalImplementation createWithFiles(Map<String, String> files) throws NodeException {
		int index = counter.incrementAndGet();
		PortalImplementation created = supply(() -> Builder.create(PortalImplementation.class, i -> {
			i.setKeyword("branchportal" + index);
			i.setName("Branch Portal " + index);
			i.setDescription("Description " + index);
			i.setType(PortalImplementationModel.Type.PHP);
		}).build());
		operate(() -> {
			for (Map.Entry<String, String> entry : files.entrySet()) {
				Builder.create(PortalImplementationFile.class, file -> {
					file.setPortalImplementationId(created.getId());
					file.setPath(entry.getKey());
					file.setContents(new ByteArrayInputStream(entry.getValue().getBytes(StandardCharsets.UTF_8)));
				}).build();
			}
		});
		return created;
	}

	/**
	 * Get the uuid of the Mesh node for the portal implementation
	 * @param impl portal implementation
	 * @return uuid
	 * @throws NodeException
	 */
	protected String getMeshUuid(PortalImplementation impl) throws NodeException {
		ProjectResponse project = mesh.client().findProjectByName(MESH_PROJECT_NAME).blockingGet();
		return supply(() -> MeshPortalImplementationPublisher.getMeshUuid(impl, project.getUuid()));
	}

	/**
	 * Find the Mesh node of the portal implementation
	 * @param branchName Mesh branch name (null for the default branch)
	 * @param impl portal implementation
	 * @return node or null
	 * @throws NodeException
	 */
	protected NodeResponse findNode(String branchName, PortalImplementation impl) throws NodeException {
		String uuid = getMeshUuid(impl);
		if (branchName != null) {
			return mesh.client().findNodeByUuid(MESH_PROJECT_NAME, uuid, new NodeParametersImpl().setLanguages("en"),
					new VersioningParametersImpl().setBranch(branchName)).toMaybe().onErrorComplete().blockingGet();
		} else {
			return mesh.client().findNodeByUuid(MESH_PROJECT_NAME, uuid, new NodeParametersImpl().setLanguages("en")).toMaybe().onErrorComplete()
					.blockingGet();
		}
	}

	/**
	 * Get the uuids of the children of the project root node
	 * @param branchName Mesh branch name (null for the default branch)
	 * @return list of uuids
	 */
	protected List<String> getRootChildren(String branchName) {
		ProjectResponse project = mesh.client().findProjectByName(MESH_PROJECT_NAME).blockingGet();
		NodeListResponse children = branchName != null
				? mesh.client().findNodeChildren(MESH_PROJECT_NAME, project.getRootNode().getUuid(), new VersioningParametersImpl().setBranch(branchName),
						new NodeParametersImpl().setLanguages("en")).blockingGet()
				: mesh.client().findNodeChildren(MESH_PROJECT_NAME, project.getRootNode().getUuid(), new NodeParametersImpl().setLanguages("en")).blockingGet();
		return children.getData().stream().map(NodeResponse::getUuid).collect(Collectors.toList());
	}

	/**
	 * Download and unzip the package of the portal implementation
	 * @param branchName Mesh branch name (null for the default branch)
	 * @param impl portal implementation
	 * @return sorted map of paths to contents
	 * @throws Exception
	 */
	protected Map<String, String> downloadPackage(String branchName, PortalImplementation impl) throws Exception {
		String uuid = getMeshUuid(impl);
		MeshBinaryResponse response = branchName != null
				? mesh.client().downloadBinaryField(MESH_PROJECT_NAME, uuid, "en", "package", new VersioningParametersImpl().setBranch(branchName)).blockingGet()
				: mesh.client().downloadBinaryField(MESH_PROJECT_NAME, uuid, "en", "package").blockingGet();
		Map<String, String> contents = new TreeMap<>();
		try (InputStream in = response.getStream(); ZipInputStream zip = new ZipInputStream(in)) {
			ZipEntry entry;
			while ((entry = zip.getNextEntry()) != null) {
				contents.put(entry.getName(), new String(zip.readAllBytes(), StandardCharsets.UTF_8));
			}
		} catch (IOException e) {
			throw new Exception(e);
		} finally {
			response.close();
		}
		return contents;
	}
}
