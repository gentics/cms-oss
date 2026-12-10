package com.gentics.contentnode.rest.resource;

import jakarta.ws.rs.BeanParam;
import jakarta.ws.rs.Consumes;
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
import jakarta.ws.rs.core.Response;

import com.gentics.contentnode.rest.model.ContentRepositoryFragmentListResponse;
import com.gentics.contentnode.rest.model.ContentRepositoryListResponse;
import com.gentics.contentnode.rest.model.ContentRepositoryModel;
import com.gentics.contentnode.rest.model.TagmapEntryConsistencyResponse;
import com.gentics.contentnode.rest.model.TagmapEntryListResponse;
import com.gentics.contentnode.rest.model.TagmapEntryModel;
import com.gentics.contentnode.rest.model.request.MeshRolesRequest;
import com.gentics.contentnode.rest.model.response.ContentRepositoryFragmentResponse;
import com.gentics.contentnode.rest.model.response.ContentRepositoryResponse;
import com.gentics.contentnode.rest.model.response.MeshRolesResponse;
import com.gentics.contentnode.rest.model.response.TagmapEntryResponse;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;
import com.gentics.contentnode.rest.resource.parameter.FilterParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PagingParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PermsParameterBean;
import com.gentics.contentnode.rest.resource.parameter.SortParameterBean;
import com.webcohesion.enunciate.metadata.rs.ResponseCode;
import com.webcohesion.enunciate.metadata.rs.StatusCodes;

/**
 * Resource for handling ContentRepositories
 */
@Produces({ MediaType.APPLICATION_JSON })
@Consumes({ MediaType.APPLICATION_JSON })
@Path("/contentrepositories")
@StatusCodes({
	@ResponseCode(code = 401, condition = "No valid sid and session secret cookie were provided."),
	@ResponseCode(code = 403, condition = "User has insufficient permissions.")
})
public interface ContentRepositoryResource {
	/**
	 * List available ContentRepositories.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>name</code></li>
	 * <li><code>crType</code></li>
	 * <li><code>dbType</code></li>
	 * <li><code>username</code></li>
	 * <li><code>url</code></li>
	 * <li><code>basepath</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>name</code></li>
	 * <li><code>crType</code></li>
	 * <li><code>dbType</code></li>
	 * <li><code>username</code></li>
	 * <li><code>url</code></li>
	 * <li><code>basepath</code></li>
	 * <li><code>instantPublishing</code></li>
	 * <li><code>languageInformation</code></li>
	 * <li><code>permissionInformation</code></li>
	 * <li><code>diffDelete</code></li>
	 * <li><code>checkDate</code></li>
	 * <li><code>checkStatus</code></li>
	 * <li><code>statusDate</code></li>
	 * <li><code>dataStatus</code></li>
	 * </ul>
	 * @param filter filter parameters
	 * @param sorting sorting parameters
	 * @param paging paging parameters
	 * @param perms permissions parameters
	 * @return List of ContentRepositories
	 * @throws Exception
	 */
	@GET
	@StatusCodes({
		@ResponseCode(code = 200, condition = "ContentRepository list is returned.")
	})
	ContentRepositoryListResponse list(@BeanParam FilterParameterBean filter, @BeanParam SortParameterBean sorting, @BeanParam PagingParameterBean paging,
			@BeanParam PermsParameterBean perms) throws Exception;

	/**
	 * Create a new ContentRepository
	 * @param item ContentRepository to create
	 * @return created ContentRepository
	 * @throws Exception
	 */
	@POST
	@StatusCodes({
		@ResponseCode(code = 201, condition = "ContentRepository was created.")
	})
	ContentRepositoryResponse add(ContentRepositoryModel item) throws Exception;

	/**
	 * Get the ContentRepository with given id
	 * @param id internal or external ContentRepository ID
	 * @return Response containing the ContentRepository
	 * @throws Exception
	 */
	@GET
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "ContentRepository {id} exists."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} does not exist.")
	})
	ContentRepositoryResponse get(@PathParam("id") String id) throws Exception;

	/**
	 * Update ContentRepository with given id
	 * @param id internal or external ContentRepository ID
	 * @param item updated ContentRepository
	 * @return updated ContentRepository
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 201, condition = "ContentRepository {id} was updated."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} does not exist.")
	})
	ContentRepositoryResponse update(@PathParam("id") String id, ContentRepositoryModel item) throws Exception;

	/**
	 * Delete the ContentRepository with given id
	 * @param id internal or external ContentRepository ID
	 * @return response
	 * @throws Exception
	 */
	@DELETE
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 204, condition = "ContentRepository {id} was deleted."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} does not exist.")
	})
	Response delete(@PathParam("id") String id) throws Exception;

	/**
	 * Check the connectivity and structure of the given contentrepository
	 * @param id internal or external ContentRepository ID
	 * @param waitMs wait timeout in ms. When set to 0, response will be sent, when the action completes
	 * @return response
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}/structure/check")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "ContentRepository {id} exists and was checked."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} does not exist.")
	})
	ContentRepositoryResponse check(@PathParam("id") String id, @QueryParam("wait") @DefaultValue("0") long waitMs) throws Exception;

	/**
	 * Check and repair the connectivity and structure of the given contentrepository
	 * @param id internal or external ContentRepository ID
	 * @param waitMs wait timeout in ms. When set to 0, response will be sent, when the action completes
	 * @return response
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}/structure/repair")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "ContentRepository {id} exists and was checked and repair attempted."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} does not exist.")
	})
	ContentRepositoryResponse repair(@PathParam("id") String id, @QueryParam("wait") @DefaultValue("0") long waitMs) throws Exception;

	/**
	 * Check the data in the given contentrepository
	 * @param id internal or external ContentRepository ID
	 * @return response
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}/data/check")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "ContentRepository {id} exists and was checked."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} does not exist.")
	})
	ContentRepositoryResponse checkData(@PathParam("id") String id) throws Exception;

	/**
	 * Check and repair the data in the given contentrepository
	 * @param id internal or external ContentRepository ID
	 * @return response
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}/data/repair")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "ContentRepository {id} exists and was checked and repair attempted."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} does not exist.")
	})
	ContentRepositoryResponse repairData(@PathParam("id") String id) throws Exception;

	/**
	 * Copy a ContentRepotiroy
	 * @param id internal or external ID of the ContentRepository to copy
	 * @return response containing the copy
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}/copy")
	@StatusCodes({
		@ResponseCode(code = 201, condition = "ContentRepository {id} was copied."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} does not exist.")
	})
	ContentRepositoryResponse copy(@PathParam("id") String id) throws Exception;

	/**
	 * Get the entries in the ContentRepository.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>tagname</code></li>
	 * <li><code>mapname</code></li>
	 * <li><code>foreignlinkAttribute</code></li>
	 * <li><code>foreignlinkAttributeRule</code></li>
	 * <li><code>category</code></li>
	 * <li><code>fragmentName</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>tagname</code></li>
	 * <li><code>mapname</code></li>
	 * <li><code>object</code></li>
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
	 * <li><code>fragmentName</code></li>
	 * </ul>
	 * @param id internal or external ID
	 * @param fragments true to include entries from assigned fragments, false (which is the default) to only list entries of the ContentRepository itself
	 * @param filter filter parameters
	 * @param sorting sorting parameters
	 * @param paging paging parameters
	 * @return list of entries
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/entries")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "List of entries in ContentRepository {id} is returned."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} does not exist.")
	})
	TagmapEntryListResponse listEntries(@PathParam("id") String id, @QueryParam("fragments") @DefaultValue("false") boolean fragments, @BeanParam FilterParameterBean filter,
			@BeanParam SortParameterBean sorting, @BeanParam PagingParameterBean paging) throws Exception;

	/**
	 * Check consistency of tagmap entries and return inconsistencies
	 * @param id internal or external ID
	 * @return consistency check result
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/entries/check")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Consistency of ContentRepository {id} was checked."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} does not exist.")
	})
	TagmapEntryConsistencyResponse checkEntryConsistency(@PathParam("id") String id) throws Exception;

	/**
	 * Create a new tagmap entry
	 * @param id internal or external ID of the ContentRepository
	 * @param item entry to create
	 * @return created entry
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/entries")
	@StatusCodes({
		@ResponseCode(code = 201, condition = "Entry was created."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} does not exist.")
	})
	TagmapEntryResponse addEntry(@PathParam("id") String id, TagmapEntryModel item) throws Exception;

	/**
	 * Get a tagmap entry
	 * @param id internal or external ID of the ContentRepository
	 * @param entryId internal or external ID of the entry
	 * @return response containing the entry
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/entries/{entryId}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Entry {entryId} is returned."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} or Entry {entryId} does not exist.")
	})
	TagmapEntryResponse getEntry(@PathParam("id") String id, @PathParam("entryId") String entryId) throws Exception;

	/**
	 * Update tagmap entry
	 * @param id internal or external ContentRepository ID
	 * @param entryId internal or external entry ID
	 * @param item updated entry
	 * @return updated entry
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}/entries/{entryId}")
	@StatusCodes({
		@ResponseCode(code = 201, condition = "Entry {entryId} was updated."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} or Entry {entryId} does not exist.")
	})
	TagmapEntryResponse updateEntry(@PathParam("id") String id, @PathParam("entryId") String entryId, TagmapEntryModel item) throws Exception;

	/**
	 * Delete the tagmap entry
	 * @param id internal or external ContentRepository ID
	 * @param entryId internal or external entry ID
	 * @return response
	 * @throws Exception
	 */
	@DELETE
	@Path("/{id}/entries/{entryId}")
	@StatusCodes({
		@ResponseCode(code = 204, condition = "Entry {entryId} was deleted."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} or Entry {entryId} does not exist.")
	})
	Response deleteEntry(@PathParam("id") String id, @PathParam("entryId") String entryId) throws Exception;

	/**
	 * Get the ContnetRepository Fragments assigned to the ContentRepository.<br>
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
	 * @param id internal or external ID
	 * @param filter filter parameters
	 * @param sorting sorting parameters
	 * @param paging paging parameters
	 * @param perms permissions parameters
	 * @param branch optional branch (local ID, global ID or name). If set, the assignments are handled in the branch: copies of ContentRepository Fragments
	 * in the branch replace their originals, ContentRepository Fragments deleted in the branch are omitted, and ContentRepository Fragments created in the branch
	 * can be assigned (effective in the default branch after merging the branch)
	 * @return list of Cr Fragments
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/cr_fragments")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "List of ContentRepository Fragments assigned to ContentRepository {id} is returned."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} does not exist.")
	})
	ContentRepositoryFragmentListResponse listCrFragments(@PathParam("id") String id, @BeanParam FilterParameterBean filter, @BeanParam SortParameterBean sorting,
			@BeanParam PagingParameterBean paging, @BeanParam PermsParameterBean perms, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * List the ContentRepository Fragments assigned to the ContentRepository in the default branch
	 * @see #listCrFragments(String, FilterParameterBean, SortParameterBean, PagingParameterBean, PermsParameterBean, BranchParameterBean)
	 */
	default ContentRepositoryFragmentListResponse listCrFragments(String id, FilterParameterBean filter, SortParameterBean sorting,
			PagingParameterBean paging, PermsParameterBean perms) throws Exception {
		return listCrFragments(id, filter, sorting, paging, perms, null);
	}

	/**
	 * Get a ContentRepository Fragment assigned to the ContentRepository
	 * @param id internal or external ID of the ContentRepository
	 * @param crFragmentId internal or external ID of the ContentRepository Fragment. In a branch, the ID of the original of a copy may also be used
	 * @param branch optional branch (local ID, global ID or name). If set, the assignments are handled in the branch: copies of ContentRepository Fragments
	 * in the branch replace their originals, ContentRepository Fragments deleted in the branch are omitted, and ContentRepository Fragments created in the branch
	 * can be assigned (effective in the default branch after merging the branch)
	 * @return response containing the ContentRepository Fragment
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/cr_fragments/{crFragmentId}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "ContentRepository Fragment {crFragmentId} is returned."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} or ContentRepository Fragment {crFragmentId} does not exist.")
	})
	ContentRepositoryFragmentResponse getCrFragment(@PathParam("id") String id, @PathParam("crFragmentId") String crFragmentId,
			@BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get a ContentRepository Fragment assigned to the ContentRepository in the default branch
	 * @see #getCrFragment(String, String, BranchParameterBean)
	 */
	default ContentRepositoryFragmentResponse getCrFragment(String id, String crFragmentId) throws Exception {
		return getCrFragment(id, crFragmentId, null);
	}

	/**
	 * Assign a ContentRepository Fragment to the ContentRepository
	 * @param id internal or external ContentRepository ID
	 * @param crFragmentId internal or external ContentRepository Fragment ID
	 * @param branch optional branch (local ID, global ID or name). If set, only ContentRepository Fragments created in the branch can be assigned.
	 * The assignment is effective in the default branch after merging the branch
	 * @return Response
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}/cr_fragments/{crFragmentId}")
	@StatusCodes({
		@ResponseCode(code = 201, condition = "ContentRepository Fragment {crFragmentId} was assigned."),
		@ResponseCode(code = 400, condition = "A branch is given and ContentRepository Fragment {crFragmentId} was not created in the branch."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} or ContentRepository Fragment {crFragmentId} does not exist."),
		@ResponseCode(code = 409, condition = "{crFragmentId} is already assigned to the ContentRepository {id}.")
	})
	Response addCrFragment(@PathParam("id") String id, @PathParam("crFragmentId") String crFragmentId, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Assign a ContentRepository Fragment of the default branch to the ContentRepository
	 * @see #addCrFragment(String, String, BranchParameterBean)
	 */
	default Response addCrFragment(String id, String crFragmentId) throws Exception {
		return addCrFragment(id, crFragmentId, null);
	}

	/**
	 * Remove the ContentRepository Fragment from the ContentRepository
	 * @param id internal or external ContentRepository ID
	 * @param crFragmentId internal or external ContentRepository Fragment ID
	 * @param branch optional branch (local ID, global ID or name). If set, only ContentRepository Fragments created in the branch can be removed
	 * @return response
	 * @throws Exception
	 */
	@DELETE
	@Path("/{id}/cr_fragments/{crFragmentId}")
	@StatusCodes({
		@ResponseCode(code = 204, condition = "ContentRepository Fragment {crFragmentId} was removed from the ContentRepository."),
		@ResponseCode(code = 400, condition = "A branch is given and ContentRepository Fragment {crFragmentId} was not created in the branch."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} or ContentRepository Fragment {crFragmentId} does not exist.")
	})
	Response removeCrFragment(@PathParam("id") String id, @PathParam("crFragmentId") String crFragmentId, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Remove the ContentRepository Fragment from the ContentRepository in the default branch
	 * @see #removeCrFragment(String, String, BranchParameterBean)
	 */
	default Response removeCrFragment(String id, String crFragmentId) throws Exception {
		return removeCrFragment(id, crFragmentId, null);
	}

	/**
	 * Get the roles currently set in the datasource used in the roles object property for the Mesh ContentRepository
	 * @param id ID of the Mesh ContentRepository
	 * @return response containing list of role names
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/roles")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "ContentRepository {id} is a Mesh CR with roles property set and currently set roles are returned."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} does not exist."),
		@ResponseCode(code = 409, condition = "ContentRepository {id} is either not a Mesh CR or does not have the roles property set.")
	})
	MeshRolesResponse getRoles(@PathParam("id") String id) throws Exception;

	/**
	 * Get the roles available in the Mesh instance for the Mesh ContentRepository
	 * @param id ID of the Mesh ContentRepository
	 * @return response containing list of role names
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/availableroles")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "ContentRepository {id} is a Mesh CR with roles property set and currently set roles are returned."),
		@ResponseCode(code = 404, condition = "ContentRepository {id} does not exist."),
		@ResponseCode(code = 409, condition = "ContentRepository {id} is either not a Mesh CR or connection to Mesh CR failed.")
	})
	MeshRolesResponse getAvailableRoles(@PathParam("id") String id) throws Exception;

	/**
	 * Set the roles to be used in the datasource of the roles object property for the Mesh ContentRepository
	 * @param id ID of the Mesh ContentRepository
	 * @param request request containing the roles to set
	 * @return response containing the list of set role names
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/roles")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "ContentRepository {id} is a Mesh CR with roles property set and currently set roles are returned."),
		@ResponseCode(code = 400, condition = "The roles could not be set, because not all exist in Mesh"),
		@ResponseCode(code = 404, condition = "ContentRepository {id} does not exist."),
		@ResponseCode(code = 409, condition = "ContentRepository {id} is either not a Mesh CR or does not have the roles property set.")
	})
	MeshRolesResponse setRoles(@PathParam("id") String id, MeshRolesRequest request) throws Exception;
}
