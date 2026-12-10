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

import com.gentics.contentnode.rest.model.BranchListResponse;
import com.gentics.contentnode.rest.model.BranchModel;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse;
import com.gentics.contentnode.rest.model.response.BranchResponse;
import com.gentics.contentnode.rest.resource.parameter.FilterParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PagingParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PermsParameterBean;
import com.gentics.contentnode.rest.resource.parameter.SortParameterBean;
import com.webcohesion.enunciate.metadata.rs.ResponseCode;
import com.webcohesion.enunciate.metadata.rs.StatusCodes;

/**
 * Resource for managing branches.<br>
 * A branch is based on the default branch. Objects can be created, modified and deleted in a branch (by using the query parameter <code>branch</code>
 * in the respective REST API endpoints) without affecting the default branch. Merging a branch applies all modifications to the default branch.<br>
 * Creating branches requires the permission to create branches. Each branch has its own permissions to view, update and delete it.
 * Users need the permission to view a branch to see object modifications in the branch and the permission to update a branch to modify objects in the branch.
 */
@Produces({ MediaType.APPLICATION_JSON })
@Consumes({ MediaType.APPLICATION_JSON })
@Path("/branch")
@StatusCodes({
	@ResponseCode(code = 401, condition = "No valid sid and session secret cookie were provided."),
	@ResponseCode(code = 403, condition = "User has insufficient permissions.")
})
public interface BranchResource {
	/**
	 * List branches, which are visible to the user.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>name</code></li>
	 * <li><code>description</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>name</code></li>
	 * <li><code>description</code></li>
	 * <li><code>cdate</code></li>
	 * <li><code>edate</code></li>
	 * </ul>
	 * @param filter filter parameters
	 * @param sorting sorting parameters
	 * @param paging paging parameters
	 * @param perms permissions parameters
	 * @return List of branches
	 * @throws Exception
	 */
	@GET
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Branch list is returned.")
	})
	BranchListResponse list(@BeanParam FilterParameterBean filter, @BeanParam SortParameterBean sorting,
			@BeanParam PagingParameterBean paging, @BeanParam PermsParameterBean perms) throws Exception;

	/**
	 * Create a new branch based on the default branch.<br>
	 * The attribute <code>name</code> is mandatory and must be unique.
	 * @param item branch to create
	 * @return created branch
	 * @throws Exception
	 */
	@POST
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Branch was created."),
		@ResponseCode(code = 400, condition = "A mandatory attribute is missing."),
		@ResponseCode(code = 409, condition = "The name is already used by another branch.")
	})
	BranchResponse create(BranchModel item) throws Exception;

	/**
	 * Get the branch with given id
	 * @param id internal or external branch ID
	 * @return Response containing the branch
	 * @throws Exception
	 */
	@GET
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Branch {id} exists."),
		@ResponseCode(code = 404, condition = "Branch {id} does not exist.")
	})
	BranchResponse get(@PathParam("id") String id) throws Exception;

	/**
	 * Update the branch with given id. Only <code>name</code> and <code>description</code> can be changed, and only if they are set in the request.
	 * @param id internal or external branch ID
	 * @param item updated branch
	 * @return updated branch
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Branch {id} was updated."),
		@ResponseCode(code = 404, condition = "Branch {id} does not exist."),
		@ResponseCode(code = 409, condition = "The name is already used by another branch.")
	})
	BranchResponse update(@PathParam("id") String id, BranchModel item) throws Exception;

	/**
	 * Delete the branch with given id. All modifications made on objects in the branch are removed.
	 * @param id internal or external branch ID
	 * @return response
	 * @throws Exception
	 */
	@DELETE
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 204, condition = "Branch {id} was deleted."),
		@ResponseCode(code = 404, condition = "Branch {id} does not exist.")
	})
	Response delete(@PathParam("id") String id) throws Exception;

	/**
	 * Merge the branch with given id into the default branch.<br>
	 * All modifications made on objects in the branch are applied to the default branch, afterwards the branch is empty (but still exists).
	 * If any object was modified in the branch and also in the default branch (after it was modified in the branch), or if any modification
	 * cannot be applied, the merge is rejected as a whole, nothing is changed and the response contains the list of conflicts.<br>
	 * Merging requires the permission to update the branch, and the permissions to modify the merged objects.
	 * @param id internal or external branch ID
	 * @return merge response
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/merge")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Branch {id} was merged."),
		@ResponseCode(code = 404, condition = "Branch {id} does not exist."),
		@ResponseCode(code = 409, condition = "Merge was rejected due to conflicts, which are listed in the response.")
	})
	BranchMergeResponse merge(@PathParam("id") String id) throws Exception;
}
