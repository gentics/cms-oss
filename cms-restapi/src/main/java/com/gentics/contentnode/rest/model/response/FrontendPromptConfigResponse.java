package com.gentics.contentnode.rest.model.response;

import java.util.List;

import jakarta.xml.bind.annotation.XmlRootElement;

/**
 * Response containing the settings of the frontend prompt capture (browser extension) for the current user
 */
@XmlRootElement
public class FrontendPromptConfigResponse extends GenericResponse {
	/**
	 * Whether the frontend prompt capture is configured
	 */
	private boolean enabled;

	/**
	 * Whether the current user may connect the browser extension
	 */
	private boolean allowed;

	/**
	 * IDs of the browser extensions that may be connected
	 */
	private List<String> extensionIds = List.of();

	/**
	 * Lifetime of the API token issued to the extension, in seconds
	 */
	private int tokenLifetime;

	/**
	 * Create an empty instance
	 */
	public FrontendPromptConfigResponse() {
	}

	/**
	 * Create an instance with response info
	 * @param message message
	 * @param responseInfo response info
	 */
	public FrontendPromptConfigResponse(Message message, ResponseInfo responseInfo) {
		super(message, responseInfo);
	}

	/**
	 * Whether the frontend prompt capture is configured
	 * @return true if configured
	 */
	public boolean isEnabled() {
		return enabled;
	}

	/**
	 * Set whether the frontend prompt capture is configured
	 * @param enabled flag
	 * @return fluent API
	 */
	public FrontendPromptConfigResponse setEnabled(boolean enabled) {
		this.enabled = enabled;
		return this;
	}

	/**
	 * Whether the current user may connect the browser extension
	 * @return true if allowed
	 */
	public boolean isAllowed() {
		return allowed;
	}

	/**
	 * Set whether the current user may connect the browser extension
	 * @param allowed flag
	 * @return fluent API
	 */
	public FrontendPromptConfigResponse setAllowed(boolean allowed) {
		this.allowed = allowed;
		return this;
	}

	/**
	 * IDs of the browser extensions that may be connected. Empty unless the current user is allowed.
	 * @return list of extension IDs
	 */
	public List<String> getExtensionIds() {
		return extensionIds;
	}

	/**
	 * Set the extension IDs
	 * @param extensionIds list of extension IDs
	 * @return fluent API
	 */
	public FrontendPromptConfigResponse setExtensionIds(List<String> extensionIds) {
		this.extensionIds = extensionIds;
		return this;
	}

	/**
	 * Lifetime of the API token issued to the extension, in seconds. 0 unless the current user is allowed.
	 * @return lifetime in seconds
	 */
	public int getTokenLifetime() {
		return tokenLifetime;
	}

	/**
	 * Set the token lifetime
	 * @param tokenLifetime lifetime in seconds
	 * @return fluent API
	 */
	public FrontendPromptConfigResponse setTokenLifetime(int tokenLifetime) {
		this.tokenLifetime = tokenLifetime;
		return this;
	}
}
