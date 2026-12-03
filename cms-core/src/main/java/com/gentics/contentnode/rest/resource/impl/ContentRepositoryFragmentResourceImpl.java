package com.gentics.contentnode.rest.resource.impl;

import static com.gentics.contentnode.rest.util.MiscUtils.permFunction;

import java.util.List;

import jakarta.ws.rs.BeanParam;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

import com.gentics.api.lib.etc.ObjectTransformer;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.branch.BranchView;
import com.gentics.contentnode.branch.CrFragmentBranchHandler;
import com.gentics.contentnode.etc.ContentNodeHelper;
import com.gentics.contentnode.factory.C;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.cr.CrFragment;
import com.gentics.contentnode.object.cr.CrFragmentEntry;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.PermHandler.ObjectPermission;
import com.gentics.contentnode.rest.exceptions.EntityNotFoundException;
import com.gentics.contentnode.rest.filters.Authenticated;
import com.gentics.contentnode.rest.filters.RequiredPerm;
import com.gentics.contentnode.rest.model.ContentRepositoryFragmentEntryListResponse;
import com.gentics.contentnode.rest.model.ContentRepositoryFragmentEntryModel;
import com.gentics.contentnode.rest.model.ContentRepositoryFragmentListResponse;
import com.gentics.contentnode.rest.model.ContentRepositoryFragmentModel;
import com.gentics.contentnode.rest.model.response.ContentRepositoryFragmentEntryResponse;
import com.gentics.contentnode.rest.model.response.ContentRepositoryFragmentResponse;
import com.gentics.contentnode.rest.model.response.ResponseCode;
import com.gentics.contentnode.rest.model.response.ResponseInfo;
import com.gentics.contentnode.rest.resource.ContentRepositoryFragmentResource;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;
import com.gentics.contentnode.rest.resource.parameter.FilterParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PagingParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PermsParameterBean;
import com.gentics.contentnode.rest.resource.parameter.SortParameterBean;
import com.gentics.contentnode.rest.util.ListBuilder;
import com.gentics.contentnode.rest.util.MiscUtils;
import com.gentics.contentnode.rest.util.PermFilter;
import com.gentics.contentnode.rest.util.ResolvableComparator;
import com.gentics.contentnode.rest.util.ResolvableFilter;

/**
 * Implementation of {@link ContentRepositoryFragmentResource}
 */
@Produces({ MediaType.APPLICATION_JSON })
@Consumes({ MediaType.APPLICATION_JSON })
@Path("/cr_fragments")
@Authenticated
@RequiredPerm(type = PermHandler.TYPE_ADMIN, bit = PermHandler.PERM_VIEW)
@RequiredPerm(type = PermHandler.TYPE_CONADMIN, bit = PermHandler.PERM_VIEW)
@RequiredPerm(type = CrFragment.TYPE_CR_FRAGMENTS, bit = PermHandler.PERM_VIEW)
public class ContentRepositoryFragmentResourceImpl implements ContentRepositoryFragmentResource {
	@Override
	@GET
	public ContentRepositoryFragmentListResponse list(@BeanParam FilterParameterBean filter, @BeanParam SortParameterBean sorting,
			@BeanParam PagingParameterBean paging, @BeanParam PermsParameterBean perms, @BeanParam BranchParameterBean branch) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			List<Integer> ids = BranchView.getVisibleIds(C.Tables.CR_FRAGMENT, BranchView.getBranch(branch, ObjectPermission.view));
			trx.success();
			return ListBuilder.from(trx.getTransaction().getObjects(CrFragment.class, ids), CrFragment::getModel)
					.filter(o -> PermFilter.get(ObjectPermission.view).matches(o))
					.filter(ResolvableFilter.get(filter, "id", "globalId", "name"))
					.perms(permFunction(perms, ObjectPermission.view, ObjectPermission.edit, ObjectPermission.delete))
					.sort(ResolvableComparator.get(sorting, "id", "globalId", "name"))
					.page(paging).to(new ContentRepositoryFragmentListResponse());
		}
	}

	@Override
	@POST
	@RequiredPerm(type = CrFragment.TYPE_CR_FRAGMENTS, bit = PermHandler.PERM_CONTENTREPOSITORY_CREATE)
	public ContentRepositoryFragmentResponse add(ContentRepositoryFragmentModel item, @BeanParam BranchParameterBean branchParam) throws Exception {
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);
			CrFragment fragment = trx.getTransaction().createObject(CrFragment.class);
			if (branch != null) {
				fragment.setBranchId(branch.getId());
			}
			fragment.fromModel(item);
			fragment.save();
			trx.success();
			return new ContentRepositoryFragmentResponse(fragment.getModel(), ResponseInfo.ok("Successfully created ContentRepository Fragment"));
		}
	}

	@Override
	@GET
	@Path("/{id}")
	public ContentRepositoryFragmentResponse get(@PathParam("id") String id, @BeanParam BranchParameterBean branchParam) throws Exception {
		try (Trx trx = ContentNodeHelper.trx()) {
			CrFragment fragment = load(id, branchParam);
			trx.success();
			return new ContentRepositoryFragmentResponse(fragment.getModel(), ResponseInfo.ok("Successfully loaded ContentRepository Fragment"));
		}
	}

	@Override
	@PUT
	@Path("/{id}")
	public ContentRepositoryFragmentResponse update(@PathParam("id") String id, ContentRepositoryFragmentModel item,
			@BeanParam BranchParameterBean branchParam) throws Exception {
		try (Trx trx = ContentNodeHelper.trx()) {
			CrFragment fragment = loadForModification(id, branchParam);
			// get editable copy of object
			fragment = trx.getTransaction().getObject(fragment, true);
			// change data and save
			fragment.fromModel(item);
			fragment.save();
			trx.success();
			return new ContentRepositoryFragmentResponse(fragment.getModel(), ResponseInfo.ok("Successfully updated ContentRepository Fragment"));
		}
	}

	@Override
	@DELETE
	@Path("/{id}")
	public Response delete(@PathParam("id") String id, @BeanParam BranchParameterBean branchParam) throws Exception {
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);
			CrFragment fragment = load(id, branch, ObjectPermission.delete);
			if (branch != null) {
				CrFragmentBranchHandler.delete(branch, fragment);
				trx.success();
				return Response.noContent().build();
			}
			// get editable copy of object
			fragment = trx.getTransaction().getObject(fragment, true);
			// delete cr
			fragment.delete();
			trx.success();
			return Response.noContent().build();
		}
	}

	@Override
	@GET
	@Path("/{id}/entries")
	public ContentRepositoryFragmentEntryListResponse listEntries(@PathParam("id") String id, @BeanParam FilterParameterBean filter,
			@BeanParam SortParameterBean sorting, @BeanParam PagingParameterBean paging, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			CrFragment cr = load(id, branchParam);
			trx.success();
			return ListBuilder.from(cr.getEntries(), CrFragmentEntry::getModel)
					.filter(ResolvableFilter.get(filter, "id", "globalId", "tagname", "mapname", "foreignlinkAttribute", "foreignlinkAttributeRule", "category"))
					.sort(ResolvableComparator.get(sorting, "id", "globalId", "tagname", "mapname", "objType", "attributeType", "targetType", "multivalue", "optimized",
							"filesystem", "foreignlinkAttribute", "foreignlinkAttributeRule", "category", "segmentfield", "displayfield", "urlfield", "noIndex"))
					.page(paging).to(new ContentRepositoryFragmentEntryListResponse());
		}
	}

	@Override
	@POST
	@Path("/{id}/entries")
	public ContentRepositoryFragmentEntryResponse addEntry(@PathParam("id") String id, ContentRepositoryFragmentEntryModel item,
			@BeanParam BranchParameterBean branchParam) throws Exception {
		try (Trx trx = ContentNodeHelper.trx()) {
			CrFragment fragment = loadForModification(id, branchParam);
			fragment = trx.getTransaction().getObject(fragment, true);
			CrFragmentEntry entry = trx.getTransaction().createObject(CrFragmentEntry.class);
			entry.fromModel(item);
			fragment.getEntries().add(entry);
			fragment.save();
			trx.success();
			return new ContentRepositoryFragmentEntryResponse(entry.getModel(), new ResponseInfo(ResponseCode.OK, "Successfully created fragment entry"));
		}
	}

	@Override
	@GET
	@Path("/{id}/entries/{entryId}")
	public ContentRepositoryFragmentEntryResponse getEntry(@PathParam("id") String id, @PathParam("entryId") String entryId,
			@BeanParam BranchParameterBean branchParam) throws Exception {
		try (Trx trx = ContentNodeHelper.trx()) {
			CrFragment fragment = load(id, branchParam);
			CrFragmentEntry entry = MiscUtils.get(CrFragmentEntry.class, fragment.getEntries(), CrFragmentBranchHandler.translateEntryId(fragment, entryId));
			trx.success();
			return new ContentRepositoryFragmentEntryResponse(entry.getModel(), new ResponseInfo(ResponseCode.OK, "Successfully fetched fragment entry"));
		}
	}

	@Override
	@PUT
	@Path("/{id}/entries/{entryId}")
	public ContentRepositoryFragmentEntryResponse updateEntry(@PathParam("id") String id, @PathParam("entryId") String entryId,
			ContentRepositoryFragmentEntryModel item, @BeanParam BranchParameterBean branchParam) throws Exception {
		try (Trx trx = ContentNodeHelper.trx()) {
			CrFragment fragment = loadForModification(id, branchParam);
			String translatedEntryId = CrFragmentBranchHandler.translateEntryId(fragment, entryId);
			fragment = trx.getTransaction().getObject(fragment, true);

			CrFragmentEntry entry = MiscUtils.get(CrFragmentEntry.class, fragment.getEntries(), translatedEntryId);
			entry.fromModel(item);
			// there may only be one segmentfield
			if (ObjectTransformer.getBoolean(item.getSegmentfield(), false)) {
				for (CrFragmentEntry otherEntry : fragment.getEntries()) {
					if (otherEntry.getObjType() == entry.getObjType() && !otherEntry.equals(entry)) {
						otherEntry.setSegmentfield(false);
					}
				}
			}

			// there may only be one displayfield
			if (ObjectTransformer.getBoolean(item.getDisplayfield(), false)) {
				for (CrFragmentEntry otherEntry : fragment.getEntries()) {
					if (otherEntry.getObjType() == entry.getObjType() && !otherEntry.equals(entry)) {
						otherEntry.setDisplayfield(false);
					}
				}
			}

			fragment.save();
			trx.success();

			return new ContentRepositoryFragmentEntryResponse(entry.getModel(), new ResponseInfo(ResponseCode.OK, "Successfully updated fragment entry"));
		}
	}

	@Override
	@DELETE
	@Path("/{id}/entries/{entryId}")
	public Response deleteEntry(@PathParam("id") String id, @PathParam("entryId") String entryId, @BeanParam BranchParameterBean branchParam)
			throws Exception {
		try (Trx trx = ContentNodeHelper.trx()) {
			CrFragment fragment = loadForModification(id, branchParam);
			String translatedEntryId = CrFragmentBranchHandler.translateEntryId(fragment, entryId);
			fragment = trx.getTransaction().getObject(fragment, true);

			CrFragmentEntry entry = MiscUtils.get(CrFragmentEntry.class, fragment.getEntries(), translatedEntryId);

			fragment.getEntries().remove(entry);

			fragment.save();
			trx.success();

			return Response.noContent().build();
		}
	}

	// overloads for the default branch, which declare NodeException (instead of Exception, like the defaults in the interface)

	@Override
	public ContentRepositoryFragmentListResponse list(FilterParameterBean filter, SortParameterBean sorting, PagingParameterBean paging,
			PermsParameterBean perms) throws NodeException {
		return list(filter, sorting, paging, perms, null);
	}

	@Override
	public ContentRepositoryFragmentEntryListResponse listEntries(String id, FilterParameterBean filter, SortParameterBean sorting,
			PagingParameterBean paging) throws NodeException {
		return listEntries(id, filter, sorting, paging, null);
	}

	@Override
	@POST
	@Path("/{id}/reset")
	public Response reset(@PathParam("id") String id, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);
			if (branch == null) {
				throw BranchView.badRequest("cr_fragment.branch.required");
			}
			CrFragmentBranchHandler.reset(branch, id);
			trx.success();
			return Response.noContent().build();
		}
	}

	@Override
	@POST
	@Path("/{id}/keep")
	public ContentRepositoryFragmentResponse keep(@PathParam("id") String id, @BeanParam BranchParameterBean branchParam) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);
			if (branch == null) {
				throw BranchView.badRequest("cr_fragment.branch.required");
			}
			CrFragment kept = CrFragmentBranchHandler.keep(branch, id);
			ContentRepositoryFragmentResponse response = new ContentRepositoryFragmentResponse(kept.getModel(),
					ResponseInfo.ok("Successfully kept ContentRepository Fragment"));
			trx.success();
			return response;
		}
	}

	/**
	 * Load the CR fragment for reading. If a branch is given, the CR fragment visible in the branch is returned.
	 * @param id ID (local or global) of the CR fragment
	 * @param branchParam branch parameter (view permission on the branch is required)
	 * @return CR fragment
	 * @throws NodeException if the CR fragment does not exist (in the branch), or permissions are missing
	 */
	protected CrFragment load(String id, BranchParameterBean branchParam) throws NodeException {
		return load(id, BranchView.getBranch(branchParam, ObjectPermission.view));
	}

	/**
	 * Load the CR fragment visible in the given branch (or the default branch) and check the given permissions
	 * @param id ID (local or global) of the CR fragment
	 * @param branch branch (may be null)
	 * @param perms permissions to check (view is always checked)
	 * @return CR fragment
	 * @throws NodeException if the CR fragment does not exist (in the branch), or permissions are missing
	 */
	protected CrFragment load(String id, Branch branch, ObjectPermission... perms) throws NodeException {
		CrFragment fragment = CrFragmentBranchHandler.resolve(branch, MiscUtils.load(CrFragment.class, id, perms));
		if (fragment == null) {
			throw new EntityNotFoundException(I18NHelper.get("cr_fragment.notfound", id));
		}
		return fragment;
	}

	/**
	 * Load the CR fragment for modifying it or its entries. If a branch is given, the CR fragment belonging to the branch is returned
	 * (a CR fragment of the default branch is copied into the branch).
	 * @param id ID (local or global) of the CR fragment
	 * @param branchParam branch parameter (edit permission on the branch is required)
	 * @return CR fragment (not editable)
	 * @throws NodeException if the CR fragment does not exist (in the branch), or permissions are missing
	 */
	protected CrFragment loadForModification(String id, BranchParameterBean branchParam) throws NodeException {
		Branch branch = BranchView.getBranch(branchParam, ObjectPermission.edit);
		CrFragment fragment = load(id, branch, ObjectPermission.edit);
		return branch != null ? CrFragmentBranchHandler.getForModification(branch, fragment) : fragment;
	}
}
