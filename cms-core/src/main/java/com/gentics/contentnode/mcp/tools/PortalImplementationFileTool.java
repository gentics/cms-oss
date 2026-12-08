package com.gentics.contentnode.mcp.tools;

import static com.gentics.contentnode.mcp.McpArgs.stringArg;
import static com.gentics.contentnode.mcp.McpSchemas.schema;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.net.URLConnection;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import jakarta.ws.rs.core.Response;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import com.gentics.contentnode.factory.Session;
import com.gentics.contentnode.mcp.AbstractMcpTool;
import com.gentics.contentnode.mcp.util.Args;
import com.gentics.contentnode.mcp.util.Branches;
import com.gentics.contentnode.mcp.util.RestPermissions;
import com.gentics.contentnode.rest.exceptions.EntityNotFoundException;
import com.gentics.contentnode.rest.resource.PortalImplementationResource;
import com.gentics.contentnode.rest.resource.impl.PortalImplementationResourceImpl;

import io.modelcontextprotocol.spec.McpSchema.JsonSchema;
import io.modelcontextprotocol.spec.McpSchema.Tool;

/**
 * Reads, writes or deletes one file of a portal implementation, in the default branch or in the branch of the argument,
 * as the tools {@code read_portal_implementation_file}, {@code write_portal_implementation_file} and
 * {@code delete_portal_implementation_file}. Delegates to the content and file endpoints of
 * {@link PortalImplementationResourceImpl}, which check the permissions (and, in a branch, copy the implementation into
 * the branch on its first change).
 */
public class PortalImplementationFileTool extends AbstractMcpTool {
	/**
	 * The operations
	 */
	public enum Operation {
		READ("read_portal_implementation_file", "Read portal implementation file",
				"Reads one file of a portal implementation, in a branch when given."),
		WRITE("write_portal_implementation_file", "Write portal implementation file",
				"Writes one file of a portal implementation (a Handlebars template, a GraphQL query, a translation or a "
						+ "static file), in a branch when given. Give exactly one of text and base64."),
		DELETE("delete_portal_implementation_file", "Delete portal implementation file",
				"Deletes one file of a portal implementation in a branch, for a block a later save no longer has.");

		final String toolName;

		final String title;

		final String description;

		Operation(String toolName, String title, String description) {
			this.toolName = toolName;
			this.title = title;
			this.description = description;
		}
	}

	static final String ARG_IMPLEMENTATION_ID = "implementationId";

	static final String ARG_PATH = "path";

	static final String ARG_TEXT = "text";

	static final String ARG_BASE64 = "base64";

	/**
	 * The operation of this instance
	 */
	private final Operation operation;

	/**
	 * Result of reading a file
	 * @param path path
	 * @param contentType media type
	 * @param text contents, when they are UTF-8 text
	 * @param base64 contents otherwise
	 */
	@JsonInclude(Include.NON_NULL)
	public record Read(String path, String contentType, String text, String base64) {
	}

	/**
	 * Result of writing a file
	 * @param path path
	 * @param written true
	 */
	public record Written(String path, boolean written) {
	}

	/**
	 * Result of deleting a file
	 * @param deleted false if the file did not exist
	 */
	public record Deleted(boolean deleted) {
	}

	/**
	 * Create the tool
	 * @param operation operation
	 */
	public PortalImplementationFileTool(Operation operation) {
		this.operation = operation;
	}

	@Override
	public Tool tool() {
		Map<String, Object> properties = new LinkedHashMap<>();
		properties.put(ARG_IMPLEMENTATION_ID, schema("integer", "ID of the portal implementation.", "minimum", 1));
		properties.put(ARG_PATH, schema("string", "Path of the file in the implementation.", "minLength", 1, "maxLength",
				512));
		if (operation == Operation.WRITE) {
			properties.put(ARG_TEXT, schema("string", "Contents as UTF-8 text."));
			properties.put(ARG_BASE64, schema("string", "Contents as base64, for binary files."));
		}
		properties.put(Branches.ARG_BRANCH, Branches.schemaProperty());

		Map<String, Object> output = new LinkedHashMap<>();
		List<String> required;
		switch (operation) {
		case READ -> {
			output.put("path", schema("string", null));
			output.put("contentType", schema("string", null));
			output.put("text", schema("string", null));
			output.put("base64", schema("string", null));
			required = List.of("path");
		}
		case WRITE -> {
			output.put("path", schema("string", null));
			output.put("written", schema("boolean", null));
			required = List.of("written");
		}
		default -> {
			output.put("deleted", schema("boolean", null));
			required = List.of("deleted");
		}
		}
		return Tool.builder().name(operation.toolName).title(operation.title).description(operation.description)
				.inputSchema(JsonSchema.builder().type("object").properties(properties)
						.required(List.of(ARG_IMPLEMENTATION_ID, ARG_PATH)).additionalProperties(false).build())
				.outputSchema(schema("object", null, "properties", output, "required", required))
				.build();
	}

	@Override
	protected Object invoke(Map<String, Object> arguments, Optional<Session> session) throws Exception {
		String id = Integer.toString(Args.id(arguments, ARG_IMPLEMENTATION_ID));
		String path = stringArg(arguments, ARG_PATH, 1, 512);
		if (path == null) {
			throw new IllegalArgumentException("Argument '%s' is required".formatted(ARG_PATH));
		}
		PortalImplementationResource resource = RestPermissions.guard(PortalImplementationResource.class,
				new PortalImplementationResourceImpl());
		return switch (operation) {
		case READ -> read(resource, id, path, arguments);
		case WRITE -> write(resource, id, path, arguments);
		case DELETE -> delete(resource, id, path, arguments);
		};
	}

	/**
	 * Read the file
	 * @param resource REST resource
	 * @param id implementation ID
	 * @param path path
	 * @param arguments tool arguments
	 * @return result
	 * @throws Exception
	 */
	private Read read(PortalImplementationResource resource, String id, String path, Map<String, Object> arguments)
			throws Exception {
		Response response = resource.getContent(id, path, Branches.param(arguments));
		byte[] bytes = Files.readAllBytes(((File) response.getEntity()).toPath());
		String contentType = response.getMediaType() != null ? response.getMediaType().toString() : null;
		String text = utf8(bytes);
		return new Read(path, contentType, text, text == null ? Base64.getEncoder().encodeToString(bytes) : null);
	}

	/**
	 * Write the file
	 * @param resource REST resource
	 * @param id implementation ID
	 * @param path path
	 * @param arguments tool arguments
	 * @return result
	 * @throws Exception
	 */
	private Written write(PortalImplementationResource resource, String id, String path, Map<String, Object> arguments)
			throws Exception {
		String text = stringArg(arguments, ARG_TEXT, 0, Integer.MAX_VALUE);
		String base64 = stringArg(arguments, ARG_BASE64, 0, Integer.MAX_VALUE);
		if ((text == null) == (base64 == null)) {
			throw new IllegalArgumentException("Give exactly one of '%s' and '%s'".formatted(ARG_TEXT, ARG_BASE64));
		}
		byte[] bytes = text != null ? text.getBytes(StandardCharsets.UTF_8) : Base64.getDecoder().decode(base64);
		String contentType = Optional.ofNullable(URLConnection.guessContentTypeFromName(path))
				.orElse(text != null ? "text/plain" : "application/octet-stream");
		requireOk(resource.putContent(id, path, contentType, Branches.param(arguments), new ByteArrayInputStream(bytes)),
				"The file '%s' of portal implementation %s was not written".formatted(path, id));
		return new Written(path, true);
	}

	/**
	 * Delete the file
	 * @param resource REST resource
	 * @param id implementation ID
	 * @param path path
	 * @param arguments tool arguments
	 * @return result, deleted false if the implementation exists but the file does not
	 * @throws Exception
	 */
	private Deleted delete(PortalImplementationResource resource, String id, String path, Map<String, Object> arguments)
			throws Exception {
		requireOk(resource.get(id, Branches.param(arguments)), "Portal implementation %s could not be loaded".formatted(id));
		try {
			resource.deleteFile(id, path, Branches.param(arguments));
			return new Deleted(true);
		} catch (EntityNotFoundException e) {
			return new Deleted(false);
		}
	}

	/**
	 * Decode the bytes as UTF-8, if they are valid UTF-8 without NUL characters
	 * @param bytes bytes
	 * @return text or null
	 */
	static String utf8(byte[] bytes) {
		try {
			String text = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
					.onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();
			return text.indexOf('\0') < 0 ? text : null;
		} catch (CharacterCodingException e) {
			return null;
		}
	}
}
