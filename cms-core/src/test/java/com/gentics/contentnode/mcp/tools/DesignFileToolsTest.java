package com.gentics.contentnode.mcp.tools;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createSession;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.File;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.Before;
import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Rule;
import org.junit.Test;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.devtools.PackageSynchronizer;
import com.gentics.contentnode.etc.Feature;
import com.gentics.contentnode.factory.Session;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.mcp.AbstractMcpTool;
import com.gentics.contentnode.mcp.auth.McpSessionBinding;
import com.gentics.contentnode.mcp.model.Problem;
import com.gentics.contentnode.mcp.tools.DesignFileTool.Operation;
import com.gentics.contentnode.mcp.util.ConflictException;
import com.gentics.contentnode.mcp.util.DesignFiles;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.SystemUser;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.Permissions;
import com.gentics.contentnode.rest.model.BranchModel;
import com.gentics.contentnode.rest.model.perm.PermType;
import com.gentics.contentnode.rest.resource.impl.BranchResourceImpl;
import com.gentics.contentnode.rest.resource.impl.devtools.PackageResourceImpl;
import com.gentics.contentnode.tests.devtools.PackageSynchronizerContext;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.GCNFeature;

/**
 * The design file tools against a real CMS: files of a branch live in files-private/branches/&lt;branch&gt;/ of the
 * package design-studio, design.json moves only by the conditional write, revisions are written once.
 */
@GCNFeature(set = { Feature.DEVTOOLS })
public class DesignFileToolsTest {
	@ClassRule
	public static DBTestContext testContext = new DBTestContext();

	@Rule
	public PackageSynchronizerContext syncContext = new PackageSynchronizerContext();

	private static final ObjectMapper MAPPER = new ObjectMapper();

	private static Session session;

	@BeforeClass
	public static void setupOnce() throws Exception {
		if (TransactionManager.getCurrentTransactionOrNull() != null) {
			TransactionManager.getCurrentTransaction().commit();
		}
		session = createSession();
		operate(t -> {
			SystemUser user = t.getObject(SystemUser.class, session.getUserId());
			PermHandler.setPermissions(PermHandler.TYPE_DEVTOOLS_PACKAGES, user.getUserGroups(),
					Permissions.toString(Permissions.set(Permissions.get(), PermType.read, PermType.readprivatefiles,
							PermType.updateprivatefiles)));
		});
	}

	@Before
	public void setup() throws Exception {
		operate(t -> {
			for (Branch branch : t.getObjects(Branch.class, DBUtils.select("SELECT id FROM branch", DBUtils.IDS))) {
				branch.delete(true);
			}
		});
		try (Trx trx = new Trx()) {
			new PackageResourceImpl().add(DesignFiles.PACKAGE);
			trx.success();
		}
	}

	@Test
	public void testNewSetRoundTrip() throws Exception {
		int branch = branch("roundtrip");
		assertThat(items(branch, "design")).as("no set yet").isEmpty();

		write(branch, "design/revisions/r0001-aaaa", null,
				Map.of("name", "revision.json", "text", "{\"id\":\"r0001-aaaa\"}"));
		write(branch, "design", "", Map.of("name", "design.json", "text", design("r0001-aaaa")));

		assertThat(current(branch)).isEqualTo("r0001-aaaa");
		assertThat(items(branch, "design")).extracting(item -> item.get("path") + ":" + item.get("directory"))
				.containsExactly("design/revisions:true", "design/design.json:false");
		Map<String, Object> read = call(Operation.READ, Map.of("branch", branch, "path", "design/design.json"));
		assertThat(read).containsEntry("contentType", "application/json").doesNotContainKey("base64");

		File onDisk = new File(syncContext.getPackagesRoot(), DesignFiles.PACKAGE + "/"
				+ PackageSynchronizer.FILES_PRIVATE_DIR + "/branches/" + branch + "/design/design.json");
		assertThat(onDisk).as("stored in files-private under the branch").isFile();
		assertThat(items(branch("other"), "design")).as("another branch sees nothing").isEmpty();
	}

	@Test
	public void testPointerMovesOnlyConditionally() throws Exception {
		int branch = branch("pointer");
		write(branch, "design", "", Map.of("name", "design.json", "text", design("r0001-aaaa")));

		assertThatThrownBy(() -> write(branch, "design", "", Map.of("name", "design.json", "text", design("r0002-bbbb"))))
				.as("a new set never over a set").isInstanceOf(ConflictException.class);
		assertThatThrownBy(() -> write(branch, "design", "r0000-0000",
				Map.of("name", "design.json", "text", design("r0002-bbbb")))).isInstanceOf(ConflictException.class);
		assertThatThrownBy(() -> write(branch, "design", null, Map.of("name", "design.json", "text", design("x"))))
				.as("unconditional").isInstanceOf(IllegalArgumentException.class);
		assertThat(current(branch)).isEqualTo("r0001-aaaa");

		write(branch, "design", "r0001-aaaa", Map.of("name", "design.json", "text", design("r0002-bbbb")));
		assertThat(current(branch)).isEqualTo("r0002-bbbb");
		assertThat(Problem.of("write_design_files", new ConflictException("stale")).status()).isEqualTo(409);
	}

	@Test
	public void testRevisionIsWrittenOnce() throws Exception {
		int branch = branch("once");
		write(branch, "design/revisions/r0001-aaaa", null, Map.of("name", "revision.json", "text", "{}"));
		assertThatThrownBy(() -> write(branch, "design/revisions/r0001-aaaa", null,
				Map.of("name", "revision.json", "text", "{\"changed\":true}"))).isInstanceOf(IllegalArgumentException.class)
						.hasMessageContaining("written once");
	}

	@Test
	public void testBinaryFile() throws Exception {
		int branch = branch("binary");
		byte[] png = { (byte) 0x89, 'P', 'N', 'G', 0, 1, 2, (byte) 0xff };
		String base64 = Base64.getEncoder().encodeToString(png);
		write(branch, "design/revisions/r0001-aaaa/variants/a/assets", null, Map.of("name", "logo.png", "base64", base64));
		Map<String, Object> read = call(Operation.READ,
				Map.of("branch", branch, "path", "design/revisions/r0001-aaaa/variants/a/assets/logo.png"));
		assertThat(read).containsEntry("base64", base64).doesNotContainKey("text");
	}

	@Test
	public void testPathsStayUnderDesign() throws Exception {
		int branch = branch("paths");
		for (String path : List.of("design/../x", "design/./a", "other/a", "design/a b", "/design")) {
			assertThatThrownBy(() -> call(Operation.READ, Map.of("branch", branch, "path", path))).as(path)
					.isInstanceOf(IllegalArgumentException.class);
		}
		assertThatThrownBy(() -> write(branch, "design", null, Map.of("name", "../x.json", "text", "{}")))
				.isInstanceOf(IllegalArgumentException.class);
	}

	private static String design(String revision) throws Exception {
		return MAPPER.writeValueAsString(Map.of("status", "draft", "current_revision", revision));
	}

	private static String current(int branch) throws Exception {
		Map<String, Object> read = call(Operation.READ, Map.of("branch", branch, "path", "design/design.json"));
		return MAPPER.readTree((String) read.get("text")).path("current_revision").asText();
	}

	@SuppressWarnings("unchecked")
	private static List<Map<String, Object>> items(int branch, String path) throws Exception {
		return (List<Map<String, Object>>) call(Operation.LIST, Map.of("branch", branch, "path", path)).get("items");
	}

	private static void write(int branch, String directory, String expect, Map<String, Object> file) throws Exception {
		Map<String, Object> args = new java.util.HashMap<>(Map.of("branch", branch, "directory", directory, "files",
				List.of(file)));
		if (expect != null) {
			args.put("expectCurrentRevision", expect);
		}
		call(Operation.WRITE, args);
	}

	private static int branch(String name) throws Exception {
		try (McpSessionBinding binding = new McpSessionBinding(session)) {
			return new BranchResourceImpl().create(new BranchModel().setName("design" + name)).getBranch().getId();
		}
	}

	@SuppressWarnings("unchecked")
	private static Map<String, Object> call(Operation operation, Map<String, Object> arguments) throws Exception {
		AbstractMcpTool tool = new DesignFileTool(operation);
		try (McpSessionBinding binding = new McpSessionBinding(session)) {
			java.lang.reflect.Method invoke = AbstractMcpTool.class.getDeclaredMethod("invoke", Map.class,
					Optional.class);
			invoke.setAccessible(true);
			try {
				return MAPPER.convertValue(invoke.invoke(tool, arguments, Optional.of(session)), Map.class);
			} catch (java.lang.reflect.InvocationTargetException e) {
				throw (Exception) e.getCause();
			}
		}
	}
}
