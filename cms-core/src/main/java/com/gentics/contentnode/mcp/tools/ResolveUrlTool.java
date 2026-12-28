package com.gentics.contentnode.mcp.tools;

import static com.gentics.contentnode.mcp.McpArgs.intArg;
import static com.gentics.contentnode.mcp.McpArgs.stringArg;
import static com.gentics.contentnode.mcp.McpSchemas.schema;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;

import org.apache.commons.lang3.StringUtils;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.etc.ContentNodeHelper;
import com.gentics.contentnode.factory.Session;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.mcp.AbstractMcpTool;
import com.gentics.contentnode.mcp.model.PageInfo;
import com.gentics.contentnode.mcp.util.RestPermissions;
import com.gentics.contentnode.rest.model.response.PageLoadResponse;
import com.gentics.contentnode.rest.resource.PageResource;
import com.gentics.contentnode.rest.resource.impl.PageResourceImpl;

import io.modelcontextprotocol.spec.McpSchema.JsonSchema;
import io.modelcontextprotocol.spec.McpSchema.Tool;

/**
 * Resolves a live URL of a published page (as a user sees it in the browser) to the CMS page. Extends the lookup
 * of {@code GET /rest/page/search?liveUrl=} ({@link PageResourceImpl#search}), which compares the exact string
 * {@code hostname/path/filename} with the publish table:
 * <ul>
 * <li>the URL is normalized first: protocol, credentials, default ports, query and fragment are removed, the host
 * is lower-cased, percent-encoding is decoded, and variants with and without {@code www.}, a trailing slash and
 * {@code index.html} are tried ({@link #candidates}); a URL without path, or with the path {@code /}, is the start
 * page ({@code /} and {@code /index.html})</li>
 * <li>besides the publish path, the nice URL ({@code publish.nice_url}) and the alternate URLs
 * ({@code publish_alt_url}) are searched</li>
 * <li>only active entries of the publish table are considered</li>
 * </ul>
 * The page is then loaded via {@link PageResourceImpl#load} (permission {@code view}, no lock), as {@link GetPageTool}
 * does. Like the REST endpoint, this only finds pages that have been published, with the hostname of their node.
 */
public class ResolveUrlTool extends AbstractMcpTool {
	static final String ARG_URL = "url";

	static final String ARG_NODE_ID = "nodeId";

	/**
	 * Maximum length of the URL argument
	 */
	static final int MAX_URL_LENGTH = 2048;

	/**
	 * Values of {@link Result#matchedBy()}, in lookup order
	 */
	static final List<String> MATCHED_BY = List.of("publishPath", "niceUrl", "alternateUrl");

	private static final Pattern SCHEME = Pattern.compile("^[a-zA-Z][a-zA-Z0-9+.-]*://");

	private static final Pattern DEFAULT_PORT = Pattern.compile(":(80|443)$");

	private static final Pattern MULTIPLE_SLASHES = Pattern.compile("/{2,}");

	/**
	 * A hit in the publish table
	 * @param pageId page ID
	 * @param nodeId node (channel) ID
	 * @param url the candidate URL that matched
	 * @param matchedBy what matched, one of {@link #MATCHED_BY}
	 */
	record Hit(int pageId, int nodeId, String url, String matchedBy) {
	}

	/**
	 * Result of the tool. Fields that are not set are omitted on serialization.
	 * @param found whether a page was found
	 * @param matchedUrl the normalized URL that matched
	 * @param matchedBy what matched: the publish path, the nice URL or an alternate URL of the page
	 * @param page the page, if found
	 * @param tried the normalized URLs that were looked up, in order of preference
	 */
	@JsonInclude(Include.NON_NULL)
	public record Result(boolean found, String matchedUrl, String matchedBy, PageInfo page, List<String> tried) {
	}

	@Override
	public Tool tool() {
		Map<String, Object> properties = new LinkedHashMap<>();
		properties.put(ARG_URL, schema("string",
				"Live URL of the page as shown in the browser, with or without protocol, e.g. "
						+ "https://www.example.com/news/article.html?x=1#top.",
				"minLength", 1, "maxLength", MAX_URL_LENGTH));
		properties.put(ARG_NODE_ID, schema("integer", "Only search in this node (channel).", "minimum", 1));

		return Tool.builder().name("resolve_url").title("Resolve URL")
				.description(description())
				.inputSchema(JsonSchema.builder().type("object").properties(properties).required(List.of(ARG_URL))
						.additionalProperties(false).build())
				.outputSchema(outputSchema())
				.build();
	}

	@Override
	protected Object invoke(Map<String, Object> arguments, Optional<Session> session) throws Exception {
		String url = stringArg(arguments, ARG_URL, 1, MAX_URL_LENGTH);
		if (StringUtils.isBlank(url)) {
			throw new IllegalArgumentException("Argument '%s' is required".formatted(ARG_URL));
		}
		Integer nodeId = intArg(arguments, ARG_NODE_ID, 1, Integer.MAX_VALUE);

		List<String> candidates = candidates(url);
		if (candidates.isEmpty()) {
			throw new IllegalArgumentException(
					"'%s' is not a URL with a host and a path, e.g. www.example.com/news/article.html".formatted(url));
		}

		Optional<Hit> hit;
		try (Trx trx = ContentNodeHelper.trx()) {
			hit = lookup(candidates, nodeId);
			trx.success();
		}

		if (hit.isEmpty()) {
			return new Result(false, null, null, null, candidates);
		}

		// load like get_page: checks the view permission, never locks
		Hit found = hit.get();
		PageLoadResponse response = RestPermissions.guard(PageResource.class, new PageResourceImpl()).load(
				Integer.toString(found.pageId()), false, false, true, false, false, false, false, false, false, false,
				found.nodeId(), null);
		requireOk(response, "The page %d found for '%s' could not be loaded".formatted(found.pageId(), found.url()));
		return new Result(true, found.url(), found.matchedBy(), PageInfo.of(response.getPage()), candidates);
	}

	/**
	 * Normalize the given URL into the strings to look up in the publish table, in the form
	 * {@code hostname/path}, most specific first. A URL without path is the start page ({@code /}). Returns an empty
	 * list if the value has no host.
	 * @param url URL as given by the caller
	 * @return candidates, without duplicates
	 */
	static List<String> candidates(String url) {
		String value = url.trim();
		value = SCHEME.matcher(value).replaceFirst("");
		value = StringUtils.removeStart(value, "//");
		value = StringUtils.substringBefore(value, "#");
		value = StringUtils.substringBefore(value, "?");

		// without a path, the URL is the start page ("example.com" is "example.com/")
		int slash = value.indexOf('/');
		if (slash == 0) {
			return List.of();
		}
		if (slash < 0) {
			value = value + "/";
			slash = value.length() - 1;
		}
		String host = value.substring(0, slash);
		host = StringUtils.substringAfterLast("@" + host, "@").toLowerCase(Locale.ROOT);
		host = DEFAULT_PORT.matcher(host).replaceFirst("");
		String path = MULTIPLE_SLASHES.matcher(value.substring(slash)).replaceAll("/");
		if (host.isEmpty() || StringUtils.containsWhitespace(host)) {
			return List.of();
		}

		List<String> paths = new ArrayList<>();
		paths.add(path);
		String decoded = decode(path);
		if (!decoded.equals(path)) {
			paths.add(decoded);
		}

		List<String> hosts = new ArrayList<>();
		hosts.add(host);
		hosts.add(host.startsWith("www.") ? host.substring(4) : "www." + host);

		Set<String> candidates = new LinkedHashSet<>();
		for (String h : hosts) {
			for (String p : paths) {
				candidates.add(h + p);
				if (p.endsWith("/")) {
					// a folder or the start page: its index page; a nice URL without the trailing slash (not for the
					// start page, whose path would be empty)
					candidates.add(h + p + "index.html");
					if (!"/".equals(p)) {
						candidates.add(h + StringUtils.removeEnd(p, "/"));
					}
				} else if (!StringUtils.substringAfterLast(p, "/").contains(".")) {
					// a path without file extension may be a nice URL with a trailing slash, or a folder
					candidates.add(h + p + "/");
					candidates.add(h + p + "/index.html");
				}
			}
		}
		return new ArrayList<>(candidates);
	}

	/**
	 * Decode percent-encoding in a URL path. A '+' is kept as it is (it only means a space in query strings).
	 * Returns the path unchanged if it is not validly encoded.
	 * @param path path
	 * @return decoded path
	 */
	static String decode(String path) {
		try {
			return URLDecoder.decode(path.replace("+", "%2B"), StandardCharsets.UTF_8);
		} catch (IllegalArgumentException e) {
			return path;
		}
	}

	/**
	 * Look the candidates up in the publish table: first as publish path, then as nice URL, then as alternate URL.
	 * Within each, the first candidate (in order of preference) that matches wins.
	 * @param candidates candidates, see {@link #candidates}
	 * @param nodeId optional node to restrict the search to
	 * @return the hit, if any
	 * @throws NodeException on DB errors
	 */
	static Optional<Hit> lookup(List<String> candidates, Integer nodeId) throws NodeException {
		String in = String.join(",", candidates.stream().map(c -> "?").toList());
		String nodeFilter = nodeId != null ? " AND p.node_id = ?" : "";
		Map<String, String> queries = new LinkedHashMap<>();
		queries.put("publishPath", "SELECT p.page_id, p.node_id, CONCAT(p.path, p.filename) url FROM publish p "
				+ "WHERE p.active = 1 AND CONCAT(p.path, p.filename) IN (" + in + ")" + nodeFilter);
		queries.put("niceUrl", "SELECT p.page_id, p.node_id, p.nice_url url FROM publish p "
				+ "WHERE p.active = 1 AND p.nice_url IN (" + in + ")" + nodeFilter);
		queries.put("alternateUrl", "SELECT p.page_id, p.node_id, a.url url FROM publish_alt_url a "
				+ "JOIN publish p ON a.publish_id = p.id WHERE p.active = 1 AND a.url IN (" + in + ")" + nodeFilter);

		for (Map.Entry<String, String> query : queries.entrySet()) {
			List<Hit> hits = DBUtils.select(query.getValue(), stmt -> {
				int index = 1;
				for (String candidate : candidates) {
					stmt.setString(index++, candidate);
				}
				if (nodeId != null) {
					stmt.setInt(index, nodeId);
				}
			}, res -> {
				List<Hit> list = new ArrayList<>();
				while (res.next()) {
					list.add(new Hit(res.getInt("page_id"), res.getInt("node_id"), res.getString("url"),
							query.getKey()));
				}
				return list;
			});
			Optional<Hit> best = best(hits, candidates);
			if (best.isPresent()) {
				return best;
			}
		}
		return Optional.empty();
	}

	/**
	 * Pick the hit whose URL comes first in the candidates (ties: lowest node ID, then lowest page ID, so the
	 * result is deterministic)
	 * @param hits hits
	 * @param candidates candidates in order of preference
	 * @return best hit, if any
	 */
	static Optional<Hit> best(List<Hit> hits, List<String> candidates) {
		return hits.stream().filter(hit -> candidates.contains(hit.url()))
				.min((a, b) -> {
					int byCandidate = Integer.compare(candidates.indexOf(a.url()), candidates.indexOf(b.url()));
					if (byCandidate != 0) {
						return byCandidate;
					}
					int byNode = Integer.compare(a.nodeId(), b.nodeId());
					return byNode != 0 ? byNode : Integer.compare(a.pageId(), b.pageId());
				});
	}

	/**
	 * Get the tool description
	 * @return description
	 */
	private static String description() {
		return "Finds the CMS page behind a live URL, e.g. the page a user is looking at in the browser. Accepts the "
				+ "URL as copied from the address bar (protocol, query and fragment are ignored; www and index.html "
				+ "variants are tried) and matches the publish path, the nice URL and the alternate URLs of published "
				+ "pages. Only pages that have been published under the hostname of their node are found; the result "
				+ "reflects the last publish, not unpublished changes. Returns found=false (not an error) if no page "
				+ "matches. Use get_page with the returned ref to read the page's content.";
	}

	/**
	 * Build the output schema
	 * @return output schema
	 */
	private static Map<String, Object> outputSchema() {
		Map<String, Object> properties = new LinkedHashMap<>();
		properties.put("found", schema("boolean", "Whether a page was found."));
		properties.put("matchedUrl", schema("string", "The normalized URL that matched."));
		properties.put("matchedBy", schema("string", "What matched.", "enum", MATCHED_BY));
		properties.put("page", PageInfo.jsonSchema("The page, if found."));
		properties.put("tried", schema("array", "The normalized URLs that were looked up, in order of preference.",
				"items", schema("string", null)));
		return schema("object", null, "properties", properties, "required", List.of("found", "tried"));
	}
}
