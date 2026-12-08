package com.gentics.contentnode.mcp.tools;

import static com.gentics.contentnode.mcp.McpArgs.stringArg;
import static com.gentics.contentnode.mcp.McpSchemas.schema;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.gentics.contentnode.factory.Session;
import com.gentics.contentnode.mcp.AbstractMcpTool;
import com.gentics.contentnode.mcp.util.Args;
import com.gentics.contentnode.mcp.util.BranchObjects;
import com.gentics.contentnode.mcp.util.Branches;
import com.gentics.contentnode.mcp.util.RestPermissions;
import com.gentics.contentnode.rest.model.response.GenericResponse;
import com.gentics.contentnode.rest.resource.ConstructResource;
import com.gentics.contentnode.rest.resource.ContentRepositoryFragmentResource;
import com.gentics.contentnode.rest.resource.DatasourceResource;
import com.gentics.contentnode.rest.resource.ObjectPropertyResource;
import com.gentics.contentnode.rest.resource.PortalImplementationResource;
import com.gentics.contentnode.rest.resource.TemplateResource;
import com.gentics.contentnode.rest.resource.impl.ConstructResourceImpl;
import com.gentics.contentnode.rest.resource.impl.ContentRepositoryFragmentResourceImpl;
import com.gentics.contentnode.rest.resource.impl.DatasourceResourceImpl;
import com.gentics.contentnode.rest.resource.impl.ObjectPropertyResourceImpl;
import com.gentics.contentnode.rest.resource.impl.PortalImplementationResourceImpl;
import com.gentics.contentnode.rest.resource.impl.TemplateResourceImpl;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;

import io.modelcontextprotocol.spec.McpSchema.JsonSchema;
import io.modelcontextprotocol.spec.McpSchema.Tool;

/**
 * Resolves one object of a branch, as the tools {@code keep_branch_object} (keep the branch's version over a change in
 * the default branch: merge conflicts "modified" and "deleted") and {@code reset_branch_object} (drop the branch's
 * version: a copy shows the default branch again, an object created in the branch is removed). Delegates to the
 * {@code keep} and {@code reset} endpoints of the object type's REST resource, which check the permissions.
 */
public class ResolveBranchObjectTool extends AbstractMcpTool {
	static final String ARG_TYPE = "type";

	static final String ARG_ID = "id";

	/**
	 * Whether the tool keeps (true) or resets (false)
	 */
	private final boolean keep;

	/**
	 * Result of keep_branch_object
	 * @param kept true
	 */
	public record Kept(boolean kept) {
	}

	/**
	 * Result of reset_branch_object
	 * @param reset true
	 */
	public record Reset(boolean reset) {
	}

	/**
	 * Create the tool
	 * @param keep true for keep_branch_object, false for reset_branch_object
	 */
	public ResolveBranchObjectTool(boolean keep) {
		this.keep = keep;
	}

	@Override
	public Tool tool() {
		Map<String, Object> properties = new LinkedHashMap<>();
		properties.put(Branches.ARG_BRANCH, Branches.schemaProperty());
		properties.put(ARG_TYPE, schema("string", "Object type, as in a merge conflict.", "enum", BranchObjects.TYPES));
		properties.put(ARG_ID, schema("integer", "ID of the object, as in a merge conflict.", "minimum", 1));
		String result = keep ? "kept" : "reset";
		return Tool.builder().name(keep ? "keep_branch_object" : "reset_branch_object")
				.title(keep ? "Keep branch object" : "Reset branch object")
				.description(keep
						? "Keeps the branch's version of an object over a change made in the default branch, resolving the "
								+ "merge conflicts modified and deleted. Only for objects the branch changed."
						: "Drops the branch's version of an object: a copy shows the default branch's object again, an "
								+ "object created in the branch is removed.")
				.inputSchema(JsonSchema.builder().type("object").properties(properties)
						.required(List.of(Branches.ARG_BRANCH, ARG_TYPE, ARG_ID)).additionalProperties(false).build())
				.outputSchema(schema("object", null, "properties", Map.of(result, schema("boolean", null)), "required",
						List.of(result)))
				.build();
	}

	@Override
	protected Object invoke(Map<String, Object> arguments, Optional<Session> session) throws Exception {
		if (Branches.id(arguments) == null) {
			throw new IllegalArgumentException("Argument '%s' is required".formatted(Branches.ARG_BRANCH));
		}
		String type = stringArg(arguments, ARG_TYPE, 1, 30);
		if (!BranchObjects.TYPES.contains(type)) {
			throw new IllegalArgumentException("Argument '%s' must be one of %s".formatted(ARG_TYPE, BranchObjects.TYPES));
		}
		String id = Integer.toString(Args.id(arguments, ARG_ID));
		BranchParameterBean branch = Branches.param(arguments);
		Object response = switch (type) {
		case "construct" -> {
			ConstructResource r = RestPermissions.guard(ConstructResource.class, new ConstructResourceImpl());
			yield keep ? r.keep(id, branch) : r.reset(id, branch);
		}
		case "template" -> {
			TemplateResource r = RestPermissions.guard(TemplateResource.class, new TemplateResourceImpl());
			yield keep ? r.keep(id, branch) : r.reset(id, branch);
		}
		case "portalimplementation" -> {
			PortalImplementationResource r = RestPermissions.guard(PortalImplementationResource.class,
					new PortalImplementationResourceImpl());
			yield keep ? r.keep(id, branch) : r.reset(id, branch);
		}
		case "datasource" -> {
			DatasourceResource r = RestPermissions.guard(DatasourceResource.class, new DatasourceResourceImpl());
			yield keep ? r.keep(id, branch) : r.reset(id, branch);
		}
		case "cr_fragment" -> {
			ContentRepositoryFragmentResource r = RestPermissions.guard(ContentRepositoryFragmentResource.class,
					new ContentRepositoryFragmentResourceImpl());
			yield keep ? r.keep(id, branch) : r.reset(id, branch);
		}
		default -> {
			ObjectPropertyResource r = RestPermissions.guard(ObjectPropertyResource.class, new ObjectPropertyResourceImpl());
			yield keep ? r.keep(id, branch) : r.reset(id, branch);
		}
		};
		if (response instanceof GenericResponse generic) {
			requireOk(generic, "The %s %s was not %s in branch %d".formatted(type, id, keep ? "kept" : "reset",
					Branches.id(arguments)));
		}
		return keep ? new Kept(true) : new Reset(true);
	}
}
