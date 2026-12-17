package com.gentics.contentnode.rest.util;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gentics.api.lib.cache.PortalCache;
import com.gentics.api.lib.cache.PortalCacheAttributes;
import com.gentics.api.lib.cache.PortalCacheException;
import com.gentics.api.lib.etc.ObjectTransformer;
import com.gentics.contentnode.etc.NodePreferences;
import com.gentics.contentnode.rest.model.CmpCompatibility;
import com.gentics.contentnode.rest.model.CmpProduct;
import com.gentics.contentnode.rest.model.CmpVersionInfo;
import com.gentics.contentnode.runtime.NodeConfigRuntimeConfiguration;
import com.gentics.contentnode.version.CmpProductVersion;
import com.gentics.contentnode.version.CmpVersionRequirement;
import com.gentics.contentnode.version.ProductVersionRange;
import com.gentics.contentnode.version.PortalVersionResponse;
import com.gentics.lib.log.NodeLogger;
import io.netty.handler.codec.http.HttpHeaderNames;
import io.netty.handler.codec.http.HttpResponseStatus;
import org.apache.commons.httpclient.HttpClient;
import org.apache.commons.httpclient.methods.GetMethod;
import org.apache.logging.log4j.util.Strings;

import java.net.MalformedURLException;
import java.net.URL;
import java.util.Map;

/**
 * Utility methods for determining CMP component versions.
 */
public class CmpVersionUtils {

	private static final NodeLogger logger = NodeLogger.getNodeLogger(CmpVersionUtils.class);

	/**
	 * Cache region for portal version responses (keyed by the version URL).
	 */
	public static final String PORTAL_VERSION_CACHE_REGION = "gentics-cmp-portal-version";

	/**
	 * Configuration property for the time (in seconds) a portal version response is cached.
	 * A value of 0 or less disables caching.
	 */
	public static final String PORTAL_VERSION_CACHE_TIME_PROPERTY = "mesh.portal.versionCacheTime";

	/**
	 * Default time (in seconds) a portal version response is cached.
	 */
	public static final int DEFAULT_PORTAL_VERSION_CACHE_TIME = 300;

	/**
	 * Get the product version from the specified URL.
	 *
	 * <p>
	 *     Successful responses are cached per version URL for the time configured
	 *     with {@link #PORTAL_VERSION_CACHE_TIME_PROPERTY} (in seconds).
	 * </p>
	 *
	 * @param meshPreviewUrl The URL to retrieve version information from
	 * @param token The Mesh API token used to authenticate against the portal
	 * @return The version information returned from the given URL
	 */
	public static PortalVersionResponse getPortalVersion(String meshPreviewUrl, String token) {
		// No mesh url
		if (Strings.isBlank(meshPreviewUrl)) {
			return null;
		}

		URL getVersionUrl;
		try {
			URL parsedUrl = new URL(meshPreviewUrl);
			getVersionUrl = new URL(
				parsedUrl.getProtocol(),
				parsedUrl.getHost(),
				parsedUrl.getPort(),
				"/api/version"
			);
		} catch (MalformedURLException e) {
			logger.warn("Could not parse Mesh-URL", e);
            return null;
        }

		String cacheKey = getVersionUrl.toString();
		int cacheTime = getPortalVersionCacheTime();
		PortalCache cache = cacheTime > 0 ? getPortalVersionCache() : null;

		if (cache != null) {
			try {
				Object cached = cache.get(cacheKey);

				if (cached instanceof PortalVersionResponse) {
					return (PortalVersionResponse) cached;
				}
			} catch (PortalCacheException e) {
				logger.warn("Could not read portal version for " + cacheKey + " from cache", e);
			}
		}

		HttpClient client = new HttpClient();
		ObjectMapper mapper = new ObjectMapper();
		GetMethod getVersionRequest = new GetMethod(getVersionUrl.toString());
		getVersionRequest.setRequestHeader(HttpHeaderNames.AUTHORIZATION.toString(), "Bearer " + token);

		try {
			int status = client.executeMethod(getVersionRequest);

			if (status == HttpResponseStatus.OK.code()) {
				PortalVersionResponse response = mapper.readValue(getVersionRequest.getResponseBodyAsStream(), PortalVersionResponse.class);

				if (cache != null && response != null) {
					try {
						PortalCacheAttributes attributes = cache.getDefaultCacheAttributes();

						if (attributes != null) {
							attributes.setMaxAge(cacheTime);
							cache.put(cacheKey, response, attributes);
						}
					} catch (PortalCacheException e) {
						logger.warn("Could not put portal version for " + cacheKey + " into cache", e);
					}
				}

				return response;
			}
		} catch (Exception e) {
			// We log the problem as a warning, but don't rethrow the exception
			// because one unreachable Mesh or portal instance should not cancel
			// the complete request to /rest/admin/version.
			logger.warn("Could not get version information from " + meshPreviewUrl, e);
		}

		return null;
	}

	/**
	 * Get the configured time (in seconds) for which portal version responses are cached.
	 *
	 * @return The configured cache time in seconds
	 */
	private static int getPortalVersionCacheTime() {
		try {
			NodePreferences prefs = NodeConfigRuntimeConfiguration.getDefault().getNodeConfig().getDefaultPreferences();

			return ObjectTransformer.getInt(prefs.getProperty(PORTAL_VERSION_CACHE_TIME_PROPERTY), DEFAULT_PORTAL_VERSION_CACHE_TIME);
		} catch (Exception e) {
			logger.warn("Could not read " + PORTAL_VERSION_CACHE_TIME_PROPERTY + ", using default", e);

			return DEFAULT_PORTAL_VERSION_CACHE_TIME;
		}
	}

	/**
	 * Get the cache for portal version responses.
	 *
	 * @return The cache, or {@code null} if caching is disabled or the cache is not available
	 */
	private static PortalCache getPortalVersionCache() {
		try {
			return PortalCache.getCache(PORTAL_VERSION_CACHE_REGION);
		} catch (PortalCacheException e) {
			logger.warn("Could not get cache region " + PORTAL_VERSION_CACHE_REGION, e);

			return null;
		}
	}

	/**
	 * Create an instance of {@link CmpVersionInfo} from the given Mesh and
	 * portal version.
	 *
	 * <p>
	 *     All information available in {@code meshVersion} and {@code portalVersion}
	 *     will be added to the {@code CmpVersionInfo}.
	 * </p>
	 *
	 * <p>
	 *     If any of the parameters is {@code null} the CMP compatibility will
	 *     be set to {@code UNKNOWN}.
	 * </p>
	 *
	 * <p>
	 *     When the CMP version requiremens as well as the Mesh version and the
	 *     portal version are available, the CMP compatibility will be set
	 *     accordingly after a check if the versions match the required
	 *     version ranges.
	 * </p>
	 *
	 * @param req The version requirements for the CMP version
	 * @param meshVersion The version response from Mesh
	 * @param portalVersionResponse The version response from the portal
	 * @return An instance of {@code CmpVersionInfo} with all the given
	 * 		information, and an indication whether this combination is a
	 * 		supported CMP version
	 */
	public static CmpVersionInfo createVersionInfo(CmpVersionRequirement req, CmpProductVersion meshVersion, PortalVersionResponse portalVersionResponse) {
		CmpVersionInfo versionInfo = new CmpVersionInfo();

		if (meshVersion != null) {
			versionInfo.setMeshVersion(meshVersion.toString());
		}

		if (portalVersionResponse != null) {
			versionInfo.setPortalType(portalVersionResponse.getProductName())
				.setPortalVersion(portalVersionResponse.getProductVersion());
		}

		// 1. No request = no compatibility
		if (req == null || req.getProductVersions() == null) {
			return versionInfo.setCompatibility(CmpCompatibility.UNKNOWN);
		}

		Map<CmpProduct, ProductVersionRange> productVersions = req.getProductVersions();
		boolean compatible = true;

		// 2. Check Mesh existence & compatibility (mandatory)
		if (meshVersion != null) {
			compatible &= meshVersion.inRange(productVersions.get(CmpProduct.MESH));
		} else {
			return versionInfo.setCompatibility(CmpCompatibility.UNKNOWN);
		}

		// 3. Check Portal existence & compatibility (optional)
		if (compatible && portalVersionResponse != null) {
			CmpProductVersion portalVersion = new CmpProductVersion(portalVersionResponse.getProductVersion());
			compatible &= portalVersion.inRange(productVersions.get(CmpProduct.forName(portalVersionResponse.getProductName())));
		}

		return versionInfo.setCompatibility(compatible ? CmpCompatibility.SUPPORTED : CmpCompatibility.NOT_SUPPORTED);
	}
}
