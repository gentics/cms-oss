package com.gentics.contentnode.rest.resource;

import java.util.List;

import com.gentics.contentnode.rest.model.request.LinkRequest;
import com.gentics.contentnode.rest.model.request.MultiLinkRequest;
import com.gentics.contentnode.rest.model.request.SortOrder;
import com.gentics.contentnode.rest.model.request.TagSortAttribute;
import com.gentics.contentnode.rest.model.request.TemplateCopyRequest;
import com.gentics.contentnode.rest.model.request.TemplateCreateRequest;
import com.gentics.contentnode.rest.model.request.TemplateSaveRequest;
import com.gentics.contentnode.rest.model.response.GenericResponse;
import com.gentics.contentnode.rest.model.response.NodeList;
import com.gentics.contentnode.rest.model.response.PagedFolderListResponse;
import com.gentics.contentnode.rest.model.response.TagList;
import com.gentics.contentnode.rest.model.response.TagListResponse;
import com.gentics.contentnode.rest.model.response.TagStatusResponse;
import com.gentics.contentnode.rest.model.response.TemplateInNodeResponse;
import com.gentics.contentnode.rest.model.response.TemplateLoadResponse;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;
import com.gentics.contentnode.rest.resource.parameter.EmbedParameterBean;
import com.gentics.contentnode.rest.resource.parameter.FilterParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PagingParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PermsParameterBean;
import com.gentics.contentnode.rest.resource.parameter.ReducedListParameterBean;
import com.gentics.contentnode.rest.resource.parameter.SortParameterBean;
import com.webcohesion.enunciate.metadata.rs.ResponseCode;
import com.webcohesion.enunciate.metadata.rs.StatusCodes;

import jakarta.ws.rs.BeanParam;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Response;

/**
 * Resource used for loading, saving and manipulating GCN templates.<br>
 * Many endpoints accept the optional query parameter <code>branch</code> (local ID, global ID or name of a branch). If it is set, templates are
 * handled in the branch: creating a template creates it only in the branch, modifying a master template of the default branch copies it into the branch
 * (the copy can be addressed by its own ID or the ID of the original), deleting it marks it as deleted in the branch. Folder links and node assignments
 * of templates of the default branch are not branched. Pages are not changed in the branch. Without the parameter, only the templates of the default
 * branch are handled.
 */
@Path("/template")
@StatusCodes({
	@ResponseCode(code = 401, condition = "No valid sid and session secret cookie were provided."),
	@ResponseCode(code = 403, condition = "User has insufficient permissions.")
})
public interface TemplateResource {
	/**
	 * List templates assigned to the given list of nodes.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>name</code></li>
	 * <li><code>description</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>name</code></li>
	 * <li><code>description</code></li>
	 * <li><code>cdate</code></li>
	 * <li><code>edate</code></li>
	 * </ul>
	 * @param nodeIds list of node IDs
	 * @param filterParams filter parameters
	 * @param sortingParams sorting parameters
	 * @param pagingParams paging parameters
	 * @param perms permissions parameters
	 * @param listParams list parameters
	 * @param branch optional branch (local ID, global ID or name). If set, the template is handled in the branch
	 * @return response containing the list of assigned templates
	 * @throws Exception
	 */
	@GET
	@StatusCodes({
		@ResponseCode(code = 200, condition = "List of templates is returned."),
		@ResponseCode(code = 404, condition = "The branch was not found.")
	})
	TemplateInNodeResponse list(@QueryParam("nodeId") List<String> nodeIds,
			@BeanParam FilterParameterBean filterParams,
			@BeanParam SortParameterBean sortingParams,
			@BeanParam PagingParameterBean pagingParams,
			@BeanParam PermsParameterBean perms,
			@BeanParam ReducedListParameterBean listParams,
			@BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * List templates of the default branch assigned to the given list of nodes
	 * @see #list(List, FilterParameterBean, SortParameterBean, PagingParameterBean, PermsParameterBean, ReducedListParameterBean, BranchParameterBean)
	 */
	default TemplateInNodeResponse list(List<String> nodeIds, FilterParameterBean filterParams, SortParameterBean sortingParams,
			PagingParameterBean pagingParams, PermsParameterBean perms, ReducedListParameterBean listParams) throws Exception {
		return list(nodeIds, filterParams, sortingParams, pagingParams, perms, listParams, null);
	}

	/**
	 * Create a new template
	 * @param request create request
	 * @param branch optional branch (local ID, global ID or name). If set, the template is handled in the branch
	 * @return created template
	 * @throws Exception
	 */
	@POST
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The template was created."),
		@ResponseCode(code = 400, condition = "A localized template cannot be created in a branch.")
	})
	TemplateLoadResponse create(TemplateCreateRequest request, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Create a new template in the default branch
	 * @see #create(TemplateCreateRequest, BranchParameterBean)
	 */
	default TemplateLoadResponse create(TemplateCreateRequest request) throws Exception {
		return create(request, null);
	}

	/**
	 * Load the template with the given id and return it.
	 * @param id The template id (either local or global)
	 * @param nodeId channel id
	 * @param update true when the template shall be locked, false if not
	 * @param construct if true, the construct info will be added to tags
	 * @param branch optional branch (local ID, global ID or name). If set, the template is loaded as visible in the branch. With <code>update=true</code>,
	 *   a template of the default branch is copied into the branch and the copy is locked
	 * @return template load response
	 * @throws Exception
	 */
	@GET
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The template is returned."),
		@ResponseCode(code = 400, condition = "A localized template cannot be modified in a branch."),
		@ResponseCode(code = 404, condition = "The template or the branch was not found.")
	})
	TemplateLoadResponse get(@PathParam("id") String id, @QueryParam("nodeId") Integer nodeId, @QueryParam("update") @DefaultValue("false") boolean update,
			@QueryParam("construct") @DefaultValue("false") boolean construct, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Load the template of the default branch
	 * @see #get(String, Integer, boolean, boolean, BranchParameterBean)
	 */
	default TemplateLoadResponse get(String id, Integer nodeId, boolean update, boolean construct) throws Exception {
		return get(id, nodeId, update, construct, null);
	}

	/**
	 * Update the template with given id
	 * @param id The template id (either local or global)
	 * @param request template update request
	 * @param branch optional branch (local ID, global ID or name). If set, the template is handled in the branch
	 * @return generic response
	 * @throws Exception
	 */
	@POST
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The template was updated."),
		@ResponseCode(code = 400, condition = "A localized template cannot be modified in a branch."),
		@ResponseCode(code = 404, condition = "The template or the branch was not found.")
	})
	GenericResponse update(@PathParam("id") String id, TemplateSaveRequest request, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Update the template of the default branch
	 * @see #update(String, TemplateSaveRequest, BranchParameterBean)
	 */
	default GenericResponse update(String id, TemplateSaveRequest request) throws Exception {
		return update(id, request, null);
	}

	/**
	 * Unlock a template
	 * @param id template id (either local or global)
	 * @param branch optional branch (local ID, global ID or name). If set, the template is handled in the branch
	 * @return template load response
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/unlock")
	TemplateLoadResponse unlock(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Unlock a template of the default branch
	 * @see #unlock(String, BranchParameterBean)
	 */
	default TemplateLoadResponse unlock(String id) throws Exception {
		return unlock(id, null);
	}

	/**
	 * Delete the template with given id
	 * @param id The template id (either local or global)
	 * @param branch optional branch (local ID, global ID or name). If set, a template of the default branch is only marked as deleted in the branch,
	 *   a template created in the branch is deleted
	 * @return generic response
	 */
	@DELETE
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 204, condition = "The template was deleted."),
		@ResponseCode(code = 404, condition = "The template or the branch was not found."),
		@ResponseCode(code = 409, condition = "The template is used by pages.")
	})
	Response delete(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Delete the template of the default branch
	 * @see #delete(String, BranchParameterBean)
	 */
	default Response delete(String id) throws Exception {
		return delete(id, null);
	}

	/**
	 * Reset the template in the branch to its state in the default branch. A copy of a template of the default branch (or the deletion marker) is removed,
	 * a template created in the branch is deleted.
	 * @param id ID of the template (local or global ID of the template of the default branch or of the template in the branch)
	 * @param branch branch (local ID, global ID or name)
	 * @return generic response
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/reset")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The template was reset."),
		@ResponseCode(code = 400, condition = "The parameter branch is missing."),
		@ResponseCode(code = 404, condition = "The template or the branch was not found.")
	})
	GenericResponse reset(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Keep the modification of the template in the branch, so that merging the branch does not report a conflict ("modified" or "deleted") for it.
	 * If the template was modified in the default branch, its current state becomes the new base of the copy. If the template was deleted in the
	 * default branch, the copy becomes a template created in the branch (linked to the folder of the original, if it still exists).
	 * @param id ID of the template (local or global ID of the template of the default branch or of the copy in the branch)
	 * @param branch branch (local ID, global ID or name)
	 * @return template in the branch
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/keep")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The modification was kept."),
		@ResponseCode(code = 400, condition = "The parameter branch is missing, or the template was not modified or is deleted in the branch."),
		@ResponseCode(code = 404, condition = "The template or the branch was not found.")
	})
	TemplateLoadResponse keep(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get the folders to which the template is assigned.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>name</code></li>
	 * <li><code>description</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>name</code></li>
	 * <li><code>description</code></li>
	 * </ul>
	 * @param id template ID
	 * @param sort sort parameters
	 * @param filter filter parameters
	 * @param paging paging parameters
	 * @param branch optional branch (local ID, global ID or name). If set, the template is handled in the branch
	 * @return response containing a list of folders
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/folders")
	PagedFolderListResponse folders(@PathParam("id") String id, @BeanParam SortParameterBean sort, @BeanParam FilterParameterBean filter,
			@BeanParam PagingParameterBean paging, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get the folders to which the template of the default branch is assigned
	 * @see #folders(String, SortParameterBean, FilterParameterBean, PagingParameterBean, BranchParameterBean)
	 */
	default PagedFolderListResponse folders(String id, SortParameterBean sort, FilterParameterBean filter, PagingParameterBean paging) throws Exception {
		return folders(id, sort, filter, paging, null);
	}

	/**
	 * Get the nodes to which the template is assigned.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>name</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>name</code></li>
	 * </ul>
	 * @param id template ID
	 * @param sort sort parameters
	 * @param filter filter parameters
	 * @param paging paging parameters
	 * @param branch optional branch (local ID, global ID or name). If set, the template is handled in the branch
	 * @return response containing a list of nodes
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/nodes")
	NodeList nodes(@PathParam("id") String id, @BeanParam SortParameterBean sort, @BeanParam FilterParameterBean filter,
			@BeanParam PagingParameterBean paging, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get the nodes to which the template of the default branch is assigned
	 * @see #nodes(String, SortParameterBean, FilterParameterBean, PagingParameterBean, BranchParameterBean)
	 */
	default NodeList nodes(String id, SortParameterBean sort, FilterParameterBean filter, PagingParameterBean paging) throws Exception {
		return nodes(id, sort, filter, paging, null);
	}

	/**
	 * Load the template with the given id and return it.
	 * @param id The template id
	 * @param nodeId channel id
	 * @param branch optional branch (local ID, global ID or name). If set, the template is handled in the branch
	 * @return
	 * @deprecated Use <code>GET /template/{id}</code> instead
	 * @throws Exception
	 */
	@GET
	@Path("/load/{id}")
	@Deprecated
	TemplateLoadResponse load(@PathParam("id") String id, @QueryParam("nodeId") Integer nodeId, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Load the template of the default branch
	 * @see #load(String, Integer, BranchParameterBean)
	 * @deprecated Use <code>GET /template/{id}</code> instead
	 */
	@Deprecated
	default TemplateLoadResponse load(String id, Integer nodeId) throws Exception {
		return load(id, nodeId, null);
	}

	/**
	 * Get the list of templatetags for this template
	 * @param id id of the template. The local or global id
	 * @return response object
	 * @deprecated because new endpoint exists. use {@link #listTags(String, FilterParameterBean, SortParameterBean, PagingParameterBean)} instead
	 * @throws Exception
	 */
	@GET
	@Path("/getTags/{id}")
	@Deprecated
	TagListResponse getTags(@PathParam("id") String id,
			@QueryParam("skipCount") @DefaultValue("0") Integer skipCount,
			@QueryParam("maxItems") @DefaultValue("-1") Integer maxItems,
			final @QueryParam("sortby") @DefaultValue("name") TagSortAttribute sortBy,
			final @QueryParam("sortorder") @DefaultValue("asc") SortOrder sortOrder,
			@QueryParam("search") String search,
			@BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get the list of templatetags for the template of the default branch
	 * @see #getTags(String, Integer, Integer, TagSortAttribute, SortOrder, String, BranchParameterBean)
	 * @deprecated use {@link #listTags(String, FilterParameterBean, SortParameterBean, PagingParameterBean, EmbedParameterBean)} instead
	 */
	@Deprecated
	default TagListResponse getTags(String id, Integer skipCount, Integer maxItems, TagSortAttribute sortBy, SortOrder sortOrder, String search)
			throws Exception {
		return getTags(id, skipCount, maxItems, sortBy, sortOrder, search, null);
	}


	/**
	 * Get the list of template tags for this template
	 * @param id id of the template. The local or global id
	 * @param filter filter parameters. Possible filter fields are (id, globalId, constructId, name, enabled)
	 * @param sorting sorting parameters
	 * @param paging paging parameters
	 * @param embed optionally embed the referenced object (construct)
	 * @param branch optional branch (local ID, global ID or name). If set, the template is handled in the branch
	 * @return List of template tags
	 * @throws Exception in case of errors
	 */
	@GET
	@Path("/{id}/tag")
	TagList listTags(
			@PathParam("id") String id,
			@BeanParam FilterParameterBean filter,
			@BeanParam SortParameterBean sorting,
			@BeanParam PagingParameterBean paging,
			@BeanParam EmbedParameterBean embed,
			@BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get the list of template tags for the template of the default branch
	 * @see #listTags(String, FilterParameterBean, SortParameterBean, PagingParameterBean, EmbedParameterBean, BranchParameterBean)
	 */
	default TagList listTags(String id, FilterParameterBean filter, SortParameterBean sorting, PagingParameterBean paging, EmbedParameterBean embed)
			throws Exception {
		return listTags(id, filter, sorting, paging, embed, null);
	}

	/**
	 * Link the given template to the given folders.
	 * For linking templates to folders, the user must have the following permissions:
	 * <ul>
	 *   <li>edit the template (which includes viewing the template)</li>
	 *   <li>link templates to all target folders (which includes viewing folder and viewing templates in the folder)</li>
	 * </ul>
	 * If at least on of these permissions is not granted to the user, the method will fail.
	 * @param id id of the template
	 * @param request request containing the list of folders and other data
	 * @param branch optional branch (local ID, global ID or name). In a branch, only templates created in the branch can be linked or unlinked
	 *   (otherwise 400), the links become effective when the branch is merged
	 * @return generic response
	 * @throws Exception
	 */
	@POST
	@Path("/link/{id}")
	GenericResponse link(@PathParam("id") String id, LinkRequest request, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Link the given template of the default branch to the given folders
	 * @see #link(String, LinkRequest, BranchParameterBean)
	 */
	default GenericResponse link(String id, LinkRequest request) throws Exception {
		return link(id, request, null);
	}

	/**
	 * Link the given templates to the given folders.
	 * For linking templates to folders, the user must have the following permissions:
	 * <ul>
	 *   <li>edit the template (which includes viewing the template)</li>
	 *   <li>link templates to all target folders (which includes viewing folder and viewing templates in the folder)</li>
	 * </ul>
	 * If at least on of these permissions is not granted to the user, the method will fail.
	 * @param request request containing the list of folders and other data
	 * @param branch optional branch (local ID, global ID or name). In a branch, only templates created in the branch can be linked or unlinked
	 *   (otherwise 400), the links become effective when the branch is merged
	 * @return generic response
	 * @throws Exception
	 */
	@POST
	@Path("/link")
	GenericResponse link(MultiLinkRequest request, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Link the given templates of the default branch to the given folders
	 * @see #link(MultiLinkRequest, BranchParameterBean)
	 */
	default GenericResponse link(MultiLinkRequest request) throws Exception {
		return link(request, null);
	}

	/**
	 * Unlink the given template from the given folders.
	 * For unlinking templates from folders, the user must have the following permissions:
	 * <ul>
	 *   <li>edit the template (which includes viewing the template)</li>
	 *   <li>link templates to all target folders (which includes viewing folder and viewing templates in the folder)</li>
	 * </ul>
	 * If at least on of these permissions is not granted to the user, the method will fail.
	 * @param id id of the template
	 * @param request request containing the list of folders and other data
	 * @param branch optional branch (local ID, global ID or name). In a branch, only templates created in the branch can be linked or unlinked
	 *   (otherwise 400), the links become effective when the branch is merged
	 * @return generic response
	 * @throws Exception
	 */
	@POST
	@Path("/unlink/{id}")
	GenericResponse unlink(@PathParam("id") String id, LinkRequest request, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Unlink the given template of the default branch from the given folders
	 * @see #unlink(String, LinkRequest, BranchParameterBean)
	 */
	default GenericResponse unlink(String id, LinkRequest request) throws Exception {
		return unlink(id, request, null);
	}

	/**
	 * Unlink the given templates from the given folders.
	 * For unlinking templates from folders, the user must have the following permissions:
	 * <ul>
	 *   <li>edit the template (which includes viewing the template)</li>
	 *   <li>link templates to all target folders (which includes viewing folder and viewing templates in the folder)</li>
	 * </ul>
	 * If at least on of these permissions is not granted to the user, the method will fail.
	 * @param request request containing the list of folders and other data
	 * @param branch optional branch (local ID, global ID or name). In a branch, only templates created in the branch can be linked or unlinked
	 *   (otherwise 400), the links become effective when the branch is merged
	 * @return generic response
	 * @throws Exception
	 */
	@POST
	@Path("/unlink")
	GenericResponse unlink(MultiLinkRequest request, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Unlink the given templates of the default branch from the given folders
	 * @see #unlink(MultiLinkRequest, BranchParameterBean)
	 */
	default GenericResponse unlink(MultiLinkRequest request) throws Exception {
		return unlink(request, null);
	}

	/**
	 * Get the tag status for a template. The tag status will contain a list of all template tags, which are editable in pages together with the count of
	 * pages in sync, out of sync, incompatible or missing.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>name</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>name</code></li>
	 * </ul>
	 * @param id template ID
	 * @param sort sort parameters
	 * @param filter filter parameters
	 * @param paging paging parameters
	 * @return response
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/tagstatus")
	TagStatusResponse tagStatus(@PathParam("id") String id, @BeanParam SortParameterBean sort, @BeanParam FilterParameterBean filter,
			@BeanParam PagingParameterBean paging) throws Exception;

	/**
	 * Create a copy of the template
	 * @param id template id
	 * @param request copy request
	 * @return response containing the generated copy
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/copy")
	TemplateLoadResponse copy(@PathParam("id") String id, TemplateCopyRequest request) throws Exception;
}
