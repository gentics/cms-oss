package com.gentics.contentnode.init;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import org.apache.commons.lang3.tuple.Triple;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.etc.FormDataUtils;
import com.gentics.contentnode.events.Events;
import com.gentics.contentnode.events.TransactionalTriggerEvent;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.object.Form;

/**
 * Init Job that fixes forms, which were migrated with the legacy attribute {@code formGridOptions.dependsOn}.
 *
 * <p>
 * The attribute {@code dependsOn} contains the name of a control. It is replaced by a visible-condition with a
 * control-source in {@code formGridOptions.condition}:
 * </p>
 * <pre>
 * { "visible": true, "source": { "control": "&lt;dependsOn&gt;" } }
 * </pre>
 * <p>
 * If the element has a truthy {@code formGridOptions.replacementText} (in the JavaScript sense), it is a replacement
 * which is only shown while the referenced control is <b>not</b> visible, so {@code "visible": false} is used instead.
 * The {@code replacementText} attribute itself is kept.
 * </p>
 * <p>
 * If the element already has a condition, its formGridOptions are left untouched (the existing condition is never
 * updated or overridden, and {@code dependsOn} is kept).
 * A {@code dependsOn} which is not a non-blank string is removed without creating a condition.
 * The elements of the {@code ui-schema} and the {@code old-ui-schema} (including nested elements) are fixed
 * for the forms and all form versions.
 * </p>
 */
@InitJobName("fixmigratedformdependson")
public class FixMigratedFormDependsOn extends InitJob {
	/**
	 * Name of the legacy attribute
	 */
	public final static String DEPENDS_ON = "dependsOn";

	/**
	 * Name of the condition attribute
	 */
	public final static String CONDITION = "condition";

	/**
	 * Name of the replacementText flag (element is shown while the referenced control is not visible)
	 */
	public final static String REPLACEMENT_TEXT = "replacementText";

	/**
	 * LIKE pattern to find form data, which possibly contains the legacy attribute
	 */
	protected final static String DEPENDS_ON_PATTERN = "%\"dependsOn\"%";

	/**
	 * SQL Statement to get the next (up to) 100 forms possibly containing the legacy attribute
	 */
	protected final static String SQL_FORMS = "SELECT id, data FROM form WHERE id > ? AND data LIKE ? ORDER BY id LIMIT 100";

	/**
	 * SQL Statement to update form data
	 */
	protected final static String SQL_UPDATE_FORM_DATA = "UPDATE form SET data = ? WHERE id = ?";

	/**
	 * SQL Statement to get the next (up to) 100 form versions possibly containing the legacy attribute
	 */
	protected final static String SQL_FORM_VERSIONS = "SELECT auto_id, id, data FROM form_nodeversion WHERE auto_id > ? AND data LIKE ? ORDER BY auto_id LIMIT 100";

	/**
	 * SQL Statement to update form version data
	 */
	protected final static String SQL_UPDATE_FORM_VERSION_DATA = "UPDATE form_nodeversion SET data = ? WHERE auto_id = ?";

	/**
	 * Object mapper to use
	 */
	private ObjectMapper mapper = new ObjectMapper();

	@Override
	public void execute() throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Set<Integer> correctedFormIds = new HashSet<>();

		// fix the forms in batches of max 100 forms
		// (paging by id, so that rows which only match the pattern but contain nothing to fix are not selected again)
		int lastId = 0;
		while (true) {
			List<Triple<Integer, Integer, String>> batch = select(SQL_FORMS, "id", lastId);
			if (batch.isEmpty()) {
				break;
			}

			for (Triple<Integer, Integer, String> entry : batch) {
				int formId = entry.getMiddle();
				lastId = entry.getLeft();

				String correctedData = correct(formId, entry.getRight());
				if (correctedData != null) {
					DBUtils.update(SQL_UPDATE_FORM_DATA, correctedData, formId);
					correctedFormIds.add(formId);
				}
			}

			t.commit(false);
		}

		// fix the form versions in batches of max 100 entries
		int lastAutoId = 0;
		while (true) {
			List<Triple<Integer, Integer, String>> batch = select(SQL_FORM_VERSIONS, "auto_id", lastAutoId);
			if (batch.isEmpty()) {
				break;
			}

			for (Triple<Integer, Integer, String> entry : batch) {
				int autoId = entry.getLeft();
				int formId = entry.getMiddle();
				lastAutoId = autoId;

				String correctedData = correct(formId, entry.getRight());
				if (correctedData != null) {
					DBUtils.update(SQL_UPDATE_FORM_VERSION_DATA, correctedData, autoId);
					correctedFormIds.add(formId);
				}
			}

			t.commit(false);
		}

		// trigger update on all corrected forms, so they will be republished
		for (int formId : correctedFormIds) {
			t.addTransactional(new TransactionalTriggerEvent(Form.class, formId, null, Events.UPDATE));
		}
	}

	/**
	 * Select the next batch of entries
	 * @param sql SQL statement (with the parameters for the last key and the pattern)
	 * @param keyColumn name of the column used for paging
	 * @param lastKey last key of the previous batch
	 * @return list of triples (key, form id, data)
	 * @throws NodeException
	 */
	protected List<Triple<Integer, Integer, String>> select(String sql, String keyColumn, int lastKey) throws NodeException {
		return DBUtils.select(sql, pst -> {
			pst.setInt(1, lastKey);
			pst.setString(2, DEPENDS_ON_PATTERN);
		}, rs -> {
			List<Triple<Integer, Integer, String>> tmp = new ArrayList<>();
			while (rs.next()) {
				tmp.add(Triple.of(rs.getInt(keyColumn), rs.getInt("id"), rs.getString("data")));
			}
			return tmp;
		});
	}

	/**
	 * Correct the given form data
	 * @param formId form ID (for error messages)
	 * @param data form data
	 * @return corrected form data or null, if nothing was changed
	 * @throws NodeException
	 */
	protected String correct(int formId, String data) throws NodeException {
		try {
			JsonNode dataNode = mapper.readTree(data);
			if (correctDependsOn(dataNode)) {
				return dataNode.toString();
			} else {
				return null;
			}
		} catch (JsonProcessingException e) {
			throw new NodeException("Error while correcting dependsOn for form %d".formatted(formId), e);
		}
	}

	/**
	 * Replace all {@code formGridOptions.dependsOn} of the elements in the ui-schema and old-ui-schema of the
	 * given form data (modified in place)
	 * @param data form data
	 * @return true iff something was changed
	 */
	public static boolean correctDependsOn(JsonNode data) {
		boolean changed = false;
		for (String uiSchema : List.of(FormDataUtils.UI_SCHEMA, FormDataUtils.OLD_UI_SCHEMA)) {
			for (JsonNode page : data.path(uiSchema).path(FormDataUtils.PAGES)) {
				for (var elementsIt = FormDataUtils.pageElements(page); elementsIt.hasNext();) {
					JsonNode formGridOptions = elementsIt.next().path(FormDataUtils.FORM_GRID_OPTIONS);
					if (formGridOptions instanceof ObjectNode options) {
						changed |= correctDependsOn(options);
					}
				}
			}
		}
		return changed;
	}

	/**
	 * Replace the {@code dependsOn} of the given formGridOptions (modified in place)
	 * @param formGridOptions formGridOptions of an element
	 * @return true iff something was changed
	 */
	protected static boolean correctDependsOn(ObjectNode formGridOptions) {
		if (!formGridOptions.has(DEPENDS_ON)) {
			return false;
		}
		JsonNode existing = formGridOptions.get(CONDITION);
		if (existing != null && !existing.isNull()) {
			// never update or override an existing condition
			return false;
		}
		JsonNode dependsOn = formGridOptions.remove(DEPENDS_ON);
		if (!dependsOn.isTextual() || dependsOn.asText().isBlank()) {
			return true;
		}

		ObjectNode visibleCondition = formGridOptions.objectNode();
		visibleCondition.put("visible", !isTruthy(formGridOptions.get(REPLACEMENT_TEXT)));
		visibleCondition.putObject("source").put("control", dependsOn.asText());

		formGridOptions.set(CONDITION, visibleCondition);
		return true;
	}

	/**
	 * Check whether the given JSON value is truthy in the JavaScript sense (as evaluated by the form renderer)
	 * @param value JSON value (may be null)
	 * @return true iff the value is truthy
	 */
	protected static boolean isTruthy(JsonNode value) {
		if (value == null || value.isNull() || value.isMissingNode()) {
			return false;
		}
		if (value.isBoolean()) {
			return value.booleanValue();
		}
		if (value.isTextual()) {
			return !value.textValue().isEmpty();
		}
		if (value.isNumber()) {
			double number = value.doubleValue();
			return number != 0 && !Double.isNaN(number);
		}
		// objects and arrays are always truthy
		return true;
	}
}
