package com.gentics.contentnode.rest.resource.impl;

import static com.gentics.contentnode.rest.util.MiscUtils.load;
import static com.gentics.contentnode.rest.util.RequestParamHelper.embeddedParameterContainsAttribute;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import jakarta.ws.rs.BeanParam;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response.Status;

import com.gentics.contentnode.events.Events;
import com.gentics.contentnode.object.NodeObject;
import com.gentics.contentnode.rest.model.response.Message;
import com.gentics.contentnode.rest.util.Operator;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.tuple.Pair;

import com.gentics.api.lib.etc.ObjectTransformer;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.api.lib.i18n.I18nString;
import com.gentics.contentnode.branch.BranchView;
import com.gentics.contentnode.branch.ObjectTagDefinitionBranchHandler;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.etc.ContentNodeHelper;
import com.gentics.contentnode.exception.EntityInUseException;
import com.gentics.contentnode.exception.MissingFieldException;
import com.gentics.contentnode.exception.RestMappedException;
import com.gentics.contentnode.factory.AnyChannelTrx;
import com.gentics.contentnode.factory.ContentNodeFactory;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.factory.Wastebin;
import com.gentics.contentnode.factory.WastebinFilter;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.ObjectTag;
import com.gentics.contentnode.object.ObjectTagDefinition;
import com.gentics.contentnode.object.ObjectTagDefinitionCategory;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.PermHandler.ObjectPermission;
import com.gentics.contentnode.rest.exceptions.EntityNotFoundException;
import com.gentics.contentnode.rest.exceptions.InsufficientPrivilegesException;
import com.gentics.contentnode.rest.filters.Authenticated;
import com.gentics.contentnode.rest.filters.RequiredPerm;
import com.gentics.contentnode.rest.model.Construct;
import com.gentics.contentnode.rest.model.ObjectProperty;
import com.gentics.contentnode.rest.model.ObjectPropertyCategory;
import com.gentics.contentnode.rest.model.ObjectPropertyType;
import com.gentics.contentnode.rest.model.perm.PermType;
import com.gentics.contentnode.rest.model.request.BulkLinkUpdateRequest;
import com.gentics.contentnode.rest.model.response.ConstructListResponse;
import com.gentics.contentnode.rest.model.response.GenericResponse;
import com.gentics.contentnode.rest.model.response.Message.Type;
import com.gentics.contentnode.rest.model.response.NodeList;
import com.gentics.contentnode.rest.model.response.ObjectPropertyCategoryListResponse;
import com.gentics.contentnode.rest.model.response.ObjectPropertyCategoryLoadResponse;
import com.gentics.contentnode.rest.model.response.ObjectPropertyListResponse;
import com.gentics.contentnode.rest.model.response.ObjectPropertyLoadResponse;
import com.gentics.contentnode.rest.model.response.ResponseCode;
import com.gentics.contentnode.rest.model.response.ResponseInfo;
import com.gentics.contentnode.rest.resource.ObjectPropertyResource;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;
import com.gentics.contentnode.rest.resource.parameter.EmbedParameterBean;
import com.gentics.contentnode.rest.resource.parameter.FilterParameterBean;
import com.gentics.contentnode.rest.resource.parameter.ObjectPropertyParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PagingParameterBean;
import com.gentics.contentnode.rest.resource.parameter.SortParameterBean;
import com.gentics.contentnode.rest.util.ListBuilder;
import com.gentics.contentnode.rest.util.MiscUtils;
import com.gentics.contentnode.rest.util.PermFilter;
import com.gentics.contentnode.rest.util.ResolvableComparator;
import com.gentics.contentnode.rest.util.ResolvableFilter;
import com.gentics.lib.i18n.CNI18nString;

/**
 * Resource implementation of {@link ObjectPropertyResource}
 */
@Produces({ MediaType.APPLICATION_JSON })
@Authenticated
@Path("/objectproperty")
@RequiredPerm(type = PermHandler.TYPE_ADMIN, bit = PermHandler.PERM_VIEW)
@RequiredPerm(type = PermHandler.TYPE_CONADMIN, bit = PermHandler.PERM_VIEW)
@RequiredPerm(type = ObjectTagDefinition.TYPE_OBJTAG_DEFS, bit = PermHandler.PERM_VIEW)
public class ObjectPropertyResourceImpl implements ObjectPropertyResource {

	/** The prefix for all object property keywords. */
	private static final String KEYWORD_PREFIX = "object.";
	/** The pattern all object property keywords must match (letters, digits, '-' and '_' are allowed). */
	private static final Pattern KEYWORD_PATTERN = Pattern.compile("^[a-zA-Z0-9_-]{3,255}$");

	@GET
	@Override
	public ObjectPropertyListResponse list(@BeanParam SortParameterBean sorting, @BeanParam FilterParameterBean filter,
			@BeanParam PagingParameterBean paging, @BeanParam ObjectPropertyParameterBean typeFilter, @BeanParam EmbedParameterBean embed,
			@BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.view);
			List<Integer> types = null;
			if (typeFilter != null && !ObjectTransformer.isEmpty(typeFilter.types)) {
				types = typeFilter.types.stream().map(ObjectPropertyType::getCode).collect(Collectors.toList());
			}
			Set<Integer> ids = ObjectTagDefinitionBranchHandler.getVisibleIds(branch, types);

			ResolvableComparator<ObjectTagDefinition> sorter = ResolvableComparator.get(sorting, "id", "globalId", "name", "description", "keyword", "type", "required",
					"inheritable", "syncContentset", "syncChannelset", "syncVariants", "restricted", "construct.name",
					"category.name", "category.sortorder");
			if (sorter != null) {
				sorter.setNullsAsLast("category.sortorder");
			}

			ObjectPropertyListResponse response = ListBuilder.from(trx.getTransaction().getObjects(ObjectTagDefinition.class, ids), ObjectTagDefinition.TRANSFORM2REST)
					.filter(o -> PermFilter.get(ObjectPermission.view).matches(o))
					.filter(ResolvableFilter.get(filter, "id", "globalId", "name", "description", "keyword"))
					.sort(sorter)
					.embed(embed, "construct", ObjectTagDefinition.EMBED_CONSTRUCT)
					.embed(embed, "category", ObjectTagDefinition.EMBED_CATEGORY)
					.page(paging).to(new ObjectPropertyListResponse());

			trx.success();
			return response;
		}
	}

	@Override
	@POST
	public ObjectPropertyLoadResponse create(ObjectProperty objectProperty, @BeanParam BranchParameterBean branchParam) throws NodeException {
		if (objectProperty == null) {
			throw new RestMappedException(I18NHelper.get("objectproperty.required"))
				.setMessageType(Type.CRITICAL).setResponseCode(ResponseCode.INVALIDDATA).setStatus(Status.BAD_REQUEST);
		}

		// Remove the "object." prefix for the validity check (also handles null).
		String keyword = StringUtils.removeStart(objectProperty.getKeyword(), KEYWORD_PREFIX);

		if (StringUtils.isBlank(keyword)) {
			throw new RestMappedException(I18NHelper.get("keyword.required"))
				.setMessageType(Type.CRITICAL).setResponseCode(ResponseCode.INVALIDDATA).setStatus(Status.BAD_REQUEST);
		}

		keyword = keyword.trim();

		if (!KEYWORD_PATTERN.matcher(keyword).matches()) {
			throw new RestMappedException(I18NHelper.get("keyword.invalid"))
				.setMessageType(Type.CRITICAL).setResponseCode(ResponseCode.INVALIDDATA).setStatus(Status.BAD_REQUEST);
		}

		if (objectProperty.getType() == null) {
			throw new RestMappedException(I18NHelper.get("type.required"))
				.setMessageType(Type.CRITICAL).setResponseCode(ResponseCode.INVALIDDATA).setStatus(Status.BAD_REQUEST);
		}

		// Update the keyword from the request to make sure it starts with the "object." prefix.
		objectProperty.setKeyword(KEYWORD_PREFIX + keyword);

		try (Trx trx = ContentNodeHelper.trx(); AnyChannelTrx aCTrx = new AnyChannelTrx()) {
			Transaction t = trx.getTransaction();
			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);
			checkObjectPropertyExists(branch, -1, 0, objectProperty.getType(), objectProperty.getKeyword());

			if (!t.getPermHandler().canCreate(null, ObjectTagDefinition.class, null)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("objectproperty.nopermission"), null, null,
						ObjectTagDefinition.TYPE_OBJTAG_DEF, 0, PermType.create);
			}
			ObjectTagDefinition nodeObjectTagDefinition = ObjectTagDefinition.REST2NODE.apply(objectProperty, t.createObject(ObjectTagDefinition.class));
			if (branch != null) {
				nodeObjectTagDefinition.setBranchId(branch.getId());
			}
			nodeObjectTagDefinition.save();

			ObjectPropertyLoadResponse response = new ObjectPropertyLoadResponse(ObjectTagDefinition.TRANSFORM2REST.apply(nodeObjectTagDefinition.reload()),
					ResponseInfo.ok("Successfully created objectProperty"));

			trx.success();
			return response;
		}
	}

	@Override
	@GET
	@Path("/{id}")
	public ObjectPropertyLoadResponse get(
			@PathParam("id") String objectPropertyId,
			@BeanParam EmbedParameterBean embed, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx(); AnyChannelTrx aCTrx = new AnyChannelTrx()) {
			ObjectTagDefinition objectPropertyNode = loadDefinition(objectPropertyId, BranchView.getBranch(branchParam, ObjectPermission.view));
			ObjectProperty objectPropertyDto = ObjectTagDefinition.TRANSFORM2REST.apply(objectPropertyNode);

			if (embeddedParameterContainsAttribute(embed, "construct")) {
				ObjectTagDefinition.EMBED_CONSTRUCT.accept(objectPropertyDto);
			}
			if (embeddedParameterContainsAttribute(embed, "category")) {
				ObjectTagDefinition.EMBED_CATEGORY.accept(objectPropertyDto);
			}

			ObjectPropertyLoadResponse response = new ObjectPropertyLoadResponse(
					objectPropertyDto,
					ResponseInfo.ok("Successfully loaded objectProperty"));
			trx.success();
			return response;
		}
	}

	@Override
	@GET
	@Path("/{id}/constructs")
	public ConstructListResponse listObjectPropertyConstructs(@PathParam("id") String objectPropertyId, @BeanParam BranchParameterBean branchParam)
			throws NodeException {
		try (Trx trx = ContentNodeHelper.trx(); AnyChannelTrx aCTrx = new AnyChannelTrx()) {
			Transaction t = trx.getTransaction();

			if (!t.getPermHandler().canView(null, ObjectTagDefinition.class, null)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("objectproperty.nopermission"), null, null,
						ObjectTagDefinition.TYPE_OBJTAG_DEF, 0, PermType.read);
			}
			ObjectTagDefinition objectProperty = loadDefinition(objectPropertyId, BranchView.getBranch(branchParam, ObjectPermission.view));
			// the instances belong to the original of a copy in a branch
			if (objectProperty.getBranchOriginId() > 0) {
				objectProperty = t.getObject(ObjectTagDefinition.class, objectProperty.getBranchOriginId());
			}
			List<Construct> constructs = new ArrayList<>(objectProperty.getObjectTags().size());
			for (ObjectTag ot : objectProperty.getObjectTags()) {
				constructs.add(com.gentics.contentnode.object.Construct.TRANSFORM2REST.apply(ot.getConstruct()));
			}
			ConstructListResponse response = new ConstructListResponse();
			response.setResponseInfo(ResponseInfo.ok("Successfully loaded constructs, that use objectProperty"));
			response.setConstructs(constructs);

			trx.success();
			return response;
		}
	}

	@Override
	@GET
	@Path("/{id}/nodes")
	public NodeList listObjectPropertyNodes(@PathParam("id") String objectPropertyId, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx(); AnyChannelTrx aCTrx = new AnyChannelTrx()) {
			Transaction t = trx.getTransaction();

			if (!t.getPermHandler().canView(null, ObjectTagDefinition.class, null)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("objectproperty.nopermission"), null, null,
						ObjectTagDefinition.TYPE_OBJTAG_DEF, 0, PermType.read);
			}
			ObjectTagDefinition objectProperty = loadDefinition(objectPropertyId, BranchView.getBranch(branchParam, ObjectPermission.view));
			List<com.gentics.contentnode.rest.model.Node> constructs = new ArrayList<>(objectProperty.getNodes().size());
			for (Node node : objectProperty.getNodes()) {
				if (checkViewPermission(node)) {
					constructs.add(com.gentics.contentnode.object.Node.TRANSFORM2REST.apply(node));
				}
			}
			NodeList response = new NodeList();
			response.setResponseInfo(ResponseInfo.ok("Successfully loaded nodes, that are linked to the objectProperty"));
			response.setItems(constructs);

			trx.success();
			return response;
		}
	}

	@Override
	@PUT
	@Path("{id}")
	public ObjectPropertyLoadResponse update(@PathParam("id") String objectPropertyId, ObjectProperty objectProperty,
			@BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx(); AnyChannelTrx aCTrx = new AnyChannelTrx()) {
			Transaction t = trx.getTransaction();

			if (!t.getPermHandler().canEdit(null, ObjectTagDefinition.class, null)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("objectproperty.nopermission"), null, null,
						ObjectTagDefinition.TYPE_OBJTAG_DEF, 0, PermType.update);
			}
			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);
			ObjectTagDefinition update = loadDefinition(objectPropertyId, branch, ObjectPermission.edit);

			if (!StringUtils.isBlank(objectProperty.getKeyword())) {
				String keyword = StringUtils.removeStart(objectProperty.getKeyword(), KEYWORD_PREFIX);
				keyword = keyword.trim();
				if (!KEYWORD_PATTERN.matcher(keyword).matches()) {
					throw new RestMappedException(I18NHelper.get("keyword.invalid"))
						.setMessageType(Type.CRITICAL).setResponseCode(ResponseCode.INVALIDDATA).setStatus(Status.BAD_REQUEST);
				}

				// Update the keyword from the request to make sure it starts with the "object." prefix.
				objectProperty.setKeyword(KEYWORD_PREFIX + keyword);
				checkObjectPropertyExists(branch, update.getId(), update.getBranchOriginId(), update.getObjectTag().getObjType(), objectProperty.getKeyword());
			}

			boolean saved;
			if (branch != null) {
				// in a branch, the definition is modified in a copy, the instances are not changed (this is done when the branch is merged)
				update = ObjectTagDefinitionBranchHandler.getForModification(branch, update);
				update = ObjectTagDefinition.REST2NODE.apply(objectProperty, t.getObject(update, true));
				update.save();
				saved = false;
			} else {
				update = ObjectTagDefinition.REST2NODE.apply(objectProperty, t.getObject(update, true));
				saved = update.save();
			}

			if (saved) {
				updateCorrespondingObjectTags(update.getObjectTag());
				ContentNodeFactory.getInstance()
						.getFactory()
						.clear(ObjectTag.class);
			}

			ObjectPropertyLoadResponse response = new ObjectPropertyLoadResponse(ObjectTagDefinition.TRANSFORM2REST.apply(update.reload()),
					ResponseInfo.ok("Successfully updated object property"));

			trx.success();
			return response;
		}
	}

	/**
	 * Propagate construct, inheritable and required of the given definition objtag to all instances (object tags with the same type and keyword)
	 * @param objectTag objtag of the definition
	 * @throws NodeException
	 */
	public static void updateCorrespondingObjectTags(ObjectTag objectTag) throws NodeException {
		final String UPDATE_OBJECTTAG_SQL = "UPDATE `objtag` SET construct_id = ?, inheritable = ?, required = ? "
				+ "WHERE name = ? AND obj_type = ? AND obj_id != ?";

		DBUtils.update(UPDATE_OBJECTTAG_SQL, objectTag.getConstructId(), objectTag.isInheritable(), objectTag.isRequired(), objectTag.getName(), objectTag.getObjType(), 0);
	}

	@Override
	@DELETE
	@Path("{id}")
	public GenericResponse delete(@PathParam("id") String objectPropertyId, @QueryParam("wait") @DefaultValue("0") int wait,
			@BeanParam BranchParameterBean branchParam) throws NodeException {
		I18nString description = new CNI18nString("objectproperty.delete");

		description.setParameter("0", objectPropertyId);

		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);
			if (branch != null) {
				// in a branch, the definition is only marked as deleted (or removed, if created in the branch), instances are deleted when merging
				ObjectTagDefinitionBranchHandler.delete(branch, loadDefinition(objectPropertyId, branch, ObjectPermission.delete));
				I18nString message = new CNI18nString("objectproperty.delete.success");
				message.setParameter("0", objectPropertyId);
				trx.success();
				return new GenericResponse(new Message(Type.INFO, message.toString()), new ResponseInfo(ResponseCode.OK, message.toString()));
			}

			return Operator.execute(description.toString(), wait, () -> {
				try ( AnyChannelTrx aCTrx = new AnyChannelTrx()) {
					Transaction t = TransactionManager.getCurrentTransaction();

					if (!t.getPermHandler().canDelete(null, ObjectTagDefinition.class, null)) {
						throw new InsufficientPrivilegesException(
								I18NHelper.get("objectproperty.nopermission"),
								null,
								null,
								ObjectTagDefinition.TYPE_OBJTAG_DEF,
								0,
								PermType.delete);
					}

					ObjectTagDefinition toDelete = loadDefinition(objectPropertyId, null, ObjectPermission.delete);

					deleteWithInstances(toDelete);

					I18nString message = new CNI18nString("objectproperty.delete.success");

					message.setParameter("0", objectPropertyId);

					return new GenericResponse(new Message(Type.INFO, message.toString()), new ResponseInfo(ResponseCode.OK, message.toString()));
				}
			}, Function.identity());
		}
	}

	/**
	 * Delete the given definition with all its instances (object tags with the same type and keyword)
	 * @param toDelete definition to delete
	 * @throws NodeException
	 */
	public static void deleteWithInstances(ObjectTagDefinition toDelete) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		try (AnyChannelTrx aCTrx = new AnyChannelTrx()) {
			// delete all tags based on the definition
			for (ObjectTag tag : toDelete.getObjectTags()) {
				t.dirtObjectCache(ObjectTag.class, tag.getId(), true);

				NodeObject tagContainer = tag.getNodeObject();

				if (tagContainer != null) {
					t.dirtObjectCache(tagContainer.getObjectInfo().getObjectClass(), tagContainer.getId(), true);
				}

				if (tag.isEnabled()) {
					Events.trigger(tag, null, Events.DELETE);
				}

				tag.delete();
			}

			t.dirtObjectCache(ObjectTagDefinition.class, toDelete.getId(), true);
			toDelete.delete();
		}
	}

	@Override
	@POST
	@Path("/{id}/reset")
	public GenericResponse reset(@PathParam("id") String objectPropertyId, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);
			if (branch == null) {
				throw BranchView.badRequest("objectproperty.branch.required");
			}
			ObjectTagDefinitionBranchHandler.reset(branch, objectPropertyId);
			trx.success();
			return new GenericResponse(null, ResponseInfo.ok("Successfully reset object property"));
		}
	}

	@Override
	@POST
	@Path("/{id}/keep")
	public ObjectPropertyLoadResponse keep(@PathParam("id") String objectPropertyId, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);
			if (branch == null) {
				throw BranchView.badRequest("objectproperty.branch.required");
			}
			ObjectTagDefinition kept = ObjectTagDefinitionBranchHandler.keep(branch, objectPropertyId);
			ObjectPropertyLoadResponse response = new ObjectPropertyLoadResponse(ObjectTagDefinition.TRANSFORM2REST.apply(kept),
					ResponseInfo.ok("Successfully kept object property"));
			trx.success();
			return response;
		}
	}

	/**
	 * Load the definition with given ID, as visible in the given branch (see {@link ObjectTagDefinitionBranchHandler#resolve(Branch, ObjectTagDefinition)})
	 * @param id local or global ID
	 * @param branch optional branch
	 * @param perms permissions to check
	 * @return definition
	 * @throws NodeException if the definition does not exist (in the branch) or a permission is not granted
	 */
	protected ObjectTagDefinition loadDefinition(String id, Branch branch, ObjectPermission... perms) throws NodeException {
		ObjectTagDefinition definition = ObjectTagDefinitionBranchHandler.resolve(branch, MiscUtils.load(ObjectTagDefinition.class, id, perms));
		if (definition == null) {
			throw new EntityNotFoundException(I18NHelper.get("objectproperty.notfound", id));
		}
		return definition;
	}

	// overloads for the default branch, which declare NodeException (instead of Exception, like the defaults in the interface)

	@Override
	public ObjectPropertyListResponse list(SortParameterBean sorting, FilterParameterBean filter, PagingParameterBean paging,
			ObjectPropertyParameterBean typeFilter, EmbedParameterBean embed) throws NodeException {
		return list(sorting, filter, paging, typeFilter, embed, null);
	}

	@Override
	public ObjectPropertyLoadResponse create(ObjectProperty objectProperty) throws NodeException {
		return create(objectProperty, null);
	}

	@Override
	public ObjectPropertyLoadResponse get(String objectPropertyId, EmbedParameterBean embed) throws NodeException {
		return get(objectPropertyId, embed, null);
	}

	@Override
	public ObjectPropertyLoadResponse update(String objectPropertyId, ObjectProperty objectProperty) throws NodeException {
		return update(objectPropertyId, objectProperty, null);
	}

	@Override
	public GenericResponse delete(String objectPropertyId, int wait) throws NodeException {
		return delete(objectPropertyId, wait, null);
	}

	@Override
	public GenericResponse link(BulkLinkUpdateRequest request) throws NodeException {
		return link(request, null);
	}

	@Override
	public GenericResponse unlink(BulkLinkUpdateRequest request) throws NodeException {
		return unlink(request, null);
	}

	@Override
	public ConstructListResponse listObjectPropertyConstructs(String objectPropertyId) throws NodeException {
		return listObjectPropertyConstructs(objectPropertyId, null);
	}

	@Override
	public NodeList listObjectPropertyNodes(String objectPropertyId) throws NodeException {
		return listObjectPropertyNodes(objectPropertyId, null);
	}

	@Override
	@GET
	@Path("/category")
	public ObjectPropertyCategoryListResponse listCategories(@BeanParam SortParameterBean sorting, @BeanParam FilterParameterBean filter,
			@BeanParam PagingParameterBean paging, @BeanParam EmbedParameterBean embed) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Set<Integer> ids = null;
			ids = DBUtils.select("SELECT id FROM objprop_category", DBUtils.IDS);

			Map<String, String> fieldMap = new HashMap<>();
			fieldMap.put("sortOrder", "sortorder");

			ResolvableComparator<ObjectTagDefinitionCategory> sorter = ResolvableComparator.get(sorting, fieldMap, "id", "globalId", "name", "sortorder", "sortOrder");
			if (sorter != null) {
				sorter.setNullsAsLast("sortorder", "sortOrder");
			}

			ObjectPropertyCategoryListResponse response = ListBuilder.from(trx.getTransaction().getObjects(ObjectTagDefinitionCategory.class, ids), ObjectTagDefinitionCategory.TRANSFORM2REST)
					.filter(o -> PermFilter.get(ObjectPermission.view).matches(o))
					.filter(ResolvableFilter.get(filter, fieldMap, "id", "globalId", "name", "sortorder", "sortOrder"))
					.sort(sorter)
					.page(paging).to(new ObjectPropertyCategoryListResponse());

			trx.success();
			return response;
		}
	}

	@Override
	@POST
	@Path("/category")
	public ObjectPropertyCategoryLoadResponse createCategory(ObjectPropertyCategory category) throws NodeException {
		if (category == null) {
			throw new MissingFieldException("category");
		}
		if (category.getName() == null && category.getNameI18n() == null) {
			throw new RestMappedException(I18NHelper.get("name.i18n.required"))
				.setMessageType(Type.CRITICAL).setResponseCode(ResponseCode.INVALIDDATA).setStatus(Status.BAD_REQUEST);
		}
		try (Trx trx = ContentNodeHelper.trx(); AnyChannelTrx aCTrx = new AnyChannelTrx()) {
			Transaction t = trx.getTransaction();

			if (!t.getPermHandler().canCreate(null, ObjectTagDefinitionCategory.class, null)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("objprop_category.nopermission"), null, null,
						ObjectTagDefinitionCategory.TYPE_OBJTAG_DEF_CATEGORY, 0, PermType.create);
			}
			ObjectTagDefinitionCategory object = ObjectTagDefinitionCategory.REST2NODE.apply(category, t.createObject(ObjectTagDefinitionCategory.class));
			object.save();

			ObjectPropertyCategoryLoadResponse response = new ObjectPropertyCategoryLoadResponse(ObjectTagDefinitionCategory.TRANSFORM2REST.apply(object.reload()),
					ResponseInfo.ok("Successfully created object property category"));

			trx.success();
			return response;
		}
	}

	@Override
	@GET
	@Path("/category/{id}")
	public ObjectPropertyCategoryLoadResponse getCategory(@PathParam("id") String categoryId) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx(); AnyChannelTrx aCTrx = new AnyChannelTrx()) {
			Transaction t = trx.getTransaction();

			if (!t.getPermHandler().canView(null, ObjectTagDefinitionCategory.class, null)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("objprop_category.nopermission"), null, null,
						ObjectTagDefinitionCategory.TYPE_OBJTAG_DEF_CATEGORY, 0, PermType.read);
			}
			ObjectTagDefinitionCategory category = load(ObjectTagDefinitionCategory.class, categoryId);
			if (category == null) {
				I18nString message = new CNI18nString("objprop_category.notfound");
				message.setParameter("0", categoryId);
				throw new EntityNotFoundException(message.toString());
			}
			ObjectPropertyCategoryLoadResponse response = new ObjectPropertyCategoryLoadResponse(ObjectTagDefinitionCategory.TRANSFORM2REST.apply(category),
					ResponseInfo.ok("Successfully loaded object property category"));

			trx.success();
			return response;
		}
	}

	@Override
	@PUT
	@Path("/category/{id}")
	public ObjectPropertyCategoryLoadResponse updateCategory(@PathParam("id") String categoryId, ObjectPropertyCategory category) throws NodeException {
		if (category == null) {
			throw new MissingFieldException("category");
		}
		if (category.getName() == null && category.getNameI18n() == null) {
			throw new RestMappedException(I18NHelper.get("name.i18n.required"))
				.setMessageType(Type.CRITICAL).setResponseCode(ResponseCode.INVALIDDATA).setStatus(Status.BAD_REQUEST);
		}
		try (Trx trx = ContentNodeHelper.trx(); AnyChannelTrx aCTrx = new AnyChannelTrx()) {
			Transaction t = trx.getTransaction();

			if (!t.getPermHandler().canEdit(null, ObjectTagDefinitionCategory.class, null)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("objprop_category.nopermission"), null, null,
						ObjectTagDefinitionCategory.TYPE_OBJTAG_DEF_CATEGORY, 0, PermType.update);
			}
			ObjectTagDefinitionCategory update = load(ObjectTagDefinitionCategory.class, categoryId, ObjectPermission.edit);
			if (update == null) {
				I18nString message = new CNI18nString("objprop_category.notfound");
				message.setParameter("0", categoryId);
				throw new EntityNotFoundException(message.toString());
			}
			update = ObjectTagDefinitionCategory.REST2NODE.apply(category, t.getObject(update, true));
			update.save();

			ObjectPropertyCategoryLoadResponse response = new ObjectPropertyCategoryLoadResponse(ObjectTagDefinitionCategory.TRANSFORM2REST.apply(update.reload()),
					ResponseInfo.ok("Successfully updated object property category"));

			trx.success();
			return response;
		}
	}

	@Override
	@DELETE
	@Path("/category/{id}")
	public GenericResponse deleteCategory(@PathParam("id") String categoryId) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx(); AnyChannelTrx aCTrx = new AnyChannelTrx()) {
			Transaction t = trx.getTransaction();

			if (!t.getPermHandler().canDelete(null, ObjectTagDefinitionCategory.class, null)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("objprop_category.nopermission"), null, null,
						ObjectTagDefinitionCategory.TYPE_OBJTAG_DEF_CATEGORY, 0, PermType.delete);
			}
			ObjectTagDefinitionCategory toDelete = load(ObjectTagDefinitionCategory.class, categoryId, ObjectPermission.delete);
			if (toDelete == null) {
				I18nString message = new CNI18nString("objprop_category.notfound");
				message.setParameter("0", categoryId);
				throw new EntityNotFoundException(message.toString());
			}
			try (WastebinFilter wb = Wastebin.INCLUDE.set()) {
				if (!toDelete.getObjectTagDefinitions().isEmpty()) {
					CNI18nString message = new CNI18nString("resource.cannotdelete");
					message.setParameter("0", "Object Tag Definition Category");
					message.setParameter("1", toDelete.getName());
					message.setParameter("2", "Object Tag Definition");
					message.setParameter("3", toDelete.getObjectTagDefinitions().stream().map(ObjectTagDefinition::getName).collect(Collectors.joining(", ")));
					throw new EntityInUseException(message.toString());
				}
			}
			toDelete.delete();

			trx.success();
			return new GenericResponse(null, ResponseInfo.ok("Successfully deleted object property category"));
		}
	}

	@POST
	@Path("/link/nodes")
	@Override
	public GenericResponse link(BulkLinkUpdateRequest request, @BeanParam BranchParameterBean branchParam) throws NodeException {
		return changeLinkStatus(request, true, branchParam);
	}

	@POST
	@Path("/unlink/nodes")
	@Override
	public GenericResponse unlink(BulkLinkUpdateRequest request, @BeanParam BranchParameterBean branchParam) throws NodeException {
		return changeLinkStatus(request, false, branchParam);
	}

	private GenericResponse changeLinkStatus(BulkLinkUpdateRequest request, boolean add, BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx(); AnyChannelTrx aCTrx = new AnyChannelTrx()) {
			Transaction t = trx.getTransaction();

			if (!t.getPermHandler().canEdit(null, ObjectTagDefinition.class, null)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("objectproperty.nopermission"), null, null,
						ObjectTagDefinition.TYPE_OBJTAG_DEF, 0, PermType.update);
			}

			Set<Node> nodes = new HashSet<>(); 
			for (Integer nodeId : request.getIds()) {
				Node givenNode = load(Node.class, Integer.toString(nodeId));
				givenNode = load(Node.class, Integer.toString(givenNode.getMaster().getId()));
				nodes.add(givenNode);
			}

			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);
			for (String objectPropertyId : request.getTargetIds()) {
				ObjectTagDefinition update = loadDefinition(objectPropertyId, branch, ObjectPermission.edit);
				// node assignments of definitions of the default branch are not branched, in a branch only definitions created in the branch can be linked
				if (branch != null && (update.getBranchId() != branch.getId() || update.getBranchOriginId() != 0)) {
					throw BranchView.badRequest("objectproperty.assign.branch", update.getName());
				}

				update = t.getObject(update, true);
				if (add) {
					// add
					update.getNodes().addAll(nodes);
				} else {
					// remove
					update.getNodes().removeAll(nodes);
				}

				update.save();
			}

			trx.success();
			return new GenericResponse(null, ResponseInfo.ok("Successfully " + (add ? "" : "un") + "linked object properties against nodes"));
		}
	}

	/**
	 * Check whether the user is allowed to see the given node or any of its channels.
	 * Currently, there are no real channel specific permissions, so this might be worked around by giving a user
	 * the permission to see the channel, but not its master node. Therefore, in order to list the constructs for the given node,
	 * the user must be allowed to see either the node or any of its channels.
	 *
	 * @param node node
	 * @return true if the user is allowed to see either the node or any of its channels
	 * @throws NodeException
	 */
	private boolean checkViewPermission(Node node) throws NodeException {
		if (node == null) {
			return false;
		}
		if (PermHandler.ObjectPermission.view.checkObject(node.getFolder())) {
			return true;
		} else {
			Collection<Node> channels = node.getChannels();

			for (Node channel : channels) {
				if (checkViewPermission(channel)) {
					return true;
				}
			}

			return false;
		}
	}

	/**
	 * Check whether an object property with given type and keyword exists among the object properties visible in the given branch
	 * (excluding the given object property and its original)
	 * @param branch optional branch
	 * @param id object ID (-1 for new object properties)
	 * @param originId ID of the original (0 if none)
	 * @param objType object type
	 * @param keyword keyword (must be prefixed with object.)
	 * @throws RestMappedException
	 * @throws NodeException
	 */
	private void checkObjectPropertyExists(Branch branch, int id, int originId, int objType, String keyword) throws RestMappedException, NodeException {
		Pair<String, Object[]> hidden = ObjectTagDefinitionBranchHandler.getHiddenIdsSql(branch != null ? branch.getId() : 0, id, originId);
		if (!DBUtils.select("SELECT id FROM objtag WHERE obj_type = ? AND name = ? AND obj_id = ? AND id != ? AND id NOT IN (" + hidden.getLeft() + ")", ps -> {
					ps.setInt(1, objType);
					ps.setString(2, keyword);
					ps.setInt(3, 0);
					ps.setInt(4, id);
					int index = 5;
					for (Object param : hidden.getRight()) {
						ps.setObject(index++, param);
					}
				}, DBUtils.IDS).isEmpty()) {
			throw new RestMappedException(I18NHelper.get("objectproperty.duplicate", keyword))
				.setMessageType(Type.CRITICAL).setResponseCode(ResponseCode.INVALIDDATA).setStatus(Status.CONFLICT);
		}
	}
}
