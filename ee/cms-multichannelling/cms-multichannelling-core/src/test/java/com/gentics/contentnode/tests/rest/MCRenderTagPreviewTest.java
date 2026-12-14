package com.gentics.contentnode.tests.rest;

import static com.gentics.contentnode.factory.Trx.execute;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.tests.utils.Builder.create;
import static com.gentics.contentnode.tests.utils.ContentNodeRESTUtils.assertResponseOK;
import static com.gentics.contentnode.tests.utils.ContentNodeRESTUtils.getPageResource;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createChannel;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createFile;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createFolder;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createImage;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createPage;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createTemplate;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.getPartType;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.getPartTypeId;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collection;

import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.junit.runners.Parameterized;
import org.junit.runners.Parameterized.Parameter;
import org.junit.runners.Parameterized.Parameters;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.etc.Feature;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.object.Construct;
import com.gentics.contentnode.object.ContentTag;
import com.gentics.contentnode.object.File;
import com.gentics.contentnode.object.Folder;
import com.gentics.contentnode.object.ImageFile;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.NodeObject;
import com.gentics.contentnode.object.Page;
import com.gentics.contentnode.object.Part;
import com.gentics.contentnode.object.SystemUser;
import com.gentics.contentnode.object.Template;
import com.gentics.contentnode.object.Value;
import com.gentics.contentnode.object.parttype.FileURLPartType;
import com.gentics.contentnode.object.parttype.FolderURLPartType;
import com.gentics.contentnode.object.parttype.ImageURLPartType;
import com.gentics.contentnode.object.parttype.PageURLPartType;
import com.gentics.contentnode.object.parttype.UrlPartType;
import com.gentics.contentnode.object.parttype.handlebars.HandlebarsPartType;
import com.gentics.contentnode.rest.model.request.LinksType;
import com.gentics.contentnode.rest.model.response.PageLoadResponse;
import com.gentics.contentnode.rest.model.response.PageRenderResponse;
import com.gentics.contentnode.rest.resource.PageResource;
import com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.PublishTarget;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.GCNFeature;
import com.gentics.testutils.GenericTestUtils;

/**
 * Test cases for rendering tag previews (POST /page/renderTag/{tag}) in a channel,
 * where the tag contains a URL part, which links to an object in another channel
 */
@GCNFeature(set = { Feature.MULTICHANNELLING })
@RunWith(value = Parameterized.class)
public class MCRenderTagPreviewTest {
	/**
	 * Test context
	 */
	@ClassRule
	public static DBTestContext testContext = new DBTestContext();

	private static Node master;

	private static Node channelA;

	private static Node channelB;

	private static Template template;

	private static SystemUser systemUser;

	/**
	 * Get the test parameters
	 * @return test parameters
	 */
	@Parameters(name = "{index}: {0}")
	public static Collection<Object[]> data() {
		Collection<Object[]> data = new ArrayList<>();
		for (UrlType type : UrlType.values()) {
			data.add(new Object[] { type });
		}
		return data;
	}

	/**
	 * Setup the master node with two channels
	 * @throws NodeException
	 */
	@BeforeClass
	public static void setupOnce() throws NodeException {
		testContext.getContext().getTransaction().commit();

		master = supply(() -> createNode("master", "Master", PublishTarget.NONE));
		channelA = supply(() -> createChannel(master, "Channel A", "channela", "/"));
		channelB = supply(() -> createChannel(master, "Channel B", "channelb", "/"));
		template = supply(() -> createTemplate(master.getFolder(), "Template"));
		systemUser = supply(t -> t.getObject(SystemUser.class, 1));
	}

	/**
	 * Tested type of URL part
	 */
	@Parameter(0)
	public UrlType urlType;

	/**
	 * Test that rendering the preview of a tag in channel A keeps the node ID (channel B) of the URL part,
	 * when the target only exists in channel B
	 * @throws Exception
	 */
	@Test
	public void testPreviewKeepsNodeOfUrlPart() throws Exception {
		Construct construct = create(Construct.class, c -> {
			c.setAutoEnable(true);
			c.setKeyword("link_" + urlType.name().toLowerCase());
			c.setName("link_" + urlType.name().toLowerCase(), 1);
			c.getNodes().add(master);

			c.getParts().add(create(Part.class, p -> {
				p.setPartTypeId(getPartTypeId(urlType.partTypeClass));
				p.setEditable(1);
				p.setHidden(true);
				p.setKeyname("url");
				p.setName("url", 1);
			}).doNotSave().build());

			c.getParts().add(create(Part.class, p -> {
				p.setPartTypeId(getPartTypeId(HandlebarsPartType.class));
				p.setEditable(0);
				p.setHidden(false);
				p.setKeyname("hb");
				p.setName("hb", 1);
				p.setDefaultValue(create(Value.class, v -> {
					v.setValueText("[{{cms.tag.parts.url.nodeId}}]");
				}).doNotSave().build());
			}).doNotSave().build());
		}).build();
		int constructId = execute(Construct::getId, construct);

		// target object only exists in channel B
		NodeObject target = supply(() -> urlType.createTarget(channelB));

		// page in channel A with a tag linking to the target in channel B
		Page page = supply(t -> {
			Page p = t.getObject(createPage(master.getFolder(), template, "Page " + urlType.name(), channelA), true);
			ContentTag tag = p.getContent().addContentTag(constructId);
			urlType.setTarget(tag, target);
			getPartType(UrlPartType.class, tag, "url").setNode(channelB);
			p.save();
			return t.getObject(p);
		});
		String pageId = Integer.toString(execute(Page::getId, page));
		String tagName = execute(p -> p.getContent().getContentTags().values().iterator().next().getName(), page);

		try (Trx trx = new Trx(systemUser)) {
			PageResource pageResource = getPageResource();

			PageLoadResponse loadResponse = pageResource.load(pageId, false, false, false, false, false, false, false,
					false, false, true, channelA.getId(), null);
			assertResponseOK(loadResponse);
			com.gentics.contentnode.rest.model.Page model = loadResponse.getPage();
			assertThat(model.getTags().get(tagName).getProperties().get("url").getNodeId())
					.as("Node ID of the loaded URL part").isEqualTo(channelB.getId());

			// post the unchanged page (as done by the editor after applying the tag dialog)
			PageRenderResponse response = pageResource.renderTag(tagName, channelA.getId(), null, LinksType.backend, model);
			assertResponseOK(response);

			assertThat(response.getContent()).as("Rendered tag preview").contains("[%d]".formatted(channelB.getId()));
		}
	}

	/**
	 * Tested types of URL parts
	 */
	public static enum UrlType {
		/**
		 * URL (page)
		 */
		PAGE(PageURLPartType.class),

		/**
		 * URL (file)
		 */
		FILE(FileURLPartType.class),

		/**
		 * URL (image)
		 */
		IMAGE(ImageURLPartType.class),

		/**
		 * URL (folder)
		 */
		FOLDER(FolderURLPartType.class);

		private final Class<? extends UrlPartType> partTypeClass;

		UrlType(Class<? extends UrlPartType> partTypeClass) {
			this.partTypeClass = partTypeClass;
		}

		/**
		 * Create the link target as local object in the given channel (folders are created in the master)
		 * @param channel channel
		 * @return target object
		 * @throws NodeException
		 */
		NodeObject createTarget(Node channel) throws NodeException {
			Transaction t = TransactionManager.getCurrentTransaction();
			Folder folder = master.getFolder();
			switch (this) {
			case PAGE:
				return createPage(folder, template, "Target Page", channel);
			case FILE:
				return createFile(folder, "target.txt", "Target File".getBytes(), channel);
			case IMAGE:
				try (InputStream in = GenericTestUtils.getPictureResource("blume.jpg")) {
					File image = createImage(folder, "blume.jpg", in, channel);
					return t.getObject(ImageFile.class, image.getId());
				} catch (IOException e) {
					throw new NodeException(e);
				}
			case FOLDER:
				// FolderURLPartType only fills the REST property, if the target folder is visible in the current channel,
				// so the target folder is created in the master (and the URL part will still point to the given channel)
				return createFolder(folder, "Target Folder");
			default:
				throw new IllegalStateException();
			}
		}

		/**
		 * Set the target into the URL part of the tag
		 * @param tag tag
		 * @param target target
		 * @throws NodeException
		 */
		void setTarget(ContentTag tag, NodeObject target) throws NodeException {
			switch (this) {
			case PAGE:
				getPartType(PageURLPartType.class, tag, "url").setTargetPage((Page) target);
				break;
			case FILE:
				getPartType(FileURLPartType.class, tag, "url").setTargetFile((File) target);
				break;
			case IMAGE:
				getPartType(ImageURLPartType.class, tag, "url").setTargetImage((ImageFile) target);
				break;
			case FOLDER:
				getPartType(FolderURLPartType.class, tag, "url").setTargetFolder((Folder) target);
				break;
			}
		}
	}
}
