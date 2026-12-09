package com.gentics.contentnode.tests.devtools;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.tests.assertj.GCNAssertions.assertThat;
import static com.gentics.contentnode.tests.utils.Builder.create;
import static com.gentics.contentnode.tests.utils.Builder.update;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.List;

import jakarta.ws.rs.client.Entity;
import jakarta.ws.rs.client.WebTarget;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

import org.glassfish.jersey.media.multipart.FormDataBodyPart;
import org.glassfish.jersey.media.multipart.FormDataContentDisposition;
import org.glassfish.jersey.media.multipart.FormDataMultiPart;
import org.junit.Before;
import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.RuleChain;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.devtools.PackageSynchronizer;
import com.gentics.contentnode.etc.Feature;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.factory.object.SystemUserFactory;
import com.gentics.contentnode.object.SystemUser;
import com.gentics.contentnode.object.UserGroup;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.Permissions;
import com.gentics.contentnode.rest.client.exceptions.RestException;
import com.gentics.contentnode.rest.model.devtools.PackageFile;
import com.gentics.contentnode.rest.model.perm.PermType;
import com.gentics.contentnode.rest.model.response.GenericResponse;
import com.gentics.contentnode.rest.model.response.devtools.PackageFileListResponse;
import com.gentics.contentnode.rest.resource.impl.devtools.PackageResourceImpl;
import com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.GCNFeature;
import com.gentics.contentnode.testutils.RESTAppContext;
import com.gentics.contentnode.testutils.RESTAppContext.LoggedInClient;

/**
 * Test cases for the permissions "readprivatefiles" and "updateprivatefiles", which are required (in addition to the
 * permissions on the devtool packages) for managing the files-private storage of a devtool package.
 */
@GCNFeature(set = { Feature.DEVTOOLS })
public class PackageResourceFilesPermissionTest {
	private final static String PACKAGE_NAME = "testpackage";

	private final static String LOGIN = "privatefilesuser";

	private final static String PASSWORD = "password";

	private static DBTestContext testContext = new DBTestContext();

	private static RESTAppContext restContext = new RESTAppContext();

	@ClassRule
	public static RuleChain chain = RuleChain.outerRule(testContext).around(restContext);

	@Rule
	public PackageSynchronizerContext syncContext = new PackageSynchronizerContext();

	private static UserGroup testGroup;

	private File packageRoot;

	private File privateFilesRoot;

	@BeforeClass
	public static void setupOnce() throws NodeException {
		testContext.getContext().getTransaction().commit();

		testGroup = create(UserGroup.class, create -> {
			create.setName("Private Files Testgroup");
			create.setMotherId(ContentNodeTestDataUtils.NODE_GROUP_ID);
		}).build();

		SystemUser testUser = create(SystemUser.class, create -> {
			create.setLogin(LOGIN);
			create.setActive(true);
			create.getUserGroups().add(testGroup);
		}).build();

		update(testUser, update -> {
			update.setPassword(SystemUserFactory.hashPassword(PASSWORD, update.getId()));
		}).build();
	}

	@Before
	public void setup() throws Exception {
		try (Trx trx = new Trx()) {
			new PackageResourceImpl().add(PACKAGE_NAME);
			trx.success();
		}
		packageRoot = new File(syncContext.getPackagesRoot(), PACKAGE_NAME);
		privateFilesRoot = new File(packageRoot, PackageSynchronizer.FILES_PRIVATE_DIR);
	}

	/**
	 * Test that all requests for files-private are denied without the permissions for private files
	 */
	@Test
	public void testNoPrivateFilesPermissions() throws Exception {
		setPackagePermissions();
		writeFile(privateFilesRoot, "a.txt", "a");

		try (LoggedInClient client = restContext.client(LOGIN, PASSWORD)) {
			assertForbidden(listFiles(client, PackageSynchronizer.FILES_PRIVATE_DIR));
			assertForbidden(getFile(client, PackageSynchronizer.FILES_PRIVATE_DIR, "a.txt"));
			assertForbidden(saveFile(client, PackageSynchronizer.FILES_PRIVATE_DIR, "a.txt", "changed"));
			assertForbidden(deleteFile(client, PackageSynchronizer.FILES_PRIVATE_DIR, "a.txt"));
		}

		assertThat(readFile(privateFilesRoot, "a.txt")).isEqualTo("a");
	}

	/**
	 * Test that the permission "readprivatefiles" allows listing and loading, but not uploading and deleting files-private
	 */
	@Test
	public void testReadPrivateFilesPermission() throws Exception {
		setPackagePermissions(PermType.readprivatefiles);
		writeFile(privateFilesRoot, "a.txt", "a");

		try (LoggedInClient client = restContext.client(LOGIN, PASSWORD)) {
			Response response = listFiles(client, PackageSynchronizer.FILES_PRIVATE_DIR);
			assertThat(response.getStatus()).isEqualTo(Response.Status.OK.getStatusCode());
			assertThat(response.readEntity(PackageFileListResponse.class).getItems()).extracting(PackageFile::getPath).containsExactly("a.txt");

			response = getFile(client, PackageSynchronizer.FILES_PRIVATE_DIR, "a.txt");
			assertThat(response.getStatus()).isEqualTo(Response.Status.OK.getStatusCode());
			assertThat(response.readEntity(String.class)).isEqualTo("a");

			assertForbidden(saveFile(client, PackageSynchronizer.FILES_PRIVATE_DIR, "a.txt", "changed"));
			assertForbidden(deleteFile(client, PackageSynchronizer.FILES_PRIVATE_DIR, "a.txt"));
		}

		assertThat(readFile(privateFilesRoot, "a.txt")).isEqualTo("a");
	}

	/**
	 * Test that the permission "updateprivatefiles" allows uploading and deleting, but not listing and loading files-private
	 */
	@Test
	public void testUpdatePrivateFilesPermission() throws Exception {
		setPackagePermissions(PermType.updateprivatefiles);
		writeFile(privateFilesRoot, "todelete.txt", "bye");

		try (LoggedInClient client = restContext.client(LOGIN, PASSWORD)) {
			assertForbidden(listFiles(client, PackageSynchronizer.FILES_PRIVATE_DIR));
			assertForbidden(getFile(client, PackageSynchronizer.FILES_PRIVATE_DIR, "todelete.txt"));

			assertThat(saveFile(client, PackageSynchronizer.FILES_PRIVATE_DIR, "new.txt", "new content").getStatus())
					.isEqualTo(Response.Status.CREATED.getStatusCode());
			assertThat(deleteFile(client, PackageSynchronizer.FILES_PRIVATE_DIR, "todelete.txt").getStatus())
					.isEqualTo(Response.Status.NO_CONTENT.getStatusCode());
		}

		assertThat(readFile(privateFilesRoot, "new.txt")).isEqualTo("new content");
		assertThat(new File(privateFilesRoot, "todelete.txt")).doesNotExist();
	}

	/**
	 * Test that both permissions together allow all requests for files-private
	 */
	@Test
	public void testAllPrivateFilesPermissions() throws Exception {
		setPackagePermissions(PermType.readprivatefiles, PermType.updateprivatefiles);

		try (LoggedInClient client = restContext.client(LOGIN, PASSWORD)) {
			assertThat(saveFile(client, PackageSynchronizer.FILES_PRIVATE_DIR, "a.txt", "a").getStatus())
					.isEqualTo(Response.Status.CREATED.getStatusCode());

			Response response = listFiles(client, PackageSynchronizer.FILES_PRIVATE_DIR);
			assertThat(response.getStatus()).isEqualTo(Response.Status.OK.getStatusCode());
			assertThat(response.readEntity(PackageFileListResponse.class).getItems()).extracting(PackageFile::getPath).containsExactly("a.txt");

			response = getFile(client, PackageSynchronizer.FILES_PRIVATE_DIR, "a.txt");
			assertThat(response.getStatus()).isEqualTo(Response.Status.OK.getStatusCode());
			assertThat(response.readEntity(String.class)).isEqualTo("a");

			assertThat(deleteFile(client, PackageSynchronizer.FILES_PRIVATE_DIR, "a.txt").getStatus())
					.isEqualTo(Response.Status.NO_CONTENT.getStatusCode());
		}

		assertThat(new File(privateFilesRoot, "a.txt")).doesNotExist();
	}

	/**
	 * Test that the files storages files and files-internal do not require the permissions for private files
	 */
	@Test
	public void testOtherStoragesWithoutPrivateFilesPermissions() throws Exception {
		setPackagePermissions();

		for (String mode : Arrays.asList(PackageSynchronizer.FILES_DIR, PackageSynchronizer.FILES_INTERNAL_DIR)) {
			File filesRoot = new File(packageRoot, mode);
			writeFile(filesRoot, "todelete.txt", "bye");

			try (LoggedInClient client = restContext.client(LOGIN, PASSWORD)) {
				assertThat(saveFile(client, mode, "a.txt", "a").getStatus()).as("Save status for " + mode)
						.isEqualTo(Response.Status.CREATED.getStatusCode());

				Response response = listFiles(client, mode);
				assertThat(response.getStatus()).as("List status for " + mode).isEqualTo(Response.Status.OK.getStatusCode());
				assertThat(response.readEntity(PackageFileListResponse.class).getItems()).as("Files in " + mode)
						.extracting(PackageFile::getPath).containsExactly("a.txt", "todelete.txt");

				response = getFile(client, mode, "a.txt");
				assertThat(response.getStatus()).as("Get status for " + mode).isEqualTo(Response.Status.OK.getStatusCode());
				assertThat(response.readEntity(String.class)).as("Content in " + mode).isEqualTo("a");

				assertThat(deleteFile(client, mode, "todelete.txt").getStatus()).as("Delete status for " + mode)
						.isEqualTo(Response.Status.NO_CONTENT.getStatusCode());
			}

			assertThat(new File(filesRoot, "todelete.txt")).as("Deleted file in " + mode).doesNotExist();
		}
	}

	/**
	 * Set the permissions of the test group, so that it can access the devtool packages with the given additional permissions
	 * @param additionalPerms additional permissions on the devtool packages
	 * @throws NodeException
	 */
	private void setPackagePermissions(PermType... additionalPerms) throws NodeException {
		operate(() -> {
			List<UserGroup> groups = Arrays.asList(testGroup);

			PermHandler.setPermissions(PermHandler.TYPE_ADMIN, groups,
					Permissions.toString(Permissions.set(Permissions.get(), PermType.read)));
			PermHandler.setPermissions(PermHandler.TYPE_CONADMIN, groups,
					Permissions.toString(Permissions.set(Permissions.get(), PermType.read)));
			PermHandler.setPermissions(PermHandler.TYPE_DEVTOOLS_PACKAGES, groups,
					Permissions.toString(Permissions.set(Permissions.set(Permissions.get(), PermType.read), additionalPerms)));
		});
	}

	/**
	 * Get the web target of the given files storage of the test package
	 * @param client logged in client
	 * @param mode files storage
	 * @return web target
	 * @throws RestException
	 */
	private WebTarget filesTarget(LoggedInClient client, String mode) throws RestException {
		return client.get().base().path("devtools").path("packages").path(PACKAGE_NAME).path(mode);
	}

	private Response listFiles(LoggedInClient client, String mode) throws RestException {
		return filesTarget(client, mode).request().get();
	}

	private Response getFile(LoggedInClient client, String mode, String path) throws RestException {
		return filesTarget(client, mode).path(path).request().get();
	}

	private Response saveFile(LoggedInClient client, String mode, String filename, String content) throws RestException, IOException {
		try (FormDataMultiPart multiPart = new FormDataMultiPart()) {
			multiPart.bodyPart(new FormDataBodyPart(FormDataContentDisposition.name("file").fileName(filename).build(), content,
					MediaType.APPLICATION_OCTET_STREAM_TYPE));
			return filesTarget(client, mode + "/").request().post(Entity.entity(multiPart, multiPart.getMediaType()));
		}
	}

	private Response deleteFile(LoggedInClient client, String mode, String path) throws RestException {
		return filesTarget(client, mode).path(path).request().delete();
	}

	/**
	 * Assert that the response is the 403 response for missing permissions on the private files of the test package
	 * @param response response
	 */
	private void assertForbidden(Response response) {
		assertThat(response.getStatus()).isEqualTo(Response.Status.FORBIDDEN.getStatusCode());
		assertThat(response.readEntity(GenericResponse.class).getResponseInfo().getResponseMessage()).contains("'" + PACKAGE_NAME + "'");
	}

	private void writeFile(File filesRoot, String relativePath, String content) throws IOException {
		File file = new File(filesRoot, relativePath);
		Files.createDirectories(file.getParentFile().toPath());
		Files.write(file.toPath(), content.getBytes(StandardCharsets.UTF_8));
	}

	private String readFile(File filesRoot, String relativePath) throws IOException {
		return new String(Files.readAllBytes(new File(filesRoot, relativePath).toPath()), StandardCharsets.UTF_8);
	}
}
