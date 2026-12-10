package com.gentics.contentnode.rest.resource.impl;

import static com.gentics.contentnode.rest.util.MiscUtils.NEW_FIELD_CHECKER;
import static com.gentics.contentnode.rest.util.MiscUtils.UPDATE_FIELD_CHECKER;
import static com.gentics.contentnode.rest.util.MiscUtils.checkBody;
import static com.gentics.contentnode.rest.util.MiscUtils.checkBodyWithFunction;
import static com.gentics.contentnode.rest.util.MiscUtils.checkFields;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;

import jakarta.ws.rs.BeanParam;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.Response.Status;

import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.tuple.Pair;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.branch.BranchView;
import com.gentics.contentnode.branch.DatasourceBranchHandler;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.etc.ContentNodeHelper;
import com.gentics.contentnode.exception.DuplicateValueException;
import com.gentics.contentnode.exception.RestMappedException;
import com.gentics.contentnode.factory.C;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.factory.UniquifyHelper;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.Construct;
import com.gentics.contentnode.object.DatasourceEntry;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.PermHandler.ObjectPermission;
import com.gentics.contentnode.rest.exceptions.EntityNotFoundException;
import com.gentics.contentnode.rest.exceptions.InsufficientPrivilegesException;
import com.gentics.contentnode.rest.filters.Authenticated;
import com.gentics.contentnode.rest.filters.RequiredPerm;
import com.gentics.contentnode.rest.model.Datasource;
import com.gentics.contentnode.rest.model.DatasourceEntryModel;
import com.gentics.contentnode.rest.model.perm.PermType;
import com.gentics.contentnode.rest.model.response.ConstructList;
import com.gentics.contentnode.rest.model.response.DatasourceEntryListResponse;
import com.gentics.contentnode.rest.model.response.DatasourceEntryResponse;
import com.gentics.contentnode.rest.model.response.DatasourceLoadResponse;
import com.gentics.contentnode.rest.model.response.PagedDatasourceListResponse;
import com.gentics.contentnode.rest.model.response.ResponseCode;
import com.gentics.contentnode.rest.model.response.ResponseInfo;
import com.gentics.contentnode.rest.resource.DatasourceResource;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;
import com.gentics.contentnode.rest.resource.parameter.EmbedParameterBean;
import com.gentics.contentnode.rest.resource.parameter.FilterParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PagingParameterBean;
import com.gentics.contentnode.rest.resource.parameter.SortParameterBean;
import com.gentics.contentnode.rest.util.ListBuilder;
import com.gentics.contentnode.rest.util.MiscUtils;
import com.gentics.contentnode.rest.util.PermFilter;
import com.gentics.contentnode.rest.util.ResolvableComparator;
import com.gentics.contentnode.rest.util.ResolvableFilter;

@Produces({ MediaType.APPLICATION_JSON })
@Authenticated
@Path("/datasource")
@RequiredPerm(type = PermHandler.TYPE_ADMIN, bit = PermHandler.PERM_VIEW)
@RequiredPerm(type = PermHandler.TYPE_CONADMIN, bit = PermHandler.PERM_VIEW)
@RequiredPerm(type = com.gentics.contentnode.object.Datasource.TYPE_DATASOURCE, bit = PermHandler.PERM_VIEW)
public class DatasourceResourceImpl implements DatasourceResource {
	@GET
	@Override
	public PagedDatasourceListResponse list(@BeanParam SortParameterBean sorting, @BeanParam FilterParameterBean filter,
			@BeanParam PagingParameterBean paging, @BeanParam BranchParameterBean branch) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			List<Integer> ids = BranchView.getVisibleIds(C.Tables.DATASOURCE, BranchView.getBranch(branch, ObjectPermission.view));
			trx.success();

			Map<String, String> fieldMap = new HashMap<>();
			fieldMap.put("type", "sourceType");

			return ListBuilder.from(trx.getTransaction().getObjects(com.gentics.contentnode.object.Datasource.class, ids), com.gentics.contentnode.object.Datasource.TRANSFORM2REST)
					.filter(o -> !o.isInternal())
					.filter(o -> PermFilter.get(ObjectPermission.view).matches(o))
					.filter(ResolvableFilter.get(filter, fieldMap, "id", "globalId", "name", "type"))
					.sort(ResolvableComparator.get(sorting, fieldMap, "id", "globalId", "name", "type"))
					.page(paging).to(new PagedDatasourceListResponse());
		}
	}

	@POST
	@Override
	public DatasourceLoadResponse create(Datasource datasource, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Transaction t = trx.getTransaction();
			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);

			if (!t.getPermHandler().canCreate(null, com.gentics.contentnode.object.Datasource.class, null)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("datasource.nopermission"), null, null,
						com.gentics.contentnode.object.Datasource.TYPE_DATASOURCE, 0, PermType.create);
			}

			checkBodyWithFunction(datasource, NEW_FIELD_CHECKER, d -> Pair.of(I18NHelper.get("name"), d.getName()), d -> Pair.of(I18NHelper.get("type"), d.getType()));

			// check for uniqueness of name (within the view of the branch)
			assertUniqueName(datasource.getName(), branch != null ? branch.getId() : 0, -1, 0);

			com.gentics.contentnode.object.Datasource nodeDatasource = t.createObject(com.gentics.contentnode.object.Datasource.class);
			if (branch != null) {
				nodeDatasource.setBranchId(branch.getId());
			}
			nodeDatasource = com.gentics.contentnode.object.Datasource.REST2NODE.apply(datasource, nodeDatasource);
			nodeDatasource.save();

			DatasourceLoadResponse response = new DatasourceLoadResponse(
					ResponseInfo.ok("Successfully created datasource"),
					com.gentics.contentnode.object.Datasource.TRANSFORM2REST.apply(t.getObject(nodeDatasource)));

			trx.success();
			return response;
		}
	}

	@GET
	@Path("/{id}")
	@Override
	public DatasourceLoadResponse get(@PathParam("id") String id, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			com.gentics.contentnode.object.Datasource datasource = load(id, branchParam);

			DatasourceLoadResponse response = new DatasourceLoadResponse(
					ResponseInfo.ok("Successfully loaded datasource"),
					com.gentics.contentnode.object.Datasource.TRANSFORM2REST.apply(datasource));
			trx.success();
			return response;
		}
	}

	@PUT
	@Path("/{id}")
	@Override
	public DatasourceLoadResponse update(@PathParam("id") String id, Datasource datasource, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			checkBody(datasource);

			Transaction t = TransactionManager.getCurrentTransaction();
			com.gentics.contentnode.object.Datasource nodeDatasource = loadForModification(id, branchParam);

			// check for uniqueness of name (within the view of the branch)
			if (!StringUtils.isBlank(datasource.getName())) {
				assertUniqueName(datasource.getName(), nodeDatasource.getBranchId(), nodeDatasource.getId(), nodeDatasource.getBranchOriginId());
			}

			nodeDatasource = com.gentics.contentnode.object.Datasource.REST2NODE.apply(datasource,
					t.getObject(nodeDatasource, true));
			nodeDatasource.save();

			DatasourceLoadResponse response = new DatasourceLoadResponse(
					ResponseInfo.ok("Successfully updated datasource"),
					com.gentics.contentnode.object.Datasource.TRANSFORM2REST.apply(t.getObject(nodeDatasource)));

			trx.success();
			return response;
		}
	}

	@DELETE
	@Path("/{id}")
	@Override
	public Response delete(@PathParam("id") String id, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Transaction t = TransactionManager.getCurrentTransaction();
			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);
			com.gentics.contentnode.object.Datasource nodeDatasource = load(id, branch, ObjectPermission.delete);

			if (branch != null) {
				// check whether the datasource is used by constructs visible in the branch
				if (!DatasourceBranchHandler.getUsingConstructIds(branch, List.of(nodeDatasource.getId(), nodeDatasource.getBranchOriginId())).isEmpty()) {
					throw DatasourceBranchHandler.inUse();
				}
				DatasourceBranchHandler.delete(branch, nodeDatasource);
				trx.success();
				return Response.noContent().build();
			}

			// check whether datasource is still in use
			int usageCount = DBUtils.select(
					"SELECT COUNT(*) c FROM construct c INNER JOIN part p ON p.construct_id = c.id WHERE p.type_id IN (29,30) AND p.info_int = ?",
					stmt -> {
						stmt.setInt(1, nodeDatasource.getId());
					}, DBUtils.firstInt("c"));

			if (usageCount > 0) {
				throw new RestMappedException(I18NHelper.get("datasource_delete_error"))
						.setResponseCode(ResponseCode.INVALIDDATA).setStatus(Status.CONFLICT);
			}

			t.getObject(nodeDatasource, true).delete();

			trx.success();
			return Response.noContent().build();
		}
	}

	@GET
	@Path("/{id}/constructs")
	@Override
	public ConstructList constructs(@PathParam("id") String id, @BeanParam SortParameterBean sorting, @BeanParam FilterParameterBean filter,
			@BeanParam PagingParameterBean paging, @BeanParam EmbedParameterBean embed, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.view);
			com.gentics.contentnode.object.Datasource datasource = load(id, branch);

			// constructs visible in the branch (or the default branch), which reference the datasource (or its original)
			Set<Integer> constructIds = DatasourceBranchHandler.getUsingConstructIds(branch,
					List.of(datasource.getId(), datasource.getBranchOriginId()));
			List<Construct> constructs = trx.getTransaction().getObjects(Construct.class, constructIds);

			Map<String, String> fieldMap = new HashMap<>();
			fieldMap.put("category", "category.name");

			ConstructList response = ListBuilder.from(constructs, Construct.TRANSFORM2REST)
					.filter(o -> PermFilter.get(ObjectPermission.view).matches(o))
					.filter(ResolvableFilter.get(filter, fieldMap, "id", "globalId", "name", "keyword", "description", "category"))
					.sort(ResolvableComparator.get(sorting, fieldMap, "id", "globalId", "name", "keyword", "description", "category"))
					.embed(embed, "category", com.gentics.contentnode.object.Construct.EMBED_CATEGORY)
					.page(paging).to(new ConstructList());

			trx.success();
			return response;
		}
	}

	@GET
	@Path("/{id}/entries")
	@Override
	public DatasourceEntryListResponse listEntries(@PathParam("id") String id, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			com.gentics.contentnode.object.Datasource datasource = load(id, branchParam);

			DatasourceEntryListResponse response = ListBuilder.from(datasource.getEntries(), DatasourceEntry.TRANSFORM2REST)
					.to(new DatasourceEntryListResponse());

			trx.success();
			return response;
		}
	}

	@POST
	@Path("/{id}/entries")
	@Override
	public DatasourceEntryResponse addEntry(@PathParam("id") String id, DatasourceEntryModel item, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			checkBodyWithFunction(item, NEW_FIELD_CHECKER, i -> Pair.of(I18NHelper.get("key"), i.getKey()), i -> Pair.of(I18NHelper.get("value"), i.getValue()));

			com.gentics.contentnode.object.Datasource datasource = loadForModification(id, branchParam);

			// check uniqueness of dsid (if given), key and value
			if (UniquifyHelper.findConflictingValues(item.getKey(),
					"SELECT dskey FROM datasource_value WHERE datasource_id = ? AND dskey = ?", datasource.getId())) {
				throw new DuplicateValueException("key", item.getKey());
			}
			if (UniquifyHelper.findConflictingValues(item.getValue(),
					"SELECT value FROM datasource_value WHERE datasource_id = ? AND value = ?", datasource.getId())) {
				throw new DuplicateValueException("value", item.getValue());
			}
			if (item.getDsId() != null && UniquifyHelper.findConflictingValues(item.getDsId(),
					"SELECT dsid FROM datasource_value WHERE datasource_id = ? AND dsid = ?", datasource.getId())) {
				throw new DuplicateValueException("dsId", Integer.toString(item.getDsId()));
			}

			// determine current maximum dsid
			AtomicInteger maxDsId = new AtomicInteger(datasource.getEntries().stream().mapToInt(DatasourceEntry::getDsid).max().orElse(0));

			datasource = trx.getTransaction().getObject(datasource, true);

			DatasourceEntry entry = DatasourceEntry.REST2NODE.apply(item,
					trx.getTransaction().createObject(DatasourceEntry.class));

			// if no dsid given, set it to the next free value
			if (item.getDsId() == null) {
				entry.setDsid(maxDsId.incrementAndGet());
			}

			datasource.getEntries().add(entry);
			datasource.save();
			trx.success();
			return new DatasourceEntryResponse(new ResponseInfo(ResponseCode.OK, "Successfully created datasource entry"),
					DatasourceEntry.TRANSFORM2REST.apply(entry));
		}
	}

	@GET
	@Path("/{id}/entries/{entryId}")
	@Override
	public DatasourceEntryResponse getEntry(@PathParam("id") String id, @PathParam("entryId") String entryId, @BeanParam BranchParameterBean branchParam)
			throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			com.gentics.contentnode.object.Datasource datasource = load(id, branchParam);

			DatasourceEntry entry = MiscUtils.get(DatasourceEntry.class, datasource.getEntries(), DatasourceBranchHandler.translateEntryId(datasource, entryId));
			DatasourceEntryResponse response = new DatasourceEntryResponse(
					new ResponseInfo(ResponseCode.OK, "Successfully fetched datasource entry"),
					DatasourceEntry.TRANSFORM2REST.apply(entry));
			trx.success();

			return response;
		}
	}

	@PUT
	@Path("/{id}/entries/{entryId}")
	@Override
	public DatasourceEntryResponse updateEntry(@PathParam("id") String id, @PathParam("entryId") String requestedEntryId, DatasourceEntryModel item,
			@BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			checkBodyWithFunction(item, UPDATE_FIELD_CHECKER, i -> Pair.of(I18NHelper.get("key"), i.getKey()), i -> Pair.of(I18NHelper.get("value"), i.getValue()));

			com.gentics.contentnode.object.Datasource datasource = loadForModification(id, branchParam);
			String entryId = DatasourceBranchHandler.translateEntryId(datasource, requestedEntryId);
			DatasourceEntry entry = MiscUtils.get(DatasourceEntry.class, datasource.getEntries(), entryId);

			// check uniqueness
			if (!StringUtils.isBlank(item.getKey()) && UniquifyHelper.findConflictingValues(item.getKey(),
					"SELECT dskey FROM datasource_value WHERE datasource_id = ? AND id != ? AND dskey = ?",
					datasource.getId(), entry.getId())) {
				throw new DuplicateValueException("key", item.getKey());
			}
			if (!StringUtils.isBlank(item.getValue()) && UniquifyHelper.findConflictingValues(item.getValue(),
					"SELECT value FROM datasource_value WHERE datasource_id = ? AND id != ? AND value = ?",
					datasource.getId(), entry.getId())) {
				throw new DuplicateValueException("value", item.getValue());
			}
			// dsid cannot be changed
			item.setDsId(null);

			// get editable copy and do the update
			datasource = trx.getTransaction().getObject(datasource, true);
			entry = MiscUtils.get(DatasourceEntry.class, datasource.getEntries(), entryId);

			entry = DatasourceEntry.REST2NODE.apply(item, entry);
			datasource.save();
			trx.success();

			return new DatasourceEntryResponse(new ResponseInfo(ResponseCode.OK, "Successfully updated datasource entry"),
					DatasourceEntry.TRANSFORM2REST.apply(entry));
		}
	}

	@DELETE
	@Path("/{id}/entries/{entryId}")
	@Override
	public Response deleteEntry(@PathParam("id") String id, @PathParam("entryId") String entryId, @BeanParam BranchParameterBean branchParam)
			throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			com.gentics.contentnode.object.Datasource datasource = loadForModification(id, branchParam);
			String translatedEntryId = DatasourceBranchHandler.translateEntryId(datasource, entryId);
			datasource = trx.getTransaction().getObject(datasource, true);
			DatasourceEntry entry = MiscUtils.get(DatasourceEntry.class, datasource.getEntries(), translatedEntryId);

			datasource.getEntries().remove(entry);
			datasource.save();
			trx.success();

			return Response.noContent().build();
		}
	}

	@PUT
	@Path("/{id}/entries")
	@Override
	public DatasourceEntryListResponse updateEntryList(@PathParam("id") String id, List<DatasourceEntryModel> items,
			@BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			checkBody(items);

			com.gentics.contentnode.object.Datasource datasource = loadForModification(id, branchParam);
			// in a copy, entries may also be identified by the IDs of the entries of the original
			Map<Integer, Integer> originEntryIds = new HashMap<>();
			for (DatasourceEntry entry : datasource.getEntries()) {
				if (entry.getBranchOriginId() > 0) {
					originEntryIds.put(entry.getBranchOriginId(), entry.getId());
				}
			}
			datasource = trx.getTransaction().getObject(datasource, true);

			// determine current maximum dsid
			AtomicInteger maxDsId = new AtomicInteger(datasource.getEntries().stream().mapToInt(DatasourceEntry::getDsid).max().orElse(0));

			// get the current entries as Map id -> entry, in order to find entries, which are updated with the request
			Map<Integer, DatasourceEntry> entryMap = new HashMap<>(datasource.getEntries().stream().collect(Collectors.toMap(e -> e.getId(), e -> e)));

			// prepare new list
			List<DatasourceEntry> newEntries = new ArrayList<>();

			for (DatasourceEntryModel item : items) {
				DatasourceEntry entry = null;
				// check whether entry already exists, and needs to be updated
				if (item.getId() != null) {
					entry = entryMap.get(item.getId());
					if (entry == null && originEntryIds.containsKey(item.getId())) {
						entry = entryMap.get(originEntryIds.get(item.getId()));
					}
				}

				// if entry did not exist, we need to create a new one
				if (entry == null) {
					entry = trx.getTransaction().createObject(DatasourceEntry.class);

					// for new entries, sufficient data needs to be provided
					checkFields(NEW_FIELD_CHECKER, () -> Pair.of(I18NHelper.get("key"), item.getKey()), () -> Pair.of(I18NHelper.get("value"), item.getValue()));

					// if no dsid was given, create a new one
					if (item.getDsId() == null) {
						item.setDsId(maxDsId.incrementAndGet());
					}
				} else {
					// for updating, we check that nothing is set to ""
					checkFields(UPDATE_FIELD_CHECKER, () -> Pair.of(I18NHelper.get("key"), item.getKey()), () -> Pair.of(I18NHelper.get("value"), item.getValue()));
				}

				// update the entry with the given data
				entry = DatasourceEntry.REST2NODE.apply(item, entry);

				// add the entry to the new list
				newEntries.add(entry);
			}

			// check uniqueness
			Set<String> keys = new HashSet<>();
			Set<String> values = new HashSet<>();
			Set<Integer> dsIds = new HashSet<>();
			for (DatasourceEntry entry : newEntries) {
				if (!keys.add(entry.getKey())) {
					throw new DuplicateValueException("key", entry.getKey());
				}
				if (!values.add(entry.getValue())) {
					throw new DuplicateValueException("value", entry.getValue());
				}
				if (!dsIds.add(entry.getDsid())) {
					throw new DuplicateValueException("dsId", Integer.toString(entry.getDsid()));
				}
			}

			// clear the original list and add entries from the new list (in order)
			List<DatasourceEntry> entries = datasource.getEntries();
			entries.clear();
			entries.addAll(newEntries);

			// save datasource and reload
			datasource.save();
			// we need to commit the transaction (without closing), in order to have entries
			// deleted (which is done at commit time). Otherwise, deleted entries would still be contained in the result
			trx.getTransaction().commit(false);
			datasource = datasource.reload();

			DatasourceEntryListResponse response = ListBuilder.from(datasource.getEntries(), DatasourceEntry.TRANSFORM2REST)
					.to(new DatasourceEntryListResponse());

			trx.success();
			return response;
		}
	}

	// overloads for the default branch, which declare NodeException (instead of Exception, like the defaults in the interface)

	@Override
	public PagedDatasourceListResponse list(SortParameterBean sorting, FilterParameterBean filter, PagingParameterBean paging) throws NodeException {
		return list(sorting, filter, paging, null);
	}

	@Override
	public DatasourceLoadResponse create(Datasource datasource) throws NodeException {
		return create(datasource, null);
	}

	@Override
	public DatasourceLoadResponse get(String id) throws NodeException {
		return get(id, null);
	}

	@Override
	public DatasourceLoadResponse update(String id, Datasource datasource) throws NodeException {
		return update(id, datasource, null);
	}

	@Override
	public Response delete(String id) throws NodeException {
		return delete(id, null);
	}

	@Override
	public ConstructList constructs(String id, SortParameterBean sorting, FilterParameterBean filter, PagingParameterBean paging, EmbedParameterBean embed)
			throws NodeException {
		return constructs(id, sorting, filter, paging, embed, null);
	}

	@Override
	public DatasourceEntryListResponse listEntries(String id) throws NodeException {
		return listEntries(id, null);
	}

	@Override
	public DatasourceEntryResponse addEntry(String id, DatasourceEntryModel item) throws NodeException {
		return addEntry(id, item, null);
	}

	@Override
	public DatasourceEntryResponse getEntry(String id, String entryId) throws NodeException {
		return getEntry(id, entryId, null);
	}

	@Override
	public DatasourceEntryResponse updateEntry(String id, String entryId, DatasourceEntryModel item) throws NodeException {
		return updateEntry(id, entryId, item, null);
	}

	@Override
	public Response deleteEntry(String id, String entryId) throws NodeException {
		return deleteEntry(id, entryId, null);
	}

	@Override
	public DatasourceEntryListResponse updateEntryList(String id, List<DatasourceEntryModel> items) throws NodeException {
		return updateEntryList(id, items, null);
	}

	@Override
	@POST
	@Path("/{id}/reset")
	public Response reset(@PathParam("id") String id, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);
			if (branch == null) {
				throw BranchView.badRequest("datasource.branch.required");
			}
			DatasourceBranchHandler.reset(branch, id);
			trx.success();
			return Response.noContent().build();
		}
	}

	@Override
	@POST
	@Path("/{id}/keep")
	public DatasourceLoadResponse keep(@PathParam("id") String id, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);
			if (branch == null) {
				throw BranchView.badRequest("datasource.branch.required");
			}
			com.gentics.contentnode.object.Datasource kept = DatasourceBranchHandler.keep(branch, id);
			DatasourceLoadResponse response = new DatasourceLoadResponse(ResponseInfo.ok("Successfully kept datasource"),
					com.gentics.contentnode.object.Datasource.TRANSFORM2REST.apply(kept));
			trx.success();
			return response;
		}
	}

	/**
	 * Load the datasource for reading. If a branch is given, the datasource visible in the branch is returned.
	 * @param id ID (local or global) of the datasource
	 * @param branchParam branch parameter (view permission on the branch is required)
	 * @return datasource
	 * @throws NodeException if the datasource does not exist (in the branch), or permissions are missing
	 */
	protected com.gentics.contentnode.object.Datasource load(String id, BranchParameterBean branchParam) throws NodeException {
		return load(id, BranchView.getBranch(branchParam, ObjectPermission.view));
	}

	/**
	 * Load the datasource visible in the given branch (or the default branch) and check the given permissions
	 * @param id ID (local or global) of the datasource
	 * @param branch branch (may be null)
	 * @param perms permissions to check (view is always checked)
	 * @return datasource
	 * @throws NodeException if the datasource does not exist (in the branch), or permissions are missing
	 */
	protected com.gentics.contentnode.object.Datasource load(String id, Branch branch, ObjectPermission... perms) throws NodeException {
		com.gentics.contentnode.object.Datasource datasource = DatasourceBranchHandler
				.resolve(branch, MiscUtils.load(com.gentics.contentnode.object.Datasource.class, id, perms));
		if (datasource == null) {
			throw new EntityNotFoundException(I18NHelper.get("datasource.notfound", id));
		}
		return datasource;
	}

	/**
	 * Load the datasource for modifying it or its entries. If a branch is given, the datasource belonging to the branch is returned
	 * (a datasource of the default branch is copied into the branch).
	 * @param id ID (local or global) of the datasource
	 * @param branchParam branch parameter (edit permission on the branch is required)
	 * @return datasource (not editable)
	 * @throws NodeException if the datasource does not exist (in the branch), or permissions are missing
	 */
	protected com.gentics.contentnode.object.Datasource loadForModification(String id, BranchParameterBean branchParam) throws NodeException {
		Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);
		com.gentics.contentnode.object.Datasource datasource = load(id, branch, ObjectPermission.edit);
		return branch != null ? DatasourceBranchHandler.getForModification(branch, datasource) : datasource;
	}

	/**
	 * Assert that the name is not used by another datasource visible in the branch (or in the default branch)
	 * @param name name
	 * @param branchId branch ID (0 for the default branch)
	 * @param ownId ID of the datasource (-1 for new datasources)
	 * @param originId ID of the original datasource (0 if none)
	 * @throws NodeException if the name is used
	 */
	protected void assertUniqueName(String name, int branchId, int ownId, int originId) throws NodeException {
		Pair<String, Object[]> viewRestriction = BranchView.getRestriction(C.Tables.DATASOURCE, branchId, ownId, originId);
		if (UniquifyHelper.findConflictingValues(name, "SELECT name FROM datasource WHERE " + viewRestriction.getLeft() + " AND name = ?",
				viewRestriction.getRight())) {
			throw new DuplicateValueException("name", name);
		}
	}
}
