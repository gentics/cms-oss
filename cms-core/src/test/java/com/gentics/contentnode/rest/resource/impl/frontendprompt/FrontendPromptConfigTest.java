package com.gentics.contentnode.rest.resource.impl.frontendprompt;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;

import org.junit.Test;

import com.gentics.contentnode.rest.model.response.FrontendPromptConfigResponse;

/**
 * Unit tests for {@link FrontendPromptConfig} and the response of {@link FrontendPromptResource}
 */
public class FrontendPromptConfigTest {
	private static final String ID = "abcdefghijklmnopabcdefghijklmnop";

	@Test
	public void testNotConfigured() {
		assertThat(FrontendPromptConfig.parse("")).isEmpty();
		assertThat(FrontendPromptConfig.parse(null)).isEmpty();
		assertThat(FrontendPromptConfig.parse(Map.of())).isEmpty();
	}

	@Test
	public void testDefaults() {
		FrontendPromptConfig config = FrontendPromptConfig.parse(Map.of("extensionIds", List.of(ID))).orElseThrow();

		assertThat(config.isEnabled()).isTrue();
		assertThat(config.getExtensionIds()).containsExactly(ID);
		assertThat(config.getTokenLifetimeDays()).isEqualTo(FrontendPromptConfig.DEFAULT_TOKEN_LIFETIME_DAYS);
		assertThat(config.getPermission()).isNull();
	}

	@Test
	public void testPermission() {
		FrontendPromptConfig config = FrontendPromptConfig.parse(Map.of("extensionIds", List.of(ID),
				"tokenLifetimeDays", 7, "permission", Map.of("type", 10002, "id", 5))).orElseThrow();

		assertThat(config.getTokenLifetimeDays()).isEqualTo(7);
		assertThat(config.getPermission().getType()).isEqualTo(10002);
		assertThat(config.getPermission().getId()).isEqualTo(5);
	}

	@Test
	public void testDisabledWithoutExtensionIds() {
		FrontendPromptConfig config = FrontendPromptConfig.parse(Map.of("tokenLifetimeDays", 7)).orElseThrow();

		assertThat(config.isEnabled()).isFalse();
	}

	@Test
	public void testInvalidExtensionId() {
		assertThatThrownBy(() -> FrontendPromptConfig.parse(Map.of("extensionIds", List.of("not-an-id"))))
				.isInstanceOf(IllegalArgumentException.class).hasMessageContaining("not-an-id");
		assertThatThrownBy(() -> FrontendPromptConfig.parse(Map.of("extensionIds", List.of(ID.toUpperCase()))))
				.isInstanceOf(IllegalArgumentException.class);
	}

	@Test
	public void testInvalidLifetime() {
		assertThatThrownBy(() -> FrontendPromptConfig.parse(Map.of("extensionIds", List.of(ID), "tokenLifetimeDays", 0)))
				.isInstanceOf(IllegalArgumentException.class);
		assertThatThrownBy(() -> FrontendPromptConfig.parse(Map.of("extensionIds", List.of(ID), "tokenLifetimeDays", 366)))
				.isInstanceOf(IllegalArgumentException.class);
	}

	@Test
	public void testUnknownProperty() {
		assertThatThrownBy(() -> FrontendPromptConfig.parse(Map.of("extensionIds", List.of(ID), "extensionId", ID)))
				.isInstanceOf(IllegalArgumentException.class);
	}

	@Test
	public void testResponseAllowed() {
		FrontendPromptConfig config = FrontendPromptConfig.parse(Map.of("extensionIds", List.of(ID), "tokenLifetimeDays", 2))
				.orElseThrow();
		FrontendPromptConfigResponse response = FrontendPromptResource.response(config, true);

		assertThat(response.isEnabled()).isTrue();
		assertThat(response.isAllowed()).isTrue();
		assertThat(response.getExtensionIds()).containsExactly(ID);
		assertThat(response.getTokenLifetime()).isEqualTo(2 * 24 * 60 * 60);
	}

	@Test
	public void testResponseNotAllowed() {
		FrontendPromptConfig config = FrontendPromptConfig.parse(Map.of("extensionIds", List.of(ID))).orElseThrow();
		FrontendPromptConfigResponse response = FrontendPromptResource.response(config, false);

		assertThat(response.isEnabled()).isTrue();
		assertThat(response.isAllowed()).isFalse();
		assertThat(response.getExtensionIds()).isEmpty();
		assertThat(response.getTokenLifetime()).isZero();
	}

	@Test
	public void testResponseNotConfigured() {
		FrontendPromptConfigResponse response = FrontendPromptResource.response(null, true);

		assertThat(response.isEnabled()).isFalse();
		assertThat(response.isAllowed()).isFalse();
	}
}
