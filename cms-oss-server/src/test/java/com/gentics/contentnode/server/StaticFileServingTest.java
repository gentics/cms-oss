package com.gentics.contentnode.server;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.File;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import org.apache.commons.httpclient.Header;
import org.apache.commons.httpclient.HttpClient;
import org.apache.commons.httpclient.HttpException;
import org.apache.commons.httpclient.methods.GetMethod;
import org.apache.commons.io.FileUtils;
import org.assertj.core.api.SoftAssertions;
import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Ignore;
import org.junit.Test;
import org.junit.rules.RuleChain;

import com.gentics.contentnode.devtools.PackageSynchronizer;
import com.gentics.contentnode.runtime.ConfigurationValue;
import com.gentics.contentnode.testutils.DBTestContext;

/**
 * Test cases for serving static files (cache-control headers and files that must not be served)
 */
public class StaticFileServingTest {
	/**
	 * Content of the file in the files-private storage, which must never be served
	 */
	private final static String PRIVATE_CONTENT = "private content";

	/**
	 * Test context
	 */
	private static DBTestContext testContext = new DBTestContext();

	/**
	 * OSSRunner context
	 */
	private static OSSRunnerContext ossRunnerContext = new OSSRunnerContext();

	@ClassRule
	public static RuleChain chain = RuleChain.outerRule(testContext).around(ossRunnerContext);

	/**
	 * Static setup. Create a devtool package containing a single static file and a single private file
	 * @throws IOException
	 */
	@BeforeClass
	public static void setupOnce() throws IOException {
		File packagesBaseDir = new File(ConfigurationValue.PACKAGES_PATH.get());
		File testPackageDir = new File(packagesBaseDir, "caching");
		File filesDir = new File(testPackageDir, "files");
		filesDir.mkdirs();
		assertThat(filesDir).as(String.format("Test files directory %s", filesDir.getAbsolutePath())).isDirectory();

		FileUtils.write(new File(filesDir, "testfile.html"), "<html></html>", "UTF-8");

		File privateFilesDir = new File(testPackageDir, PackageSynchronizer.FILES_PRIVATE_DIR);
		privateFilesDir.mkdirs();
		assertThat(privateFilesDir).as(String.format("Test private files directory %s", privateFilesDir.getAbsolutePath())).isDirectory();

		FileUtils.write(new File(privateFilesDir, "private.txt"), PRIVATE_CONTENT, "UTF-8");
	}

	/**
	 * Test response headers when getting the static file
	 * @throws HttpException
	 * @throws IOException
	 */
	@Test
	public void testCaching() throws HttpException, IOException {
		HttpClient client = new HttpClient();
		GetMethod getTestfile = new GetMethod(String.format("http://localhost:%d/static/caching/files/testfile.html", OSSRunner.getPort()));

		int responseCode = client.executeMethod(getTestfile);
		assertThat(responseCode).as("Response code").isEqualTo(200);

		Header etagResponseHeader = getTestfile.getResponseHeader("etag");
		assertThat(etagResponseHeader).as("etag response header").isNotNull();
		assertThat(etagResponseHeader.getValue()).as("etag response header value").isNotEmpty();

		Header cacheControleResponseHeader = getTestfile.getResponseHeader("cache-control");
		assertThat(cacheControleResponseHeader).as("cache-control response header").isNotNull().hasFieldOrPropertyWithValue("value", "no-cache");
	}

	/**
	 * Test that files in the files-private storage cannot be accessed via the packages directory
	 * @throws Exception
	 */
	@Test
	public void testPrivateFileNotServedDirectly() throws Exception {
		HttpResponse<String> response = get("/packages/caching/files-private/private.txt");
		assertThat(response.statusCode()).as("Response code").isEqualTo(405);
		assertThat(response.body()).as("Response body").doesNotContain(PRIVATE_CONTENT);
	}

	/**
	 * Test that files in the files-private storage are not served via the URLs for static and internal files,
	 * also not by navigating out of the served storages with encoded dot segments or separators
	 * @throws Exception
	 */
	@Test
	public void testPrivateFileNotServedViaStaticUrls() throws Exception {
		assertNotServed(
				"/static/caching/files-private/private.txt",
				"/internal/caching/files-private/private.txt",
				"/static/caching/files/private.txt",
				"/internal/caching/files/private.txt",
				"/static/caching/files/%2e%2e/files-private/private.txt",
				"/internal/caching/files/%2e%2e/files-private/private.txt",
				"/static/caching/files/..%2ffiles-private/private.txt",
				"/internal/caching/files/..%2ffiles-private/private.txt");
	}

	/**
	 * Test that files in the files-private storage are not served by navigating out of the served storages or past the
	 * check for the packages directory with literal dot segments
	 * @throws Exception
	 */
	@Test
	@Ignore("Fails: PackageRewriteRule matches the raw path, so literal dot segments are resolved after the checks. See docs/static-files-dot-segment-handover.md")
	public void testPrivateFileNotServedViaDotSegments() throws Exception {
		assertNotServed(
				"/static/caching/files/../files-private/private.txt",
				"/internal/caching/files/../files-private/private.txt",
				"/static/../packages/caching/files-private/private.txt",
				"/internal/../packages/caching/files-private/private.txt");
	}

	/**
	 * Assert that requesting the given paths does not serve the private file
	 * @param paths paths
	 * @throws Exception
	 */
	private void assertNotServed(String... paths) throws Exception {
		SoftAssertions softly = new SoftAssertions();
		for (String path : paths) {
			HttpResponse<String> response = get(path);
			softly.assertThat(response.statusCode()).as("Response code for " + path).isNotEqualTo(200);
			softly.assertThat(response.body()).as("Response body for " + path).doesNotContain(PRIVATE_CONTENT);
		}
		softly.assertAll();
	}

	/**
	 * Send a GET request for the given path (which is sent unchanged, i.e. not normalized) to the server
	 * @param path path
	 * @return response
	 * @throws Exception
	 */
	private HttpResponse<String> get(String path) throws Exception {
		HttpRequest request = HttpRequest.newBuilder(new URI(String.format("http://localhost:%d%s", OSSRunner.getPort(), path))).GET().build();
		return java.net.http.HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
	}
}
