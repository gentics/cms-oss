package com.gentics.contentnode.mcp.tools;

import static com.gentics.contentnode.mcp.McpSchemas.schema;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.gentics.contentnode.factory.Session;
import com.gentics.contentnode.mcp.AbstractMcpTool;
import com.gentics.contentnode.mcp.util.Args;
import com.gentics.contentnode.mcp.util.RestPermissions;
import com.gentics.contentnode.rest.resource.NodeResource;
import com.gentics.contentnode.rest.resource.impl.NodeResourceImpl;

import io.modelcontextprotocol.spec.McpSchema.JsonSchema;
import io.modelcontextprotocol.spec.McpSchema.Tool;

/**
 * Assigns a portal implementation to a node. Node assignments are not branched, so an implementation created in a branch
 * can be assigned only after the branch is merged (before, the default branch does not know it). Delegates to
 * {@link NodeResourceImpl#addPortalImplementation}, which needs the permission to update the node's constructs and to
 * view the implementation.
 */
public class AssignPortalImplementationTool extends AbstractMcpTool {
	static final String ARG_NODE_ID = "nodeId";

	static final String ARG_IMPLEMENTATION_ID = "implementationId";

	/**
	 * Result of the tool
	 * @param assigned true
	 */
	public record Result(boolean assigned) {
	}

	@Override
	public Tool tool() {
		Map<String, Object> properties = new LinkedHashMap<>();
		properties.put(ARG_NODE_ID, schema("integer", "Node to assign the implementation to.", "minimum", 1));
		properties.put(ARG_IMPLEMENTATION_ID, schema("integer", "ID of the portal implementation.", "minimum", 1));
		return Tool.builder().name("assign_portal_implementation").title("Assign portal implementation")
				.description("Assigns a portal implementation to a node. Not branched: a portal implementation created in a "
						+ "branch can be assigned only after the branch is merged.")
				.inputSchema(JsonSchema.builder().type("object").properties(properties)
						.required(List.of(ARG_NODE_ID, ARG_IMPLEMENTATION_ID)).additionalProperties(false).build())
				.outputSchema(schema("object", null, "properties", Map.of("assigned", schema("boolean", null)), "required",
						List.of("assigned")))
				.build();
	}

	@Override
	protected Object invoke(Map<String, Object> arguments, Optional<Session> session) throws Exception {
		int nodeId = Args.id(arguments, ARG_NODE_ID);
		int implementationId = Args.id(arguments, ARG_IMPLEMENTATION_ID);
		requireOk(RestPermissions.guard(NodeResource.class, new NodeResourceImpl()).addPortalImplementation(
				Integer.toString(nodeId), Integer.toString(implementationId)),
				"Portal implementation %d was not assigned to node %d".formatted(implementationId, nodeId));
		return new Result(true);
	}
}
