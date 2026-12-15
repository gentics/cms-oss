package com.gentics.contentnode.tests;

import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.update;
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.runners.Parameterized.Parameters;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.List;

import org.junit.Before;
import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.RuleChain;
import org.junit.runner.RunWith;
import org.junit.runners.Parameterized;
import org.junit.runners.Parameterized.Parameter;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.devtools.PackageSynchronizer;
import com.gentics.contentnode.etc.Feature;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.factory.object.SystemUserFactory;
import com.gentics.contentnode.object.SystemUser;
import com.gentics.contentnode.rest.model.request.LoginRequest;
import com.gentics.contentnode.rest.resource.impl.devtools.PackageResourceImpl;
import com.gentics.contentnode.server.OSSRunner;
import com.gentics.contentnode.server.OSSRunnerContext;
import com.gentics.contentnode.tests.devtools.PackageSynchronizerContext;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.GCNFeature;

import okhttp3.Cookie;
import okhttp3.CookieJar;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.MultipartBody;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/**
 * Test cases for managing files with the extensions ".json" and ".xml" in the files storages of a devtool package.
 * The requests are sent to the {@link OSSRunner}, so that all servlet filters registered for the REST API are applied
 * (in particular the AcceptResponseServletFilter, which handles these extensions for content negotiation).
 */
@RunWith(Parameterized.class)
@GCNFeature(set = { Feature.DEVTOOLS })
public class PackageResourceFileExtensionTest {
	private final static String PACKAGE_NAME = "extensionpackage";

	private final static String PASSWORD = "password";

	private static DBTestContext testContext = new DBTestContext();

	private static OSSRunnerContext ossRunnerContext = new OSSRunnerContext();

	@ClassRule
	public static RuleChain chain = RuleChain.outerRule(testContext).around(ossRunnerContext);

	@Rule
	public PackageSynchronizerContext syncContext = new PackageSynchronizerContext();

	private static ObjectMapper mapper = new ObjectMapper();

	@Parameters(name = "{0}")
	public static Collection<Object[]> data() {
		return Arrays.asList(new Object[] { PackageSynchronizer.FILES_DIR }, new Object[] { PackageSynchronizer.FILES_INTERNAL_DIR },
				new Object[] { PackageSynchronizer.FILES_PRIVATE_DIR });
	}

	@Parameter(0)
	public String mode;

	private File filesRoot;

	private OkHttpClient client;

	private List<Cookie> storedCookies = Collections.synchronizedList(new ArrayList<>());

	@BeforeClass
	public static void setupOnce() throws NodeException {
		testContext.getContext().getTransaction().commit();

		// set systemuser password
		Trx.operate(() -> {
			SystemUser systemUser = TransactionManager.getCurrentTransaction().getObject(SystemUser.class, 1);
			update(systemUser, user -> {
				user.setPassword(SystemUserFactory.hashPassword(PASSWORD, user.getId()));
			});
		});
	}

	@Before
	public void setup() throws Exception {
		try (Trx trx = new Trx()) {
			new PackageResourceImpl().add(PACKAGE_NAME);
			trx.success();
		}
		filesRoot = new File(new File(syncContext.getPackagesRoot(), PACKAGE_NAME), mode);

		client = new OkHttpClient.Builder()
			.callTimeout(Duration.ofSeconds(10))
			.cookieJar(new CookieJar() {
				@Override
				public void saveFromResponse(HttpUrl url, List<Cookie> cookies) {
					storedCookies.addAll(cookies);
				}

				@Override
				public List<Cookie> loadForRequest(HttpUrl url) {
					return storedCookies;
				}
			})
			.build();

		login();
	}

	@Test
	public void testGetJsonFile() throws Exception {
		writeFile("sub/data.json", "{\"key\":\"value\"}");

		try (Response response = execute(new Request.Builder().url(fileUrl("sub/data.json")).get())) {
			assertThat(response.code()).as("Response code").isEqualTo(200);
			assertThat(response.body().string()).as("Response body").isEqualTo("{\"key\":\"value\"}");
		}
	}

	@Test
	public void testGetXmlFile() throws Exception {
		writeFile("sub/data.xml", "<data/>");

		try (Response response = execute(new Request.Builder().url(fileUrl("sub/data.xml")).get())) {
			assertThat(response.code()).as("Response code").isEqualTo(200);
			assertThat(response.body().string()).as("Response body").isEqualTo("<data/>");
		}
	}

	@Test
	public void testDeleteJsonFile() throws Exception {
		writeFile("sub/data.json", "{}");

		try (Response response = execute(new Request.Builder().url(fileUrl("sub/data.json")).delete())) {
			assertThat(response.code()).as("Response code").isEqualTo(204);
		}

		assertThat(new File(filesRoot, "sub/data.json")).doesNotExist();
	}

	/**
	 * Test uploading into a directory with a name ending with ".json"
	 */
	@Test
	public void testSaveFileIntoJsonDirectory() throws Exception {
		RequestBody body = new MultipartBody.Builder()
			.setType(MultipartBody.FORM)
			.addFormDataPart("file", "data.txt", RequestBody.create("content", MediaType.get("application/octet-stream")))
			.build();

		try (Response response = execute(new Request.Builder().url(fileUrl("dir.json")).post(body))) {
			assertThat(response.code()).as("Response code").isEqualTo(201);
		}

		assertThat(new File(filesRoot, "dir.json/data.txt")).as("Uploaded file").hasContent("content");
	}

	/**
	 * Test that the extension is still used for content negotiation (and removed from the path) for other endpoints
	 */
	@Test
	public void testExtensionForOtherEndpoint() throws Exception {
		HttpUrl url = HttpUrl.get(String.format("http://localhost:%d/rest/devtools/packages/%s.json", OSSRunner.getPort(), PACKAGE_NAME));
		try (Response response = execute(new Request.Builder().url(url).get())) {
			assertThat(response.code()).as("Response code").isEqualTo(200);
			assertThat(response.header("Content-Type")).as("Content-Type").startsWith("application/json");
			assertThat(mapper.readTree(response.body().string()).path("name").asText()).as("Package name").isEqualTo(PACKAGE_NAME);
		}
	}

	/**
	 * Log in as the system user
	 * @throws IOException
	 */
	private void login() throws IOException {
		LoginRequest loginRequest = new LoginRequest();
		loginRequest.setLogin("system");
		loginRequest.setPassword(PASSWORD);

		Request request = new Request.Builder()
			.url(String.format("http://localhost:%d/rest/auth/login", OSSRunner.getPort()))
			.post(RequestBody.create(mapper.writeValueAsString(loginRequest), MediaType.get("application/json")))
			.build();
		try (Response response = client.newCall(request).execute()) {
			assertThat(response.code()).as("Login response code").isEqualTo(200);
		}
	}

	/**
	 * Get the URL of the file with given path in the tested files storage
	 * @param path file path
	 * @return URL
	 */
	private HttpUrl fileUrl(String path) {
		return HttpUrl.get(String.format("http://localhost:%d/rest/devtools/packages/%s/%s/%s", OSSRunner.getPort(), PACKAGE_NAME, mode, path));
	}

	private Response execute(Request.Builder requestBuilder) throws IOException {
		return client.newCall(requestBuilder.build()).execute();
	}

	private void writeFile(String relativePath, String content) throws IOException {
		File file = new File(filesRoot, relativePath);
		Files.createDirectories(file.getParentFile().toPath());
		Files.write(file.toPath(), content.getBytes(StandardCharsets.UTF_8));
	}
}
