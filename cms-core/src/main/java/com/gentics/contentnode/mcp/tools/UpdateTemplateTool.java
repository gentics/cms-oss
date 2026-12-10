package com.gentics.contentnode.mcp.tools;

import static com.gentics.contentnode.mcp.McpArgs.booleanArg;
import static com.gentics.contentnode.mcp.McpArgs.intArg;
import static com.gentics.contentnode.mcp.McpArgs.stringArg;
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
import com.gentics.contentnode.mcp.model.ObjectRef;
import com.gentics.contentnode.mcp.util.Args;
import com.gentics.contentnode.mcp.util.Branches;
import com.gentics.contentnode.mcp.util.RestPermissions;
import com.gentics.contentnode.mcp.util.Templates;
import com.gentics.contentnode.mcp.util.Writes;
import com.gentics.contentnode.rest.model.Template;
import com.gentics.contentnode.rest.model.TemplateTag;
import com.gentics.contentnode.rest.model.request.TemplateSaveRequest;
import com.gentics.contentnode.rest.model.response.TemplateLoadResponse;
import com.gentics.contentnode.rest.resource.TemplateResource;
import com.gentics.contentnode.rest.resource.impl.TemplateResourceImpl;

import io.modelcontextprotocol.spec.McpSchema.JsonSchema;
import io.modelcontextprotocol.spec.McpSchema.Tool;

/**
 * Changes a template's name, description, source or template tags, in the default branch or in the branch of the
 * argument (where the CMS copies a template of the default branch on its first change). Delegates to
 * {@link TemplateResourceImpl#update}, which checks the edit permission on the template and, in a branch, the permission
 * to update the branch.
 */
public class UpdateTemplateTool extends AbstractMcpTool {
	static final String NAME = "update_template";

	static final String ARG_ID = "id";

	static final String ARG_NODE_ID = "nodeId";

	static final String ARG_NAME = "name";

	static final String ARG_DESCRIPTION = "description";

	static final String ARG_SOURCE = "source";

	static final String ARG_SYNC_PAGES = "syncPages";

	static final String ARG_DELETE_TAGS = "deleteTags";

	/**
	 * The changed template
	 * @param ref reference to the template
	 */
	public record TemplateInfo(ObjectRef ref) {
	}

	/**
	 * Result of the tool
	 * @param template changed template
	 * @param changedFields the arguments that changed it
	 * @param outOfSyncPages not computed, so omitted
	 */
	@JsonInclude(Include.NON_NULL)
	public record Result(TemplateInfo template, List<String> changedFields, List<ObjectRef> outOfSyncPages) {
	}

	@Override
	public Tool tool() {
		Map<String, Object> properties = new LinkedHashMap<>();
		properties.put(ARG_ID, schema("integer", "ID of the template.", "minimum", 1));
		properties.put(ARG_NODE_ID, schema("integer", "Node (channel) of the template.", "minimum", 1));
		properties.put(ARG_NAME, schema("string", "New name.", "maxLength", 255));
		properties.put(ARG_DESCRIPTION, schema("string", "New description.", "maxLength", 4000));
		properties.put(ARG_SOURCE, schema("string", "New raw markup with <node keyword> tag references.", "maxLength",
				500000));
		properties.put(Templates.ARG_TEMPLATE_TAGS, Templates.templateTagsSchema());
		properties.put(ARG_SYNC_PAGES, schema("boolean", "Also change the tags of the pages using the template.",
				"default", false));
		properties.put(ARG_DELETE_TAGS, schema("array", "Names of template tags to delete.", "maxItems", 50, "items",
				schema("string", null, "maxLength", 100)));
		properties.put(Writes.ARG_IDEMPOTENCY_KEY, schema("string",
				"Optional client-supplied key for correlating retries. Logged only, calls are not de-duplicated.",
				"maxLength", Writes.MAX_IDEMPOTENCY_KEY_LENGTH));
		properties.put(Branches.ARG_BRANCH, Branches.schemaProperty());

		Map<String, Object> output = new LinkedHashMap<>();
		output.put("template", schema("object", null, "properties", Map.of("ref", ObjectRef.jsonSchema(null)), "required",
				List.of("ref")));
		output.put("changedFields", schema("array", null, "items", schema("string", null)));
		output.put("outOfSyncPages", schema("array", null, "items", ObjectRef.jsonSchema(null)));
		return Tool.builder().name(NAME).title("Update template")
				.description("Changes a template's source or template tags in a branch; the CMS copies a template of the "
						+ "default branch into the branch on its first change. Only master templates. Folder links of a "
						+ "template not created in the branch cannot change (400).")
				.inputSchema(JsonSchema.builder().type("object").properties(properties).required(List.of(ARG_ID))
						.additionalProperties(false).build())
				.outputSchema(schema("object", null, "properties", output, "required", List.of("template")))
				.build();
	}

	@Override
	protected Object invoke(Map<String, Object> arguments, Optional<Session> session) throws Exception {
		int id = Args.id(arguments, ARG_ID);
		Integer nodeId = intArg(arguments, ARG_NODE_ID, 1, Integer.MAX_VALUE);
		Writes.logIdempotencyKey(NAME, id, arguments);

		List<String> changed = new ArrayList<>();
		Template model = new Template();
		String name = stringArg(arguments, ARG_NAME, 1, 255);
		if (name != null) {
			model.setName(name);
			changed.add(ARG_NAME);
		}
		String description = stringArg(arguments, ARG_DESCRIPTION, 0, 4000);
		if (description != null) {
			model.setDescription(description);
			changed.add(ARG_DESCRIPTION);
		}
		String source = stringArg(arguments, ARG_SOURCE, 1, 500000);
		if (source != null) {
			model.setSource(source);
			changed.add(ARG_SOURCE);
		}
		Map<String, TemplateTag> tags = Templates.templateTags(arguments, Branches.id(arguments));
		if (tags != null) {
			model.setTemplateTags(tags);
			changed.add(Templates.ARG_TEMPLATE_TAGS);
		}
		TemplateSaveRequest request = new TemplateSaveRequest(model);
		request.setSyncPages(booleanArg(arguments, ARG_SYNC_PAGES, false));
		List<String> deleteTags = Args.stringList(arguments, ARG_DELETE_TAGS, 50, 100);
		if (deleteTags != null && !deleteTags.isEmpty()) {
			request.setDelete(deleteTags);
			changed.add(ARG_DELETE_TAGS);
		}

		TemplateResource resource = RestPermissions.guard(TemplateResource.class, new TemplateResourceImpl());
		requireOk(resource.update(Integer.toString(id), request, Branches.param(arguments)),
				"Template %d was not updated".formatted(id));
		TemplateLoadResponse reloaded = resource.get(Integer.toString(id), nodeId, false, false, Branches.param(arguments));
		requireOk(reloaded, "Template %d could not be loaded".formatted(id));
		return new Result(new TemplateInfo(ObjectRef.forTemplate(reloaded.getTemplate(), nodeId)), changed, null);
	}
}
