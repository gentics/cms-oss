package com.gentics.contentnode.rest.resource;

import java.util.List;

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

import com.gentics.contentnode.rest.model.Construct;
import com.gentics.contentnode.rest.model.ConstructCategory;
import com.gentics.contentnode.rest.model.request.BulkLinkUpdateRequest;
import com.gentics.contentnode.rest.model.request.ConstructSortAttribute;
import com.gentics.contentnode.rest.model.request.IdSetRequest;
import com.gentics.contentnode.rest.model.request.SortOrder;
import com.gentics.contentnode.rest.model.response.ConstructCategoryListResponse;
import com.gentics.contentnode.rest.model.response.ConstructCategoryLoadResponse;
import com.gentics.contentnode.rest.model.response.ConstructListResponse;
import com.gentics.contentnode.rest.model.response.ConstructLoadResponse;
import com.gentics.contentnode.rest.model.response.GenericResponse;
import com.gentics.contentnode.rest.model.response.NodeList;
import com.gentics.contentnode.rest.model.response.PagedConstructListResponse;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;
import com.gentics.contentnode.rest.resource.parameter.ConstructCategoryParameterBean;
import com.gentics.contentnode.rest.resource.parameter.ConstructParameterBean;
import com.gentics.contentnode.rest.resource.parameter.EmbedParameterBean;
import com.gentics.contentnode.rest.resource.parameter.FilterParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PagingParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PermsParameterBean;
import com.gentics.contentnode.rest.resource.parameter.SortParameterBean;
import com.webcohesion.enunciate.metadata.rs.ResponseCode;
import com.webcohesion.enunciate.metadata.rs.StatusCodes;

/**
 * Resource for handling constructs.<br>
 * All endpoints for constructs (but not for construct categories) support the optional query parameter <code>branch</code>,
 * which selects the branch to work in (by local ID, global ID or name). Without the parameter, the default branch is used. See {@link BranchResource} for details about branches.
 * Working in a branch requires the permission to view the branch (for reading) or to update the branch (for modifications).
 * When a construct of the default branch is modified or deleted in a branch for the first time, it is copied into the branch. The copy has its own ID
 * (and its own part IDs), but can also be addressed in the branch by the ID of the original construct.
 * @HTTP 401 No valid sid and session secret cookie were provided.
 * @HTTP 403 User has insufficient permissions.
 */
@Produces({ MediaType.APPLICATION_JSON })
@Consumes({ MediaType.APPLICATION_JSON })
@Path("/construct")
public interface ConstructResource {
	/**
	 * Get the list of constructs.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>keyword</code></li>
	 * <li><code>name</code></li>
	 * <li><code>description</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>keyword</code></li>
	 * <li><code>name</code></li>
	 * <li><code>description</code></li>
	 * </ul>
	 * @param filter filter parameters
	 * @param sorting sorting parameters
	 * @param paging paging parameters
	 * @param constructFilter construct filter parameters
	 * @param perms permissions parameters
	 * @param embed optionally embed the referenced objects (category)
	 * @param branch optional branch (if not set, the default branch is used)
	 * @return response containing a list of constructs
	 * @throws Exception
	 * @HTTP 200 The list of constructs is returned.
	 */
	@GET
	PagedConstructListResponse list(
			@BeanParam FilterParameterBean filter,
			@BeanParam SortParameterBean sorting,
			@BeanParam PagingParameterBean paging,
			@BeanParam ConstructParameterBean constructFilter,
			@BeanParam PermsParameterBean perms,
			@BeanParam EmbedParameterBean embed,
			@BeanParam BranchParameterBean branch
	) throws Exception;

	/**
	 * Get the list of constructs in the default branch.
	 * @see #list(FilterParameterBean, SortParameterBean, PagingParameterBean, ConstructParameterBean, PermsParameterBean, EmbedParameterBean, BranchParameterBean)
	 */
	default PagedConstructListResponse list(FilterParameterBean filter, SortParameterBean sorting, PagingParameterBean paging,
			ConstructParameterBean constructFilter, PermsParameterBean perms, EmbedParameterBean embed) throws Exception {
		return list(filter, sorting, paging, constructFilter, perms, embed, null);
	}

	/**
	 * Load the insertable construct and it's categories for a given constructId
	 * @param id construct ID
	 * @param embed optionally embed the referenced objects (category)
	 * @param branch optional branch (if not set, the default branch is used)
	 * @return response containing the construct
	 * @throws Exception
	 * @HTTP 200 The list of constructs is returned.
	 * @HTTP 404 The construct with ID {constructId} does not exist
	 */
	@GET
	@Path("/load/{constructId}")
	ConstructLoadResponse load(
			@PathParam("constructId") final Integer id,
			@BeanParam EmbedParameterBean embed,
			@BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Load the construct in the default branch.
	 * @see #load(Integer, EmbedParameterBean, BranchParameterBean)
	 */
	default ConstructLoadResponse load(Integer id, EmbedParameterBean embed) throws Exception {
		return load(id, embed, null);
	}

	/**
	 * Get the list of constructs that are used by the tags in the given page.
	 * This includes any constructs that exist in other nodes but are nevertheless used by tags in this page.
	 *
	 * @param skipCount number of items to be skipped (paging)
	 * @param maxItems maximum number of items to be returned (paging). -1 for getting all items.
	 * @param search search string for filtering items
	 * @param changeable true to only get changeable constructs, false for only getting not changeable items. Leave empty to get all
	 * @param pageId ID of the page form which to get constructs.
	 * @param nodeId ID of the node for getting constructs linked to a node
	 * @param categoryId ID of the category for filtering
	 * @param partTypeId IDs of part types for filtering
	 * @param sortBy attribute for sorting
	 * @param sortOrder sort order
	 * @param branch optional branch (if not set, the default branch is used)
	 * @return list of constructs
	 * @deprecated
	 * @see ConstructResource#list()
	 * @throws Exception
	 * @HTTP 200 The list of constructs is returned.
	 */
	@GET
	@Path("/list")
	ConstructListResponse list(
			@QueryParam("skipCount") @DefaultValue("0")   final Integer skipCount,
			@QueryParam("maxItems")  @DefaultValue("-1")  final Integer maxItems,
			@QueryParam("search")                         final String search,
			@QueryParam("changeable")                     final Boolean changeable,
			@QueryParam("pageId")                         final Integer pageId,
			@QueryParam("nodeId")                         final Integer nodeId,
			@QueryParam("category")                       final Integer categoryId,
			@QueryParam("partTypeId")                     final List<Integer> partTypeId,
			@QueryParam("sortby")                         final ConstructSortAttribute sortBy,
			@QueryParam("sortorder") @DefaultValue("asc") final SortOrder sortOrder,
			@BeanParam BranchParameterBean branch
			) throws Exception;

	/**
	 * Get the list of constructs in the default branch.
	 * @deprecated
	 * @see #list(Integer, Integer, String, Boolean, Integer, Integer, Integer, List, ConstructSortAttribute, SortOrder, BranchParameterBean)
	 */
	@Deprecated
	default ConstructListResponse list(Integer skipCount, Integer maxItems, String search, Boolean changeable, Integer pageId, Integer nodeId,
			Integer categoryId, List<Integer> partTypeId, ConstructSortAttribute sortBy, SortOrder sortOrder) throws Exception {
		return list(skipCount, maxItems, search, changeable, pageId, nodeId, categoryId, partTypeId, sortBy, sortOrder, null);
	}

	/**
	 * Delete a part of a construct.
	 * Since the passed part ID is unique across all constructs,
	 * the construct doesn't have to be specified.
	 * This will not delete the datasource entries for an overview part, they are deleted
	 * when the construct is deleted.
	 *
	 * @param constructId  The ID of the construct where the part is in
	 * @param idOrKeyname  The ID or the keyword of the part to delete. It will first try to delete by ID, if the value is numeric.
	 * @param branch       optional branch (if not set, the default branch is used)
	 * @return             Response object
	 * @throws Exception
	 * @HTTP 200 The part has been deleted
	 */
	@POST
	@Path("/delete/{constructId}/{idOrKeyname}")
	public GenericResponse deletePart(
			@PathParam("constructId") final String constructId,
			@PathParam("idOrKeyname") final String idOrKeyname,
			@BeanParam BranchParameterBean branch
	) throws Exception;

	/**
	 * Delete a part of a construct in the default branch.
	 * @see #deletePart(String, String, BranchParameterBean)
	 */
	default GenericResponse deletePart(String constructId, String idOrKeyname) throws Exception {
		return deletePart(constructId, idOrKeyname, null);
	}

	/**
	 * Create new construct
	 * @param construct construct
	 * @param nodeIds IDs of node assignments, mandatory
	 * @param branch optional branch (if not set, the default branch is used)
	 * @return response containing created construct
	 * @throws Exception
	 */
	@POST
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Construct {id} was created.")
	})
	ConstructLoadResponse create(Construct construct, @QueryParam("nodeId") List<Integer> nodeIds, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Create new construct in the default branch.
	 * @see #create(Construct, List, BranchParameterBean)
	 */
	default ConstructLoadResponse create(Construct construct, List<Integer> nodeIds) throws Exception {
		return create(construct, nodeIds, null);
	}

	/**
	 * Get existing construct
	 * @param id construct ID
	 * @param embed optionally embed the referenced objects (category)
	 * @param branch optional branch (if not set, the default branch is used)
	 * @return response containing the construct
	 * @throws Exception
	 */
	@GET
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Construct {id} exists."),
		@ResponseCode(code = 404, condition = "Construct {id} does not exist.")
	})
	ConstructLoadResponse get(
			@PathParam("id") String id,
			@BeanParam EmbedParameterBean embed,
			@BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get existing construct in the default branch.
	 * @see #get(String, EmbedParameterBean, BranchParameterBean)
	 */
	default ConstructLoadResponse get(String id, EmbedParameterBean embed) throws Exception {
		return get(id, embed, null);
	}

	/**
	 * Update a construct
	 * @param id construct ID
	 * @param construct updated construct data
	 * @param nodeIds IDs of new node assignments
	 * @param branch optional branch (if not set, the default branch is used)
	 * @return response containing the updated construct
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Construct {id} was updated."),
		@ResponseCode(code = 404, condition = "Construct {id} does not exist.")
	})
	ConstructLoadResponse update(@PathParam("id") String id, Construct construct, @QueryParam("nodeId") List<Integer> nodeIds, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Update a construct in the default branch.
	 * @see #update(String, Construct, List, BranchParameterBean)
	 */
	default ConstructLoadResponse update(String id, Construct construct, List<Integer> nodeIds) throws Exception {
		return update(id, construct, nodeIds, null);
	}

	/**
	 * Delete a construct. In a branch, constructs of the default branch are only marked as deleted (and will be deleted when the branch is merged).
	 * @param id construct ID
	 * @param branch optional branch (if not set, the default branch is used)
	 * @return empty response
	 * @throws Exception
	 */
	@DELETE
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Construct {id} was deleted."),
		@ResponseCode(code = 404, condition = "Construct {id} does not exist."),
		@ResponseCode(code = 409, condition = "Construct {id} could not be deleted due to a conflict.")
	})
	GenericResponse delete(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Delete a construct in the default branch.
	 * @see #delete(String, BranchParameterBean)
	 */
	default GenericResponse delete(String id) throws Exception {
		return delete(id, null);
	}

	/**
	 * Reset a construct in a branch to its state in the default branch. Modifications and the deletion of a construct of the default branch
	 * are discarded. A construct created in the branch is deleted, unless it is used. Resetting a construct, which was not modified in the branch,
	 * does not change anything.<br>
	 * Resetting requires the permission to edit the branch and the permission to view the construct of the default branch
	 * (or to delete the construct created in the branch).
	 * @param id ID of the construct in the default branch (also if it was deleted there, like reported in the merge conflict) or of the construct in the branch
	 * @param branch branch (mandatory)
	 * @return empty response
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/reset")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Construct {id} was reset."),
		@ResponseCode(code = 400, condition = "No branch was given."),
		@ResponseCode(code = 404, condition = "Construct {id} or the branch does not exist."),
		@ResponseCode(code = 409, condition = "Construct {id} was created in the branch and is used.")
	})
	GenericResponse reset(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Keep the modified construct in a branch, so that merging the branch does not report a conflict for it. This resolves merge conflicts of the reasons
	 * "modified" and "deleted" in favour of the branch:
	 * <ul>
	 * <li>When the construct was modified in the default branch after it was copied into the branch, the current state in the default branch becomes the
	 * new base of the copy. Merging will overwrite the modifications made in the default branch. Parts added in the default branch are added to the copy.</li>
	 * <li>When the construct was deleted in the default branch after it was copied into the branch, the copy becomes a construct created in the branch.
	 * Merging will create it in the default branch with the ID of the copy.</li>
	 * </ul>
	 * Keeping requires the permission to edit the branch and the permission to edit the construct of the default branch (if it still exists).
	 * @param id ID of the construct in the default branch (also if it was deleted there, like reported in the merge conflict) or of the copy in the branch
	 * @param branch branch (mandatory)
	 * @return response containing the construct in the branch
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/keep")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Construct {id} was kept."),
		@ResponseCode(code = 400, condition = "No branch was given, or construct {id} was not modified or was deleted in the branch."),
		@ResponseCode(code = 404, condition = "Construct {id} or the branch does not exist.")
	})
	ConstructLoadResponse keep(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Create a new construct category
	 * @param category new category REST model
	 * @return response containing the construct category
	 * @throws Exception
	 * @HTTP 200 The category
	 */
	@POST
	@Path("/category")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The construct category has been created."),
	})
	ConstructCategoryLoadResponse createCategory(ConstructCategory category) throws Exception;

	/**
	 * Load the construct category by its ID
	 * @param categoryId construct category ID
	 * @return response containing the construct category
	 * @throws Exception
	 * @HTTP 200 The category is returned.
	 * @HTTP 404 The category with ID {id} does not exist
	 */
	@GET
	@Path("/category/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The construct category has been loaded."),
		@ResponseCode(code = 404, condition = "The construct category {id} does not exist.")
	})
	ConstructCategoryLoadResponse getCategory(@PathParam("id") String categoryId) throws Exception;

	/**
	 * Edit the construct category by its ID
	 * @param constructCategoryId construct category ID
	 * @return response containing the updated category
	 * @throws Exception
	 * @HTTP 200 The updated category is returned.
	 * @HTTP 404 The category with ID {id} does not exist
	 */
	@PUT
	@Path("/category/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The construct category has been loaded."),
		@ResponseCode(code = 404, condition = "The construct category {id} does not exist.")
	})
	ConstructCategoryLoadResponse updateCategory(@PathParam("id") String constructCategoryId, ConstructCategory category) throws Exception;

	/**
	 * Delete the construct category by its ID
	 * @param constructCategoryId construct category ID
	 * @return general success response
	 * @throws Exception
	 * @HTTP 200 The category is deleted
	 * @HTTP 404 The category with ID {id} does not exist
	 */
	@DELETE
	@Path("/category/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The construct category has been loaded."),
		@ResponseCode(code = 404, condition = "The construct category {id} does not exist.")
	})
	GenericResponse deleteCategory(@PathParam("id") String constructCategoryId) throws Exception;

	/**
	 * List all construct categories.<br>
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
	 * <li><code>sortOrder</code></li>
	 * </ul>
	 * @return response with categories list
	 * @throws Exception
	 * @HTTP 200 The list is returned
	 */
	@GET
	@Path("/category")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "List of construct categories is returned."),
	})
	ConstructCategoryListResponse listCategories(@BeanParam SortParameterBean sorting, @BeanParam FilterParameterBean filter,
			@BeanParam PagingParameterBean paging, @BeanParam EmbedParameterBean embed, @BeanParam ConstructCategoryParameterBean categoryFilters) throws Exception;

	@POST
	@Path("/category/sortorder")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Sortorder of construct categories has been set.")
	})
	ConstructCategoryListResponse sortCategories(IdSetRequest categoryOrder) throws Exception;

	/**
	 * Link a set of constructs to the selected nodes
	 * @param request POST body with source + target IDs
	 * @param branch optional branch (if not set, the default branch is used)
	 * @return general success response
	 * @throws Exception
	 * @HTTP 200 The link succeeded for all the requested entities
	 * @HTTP 404 The distinct node or construct does not exist
	 */
	@POST
	@Path("/link/nodes")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The link succeeded for all the requested entities."),
		@ResponseCode(code = 404, condition = "The distinct node or construct does not exist.")
	})
	GenericResponse link(BulkLinkUpdateRequest request, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Link a set of constructs to the selected nodes in the default branch.
	 * @see #link(BulkLinkUpdateRequest, BranchParameterBean)
	 */
	default GenericResponse link(BulkLinkUpdateRequest request) throws Exception {
		return link(request, null);
	}

	/**
	 * Unlink a set of constructs from the selected nodes
	 * @param request POST body with source + target IDs
	 * @param branch optional branch (if not set, the default branch is used)
	 * @return general success response
	 * @throws Exception
	 * @HTTP 200 The unlink succeeded for all the requested entities.
	 * @HTTP 404 The distinct node or construct does not exist
	 */
	@POST
	@Path("/unlink/nodes")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The unlink succeeded for all the requested entities."),
		@ResponseCode(code = 404, condition = "The distinct node or construct does not exist.")
	})
	GenericResponse unlink(BulkLinkUpdateRequest request, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Unlink a set of constructs from the selected nodes in the default branch.
	 * @see #unlink(BulkLinkUpdateRequest, BranchParameterBean)
	 */
	default GenericResponse unlink(BulkLinkUpdateRequest request) throws Exception {
		return unlink(request, null);
	}

	/**
	 * Return a list of nodes, linked to the the given Construct
	 *
	 * @param constructId
	 * @param branch optional branch (if not set, the default branch is used)
	 * @return
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/nodes")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The list of nodes for construct {id}, permitted for the reading for the current user, is returned."),
		@ResponseCode(code = 404, condition = "The construct {id} does not exist.")
	})
	NodeList listConstructNodes(@PathParam("id") String constructId, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Return a list of nodes, linked to the the given Construct in the default branch.
	 * @see #listConstructNodes(String, BranchParameterBean)
	 */
	default NodeList listConstructNodes(String constructId) throws Exception {
		return listConstructNodes(constructId, null);
	}
}
