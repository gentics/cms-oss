package com.gentics.contentnode.rest.resource.impl.frontendprompt;

import java.util.List;
import java.util.Optional;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.etc.ContentNodeHelper;
import com.gentics.contentnode.etc.NodePreferences;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.rest.filters.Authenticated;
import com.gentics.contentnode.rest.model.response.FrontendPromptConfigResponse;
import com.gentics.contentnode.rest.model.response.ResponseInfo;
import com.gentics.contentnode.runtime.NodeConfigRuntimeConfiguration;

import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;

/**
 * Settings of the frontend prompt capture (GPU-2792) for the current user. The Workspace reads them before it
 * connects the browser extension, i.e. issues it an API token of the user (see {@link FrontendPromptConfig}).
 */
@Path("/frontendprompt")
@Authenticated
@Produces(MediaType.APPLICATION_JSON)
public class FrontendPromptResource {
	/**
	 * Get the settings of the frontend prompt capture for the current user. Extension IDs and token lifetime are
	 * only returned if the user is allowed to connect the extension.
	 * @return response
	 * @throws NodeException
	 */
	@GET
	@Path("/config")
	public FrontendPromptConfigResponse config() throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			NodePreferences prefs = NodeConfigRuntimeConfiguration.getDefault().getNodeConfig().getDefaultPreferences();
			Optional<FrontendPromptConfig> config = FrontendPromptConfig
					.parse(prefs.getPropertyObject(FrontendPromptConfig.CONFIGURATION_PROPERTY));

			FrontendPromptConfigResponse response = response(config.orElse(null),
					config.isPresent() && config.get().allowAccess());
			trx.success();
			return response;
		}
	}

	/**
	 * Build the response
	 * @param config configuration (null if not configured)
	 * @param allowed whether the current user is allowed
	 * @return response
	 */
	static FrontendPromptConfigResponse response(FrontendPromptConfig config, boolean allowed) {
		FrontendPromptConfigResponse response = new FrontendPromptConfigResponse(null,
				ResponseInfo.ok("Loaded frontend prompt settings"));
		boolean enabled = config != null && config.isEnabled();
		response.setEnabled(enabled).setAllowed(enabled && allowed);
		if (enabled && allowed) {
			response.setExtensionIds(List.copyOf(config.getExtensionIds()))
					.setTokenLifetime(config.getTokenLifetimeDays() * 24 * 60 * 60);
		}
		return response;
	}
}
