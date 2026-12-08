package com.gentics.contentnode.mcp.tools;

import static com.gentics.contentnode.mcp.McpArgs.intArg;
import static com.gentics.contentnode.mcp.McpArgs.stringArg;
import static com.gentics.contentnode.mcp.McpSchemas.schema;

import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import com.gentics.contentnode.etc.ContentNodeHelper;
import com.gentics.contentnode.factory.Session;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.mcp.AbstractMcpTool;
import com.gentics.contentnode.mcp.model.ObjectRef;
import com.gentics.contentnode.mcp.util.Args;
import com.gentics.contentnode.mcp.util.Branches;
import com.gentics.contentnode.mcp.util.RestPermissions;
import com.gentics.contentnode.mcp.util.Templates;
import com.gentics.contentnode.mcp.util.Writes;
import com.gentics.contentnode.rest.model.MarkupLanguage;
import com.gentics.contentnode.rest.model.Template;
import com.gentics.contentnode.rest.model.request.TemplateCreateRequest;
import com.gentics.contentnode.rest.model.response.TemplateLoadResponse;
import com.gentics.contentnode.rest.resource.TemplateResource;
import com.gentics.contentnode.rest.resource.impl.TemplateResourceImpl;

import io.modelcontextprotocol.spec.McpSchema.JsonSchema;
import io.modelcontextprotocol.spec.McpSchema.Tool;

/**
 * Creates a master template from raw markup and links it to folders, in the default branch or in the branch of the
 * argument. Delegates to {@link TemplateResourceImpl#create}, which checks the permission to create templates in each
 * folder and, in a branch, the permission to update the branch.
 */
public class CreateTemplateTool extends AbstractMcpTool {
	static final String NAME = "create_template";

	static final String ARG_NODE_ID = "nodeId";

	static final String ARG_FOLDER_IDS = "folderIds";

	static final String ARG_NAME = "name";

	static final String ARG_DESCRIPTION = "description";

	static final String ARG_MARKUP_LANGUAGE_ID = "markupLanguageId";

	static final String ARG_SOURCE = "source";

	/**
	 * The created template
	 * @param ref reference to the template
	 */
	public record TemplateInfo(ObjectRef ref) {
	}

	/**
	 * Result of the tool
	 * @param template created template
	 * @param created always true
	 */
	public record Result(TemplateInfo template, boolean created) {
	}

	@Override
	public Tool tool() {
		Map<String, Object> properties = new LinkedHashMap<>();
		properties.put(ARG_NODE_ID, schema("integer", "Node of the folders.", "minimum", 1));
		properties.put(ARG_FOLDER_IDS, schema("array", "Folders to link the template to.", "minItems", 1, "maxItems", 50,
				"uniqueItems", true, "items", schema("integer", null, "minimum", 1)));
		properties.put(ARG_NAME, schema("string", "Template name.", "minLength", 1, "maxLength", 255));
		properties.put(ARG_DESCRIPTION, schema("string", "Template description.", "maxLength", 4000));
		properties.put(ARG_MARKUP_LANGUAGE_ID, schema("integer", "Markup language of the template.", "minimum", 1));
		properties.put(ARG_SOURCE, schema("string", "Raw template markup with <node keyword> tag references.", "minLength",
				1, "maxLength", 500000));
		properties.put(Templates.ARG_TEMPLATE_TAGS, Templates.templateTagsSchema());
		properties.put(Writes.ARG_IDEMPOTENCY_KEY, schema("string",
				"Optional client-supplied key for correlating retries. Logged only, calls are not de-duplicated.",
				"maxLength", Writes.MAX_IDEMPOTENCY_KEY_LENGTH));
		properties.put(Branches.ARG_BRANCH, Branches.schemaProperty());

		Map<String, Object> template = schema("object", null, "properties", Map.of("ref", ObjectRef.jsonSchema(null)),
				"required", List.of("ref"));
		return Tool.builder().name(NAME).title("Create template")
				.description("Creates a page template from raw markup in a branch and links it to folders. Only master "
						+ "templates. A template created in a branch exists only there; pages cannot use it before the "
						+ "branch is merged, and its folder links take effect with the merge.")
				.inputSchema(JsonSchema.builder().type("object").properties(properties)
						.required(List.of(ARG_NODE_ID, ARG_FOLDER_IDS, ARG_NAME, ARG_SOURCE)).additionalProperties(false)
						.build())
				.outputSchema(schema("object", null, "properties", Map.of("template", template, "created",
						schema("boolean", null)), "required", List.of("template")))
				.build();
	}

	@Override
	protected Object invoke(Map<String, Object> arguments, Optional<Session> session) throws Exception {
		int nodeId = Args.id(arguments, ARG_NODE_ID);
		List<Integer> folderIds = CreateConstructTool.required(ARG_FOLDER_IDS, Args.distinctIntList(arguments,
				ARG_FOLDER_IDS, 50));
		String name = stringArg(arguments, ARG_NAME, 1, 255);
		String source = stringArg(arguments, ARG_SOURCE, 1, 500000);
		if (name == null || source == null) {
			throw new IllegalArgumentException("Arguments '%s' and '%s' are required".formatted(ARG_NAME, ARG_SOURCE));
		}
		Integer markupLanguageId = intArg(arguments, ARG_MARKUP_LANGUAGE_ID, 1, Integer.MAX_VALUE);
		Writes.logIdempotencyKey(NAME, folderIds.get(0), arguments);

		try (Trx trx = ContentNodeHelper.trx()) {
			for (int folderId : folderIds) {
				Writes.folderInNode(folderId, nodeId);
			}
			trx.success();
		}

		Template model = new Template();
		model.setName(name);
		model.setDescription(stringArg(arguments, ARG_DESCRIPTION, 0, 4000));
		model.setSource(source);
		model.setFolderId(folderIds.get(0));
		if (markupLanguageId != null) {
			model.setMarkupLanguage(new MarkupLanguage().setId(markupLanguageId));
		}
		Map<String, com.gentics.contentnode.rest.model.TemplateTag> tags = Templates.templateTags(arguments,
				Branches.id(arguments));
		if (tags != null) {
			model.setTemplateTags(tags);
		}
		Set<String> folders = new LinkedHashSet<>();
		folderIds.forEach(folderId -> folders.add(Integer.toString(folderId)));

		TemplateResource resource = RestPermissions.guard(TemplateResource.class, new TemplateResourceImpl());
		TemplateLoadResponse response = resource.create(new TemplateCreateRequest().setFolderIds(folders).setTemplate(model),
				Branches.param(arguments));
		requireOk(response, "The template '%s' was not created".formatted(name));
		return new Result(new TemplateInfo(ObjectRef.forTemplate(response.getTemplate(), nodeId)), true);
	}
}
