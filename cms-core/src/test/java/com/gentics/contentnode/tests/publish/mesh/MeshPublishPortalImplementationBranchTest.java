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
import com.gentics.mesh.core.rest.node.NodeListResponse;
import com.gentics.mesh.core.rest.node.NodeResponse;
import com.gentics.mesh.core.rest.node.field.impl.StringFieldImpl;
import com.gentics.mesh.core.rest.project.ProjectResponse;
import com.gentics.mesh.parameter.client.NodeParametersImpl;
import com.gentics.mesh.rest.client.MeshBinaryResponse;

/**
 * Test cases for publishing the versions of Portal Implementations in CMS branches as separate nodes with the field "branch"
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
	 * Test that only the node of the default branch is published for a CMS branch, which does not change the portal implementation
	 * @throws Exception
	 */
	@Test
	public void testNoBranchNodeWithoutChanges() throws Exception {
		publish();

		String uuid = getMeshUuid(impl, null);
		assertThat(getRootChildren()).as("Children of the root node").containsOnly(uuid);
		assertThat(downloadPackage(uuid)).as("Package").containsExactlyEntriesOf(Map.of("index.php", "original"));
		assertThat(getBranchField(uuid)).as("Branch of the node").isNullOrEmpty();
	}

	/**
	 * Test that a portal implementation modified in the CMS branch is published as additional node with the global ID of the branch,
	 * into the same Mesh branch, and that the node of the default branch is unchanged
	 * @throws Exception
	 */
	@Test
	public void testPublishChangedInBranch() throws Exception {
		changeInBranch("changed");
		publish();

		String globalId = supply(() -> cmsBranch.getGlobalId().toString());
		String uuid = getMeshUuid(impl, null);
		String branchUuid = getMeshUuid(impl, cmsBranch);
		assertThat(branchUuid).as("Uuid of the branch node").isNotEqualTo(uuid);
		assertThat(getRootChildren()).as("Children of the root node").containsOnly(uuid, branchUuid);

		assertThat(getBranchField(branchUuid)).as("Branch of the branch node").isEqualTo(globalId);
		assertThat(findNode(branchUuid).getFields().getStringField(MeshPortalImplementationPublisher.KEYWORD_FIELD).getString())
				.as("Keyword of the branch node").isEqualTo(impl.getKeyword());
		assertThat(downloadPackage(branchUuid)).as("Package of the branch node").containsExactlyEntriesOf(Map.of("index.php", "changed"));

		assertThat(getBranchField(uuid)).as("Branch of the default node").isNullOrEmpty();
		assertThat(downloadPackage(uuid)).as("Package of the default node").containsExactlyEntriesOf(Map.of("index.php", "original"));

		assertThat(mesh.client().findBranches(MESH_PROJECT_NAME).blockingGet().getData()).as("Mesh branches").hasSize(1);
		assertThat(check().getContentRepository().getCheckStatus()).as("Check status after publishing").isEqualTo(Status.ok);
	}

	/**
	 * Test that no branch node is published for a portal implementation deleted in the CMS branch
	 * @throws Exception
	 */
	@Test
	public void testDeletedInBranch() throws Exception {
		operate(() -> PortalImplementationBranchHandler.delete(cmsBranch, impl));
		publish();

		assertThat(getRootChildren()).as("Children of the root node").containsOnly(getMeshUuid(impl, null));
	}

	/**
	 * Test that the branch node is removed, after the portal implementation was reset in the CMS branch
	 * @throws Exception
	 */
	@Test
	public void testResetInBranch() throws Exception {
		changeInBranch("changed");
		publish();
		String branchUuid = getMeshUuid(impl, cmsBranch);
		assertThat(getRootChildren()).as("Children of the root node before reset").contains(branchUuid);

		operate(() -> PortalImplementationBranchHandler.reset(cmsBranch, Integer.toString(impl.getId())));
		publish();

		assertThat(getRootChildren()).as("Children of the root node after reset").containsOnly(getMeshUuid(impl, null));
	}

	/**
	 * Test that the check (without repair) reports a missing and an outdated branch node, and that the repair fixes them
	 * @throws Exception
	 */
	@Test
	public void testCheck() throws Exception {
		repair();
		changeInBranch("changed");
		String label = String.format("Portal implementation %s (branch %s)", impl.getKeyword(), cmsBranch.getName());

		ContentRepositoryResponse response = check();
		assertThat(response.getContentRepository().getCheckStatus()).as("Check status with missing branch node").isEqualTo(Status.error);
		assertThat(response.getContentRepository().getCheckResult()).as("Check result with missing branch node").contains(label + " is missing");

		repair();
		assertThat(check().getContentRepository().getCheckStatus()).as("Check status after repair").isEqualTo(Status.ok);

		changeInBranch("changed again");
		response = check();
		assertThat(response.getContentRepository().getCheckStatus()).as("Check status with outdated branch node").isEqualTo(Status.error);
		assertThat(response.getContentRepository().getCheckResult()).as("Check result with outdated branch node").contains(label + " is outdated");

		repair();
		assertThat(downloadPackage(getMeshUuid(impl, cmsBranch))).as("Package of the branch node after repair")
				.containsExactlyEntriesOf(Map.of("index.php", "changed again"));
	}

	/**
	 * Test that the branch node is removed, after the CMS branch was deleted
	 * @throws Exception
	 */
	@Test
	public void testBranchDeleted() throws Exception {
		changeInBranch("changed");
		publish();
		assertThat(getRootChildren()).as("Children of the root node before deleting the branch").contains(getMeshUuid(impl, cmsBranch));

		operate(t -> t.getObject(Branch.class, cmsBranch.getId(), true).delete(true));
		publish();

		assertThat(getRootChildren()).as("Children of the root node after deleting the branch").containsOnly(getMeshUuid(impl, null));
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
	 * Get the uuid of the Mesh node for the portal implementation in the given branch
	 * @param impl portal implementation
	 * @param branch CMS branch (null for the default branch)
	 * @return uuid
	 * @throws NodeException
	 */
	protected String getMeshUuid(PortalImplementation impl, Branch branch) throws NodeException {
		ProjectResponse project = mesh.client().findProjectByName(MESH_PROJECT_NAME).blockingGet();
		return supply(() -> MeshPortalImplementationPublisher.getMeshUuid(impl, project.getUuid(), branch));
	}

	/**
	 * Find the Mesh node with given uuid
	 * @param uuid uuid
	 * @return node or null
	 */
	protected NodeResponse findNode(String uuid) {
		return mesh.client().findNodeByUuid(MESH_PROJECT_NAME, uuid, new NodeParametersImpl().setLanguages("en")).toMaybe().onErrorComplete()
				.blockingGet();
	}

	/**
	 * Get the value of the field "branch" of the Mesh node
	 * @param uuid uuid of the node
	 * @return field value (null if the field is not set)
	 */
	protected String getBranchField(String uuid) {
		NodeResponse node = findNode(uuid);
		assertThat(node).as("Node " + uuid).isNotNull();
		StringFieldImpl field = node.getFields().getStringField(MeshPortalImplementationPublisher.BRANCH_FIELD);
		return field != null ? field.getString() : null;
	}

	/**
	 * Get the uuids of the children of the project root node, which are portal implementations
	 * @return list of uuids
	 */
	protected List<String> getRootChildren() {
		ProjectResponse project = mesh.client().findProjectByName(MESH_PROJECT_NAME).blockingGet();
		NodeListResponse children = mesh.client().findNodeChildren(MESH_PROJECT_NAME, project.getRootNode().getUuid(),
				new NodeParametersImpl().setLanguages("en")).blockingGet();
		return children.getData().stream().filter(child -> child.getSchema() != null
				&& child.getSchema().getName().endsWith("_" + MeshPortalImplementationPublisher.SCHEMA_SUFFIX)).map(NodeResponse::getUuid)
				.collect(Collectors.toList());
	}

	/**
	 * Download and unzip the package of the Mesh node
	 * @param uuid uuid of the node
	 * @return sorted map of paths to contents
	 * @throws Exception
	 */
	protected Map<String, String> downloadPackage(String uuid) throws Exception {
		MeshBinaryResponse response = mesh.client().downloadBinaryField(MESH_PROJECT_NAME, uuid, "en", "package").blockingGet();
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
