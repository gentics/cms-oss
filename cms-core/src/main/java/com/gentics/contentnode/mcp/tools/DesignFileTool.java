package com.gentics.contentnode.mcp.tools;

import static com.gentics.contentnode.mcp.McpArgs.stringArg;
import static com.gentics.contentnode.mcp.McpSchemas.schema;

import java.io.File;
import java.net.URLConnection;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

import org.glassfish.jersey.media.multipart.BodyPart;
import org.glassfish.jersey.media.multipart.ContentDisposition;
import org.glassfish.jersey.media.multipart.MultiPart;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gentics.contentnode.devtools.PackageSynchronizer;
import com.gentics.contentnode.etc.ContentNodeHelper;
import com.gentics.contentnode.factory.Session;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.mcp.AbstractMcpTool;
import com.gentics.contentnode.mcp.util.Branches;
import com.gentics.contentnode.mcp.util.ConflictException;
import com.gentics.contentnode.mcp.util.DesignFiles;
import com.gentics.contentnode.mcp.util.RestPermissions;
import com.gentics.contentnode.perm.PermHandler.ObjectPermission;
import com.gentics.contentnode.rest.exceptions.EntityNotFoundException;
import com.gentics.contentnode.rest.model.devtools.PackageFile;
import com.gentics.contentnode.rest.resource.devtools.PackageResource;
import com.gentics.contentnode.rest.resource.impl.devtools.PackageResourceImpl;

import io.modelcontextprotocol.spec.McpSchema.JsonSchema;
import io.modelcontextprotocol.spec.McpSchema.Tool;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

/**
 * Lists, reads or writes the design files of a Design Studio design target, as the tools {@code list_design_files},
 * {@code read_design_file} and {@code write_design_files}. The files live in the files-private storage of the devtools
 * package {@value DesignFiles#PACKAGE}, under one directory per branch ({@link DesignFiles}). Delegates to
 * {@link PackageResourceImpl}, which checks the permissions readprivatefiles and updateprivatefiles and keeps every path
 * inside the storage. design.json moves only by a conditional write, which this tool checks itself until the REST API
 * has one.
 */
public class DesignFileTool extends AbstractMcpTool {
	/**
	 * The operations
	 */
	public enum Operation {
		LIST("list_design_files", "List design files",
				"Lists a directory of the design target's design files, under design/. A directory that does not exist "
						+ "yet lists empty."),
		READ("read_design_file", "Read design file",
				"Reads one design file of the design target: design.json, a revision's files or a page. Binary files are "
						+ "returned as base64."),
		WRITE("write_design_files", "Write design files",
				"Writes one or more files into one directory under design/. A revision directory is written once and "
						+ "never changed. design.json is written only with expectCurrentRevision, the revision the edit "
						+ "started from (empty for a new set), and is refused with conflict when another revision is "
						+ "current: build on the current revision then.");

		final String toolName;

		final String title;

		final String description;

		Operation(String toolName, String title, String description) {
			this.toolName = toolName;
			this.title = title;
			this.description = description;
		}
	}

	static final String ARG_PATH = "path";

	static final String ARG_DIRECTORY = "directory";

	static final String ARG_FILES = "files";

	static final String ARG_EXPECT = "expectCurrentRevision";

	static final int MAX_FILES = 200;

	/**
	 * Serialises the check and the write of design.json in this CMS process.
	 * shortcut: one lock for every branch and only inside this process; per-branch locks if writes contend, and the
	 * REST API's own conditional write (G3) once Gentics adds it, which also covers the Design Studio UI.
	 */
	private static final Object POINTER_LOCK = new Object();

	private static final ObjectMapper MAPPER = new ObjectMapper();

	private final Operation operation;

	/**
	 * One entry of a listing
	 * @param path design path
	 * @param name name
	 * @param directory whether it is a directory
	 * @param size size in bytes
	 * @param lastModified last modification
	 */
	public record Item(String path, String name, boolean directory, long size, long lastModified) {
	}

	/**
	 * Result of listing
	 * @param items entries, directories first
	 */
	public record Listing(List<Item> items) {
	}

	/**
	 * Result of reading
	 * @param path design path
	 * @param contentType media type
	 * @param text contents, when they are UTF-8 text
	 * @param base64 contents otherwise
	 */
	@JsonInclude(Include.NON_NULL)
	public record Read(String path, String contentType, String text, String base64) {
	}

	/**
	 * Result of writing
	 * @param written design paths of the written files
	 */
	public record Written(List<String> written) {
	}

	/**
	 * One file to write
	 * @param name file name
	 * @param bytes contents
	 */
	record Upload(String name, byte[] bytes) {
	}

	/**
	 * Create the tool
	 * @param operation operation
	 */
	public DesignFileTool(Operation operation) {
		this.operation = operation;
	}

	@Override
	public Tool tool() {
		Map<String, Object> properties = new LinkedHashMap<>();
		properties.put(Branches.ARG_BRANCH, Branches.schemaProperty());
		Map<String, Object> output = new LinkedHashMap<>();
		List<String> required;
		List<String> outputRequired;
		String pathDescription = "A normalised path under design/: no . or .. segment.";
		switch (operation) {
		case LIST -> {
			properties.put(ARG_PATH, schema("string", pathDescription, "pattern", DesignFiles.PATH_PATTERN));
			output.put("items", schema("array", null, "items", schema("object", null, "properties", Map.of("path",
					schema("string", null), "name", schema("string", null), "directory", schema("boolean", null),
					"size", schema("integer", null), "lastModified", schema("integer", null)), "required",
					List.of("path", "name", "directory"))));
			required = List.of(Branches.ARG_BRANCH, ARG_PATH);
			outputRequired = List.of("items");
		}
		case READ -> {
			properties.put(ARG_PATH, schema("string", pathDescription, "pattern", DesignFiles.PATH_PATTERN));
			output.put("path", schema("string", null));
			output.put("contentType", schema("string", null));
			output.put("text", schema("string", null));
			output.put("base64", schema("string", null));
			required = List.of(Branches.ARG_BRANCH, ARG_PATH);
			outputRequired = List.of("path", "contentType");
		}
		default -> {
			properties.put(ARG_DIRECTORY, schema("string", pathDescription, "pattern", DesignFiles.PATH_PATTERN));
			properties.put(ARG_FILES, schema("array", "The files, each with exactly one of text and base64.",
					"minItems", 1, "maxItems", MAX_FILES, "items", schema("object", null, "properties",
							Map.of("name", schema("string", null, "pattern", "^[^/\\\\]+$"), "text",
									schema("string", null), "base64", schema("string", null)),
							"required", List.of("name"), "additionalProperties", false)));
			properties.put(ARG_EXPECT, schema("string",
					"For design.json: the revision the edit started from, empty for a new set."));
			output.put("written", schema("array", null, "items", schema("string", null)));
			required = List.of(Branches.ARG_BRANCH, ARG_DIRECTORY, ARG_FILES);
			outputRequired = List.of("written");
		}
		}
		return Tool.builder().name(operation.toolName).title(operation.title).description(operation.description)
				.inputSchema(JsonSchema.builder().type("object").properties(properties).required(required)
						.additionalProperties(false).build())
				.outputSchema(schema("object", null, "properties", output, "required", outputRequired))
				.build();
	}

	@Override
	protected Object invoke(Map<String, Object> arguments, Optional<Session> session) throws Exception {
		Integer branchId = Branches.id(arguments);
		if (branchId == null) {
			throw new IllegalArgumentException("Argument '%s' is required".formatted(Branches.ARG_BRANCH));
		}
		ListPackagesTool.checkDevtools();
		try (Trx trx = ContentNodeHelper.trx()) {
			// the branch must exist and be visible (to write: updatable); its files are a directory of the storage
			Branches.load(arguments, operation == Operation.WRITE ? ObjectPermission.edit : ObjectPermission.view);
			trx.success();
		}
		PackageResource resource = RestPermissions.guard(PackageResource.class, new PackageResourceImpl());
		return switch (operation) {
		case LIST -> list(resource, branchId, DesignFiles.check(ARG_PATH, stringArg(arguments, ARG_PATH, 1, 1024)));
		case READ -> read(resource, branchId, DesignFiles.check(ARG_PATH, stringArg(arguments, ARG_PATH, 1, 1024)));
		case WRITE -> write(resource, branchId, arguments);
		};
	}

	/**
	 * List a directory
	 * @param resource REST resource
	 * @param branch branch ID
	 * @param path design path
	 * @return listing, empty if the directory does not exist yet
	 * @throws Exception
	 */
	private Listing list(PackageResource resource, int branch, String path) throws Exception {
		List<PackageFile> files;
		try {
			files = resource.listFiles(DesignFiles.PACKAGE, PackageSynchronizer.FILES_PRIVATE_DIR,
					DesignFiles.storagePath(branch, path)).getItems();
		} catch (EntityNotFoundException e) {
			// a missing package must still fail: listing the storage root throws then, an empty root does not
			resource.listFiles(DesignFiles.PACKAGE, PackageSynchronizer.FILES_PRIVATE_DIR, "");
			files = List.of();
		}
		List<Item> items = new ArrayList<>();
		for (PackageFile file : files) {
			items.add(new Item(DesignFiles.designPath(branch, file.getPath()), file.getName(), file.isDirectory(),
					file.getSize(), file.getLastModified()));
		}
		return new Listing(items);
	}

	/**
	 * Read a file
	 * @param resource REST resource
	 * @param branch branch ID
	 * @param path design path
	 * @return contents
	 * @throws Exception
	 */
	private Read read(PackageResource resource, int branch, String path) throws Exception {
		Response response = resource.getFile(DesignFiles.PACKAGE, PackageSynchronizer.FILES_PRIVATE_DIR,
				DesignFiles.storagePath(branch, path));
		byte[] bytes = Files.readAllBytes(((File) response.getEntity()).toPath());
		String text = PortalImplementationFileTool.utf8(bytes);
		return new Read(path, contentType(response.getMediaType(), path, text != null), text,
				text == null ? Base64.getEncoder().encodeToString(bytes) : null);
	}

	/**
	 * Write files into one directory
	 * @param resource REST resource
	 * @param branch branch ID
	 * @param arguments tool arguments
	 * @return written paths
	 * @throws Exception
	 */
	private Written write(PackageResource resource, int branch, Map<String, Object> arguments) throws Exception {
		String directory = DesignFiles.check(ARG_DIRECTORY, stringArg(arguments, ARG_DIRECTORY, 1, 1024));
		List<Upload> uploads = uploads(arguments);
		List<String> paths = uploads.stream().map(u -> directory + "/" + u.name()).toList();
		boolean movesPointer = paths.contains(DesignFiles.DESIGN_JSON);
		String expected = stringArg(arguments, ARG_EXPECT, 0, 255);
		if (movesPointer && expected == null) {
			throw new IllegalArgumentException(
					"design.json is written only with %s (conditional write)".formatted(ARG_EXPECT));
		}

		synchronized (POINTER_LOCK) {
			if (movesPointer) {
				String current = currentRevision(resource, branch);
				if (!Objects.equals(expected.isEmpty() ? null : expected, current)) {
					throw new ConflictException("design.json names revision %s, not %s; build on the current revision."
							.formatted(current, expected.isEmpty() ? "none (a new set)" : expected));
				}
			}
			for (String path : paths) {
				if (path.startsWith(DesignFiles.REVISIONS) && exists(resource, branch, path)) {
					throw new IllegalArgumentException(
							"%s exists; a revision is written once and never changed.".formatted(path));
				}
			}
			try (MultiPart multiPart = new MultiPart()) {
				for (Upload upload : uploads) {
					multiPart.bodyPart(new BodyPart(upload.bytes(), MediaType.APPLICATION_OCTET_STREAM_TYPE)
							.contentDisposition(ContentDisposition.type("form-data").fileName(upload.name()).build()));
				}
				resource.saveFile(DesignFiles.PACKAGE, PackageSynchronizer.FILES_PRIVATE_DIR,
						DesignFiles.storagePath(branch, directory), multiPart);
			}
		}
		return new Written(paths);
	}

	/**
	 * Parse the files argument
	 * @param arguments tool arguments
	 * @return uploads
	 */
	@SuppressWarnings("unchecked")
	static List<Upload> uploads(Map<String, Object> arguments) {
		if (!(arguments.get(ARG_FILES) instanceof List<?> list) || list.isEmpty() || list.size() > MAX_FILES) {
			throw new IllegalArgumentException(
					"Argument '%s' must be a list of 1 to %d files".formatted(ARG_FILES, MAX_FILES));
		}
		List<Upload> uploads = new ArrayList<>();
		for (Object entry : list) {
			if (!(entry instanceof Map<?, ?> file)) {
				throw new IllegalArgumentException("Every entry of '%s' must be an object".formatted(ARG_FILES));
			}
			Map<String, Object> f = (Map<String, Object>) file;
			String name = stringArg(f, "name", 1, 255);
			if (name == null || name.contains("/") || name.contains("\\") || name.equals(".") || name.equals("..")) {
				throw new IllegalArgumentException("Every file needs a name without a path, but was '%s'".formatted(name));
			}
			String text = stringArg(f, "text", 0, Integer.MAX_VALUE);
			String base64 = stringArg(f, "base64", 0, Integer.MAX_VALUE);
			if ((text == null) == (base64 == null)) {
				throw new IllegalArgumentException("Give exactly one of text and base64 for %s.".formatted(name));
			}
			uploads.add(new Upload(name, text != null ? text.getBytes(StandardCharsets.UTF_8)
					: Base64.getDecoder().decode(base64)));
		}
		return uploads;
	}

	/**
	 * Get the current revision named by design.json
	 * @param resource REST resource
	 * @param branch branch ID
	 * @return revision or null if there is no design.json or it names none
	 * @throws Exception
	 */
	private static String currentRevision(PackageResource resource, int branch) throws Exception {
		if (!exists(resource, branch, DesignFiles.DESIGN_JSON)) {
			return null;
		}
		Response response = resource.getFile(DesignFiles.PACKAGE, PackageSynchronizer.FILES_PRIVATE_DIR,
				DesignFiles.storagePath(branch, DesignFiles.DESIGN_JSON));
		JsonNode current = MAPPER.readTree(((File) response.getEntity())).path("current_revision");
		return current.isTextual() && !current.asText().isEmpty() ? current.asText() : null;
	}

	/**
	 * Check whether a file exists
	 * @param resource REST resource
	 * @param branch branch ID
	 * @param path design path
	 * @return true if it exists
	 * @throws Exception
	 */
	private static boolean exists(PackageResource resource, int branch, String path) throws Exception {
		try {
			resource.getFile(DesignFiles.PACKAGE, PackageSynchronizer.FILES_PRIVATE_DIR,
					DesignFiles.storagePath(branch, path));
			return true;
		} catch (EntityNotFoundException e) {
			return false;
		}
	}

	/**
	 * Get the media type of a file: the storage's, else one from the name
	 * @param mediaType media type of the response, may be null
	 * @param path path
	 * @param text whether the contents are text
	 * @return media type
	 */
	static String contentType(MediaType mediaType, String path, boolean text) {
		if (mediaType != null && !MediaType.APPLICATION_OCTET_STREAM_TYPE.isCompatible(mediaType)) {
			return mediaType.toString();
		}
		if (path.endsWith(".json")) {
			return "application/json";
		}
		return Optional.ofNullable(URLConnection.guessContentTypeFromName(path))
				.orElse(text ? "text/plain" : "application/octet-stream");
	}
}
