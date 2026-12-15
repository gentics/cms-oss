package com.gentics.contentnode.rest.model.formtype;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.Test;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * Tests for (de-)serialization of {@link BooleanSetting}
 */
public class BooleanSettingTest {
	private final ObjectMapper mapper = new ObjectMapper();

	/**
	 * Test that a configured default value is passed on to the UI
	 */
	@Test
	public void defaultValue() throws Exception {
		assertThat(roundTrip("\"defaultValue\": true, ").path("defaultValue").asBoolean()).isTrue();
	}

	/**
	 * Test that nothing is added, if no default value is configured
	 */
	@Test
	public void noDefaultValue() throws Exception {
		assertThat(roundTrip("").has("defaultValue")).isFalse();
	}

	/**
	 * Deserialize a setting and serialize it again
	 * @param additional additional JSON properties
	 * @return serialized setting
	 */
	private JsonNode roundTrip(String additional) throws Exception {
		BaseSetting setting = mapper.readValue("{\"type\": \"boolean\", " + additional
				+ "\"id\": \"dateOnly\", \"labelI18n\": {\"en\": \"Date only\"}}", BaseSetting.class);
		return mapper.valueToTree(setting);
	}
}
