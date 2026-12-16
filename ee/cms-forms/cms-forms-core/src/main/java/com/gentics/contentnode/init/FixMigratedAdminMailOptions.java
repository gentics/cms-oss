package com.gentics.contentnode.init;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.etc.FormDataUtils;
import com.gentics.contentnode.events.Events;
import com.gentics.contentnode.events.TransactionalTriggerEvent;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.object.Form;

/**
 * Init Job that fixes incorrectly migrated options of "adminmail" elements in forms.
 * The migration stored the label as value and the mail address as label.
 */
@InitJobName("fixmigratedadminmailoptions")
public class FixMigratedAdminMailOptions extends InitJob {
	/**
	 * Pattern to find form data containing "adminmail" elements
	 */
	protected final static String ADMINMAIL_ELEMENT_PATTERN = "\"type\":\\s*\"adminmail\"";

	/**
	 * Pattern for option values containing a mail address, or a comma separated list of mail addresses
	 */
	protected final static Pattern MAIL_ADDRESSES_PATTERN = Pattern
			.compile("\\s*[^\\s@,]+@[^\\s@,]+\\s*(,\\s*[^\\s@,]+@[^\\s@,]+\\s*)*");

	/**
	 * SQL Statement to get up to 100 forms with "adminmail" elements. Correct forms also match, so the batches are selected by increasing ID
	 */
	protected final static String SQL_FORMS = "SELECT id row_id, id form_id, languages, data FROM form WHERE id > ? AND data REGEXP ? ORDER BY id LIMIT 100";

	/**
	 * SQL Statement to update form data
	 */
	protected final static String SQL_UPDATE_FORM_DATA = "UPDATE form SET data = ? WHERE id = ?";

	/**
	 * SQL Statement to get up to 100 form versions with "adminmail" elements
	 */
	protected final static String SQL_FORM_VERSIONS = "SELECT auto_id row_id, id form_id, languages, data FROM form_nodeversion WHERE auto_id > ? AND data REGEXP ? ORDER BY auto_id LIMIT 100";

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

		correct(t, SQL_FORMS, SQL_UPDATE_FORM_DATA, correctedFormIds);
		correct(t, SQL_FORM_VERSIONS, SQL_UPDATE_FORM_VERSION_DATA, correctedFormIds);

		// trigger update on all corrected forms, so they will be republished
		for (int formId : correctedFormIds) {
			t.addTransactional(new TransactionalTriggerEvent(Form.class, formId, null, Events.UPDATE));
		}
	}

	/**
	 * Correct the data of all selected records in batches
	 * @param t transaction
	 * @param selectSql SQL statement to select a batch
	 * @param updateSql SQL statement to update the data of a record
	 * @param correctedFormIds set, which will collect the IDs of corrected forms
	 * @throws NodeException
	 */
	protected void correct(Transaction t, String selectSql, String updateSql, Set<Integer> correctedFormIds) throws NodeException {
		int lastId = 0;

		while (true) {
			int minId = lastId;
			List<FormRecord> records = DBUtils.select(selectSql, pst -> {
				pst.setInt(1, minId);
				pst.setString(2, ADMINMAIL_ELEMENT_PATTERN);
			}, rs -> {
				List<FormRecord> tmp = new ArrayList<>();
				while (rs.next()) {
					tmp.add(new FormRecord(rs.getInt("row_id"), rs.getInt("form_id"), rs.getString("languages"), rs.getString("data")));
				}
				return tmp;
			});

			if (records.isEmpty()) {
				break;
			}

			for (FormRecord record : records) {
				lastId = record.rowId();
				try {
					JsonNode data = mapper.readTree(record.data());
					if (correctAdminMailOptions(data, getLanguages(record.languages()), record.formId())) {
						DBUtils.update(updateSql, data.toString(), record.rowId());
						correctedFormIds.add(record.formId());
					}
				} catch (JsonProcessingException e) {
					throw new NodeException("Error while correcting adminmail options for form %d".formatted(record.formId()), e);
				}
			}

			t.commit(false);
		}
	}

	/**
	 * Parse the languages of the form
	 * @param languages languages as JSON array
	 * @return list of language codes
	 * @throws JsonProcessingException
	 */
	protected List<String> getLanguages(String languages) throws JsonProcessingException {
		return mapper.readTree(languages).valueStream().map(JsonNode::asText).collect(Collectors.toList());
	}

	/**
	 * Correct the options of all "adminmail" elements in the form data. Options, which are already correct are not changed.
	 * @param data form data (will be modified)
	 * @param languages form languages
	 * @param formId form ID (for logging)
	 * @return true, if at least one option was corrected
	 */
	protected boolean correctAdminMailOptions(JsonNode data, List<String> languages, int formId) {
		boolean corrected = false;

		for (JsonNode element : data.path(FormDataUtils.SCHEMA).path(FormDataUtils.PROPERTIES)) {
			if (!MigrateForms.ADMINMAIL_TYPE.equals(element.path("type").asText())) {
				continue;
			}

			if (element.path(FormDataUtils.FORM_GRID_OPTIONS).path("selectOptions") instanceof ArrayNode options) {
				for (int i = 0; i < options.size(); i++) {
					JsonNode option = options.get(i);
					String value = option.path("value").asText();

					if (isMailAddress(value)) {
						continue;
					}
					if (containsOnlyMailAddresses(option.path("label"))) {
						options.set(i, MigrateForms.createAdminMailOption(value, option.path("label"), languages));
						corrected = true;
					} else {
						logger.warn("Cannot correct option '%s' of element '%s' in form %d: no mail address found"
								.formatted(value, element.path("name").asText(), formId));
					}
				}
			}
		}

		return corrected;
	}

	/**
	 * Check whether the value is a mail address (or a comma separated list of mail addresses)
	 * @param value value to check
	 * @return true for mail addresses
	 */
	protected boolean isMailAddress(String value) {
		return MAIL_ADDRESSES_PATTERN.matcher(value).matches();
	}

	/**
	 * Check whether the label has at least one non blank translation and all of them are mail addresses
	 * @param label translated label
	 * @return true if the label contains mail addresses
	 */
	protected boolean containsOnlyMailAddresses(JsonNode label) {
		List<String> translations = label.valueStream().filter(JsonNode::isTextual).map(JsonNode::asText)
				.filter(translation -> !translation.isBlank()).collect(Collectors.toList());
		return !translations.isEmpty() && translations.stream().allMatch(this::isMailAddress);
	}

	/**
	 * Record holding the data of a form or form version
	 */
	protected record FormRecord(int rowId, int formId, String languages, String data) {}
}
