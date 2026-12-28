package com.gentics.contentnode.rest.resource.impl.frontendprompt;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.rest.resource.impl.proxy.CustomProxyPermission;

/**
 * Configuration of the frontend prompt capture (GPU-2792): the browser extension with which selected users capture
 * prompts while browsing a portal, that start GenAIx sessions to be approved in the Workspace. Configured as
 * {@code frontend_prompt} in the configuration files:
 *
 * <pre>
 * frontend_prompt:
 *   extensionIds:
 *     - "abcdefghijklmnopabcdefghijklmnop"
 *   tokenLifetimeDays: 30
 *   permission:
 *     type: 90001
 *     id: 1
 * </pre>
 *
 * Without the setting, or without any extension ID, the frontend prompt capture is disabled.
 */
public class FrontendPromptConfig {
	/**
	 * Name of the configuration property
	 */
	public static final String CONFIGURATION_PROPERTY = "frontend_prompt";

	/**
	 * Default lifetime of the API token issued to the extension, in days
	 */
	public static final int DEFAULT_TOKEN_LIFETIME_DAYS = 30;

	/**
	 * Maximum lifetime of the API token issued to the extension, in days
	 */
	public static final int MAX_TOKEN_LIFETIME_DAYS = 365;

	/**
	 * Format of a Chrome extension ID: 32 characters a-p
	 */
	public static final Pattern EXTENSION_ID = Pattern.compile("^[a-p]{32}$");

	private List<String> extensionIds = new ArrayList<>();

	private int tokenLifetimeDays = DEFAULT_TOKEN_LIFETIME_DAYS;

	private CustomProxyPermission permission;

	/**
	 * Parse the configuration from the value of the configuration property. An empty or missing setting means "not
	 * configured".
	 * @param configObject value of the configuration property (a map, or an empty string if not set)
	 * @return configuration, if set
	 * @throws IllegalArgumentException if the setting is invalid
	 */
	public static Optional<FrontendPromptConfig> parse(Object configObject) {
		if (!(configObject instanceof Map<?, ?> map) || map.isEmpty()) {
			return Optional.empty();
		}
		FrontendPromptConfig config = new ObjectMapper().configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, true)
				.convertValue(map, FrontendPromptConfig.class);
		for (String id : config.getExtensionIds()) {
			if (id == null || !EXTENSION_ID.matcher(id).matches()) {
				throw new IllegalArgumentException(
						"%s.extensionIds contains '%s', which is not a Chrome extension ID (32 characters a-p)"
								.formatted(CONFIGURATION_PROPERTY, id));
			}
		}
		if (config.getTokenLifetimeDays() < 1 || config.getTokenLifetimeDays() > MAX_TOKEN_LIFETIME_DAYS) {
			throw new IllegalArgumentException("%s.tokenLifetimeDays must be between 1 and %d"
					.formatted(CONFIGURATION_PROPERTY, MAX_TOKEN_LIFETIME_DAYS));
		}
		return Optional.of(config);
	}

	/**
	 * Whether the frontend prompt capture is enabled: at least one extension ID is configured
	 * @return true if enabled
	 */
	public boolean isEnabled() {
		return !extensionIds.isEmpty();
	}

	/**
	 * Whether the current user may connect the extension: the feature is enabled, and the user has the configured
	 * permission (view permission on the configured object), if any
	 * @return true if allowed
	 * @throws NodeException
	 */
	public boolean allowAccess() throws NodeException {
		return isEnabled() && (permission == null || permission.allowAccess());
	}

	/**
	 * Get the extension IDs
	 * @return extension IDs
	 */
	public List<String> getExtensionIds() {
		return extensionIds;
	}

	/**
	 * Set the extension IDs
	 * @param extensionIds extension IDs
	 */
	public void setExtensionIds(List<String> extensionIds) {
		this.extensionIds = extensionIds != null ? extensionIds : new ArrayList<>();
	}

	/**
	 * Get the token lifetime in days
	 * @return token lifetime
	 */
	public int getTokenLifetimeDays() {
		return tokenLifetimeDays;
	}

	/**
	 * Set the token lifetime in days
	 * @param tokenLifetimeDays token lifetime
	 */
	public void setTokenLifetimeDays(int tokenLifetimeDays) {
		this.tokenLifetimeDays = tokenLifetimeDays;
	}

	/**
	 * Get the permission
	 * @return permission (may be null)
	 */
	public CustomProxyPermission getPermission() {
		return permission;
	}

	/**
	 * Set the permission
	 * @param permission permission
	 */
	public void setPermission(CustomProxyPermission permission) {
		this.permission = permission;
	}
}
