package com.gentics.contentnode.mcp.tools;

import static com.gentics.contentnode.mcp.McpArgs.booleanArg;
import static com.gentics.contentnode.mcp.McpArgs.intArg;
import static com.gentics.contentnode.mcp.McpArgs.stringArg;
import static com.gentics.contentnode.mcp.McpSchemas.schema;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import com.gentics.contentnode.factory.Session;
import com.gentics.contentnode.mcp.AbstractMcpTool;
import com.gentics.contentnode.mcp.model.ObjectRef;
import com.gentics.contentnode.mcp.util.Args;
import com.gentics.contentnode.mcp.util.Branches;
import com.gentics.contentnode.mcp.util.RestPermissions;
import com.gentics.contentnode.rest.exceptions.EntityNotFoundException;
import com.gentics.contentnode.mcp.tools.UpdatePageTagsTool.TagValues;
import com.gentics.contentnode.rest.model.Page;
import com.gentics.contentnode.rest.model.Property;
import com.gentics.contentnode.rest.model.Tag;
import com.gentics.contentnode.rest.model.Template;
import com.gentics.contentnode.rest.model.TemplateTag;
import com.gentics.contentnode.rest.model.PageVersion;
import com.gentics.contentnode.rest.model.request.LinksType;
import com.gentics.contentnode.rest.model.request.PagePreviewRequest;
import com.gentics.contentnode.rest.model.response.Message;
import com.gentics.contentnode.rest.model.response.FolderLoadResponse;
import com.gentics.contentnode.rest.model.response.PageLoadResponse;
import com.gentics.contentnode.rest.model.response.PagePreviewResponse;
import com.gentics.contentnode.rest.model.response.PageRenderResponse;
import com.gentics.contentnode.rest.model.response.TemplateLoadResponse;
import com.gentics.contentnode.rest.resource.FolderResource;
import com.gentics.contentnode.rest.resource.PageResource;
import com.gentics.contentnode.rest.resource.TemplateResource;
import com.gentics.contentnode.rest.resource.impl.FolderResourceImpl;
import com.gentics.contentnode.rest.resource.impl.PageResourceImpl;
import com.gentics.contentnode.rest.resource.impl.TemplateResourceImpl;

import io.modelcontextprotocol.spec.McpSchema.JsonSchema;
import io.modelcontextprotocol.spec.McpSchema.Tool;

/**
 * Renders a page in view mode, optionally a version of it, and returns a preview URL and optionally the HTML. Delegates
 * to {@link PageResourceImpl#load} (view permission, version lookup) and {@link PageResourceImpl#render} without edit
 * mode, which would lock the page; edit mode is rejected. Instead of a saved page it renders an unsaved one (a template
 * with sample tag values in a folder) through {@link PageResourceImpl#preview}, which saves nothing. The CMS lets pages
 * use only templates of the default branch (also unsaved ones), so a template changed in a branch renders, one created
 * in it is refused until the merge.
 */
public class RenderPreviewTool extends AbstractMcpTool {
	static final String ARG_PAGE_ID = "pageId";

	static final String ARG_NODE_ID = "nodeId";

	static final String ARG_MODE = "mode";

	static final String ARG_VERSION = "version";

	static final String ARG_INCLUDE_HTML = "includeHtml";

	static final String ARG_MAX_CHARS = "maxChars";

	static final String ARG_PAGE = "page";

	/**
	 * Default of {@link #ARG_MAX_CHARS}
	 */
	static final int DEFAULT_MAX_CHARS = 200000;

	/**
	 * Result of the tool. Fields that are not set are omitted on serialization.
	 * @param ref reference to the page
	 * @param previewUrl preview URL, relative to the CMS base URL; opening it needs a CMS session
	 * @param html rendered HTML, if requested
	 * @param truncated whether the HTML was cut at maxChars
	 * @param renderedAt render timestamp
	 * @param messages messages of the CMS
	 */
	@JsonInclude(Include.NON_NULL)
	public record Result(ObjectRef ref, String previewUrl, String html, boolean truncated, int renderedAt,
			List<String> messages, Integer branch, TemplateInfo template) {
	}

	/**
	 * The template a render in a branch used, as the branch holds it
	 * @param id template ID
	 * @param edited last change, Unix seconds
	 */
	public record TemplateInfo(int id, int edited) {
	}

	/**
	 * An unsaved page to render
	 * @param templateId template, may exist only in the branch
	 * @param folderId folder the page would be in
	 * @param language language code, may be null
	 * @param name page name, may be null
	 * @param tags sample values by tag name, empty for the template's defaults
	 */
	record UnsavedPage(int templateId, int folderId, String language, String name, Map<String, TagValues> tags) {
		/**
		 * Validate the page argument
		 * @param argument value of the page argument
		 * @return unsaved page
		 * @throws IllegalArgumentException for a missing or invalid member
		 */
		@SuppressWarnings("unchecked")
		static UnsavedPage of(Object argument) {
			if (!(argument instanceof Map<?, ?> map)) {
				throw new IllegalArgumentException("Argument '%s' must be an object".formatted(ARG_PAGE));
			}
			Map<String, Object> page = (Map<String, Object>) map;
			for (String key : page.keySet()) {
				if (!List.of("templateId", "folderId", "language", "name", "tags").contains(key)) {
					throw new IllegalArgumentException("Argument '%s' has the unknown member '%s'".formatted(ARG_PAGE, key));
				}
			}
			Map<String, TagValues> tags = page.get("tags") == null ? Map.of()
					: UpdatePageTagsTool.Request.tagValues(page.get("tags"), List.of());
			for (Map.Entry<String, TagValues> tag : tags.entrySet()) {
				if (tag.getValue().constructKeyword() != null) {
					throw new IllegalArgumentException(
							"Tag '%s': an unsaved page only fills the template's tags, constructKeyword is not allowed"
									.formatted(tag.getKey()));
				}
			}
			return new UnsavedPage(Args.id(page, "templateId"), Args.id(page, "folderId"),
					stringArg(page, "language", 1, 20), stringArg(page, "name", 1, 255), tags);
		}
	}

	@Override
	public Tool tool() {
		Map<String, Object> properties = new LinkedHashMap<>();
		properties.put(ARG_PAGE_ID, schema("integer", "ID of the page. Exactly one of pageId and page.", "minimum", 1));
		Map<String, Object> pageProperties = new LinkedHashMap<>();
		pageProperties.put("templateId", schema("integer", "Template to render, as the branch holds it. A template created in the branch is refused by the CMS until the merge.",
				"minimum", 1));
		pageProperties.put("folderId", schema("integer", "Folder the page would be in.", "minimum", 1));
		pageProperties.put("language", schema("string", "Language code.", "maxLength", 20));
		pageProperties.put("name", schema("string", null, "maxLength", 255));
		pageProperties.put("tags", schema("object",
				"Sample values for the template's editable tags, keyed by tag name, shaped like update_page_tags' "
						+ "tags without constructKeyword. Tags not given render with the template's values.",
				"maxProperties", UpdatePageTagsTool.MAX_ITEMS, "additionalProperties",
				schema("object", null, "properties", Map.of("properties", schema("object",
						"partKeyword -> value. " + com.gentics.contentnode.mcp.util.PartValues.VALUE_SHAPES,
						"minProperties", 1, "additionalProperties", true)), "required", List.of("properties"),
						"additionalProperties", false)));
		properties.put(ARG_PAGE, schema("object",
				"An unsaved page to render instead of pageId: nothing is saved, the HTML is always returned and there "
						+ "is no preview URL. With branch, the template renders as changed in the branch, with sample content.",
				"properties", pageProperties, "required", List.of("templateId", "folderId"),
				"additionalProperties", false));
		properties.put(ARG_NODE_ID, schema("integer", "Node (channel) to render the page in.", "minimum", 1));
		properties.put(ARG_MODE, schema("string", "Only view is supported; edit would lock the page.", "enum",
				List.of("view", "edit"), "default", "view"));
		properties.put(ARG_VERSION, schema("integer",
				"Version to render: a major version number (2 for version 2.0) or a version timestamp from "
						+ "get_page_versions. Default the current version.",
				"minimum", 1));
		properties.put(ARG_INCLUDE_HTML, schema("boolean", null, "default", false));
		properties.put(ARG_MAX_CHARS, schema("integer", null, "minimum", 1000, "maximum", 500000, "default",
				DEFAULT_MAX_CHARS));

		Map<String, Object> output = new LinkedHashMap<>();
		output.put("ref", ObjectRef.jsonSchema(null));
		output.put("previewUrl", schema("string", "Relative to the CMS base URL, needs a CMS session."));
		output.put("html", schema("string", null));
		output.put("truncated", schema("boolean", "Whether html was cut at maxChars."));
		output.put("renderedAt", schema("integer", "Unix timestamp in seconds."));
		output.put("messages", schema("array", null, "items", schema("string", null)));
		output.put("branch", schema("integer", "With branch: the branch the page was rendered in."));
		output.put("template", schema("object",
				"With branch: the template the render used, as the branch holds it, and when it was last changed "
						+ "(Unix seconds).",
				"properties", Map.of("id", schema("integer", null), "edited", schema("integer", null))));

		properties.put(Branches.ARG_BRANCH, Branches.schemaProperty());

		return Tool.builder().name("render_preview").title("Render page preview")
				.description("Renders a saved page the way the CMS will publish it, and returns a preview URL plus "
						+ "optionally the HTML. Use it to check that content and constructs actually render, and give "
						+ "the URL to the user so they can look at the page. Request html only when you need to "
						+ "inspect the output yourself: rendered HTML is large. Preview covers pages only; there is no "
						+ "template or construct preview. With branch, the page is rendered with the branch's tag types "
						+ "and templates, and the returned preview URL is for the branch (pages themselves are not "
						+ "branched); the answer then names the branch and the template version it rendered with. To "
						+ "render a template with sample content instead of a saved page's, pass an unsaved page instead of "
						+ "pageId; templates created in the branch cannot be rendered before the merge.")
				.inputSchema(JsonSchema.builder().type("object").properties(properties)
						.required(List.of()).additionalProperties(false).build())
				.outputSchema(schema("object", null, "properties", output))
				.build();
	}

	@Override
	protected Object invoke(Map<String, Object> arguments, Optional<Session> session) throws Exception {
		Integer nodeId = intArg(arguments, ARG_NODE_ID, 1, Integer.MAX_VALUE);
		String mode = Optional.ofNullable(stringArg(arguments, ARG_MODE, 1, 8)).orElse("view");
		if (!mode.equals("view")) {
			throw new IllegalArgumentException(
					"Argument '%s' only supports 'view', edit mode would lock the page".formatted(ARG_MODE));
		}
		boolean includeHtml = booleanArg(arguments, ARG_INCLUDE_HTML, false);
		int maxChars = intArg(arguments, ARG_MAX_CHARS, 1000, 500000, DEFAULT_MAX_CHARS);
		if ((arguments.get(ARG_PAGE_ID) == null) == (arguments.get(ARG_PAGE) == null)) {
			throw new IllegalArgumentException("Pass exactly one of '%s' and '%s'".formatted(ARG_PAGE_ID, ARG_PAGE));
		}
		if (arguments.get(ARG_PAGE) != null) {
			if (arguments.get(ARG_VERSION) != null) {
				throw new IllegalArgumentException("An unsaved page has no '%s'".formatted(ARG_VERSION));
			}
			return renderUnsaved(UnsavedPage.of(arguments.get(ARG_PAGE)), nodeId, arguments, maxChars);
		}
		int pageId = Args.id(arguments, ARG_PAGE_ID);
		Integer version = intArg(arguments, ARG_VERSION, 1, Integer.MAX_VALUE);

		PageResource pageResource = RestPermissions.guard(PageResource.class, new PageResourceImpl());
		String id = Integer.toString(pageId);
		PageLoadResponse loaded = pageResource.load(id, false, false, true, false, false, false, false,
				version != null, false, false, nodeId, null);
		requireOk(loaded, "The page %d could not be loaded".formatted(pageId));
		Page page = loaded.getPage();
		Integer versionTimestamp = version != null ? versionTimestamp(page, version) : null;

		PageRenderResponse rendered = pageResource.render(id, nodeId, null, false, null, LinksType.backend, false,
				false, false, versionTimestamp, Branches.param(arguments));
		requireOk(rendered, "The page %d could not be rendered".formatted(pageId));

		Result result = result(page, nodeId, versionTimestamp, Branches.id(arguments),
				includeHtml ? rendered.getContent() : null, maxChars, rendered.getMessages(),
				(int) (System.currentTimeMillis() / 1000));
		if (Branches.id(arguments) == null) {
			return result;
		}
		Template template = template(page.getTemplateId(), nodeId, arguments);
		return new Result(result.ref(), result.previewUrl(), result.html(), result.truncated(), result.renderedAt(),
				result.messages(), Branches.id(arguments), new TemplateInfo(template.getId(), template.getEdate()));
	}

	/**
	 * Render an unsaved page: the folder must be visible, the template is loaded as the branch holds it, and every
	 * editable tag of the template gets the template's values, overlaid with the sample values checked against the
	 * types of their parts
	 * @param unsaved unsaved page
	 * @param nodeId node, may be null
	 * @param arguments arguments, for the branch
	 * @param maxChars maximum length of the HTML
	 * @return result without ref and preview URL
	 * @throws Exception
	 */
	private Result renderUnsaved(UnsavedPage unsaved, Integer nodeId, Map<String, Object> arguments, int maxChars)
			throws Exception {
		FolderResource folderResource = RestPermissions.guard(FolderResource.class, new FolderResourceImpl());
		FolderLoadResponse folder = folderResource.load(Integer.toString(unsaved.folderId()), false, false, false,
				nodeId, null);
		requireOk(folder, "The folder %d could not be loaded".formatted(unsaved.folderId()));
		Template template = template(unsaved.templateId(), nodeId, arguments);
		if (Branches.id(arguments) != null && !inDefaultBranch(unsaved.templateId(), nodeId)) {
			// the CMS refuses it (PageFactory.setTemplateId): pages only use templates of the default branch
			throw new IllegalArgumentException(("Template %d was created in the branch. The CMS cannot render a page, not "
					+ "even an unsaved one, with a template that exists only in the branch; it shows on pages after the "
					+ "merge.").formatted(unsaved.templateId()));
		}

		Page page = new Page();
		page.setTemplateId(unsaved.templateId());
		page.setFolderId(unsaved.folderId());
		page.setLanguage(unsaved.language());
		page.setName(Optional.ofNullable(unsaved.name()).orElse("Preview"));
		page.setTags(pageTags(template, unsaved.tags()));
		PagePreviewRequest request = new PagePreviewRequest(page);
		request.setNodeId(nodeId);

		PageResource pageResource = RestPermissions.guard(PageResource.class, new PageResourceImpl());
		PagePreviewResponse rendered = pageResource.preview(request, Branches.param(arguments));
		requireOk(rendered, "The unsaved page with template %d could not be rendered".formatted(template.getId()));

		String html = Optional.ofNullable(rendered.getPreview()).orElse("");
		boolean truncated = html.length() > maxChars;
		List<String> texts = new ArrayList<>();
		if (rendered.getMessages() != null) {
			for (Message message : rendered.getMessages()) {
				if (message.getMessage() != null) {
					texts.add(message.getMessage());
				}
			}
		}
		Integer branch = Branches.id(arguments);
		return new Result(null, null, truncated ? html.substring(0, maxChars) : html, truncated,
				(int) (System.currentTimeMillis() / 1000), texts, branch,
				branch != null ? new TemplateInfo(template.getId(), template.getEdate()) : null);
	}

	/**
	 * Whether the template exists in the default branch (a template created in a branch does not)
	 * @param templateId template ID
	 * @param nodeId node, may be null
	 * @return true if it exists there
	 * @throws Exception
	 */
	private static boolean inDefaultBranch(int templateId, Integer nodeId) throws Exception {
		TemplateResource templateResource = RestPermissions.guard(TemplateResource.class, new TemplateResourceImpl());
		try {
			return templateResource.load(Integer.toString(templateId), nodeId, null).getTemplate() != null;
		} catch (EntityNotFoundException e) {
			return false;
		}
	}

	/**
	 * Load a template with its tags, as the branch of the arguments holds it
	 * @param templateId template ID
	 * @param nodeId node, may be null
	 * @param arguments arguments, for the branch
	 * @return template
	 * @throws Exception
	 */
	private Template template(int templateId, Integer nodeId, Map<String, Object> arguments) throws Exception {
		TemplateResource templateResource = RestPermissions.guard(TemplateResource.class, new TemplateResourceImpl());
		TemplateLoadResponse loaded = templateResource.load(Integer.toString(templateId), nodeId,
				Branches.param(arguments));
		requireOk(loaded, "The template %d could not be loaded".formatted(templateId));
		return loaded.getTemplate();
	}

	/**
	 * The content tags of an unsaved page: one per editable template tag with the template's values, overlaid with
	 * the sample values
	 * @param template template with its tags
	 * @param samples sample values by tag name
	 * @return REST tags by name
	 * @throws Exception
	 * @throws IllegalArgumentException for a tag the template does not make editable, an unknown part or a value
	 *         that does not fit its part
	 */
	static Map<String, Tag> pageTags(Template template, Map<String, TagValues> samples) throws Exception {
		Map<String, Tag> editable = new LinkedHashMap<>();
		Map<String, TemplateTag> templateTags = template.getTemplateTags() != null ? template.getTemplateTags()
				: Map.of();
		for (TemplateTag templateTag : templateTags.values()) {
			if (Boolean.TRUE.equals(templateTag.getEditableInPage())) {
				editable.put(templateTag.getName(), templateTag);
			}
		}
		for (String name : samples.keySet()) {
			if (!editable.containsKey(name)) {
				throw new IllegalArgumentException("The template %d has no tag '%s' editable in pages, it has: %s"
						.formatted(template.getId(), name, String.join(", ", editable.keySet())));
			}
		}
		Map<String, Tag> written = samples.isEmpty() ? Map.of()
				: UpdatePageTagsTool.restTags(editable, new UpdatePageTagsTool.Request(0, samples, false, List.of(),
						false), keyword -> {
							throw new IllegalStateException("no tag is created");
						});

		Map<String, Tag> tags = new LinkedHashMap<>();
		for (Tag templateTag : editable.values()) {
			Tag tag = new Tag();
			tag.setName(templateTag.getName());
			tag.setConstructId(templateTag.getConstructId());
			tag.setActive(true);
			Map<String, Property> properties = new LinkedHashMap<>(
					templateTag.getProperties() != null ? templateTag.getProperties() : Map.of());
			if (written.containsKey(templateTag.getName())) {
				properties.putAll(written.get(templateTag.getName()).getProperties());
			}
			tag.setProperties(properties);
			tags.put(tag.getName(), tag);
		}
		return tags;
	}

	/**
	 * Get the timestamp of a page version, given as major version number or as version timestamp
	 * @param page page loaded with its versions
	 * @param version major version number or version timestamp
	 * @return version timestamp
	 * @throws EntityNotFoundException if the page has no such version
	 */
	static int versionTimestamp(Page page, int version) throws EntityNotFoundException {
		List<PageVersion> versions = page.getVersions() != null ? page.getVersions() : List.of();
		for (PageVersion candidate : versions) {
			if (candidate.getTimestamp() == version) {
				return version;
			}
		}
		for (PageVersion candidate : versions) {
			if (Objects.equals(candidate.getNumber(), version + ".0")) {
				return candidate.getTimestamp();
			}
		}
		throw new EntityNotFoundException("Page %d has no version %d".formatted(page.getId(), version));
	}

	/**
	 * Build the result
	 * @param page REST page
	 * @param nodeId node ID, may be null
	 * @param versionTimestamp rendered version, null for the current one
	 * @param html rendered HTML, null if not requested
	 * @param maxChars maximum length of the HTML
	 * @param messages CMS messages, may be null
	 * @param renderedAt render timestamp
	 * @return result
	 */
	static Result result(Page page, Integer nodeId, Integer versionTimestamp, String html, int maxChars,
			List<Message> messages, int renderedAt) {
		return result(page, nodeId, versionTimestamp, null, html, maxChars, messages, renderedAt);
	}

	/**
	 * Build the result for a page rendered in a branch: the preview URL renders it in the same branch
	 * @param page REST page
	 * @param nodeId node ID, may be null
	 * @param versionTimestamp rendered version, null for the current one
	 * @param branchId branch ID, null for the default branch
	 * @param html rendered HTML, null if not requested
	 * @param maxChars maximum length of the HTML
	 * @param messages CMS messages, may be null
	 * @param renderedAt render timestamp
	 * @return result
	 */
	static Result result(Page page, Integer nodeId, Integer versionTimestamp, Integer branchId, String html, int maxChars,
			List<Message> messages, int renderedAt) {
		StringBuilder url = new StringBuilder("/rest/page/render/content/").append(page.getId());
		String separator = "?";
		if (nodeId != null) {
			url.append(separator).append("nodeId=").append(nodeId);
			separator = "&";
		}
		if (versionTimestamp != null) {
			url.append(separator).append("version=").append(versionTimestamp);
			separator = "&";
		}
		if (branchId != null) {
			url.append(separator).append("branch=").append(branchId);
		}
		boolean truncated = html != null && html.length() > maxChars;
		List<String> texts = new ArrayList<>();
		if (messages != null) {
			for (Message message : messages) {
				if (message.getMessage() != null) {
					texts.add(message.getMessage());
				}
			}
		}
		ObjectRef ref = nodeId != null ? ObjectRef.forPage(page, nodeId) : ObjectRef.forPage(page);
		return new Result(ref, url.toString(), truncated ? html.substring(0, maxChars) : html, truncated, renderedAt,
				texts, null, null);
	}
}
