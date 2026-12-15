package com.gentics.contentnode.tests.rest.util;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.MockedStatic;

import com.gentics.api.lib.cache.PortalCache;
import com.gentics.api.lib.cache.PortalCacheAttributes;
import com.gentics.api.lib.cache.PortalCacheException;
import com.gentics.contentnode.etc.NodeConfig;
import com.gentics.contentnode.etc.NodePreferences;
import com.gentics.contentnode.rest.util.CmpVersionUtils;
import com.gentics.contentnode.runtime.NodeConfigRuntimeConfiguration;
import com.gentics.contentnode.version.PortalVersionResponse;
import com.sun.net.httpserver.HttpServer;

/**
 * Test cases for {@link CmpVersionUtils#getPortalVersion(String, String)}:
 * <ul>
 * <li>Derivation of the version URL ({@code /api/version} on the host of the Mesh preview URL)</li>
 * <li>Authorization with the Mesh token</li>
 * <li>Caching of the responses</li>
 * <li>Error handling</li>
 * </ul>
 */
public class CmpVersionUtilsPortalVersionTest {
	private static final String TOKEN = "the-mesh-api-token";

	private static final String VERSION_JSON = "{\"productName\":\"Gentics Portal | java\",\"productVersion\":\"2.3.4\",\"unknownField\":\"ignored\"}";

	/**
	 * Local HTTP server simulating the portal
	 */
	private HttpServer server;

	/**
	 * Base URL of the local HTTP server
	 */
	private String baseUrl;

	/**
	 * Recorded requests (path and authorization header)
	 */
	private List<RecordedRequest> requests;

	/**
	 * Status code, the server will respond with
	 */
	private volatile int responseStatus;

	/**
	 * Response body, the server will respond with
	 */
	private volatile String responseBody;

	private MockedStatic<NodeConfigRuntimeConfiguration> runtimeConfigMock;

	private MockedStatic<PortalCache> portalCacheMock;

	private NodePreferences prefs;

	private PortalCache cache;

	private PortalCacheAttributes cacheAttributes;

	/**
	 * Map backing the mocked cache
	 */
	private Map<Object, Object> cacheContent;

	@Before
	public void setup() throws Exception {
		requests = new CopyOnWriteArrayList<>();
		responseStatus = 200;
		responseBody = VERSION_JSON;

		server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
		server.createContext("/", exchange -> {
			requests.add(new RecordedRequest(exchange.getRequestURI().getPath(),
					exchange.getRequestHeaders().getFirst("Authorization")));
			byte[] body = responseBody.getBytes(StandardCharsets.UTF_8);
			exchange.getResponseHeaders().add("Content-Type", "application/json");
			exchange.sendResponseHeaders(responseStatus, body.length);
			try (OutputStream out = exchange.getResponseBody()) {
				out.write(body);
			}
		});
		server.start();
		baseUrl = "http://localhost:" + server.getAddress().getPort();

		// mock the configuration
		prefs = mock(NodePreferences.class);
		NodeConfig nodeConfig = mock(NodeConfig.class);
		when(nodeConfig.getDefaultPreferences()).thenReturn(prefs);
		NodeConfigRuntimeConfiguration runtimeConfig = mock(NodeConfigRuntimeConfiguration.class);
		when(runtimeConfig.getNodeConfig()).thenReturn(nodeConfig);
		runtimeConfigMock = mockStatic(NodeConfigRuntimeConfiguration.class);
		runtimeConfigMock.when(NodeConfigRuntimeConfiguration::getDefault).thenReturn(runtimeConfig);

		// mock the cache with a map backed implementation
		cacheContent = new ConcurrentHashMap<>();
		cache = mock(PortalCache.class);
		cacheAttributes = mock(PortalCacheAttributes.class);
		when(cache.get(any())).thenAnswer(inv -> cacheContent.get(inv.getArgument(0)));
		when(cache.getDefaultCacheAttributes()).thenReturn(cacheAttributes);
		doAnswer(inv -> cacheContent.put(inv.getArgument(0), inv.getArgument(1))).when(cache)
				.put(any(), any(), any(PortalCacheAttributes.class));
		portalCacheMock = mockStatic(PortalCache.class);
		portalCacheMock.when(() -> PortalCache.getCache(CmpVersionUtils.PORTAL_VERSION_CACHE_REGION)).thenReturn(cache);
	}

	@After
	public void tearDown() {
		if (portalCacheMock != null) {
			portalCacheMock.close();
		}
		if (runtimeConfigMock != null) {
			runtimeConfigMock.close();
		}
		if (server != null) {
			server.stop(0);
		}
	}

	/**
	 * Test that null or blank Mesh preview URLs return null without doing any request
	 */
	@Test
	public void testBlankPreviewUrl() {
		assertThat(CmpVersionUtils.getPortalVersion(null, TOKEN)).as("Version for null URL").isNull();
		assertThat(CmpVersionUtils.getPortalVersion("", TOKEN)).as("Version for empty URL").isNull();
		assertThat(CmpVersionUtils.getPortalVersion("   ", TOKEN)).as("Version for blank URL").isNull();
		assertThat(requests).as("Requests").isEmpty();
	}

	/**
	 * Test that a malformed Mesh preview URL returns null without doing any request
	 */
	@Test
	public void testMalformedPreviewUrl() {
		assertThat(CmpVersionUtils.getPortalVersion("this is not a url", TOKEN)).as("Version for malformed URL").isNull();
		assertThat(CmpVersionUtils.getPortalVersion("unknownprotocol://host/path", TOKEN)).as("Version for unknown protocol").isNull();
		assertThat(requests).as("Requests").isEmpty();
	}

	/**
	 * Test that the version is requested from /api/version on the host of the preview URL
	 * (ignoring path and query of the preview URL), and that the response is parsed
	 */
	@Test
	public void testRequestsVersionEndpointOfPreviewHost() {
		PortalVersionResponse response = CmpVersionUtils.getPortalVersion(baseUrl + "/some/preview/path?query=1", TOKEN);

		assertThat(response).as("Portal version").isNotNull();
		assertThat(response.getProductName()).as("Product name").isEqualTo("Gentics Portal | java");
		assertThat(response.getProductVersion()).as("Product version").isEqualTo("2.3.4");

		assertThat(requests).as("Requests").hasSize(1);
		assertThat(requests.get(0).path).as("Requested path").isEqualTo("/api/version");
	}

	/**
	 * Test that the request is authorized with the given token as bearer token
	 */
	@Test
	public void testAuthorizationHeader() {
		CmpVersionUtils.getPortalVersion(baseUrl + "/preview", TOKEN);

		assertThat(requests).as("Requests").hasSize(1);
		assertThat(requests.get(0).authorization).as("Authorization header").isEqualTo("Bearer " + TOKEN);
	}

	/**
	 * Test that a non-OK response results in null and is not cached
	 */
	@Test
	public void testErrorStatus() throws PortalCacheException {
		for (int status : new int[] { 401, 403, 404, 500 }) {
			responseStatus = status;
			responseBody = "{}";
			assertThat(CmpVersionUtils.getPortalVersion(baseUrl + "/preview", TOKEN)).as("Version for status " + status).isNull();
		}

		verify(cache, never()).put(any(), any(), any(PortalCacheAttributes.class));
		assertThat(cacheContent).as("Cache content").isEmpty();
	}

	/**
	 * Test that an invalid response body results in null (and no exception)
	 */
	@Test
	public void testInvalidResponseBody() throws PortalCacheException {
		responseBody = "this is not json";

		assertThat(CmpVersionUtils.getPortalVersion(baseUrl + "/preview", TOKEN)).as("Version for invalid body").isNull();
		verify(cache, never()).put(any(), any(), any(PortalCacheAttributes.class));
	}

	/**
	 * Test that an unreachable portal results in null (and no exception)
	 */
	@Test
	public void testUnreachablePortal() throws IOException {
		int freePort;
		try (ServerSocket socket = new ServerSocket(0)) {
			freePort = socket.getLocalPort();
		}

		assertThat(CmpVersionUtils.getPortalVersion("http://localhost:" + freePort + "/preview", TOKEN))
				.as("Version for unreachable portal").isNull();
	}

	/**
	 * Test that a successful response is cached with the configured cache time, keyed by the version URL
	 */
	@Test
	public void testResponseIsCached() throws PortalCacheException {
		when(prefs.getProperty(CmpVersionUtils.PORTAL_VERSION_CACHE_TIME_PROPERTY)).thenReturn("42");

		PortalVersionResponse first = CmpVersionUtils.getPortalVersion(baseUrl + "/preview", TOKEN);
		PortalVersionResponse second = CmpVersionUtils.getPortalVersion(baseUrl + "/preview", TOKEN);

		assertThat(first).as("First response").isNotNull();
		assertThat(second).as("Second response").isSameAs(first);
		assertThat(requests).as("Requests").hasSize(1);

		ArgumentCaptor<Object> keyCaptor = ArgumentCaptor.forClass(Object.class);
		verify(cache).put(keyCaptor.capture(), eq(first), eq(cacheAttributes));
		assertThat(keyCaptor.getValue()).as("Cache key").isEqualTo(baseUrl + "/api/version");
		verify(cacheAttributes).setMaxAge(42);
	}

	/**
	 * Test that different preview URLs on the same host share the cached version
	 */
	@Test
	public void testCacheSharedForSameHost() {
		PortalVersionResponse first = CmpVersionUtils.getPortalVersion(baseUrl + "/preview/one", TOKEN);
		PortalVersionResponse second = CmpVersionUtils.getPortalVersion(baseUrl + "/preview/two?x=y", TOKEN);

		assertThat(second).as("Second response").isSameAs(first);
		assertThat(requests).as("Requests").hasSize(1);
	}

	/**
	 * Test that a cached version is returned without doing a request
	 */
	@Test
	public void testCachedResponseIsReturned() {
		PortalVersionResponse cached = new PortalVersionResponse();
		cached.setProductName("Cached Portal");
		cached.setProductVersion("9.9.9");
		cacheContent.put(baseUrl + "/api/version", cached);

		assertThat(CmpVersionUtils.getPortalVersion(baseUrl + "/preview", TOKEN)).as("Portal version").isSameAs(cached);
		assertThat(requests).as("Requests").isEmpty();
	}

	/**
	 * Test that cached objects of the wrong type are ignored
	 */
	@Test
	public void testCachedObjectOfWrongTypeIsIgnored() {
		cacheContent.put(baseUrl + "/api/version", "not a version response");

		PortalVersionResponse response = CmpVersionUtils.getPortalVersion(baseUrl + "/preview", TOKEN);
		assertThat(response).as("Portal version").isNotNull();
		assertThat(response.getProductVersion()).as("Product version").isEqualTo("2.3.4");
		assertThat(requests).as("Requests").hasSize(1);
	}

	/**
	 * Test that the default cache time is used if nothing is configured
	 */
	@Test
	public void testDefaultCacheTime() {
		when(prefs.getProperty(CmpVersionUtils.PORTAL_VERSION_CACHE_TIME_PROPERTY)).thenReturn(null);

		CmpVersionUtils.getPortalVersion(baseUrl + "/preview", TOKEN);

		verify(cacheAttributes).setMaxAge(CmpVersionUtils.DEFAULT_PORTAL_VERSION_CACHE_TIME);
	}

	/**
	 * Test that the default cache time is used if the configuration cannot be read
	 */
	@Test
	public void testDefaultCacheTimeOnConfigurationError() {
		runtimeConfigMock.when(NodeConfigRuntimeConfiguration::getDefault).thenThrow(new IllegalStateException("No configuration"));

		assertThat(CmpVersionUtils.getPortalVersion(baseUrl + "/preview", TOKEN)).as("Portal version").isNotNull();

		verify(cacheAttributes).setMaxAge(CmpVersionUtils.DEFAULT_PORTAL_VERSION_CACHE_TIME);
	}

	/**
	 * Test that caching is disabled with a cache time of 0 or less
	 */
	@Test
	public void testCachingDisabled() throws PortalCacheException {
		for (String cacheTime : new String[] { "0", "-1" }) {
			requests.clear();
			when(prefs.getProperty(CmpVersionUtils.PORTAL_VERSION_CACHE_TIME_PROPERTY)).thenReturn(cacheTime);

			assertThat(CmpVersionUtils.getPortalVersion(baseUrl + "/preview", TOKEN)).as("First response").isNotNull();
			assertThat(CmpVersionUtils.getPortalVersion(baseUrl + "/preview", TOKEN)).as("Second response").isNotNull();
			assertThat(requests).as("Requests with cache time " + cacheTime).hasSize(2);
		}

		portalCacheMock.verify(() -> PortalCache.getCache(anyString()), never());
		verify(cache, never()).put(any(), any(), any(PortalCacheAttributes.class));
	}

	/**
	 * Test that the version is fetched if the cache region is not available
	 */
	@Test
	public void testCacheNotAvailable() {
		portalCacheMock.when(() -> PortalCache.getCache(CmpVersionUtils.PORTAL_VERSION_CACHE_REGION))
				.thenThrow(new PortalCacheException("Cache not available"));

		assertThat(CmpVersionUtils.getPortalVersion(baseUrl + "/preview", TOKEN)).as("Portal version").isNotNull();
		assertThat(requests).as("Requests").hasSize(1);
	}

	/**
	 * Test that the version is fetched if reading from the cache fails
	 */
	@Test
	public void testCacheReadError() throws PortalCacheException {
		doThrow(new PortalCacheException("Read error")).when(cache).get(any());

		assertThat(CmpVersionUtils.getPortalVersion(baseUrl + "/preview", TOKEN)).as("Portal version").isNotNull();
		assertThat(requests).as("Requests").hasSize(1);
	}

	/**
	 * Test that the version is returned if writing into the cache fails
	 */
	@Test
	public void testCacheWriteError() throws PortalCacheException {
		doThrow(new PortalCacheException("Write error")).when(cache).put(any(), any(), any(PortalCacheAttributes.class));

		PortalVersionResponse response = CmpVersionUtils.getPortalVersion(baseUrl + "/preview", TOKEN);
		assertThat(response).as("Portal version").isNotNull();
		assertThat(response.getProductVersion()).as("Product version").isEqualTo("2.3.4");
	}

	/**
	 * Test that nothing is put into the cache if the cache has no default attributes
	 */
	@Test
	public void testNoDefaultCacheAttributes() throws PortalCacheException {
		when(cache.getDefaultCacheAttributes()).thenReturn(null);

		assertThat(CmpVersionUtils.getPortalVersion(baseUrl + "/preview", TOKEN)).as("Portal version").isNotNull();
		verify(cache, never()).put(any(), any(), any(PortalCacheAttributes.class));
	}

	/**
	 * Recorded request
	 */
	private static class RecordedRequest {
		private final String path;

		private final String authorization;

		private RecordedRequest(String path, String authorization) {
			this.path = path;
			this.authorization = authorization;
		}
	}
}
