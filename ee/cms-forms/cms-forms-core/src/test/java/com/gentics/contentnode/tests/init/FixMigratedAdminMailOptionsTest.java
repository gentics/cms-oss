package com.gentics.contentnode.tests.init;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.getLanguage;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;

import org.junit.Before;
import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Test;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.init.FixMigratedAdminMailOptions;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.PublishTarget;
import com.gentics.contentnode.testutils.DBTestContext;

/**
 * Test for {@link FixMigratedAdminMailOptions}
 */
public class FixMigratedAdminMailOptionsTest {
	@ClassRule
	public static DBTestContext context = new DBTestContext();

	private final static String CORRECT = "controls/adminmail_migrated.json";

	private final static String WRONG = "controls/adminmail_migrated_wrong.json";

	private static Node node;

	private static ObjectMapper mapper = new ObjectMapper();

	@BeforeClass
	public static void setupOnce() throws NodeException {
		context.getContext().getTransaction().commit();
		node = supply(() -> createNode("node", "Node", PublishTarget.NONE, getLanguage("de"), getLanguage("en")));
	}

	@Before
	public void setup() throws NodeException {
		operate(() -> {
			DBUtils.update("DELETE FROM form");
			DBUtils.update("DELETE FROM form_nodeversion");
		});
	}

	/**
	 * Test that swapped options are corrected in the form and its versions
	 */
	@Test
	public void testFix() throws NodeException, IOException {
		int formId = createForm(getFile(WRONG).toString());
		int versionId = createFormVersion(formId, getFile(WRONG).toString());

		runJob();

		assertThat(getFormData(formId)).as("Form data").isEqualTo(getFile(CORRECT));
		assertThat(getVersionData(versionId)).as("Form version data").isEqualTo(getFile(CORRECT));
	}

	/**
	 * Test that running the job again does not swap the options back
	 */
	@Test
	public void testRepeatedFix() throws NodeException, IOException {
		int formId = createForm(getFile(WRONG).toString());

		runJob();
		runJob();

		assertThat(getFormData(formId)).as("Form data").isEqualTo(getFile(CORRECT));
	}

	/**
	 * Test that options are checked individually, so that manually corrected options are preserved
	 */
	@Test
	public void testPartiallyCorrected() throws NodeException, IOException {
		JsonNode data = getFile(WRONG);
		getOptions(data).set(1, getOptions(getFile(CORRECT)).get(1));
		int formId = createForm(data.toString());

		runJob();

		assertThat(getFormData(formId)).as("Form data").isEqualTo(getFile(CORRECT));
	}

	/**
	 * Test that the label is set for all form languages, if the address was not translated
	 */
	@Test
	public void testUntranslatedAddress() throws NodeException, IOException {
		JsonNode data = getFile(WRONG);
		getOptions(data).get(0).withObjectProperty("label").remove("en");
		int formId = createForm(data.toString());

		runJob();

		assertThat(getFormData(formId)).as("Form data").isEqualTo(getFile(CORRECT));
	}

	/**
	 * Test that options with lists of mail addresses are corrected
	 */
	@Test
	public void testMultipleAddresses() throws NodeException, IOException {
		String addresses = "admin1@green.mail, admin2@green.mail";
		JsonNode data = getFile(WRONG);
		getOptions(data).get(0).withObjectProperty("label").put("de", addresses).put("en", addresses);
		int formId = createForm(data.toString());

		runJob();

		JsonNode option = getOptions(getFormData(formId)).get(0);
		assertThat(option.path("value").asText()).as("Value").isEqualTo(addresses);
		assertThat(option.path("label").path("de").asText()).as("Label").isEqualTo("Admin 1");
	}

	/**
	 * Test that options without any mail address are not changed
	 */
	@Test
	public void testNoAddress() throws NodeException, IOException {
		JsonNode data = getFile(WRONG);
		getOptions(data).forEach(option -> option.withObjectProperty("label").put("de", "Eins").put("en", "One"));
		int formId = createForm(data.toString());

		runJob();

		assertThat(getFormData(formId)).as("Form data").isEqualTo(data);
	}

	/**
	 * Test that options of other elements are not changed, even if they contain mail addresses
	 */
	@Test
	public void testOtherElement() throws NodeException, IOException {
		String data = getFile(WRONG).toString().replace("\"type\":\"adminmail\"", "\"type\":\"catalog\"");
		int formId = createForm(data);

		runJob();

		assertThat(getFormData(formId)).as("Form data").isEqualTo(mapper.readTree(data));
	}

	/**
	 * Test that more forms than the batch size are handled, including correct ones (which must not end in an endless loop)
	 */
	@Test(timeout = 60_000)
	public void testBatches() throws NodeException, IOException {
		for (int i = 0; i < 120; i++) {
			createForm(getFile(CORRECT).toString());
		}
		int formId = createForm(getFile(WRONG).toString());

		runJob();

		assertThat(getFormData(formId)).as("Form data").isEqualTo(getFile(CORRECT));
	}

	private void runJob() throws NodeException {
		operate(() -> new FixMigratedAdminMailOptions().execute());
	}

	private int createForm(String data) throws NodeException {
		return supply(() -> DBUtils.executeInsert(
				"INSERT INTO form (name, description, folder_id, languages, data, formtype) VALUES (?, ?, ?, ?, ?, ?)",
				new Object[] { "Test Form", "", node.getFolder().getId(), "[\"de\", \"en\"]", data, "generic" }).get(0));
	}

	private int createFormVersion(int formId, String data) throws NodeException {
		return supply(() -> DBUtils.executeInsert(
				"INSERT INTO form_nodeversion (id, uuid, name, description, languages, data) VALUES (?, ?, ?, ?, ?, ?)",
				new Object[] { formId, "", "Test Form", "", "[\"de\", \"en\"]", data }).get(0));
	}

	private JsonNode getFormData(int formId) throws NodeException, IOException {
		return getData("SELECT data FROM form WHERE id = ?", formId);
	}

	private JsonNode getVersionData(int versionId) throws NodeException, IOException {
		return getData("SELECT data FROM form_nodeversion WHERE auto_id = ?", versionId);
	}

	private JsonNode getData(String sql, int id) throws NodeException, IOException {
		String data = supply(() -> DBUtils.select(sql, pst -> pst.setInt(1, id), rs -> {
			rs.next();
			return rs.getString("data");
		}));
		return mapper.readTree(data);
	}

	private ArrayNode getOptions(JsonNode data) {
		return (ArrayNode) data.at("/schema/properties/adminmail1/formGridOptions/selectOptions");
	}

	private JsonNode getFile(String path) throws IOException {
		try (InputStream in = getClass().getResourceAsStream(path)) {
			return mapper.readTree(in);
		}
	}
}
