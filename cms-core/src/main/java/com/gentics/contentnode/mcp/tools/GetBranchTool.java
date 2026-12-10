package com.gentics.contentnode.mcp.tools;

import static com.gentics.contentnode.mcp.McpSchemas.schema;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import com.gentics.contentnode.etc.ContentNodeHelper;
import com.gentics.contentnode.factory.Session;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.mcp.AbstractMcpTool;
import com.gentics.contentnode.mcp.util.BranchObjects;
import com.gentics.contentnode.mcp.util.BranchObjects.Change;
import com.gentics.contentnode.mcp.util.Branches;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.perm.PermHandler.ObjectPermission;

import io.modelcontextprotocol.spec.McpSchema.JsonSchema;
import io.modelcontextprotocol.spec.McpSchema.Tool;

/**
 * Reads a branch: the objects it creates, changes or deletes, and a fingerprint over their contents, so that a client
 * can tell whether the branch changed since it was checked. Needs the permission to view the branch.
 */
public class GetBranchTool extends AbstractMcpTool {
	/**
	 * The branch
	 * @param id local ID
	 * @param globalId global ID
	 * @param name name
	 * @param description description
	 */
	@JsonInclude(Include.NON_NULL)
	public record BranchInfo(int id, String globalId, String name, String description) {
	}

	/**
	 * Result of the tool
	 * @param branch branch
	 * @param changes changed objects
	 * @param fingerprint hash over the contents of the changed objects
	 */
	public record Result(BranchInfo branch, List<Change> changes, String fingerprint) {
	}

	@Override
	public Tool tool() {
		Map<String, Object> properties = new LinkedHashMap<>();
		properties.put(Branches.ARG_BRANCH, Branches.schemaProperty());

		Map<String, Object> change = new LinkedHashMap<>();
		change.put("type", schema("string", null, "enum", BranchObjects.TYPES));
		change.put("id", schema("integer", "ID by which the branch addresses the object."));
		change.put("originalId", schema("integer", "The default branch's object a copy was made of; null for an object "
				+ "created in the branch.", "type", List.of("integer", "null")));
		change.put("change", schema("string", null, "enum", List.of("created", "modified", "deleted")));
		Map<String, Object> branch = new LinkedHashMap<>();
		branch.put("id", schema("integer", null));
		branch.put("globalId", schema("string", null));
		branch.put("name", schema("string", null));
		branch.put("description", schema("string", null, "type", List.of("string", "null")));
		Map<String, Object> output = new LinkedHashMap<>();
		output.put("branch", schema("object", null, "properties", branch, "required", List.of("id", "name")));
		output.put("changes", schema("array", null, "items", schema("object", null, "properties", change, "required",
				List.of("type", "id", "change"))));
		output.put("fingerprint", schema("string", "A hash over the contents of every object the branch creates, changes "
				+ "or deletes (not their edit timestamps), equal for equal contents."));
		return Tool.builder().name("get_branch").title("Get branch")
				.description("Reads a CMS branch: the objects it creates, changes or deletes, and a fingerprint over their "
						+ "contents. Compare fingerprints to tell whether the branch changed since it was checked.")
				.inputSchema(JsonSchema.builder().type("object").properties(properties).required(List.of(Branches.ARG_BRANCH))
						.additionalProperties(false).build())
				.outputSchema(schema("object", null, "properties", output, "required",
						List.of("branch", "changes", "fingerprint")))
				.build();
	}

	@Override
	protected Object invoke(Map<String, Object> arguments, Optional<Session> session) throws Exception {
		if (Branches.id(arguments) == null) {
			throw new IllegalArgumentException("Argument '%s' is required".formatted(Branches.ARG_BRANCH));
		}
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = Branches.load(arguments, ObjectPermission.view);
			List<Change> changes = BranchObjects.changes(branch);
			String fingerprint = BranchObjects.fingerprint(branch, changes);
			BranchInfo info = new BranchInfo(branch.getId(), branch.getGlobalId() != null ? branch.getGlobalId().toString()
					: null, branch.getName(), branch.getDescription());
			trx.success();
			return new Result(info, changes, fingerprint);
		}
	}
}
