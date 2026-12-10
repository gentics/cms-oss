package com.gentics.contentnode.mcp.util;

import java.util.regex.Pattern;

/**
 * Where the design files of a Design Studio design target live: the files-private storage of the devtools package
 * {@value #PACKAGE}, one directory per CMS branch. The design path {@code design/...} of branch 7 is
 * {@code branches/7/design/...} in that storage.
 */
public final class DesignFiles {
	/**
	 * The devtools package holding every design target's files
	 */
	public static final String PACKAGE = "design-studio";

	/**
	 * A normalised path under design/: no . or .. segment
	 */
	public static final String PATH_PATTERN = "^design(/(?!\\.{1,2}(/|$))[A-Za-z0-9._-]+)*$";

	/**
	 * The pointer file, written only conditionally
	 */
	public static final String DESIGN_JSON = "design/design.json";

	/**
	 * Revision directories are written once
	 */
	public static final String REVISIONS = "design/revisions/";

	private static final Pattern PATH = Pattern.compile(PATH_PATTERN);

	/**
	 * Private constructor
	 */
	private DesignFiles() {
	}

	/**
	 * Check a design path
	 * @param argument name of the argument, for the message
	 * @param path path
	 * @return path without a trailing slash
	 * @throws IllegalArgumentException if it is missing or not a normalised path under design/
	 */
	public static String check(String argument, String path) {
		if (path == null) {
			throw new IllegalArgumentException("Argument '%s' is required".formatted(argument));
		}
		String trimmed = path.endsWith("/") ? path.substring(0, path.length() - 1) : path;
		if (!PATH.matcher(trimmed).matches()) {
			throw new IllegalArgumentException(
					"Argument '%s' must be a normalised path under design/, but was '%s'".formatted(argument, path));
		}
		return trimmed;
	}

	/**
	 * Get the storage path of a design path
	 * @param branch branch ID
	 * @param path design path
	 * @return path in the files-private storage
	 */
	public static String storagePath(int branch, String path) {
		return prefix(branch) + path;
	}

	/**
	 * Get the design path of a storage path
	 * @param branch branch ID
	 * @param storagePath path in the files-private storage
	 * @return design path
	 */
	public static String designPath(int branch, String storagePath) {
		String prefix = prefix(branch);
		return storagePath.startsWith(prefix) ? storagePath.substring(prefix.length()) : storagePath;
	}

	private static String prefix(int branch) {
		return "branches/%d/".formatted(branch);
	}
}
