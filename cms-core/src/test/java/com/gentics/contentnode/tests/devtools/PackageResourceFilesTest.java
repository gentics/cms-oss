package com.gentics.contentnode.tests.devtools;

import static com.gentics.contentnode.tests.assertj.GCNAssertions.assertThat;
import static com.gentics.contentnode.tests.assertj.GCNAssertions.assertThatThrownBy;
import static org.junit.runners.Parameterized.Parameters;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import jakarta.ws.rs.core.Response;

import org.glassfish.jersey.media.multipart.MultiPart;
import org.junit.Before;
import org.junit.ClassRule;
import org.junit.Rule;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.junit.runners.Parameterized;
import org.junit.runners.Parameterized.Parameter;

import com.gentics.contentnode.devtools.PackageSynchronizer;
import com.gentics.contentnode.etc.Feature;
import com.gentics.contentnode.exception.InvalidRequestException;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.rest.exceptions.EntityNotFoundException;
import com.gentics.contentnode.rest.model.devtools.PackageFile;
import com.gentics.contentnode.rest.model.response.devtools.PackageFileListResponse;
import com.gentics.contentnode.rest.resource.devtools.PackageResource;
import com.gentics.contentnode.rest.resource.impl.devtools.PackageResourceImpl;
import com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.GCNFeature;

/**
 * Test cases for managing the files, files-internal and files-private storages of a devtool package. Parameterized to run the
 * same set of checks against all storages, which are selected by the mode parameter of the REST methods.
 */
@RunWith(Parameterized.class)
@GCNFeature(set = { Feature.DEVTOOLS })
public class PackageResourceFilesTest {
	private final static String PACKAGE_NAME = "testpackage";

	@Parameters(name = "{0}")
	public static Collection<Object[]> data() {
		return Arrays.asList(new Object[] { PackageSynchronizer.FILES_DIR }, new Object[] { PackageSynchronizer.FILES_INTERNAL_DIR },
				new Object[] { PackageSynchronizer.FILES_PRIVATE_DIR });
	}

	@Parameter(0)
	public String mode;

	@ClassRule
	public static DBTestContext testContext = new DBTestContext();

	@Rule
	public PackageSynchronizerContext syncContext = new PackageSynchronizerContext();

	private PackageResource resource;

	private File filesRoot;

	@Before
	public void setup() throws Exception {
		try (Trx trx = new Trx()) {
			new PackageResourceImpl().add(PACKAGE_NAME);
			trx.success();
		}
		resource = new PackageResourceImpl();
		filesRoot = new File(new File(syncContext.getPackagesRoot(), PACKAGE_NAME), mode);
	}

	@Test
	public void testListFilesEmpty() throws Exception {
		try (Trx trx = new Trx()) {
			PackageFileListResponse response = resource.listFiles(PACKAGE_NAME, mode, "");
			assertThat(response.getItems()).isEmpty();
			trx.success();
		}
	}

	@Test
	public void testListFilesFlat() throws Exception {
		writeFile("a.txt", "a");
		writeFile("b.txt", "b");
		Files.createDirectories(filesRoot.toPath().resolve("sub"));

		try (Trx trx = new Trx()) {
			PackageFileListResponse response = resource.listFiles(PACKAGE_NAME, mode, "");
			List<PackageFile> files = response.getItems();

			assertThat(files).hasSize(3);
			// directories are sorted first, then alphabetically by name
			assertThat(files.get(0).getName()).isEqualTo("sub");
			assertThat(files.get(0).isDirectory()).isTrue();
			assertThat(files.get(1).getName()).isEqualTo("a.txt");
			assertThat(files.get(1).isDirectory()).isFalse();
			assertThat(files.get(1).getSize()).isEqualTo(1L);
			assertThat(files.get(1).getPath()).isEqualTo("a.txt");
			assertThat(files.get(2).getName()).isEqualTo("b.txt");
			trx.success();
		}
	}

	@Test
	public void testListFilesSubdirectory() throws Exception {
		Files.createDirectories(filesRoot.toPath().resolve("sub"));
		writeFile("sub/nested.txt", "nested");
		writeFile("top.txt", "top");

		try (Trx trx = new Trx()) {
			PackageFileListResponse response = resource.listFiles(PACKAGE_NAME, mode, "sub");
			assertThat(response.getItems()).hasSize(1);
			assertThat(response.getItems().get(0).getName()).isEqualTo("nested.txt");
			assertThat(response.getItems().get(0).getPath()).isEqualTo("sub/nested.txt");
			trx.success();
		}
	}

	@Test(expected = EntityNotFoundException.class)
	public void testListFilesNonExistentPath() throws Exception {
		try (Trx trx = new Trx()) {
			resource.listFiles(PACKAGE_NAME, mode, "doesnotexist");
			trx.success();
		}
	}

	@Test(expected = InvalidRequestException.class)
	public void testListFilesPathIsFile() throws Exception {
		writeFile("a.txt", "a");
		try (Trx trx = new Trx()) {
			resource.listFiles(PACKAGE_NAME, mode, "a.txt");
			trx.success();
		}
	}

	@Test(expected = InvalidRequestException.class)
	public void testListFilesPathTraversal() throws Exception {
		try (Trx trx = new Trx()) {
			resource.listFiles(PACKAGE_NAME, mode, "../../etc");
			trx.success();
		}
	}

	@Test(expected = EntityNotFoundException.class)
	public void testListFilesMissingPackage() throws Exception {
		try (Trx trx = new Trx()) {
			resource.listFiles("doesnotexist", mode, "");
			trx.success();
		}
	}

	@Test
	public void testGetFileHappyPath() throws Exception {
		writeFile("data.bin", "hello world");

		try (Trx trx = new Trx()) {
			Response response = resource.getFile(PACKAGE_NAME, mode, "data.bin");
			assertThat(response.getStatus()).isEqualTo(Response.Status.OK.getStatusCode());
			File entity = (File) response.getEntity();
			assertThat(new String(Files.readAllBytes(entity.toPath()), StandardCharsets.UTF_8)).isEqualTo("hello world");
			trx.success();
		}
	}

	@Test(expected = EntityNotFoundException.class)
	public void testGetFileMissingFile() throws Exception {
		try (Trx trx = new Trx()) {
			resource.getFile(PACKAGE_NAME, mode, "doesnotexist.txt");
			trx.success();
		}
	}

	@Test(expected = EntityNotFoundException.class)
	public void testGetFilePathIsDirectory() throws Exception {
		Files.createDirectories(filesRoot.toPath().resolve("sub"));
		try (Trx trx = new Trx()) {
			resource.getFile(PACKAGE_NAME, mode, "sub");
			trx.success();
		}
	}

	@Test(expected = InvalidRequestException.class)
	public void testGetFilePathTraversal() throws Exception {
		try (Trx trx = new Trx()) {
			resource.getFile(PACKAGE_NAME, mode, "../../etc/passwd");
			trx.success();
		}
	}

	@Test(expected = EntityNotFoundException.class)
	public void testGetFileMissingPackage() throws Exception {
		try (Trx trx = new Trx()) {
			resource.getFile("doesnotexist", mode, "a.txt");
			trx.success();
		}
	}

	@Test
	public void testSaveFileCreate() throws Exception {
		MultiPart multiPart = ContentNodeTestDataUtils.createPackageFileUploadMultiPart(Map.of("new.txt", "hello"));
		try (Trx trx = new Trx()) {
			Response response = resource.saveFile(PACKAGE_NAME, mode, "sub", multiPart);
			assertThat(response.getStatus()).isEqualTo(Response.Status.CREATED.getStatusCode());
			trx.success();
		}

		File savedFile = new File(filesRoot, "sub/new.txt");
		assertThat(savedFile).exists();
		assertThat(new String(Files.readAllBytes(savedFile.toPath()), StandardCharsets.UTF_8)).isEqualTo("hello");
	}

	@Test
	public void testSaveFileOverwrite() throws Exception {
		writeFile("existing.txt", "old content");

		MultiPart multiPart = ContentNodeTestDataUtils.createPackageFileUploadMultiPart(Map.of("existing.txt", "new content"));
		try (Trx trx = new Trx()) {
			Response response = resource.saveFile(PACKAGE_NAME, mode, "", multiPart);
			assertThat(response.getStatus()).isEqualTo(Response.Status.CREATED.getStatusCode());
			trx.success();
		}

		File savedFile = new File(filesRoot, "existing.txt");
		assertThat(new String(Files.readAllBytes(savedFile.toPath()), StandardCharsets.UTF_8)).isEqualTo("new content");
	}

	@Test
	public void testSaveMultipleFiles() throws Exception {
		Map<String, String> files = new LinkedHashMap<>();
		files.put("a.txt", "content a");
		files.put("b.txt", "content b");
		files.put("c.bin", "content c");
		MultiPart multiPart = ContentNodeTestDataUtils.createPackageFileUploadMultiPart(files);
		try (Trx trx = new Trx()) {
			Response response = resource.saveFile(PACKAGE_NAME, mode, "sub/deeper", multiPart);
			assertThat(response.getStatus()).isEqualTo(Response.Status.CREATED.getStatusCode());
			trx.success();
		}

		for (Map.Entry<String, String> entry : files.entrySet()) {
			File savedFile = new File(filesRoot, "sub/deeper/" + entry.getKey());
			assertThat(new String(Files.readAllBytes(savedFile.toPath()), StandardCharsets.UTF_8)).isEqualTo(entry.getValue());
		}
	}

	@Test(expected = InvalidRequestException.class)
	public void testSaveFilePathIsFile() throws Exception {
		writeFile("a.txt", "a");
		MultiPart multiPart = ContentNodeTestDataUtils.createPackageFileUploadMultiPart(Map.of("new.txt", "data"));
		try (Trx trx = new Trx()) {
			resource.saveFile(PACKAGE_NAME, mode, "a.txt", multiPart);
			trx.success();
		}
	}

	@Test(expected = InvalidRequestException.class)
	public void testSaveFilePathTraversal() throws Exception {
		MultiPart multiPart = ContentNodeTestDataUtils.createPackageFileUploadMultiPart(Map.of("passwd", "data"));
		try (Trx trx = new Trx()) {
			resource.saveFile(PACKAGE_NAME, mode, "../../etc", multiPart);
			trx.success();
		}
	}

	@Test(expected = EntityNotFoundException.class)
	public void testSaveFileMissingPackage() throws Exception {
		MultiPart multiPart = ContentNodeTestDataUtils.createPackageFileUploadMultiPart(Map.of("a.txt", "data"));
		try (Trx trx = new Trx()) {
			resource.saveFile("doesnotexist", mode, "", multiPart);
			trx.success();
		}
	}

	@Test
	public void testSaveFileNoBodyParts() throws Exception {
		assertSaveRejected("", new MultiPart());
	}

	@Test
	public void testSaveFileWithoutFilename() throws Exception {
		MultiPart multiPart = ContentNodeTestDataUtils.createPackageFileUploadMultiPart(Map.of("valid.txt", "data"))
				.bodyPart(ContentNodeTestDataUtils.createformDataBodyPart("form-data; name=\"description\"", "no file", null));
		assertSaveRejected("", multiPart);
	}

	@Test
	public void testSaveFileFilenameWithSlash() throws Exception {
		assertSaveRejected("", uploadWithInvalidFile("sub/b.txt"));
	}

	@Test
	public void testSaveFileFilenameWithBackslash() throws Exception {
		assertSaveRejected("", uploadWithInvalidFile("sub\\b.txt"));
	}

	@Test
	public void testSaveFileFilenameDotDot() throws Exception {
		assertSaveRejected("", uploadWithInvalidFile(".."));
	}

	@Test
	public void testSaveFileDuplicateFilename() throws Exception {
		MultiPart multiPart = ContentNodeTestDataUtils.createPackageFileUploadMultiPart(Map.of("a.txt", "first"))
				.bodyPart(ContentNodeTestDataUtils.createPackageFileUploadMultiPart(Map.of("a.txt", "second")).getBodyParts().get(0));
		assertSaveRejected("", multiPart);
	}

	@Test
	public void testSaveFileFilenameIsDirectory() throws Exception {
		Files.createDirectories(filesRoot.toPath().resolve("sub"));
		Map<String, String> files = new LinkedHashMap<>();
		files.put("valid.txt", "data");
		files.put("sub", "data");
		assertSaveRejected("", ContentNodeTestDataUtils.createPackageFileUploadMultiPart(files));
	}

	/**
	 * Create an upload with a valid file, followed by a file with the given (invalid) filename
	 * @param invalidFilename invalid filename
	 * @return multi part object
	 */
	private MultiPart uploadWithInvalidFile(String invalidFilename) {
		Map<String, String> files = new LinkedHashMap<>();
		files.put("valid.txt", "data");
		files.put(invalidFilename, "data");
		return ContentNodeTestDataUtils.createPackageFileUploadMultiPart(files);
	}

	/**
	 * Assert that uploading the given multi part object into the given directory is rejected as invalid request and
	 * that nothing is written into the files storage
	 * @param path directory path
	 * @param multiPart multi part object
	 */
	private void assertSaveRejected(String path, MultiPart multiPart) throws Exception {
		try (Trx trx = new Trx()) {
			assertThatThrownBy(() -> resource.saveFile(PACKAGE_NAME, mode, path, multiPart)).isInstanceOf(InvalidRequestException.class);
			trx.success();
		}

		assertThat(new File(filesRoot, "valid.txt")).doesNotExist();
		assertThat(new File(filesRoot, "a.txt")).doesNotExist();
	}

	@Test
	public void testDeleteFileHappyPath() throws Exception {
		writeFile("todelete.txt", "bye");

		try (Trx trx = new Trx()) {
			Response response = resource.deleteFile(PACKAGE_NAME, mode, "todelete.txt", false);
			assertThat(response.getStatus()).isEqualTo(Response.Status.NO_CONTENT.getStatusCode());
			trx.success();
		}

		assertThat(new File(filesRoot, "todelete.txt")).doesNotExist();
	}

	@Test(expected = EntityNotFoundException.class)
	public void testDeleteFileNonExistent() throws Exception {
		try (Trx trx = new Trx()) {
			resource.deleteFile(PACKAGE_NAME, mode, "doesnotexist.txt", false);
			trx.success();
		}
	}

	@Test
	public void testDeleteEmptyDirectory() throws Exception {
		Files.createDirectories(filesRoot.toPath().resolve("sub"));

		try (Trx trx = new Trx()) {
			Response response = resource.deleteFile(PACKAGE_NAME, mode, "sub", false);
			assertThat(response.getStatus()).isEqualTo(Response.Status.NO_CONTENT.getStatusCode());
			trx.success();
		}

		assertThat(new File(filesRoot, "sub")).doesNotExist();
	}

	@Test
	public void testDeleteNonEmptyDirectoryWithoutRecursive() throws Exception {
		writeFile("sub/a.txt", "a");

		try (Trx trx = new Trx()) {
			assertThatThrownBy(() -> resource.deleteFile(PACKAGE_NAME, mode, "sub", false)).isInstanceOf(InvalidRequestException.class)
					.hasMessageContaining("recursive=true");
			trx.success();
		}

		assertThat(new File(filesRoot, "sub/a.txt")).hasContent("a");
	}

	@Test
	public void testDeleteNonEmptyDirectoryRecursive() throws Exception {
		writeFile("sub/a.txt", "a");
		writeFile("sub/nested/b.txt", "b");
		writeFile("sibling.txt", "sibling");

		try (Trx trx = new Trx()) {
			Response response = resource.deleteFile(PACKAGE_NAME, mode, "sub", true);
			assertThat(response.getStatus()).isEqualTo(Response.Status.NO_CONTENT.getStatusCode());
			trx.success();
		}

		assertThat(new File(filesRoot, "sub")).doesNotExist();
		assertThat(new File(filesRoot, "sibling.txt")).hasContent("sibling");
	}

	@Test
	public void testDeleteRoot() throws Exception {
		writeFile("a.txt", "a");

		try (Trx trx = new Trx()) {
			assertThatThrownBy(() -> resource.deleteFile(PACKAGE_NAME, mode, "", false)).isInstanceOf(InvalidRequestException.class);
			trx.success();
		}

		assertThat(new File(filesRoot, "a.txt")).hasContent("a");
	}

	@Test
	public void testDeleteRootRecursive() throws Exception {
		writeFile("a.txt", "a");

		try (Trx trx = new Trx()) {
			assertThatThrownBy(() -> resource.deleteFile(PACKAGE_NAME, mode, "/", true)).isInstanceOf(InvalidRequestException.class);
			trx.success();
		}

		assertThat(new File(filesRoot, "a.txt")).hasContent("a");
	}

	/**
	 * Test that deleting a directory recursively deletes symbolic links contained in it, but not the targets of the links
	 */
	@Test
	public void testDeleteRecursiveDoesNotFollowSymlinks() throws Exception {
		java.nio.file.Path outside = Files.createTempDirectory("outside");
		try {
			Files.write(outside.resolve("keep.txt"), "keep".getBytes(StandardCharsets.UTF_8));
			writeFile("sub/a.txt", "a");
			Files.createSymbolicLink(filesRoot.toPath().resolve("sub/link"), outside);

			try (Trx trx = new Trx()) {
				Response response = resource.deleteFile(PACKAGE_NAME, mode, "sub", true);
				assertThat(response.getStatus()).isEqualTo(Response.Status.NO_CONTENT.getStatusCode());
				trx.success();
			}

			assertThat(new File(filesRoot, "sub")).doesNotExist();
			assertThat(outside.resolve("keep.txt").toFile()).as("File in the link target").hasContent("keep");
		} finally {
			Files.deleteIfExists(outside.resolve("keep.txt"));
			Files.deleteIfExists(outside);
		}
	}

	@Test(expected = InvalidRequestException.class)
	public void testDeleteFilePathTraversal() throws Exception {
		try (Trx trx = new Trx()) {
			resource.deleteFile(PACKAGE_NAME, mode, "../../etc/passwd", false);
			trx.success();
		}
	}

	@Test(expected = EntityNotFoundException.class)
	public void testDeleteFileMissingPackage() throws Exception {
		try (Trx trx = new Trx()) {
			resource.deleteFile("doesnotexist", mode, "a.txt", false);
			trx.success();
		}
	}

	private void writeFile(String relativePath, String content) throws IOException {
		File file = new File(filesRoot, relativePath);
		Files.createDirectories(file.getParentFile().toPath());
		Files.write(file.toPath(), content.getBytes(StandardCharsets.UTF_8));
	}
}
