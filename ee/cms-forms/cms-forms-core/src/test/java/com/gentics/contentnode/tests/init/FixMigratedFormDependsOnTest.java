package com.gentics.contentnode.tests.init;

import static com.gentics.contentnode.factory.Trx.operate;
import static com.gentics.contentnode.factory.Trx.supply;
import static com.gentics.contentnode.tests.utils.Builder.update;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.clear;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.create;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.createNode;
import static com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.getLanguage;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import org.junit.Before;
import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Test;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.etc.Feature;
import com.gentics.contentnode.init.FixMigratedFormDependsOn;
import com.gentics.contentnode.object.Form;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.tests.utils.ContentNodeTestDataUtils.PublishTarget;
import com.gentics.contentnode.tests.utils.FormTypeConfigurationModifier;
import com.gentics.contentnode.testutils.ConfigBy;
import com.gentics.contentnode.testutils.DBTestContext;
import com.gentics.contentnode.testutils.GCNFeature;

/**
 * Test for {@link FixMigratedFormDependsOn}
 */
@GCNFeature(set = { Feature.FORMS })
@ConfigBy(FormTypeConfigurationModifier.class)
public class FixMigratedFormDependsOnTest {
	@ClassRule
	public static DBTestContext context = new DBTestContext();

	protected static ObjectMapper mapper = new ObjectMapper();

	private static Node node;

	@BeforeClass
	public static void setupOnce() throws NodeException {
		context.getContext().getTransaction().commit();

		node = supply(() -> createNode("node", "Node", PublishTarget.NONE, getLanguage("de"), getLanguage("en")));
		node = update(node, n -> {
			n.activateFeature(Feature.FORMS);
		}).build();
	}

	@Before
	public void setup() throws NodeException {
		operate(() -> clear(node));
	}

	/**
	 * Test that dependsOn is replaced in the ui-schema and old-ui-schema of the form and all form versions
	 */
	@Test
	public void testFix() throws NodeException {
		int formId = createFormWithData(legacyData());

		assertThat(versionData(formId)).as("Form versions").isNotEmpty();

		operate(() -> new FixMigratedFormDependsOn().execute());

		assertThat(formData(formId)).as("Fixed form data").isEqualTo(fixedData());
		assertThat(versionData(formId)).as("Fixed form version data").isNotEmpty().allSatisfy(data -> {
			assertThat(data).isEqualTo(fixedData());
		});
	}

	/**
	 * Test that running the job a second time does not change anything
	 */
	@Test
	public void testIdempotent() throws NodeException {
		int formId = createFormWithData(legacyData());

		operate(() -> new FixMigratedFormDependsOn().execute());
		operate(() -> new FixMigratedFormDependsOn().execute());

		assertThat(formData(formId)).as("Fixed form data").isEqualTo(fixedData());
		assertThat(versionData(formId)).as("Fixed form version data").allSatisfy(data -> {
			assertThat(data).isEqualTo(fixedData());
		});
	}

	/**
	 * Test that forms without dependsOn in the formGridOptions are not modified
	 * (and the job terminates, even if "dependsOn" occurs somewhere else in the data)
	 */
	@Test
	public void testUnrelatedFormsAreUntouched() throws NodeException {
		ObjectNode noDependsOn = data(page(element("a", options("text"))), null);

		// "dependsOn" in other places than formGridOptions is not fixed
		ObjectNode otherDependsOn = data(page(element("b", options("text"))), null);
		otherDependsOn.withObjectProperty("schema").withObjectProperty("properties").withObjectProperty("b")
				.put("dependsOn", "something");
		otherDependsOn.withObjectProperty("ui-schema").put("dependsOn", "something");

		int noDependsOnId = createFormWithData(noDependsOn);
		int otherDependsOnId = createFormWithData(otherDependsOn);

		operate(() -> new FixMigratedFormDependsOn().execute());

		assertThat(formData(noDependsOnId)).as("Form without dependsOn").isEqualTo(noDependsOn);
		assertThat(formData(otherDependsOnId)).as("Form with other dependsOn").isEqualTo(otherDependsOn);
		assertThat(versionData(otherDependsOnId)).as("Form versions with other dependsOn").allSatisfy(data -> {
			assertThat(data).isEqualTo(otherDependsOn);
		});
	}

	/**
	 * Test that forms, which contain dependsOn only for elements with existing conditions, are not modified
	 */
	@Test
	public void testFormsWithExistingConditionsAreUntouched() throws NodeException {
		ObjectNode existing = mapper.createObjectNode().put("visible", false);
		existing.putObject("source").put("control", "a");
		ObjectNode data = data(page(element("b", options("text").put("dependsOn", "a").set("condition", existing))),
				page(element("c", options("text").put("dependsOn", "a").set("condition", existing.deepCopy()))));

		int formId = createFormWithData(data);

		operate(() -> new FixMigratedFormDependsOn().execute());

		assertThat(formData(formId)).as("Form with existing conditions").isEqualTo(data);
		assertThat(versionData(formId)).as("Form versions with existing conditions").isNotEmpty().allSatisfy(versionData -> {
			assertThat(versionData).isEqualTo(data);
		});
	}

	/**
	 * Test that more forms than the batch size are fixed
	 */
	@Test
	public void testMoreThanBatchSize() throws NodeException {
		List<Integer> formIds = new ArrayList<>();
		for (int i = 0; i < 105; i++) {
			formIds.add(createFormWithData(legacyData()));
		}

		operate(() -> new FixMigratedFormDependsOn().execute());

		for (int formId : formIds) {
			assertThat(formData(formId)).as("Fixed form data of " + formId).isEqualTo(fixedData());
		}
	}

	/**
	 * Test the transformation of an element with dependsOn
	 */
	@Test
	public void testCorrectSimple() {
		ObjectNode data = data(page(element("text", options("text").put("dependsOn", "control"))), null);

		assertThat(FixMigratedFormDependsOn.correctDependsOn(data)).as("Changed").isTrue();
		assertThat(data).isEqualTo(data(page(element("text", options("text").set("condition", visible("control")))), null));
	}

	/**
	 * Test that an existing condition is never updated or overridden (the element is left untouched)
	 */
	@Test
	public void testCorrectWithExistingCondition() {
		ObjectNode existing = mapper.createObjectNode().put("equals", "yes");
		existing.putObject("source").put("control", "answer");

		ObjectNode data = data(page(
				element("text", options("text").put("dependsOn", "control").set("condition", existing.deepCopy())),
				element("replacement", options("text").put("dependsOn", "control").put("replacementText", true)
						.set("condition", existing.deepCopy()))),
				page(element("old", options("text").put("dependsOn", "control").set("condition", existing.deepCopy()))));
		ObjectNode original = data.deepCopy();

		assertThat(FixMigratedFormDependsOn.correctDependsOn(data)).as("Changed").isFalse();
		assertThat(data).isEqualTo(original);
	}

	/**
	 * Test that a null condition is not considered an existing condition
	 */
	@Test
	public void testCorrectWithNullCondition() {
		ObjectNode data = data(page(element("text", options("text").put("dependsOn", "control").putNull("condition"))), null);

		assertThat(FixMigratedFormDependsOn.correctDependsOn(data)).as("Changed").isTrue();
		assertThat(data).isEqualTo(data(page(element("text", options("text").set("condition", visible("control")))), null));
	}

	/**
	 * Test that blank or invalid dependsOn values are removed without creating a condition
	 */
	@Test
	public void testCorrectBlankOrInvalid() {
		ObjectNode data = data(page(
				element("empty", options("text").put("dependsOn", "")),
				element("blank", options("text").put("dependsOn", "  ")),
				element("null", options("text").putNull("dependsOn")),
				element("number", options("text").put("dependsOn", 42))), null);

		assertThat(FixMigratedFormDependsOn.correctDependsOn(data)).as("Changed").isTrue();
		assertThat(data).isEqualTo(data(page(
				element("empty", options("text")),
				element("blank", options("text")),
				element("null", options("text")),
				element("number", options("text"))), null));
	}

	/**
	 * Test that elements with a truthy replacementText get a "not visible" condition
	 * (they are shown while the referenced control is not visible)
	 */
	@Test
	public void testCorrectReplacementText() {
		ObjectNode data = data(page(element("text", options("text").put("dependsOn", "control").put("replacementText", true))), null);

		assertThat(FixMigratedFormDependsOn.correctDependsOn(data)).as("Changed").isTrue();
		assertThat(data).isEqualTo(data(page(element("text",
				options("text").put("replacementText", true).set("condition", visible("control", false)))), null));
	}

	/**
	 * Test that the replacementText flag is evaluated like in JavaScript (truthy/falsy)
	 */
	@Test
	public void testCorrectReplacementTextTruthiness() {
		List<JsonNode> truthy = List.of(mapper.getNodeFactory().booleanNode(true), mapper.getNodeFactory().textNode("x"),
				mapper.getNodeFactory().numberNode(1), mapper.getNodeFactory().numberNode(-0.5), mapper.createObjectNode(),
				mapper.createArrayNode());
		List<JsonNode> falsy = List.of(mapper.getNodeFactory().booleanNode(false), mapper.getNodeFactory().textNode(""),
				mapper.getNodeFactory().numberNode(0), mapper.getNodeFactory().numberNode(0.0), mapper.getNodeFactory().nullNode());

		for (JsonNode value : truthy) {
			ObjectNode options = options("text").put("dependsOn", "control");
			options.set("replacementText", value);
			ObjectNode data = data(page(element("text", options)), null);
			FixMigratedFormDependsOn.correctDependsOn(data);
			assertThat(data.at("/ui-schema/pages/0/elements/0/formGridOptions/condition"))
					.as("condition for replacementText " + value).isEqualTo(visible("control", false));
		}

		for (JsonNode value : falsy) {
			ObjectNode options = options("text").put("dependsOn", "control");
			options.set("replacementText", value);
			ObjectNode data = data(page(element("text", options)), null);
			FixMigratedFormDependsOn.correctDependsOn(data);
			assertThat(data.at("/ui-schema/pages/0/elements/0/formGridOptions/condition"))
					.as("condition for replacementText " + value).isEqualTo(visible("control", true));
		}
	}

	/**
	 * Test that nothing is changed, if no element contains dependsOn
	 */
	@Test
	public void testCorrectNothingToDo() {
		ObjectNode data = data(page(element("text", options("text"))), page(element("other", options("spacer"))));
		ObjectNode original = data.deepCopy();

		assertThat(FixMigratedFormDependsOn.correctDependsOn(data)).as("Changed").isFalse();
		assertThat(data).isEqualTo(original);

		ObjectNode empty = mapper.createObjectNode();
		assertThat(FixMigratedFormDependsOn.correctDependsOn(empty)).as("Changed").isFalse();
		assertThat(empty).isEqualTo(mapper.createObjectNode());
	}

	/**
	 * Create a form and set the given data directly in the DB for the form and all its versions
	 * (simulating already migrated forms)
	 * @param data form data
	 * @return form ID
	 * @throws NodeException
	 */
	protected int createFormWithData(ObjectNode data) throws NodeException {
		Form form = supply(() -> create(Form.class, f -> {
			f.setFormType(FormTypeConfigurationModifier.GENERIC_TYPE);
			f.setFolderId(node.getFolder().getId());
			f.setName("Test Form");
			f.setLanguages(Arrays.asList("de", "en"));
		}));
		int formId = form.getId();

		operate(() -> {
			DBUtils.update("UPDATE form SET data = ? WHERE id = ?", data.toString(), formId);
			DBUtils.update("UPDATE form_nodeversion SET data = ? WHERE id = ?", data.toString(), formId);
		});
		return formId;
	}

	/**
	 * Get the form data from the DB
	 * @param formId form ID
	 * @return form data
	 * @throws NodeException
	 */
	protected JsonNode formData(int formId) throws NodeException {
		List<JsonNode> data = select("SELECT data FROM form WHERE id = ?", formId);
		assertThat(data).as("Form data").hasSize(1);
		return data.get(0);
	}

	/**
	 * Get the data of all form versions from the DB
	 * @param formId form ID
	 * @return list of form version data
	 * @throws NodeException
	 */
	protected List<JsonNode> versionData(int formId) throws NodeException {
		return select("SELECT data FROM form_nodeversion WHERE id = ?", formId);
	}

	protected List<JsonNode> select(String sql, int formId) throws NodeException {
		return supply(() -> DBUtils.select(sql, pst -> pst.setInt(1, formId), rs -> {
			List<JsonNode> tmp = new ArrayList<>();
			while (rs.next()) {
				try {
					tmp.add(mapper.readTree(rs.getString("data")));
				} catch (JsonProcessingException e) {
					throw new NodeException(e);
				}
			}
			return tmp;
		}));
	}

	/**
	 * Form data with legacy dependsOn in the ui-schema (also in nested elements) and the old-ui-schema
	 */
	protected static ObjectNode legacyData() {
		ObjectNode existing = mapper.createObjectNode().put("empty", false);
		existing.putObject("source").put("control", "input");

		return data(
				page(
					element("input", options("string")),
					element("text", options("text").put("dependsOn", "input")),
					element("spacer", options("spacer").put("dependsOn", "")),
					element("withCondition", options("text").put("dependsOn", "input").set("condition", existing)),
					element("replacement", options("text").put("dependsOn", "input").put("replacementText", true)),
					element("group", options("group").put("dependsOn", "input"),
							element("nested", options("text").put("dependsOn", "other")))),
				page(element("oldText", options("text").put("dependsOn", "input"))));
	}

	/**
	 * Expected fixed form data for {@link #legacyData()}
	 */
	protected static ObjectNode fixedData() {
		ObjectNode existing = mapper.createObjectNode().put("empty", false);
		existing.putObject("source").put("control", "input");

		return data(
				page(
					element("input", options("string")),
					element("text", options("text").set("condition", visible("input"))),
					element("spacer", options("spacer")),
					// existing conditions are never updated or overridden
					element("withCondition", options("text").put("dependsOn", "input").set("condition", existing)),
					element("replacement", options("text").put("replacementText", true).set("condition", visible("input", false))),
					element("group", options("group").set("condition", visible("input")),
							element("nested", options("text").set("condition", visible("other"))))),
				page(element("oldText", options("text").set("condition", visible("input")))));
	}

	/**
	 * Create form data
	 * @param uiSchemaPage page of the ui-schema
	 * @param oldUiSchemaPage optional page of the old-ui-schema
	 * @return form data
	 */
	protected static ObjectNode data(ObjectNode uiSchemaPage, ObjectNode oldUiSchemaPage) {
		ObjectNode data = mapper.createObjectNode();
		data.putObject("schema").putObject("properties");
		data.putObject("ui-schema").putArray("pages").add(uiSchemaPage);
		if (oldUiSchemaPage != null) {
			data.putObject("old-ui-schema").putArray("pages").add(oldUiSchemaPage);
		}
		return data;
	}

	protected static ObjectNode page(ObjectNode... elements) {
		ObjectNode page = mapper.createObjectNode();
		ArrayNode array = page.putArray("elements");
		Arrays.stream(elements).forEach(array::add);
		return page;
	}

	protected static ObjectNode element(String id, ObjectNode formGridOptions, ObjectNode... subElements) {
		ObjectNode element = mapper.createObjectNode().put("id", id);
		element.set("formGridOptions", formGridOptions);
		if (subElements.length > 0) {
			ArrayNode array = element.putArray("elements");
			Arrays.stream(subElements).forEach(array::add);
		}
		return element;
	}

	protected static ObjectNode options(String type) {
		return mapper.createObjectNode().put("type", type);
	}

	/**
	 * Expected visible-condition for the given control
	 */
	protected static ObjectNode visible(String control) {
		return visible(control, true);
	}

	/**
	 * Expected visible-condition for the given control and visible flag
	 */
	protected static ObjectNode visible(String control, boolean visible) {
		ObjectNode condition = mapper.createObjectNode().put("visible", visible);
		condition.putObject("source").put("control", control);
		return condition;
	}
}
