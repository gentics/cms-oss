package com.gentics.contentnode.mcp.tools;

import static com.gentics.contentnode.mcp.McpArgs.booleanArg;
import static com.gentics.contentnode.mcp.McpArgs.intArg;
import static com.gentics.contentnode.mcp.McpArgs.stringArg;
import static com.gentics.contentnode.mcp.McpSchemas.schema;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import com.gentics.contentnode.factory.Session;
import com.gentics.contentnode.mcp.AbstractMcpTool;
import com.gentics.contentnode.mcp.model.ObjectRef;
import com.gentics.contentnode.mcp.util.Args;
import com.gentics.contentnode.mcp.util.Branches;
import com.gentics.contentnode.mcp.util.RestPermissions;
import com.gentics.contentnode.mcp.util.Templates;
import com.gentics.contentnode.mcp.util.Writes;
import com.gentics.contentnode.rest.model.request.MultiLinkRequest;
import com.gentics.contentnode.rest.model.response.TemplateLoadResponse;
import com.gentics.contentnode.rest.resource.TemplateResource;
import com.gentics.contentnode.rest.resource.impl.TemplateResourceImpl;

import io.modelcontextprotocol.spec.McpSchema.JsonSchema;
import io.modelcontextprotocol.spec.McpSchema.Tool;

/**
 * Links templates to folders or removes the links, in the default branch or in the branch of the argument. In a branch,
 * the CMS changes folder links only for templates created in the branch (400 otherwise). Delegates to
 * {@link TemplateResourceImpl#link(MultiLinkRequest, com.gentics.contentnode.rest.resource.parameter.BranchParameterBean)}
 * and {@code unlink}, which check the permissions on the templates and folders.
 */
public class LinkTemplateToFoldersTool extends AbstractMcpTool {
	static final String NAME = "link_template_to_folders";

	static final String ARG_TEMPLATE_IDS = "templateIds";

	static final String ARG_FOLDER_IDS = "folderIds";

	static final String ARG_NODE_ID = "nodeId";

	static final String ARG_RECURSIVE = "recursive";

	static final String ARG_MODE = "mode";

	static final List<String> MODES = List.of("add", "remove");

	/**
	 * Folder links of a template after the change
	 * @param templateRef template
	 * @param folderRefs folders it is linked to
	 */
	public record Link(ObjectRef templateRef, List<ObjectRef> folderRefs) {
	}

	/**
	 * Result of the tool
	 * @param links links per template
	 */
	public record Result(List<Link> links) {
	}

	@Override
	public Tool tool() {
		Map<String, Object> properties = new LinkedHashMap<>();
		properties.put(ARG_TEMPLATE_IDS, schema("array", "Templates to link.", "minItems", 1, "maxItems", 50,
				"uniqueItems", true, "items", schema("integer", null, "minimum", 1)));
		properties.put(ARG_FOLDER_IDS, schema("array", "Folders to link them to or unlink them from.", "minItems", 1,
				"maxItems", 100, "uniqueItems", true, "items", schema("integer", null, "minimum", 1)));
		properties.put(ARG_NODE_ID, schema("integer", "Node of the folders.", "minimum", 1));
		properties.put(ARG_RECURSIVE, schema("boolean", "Also the subfolders.", "default", false));
		properties.put(ARG_MODE, schema("string", "add links, remove unlinks.", "enum", MODES, "default", "add"));
		properties.put(Writes.ARG_IDEMPOTENCY_KEY, schema("string",
				"Optional client-supplied key for correlating retries. Logged only, calls are not de-duplicated.",
				"maxLength", Writes.MAX_IDEMPOTENCY_KEY_LENGTH));
		properties.put(Branches.ARG_BRANCH, Branches.schemaProperty());

		Map<String, Object> link = new LinkedHashMap<>();
		link.put("templateRef", ObjectRef.jsonSchema(null));
		link.put("folderRefs", schema("array", null, "items", ObjectRef.jsonSchema(null)));
		return Tool.builder().name(NAME).title("Link template to folders")
				.description("Links a template created in the branch to folders; the links take effect with the merge. "
						+ "A template of the default branch cannot be linked in a branch (400).")
				.inputSchema(JsonSchema.builder().type("object").properties(properties)
						.required(List.of(ARG_TEMPLATE_IDS, ARG_FOLDER_IDS)).additionalProperties(false).build())
				.outputSchema(schema("object", null, "properties", Map.of("links", schema("array", null, "items",
						schema("object", null, "properties", link))), "required", List.of("links")))
				.build();
	}

	@Override
	protected Object invoke(Map<String, Object> arguments, Optional<Session> session) throws Exception {
		List<Integer> templateIds = CreateConstructTool.required(ARG_TEMPLATE_IDS, Args.distinctIntList(arguments,
				ARG_TEMPLATE_IDS, 50));
		List<Integer> folderIds = CreateConstructTool.required(ARG_FOLDER_IDS, Args.distinctIntList(arguments,
				ARG_FOLDER_IDS, 100));
		Integer nodeId = intArg(arguments, ARG_NODE_ID, 1, Integer.MAX_VALUE);
		String mode = Optional.ofNullable(stringArg(arguments, ARG_MODE, 1, 10)).orElse("add");
		if (!MODES.contains(mode)) {
			throw new IllegalArgumentException("Argument '%s' must be one of %s".formatted(ARG_MODE, MODES));
		}
		Writes.logIdempotencyKey(NAME, templateIds.get(0), arguments);

		MultiLinkRequest request = new MultiLinkRequest();
		request.setTemplateIds(strings(templateIds));
		request.setFolderIds(strings(folderIds));
		request.setNodeId(nodeId);
		request.setRecursive(booleanArg(arguments, ARG_RECURSIVE, false));

		TemplateResource resource = RestPermissions.guard(TemplateResource.class, new TemplateResourceImpl());
		if (mode.equals("add")) {
			requireOk(resource.link(request, Branches.param(arguments)), "The templates were not linked");
		} else {
			requireOk(resource.unlink(request, Branches.param(arguments)), "The templates were not unlinked");
		}

		List<Link> links = new ArrayList<>();
		for (int templateId : templateIds) {
			TemplateLoadResponse loaded = resource.get(Integer.toString(templateId), nodeId, false, false,
					Branches.param(arguments));
			requireOk(loaded, "Template %d could not be loaded".formatted(templateId));
			links.add(new Link(ObjectRef.forTemplate(loaded.getTemplate(), nodeId),
					Templates.folderRefs(resource, templateId, Branches.param(arguments))));
		}
		return new Result(links);
	}

	/**
	 * Convert IDs to the strings the REST requests take
	 * @param ids IDs
	 * @return strings
	 */
	private static Set<String> strings(List<Integer> ids) {
		Set<String> strings = new LinkedHashSet<>();
		ids.forEach(id -> strings.add(Integer.toString(id)));
		return strings;
	}
}
