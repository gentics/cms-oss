package com.gentics.contentnode.render;

import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.ArrayList;
import java.util.EmptyStackException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Supplier;
import java.util.stream.Stream;

import javax.net.ssl.SSLContext;

import org.apache.http.HttpResponse;
import org.apache.http.NameValuePair;
import org.apache.http.client.config.RequestConfig;
import org.apache.http.client.methods.HttpPost;
import org.apache.http.client.utils.URIBuilder;
import org.apache.http.client.utils.URLEncodedUtils;
import org.apache.http.conn.ssl.NoopHostnameVerifier;
import org.apache.http.conn.ssl.SSLConnectionSocketFactory;
import org.apache.http.conn.ssl.TrustSelfSignedStrategy;
import org.apache.http.entity.ContentType;
import org.apache.http.entity.StringEntity;
import org.apache.http.impl.client.CloseableHttpClient;
import org.apache.http.impl.client.HttpClientBuilder;
import org.apache.http.impl.client.HttpClients;
import org.apache.http.message.BasicNameValuePair;
import org.apache.http.ssl.SSLContextBuilder;
import org.apache.http.util.EntityUtils;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gentics.api.lib.etc.ObjectTransformer;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.api.lib.exception.UnknownPropertyException;
import com.gentics.api.lib.resolving.PropertyResolver;
import com.gentics.api.lib.resolving.Resolvable;
import com.gentics.contentnode.aloha.AlohaRenderer;
import com.gentics.contentnode.branch.BranchTrx;
import com.gentics.contentnode.etc.Feature;
import com.gentics.contentnode.etc.Function;
import com.gentics.contentnode.etc.NodePreferences;
import com.gentics.contentnode.factory.PublishedNodeTrx;
import com.gentics.contentnode.factory.RenderTypeTrx;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.ContentLanguage;
import com.gentics.contentnode.object.ContentRepository;
import com.gentics.contentnode.object.Folder;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.NodeObject;
import com.gentics.contentnode.object.Page;
import com.gentics.contentnode.object.Tag;
import com.gentics.contentnode.object.Value;
import com.gentics.contentnode.object.parttype.CMSResolver;
import com.gentics.contentnode.object.parttype.PartType;
import com.gentics.contentnode.parser.ContentRenderer;
import com.gentics.contentnode.parser.tag.ParserTag;
import com.gentics.contentnode.parser.tag.struct.ParseStructRenderer;
import com.gentics.contentnode.publish.FilePublisher;
import com.gentics.contentnode.publish.mesh.MeshPublisher;
import com.gentics.contentnode.resolving.ResolvableMapWrappable;
import com.gentics.contentnode.resolving.ResolvableMapWrapper;
import com.gentics.contentnode.rest.model.ContentRepositoryModel.Type;
import com.gentics.contentnode.runtime.NodeConfigRuntimeConfiguration;
import com.gentics.lib.etc.StringUtils;
import com.gentics.lib.log.NodeLogger;
import com.gentics.lib.render.Renderable;
import com.gentics.mesh.core.rest.node.FieldMapImpl;
import com.gentics.mesh.core.rest.node.NodeResponse;
import com.gentics.mesh.core.rest.schema.impl.SchemaReferenceImpl;
import com.gentics.mesh.core.rest.user.NodeReference;
import com.gentics.mesh.json.JsonUtil;
import com.github.jknack.handlebars.Options;

/**
 * Utility class for rendering
 */
public class RenderUtils {
	/**
	 * Logger
	 */
	protected static NodeLogger logger = NodeLogger.getNodeLogger(RenderUtils.class);

	protected static ObjectMapper mapper = new ObjectMapper();

	/**
	 * Name of the cookie, which is set when a page preview is rendered by a portal (using the meshPreviewUrl of the node).
	 * The value is the ID of the node, so that requests to static files (/static/...) can be proxied to the portal.
	 */
	public final static String PORTAL_PREVIEW_NODE_COOKIE = "gcms_portal_preview_node";

	/**
	 * Name of the query parameter of the preview URL, which contains the global ID of the CMS branch, when the preview is rendered in a branch
	 */
	public final static String CMS_BRANCH_PARAMETER = "cmsBranch";

	/**
	 * Name of the cookie, which is set when a page preview is rendered by a portal in a branch (together with {@link #PORTAL_PREVIEW_NODE_COOKIE}).
	 * The value is the global ID of the branch, so that requests to static files can be proxied to the portal with the branch
	 * (as query parameter {@link #CMS_BRANCH_PARAMETER}). When the preview is rendered by a portal without branch, the cookie is deleted.
	 */
	public final static String PORTAL_PREVIEW_BRANCH_COOKIE = "gcms_portal_preview_branch";

	/**
	 * Get the ID of the node, which is used for rendering the preview of the given page with a portal
	 * (this is the node, which provides the meshPreviewUrl in {@link #getPreviewTemplate(Page, int, String)})
	 * @param page page
	 * @return node ID
	 * @throws NodeException
	 */
	public static Integer getPortalPreviewNodeId(Page page) throws NodeException {
		return page.getFolder().getNode().getMaster().getId();
	}

	/**
	 * Get the preview template for the given page, if the page preview must be rendered on a mesh portal, or null otherwise
	 * @param page page to preview
	 * @param renderMode render mode
	 * @return preview template or null
	 * @throws NodeException
	 */
	public static String getPreviewTemplate(Page page, int renderMode) throws NodeException {
		return getPreviewTemplate(page, renderMode, null);
	}

	/**
	 * Get the preview template for the given page, if the page preview must be rendered on a mesh portal, or null otherwise
	 * @param page page to preview
	 * @param renderMode render mode
	 * @param tag optional tagname to render
	 * @return preview template or null
	 * @throws NodeException
	 */
	public static String getPreviewTemplate(Page page, int renderMode, String tag) throws NodeException {
		String template = null;
		if (NodeConfigRuntimeConfiguration.isFeature(Feature.MESH_CONTENTREPOSITORY)) {
			// check whether the node publishes into a Mesh CR
			Node node = page.getFolder().getNode();
			Node masterNode = node.getMaster();
			if (masterNode.doPublishContentmap()) {
				ContentRepository cr = masterNode.getContentRepository();
				String meshPreviewUrl = masterNode.getEffectiveMeshPreviewUrl();

				if (cr != null && cr.getCrType() == Type.mesh && !StringUtils.isEmpty(meshPreviewUrl)) {
					String previewUrl = FilePublisher.getPath(false, true, meshPreviewUrl, node.getPublishDir(), ObjectTransformer.getString(page.getFolder().get("path"), null));

					try (
						CloseableHttpClient httpClient = getHttpClient(node.isInsecurePreviewUrl());
						RenderTypeTrx rTrx = new RenderTypeTrx(renderMode, page, false, false, false); MeshPublisher mp = new MeshPublisher(cr, false);
						PublishedNodeTrx pnTrx = new PublishedNodeTrx(node)
					) {
						// rendered tagmap entries should not contain aloha settings or script includes and editables shall not (yet) be replaced
						rTrx.get().setParameter(AlohaRenderer.RENDER_SETTINGS, false);
						rTrx.get().setParameter(AlohaRenderer.REPLACE_EDITABLES, false);
						if (tag != null) {
							rTrx.get().setParameter(AlohaRenderer.MARK_TAG, tag);
						}
						NodeResponse meshNode = new NodeResponse();
						String language = MeshPublisher.getMeshLanguage(page);
						meshNode.setUuid(MeshPublisher.getMeshUuid(page));
						meshNode.setLanguage(language);
						meshNode.setParentNode(new NodeReference().setUuid(MeshPublisher.getMeshUuid(page.getFolder())).setSchema(new SchemaReferenceImpl().setName(mp.getSchemaName(Folder.TYPE_FOLDER))));
						meshNode.setSchema(new SchemaReferenceImpl().setName(mp.getSchemaName(Page.TYPE_PAGE)));
						meshNode.setFields(new FieldMapImpl());
						mp.handleRenderedEntries(true, masterNode.getId(), page.getId(), page.getTType(), () -> meshNode.getFields(), mp.render(mp.getEntries(Page.TYPE_PAGE), null, language, false), null, null, null, null, null);

						HttpPost postMethod = new HttpPost(getPreviewUrl(previewUrl, getMode(renderMode), node));

						postMethod.setEntity(new StringEntity(JsonUtil.toJson(meshNode), ContentType.create("application/json", StandardCharsets.UTF_8)));

						if (logger.isInfoEnabled()) {
							logger.info(String.format("Preview Request to URL %s", postMethod.getURI().toString()));
							logger.info("Request Headers:");
							Stream.of(postMethod.getAllHeaders())
								.forEach(header -> logger.info(String.format("%s: %s", header.getName(), header.getValue())));
							if (logger.isDebugEnabled()) {
								logger.debug("Request Body:");
								logger.debug(JsonUtil.toJson(meshNode));
							}
						}

						HttpResponse response = httpClient.execute(postMethod);
						int responseCode = response.getStatusLine().getStatusCode();

						if (responseCode == 200) {
							template = EntityUtils.toString(response.getEntity(), StandardCharsets.UTF_8);

							if (logger.isInfoEnabled()) {
								logger.info(String.format("Response code %d", responseCode));
								logger.info("Response Headers:");
								Stream.of(response.getAllHeaders())
									.forEach(header -> logger.info(String.format("%s: %s", header.getName(), header.getValue())));
								if (logger.isDebugEnabled()) {
									logger.debug("Response body:");
									logger.debug(template);
								}
							}

							if (renderMode == RenderType.EM_ALOHA || renderMode == RenderType.EM_ALOHA_READONLY || renderMode == RenderType.EM_ALOHA_PREVIEW) {
								template = AlohaRenderer.replaceEditables(template, TransactionManager.getCurrentTransaction().getRenderResult());
							}
						} else {
							logger.error(
								String.format("Request to render preview with portal by posting to %s returned response code %d",
									previewUrl,
									responseCode));
						}
					} catch (Exception e) {
						logger.error(String.format("Error while rendering preview with portal by posting to %s", previewUrl), e);
					}
				}
			}
		}
		return template;
	}

	/**
	 * Get the parameters from handlebars options filled into an instance of the given class
	 * @param <T> type of requested class
	 * @param clazz requested class
	 * @param options options
	 * @return instance
	 */
	public static <T> T getHandlebarsHelperObject(Class<T> clazz, Options options) {
		return mapper.convertValue(options.hash, clazz);
	}

	/**
	 * Get the "real" edit mode of the current render process.
	 *
	 * <p>
	 *     Where "real" edit mode means the mode that was originally requested, even if a part type renderer temporarily
	 *     overwrote {@link RenderType#getEditMode()}.
	 * </p>
	 *
	 * @param renderType The current render type.
	 * @return The original edit mode.
	 */
	public static int getRealEditMode(RenderType renderType) {
		CMSResolver cms;
		try {
			cms = renderType.getCMSResolver();
		} catch (EmptyStackException e) {
			// no CMSResolver has been pushed (i.e. we are not rendering inside a Velocity/Handlebars part type), so
			// there is nothing to have overwritten the edit mode.
			cms = null;
		}

		return Optional.ofNullable(cms).map(resolver -> {
			try {
				return ObjectTransformer.getInt(PropertyResolver.resolve(resolver, "rendermode.editMode", false), -1);
			} catch (UnknownPropertyException e) {
				return -1;
			}
		}).filter(mode -> mode > 0).orElseGet(renderType::getEditMode);
	}

	/**
	 * Get the list of language codes from the currently rendered page (as first list item) and the other languages assigned to the current node.
	 * @return list of language codes (may be empty but never null)
	 * @throws NodeException
	 */
	public static List<String> getLanguages() throws NodeException {
		List<String> codes = new ArrayList<>();
		RenderType renderType = TransactionManager.getCurrentTransaction().getRenderType();
		Page page = renderType.getStack().getTopmost(Page.class);
		if (page != null) {
			// add the page's language first
			ContentLanguage pageLanguage = page.getLanguage();
			if (pageLanguage != null) {
				codes.add(pageLanguage.getCode());
			}

			// then add all node languages
			List<ContentLanguage> langs = page.getOwningNode().getLanguages();
			for (ContentLanguage lang : langs) {
				if (!codes.contains(lang.getCode())) {
					codes.add(lang.getCode());
				}
			}
		}

		return codes;
	}

	/**
	 * Get the rendered resolved key from the resolvable or null if the resolvable is null.
	 * If the resolved value is a {@link Renderable}, it will be rendered.
	 * @param resolvable resolvable object (may be null)
	 * @param key resolved key (not null)
	 * @return rendered resolved value
	 */
	public static String getRenderedResolved(Resolvable resolvable, String key) {
		if (resolvable == null) {
			return null;
		}

		Object resolvedValue = resolvable.get(key);
		if (resolvedValue instanceof Renderable) {
			try {
				return Renderable.class.cast(resolvedValue).render();
			} catch (NodeException e) {
				return null;
			}
		} else {
			return ObjectTransformer.getString(resolvedValue, null);
		}
	}

	/**
	 * Get the given parameters from the options as map
	 * @param options options
	 * @param names names to get
	 * @return map of values
	 */
	public static Map<Object, Object> getParameters(Options options, String...names) {
		Map<Object, Object> map = new HashMap<>();

		for (String name : names) {
			Object value = options.hash(name);
			if (value != null) {
				map.put(name, value);
			}
		}

		return map;
	}

	/**
	 * Get the given parameters from the options as map. The prefix is prepended to each name before getting from options (but will not be prepended to returned keys)
	 * @param options options
	 * @param prefix prefix
	 * @param names names to get
	 * @return map of values
	 */
	public static Map<Object, Object> getParametersWithPrefix(Options options, String prefix, String...names) {
		Map<Object, Object> map = new HashMap<>();

		for (String name : names) {
			Object value = options.hash(prefix + name);
			if (value != null) {
				map.put(name, value);
			}
		}

		return map;
	}

	/**
	 * Get the value as object of given class.
	 * The given value may be an instance of the class (optionally wrapped into a {@link ResolvableMapWrapper}) or the global or local ID
	 * @param <T> type of the requested class
	 * @param object value to transform
	 * @param classOfT requested class
	 * @return instance of requested class or null
	 * @throws NodeException
	 */
	public static <T extends NodeObject> T getObject(Object object, Class<T> classOfT) throws NodeException {
		return getObject(object, classOfT, null, null);
	}

	/**
	 * Get the value as object of given class.
	 * The given value may be an instance of the class (optionally wrapped into a {@link ResolvableMapWrapper}), the global or local ID or a value using the given PartType. In the latter case, the valueExtractor is used to get the instance.
	 * @param <T> type of requested class
	 * @param <P> type of optional PartType
	 * @param object value to transform
	 * @param classOfT requested class
	 * @param classOfP optional class of PartType if the value is a Value
	 * @param valueExtractor value extractor to get the instance from the PartType
	 * @return instance of requested class or null
	 * @throws NodeException
	 */
	public static <T extends NodeObject, P extends PartType> T getObject(Object object, Class<T> classOfT,
			Class<P> classOfP, Function<P, T> valueExtractor) throws NodeException {
		Object unwrapped = unwrapResolvableMapWrapper(object);

		if (classOfT.isInstance(unwrapped)) {
			return classOfT.cast(unwrapped);
		} else if (classOfP != null && valueExtractor != null && unwrapped instanceof Value) {
			PartType partType = Value.class.cast(unwrapped).getPartType();
			if (classOfP.isInstance(partType)) {
				return valueExtractor.apply(classOfP.cast(partType));
			}
		} else if (object != null) {
			Transaction t = TransactionManager.getCurrentTransaction();
			return t.getObject(classOfT, ObjectTransformer.getString(object, "0"));
		}

		return null;
	}

	/**
	 * Wrap the object for returning
	 * @param object object to wrap
	 * @return wrapped object
	 */
	public static Resolvable wrap(NodeObject object) {
		if (object instanceof ResolvableMapWrappable wrappable) {
			return new ResolvableMapWrapper(wrappable);
		} else if (object != null) {
			return new RenderableResolvable(object);
		} else {
			return null;
		}
	}

	/**
	 * Unwrap instances of {@link ResolvableMapWrapper} (recursively)
	 * @param object object to unwrap
	 * @return unwrapped object
	 */
	public static Object unwrapResolvableMapWrapper(Object object) {
		if (object instanceof ResolvableMapWrapper) {
			return unwrapResolvableMapWrapper(((ResolvableMapWrapper)object).getWrapped());
		} else {
			return object;
		}
	}

	/**
	 * Render the given tag in the current edit mode
	 * @param tag tag to render
	 * @param renderType rendertype
	 * @param result render result
	 * @return rendered tag
	 * @throws NodeException
	 */
	public static String renderTag(Tag tag, RenderType renderType, RenderResult result) throws NodeException {
		int editMode = renderType.getEditMode();

		if (RenderType.isAlohaEditMode(editMode) && tag.isEditable()) {
			StringBuffer source = new StringBuffer();
			List<ParserTag> omitTags = new ArrayList<ParserTag>();
			List<ParserTag> omitTagsEdit = new ArrayList<ParserTag>();
			ParseStructRenderer.renderEditableTag(source, tag.render(result), tag, omitTags, omitTagsEdit, result);
			return source.toString();
		} else if (editMode == RenderType.EM_ALOHA_READONLY) {
			AlohaRenderer alohaRenderer = (AlohaRenderer) RendererFactory.getRenderer(ContentRenderer.RENDERER_ALOHA);
			return alohaRenderer.block(tag.render(result), tag, result);
		} else {
			return tag.render(result);
		}
	}

	/**
	 * Get an HTTP client that will trust self signed SSL certificates and does
	 * not hostname verification.
	 *
	 * @return An HTTP client which ignores insecure SSL connections
	 * @throws NodeException The custom SSL context can not be created
	 */
	public static CloseableHttpClient getHttpClient(boolean ignoreSslProblems) throws NodeException {
		HttpClientBuilder clientBuilder = HttpClients.custom();

		NodePreferences prefs = NodeConfigRuntimeConfiguration.getDefault().getNodeConfig().getDefaultPreferences();
		int connectTimeout = ObjectTransformer.getInt(prefs.getProperty("mesh.client.connectTimeout"), 60) * 1000;
		int callTimeout = ObjectTransformer.getInt(prefs.getProperty("mesh.client.callTimeout"), 60) * 1000;

		RequestConfig config = RequestConfig.custom()
				  .setConnectTimeout(connectTimeout)
				  .setConnectionRequestTimeout(connectTimeout)
				  .setSocketTimeout(callTimeout).build();
		clientBuilder.setDefaultRequestConfig(config);

		if (ignoreSslProblems) {
			SSLContext sslContext;

			try {
				sslContext = SSLContextBuilder.create()
					.loadTrustMaterial(new TrustSelfSignedStrategy())
					.build();
			} catch (GeneralSecurityException e) {
				throw new NodeException("Could not create non-verifying SSL context: " + e.getMessage(), e);
			}

			clientBuilder.setSSLSocketFactory(new SSLConnectionSocketFactory(sslContext, new NoopHostnameVerifier()));
		}

		return clientBuilder.build();
	}

	/**
	 * Construct the preview URL including the query parameters.
	 * When a branch is set in the current transaction (see {@link BranchTrx}), the global ID of the branch is added as parameter {@link #CMS_BRANCH_PARAMETER}.
	 *
	 * @param previewUrl The base preview URL
	 * @param renderMode The render mode
	 * @param node The node of the previewed page
	 * @return The URI created from {@code previewUrl} with the necessary query parameters
	 * @throws NodeException When the resulting URI would be invalid
	 */
	public static URI getPreviewUrl(String previewUrl, String renderMode, Node node) throws NodeException {
		try {
			URIBuilder builder = new URIBuilder(previewUrl);

			builder.addParameter("renderMode", renderMode);

			if (node.isChannel()) {
				builder.addParameter("channelUuid", MeshPublisher.getMeshUuid(node));
			}

			Branch branch = BranchTrx.getCurrentBranch();
			if (branch != null && branch.getGlobalId() != null) {
				builder.addParameter(CMS_BRANCH_PARAMETER, branch.getGlobalId().toString());
			}

			return builder.build();
		} catch (URISyntaxException e) {
			throw new NodeException(String.format("Invalid preview URL \"%s\": %s", previewUrl, e.getMessage()), e);
		}
	}

	/**
	 * Get the query string for a request, which is proxied to the portal: parameters {@link #CMS_BRANCH_PARAMETER} contained in the
	 * given query string are removed and, if a branch is given, the parameter is added with the global ID of the branch.
	 * So the portal only gets the branch, which was checked by the caller. If the query contains no such parameter and no branch is given,
	 * the query string is returned unchanged.
	 * @param rawQuery raw (encoded) query string (may be null)
	 * @param branchGlobalId global ID of the checked branch (may be null)
	 * @return query string (encoded, may be null or empty)
	 */
	public static String getPreviewBranchQuery(String rawQuery, String branchGlobalId) {
		List<NameValuePair> params = StringUtils.isEmpty(rawQuery) ? new ArrayList<>() : URLEncodedUtils.parse(rawQuery, StandardCharsets.UTF_8);
		boolean containsBranch = params.stream().anyMatch(param -> CMS_BRANCH_PARAMETER.equals(param.getName()));
		if (!containsBranch && branchGlobalId == null) {
			return rawQuery;
		}
		List<NameValuePair> filtered = new ArrayList<>();
		params.stream().filter(param -> !CMS_BRANCH_PARAMETER.equals(param.getName())).forEach(filtered::add);
		if (branchGlobalId != null) {
			filtered.add(new BasicNameValuePair(CMS_BRANCH_PARAMETER, branchGlobalId));
		}
		return URLEncodedUtils.format(filtered, StandardCharsets.UTF_8);
	}

	/**
	 * Get the text representation of the given renderMode
	 * @param renderMode renderMode
	 * @return textual representation
	 */
	protected static String getMode(int renderMode) {
		switch (renderMode) {
		case RenderType.EM_PUBLISH:
			return "publish";
		case RenderType.EM_LIVEPREVIEW:
			return "live";
		case RenderType.EM_ALOHA:
		case RenderType.EM_ALOHA_PREVIEW:
			return "edit";
		case RenderType.EM_PREVIEW:
		case RenderType.EM_ALOHA_READONLY:
			return "preview";
		default:
			return "";
		}
	}
}
