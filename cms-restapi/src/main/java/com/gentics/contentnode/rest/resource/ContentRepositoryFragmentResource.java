package com.gentics.contentnode.rest.resource;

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

import com.gentics.contentnode.rest.model.ContentRepositoryFragmentEntryListResponse;
import com.gentics.contentnode.rest.model.ContentRepositoryFragmentEntryModel;
import com.gentics.contentnode.rest.model.ContentRepositoryFragmentListResponse;
import com.gentics.contentnode.rest.model.ContentRepositoryFragmentModel;
import com.gentics.contentnode.rest.model.response.ContentRepositoryFragmentEntryResponse;
import com.gentics.contentnode.rest.model.response.ContentRepositoryFragmentResponse;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;
import com.gentics.contentnode.rest.resource.parameter.FilterParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PagingParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PermsParameterBean;
import com.gentics.contentnode.rest.resource.parameter.SortParameterBean;
import com.webcohesion.enunciate.metadata.rs.ResponseCode;
import com.webcohesion.enunciate.metadata.rs.StatusCodes;

/**
 * Resource for handling ContentRepository Fragments.<br>
 * All endpoints accept the optional query parameter <code>branch</code> (local ID, global ID or name of a branch). If set, the ContentRepository Fragment
 * is handled in the branch: the first modification copies the fragment (including all entries) into the branch. Entries can be addressed with the IDs
 * of the entries of the original fragment or of the copy. The assignments of fragments to ContentRepositories are not branched: they always use
 * the fragments of the default branch.
 */
@Produces({ MediaType.APPLICATION_JSON })
@Consumes({ MediaType.APPLICATION_JSON })
@Path("/cr_fragments")
@StatusCodes({
	@ResponseCode(code = 401, condition = "No valid sid and session secret cookie were provided."),
	@ResponseCode(code = 403, condition = "User has insufficient permissions.")
})
public interface ContentRepositoryFragmentResource {
	/**
	 * List available ContentRepository Fragments.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>name</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>name</code></li>
	 * </ul>
	 * @param filter filter parameters
	 * @param sorting sorting parameters
	 * @param paging paging parameters
	 * @param perms permissions parameters
	 * @param branch optional branch (local ID, global ID or name). If set, the ContentRepository Fragment is handled in the branch
	 * @return List of ContentRepository Fragments
	 * @throws Exception
	 */
	@GET
	@StatusCodes({
		@ResponseCode(code = 200, condition = "ContentRepository Fragment list is returned.")
	})
	ContentRepositoryFragmentListResponse list(@BeanParam FilterParameterBean filter, @BeanParam SortParameterBean sorting,
			@BeanParam PagingParameterBean paging, @BeanParam PermsParameterBean perms, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * List the ContentRepository Fragments of the default branch.
	 * @see #list(FilterParameterBean, SortParameterBean, PagingParameterBean, PermsParameterBean, BranchParameterBean)
	 */
	default ContentRepositoryFragmentListResponse list(FilterParameterBean filter, SortParameterBean sorting, PagingParameterBean paging,
			PermsParameterBean perms) throws Exception {
		return list(filter, sorting, paging, perms, null);
	}

	/**
	 * Create a new ContentRepository Fragment
	 * @param item ContentRepository Fragment to create
	 * @param branch optional branch (local ID, global ID or name). If set, the ContentRepository Fragment is handled in the branch
	 * @return created ContentRepository Fragment
	 * @throws Exception
	 */
	@POST
	@StatusCodes({
		@ResponseCode(code = 201, condition = "ContentRepository Fragment was created.")
	})
	ContentRepositoryFragmentResponse add(ContentRepositoryFragmentModel item, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Create a ContentRepository Fragment in the default branch.
	 * @see #add(ContentRepositoryFragmentModel, BranchParameterBean)
	 */
	default ContentRepositoryFragmentResponse add(ContentRepositoryFragmentModel item) throws Exception {
		return add(item, null);
	}

	/**
	 * Get the ContentRepository Fragment with given id
	 * @param id internal or external ContentRepository ID
	 * @param branch optional branch (local ID, global ID or name). If set, the ContentRepository Fragment is handled in the branch
	 * @return Response containing the ContentRepository
	 * @throws Exception
	 */
	@GET
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "ContentRepository Fragment {id} exists."),
		@ResponseCode(code = 404, condition = "ContentRepository Fragment {id} does not exist.")
	})
	ContentRepositoryFragmentResponse get(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get the ContentRepository Fragment in the default branch.
	 * @see #get(String, BranchParameterBean)
	 */
	default ContentRepositoryFragmentResponse get(String id) throws Exception {
		return get(id, null);
	}

	/**
	 * Update ContentRepository Fragment with given id
	 * @param id internal or external ContentRepository Fragment ID
	 * @param item updated ContentRepository Fragment
	 * @param branch optional branch (local ID, global ID or name). If set, the ContentRepository Fragment is handled in the branch
	 * @return updated ContentRepository Fragment
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 201, condition = "ContentRepository Fragment {id} was updated."),
		@ResponseCode(code = 404, condition = "ContentRepository Fragment {id} does not exist.")
	})
	ContentRepositoryFragmentResponse update(@PathParam("id") String id, ContentRepositoryFragmentModel item, @BeanParam BranchParameterBean branch)
			throws Exception;

	/**
	 * Update the ContentRepository Fragment in the default branch.
	 * @see #update(String, ContentRepositoryFragmentModel, BranchParameterBean)
	 */
	default ContentRepositoryFragmentResponse update(String id, ContentRepositoryFragmentModel item) throws Exception {
		return update(id, item, null);
	}

	/**
	 * Delete the ContentRepository Fragment with given id
	 * @param id internal or external ContentRepository Fragment ID
	 * @param branch optional branch (local ID, global ID or name). If set, the ContentRepository Fragment is handled in the branch
	 * @return response
	 * @throws Exception
	 */
	@DELETE
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 204, condition = "ContentRepository Fragment {id} was deleted."),
		@ResponseCode(code = 404, condition = "ContentRepository Fragment {id} does not exist.")
	})
	Response delete(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Delete the ContentRepository Fragment in the default branch.
	 * @see #delete(String, BranchParameterBean)
	 */
	default Response delete(String id) throws Exception {
		return delete(id, null);
	}

	/**
	 * Get the entries in the ContentRepository Fragment.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>tagname</code></li>
	 * <li><code>mapname</code></li>
	 * <li><code>foreignlinkAttribute</code></li>
	 * <li><code>foreignlinkAttributeRule</code></li>
	 * <li><code>category</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>tagname</code></li>
	 * <li><code>mapname</code></li>
	 * <li><code>objType</code></li>
	 * <li><code>attributeType</code></li>
	 * <li><code>targetType</code></li>
	 * <li><code>multivalue</code></li>
	 * <li><code>optimized</code></li>
	 * <li><code>filesystem</code></li>
	 * <li><code>foreignlinkAttribute</code></li>
	 * <li><code>foreignlinkAttributeRule</code></li>
	 * <li><code>category</code></li>
	 * <li><code>segmentfield</code></li>
	 * <li><code>displayfield</code></li>
	 * <li><code>urlfield</code></li>
	 * </ul>
	 * @param id internal or external ID
	 * @param filter filter parameters
	 * @param sorting sorting parameters
	 * @param paging paging parameters
	 * @param branch optional branch (local ID, global ID or name). If set, the ContentRepository Fragment is handled in the branch
	 * @return list of entries
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/entries")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "List of entries in ContentRepository Fragment {id} is returned."),
		@ResponseCode(code = 404, condition = "ContentRepository Fragment {id} does not exist.")
	})
	ContentRepositoryFragmentEntryListResponse listEntries(@PathParam("id") String id, @BeanParam FilterParameterBean filter, @BeanParam SortParameterBean sorting,
			@BeanParam PagingParameterBean paging, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get the entries of the ContentRepository Fragment in the default branch.
	 * @see #listEntries(String, FilterParameterBean, SortParameterBean, PagingParameterBean, BranchParameterBean)
	 */
	default ContentRepositoryFragmentEntryListResponse listEntries(String id, FilterParameterBean filter, SortParameterBean sorting,
			PagingParameterBean paging) throws Exception {
		return listEntries(id, filter, sorting, paging, null);
	}

	/**
	 * Create a new ContentRepository Fragment Entry
	 * @param id internal or external ID of the ContentRepository Fragment
	 * @param item entry to create
	 * @param branch optional branch (local ID, global ID or name). If set, the ContentRepository Fragment is handled in the branch
	 * @return created entry
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/entries")
	@StatusCodes({
		@ResponseCode(code = 201, condition = "Entry was created."),
		@ResponseCode(code = 404, condition = "ContentRepository Fragment {id} does not exist.")
	})
	ContentRepositoryFragmentEntryResponse addEntry(@PathParam("id") String id, ContentRepositoryFragmentEntryModel item,
			@BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Create an entry in the ContentRepository Fragment in the default branch.
	 * @see #addEntry(String, ContentRepositoryFragmentEntryModel, BranchParameterBean)
	 */
	default ContentRepositoryFragmentEntryResponse addEntry(String id, ContentRepositoryFragmentEntryModel item) throws Exception {
		return addEntry(id, item, null);
	}

	/**
	 * Get a Fragment Entry
	 * @param id internal or external ID of the ContentRepository Fragment
	 * @param entryId internal or external ID of the entry
	 * @param branch optional branch (local ID, global ID or name). If set, the ContentRepository Fragment is handled in the branch
	 * @return response containing the entry
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/entries/{entryId}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Entry {entryId} is returned."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} or Entry {entryId} does not exist.")
	})
	ContentRepositoryFragmentEntryResponse getEntry(@PathParam("id") String id, @PathParam("entryId") String entryId, @BeanParam BranchParameterBean branch)
			throws Exception;

	/**
	 * Get the entry of the ContentRepository Fragment in the default branch.
	 * @see #getEntry(String, String, BranchParameterBean)
	 */
	default ContentRepositoryFragmentEntryResponse getEntry(String id, String entryId) throws Exception {
		return getEntry(id, entryId, null);
	}

	/**
	 * Update Fragment entry
	 * @param id internal or external ContentRepository Fragment ID
	 * @param entryId internal or external entry ID
	 * @param item updated entry
	 * @param branch optional branch (local ID, global ID or name). If set, the ContentRepository Fragment is handled in the branch
	 * @return updated entry
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}/entries/{entryId}")
	@StatusCodes({
		@ResponseCode(code = 201, condition = "Entry {entryId} was updated."),
		@ResponseCode(code = 404, condition = "ContentRepository Fragment {id} or Entry {entryId} does not exist.")
	})
	ContentRepositoryFragmentEntryResponse updateEntry(@PathParam("id") String id, @PathParam("entryId") String entryId,
			ContentRepositoryFragmentEntryModel item, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Update the entry of the ContentRepository Fragment in the default branch.
	 * @see #updateEntry(String, String, ContentRepositoryFragmentEntryModel, BranchParameterBean)
	 */
	default ContentRepositoryFragmentEntryResponse updateEntry(String id, String entryId, ContentRepositoryFragmentEntryModel item) throws Exception {
		return updateEntry(id, entryId, item, null);
	}

	/**
	 * Delete the Fragment entry
	 * @param id internal or external ContentRepository Fragment ID
	 * @param entryId internal or external entry ID
	 * @param branch optional branch (local ID, global ID or name). If set, the ContentRepository Fragment is handled in the branch
	 * @return response
	 * @throws Exception
	 */
	@DELETE
	@Path("/{id}/entries/{entryId}")
	@StatusCodes({
		@ResponseCode(code = 204, condition = "Entry {entryId} was deleted."),
		@ResponseCode(code = 404, condition = "ContentRepository Fragment {id} or Entry {entryId} does not exist.")
	})
	Response deleteEntry(@PathParam("id") String id, @PathParam("entryId") String entryId, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Delete the entry of the ContentRepository Fragment in the default branch.
	 * @see #deleteEntry(String, String, BranchParameterBean)
	 */
	default Response deleteEntry(String id, String entryId) throws Exception {
		return deleteEntry(id, entryId, null);
	}

	/**
	 * Reset a ContentRepository Fragment in a branch to its state in the default branch. Modifications and the deletion of a fragment of the default branch
	 * are discarded. A fragment created in the branch is deleted. Resetting a fragment, which was not modified in the branch, does not change anything.<br>
	 * Resetting requires the permission to edit the branch and the permission to view the fragment of the default branch
	 * (or to delete the fragment created in the branch).
	 * @param id ID of the fragment in the default branch (also if it was deleted there, like reported in the merge conflict) or in the branch
	 * @param branch branch (mandatory)
	 * @return empty response
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/reset")
	@StatusCodes({
		@ResponseCode(code = 204, condition = "ContentRepository Fragment {id} was reset."),
		@ResponseCode(code = 400, condition = "No branch was given."),
		@ResponseCode(code = 404, condition = "ContentRepository Fragment {id} or the branch does not exist.")
	})
	Response reset(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Keep the modified ContentRepository Fragment in a branch, so that merging the branch does not report a conflict for it. This resolves merge conflicts
	 * of the reasons "modified" and "deleted" in favour of the branch:
	 * <ul>
	 * <li>When the fragment was modified in the default branch after it was copied into the branch, the current state in the default branch becomes the
	 * new base of the copy. Merging will overwrite the modifications made in the default branch. Entries added in the default branch are added to the copy.</li>
	 * <li>When the fragment was deleted in the default branch after it was copied into the branch, the copy becomes a fragment created
	 * in the branch. Merging will create it in the default branch with the ID of the copy.</li>
	 * </ul>
	 * Keeping requires the permission to edit the branch and the permission to edit the fragment of the default branch (if it still exists).
	 * @param id ID of the fragment in the default branch (also if it was deleted there, like reported in the merge conflict) or of the copy in the branch
	 * @param branch branch (mandatory)
	 * @return response containing the fragment in the branch
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/keep")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "ContentRepository Fragment {id} was kept."),
		@ResponseCode(code = 400, condition = "No branch was given, or fragment {id} was not modified or was deleted in the branch."),
		@ResponseCode(code = 404, condition = "ContentRepository Fragment {id} or the branch does not exist.")
	})
	ContentRepositoryFragmentResponse keep(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;
}
