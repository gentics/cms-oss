package com.gentics.contentnode.mcp.tools;

import static com.gentics.contentnode.mcp.McpSchemas.schema;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import com.gentics.contentnode.exception.RestMappedException;
import com.gentics.contentnode.factory.Session;
import com.gentics.contentnode.mcp.AbstractMcpTool;
import com.gentics.contentnode.mcp.util.BranchObjects;
import com.gentics.contentnode.mcp.util.Branches;
import com.gentics.contentnode.mcp.util.RestPermissions;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse;
import com.gentics.contentnode.rest.resource.BranchResource;
import com.gentics.contentnode.rest.resource.impl.BranchResourceImpl;

import io.modelcontextprotocol.spec.McpSchema.JsonSchema;
import io.modelcontextprotocol.spec.McpSchema.Tool;

/**
 * Merges a branch into the default branch. The CMS merges everything in one transaction or, with conflicts, nothing; the
 * conflicts are returned as a structured result, not as an error. Delegates to {@link BranchResourceImpl#merge}, which
 * needs the permission to update the branch and to modify the merged objects.
 */
public class MergeBranchTool extends AbstractMcpTool {
	/**
	 * A merge conflict
	 * @param type object type
	 * @param id object ID
	 * @param keyword keyword, if the object has one
	 * @param reason modified, deleted, duplicate or inuse
	 */
	@JsonInclude(Include.NON_NULL)
	public record Conflict(String type, Integer id, String keyword, String reason) {
	}

	/**
	 * Result of the tool
	 * @param merged whether the branch was merged
	 * @param conflicts conflicts, when it was not
	 */
	@JsonInclude(Include.NON_NULL)
	public record Result(boolean merged, List<Conflict> conflicts) {
	}

	@Override
	public Tool tool() {
		Map<String, Object> properties = new LinkedHashMap<>();
		properties.put(Branches.ARG_BRANCH, Branches.schemaProperty());

		Map<String, Object> conflict = new LinkedHashMap<>();
		conflict.put("type", schema("string", null, "enum", BranchObjects.TYPES));
		conflict.put("id", schema("integer", null));
		conflict.put("keyword", schema("string", null));
		conflict.put("reason", schema("string", null, "enum", List.of("modified", "deleted", "duplicate", "inuse")));
		Map<String, Object> output = new LinkedHashMap<>();
		output.put("merged", schema("boolean", null));
		output.put("conflicts", schema("array", "When merged is false: every conflict, detected before anything is merged.",
				"items", schema("object", null, "properties", conflict, "required", List.of("type", "id", "reason"))));
		return Tool.builder().name("merge_branch").title("Merge branch")
				.description("Merges a CMS branch into the default branch, all at once or not at all. When the CMS finds "
						+ "conflicts, nothing is merged and the result lists them (merged false). Not reversible.")
				.inputSchema(JsonSchema.builder().type("object").properties(properties).required(List.of(Branches.ARG_BRANCH))
						.additionalProperties(false).build())
				.outputSchema(schema("object", null, "properties", output, "required", List.of("merged")))
				.build();
	}

	@Override
	protected Object invoke(Map<String, Object> arguments, Optional<Session> session) throws Exception {
		Integer branch = Branches.id(arguments);
		if (branch == null) {
			throw new IllegalArgumentException("Argument '%s' is required".formatted(Branches.ARG_BRANCH));
		}
		BranchResource resource = RestPermissions.guard(BranchResource.class, new BranchResourceImpl());
		try {
			requireOk(resource.merge(Integer.toString(branch)), "Branch %d was not merged".formatted(branch));
			return new Result(true, null);
		} catch (RestMappedException e) {
			if (!(e.getRestResponse() instanceof BranchMergeResponse response) || response.getConflicts() == null
					|| response.getConflicts().isEmpty()) {
				throw e;
			}
			List<Conflict> conflicts = new ArrayList<>();
			for (BranchMergeResponse.Conflict conflict : response.getConflicts()) {
				conflicts.add(new Conflict(conflict.getType(), conflict.getId(), conflict.getKeyword(),
						conflict.getReason() != null ? conflict.getReason().name() : null));
			}
			return new Result(false, conflicts);
		}
	}
}
