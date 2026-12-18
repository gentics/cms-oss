package com.gentics.contentnode.mcp.tools;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createConstruct;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createSession;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createTemplate;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.Before;
import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Test;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.factory.Session;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.mcp.AbstractMcpTool;
import com.gentics.contentnode.mcp.auth.McpSessionBinding;
import com.gentics.contentnode.mcp.tools.PortalImplementationFileTool.Operation;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.PortalImplementation;
import com.gentics.contentnode.object.Template;
import com.gentics.contentnode.object.parttype.ShortTextPartType;
import com.gentics.contentnode.rest.model.BranchModel;
import com.gentics.contentnode.rest.model.PortalImplementationModel;
import com.gentics.contentnode.rest.model.PortalImplementationModel.Type;
import com.gentics.contentnode.rest.resource.impl.BranchResourceImpl;
import com.gentics.contentnode.rest.resource.impl.PortalImplementationResourceImpl;
import com.gentics.contentnode.testutils.DBTestContext;

/**
 * The branch-aware MCP tools against a real CMS: a call with {@code branch} reaches the branch, one without reaches the
 * default branch; the branch tools read, merge and resolve.
 */
public class BranchToolsTest {
	@ClassRule
	public static DBTestContext testContext = new DBTestContext();

	private static final ObjectMapper MAPPER = new ObjectMapper();

	private static final String PREFIX = "mcpbranch";

	private static Node node;

	private static Template template;

	private static int constructId;

	private static Session session;

	@BeforeClass
	public static void setupOnce() throws Exception {
		if (TransactionManager.getCurrentTransactionOrNull() != null) {
			TransactionManager.getCurrentTransaction().commit();
		}
		node = supply(() -> createNode());
		template = supply(() -> createTemplate(node.getFolder(), "Default template"));
		constructId = supply(() -> createConstruct(node, ShortTextPartType.class, PREFIX + "text", "text"));
		session = createSession();
	}

	@Before
	public void setup() throws Exception {
		operate(t -> {
			for (Branch branch : t.getObjects(Branch.class, DBUtils.select("SELECT id FROM branch", DBUtils.IDS))) {
				branch.delete(true);
			}
			for (PortalImplementation impl : t.getObjects(PortalImplementation.class,
					DBUtils.select("SELECT id FROM portal_implementation", DBUtils.IDS))) {
				impl.delete(true);
			}
		});
	}

	@Test
	public void testConstructInBranchAndDefault() throws Exception {
		int branch = branch("constructs");
		call(new UpdateConstructTool(), Map.of("id", constructId, "branch", branch, "description", Map.of("en", "in branch")));

		assertThat(description(Map.of("id", constructId, "branch", branch))).isEqualTo("in branch");
		assertThat(description(Map.of("id", constructId))).isNotEqualTo("in branch");
		// in the branch the copy is listed under its own ID (and is also addressable by the original's)
		assertThat(call(new ListConstructsTool(), Map.of("branch", branch, "q", PREFIX)).get("items").toString())
				.contains(PREFIX + "text");
	}

	@Test
	public void testCreatedConstructOnlyInBranch() throws Exception {
		int branch = branch("created");
		call(new CreateConstructTool(), Map.of("keyword", PREFIX + "card", "name", Map.of("en", "Card"), "nodeIds",
				List.of(node.getId()), "handlebarsTemplate", "<div class=\"card\"></div>", "branch", branch));

		assertThat(call(new GetConstructTool(), Map.of("keyword", PREFIX + "card", "branch", branch)).get("construct"))
				.isNotNull();
		assertThatThrownBy(() -> call(new GetConstructTool(), Map.of("keyword", PREFIX + "card")))
				.as("a construct created in a branch is invisible outside it");
		assertThat(call(new GetBranchTool(), Map.of("branch", branch)).get("changes").toString()).contains("created");
	}

	@Test
	public void testDatasourcesReadInBranch() throws Exception {
		int branch = branch("datasources");
		Object inBranch = call(new ListDatasourcesTool(), Map.of("branch", branch)).get("total");
		assertThat(inBranch).as("an unchanged branch lists the default branch's datasources")
				.isEqualTo(call(new ListDatasourcesTool(), Map.of()).get("total"));
		assertThatThrownBy(() -> call(new ListDatasourcesTool(), Map.of("branch", 999999)))
				.as("an unknown branch is refused");
	}

	@Test
	public void testFingerprintFollowsContents() throws Exception {
		int branch = branch("fingerprint");
		call(new UpdateConstructTool(), Map.of("id", constructId, "branch", branch, "description", Map.of("en", "one")));
		Map<String, Object> first = call(new GetBranchTool(), Map.of("branch", branch));
		assertThat((List<?>) first.get("changes")).hasSize(1);
		assertThat(first.get("changes").toString()).contains("construct").contains("modified");

		call(new UpdateConstructTool(), Map.of("id", constructId, "branch", branch, "description", Map.of("en", "one")));
		assertThat(call(new GetBranchTool(), Map.of("branch", branch)).get("fingerprint"))
				.as("equal contents, equal fingerprint").isEqualTo(first.get("fingerprint"));

		call(new UpdateConstructTool(), Map.of("id", constructId, "branch", branch, "description", Map.of("en", "two")));
		assertThat(call(new GetBranchTool(), Map.of("branch", branch)).get("fingerprint")).isNotEqualTo(first.get("fingerprint"));
	}

	@Test
	public void testTemplatesInBranch() throws Exception {
		int branch = branch("templates");
		int folderId = supply(() -> node.getFolder().getId());
		Map<String, Object> created = call(new CreateTemplateTool(), Map.of("nodeId", node.getId(), "folderIds", List.of(folderId),
				"name", "Design home", "source", "<main><node text></main>", "templateTags",
				List.of(Map.of("name", "text", "constructKeyword", PREFIX + "text")), "branch", branch));
		int templateId = (Integer) ((Map<?, ?>) ((Map<?, ?>) created.get("template")).get("ref")).get("id");

		assertThat(refIds(call(new ListTemplatesTool(), Map.of("folderId", folderId, "branch", branch)))).contains(templateId);
		assertThat(refIds(call(new ListTemplatesTool(), Map.of("folderId", folderId)))).doesNotContain(templateId);
		assertThatThrownBy(() -> call(new GetTemplateTool(), Map.of("id", templateId)))
				.as("a template created in a branch is invisible outside it");

		call(new UpdateTemplateTool(), Map.of("id", template.getId(), "branch", branch, "source", "<p>changed</p>"));
		assertThat(source(Map.of("id", template.getId(), "branch", branch))).isEqualTo("<p>changed</p>");
		assertThat(source(Map.of("id", template.getId()))).isNotEqualTo("<p>changed</p>");

		assertThatThrownBy(() -> call(new LinkTemplateToFoldersTool(), Map.of("templateIds", List.of(template.getId()),
				"folderIds", List.of(folderId), "branch", branch)))
				.as("folder links of a default branch template cannot change in a branch");
	}

	@Test
	public void testUnsavedPageShowsChangedTemplateOfBranch() throws Exception {
		int branch = branch("unsaved");
		int folderId = supply(() -> node.getFolder().getId());
		call(new UpdateTemplateTool(), Map.of("id", template.getId(), "branch", branch, "source",
				"<article><node text></article>", "templateTags",
				List.of(Map.of("name", "text", "constructKeyword", PREFIX + "text"))));
		Map<String, Object> page = Map.of("templateId", template.getId(), "folderId", folderId, "tags",
				Map.of("text", Map.of("properties", Map.of("text", "Sample headline"))));

		Map<String, Object> rendered = call(new RenderPreviewTool(), Map.of("page", page, "branch", branch));
		assertThat((String) rendered.get("html")).contains("<article>").contains("Sample headline");
		assertThat(rendered).containsEntry("branch", branch).doesNotContainKeys("previewUrl", "ref");
		assertThat(((Map<?, ?>) rendered.get("template")).get("id")).isNotNull();
		java.util.Set<Integer> saved = supply(
				t -> DBUtils.select("SELECT id FROM page WHERE template_id = " + template.getId(), DBUtils.IDS));
		assertThat(saved).as("nothing is saved").isEmpty();

		assertThatThrownBy(() -> call(new RenderPreviewTool(), Map.of("branch", branch, "page", Map.of("templateId",
				template.getId(), "folderId", folderId, "tags", Map.of("other", Map.of("properties", Map.of("text", "x")))))))
				.isInstanceOf(IllegalArgumentException.class).hasMessageContaining("no tag 'other'");
		assertThatThrownBy(() -> call(new RenderPreviewTool(), Map.of("pageId", 1, "page", page)))
				.isInstanceOf(IllegalArgumentException.class).hasMessageContaining("exactly one");
	}

	@Test
	public void testUnsavedPageRefusesTemplateCreatedInBranch() throws Exception {
		int branch = branch("unsavednew");
		int folderId = supply(() -> node.getFolder().getId());
		Map<String, Object> created = call(new CreateTemplateTool(), Map.of("nodeId", node.getId(), "folderIds",
				List.of(folderId), "name", "Design article", "source", "<article><node text></article>", "templateTags",
				List.of(Map.of("name", "text", "constructKeyword", PREFIX + "text")), "branch", branch));
		int templateId = (Integer) ((Map<?, ?>) ((Map<?, ?>) created.get("template")).get("ref")).get("id");

		assertThatThrownBy(() -> call(new RenderPreviewTool(), Map.of("branch", branch, "page",
				Map.of("templateId", templateId, "folderId", folderId)))).isInstanceOf(IllegalArgumentException.class)
				.hasMessageContaining("created in the branch");
	}

	@Test
	public void testCleanMerge() throws Exception {
		int branch = branch("clean");
		call(new UpdateConstructTool(), Map.of("id", constructId, "branch", branch, "description", Map.of("en", "merged")));

		assertThat(call(new MergeBranchTool(), Map.of("branch", branch))).containsEntry("merged", true);
		assertThat(description(Map.of("id", constructId))).isEqualTo("merged");
		assertThat((List<?>) call(new GetBranchTool(), Map.of("branch", branch)).get("changes")).isEmpty();
	}

	@Test
	public void testRefusedMergeThenKeep() throws Exception {
		int branch = branch("conflict");
		call(new UpdateConstructTool(), Map.of("id", constructId, "branch", branch, "description", Map.of("en", "branch")));
		call(new UpdateConstructTool(), Map.of("id", constructId, "description", Map.of("en", "default")));

		Map<String, Object> refused = call(new MergeBranchTool(), Map.of("branch", branch));
		assertThat(refused).containsEntry("merged", false);
		assertThat(refused.get("conflicts").toString()).contains("modified");
		assertThat(description(Map.of("id", constructId))).as("nothing merged").isEqualTo("default");

		assertThat(call(new ResolveBranchObjectTool(true), Map.of("branch", branch, "type", "construct", "id", constructId)))
				.containsEntry("kept", true);
		assertThat(call(new MergeBranchTool(), Map.of("branch", branch))).containsEntry("merged", true);
		assertThat(description(Map.of("id", constructId))).isEqualTo("branch");
	}

	@Test
	public void testResetCopy() throws Exception {
		int branch = branch("reset");
		call(new UpdateConstructTool(), Map.of("id", constructId, "branch", branch, "description", Map.of("en", "to reset")));
		assertThat(call(new ResolveBranchObjectTool(false), Map.of("branch", branch, "type", "construct", "id", constructId)))
				.containsEntry("reset", true);
		assertThat((List<?>) call(new GetBranchTool(), Map.of("branch", branch)).get("changes")).isEmpty();
	}

	@Test
	public void testPortalImplementationFiles() throws Exception {
		int implId = portalImplementation();
		call(new AssignPortalImplementationTool(), Map.of("nodeId", node.getId(), "implementationId", implId));
		int branch = branch("portal");

		call(new PortalImplementationFileTool(Operation.WRITE), Map.of("implementationId", implId, "path", "teaser.hbs",
				"text", "<b>default</b>"));
		call(new PortalImplementationFileTool(Operation.WRITE), Map.of("implementationId", implId, "path", "teaser.hbs",
				"text", "<b>branch</b>", "branch", branch));

		assertThat(read(implId, Map.of("branch", branch))).isEqualTo("<b>branch</b>");
		assertThat(read(implId, Map.of())).isEqualTo("<b>default</b>");
		assertThat(call(new ListPortalImplementationsTool(), Map.of("nodeId", node.getId(), "withFiles", true, "branch",
				branch)).get("items").toString()).contains("teaser.hbs");

		assertThat(call(new PortalImplementationFileTool(Operation.DELETE), Map.of("implementationId", implId, "path",
				"teaser.hbs", "branch", branch))).containsEntry("deleted", true);
		assertThat(read(implId, Map.of())).as("the default branch keeps the file").isEqualTo("<b>default</b>");
	}

	/**
	 * Create a branch as the test session
	 * @param name name
	 * @return branch ID
	 * @throws Exception
	 */
	private static int branch(String name) throws Exception {
		try (McpSessionBinding binding = new McpSessionBinding(session)) {
			return new BranchResourceImpl().create(new BranchModel().setName(PREFIX + name)).getBranch().getId();
		}
	}

	/**
	 * Create a portal implementation in the default branch
	 * @return ID
	 * @throws Exception
	 */
	private static int portalImplementation() throws Exception {
		try (McpSessionBinding binding = new McpSessionBinding(session)) {
			return new PortalImplementationResourceImpl().add(new PortalImplementationModel().setKeyword(PREFIX + "portal")
					.setName("Portal").setType(Type.PHP)).getPortalImplementation().getId();
		}
	}

	/**
	 * Call a tool as the test session
	 * @param tool tool
	 * @param arguments arguments
	 * @return result as a map
	 * @throws Exception
	 */
	@SuppressWarnings("unchecked")
	static Map<String, Object> call(AbstractMcpTool tool, Map<String, Object> arguments) throws Exception {
		try (McpSessionBinding binding = new McpSessionBinding(session)) {
			return MAPPER.convertValue(invoke(tool, arguments), Map.class);
		}
	}

	/**
	 * Invoke the protected tool logic
	 * @param tool tool
	 * @param arguments arguments
	 * @return result
	 * @throws Exception
	 */
	private static Object invoke(AbstractMcpTool tool, Map<String, Object> arguments) throws Exception {
		java.lang.reflect.Method invoke = AbstractMcpTool.class.getDeclaredMethod("invoke", Map.class, Optional.class);
		invoke.setAccessible(true);
		try {
			return invoke.invoke(tool, arguments, Optional.of(session));
		} catch (java.lang.reflect.InvocationTargetException e) {
			throw (Exception) e.getCause();
		}
	}

	private static String description(Map<String, Object> arguments) throws Exception {
		Map<?, ?> construct = (Map<?, ?>) call(new GetConstructTool(), arguments).get("construct");
		Map<?, ?> description = (Map<?, ?>) construct.get("descriptionI18n");
		return description != null ? (String) description.get("en") : null;
	}

	private static String source(Map<String, Object> arguments) throws Exception {
		Map<String, Object> args = new java.util.HashMap<>(arguments);
		args.put("includeSource", true);
		return (String) ((Map<?, ?>) call(new GetTemplateTool(), args).get("template")).get("source");
	}

	private static String read(int implId, Map<String, Object> branch) throws Exception {
		Map<String, Object> args = new java.util.HashMap<>(branch);
		args.put("implementationId", implId);
		args.put("path", "teaser.hbs");
		return (String) call(new PortalImplementationFileTool(Operation.READ), args).get("text");
	}

	private static List<Integer> ids(Map<String, Object> result, String key) {
		return ((List<?>) result.get(key)).stream().map(item -> (Integer) ((Map<?, ?>) ((Map<?, ?>) item).get("ref")).get("id"))
				.toList();
	}

	private static List<Integer> refIds(Map<String, Object> result) {
		return ids(result, "items");
	}
}
