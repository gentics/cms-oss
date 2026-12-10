package com.gentics.contentnode.rest.resource;

import java.util.List;

import jakarta.ws.rs.BeanParam;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.core.Response;

import com.gentics.contentnode.rest.model.Datasource;
import com.gentics.contentnode.rest.model.DatasourceEntryModel;
import com.gentics.contentnode.rest.model.response.ConstructList;
import com.gentics.contentnode.rest.model.response.DatasourceEntryListResponse;
import com.gentics.contentnode.rest.model.response.DatasourceEntryResponse;
import com.gentics.contentnode.rest.model.response.DatasourceLoadResponse;
import com.gentics.contentnode.rest.model.response.PagedDatasourceListResponse;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;
import com.gentics.contentnode.rest.resource.parameter.EmbedParameterBean;
import com.gentics.contentnode.rest.resource.parameter.FilterParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PagingParameterBean;
import com.gentics.contentnode.rest.resource.parameter.SortParameterBean;
import com.webcohesion.enunciate.metadata.rs.ResponseCode;
import com.webcohesion.enunciate.metadata.rs.StatusCodes;

/**
 * Resource for management of datasources.<br>
 * All endpoints accept the optional query parameter <code>branch</code> (local ID, global ID or name of a branch). If set, the datasource is handled in the branch:
 * the first modification copies the datasource (including all entries with their dsids) into the branch. Entries can be addressed with the IDs of the entries
 * of the original datasource or of the copy. Internal datasources (without name) cannot be modified in a branch.
 */
@Path("/datasource")
@StatusCodes({
	@ResponseCode(code = 401, condition = "No valid sid and session secret cookie were provided."),
	@ResponseCode(code = 403, condition = "User has insufficient permissions.")
})
public interface DatasourceResource {
	/**
	 * List datasources.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>name</code></li>
	 * <li><code>type</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>name</code></li>
	 * <li><code>type</code></li>
	 * </ul>
	 * @param sorting sort parameters
	 * @param filter filter parameter
	 * @param paging paging parameters
	 * @param branch optional branch (local ID, global ID or name). If set, the datasource is handled in the branch
	 * @return response containing a list of datasources
	 * @throws Exception
	 */
	@GET
	@StatusCodes({ @ResponseCode(code = 200, condition = "List of datasources is returned.") })
	PagedDatasourceListResponse list(@BeanParam SortParameterBean sorting, @BeanParam FilterParameterBean filter,
			@BeanParam PagingParameterBean paging, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * List the datasources of the default branch.
	 * @see #list(SortParameterBean, FilterParameterBean, PagingParameterBean, BranchParameterBean)
	 */
	default PagedDatasourceListResponse list(SortParameterBean sorting, FilterParameterBean filter, PagingParameterBean paging) throws Exception {
		return list(sorting, filter, paging, null);
	}

	/**
	 * Create new datasource
	 * @param datasource datasource
	 * @param branch optional branch (local ID, global ID or name). If set, the datasource is handled in the branch
	 * @return response containing created datasource
	 * @throws Exception
	 */
	@POST
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Datasource was created."),
		@ResponseCode(code = 400, condition = "No request body was sent."),
		@ResponseCode(code = 400, condition = "Not all required fields had non-null values."),
		@ResponseCode(code = 409, condition = "The given name is already in use by another datasource.")
	})
	DatasourceLoadResponse create(Datasource datasource, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Create a datasource in the default branch.
	 * @see #create(Datasource, BranchParameterBean)
	 */
	default DatasourceLoadResponse create(Datasource datasource) throws Exception {
		return create(datasource, null);
	}

	/**
	 * Get existing datasource
	 * @param id datasource ID
	 * @param branch optional branch (local ID, global ID or name). If set, the datasource is handled in the branch
	 * @return response containing the datasource
	 * @throws Exception
	 */
	@GET
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Datasource {id} exists."),
		@ResponseCode(code = 404, condition = "Datasource {id} does not exist.")
	})
	DatasourceLoadResponse get(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get the datasource in the default branch.
	 * @see #get(String, BranchParameterBean)
	 */
	default DatasourceLoadResponse get(String id) throws Exception {
		return get(id, null);
	}

	/**
	 * Update a datasource
	 * @param id datasource ID
	 * @param datasource updated datasource data
	 * @param branch optional branch (local ID, global ID or name). If set, the datasource is handled in the branch
	 * @return response containing the updated datasource
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Datasource {id} was updated."),
		@ResponseCode(code = 400, condition = "No request body was sent."),
		@ResponseCode(code = 404, condition = "Datasource {id} does not exist."),
		@ResponseCode(code = 409, condition = "The given name is already in use by another datasource.")
	})
	DatasourceLoadResponse update(@PathParam("id") String id, Datasource datasource, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Update the datasource in the default branch.
	 * @see #update(String, Datasource, BranchParameterBean)
	 */
	default DatasourceLoadResponse update(String id, Datasource datasource) throws Exception {
		return update(id, datasource, null);
	}

	/**
	 * Delete a datasource
	 * @param id datasource ID
	 * @param branch optional branch (local ID, global ID or name). If set, the datasource is handled in the branch
	 * @return empty response
	 * @throws Exception
	 */
	@DELETE
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 204, condition = "Datasource {id} was deleted."),
		@ResponseCode(code = 404, condition = "Datasource {id} does not exist."),
		@ResponseCode(code = 409, condition = "Datasource {id} cannot be deleted, because it is used.")
	})
	Response delete(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Delete the datasource in the default branch.
	 * @see #delete(String, BranchParameterBean)
	 */
	default Response delete(String id) throws Exception {
		return delete(id, null);
	}

	/**
	 * Get the constructs using the datasource.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>keyword</code></li>
	 * <li><code>name</code></li>
	 * <li><code>description</code></li>
	 * <li><code>category</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>keyword</code></li>
	 * <li><code>name</code></li>
	 * <li><code>description</code></li>
	 * <li><code>category</code></li>
	 * </ul>
	 * @param id datasource id
	 * @param sorting sort parameters
	 * @param filter filter parameter
	 * @param paging paging parameters
	 * @param embed optionally embed the referenced objects (category)
	 * @param branch optional branch (local ID, global ID or name). If set, the datasource is handled in the branch
	 * @return response containing a list of constructs using the datasource
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/constructs")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Datasource {id} exists."),
		@ResponseCode(code = 404, condition = "Datasource {id} does not exist.")
	})
	ConstructList constructs(@PathParam("id") String id, @BeanParam SortParameterBean sorting, @BeanParam FilterParameterBean filter,
			@BeanParam PagingParameterBean paging, @BeanParam EmbedParameterBean embed, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get the constructs of the default branch using the datasource of the default branch.
	 * @see #constructs(String, SortParameterBean, FilterParameterBean, PagingParameterBean, EmbedParameterBean, BranchParameterBean)
	 */
	default ConstructList constructs(String id, SortParameterBean sorting, FilterParameterBean filter, PagingParameterBean paging, EmbedParameterBean embed)
			throws Exception {
		return constructs(id, sorting, filter, paging, embed, null);
	}

	/**
	 * List entries of a datasource
	 * @param id datasource id
	 * @param branch optional branch (local ID, global ID or name). If set, the datasource is handled in the branch
	 * @return response containing a list of entries
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/entries")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "List of entries is returned."),
		@ResponseCode(code = 404, condition = "Datasource {id} does not exist.")
	})
	DatasourceEntryListResponse listEntries(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * List the entries of the datasource in the default branch.
	 * @see #listEntries(String, BranchParameterBean)
	 */
	default DatasourceEntryListResponse listEntries(String id) throws Exception {
		return listEntries(id, null);
	}

	/**
	 * Create a datasource entry in the datasource
	 * @param id datasource id
	 * @param item datasource entry
	 * @param branch optional branch (local ID, global ID or name). If set, the datasource is handled in the branch
	 * @return response containing the created entry
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/entries")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Entry was created."),
		@ResponseCode(code = 400, condition = "No request body was sent."),
		@ResponseCode(code = 400, condition = "Not all required fields had non-null values."),
		@ResponseCode(code = 404, condition = "Datasource {id} does not exist."),
		@ResponseCode(code = 409, condition = "One of the given values is already used by another entry.")
	})
	DatasourceEntryResponse addEntry(@PathParam("id") String id, DatasourceEntryModel item, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Create an entry in the datasource in the default branch.
	 * @see #addEntry(String, DatasourceEntryModel, BranchParameterBean)
	 */
	default DatasourceEntryResponse addEntry(String id, DatasourceEntryModel item) throws Exception {
		return addEntry(id, item, null);
	}

	/**
	 * Get existing datasource entry
	 * @param id datasource id
	 * @param entryId datasource entry id
	 * @param branch optional branch (local ID, global ID or name). If set, the datasource is handled in the branch
	 * @return response containing the entry
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/entries/{entryId}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Entry {entryId} is returned."),
		@ResponseCode(code = 404, condition = "Datasource {id} does not exist or entry {entryId} does not exist.")
	})
	DatasourceEntryResponse getEntry(@PathParam("id") String id, @PathParam("entryId") String entryId, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get the entry of the datasource in the default branch.
	 * @see #getEntry(String, String, BranchParameterBean)
	 */
	default DatasourceEntryResponse getEntry(String id, String entryId) throws Exception {
		return getEntry(id, entryId, null);
	}

	/**
	 * Update a datasource entry
	 * @param id datasource id
	 * @param entryId datasource entry id
	 * @param item updated entry
	 * @param branch optional branch (local ID, global ID or name). If set, the datasource is handled in the branch
	 * @return response containing the updated entry
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}/entries/{entryId}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Entry {entryId} was updated."),
		@ResponseCode(code = 400, condition = "No request body was sent."),
		@ResponseCode(code = 404, condition = "Datasource {id} does not exist or entry {entryId} does not exist."),
		@ResponseCode(code = 409, condition = "One of the given values is already used by another entry.")
	})
	DatasourceEntryResponse updateEntry(@PathParam("id") String id, @PathParam("entryId") String entryId, DatasourceEntryModel item,
			@BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Update the entry of the datasource in the default branch.
	 * @see #updateEntry(String, String, DatasourceEntryModel, BranchParameterBean)
	 */
	default DatasourceEntryResponse updateEntry(String id, String entryId, DatasourceEntryModel item) throws Exception {
		return updateEntry(id, entryId, item, null);
	}

	/**
	 * Delete a datasource entry
	 * @param id datasource id
	 * @param entryId datasource entry id
	 * @param branch optional branch (local ID, global ID or name). If set, the datasource is handled in the branch
	 * @return empty response
	 * @throws Exception
	 */
	@DELETE
	@Path("/{id}/entries/{entryId}")
	@StatusCodes({
		@ResponseCode(code = 204, condition = "Entry {entryId} was deleted."),
		@ResponseCode(code = 404, condition = "Datasource {id} does not exist or entry {entryId} does not exist.")
	})
	Response deleteEntry(@PathParam("id") String id, @PathParam("entryId") String entryId, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Delete the entry of the datasource in the default branch.
	 * @see #deleteEntry(String, String, BranchParameterBean)
	 */
	default Response deleteEntry(String id, String entryId) throws Exception {
		return deleteEntry(id, entryId, null);
	}

	/**
	 * Update the entries in the given order
	 * @param id datasource id
	 * @param items list of entries
	 * @param branch optional branch (local ID, global ID or name). If set, the datasource is handled in the branch
	 * @return response containing the list of updated entries
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}/entries")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Entry {entryId} was updated."),
		@ResponseCode(code = 400, condition = "No request body was sent."),
		@ResponseCode(code = 404, condition = "Datasource {id} does not exist or entry {entryId} does not exist."),
		@ResponseCode(code = 409, condition = "Some entry data violate the uniqueness constraint.")
	})
	DatasourceEntryListResponse updateEntryList(@PathParam("id") String id, List<DatasourceEntryModel> items, @BeanParam BranchParameterBean branch)
			throws Exception;

	/**
	 * Update the entries of the datasource in the default branch.
	 * @see #updateEntryList(String, List, BranchParameterBean)
	 */
	default DatasourceEntryListResponse updateEntryList(String id, List<DatasourceEntryModel> items) throws Exception {
		return updateEntryList(id, items, null);
	}

	/**
	 * Reset a datasource in a branch to its state in the default branch. Modifications and the deletion of a datasource of the default branch
	 * are discarded. A datasource created in the branch is deleted (unless it is used by a construct visible in the branch). Resetting a datasource,
	 * which was not modified in the branch, does not change anything.<br>
	 * Resetting requires the permission to edit the branch and the permission to view the datasource of the default branch
	 * (or to delete the datasource created in the branch).
	 * @param id ID of the datasource in the default branch (also if it was deleted there, like reported in the merge conflict) or in the branch
	 * @param branch branch (mandatory)
	 * @return empty response
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/reset")
	@StatusCodes({
		@ResponseCode(code = 204, condition = "Datasource {id} was reset."),
		@ResponseCode(code = 400, condition = "No branch was given."),
		@ResponseCode(code = 404, condition = "Datasource {id} or the branch does not exist."),
		@ResponseCode(code = 409, condition = "Datasource {id} was created in the branch and is used by a construct.")
	})
	Response reset(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Keep the modified datasource in a branch, so that merging the branch does not report a conflict for it. This resolves merge conflicts of the reasons
	 * "modified" and "deleted" in favour of the branch:
	 * <ul>
	 * <li>When the datasource was modified in the default branch after it was copied into the branch, the current state in the default branch becomes the
	 * new base of the copy. Merging will overwrite the modifications made in the default branch. Entries added in the default branch are added to the copy
	 * (an entry created in the branch with the same dsid gets a new dsid).</li>
	 * <li>When the datasource was deleted in the default branch after it was copied into the branch, the copy becomes a datasource created
	 * in the branch. Merging will create it in the default branch with the ID of the copy.</li>
	 * </ul>
	 * Keeping requires the permission to edit the branch and the permission to edit the datasource of the default branch (if it still exists).
	 * @param id ID of the datasource in the default branch (also if it was deleted there, like reported in the merge conflict) or of the copy in the branch
	 * @param branch branch (mandatory)
	 * @return response containing the datasource in the branch
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/keep")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Datasource {id} was kept."),
		@ResponseCode(code = 400, condition = "No branch was given, or datasource {id} was not modified or was deleted in the branch."),
		@ResponseCode(code = 404, condition = "Datasource {id} or the branch does not exist.")
	})
	DatasourceLoadResponse keep(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;
}
