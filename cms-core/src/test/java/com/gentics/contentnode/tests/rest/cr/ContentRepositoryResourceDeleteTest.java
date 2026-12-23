package com.gentics.contentnode.tests.rest.cr;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.update;
import static org.assertj.core.api.Assertions.assertThat;

import org.junit.ClassRule;
import org.junit.Test;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.object.ContentRepository;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.rest.model.ContentRepositoryModel.Type;
import com.gentics.contentnode.rest.resource.impl.ContentRepositoryResourceImpl;
import com.gentics.contentnode.tests.utils.Builder;
import com.gentics.contentnode.testutils.DBTestContext;

/**
 * Test cases for deleting a {@link ContentRepository}, which is assigned to a {@link Node}
 */
public class ContentRepositoryResourceDeleteTest {
	@ClassRule
	public static DBTestContext testContext = new DBTestContext();

	/**
	 * Test that deleting a ContentRepository also removes the reference from a node, which is already cached
	 * @throws Exception
	 */
	@Test
	public void testNodeReferenceRemoved() throws Exception {
		Integer crId = supply(() -> Builder.create(ContentRepository.class, cr -> {
			cr.setName("Deleted CR");
			cr.setCrType(Type.cr);
			cr.setDbType("mysql");
			cr.setUsername("user");
			cr.setUrl("url");
		}).build().getId());

		Node node = supply(() -> createNode());
		Integer nodeId = supply(() -> node.getId());
		operate(() -> update(node, n -> n.setContentrepositoryId(crId)));

		// this also puts the node into the cache
		assertThat(getCrIdOfNode(nodeId)).as("CR ID before deletion").isEqualTo(crId);

		try (Trx trx = new Trx()) {
			new ContentRepositoryResourceImpl().delete(Integer.toString(crId));
			trx.success();
		}

		int storedCrId = supply(() -> DBUtils.select("SELECT contentrepository_id FROM node WHERE id = ?", st -> st.setInt(1, nodeId),
				rs -> rs.next() ? rs.getInt(1) : -1));
		assertThat(storedCrId).as("CR ID stored in the database").isEqualTo(0);
		assertThat(getCrIdOfNode(nodeId)).as("CR ID of the node object").isEqualTo(0);
	}

	/**
	 * Load the node in a new transaction and get its ContentRepository ID
	 * @param nodeId node ID
	 * @return ContentRepository ID
	 * @throws NodeException
	 */
	protected Integer getCrIdOfNode(Integer nodeId) throws NodeException {
		return supply(t -> t.getObject(Node.class, nodeId).getContentrepositoryId());
	}
}
