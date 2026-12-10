package com.gentics.contentnode.mcp.util;

/**
 * Thrown when a conditional write finds another state than the caller expected, e.g. a design.json naming another current
 * revision. Tools failing with it are answered with the problem type {@code conflict} (409).
 */
public class ConflictException extends RuntimeException {
	/**
	 * Serial Version UID
	 */
	private static final long serialVersionUID = -3391574629713402268L;

	/**
	 * Create an instance
	 * @param message message
	 */
	public ConflictException(String message) {
		super(message);
	}
}
