package com.gentics.contentnode.mcp.tools;

import static com.gentics.contentnode.mcp.McpArgs.booleanArg;
import static com.gentics.contentnode.mcp.McpSchemas.schema;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import com.gentics.contentnode.factory.Session;
import com.gentics.contentnode.mcp.AbstractMcpTool;
import com.gentics.contentnode.mcp.util.Args;
import com.gentics.contentnode.mcp.util.Branches;
import com.gentics.contentnode.mcp.util.ListResponses;
import com.gentics.contentnode.mcp.util.RestPermissions;
import com.gentics.contentnode.rest.model.PortalImplementationFileModel;
import com.gentics.contentnode.rest.model.PortalImplementationModel;
import com.gentics.contentnode.rest.model.response.PortalImplementationResponse;
import com.gentics.contentnode.rest.resource.NodeResource;
import com.gentics.contentnode.rest.resource.PortalImplementationResource;
import com.gentics.contentnode.rest.resource.impl.NodeResourceImpl;
import com.gentics.contentnode.rest.resource.impl.PortalImplementationResourceImpl;
import com.gentics.contentnode.rest.resource.parameter.FilterParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PagingParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PermsParameterBean;
import com.gentics.contentnode.rest.resource.parameter.SortParameterBean;

import io.modelcontextprotocol.spec.McpSchema.JsonSchema;
import io.modelcontextprotocol.spec.McpSchema.Tool;

/**
 * Lists the portal implementations assigned to a node, optionally with their files, as the branch of the argument has
 * them. Node assignments are not branched, so the node's implementations come from {@link NodeResourceImpl}; each is then
 * loaded in the branch through {@link PortalImplementationResourceImpl}, which checks the view permissions.
 */
public class ListPortalImplementationsTool extends AbstractMcpTool {
	static final String ARG_NODE_ID = "nodeId";

	static final String ARG_WITH_FILES = "withFiles";

	/**
	 * A portal implementation
	 * @param id ID
	 * @param keyword keyword
	 * @param name name
	 * @param type Java or PHP
	 * @param files file paths, with withFiles
	 */
	@JsonInclude(Include.NON_NULL)
	public record Item(Integer id, String keyword, String name, String type, List<String> files) {
	}

	/**
	 * Result of the tool
	 * @param items portal implementations
	 */
	public record Result(List<Item> items) {
	}

	@Override
	public Tool tool() {
		Map<String, Object> properties = new LinkedHashMap<>();
		properties.put(ARG_NODE_ID, schema("integer", "Node whose portal implementations to list.", "minimum", 1));
		properties.put(ARG_WITH_FILES, schema("boolean", "Also list the file paths.", "default", false));
		properties.put(Branches.ARG_BRANCH, Branches.schemaProperty());

		Map<String, Object> item = new LinkedHashMap<>();
		item.put("id", schema("integer", null));
		item.put("keyword", schema("string", null));
		item.put("name", schema("string", null));
		item.put("type", schema("string", null, "enum", List.of("Java", "PHP")));
		item.put("files", schema("array", null, "items", schema("string", null)));
		return Tool.builder().name("list_portal_implementations").title("List portal implementations")
				.description("Lists the portal implementations assigned to a node, with their files when asked, in a branch "
						+ "when given.")
				.inputSchema(JsonSchema.builder().type("object").properties(properties).required(List.of(ARG_NODE_ID))
						.additionalProperties(false).build())
				.outputSchema(schema("object", null, "properties", Map.of("items", schema("array", null, "items",
						schema("object", null, "properties", item))), "required", List.of("items")))
				.build();
	}

	@Override
	protected Object invoke(Map<String, Object> arguments, Optional<Session> session) throws Exception {
		int nodeId = Args.id(arguments, ARG_NODE_ID);
		boolean withFiles = booleanArg(arguments, ARG_WITH_FILES, false);
		List<PortalImplementationModel> assigned = ListResponses.items(RestPermissions.guard(NodeResource.class,
				new NodeResourceImpl()).getPortalImplementations(Integer.toString(nodeId), new FilterParameterBean(),
						new SortParameterBean(), new PagingParameterBean(), new PermsParameterBean()));
		PortalImplementationResource resource = RestPermissions.guard(PortalImplementationResource.class,
				new PortalImplementationResourceImpl());
		List<Item> items = new ArrayList<>();
		for (PortalImplementationModel model : assigned) {
			String id = Integer.toString(model.getId());
			PortalImplementationResponse loaded = resource.get(id, Branches.param(arguments));
			requireOk(loaded, "Portal implementation %s could not be loaded".formatted(id));
			PortalImplementationModel impl = loaded.getPortalImplementation();
			List<String> files = null;
			if (withFiles) {
				files = new ArrayList<>();
				for (PortalImplementationFileModel file : ListResponses.items(resource.listFiles(id,
						new FilterParameterBean(), new SortParameterBean(), new PagingParameterBean(),
						Branches.param(arguments)))) {
					files.add(file.getPath());
				}
			}
			items.add(new Item(impl.getId(), impl.getKeyword(), impl.getName(), type(impl), files));
		}
		return new Result(items);
	}

	/**
	 * Get the contract's name of the implementation's type
	 * @param impl portal implementation
	 * @return Java or PHP, null if unknown
	 */
	static String type(PortalImplementationModel impl) {
		if (impl.getType() == null) {
			return null;
		}
		return impl.getType() == PortalImplementationModel.Type.PHP ? "PHP" : "Java";
	}
}
