package com.gentics.contentnode.mcp.tools;

import static com.gentics.contentnode.mcp.tools.ToolAssertions.assertAccepted;
import static com.gentics.contentnode.mcp.tools.ToolAssertions.assertDefinition;
import static com.gentics.contentnode.mcp.tools.ToolAssertions.assertRejected;
import static com.gentics.contentnode.mcp.tools.ToolAssertions.assertRejectsWithoutCredentials;
import static com.gentics.contentnode.mcp.tools.ToolAssertions.assertValidOutput;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.Test;

import com.gentics.contentnode.mcp.model.PageInfo;
import com.gentics.contentnode.mcp.tools.ResolveUrlTool.Hit;

/**
 * Unit tests for {@link ResolveUrlTool}. The lookup in the publish table is covered by the live check.
 */
public class ResolveUrlToolTest {
	private final ResolveUrlTool tool = new ResolveUrlTool();

	@Test
	public void testDefinition() {
		assertDefinition(tool, "resolve_url", "Resolve URL", "url");
	}

	@Test
	public void testInputValidation() {
		assertAccepted(tool, Map.of("url", "https://www.example.com/news/index.html"));
		assertAccepted(tool, Map.of("url", "www.example.com/news/", "nodeId", 3));
		assertAccepted(tool, Map.of("url", "https://www.example.com/"));
		assertRejected(tool, Map.of());
		assertRejected(tool, Map.of("url", ""));
		assertRejected(tool, Map.of("url", "www.example.com/", "nodeId", 0));
		assertRejected(tool, Map.of("url", "www.example.com/", "liveUrl", "x"));
	}

	@Test
	public void testRejectsCallWithoutCredentials() {
		assertRejectsWithoutCredentials(tool, Map.of("url", "www.example.com/news/index.html"));
	}

	@Test
	public void testCandidatesStripProtocolQueryAndFragment() {
		assertThat(ResolveUrlTool.candidates("https://www.example.com/news/article.html?utm=1#top"))
				.containsExactly("www.example.com/news/article.html", "example.com/news/article.html");
	}

	@Test
	public void testCandidatesNormalizeHost() {
		assertThat(ResolveUrlTool.candidates("http://user@WWW.Example.COM:443/a.html"))
				.containsExactly("www.example.com/a.html", "example.com/a.html");
		assertThat(ResolveUrlTool.candidates("//example.com:8080/a.html").get(0))
				.isEqualTo("example.com:8080/a.html");
	}

	@Test
	public void testCandidatesTrailingSlash() {
		assertThat(ResolveUrlTool.candidates("example.com/news/")).containsExactly("example.com/news/",
				"example.com/news/index.html", "example.com/news", "www.example.com/news/",
				"www.example.com/news/index.html", "www.example.com/news");
	}

	@Test
	public void testCandidatesWithoutExtension() {
		assertThat(ResolveUrlTool.candidates("example.com/news/summer-event")).startsWith(
				"example.com/news/summer-event", "example.com/news/summer-event/",
				"example.com/news/summer-event/index.html");
	}

	@Test
	public void testCandidatesDecodePath() {
		assertThat(ResolveUrlTool.candidates("example.com/%C3%BCber+uns.html")).containsExactly(
				"example.com/%C3%BCber+uns.html", "example.com/über+uns.html",
				"www.example.com/%C3%BCber+uns.html", "www.example.com/über+uns.html");
		assertThat(ResolveUrlTool.decode("/100%.html")).isEqualTo("/100%.html");
	}

	@Test
	public void testCandidatesCollapseSlashes() {
		assertThat(ResolveUrlTool.candidates("example.com//news//a.html").get(0)).isEqualTo("example.com/news/a.html");
	}

	@Test
	public void testCandidatesStartPage() {
		List<String> expected = List.of("www.example.com/", "www.example.com/index.html", "example.com/",
				"example.com/index.html");

		assertThat(ResolveUrlTool.candidates("https://www.example.com/")).containsExactlyElementsOf(expected);
		assertThat(ResolveUrlTool.candidates("https://www.example.com/?utm=1#top")).containsExactlyElementsOf(expected);
		assertThat(ResolveUrlTool.candidates("https://www.example.com")).containsExactlyElementsOf(expected);
		assertThat(ResolveUrlTool.candidates("www.example.com")).containsExactlyElementsOf(expected);
		assertThat(ResolveUrlTool.candidates("https://www.example.com/index.html"))
				.containsExactly("www.example.com/index.html", "example.com/index.html");
	}

	@Test
	public void testNoCandidatesWithoutHost() {
		assertThat(ResolveUrlTool.candidates("/news/a.html")).isEmpty();
		assertThat(ResolveUrlTool.candidates("https:///a.html")).isEmpty();
		assertThat(ResolveUrlTool.candidates("just some text")).isEmpty();
		assertThat(ResolveUrlTool.candidates("not a host/a.html")).isEmpty();
	}

	@Test
	public void testBestPrefersCandidateOrder() {
		List<String> candidates = List.of("www.example.com/a/", "www.example.com/a/index.html");
		Hit index = new Hit(7, 1, "www.example.com/a/index.html", "publishPath");
		Hit folder = new Hit(8, 2, "www.example.com/a/", "publishPath");

		assertThat(ResolveUrlTool.best(List.of(index, folder), candidates)).contains(folder);
		assertThat(ResolveUrlTool.best(List.of(), candidates)).isEmpty();
	}

	@Test
	public void testBestIsDeterministic() {
		List<String> candidates = List.of("example.com/a.html");
		Hit node3 = new Hit(7, 3, "example.com/a.html", "publishPath");
		Hit node2 = new Hit(9, 2, "example.com/a.html", "publishPath");

		assertThat(ResolveUrlTool.best(List.of(node3, node2), candidates)).contains(node2);
	}

	@Test
	@SuppressWarnings("unchecked")
	public void testFoundResult() {
		ResolveUrlTool.Result result = new ResolveUrlTool.Result(true, "example.com/a.html", "niceUrl",
				PageInfo.of(PageFixtures.page()), List.of("example.com/a.html", "www.example.com/a.html"));

		Map<String, Object> json = assertValidOutput(tool, result);
		assertThat(json).containsEntry("found", true).containsEntry("matchedBy", "niceUrl");
		assertThat((Map<String, Object>) ((Map<String, Object>) json.get("page")).get("ref")).containsEntry("id",
				4711);
	}

	@Test
	public void testNotFoundResult() {
		ResolveUrlTool.Result result = new ResolveUrlTool.Result(false, null, null, null,
				List.of("example.com/a.html"));

		Map<String, Object> json = assertValidOutput(tool, result);
		assertThat(json).containsOnlyKeys("found", "tried").containsEntry("found", false);
	}
}
