package com.gentics.contentnode.rest.resource;

import jakarta.ws.rs.BeanParam;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.QueryParam;

import com.gentics.contentnode.rest.model.ObjectProperty;
import com.gentics.contentnode.rest.model.ObjectPropertyCategory;
import com.gentics.contentnode.rest.model.request.BulkLinkUpdateRequest;
import com.gentics.contentnode.rest.model.response.ConstructListResponse;
import com.gentics.contentnode.rest.model.response.GenericResponse;
import com.gentics.contentnode.rest.model.response.NodeList;
import com.gentics.contentnode.rest.model.response.ObjectPropertyCategoryListResponse;
import com.gentics.contentnode.rest.model.response.ObjectPropertyCategoryLoadResponse;
import com.gentics.contentnode.rest.model.response.ObjectPropertyListResponse;
import com.gentics.contentnode.rest.model.response.ObjectPropertyLoadResponse;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;
import com.gentics.contentnode.rest.resource.parameter.EmbedParameterBean;
import com.gentics.contentnode.rest.resource.parameter.FilterParameterBean;
import com.gentics.contentnode.rest.resource.parameter.ObjectPropertyParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PagingParameterBean;
import com.gentics.contentnode.rest.resource.parameter.SortParameterBean;
import com.webcohesion.enunciate.metadata.rs.ResponseCode;
import com.webcohesion.enunciate.metadata.rs.StatusCodes;

/**
 * Resource for management of object property definitions.<br>
 * Most endpoints accept the optional query parameter <code>branch</code> (local ID, global ID or name of a branch). If set, the object property definitions
 * are handled in the branch: definitions created in the branch are only visible in the branch, modifying a definition of the default branch
 * copies it into the branch (the copy can be addressed by its own ID or the ID of the original), deleting it marks it as deleted in the branch.
 * The instances (object tags) are not changed in the branch. Without the parameter, only the definitions of the default branch are handled.
 */
@Path("/objectproperty")
@StatusCodes({
	@ResponseCode(code = 401, condition = "No valid sid and session secret cookie were provided."),
	@ResponseCode(code = 403, condition = "User has insufficient permissions.")
})
public interface ObjectPropertyResource {
	/**
	 * List object properties.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>name</code></li>
	 * <li><code>description</code></li>
	 * <li><code>keyword</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>name</code></li>
	 * <li><code>description</code></li>
	 * <li><code>keyword</code></li>
	 * <li><code>type</code></li>
	 * <li><code>required</code></li>
	 * <li><code>inheritable</code></li>
	 * <li><code>syncContentset</code></li>
	 * <li><code>syncChannelset</code></li>
	 * <li><code>syncVariants</code></li>
	 * <li><code>restricted</code></li>
	 * <li><code>construct.name</code></li>
	 * <li><code>category.name</code></li>
	 * </ul>
	 * @param sorting sort parameters
	 * @param filter filter parameter
	 * @param paging paging parameters
	 * @param typeFilter type filter parameters
	 * @param embed optionally embed the referenced objects (category, construct)
	 * @param branch optional branch (local ID, global ID or name). If set, the object property definitions are handled in the branch
	 * @return response containing a list of object properties
	 * @throws Exception
	 */
	@GET
	@StatusCodes({
		@ResponseCode(code = 200, condition = "List of object properties is returned.")
	})
	ObjectPropertyListResponse list(@BeanParam SortParameterBean sorting, @BeanParam FilterParameterBean filter,
			@BeanParam PagingParameterBean paging, @BeanParam ObjectPropertyParameterBean typeFilter, @BeanParam EmbedParameterBean embed,
			@BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * List the object properties of the default branch
	 * @see #list(SortParameterBean, FilterParameterBean, PagingParameterBean, ObjectPropertyParameterBean, EmbedParameterBean, BranchParameterBean)
	 */
	default ObjectPropertyListResponse list(SortParameterBean sorting, FilterParameterBean filter, PagingParameterBean paging,
			ObjectPropertyParameterBean typeFilter, EmbedParameterBean embed) throws Exception {
		return list(sorting, filter, paging, typeFilter, embed, null);
	}

	/**
	 * Create a new construct category.
	 *
	 * <p>
	 *     If any of the following requirements are not met, the operation will
	 *     fail with a <em>400 Bad Request</em> status code:
	 *     <ul>
	 *         <li>The {@code keyword} field is missing or empty</li>
	 *         <li>The {@code keyword} field contains characters other than letters (A-Z and a-z), digits (0-9), minus ('-') and underscore ('_')</li>
	 *         <li>The {@code type} field is missing</li>
	 *     </ul>
	 * </p>
	 *
	 * @param objectProperty new object property REST model
	 * @param branch optional branch (local ID, global ID or name). If set, the object property is created in the branch
	 * @return response containing the object property
	 * @throws Exception
	 * @HTTP 200 The created object property
	 * @HTTP 400 The provided object property definition is invalid
	 */
	@POST
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The object property has been created."),
		@ResponseCode(code = 400, condition = "The provided object property data is invalid.")
	})
	ObjectPropertyLoadResponse create(ObjectProperty objectProperty, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Create a new object property in the default branch
	 * @see #create(ObjectProperty, BranchParameterBean)
	 */
	default ObjectPropertyLoadResponse create(ObjectProperty objectProperty) throws Exception {
		return create(objectProperty, null);
	}

	/**
	 * Load the object property by its ID
	 * @param objectPropertyId object property ID
	 * @param embed optionally embed the referenced objects (category, construct)
	 * @param branch optional branch (local ID, global ID or name). If set, the object property definitions are handled in the branch
	 * @return response containing the updated object property
	 * @throws Exception
	 * @HTTP 200 The object property is returned.
	 * @HTTP 404 The object property with ID {id} does not exist
	 */
	@GET
	@Path("{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The object property has been loaded."),
		@ResponseCode(code = 404, condition = "The object property {id} does not exist.")
	})
	ObjectPropertyLoadResponse get(
			@PathParam("id") String objectPropertyId,
			@BeanParam EmbedParameterBean embed,
			@BeanParam BranchParameterBean branch
	) throws Exception;

	/**
	 * Load the object property of the default branch by its ID
	 * @see #get(String, EmbedParameterBean, BranchParameterBean)
	 */
	default ObjectPropertyLoadResponse get(String objectPropertyId, EmbedParameterBean embed) throws Exception {
		return get(objectPropertyId, embed, null);
	}

	/**
	 * Edit the object property by its ID. In the default branch, construct, inheritable and required are propagated to the existing instances (object tags).
	 * In a branch, the instances are not changed (this is done when the branch is merged).
	 * @param objectPropertyId object property ID
	 * @param objectProperty object property data
	 * @param branch optional branch (local ID, global ID or name). If set, the object property definitions are handled in the branch
	 * @return response containing the updated object property
	 * @throws Exception
	 * @HTTP 200 The updated object property is returned.
	 * @HTTP 404 The object property with ID {id} does not exist
	 */
	@PUT
	@Path("{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The object property has been updated."),
		@ResponseCode(code = 404, condition = "The object property {id} does not exist.")
	})
	ObjectPropertyLoadResponse update(@PathParam("id") String objectPropertyId, ObjectProperty objectProperty, @BeanParam BranchParameterBean branch)
			throws Exception;

	/**
	 * Edit the object property of the default branch
	 * @see #update(String, ObjectProperty, BranchParameterBean)
	 */
	default ObjectPropertyLoadResponse update(String objectPropertyId, ObjectProperty objectProperty) throws Exception {
		return update(objectPropertyId, objectProperty, null);
	}

	/**
	 * Delete the object property by its ID. In the default branch, all instances (object tags) are deleted as well.
	 * In a branch, the object property is only marked as deleted (the instances are deleted when the branch is merged),
	 * object properties created in the branch are removed.
	 * @param objectPropertyId object property ID
	 * @param foregroundTime time in seconds for the operation to run in the foreground
	 * @param branch optional branch (local ID, global ID or name). If set, the object property definitions are handled in the branch
	 * @return general success response
	 * @throws Exception
	 * @HTTP 200 The object property is deleted
	 * @HTTP 404 The object property with ID {id} does not exist
	 */
	@DELETE
	@Path("{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The object property has been deleted."),
		@ResponseCode(code = 404, condition = "The object property {id} does not exist.")
	})
	GenericResponse delete(@PathParam("id") String objectPropertyId, @QueryParam("foregroundTime") @DefaultValue("-1") int foregroundTime,
			@BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Delete the object property of the default branch
	 * @see #delete(String, int, BranchParameterBean)
	 */
	default GenericResponse delete(String objectPropertyId, int foregroundTime) throws Exception {
		return delete(objectPropertyId, foregroundTime, null);
	}

	/**
	 * Reset the object property in the branch to its state in the default branch: the copy or deletion marker in the branch is removed,
	 * an object property created in the branch is deleted.
	 * @param objectPropertyId ID (local or global) of the object property of the default branch or of the object property in the branch
	 * @param branch branch (required)
	 * @return general success response
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/reset")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The object property was reset."),
		@ResponseCode(code = 400, condition = "No branch was given."),
		@ResponseCode(code = 404, condition = "The object property {id} or the branch does not exist.")
	})
	GenericResponse reset(@PathParam("id") String objectPropertyId, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Keep the modified object property in the branch, so that merging the branch does not report a conflict for it:
	 * when the original was modified in the default branch, its current state becomes the new base of the copy (merging will overwrite the modifications
	 * made in the default branch). When the original was deleted in the default branch, the copy becomes an object property created in the branch.
	 * @param objectPropertyId ID (local or global) of the object property of the default branch or of the copy in the branch
	 * @param branch branch (required)
	 * @return response containing the object property in the branch
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/keep")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The object property was kept."),
		@ResponseCode(code = 400, condition = "No branch was given, or the object property was not modified or was deleted in the branch."),
		@ResponseCode(code = 404, condition = "The object property {id} or the branch does not exist.")
	})
	ObjectPropertyLoadResponse keep(@PathParam("id") String objectPropertyId, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Create a new object property category
	 * @param category new category REST model
	 * @return response containing the created category
	 * @throws Exception
	 * @HTTP 200 The category
	 */
	@POST
	@Path("/category")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The object property category has been created."),
	})
	ObjectPropertyCategoryLoadResponse createCategory(ObjectPropertyCategory category) throws Exception;

	/**
	 * Load the object property category by its ID
	 * @param categoryId category ID
	 * @return response containing the category
	 * @throws Exception
	 * @HTTP 200 The category is returned.
	 * @HTTP 404 The category with ID {id} does not exist
	 */
	@GET
	@Path("/category/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The object property category has been loaded."),
		@ResponseCode(code = 404, condition = "The object property category {id} does not exist.")
	})
	ObjectPropertyCategoryLoadResponse getCategory(@PathParam("id") String categoryId) throws Exception;

	/**
	 * Edit the object property category by its ID
	 * @param objectPropertyCategoryId category ID
	 * @return response containing the updated object property category
	 * @throws Exception
	 * @HTTP 200 The updated category is returned.
	 * @HTTP 404 The category with ID {id} does not exist
	 */
	@PUT
	@Path("/category/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The object property category has been loaded."),
		@ResponseCode(code = 404, condition = "The object property category {id} does not exist.")
	})
	ObjectPropertyCategoryLoadResponse updateCategory(@PathParam("id") String objectPropertyCategoryId, ObjectPropertyCategory category) throws Exception;

	/**
	 * Delete the object property category by its ID
	 * @param objectPropertyCategoryId category ID
	 * @return general success response
	 * @throws Exception
	 * @HTTP 200 The object property category is deleted
	 * @HTTP 404 The object property category with ID {id} does not exist
	 */
	@DELETE
	@Path("/category/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The object property category has been loaded."),
		@ResponseCode(code = 404, condition = "The object property category {id} does not exist.")
	})
	GenericResponse deleteCategory(@PathParam("id") String objectPropertyCategoryId) throws Exception;

	/**
	 * List all object property categories.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>name</code></li>
	 * <li><code>sortOrder</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>name</code></li>
	 * <li><code>sortOrder</code></li>
	 * </ul>
	 * @return response with list
	 * @throws Exception
	 * @HTTP 200 The list is returned
	 */
	@GET
	@Path("/category")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "List of object property categories is returned."),
	})
	ObjectPropertyCategoryListResponse listCategories(@BeanParam SortParameterBean sorting, @BeanParam FilterParameterBean filter,
			@BeanParam PagingParameterBean paging, @BeanParam EmbedParameterBean embed) throws Exception;

	/**
	 * Link a set of object property definitions to the selected nodes
	 * @param request POST body with source + target IDs
	 * @param branch optional branch (local ID, global ID or name). If set, only object property definitions created in the branch can be linked
	 * (the links become effective in the default branch when the branch is merged)
	 * @return general success response
	 * @throws Exception
	 * @HTTP 200 The link succeeded for all the requested entities.
	 * @HTTP 404 The distinct node or object property definition does not exist
	 */
	@POST
	@Path("/link/nodes")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The unlink succeeded for all the requested entities."),
		@ResponseCode(code = 400, condition = "A branch is given and an object property definition was not created in the branch."),
		@ResponseCode(code = 404, condition = "The distinct node or object property definition does not exist.")
	})
	GenericResponse link(BulkLinkUpdateRequest request, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Link object property definitions of the default branch to nodes
	 * @see #link(BulkLinkUpdateRequest, BranchParameterBean)
	 */
	default GenericResponse link(BulkLinkUpdateRequest request) throws Exception {
		return link(request, null);
	}

	/**
	 * Unlink a set of object property definitions from the selected nodes
	 * @param request POST body with source + target IDs
	 * @param branch optional branch (local ID, global ID or name). If set, only object property definitions created in the branch can be unlinked
	 * @return general success response
	 * @throws Exception
	 * @HTTP 200 The unlink succeeded for all the requested entities.
	 * @HTTP 404 The distinct node or object property definition does not exist
	 */
	@POST
	@Path("/unlink/nodes")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The unlink succeeded for all the requested entities."),
		@ResponseCode(code = 400, condition = "A branch is given and an object property definition was not created in the branch."),
		@ResponseCode(code = 404, condition = "The distinct node or object property definition does not exist.")
	})
	GenericResponse unlink(BulkLinkUpdateRequest request, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Unlink object property definitions of the default branch from nodes
	 * @see #unlink(BulkLinkUpdateRequest, BranchParameterBean)
	 */
	default GenericResponse unlink(BulkLinkUpdateRequest request) throws Exception {
		return unlink(request, null);
	}

	/**
	 * Return a list of constructs, utilizing the given Object Property
	 *
	 * @param objectPropertyId
	 * @param branch optional branch (local ID, global ID or name). In a branch, the constructs of the instances of the original are returned for a copy
	 * @return
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/constructs")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The list of constructs for object property {id} is returned."),
		@ResponseCode(code = 404, condition = "The object property {id} does not exist.")
	})
	ConstructListResponse listObjectPropertyConstructs(@PathParam("id") String objectPropertyId, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Return a list of constructs, utilizing the given Object Property of the default branch
	 * @see #listObjectPropertyConstructs(String, BranchParameterBean)
	 */
	default ConstructListResponse listObjectPropertyConstructs(String objectPropertyId) throws Exception {
		return listObjectPropertyConstructs(objectPropertyId, null);
	}

	/**
	 * Return a list of nodes, linked to the the given Object Property
	 *
	 * @param objectPropertyId
	 * @param branch optional branch (local ID, global ID or name). A copy in the branch has the nodes of its original
	 * @return
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/nodes")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The list of nodes for object property {id}, permitted for the reading for the current user, is returned."),
		@ResponseCode(code = 404, condition = "The object property {id} does not exist.")
	})
	NodeList listObjectPropertyNodes(@PathParam("id") String objectPropertyId, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Return a list of nodes, linked to the the given Object Property of the default branch
	 * @see #listObjectPropertyNodes(String, BranchParameterBean)
	 */
	default NodeList listObjectPropertyNodes(String objectPropertyId) throws Exception {
		return listObjectPropertyNodes(objectPropertyId, null);
	}
}
