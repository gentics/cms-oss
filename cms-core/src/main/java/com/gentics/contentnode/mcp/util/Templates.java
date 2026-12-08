package com.gentics.contentnode.mcp.util;

import static com.gentics.contentnode.mcp.McpArgs.booleanArg;
import static com.gentics.contentnode.mcp.McpArgs.stringArg;
import static com.gentics.contentnode.mcp.McpSchemas.schema;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.gentics.contentnode.etc.ContentNodeHelper;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.mcp.model.ObjectRef;
import com.gentics.contentnode.rest.model.Folder;
import com.gentics.contentnode.rest.model.TemplateTag;
import com.gentics.contentnode.rest.resource.TemplateResource;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;
import com.gentics.contentnode.rest.resource.parameter.FilterParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PagingParameterBean;
import com.gentics.contentnode.rest.resource.parameter.SortParameterBean;

/**
 * Shared parts of the template write tools: the {@code templateTags} argument and the folder links of a template
 */
public final class Templates {
	/**
	 * Name of the argument holding the template tags
	 */
	public static final String ARG_TEMPLATE_TAGS = "templateTags";

	/**
	 * Maximum number of template tags in one call
	 */
	public static final int MAX_TEMPLATE_TAGS = 100;

	/**
	 * Private constructor
	 */
	private Templates() {
	}

	/**
	 * Schema of the {@code templateTags} argument
	 * @return schema
	 */
	public static Map<String, Object> templateTagsSchema() {
		Map<String, Object> tag = new LinkedHashMap<>();
		tag.put("name", schema("string", "Tag name, as referenced by <node name> in the source.", "maxLength", 100));
		tag.put("constructKeyword", schema("string", "Keyword of the construct of the tag.", "maxLength", 100));
		tag.put("editableInPage", schema("boolean", "Whether pages may fill the tag."));
		tag.put("mandatory", schema("boolean", "Whether pages must fill the tag."));
		return schema("array", "Template tags, by name.", "maxItems", MAX_TEMPLATE_TAGS, "items", schema("object", null,
				"properties", tag, "required", List.of("name", "constructKeyword"), "additionalProperties", false));
	}

	/**
	 * Get the template tags of the argument as REST models, with the constructs resolved by keyword in the view of the
	 * branch
	 * @param arguments tool arguments
	 * @param branchId branch ID, null for the default branch
	 * @return template tags by name, null if the argument is not given
	 * @throws Exception if a construct does not exist
	 */
	@SuppressWarnings("unchecked")
	public static Map<String, TemplateTag> templateTags(Map<String, Object> arguments, Integer branchId) throws Exception {
		Object value = arguments.get(ARG_TEMPLATE_TAGS);
		if (value == null) {
			return null;
		}
		if (!(value instanceof List<?> list) || list.size() > MAX_TEMPLATE_TAGS) {
			throw new IllegalArgumentException("Argument '%s' must be an array of at most %d tags".formatted(ARG_TEMPLATE_TAGS,
					MAX_TEMPLATE_TAGS));
		}
		Map<String, TemplateTag> tags = new LinkedHashMap<>();
		try (Trx trx = ContentNodeHelper.trx()) {
			for (Object item : list) {
				if (!(item instanceof Map<?, ?>)) {
					throw new IllegalArgumentException("Each of '%s' must be an object".formatted(ARG_TEMPLATE_TAGS));
				}
				Map<String, Object> spec = (Map<String, Object>) item;
				String name = McpArgsRequired.string(spec, "name", 100);
				String keyword = McpArgsRequired.string(spec, "constructKeyword", 100);
				Integer constructId = Constructs.idByKeyword(keyword, branchId);
				if (constructId == null) {
					throw Constructs.notFound(keyword);
				}
				TemplateTag tag = new TemplateTag();
				tag.setName(name);
				tag.setConstructId(constructId);
				tag.setActive(true);
				tag.setEditableInPage(booleanArg(spec, "editableInPage", true));
				tag.setMandatory(booleanArg(spec, "mandatory", false));
				tags.put(name, tag);
			}
			trx.success();
		}
		return tags;
	}

	/**
	 * Get the folders a template is linked to, in the view of the branch
	 * @param resource template resource
	 * @param templateId template ID
	 * @param branch branch parameter
	 * @return folder references
	 * @throws Exception
	 */
	public static List<ObjectRef> folderRefs(TemplateResource resource, int templateId, BranchParameterBean branch)
			throws Exception {
		List<Folder> folders = ListResponses.items(resource.folders(Integer.toString(templateId), new SortParameterBean(),
				new FilterParameterBean(), new PagingParameterBean(), branch));
		return new ArrayList<>(folders.stream().map(ObjectRef::forFolder).toList());
	}

	/**
	 * Required string members of nested argument objects
	 */
	private static final class McpArgsRequired {
		/**
		 * Get a required, non-blank string member
		 * @param spec object
		 * @param name member name
		 * @param maxLength maximum length
		 * @return value
		 */
		static String string(Map<String, Object> spec, String name, int maxLength) {
			String value = stringArg(spec, name, 1, maxLength);
			if (value == null || value.isBlank()) {
				throw new IllegalArgumentException("Each template tag needs '%s'".formatted(name));
			}
			return value;
		}
	}
}
