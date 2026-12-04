package com.gentics.contentnode.rest.resource;

import java.io.InputStream;

import jakarta.ws.rs.BeanParam;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.HeaderParam;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

import com.gentics.contentnode.rest.model.PortalImplementationFileListResponse;
import com.gentics.contentnode.rest.model.PortalImplementationFileModel;
import com.gentics.contentnode.rest.model.PortalImplementationFolderModel;
import com.gentics.contentnode.rest.model.PortalImplementationListResponse;
import com.gentics.contentnode.rest.model.PortalImplementationModel;
import com.gentics.contentnode.rest.model.response.NodeList;
import com.gentics.contentnode.rest.model.response.PortalImplementationFileResponse;
import com.gentics.contentnode.rest.model.response.PortalImplementationFolderResponse;
import com.gentics.contentnode.rest.model.response.PortalImplementationResponse;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;
import com.gentics.contentnode.rest.resource.parameter.FilterParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PagingParameterBean;
import com.gentics.contentnode.rest.resource.parameter.PermsParameterBean;
import com.gentics.contentnode.rest.resource.parameter.SortParameterBean;
import com.webcohesion.enunciate.metadata.rs.ResponseCode;
import com.webcohesion.enunciate.metadata.rs.StatusCodes;

/**
 * Resource for handling Portal Implementations and their contents.<br>
 * The contents of a Portal Implementation are files, which are identified by their path (including the filename) relative to the root folder
 * of the Portal Implementation. Folders are separated by <code>/</code>. Folders are not stored separately, they exist as long as they contain
 * at least one file.<br>
 * Reading the contents requires the permission to view the Portal Implementation, changing the contents requires the permission to edit it.<br>
 * All endpoints accept the optional query parameter <code>branch</code> (local ID, global ID or name of a branch). If set, the Portal Implementation is handled in the branch:
 * the first modification copies the Portal Implementation (including all files) into the branch. Node assignments are not branched.
 */
@Produces({ MediaType.APPLICATION_JSON })
@Consumes({ MediaType.APPLICATION_JSON })
@Path("/portalimplementations")
@StatusCodes({
	@ResponseCode(code = 401, condition = "No valid sid and session secret cookie were provided."),
	@ResponseCode(code = 403, condition = "User has insufficient permissions.")
})
public interface PortalImplementationResource {
	/**
	 * List available Portal Implementations.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>keyword</code></li>
	 * <li><code>name</code></li>
	 * <li><code>description</code></li>
	 * <li><code>type</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>keyword</code></li>
	 * <li><code>name</code></li>
	 * <li><code>description</code></li>
	 * <li><code>type</code></li>
	 * <li><code>cdate</code></li>
	 * <li><code>edate</code></li>
	 * </ul>
	 * @param filter filter parameters
	 * @param sorting sorting parameters
	 * @param paging paging parameters
	 * @param perms permissions parameters
	 * @param branch optional branch (local ID, global ID or name). If set, the Portal Implementation is handled in the branch
	 * @return List of Portal Implementations
	 * @throws Exception
	 */
	@GET
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Portal Implementation list is returned.")
	})
	PortalImplementationListResponse list(@BeanParam FilterParameterBean filter, @BeanParam SortParameterBean sorting,
			@BeanParam PagingParameterBean paging, @BeanParam PermsParameterBean perms, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * List the Portal Implementations of the default branch.
	 * @see #list(FilterParameterBean, SortParameterBean, PagingParameterBean, PermsParameterBean, BranchParameterBean)
	 */
	default PortalImplementationListResponse list(FilterParameterBean filter, SortParameterBean sorting, PagingParameterBean paging, PermsParameterBean perms) throws Exception {
		return list(filter, sorting, paging, perms, null);
	}

	/**
	 * Create a new Portal Implementation.<br>
	 * The attributes <code>keyword</code>, <code>name</code> and <code>type</code> are mandatory. <code>keyword</code> and <code>name</code> must be unique.
	 * The <code>globalId</code> is optional and will be generated, if not provided.
	 * @param item Portal Implementation to create
	 * @param branch optional branch (local ID, global ID or name). If set, the Portal Implementation is handled in the branch
	 * @return created Portal Implementation
	 * @throws Exception
	 */
	@POST
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Portal Implementation was created."),
		@ResponseCode(code = 400, condition = "A mandatory attribute is missing."),
		@ResponseCode(code = 409, condition = "The keyword, name or globalId is already used by another Portal Implementation.")
	})
	PortalImplementationResponse add(PortalImplementationModel item, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Create a Portal Implementation in the default branch.
	 * @see #add(PortalImplementationModel, BranchParameterBean)
	 */
	default PortalImplementationResponse add(PortalImplementationModel item) throws Exception {
		return add(item, null);
	}

	/**
	 * Get the Portal Implementation with given id
	 * @param id internal or external Portal Implementation ID
	 * @param branch optional branch (local ID, global ID or name). If set, the Portal Implementation is handled in the branch
	 * @return Response containing the Portal Implementation
	 * @throws Exception
	 */
	@GET
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Portal Implementation {id} exists."),
		@ResponseCode(code = 404, condition = "Portal Implementation {id} does not exist.")
	})
	PortalImplementationResponse get(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get the Portal Implementation in the default branch.
	 * @see #get(String, BranchParameterBean)
	 */
	default PortalImplementationResponse get(String id) throws Exception {
		return get(id, null);
	}

	/**
	 * Update Portal Implementation with given id. Only attributes, which are set in the request, will be changed.
	 * @param id internal or external Portal Implementation ID
	 * @param item updated Portal Implementation
	 * @param branch optional branch (local ID, global ID or name). If set, the Portal Implementation is handled in the branch
	 * @return updated Portal Implementation
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Portal Implementation {id} was updated."),
		@ResponseCode(code = 404, condition = "Portal Implementation {id} does not exist."),
		@ResponseCode(code = 409, condition = "The keyword or name is already used by another Portal Implementation.")
	})
	PortalImplementationResponse update(@PathParam("id") String id, PortalImplementationModel item, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Update the Portal Implementation in the default branch.
	 * @see #update(String, PortalImplementationModel, BranchParameterBean)
	 */
	default PortalImplementationResponse update(String id, PortalImplementationModel item) throws Exception {
		return update(id, item, null);
	}

	/**
	 * Delete the Portal Implementation with given id
	 * @param id internal or external Portal Implementation ID
	 * @param branch optional branch (local ID, global ID or name). If set, the Portal Implementation is handled in the branch
	 * @return response
	 * @throws Exception
	 */
	@DELETE
	@Path("/{id}")
	@StatusCodes({
		@ResponseCode(code = 204, condition = "Portal Implementation {id} was deleted."),
		@ResponseCode(code = 404, condition = "Portal Implementation {id} does not exist.")
	})
	Response delete(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Delete the Portal Implementation in the default branch.
	 * @see #delete(String, BranchParameterBean)
	 */
	default Response delete(String id) throws Exception {
		return delete(id, null);
	}

	/**
	 * Get the nodes, the Portal Implementation is assigned to. Only nodes, the user is allowed to view, are returned.
	 * The assignment is changed via the endpoints <code>/node/{nodeId}/portalimplementations/{id}</code>.
	 * @param id internal or external Portal Implementation ID
	 * @param branch optional branch (local ID, global ID or name). If set, the Portal Implementation is handled in the branch
	 * @return list of nodes
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/nodes")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "The list of nodes, Portal Implementation {id} is assigned to, is returned."),
		@ResponseCode(code = 404, condition = "Portal Implementation {id} does not exist.")
	})
	NodeList getNodes(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get the nodes of the Portal Implementation in the default branch.
	 * @see #getNodes(String, BranchParameterBean)
	 */
	default NodeList getNodes(String id) throws Exception {
		return getNodes(id, null);
	}
	/**
	 * Get the contents of a folder of the Portal Implementation: the names of the direct subfolders and the files directly contained in the folder.
	 * @param id internal or external Portal Implementation ID
	 * @param path path of the folder (omit for the root folder)
	 * @param branch optional branch (local ID, global ID or name). If set, the Portal Implementation is handled in the branch
	 * @return folder
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/folders{path: (/.*)?}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Folder is returned."),
		@ResponseCode(code = 404, condition = "Portal Implementation {id} or the folder does not exist.")
	})
	PortalImplementationFolderResponse getFolder(@PathParam("id") String id, @PathParam("path") String path, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get a folder of the Portal Implementation in the default branch.
	 * @see #getFolder(String, String, BranchParameterBean)
	 */
	default PortalImplementationFolderResponse getFolder(String id, String path) throws Exception {
		return getFolder(id, path, null);
	}

	/**
	 * Move (rename) a folder of the Portal Implementation. All files contained in the folder (and its subfolders) will be moved.
	 * @param id internal or external Portal Implementation ID
	 * @param path path of the folder
	 * @param folder folder containing the new <code>path</code>
	 * @param branch optional branch (local ID, global ID or name). If set, the Portal Implementation is handled in the branch
	 * @return moved folder
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}/folders/{path: .+}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Folder was moved."),
		@ResponseCode(code = 400, condition = "The new path is invalid."),
		@ResponseCode(code = 404, condition = "Portal Implementation {id} or the folder does not exist."),
		@ResponseCode(code = 409, condition = "Moving the folder would conflict with existing files.")
	})
	PortalImplementationFolderResponse moveFolder(@PathParam("id") String id, @PathParam("path") String path, PortalImplementationFolderModel folder,
			@BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Move a folder of the Portal Implementation in the default branch.
	 * @see #moveFolder(String, String, PortalImplementationFolderModel, BranchParameterBean)
	 */
	default PortalImplementationFolderResponse moveFolder(String id, String path, PortalImplementationFolderModel folder) throws Exception {
		return moveFolder(id, path, folder, null);
	}

	/**
	 * Delete a folder of the Portal Implementation, including all files contained in the folder (and its subfolders)
	 * @param id internal or external Portal Implementation ID
	 * @param path path of the folder
	 * @param branch optional branch (local ID, global ID or name). If set, the Portal Implementation is handled in the branch
	 * @return response
	 * @throws Exception
	 */
	@DELETE
	@Path("/{id}/folders/{path: .+}")
	@StatusCodes({
		@ResponseCode(code = 204, condition = "Folder was deleted."),
		@ResponseCode(code = 404, condition = "Portal Implementation {id} or the folder does not exist.")
	})
	Response deleteFolder(@PathParam("id") String id, @PathParam("path") String path, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Delete a folder of the Portal Implementation in the default branch.
	 * @see #deleteFolder(String, String, BranchParameterBean)
	 */
	default Response deleteFolder(String id, String path) throws Exception {
		return deleteFolder(id, path, null);
	}

	/**
	 * List all files of the Portal Implementation.<br>
	 * The result can be filtered by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>path</code></li>
	 * <li><code>name</code></li>
	 * <li><code>folder</code></li>
	 * <li><code>mimetype</code></li>
	 * </ul>
	 * and sorted by
	 * <ul>
	 * <li><code>id</code></li>
	 * <li><code>globalId</code></li>
	 * <li><code>path</code></li>
	 * <li><code>name</code></li>
	 * <li><code>folder</code></li>
	 * <li><code>mimetype</code></li>
	 * <li><code>filesize</code></li>
	 * <li><code>cdate</code></li>
	 * <li><code>edate</code></li>
	 * </ul>
	 * @param id internal or external Portal Implementation ID
	 * @param filter filter parameters
	 * @param sorting sorting parameters
	 * @param paging paging parameters
	 * @param branch optional branch (local ID, global ID or name). If set, the Portal Implementation is handled in the branch
	 * @return list of files
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/files")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "File list is returned."),
		@ResponseCode(code = 404, condition = "Portal Implementation {id} does not exist.")
	})
	PortalImplementationFileListResponse listFiles(@PathParam("id") String id, @BeanParam FilterParameterBean filter, @BeanParam SortParameterBean sorting,
			@BeanParam PagingParameterBean paging, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * List the files of the Portal Implementation in the default branch.
	 * @see #listFiles(String, FilterParameterBean, SortParameterBean, PagingParameterBean, BranchParameterBean)
	 */
	default PortalImplementationFileListResponse listFiles(String id, FilterParameterBean filter, SortParameterBean sorting, PagingParameterBean paging) throws Exception {
		return listFiles(id, filter, sorting, paging, null);
	}

	/**
	 * Get the meta information of a file of the Portal Implementation
	 * @param id internal or external Portal Implementation ID
	 * @param path path of the file
	 * @param branch optional branch (local ID, global ID or name). If set, the Portal Implementation is handled in the branch
	 * @return file
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/files/{path: .+}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "File is returned."),
		@ResponseCode(code = 404, condition = "Portal Implementation {id} or the file does not exist.")
	})
	PortalImplementationFileResponse getFile(@PathParam("id") String id, @PathParam("path") String path, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get a file of the Portal Implementation in the default branch.
	 * @see #getFile(String, String, BranchParameterBean)
	 */
	default PortalImplementationFileResponse getFile(String id, String path) throws Exception {
		return getFile(id, path, null);
	}

	/**
	 * Change the meta information of a file of the Portal Implementation. Only the attributes <code>path</code> (to move or rename the file)
	 * and <code>mimetype</code> can be changed, other attributes are ignored. Attributes, which are not set, are not changed.
	 * @param id internal or external Portal Implementation ID
	 * @param path path of the file
	 * @param file file containing the changed attributes
	 * @param branch optional branch (local ID, global ID or name). If set, the Portal Implementation is handled in the branch
	 * @return updated file
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}/files/{path: .+}")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "File was updated."),
		@ResponseCode(code = 400, condition = "The new path is invalid."),
		@ResponseCode(code = 404, condition = "Portal Implementation {id} or the file does not exist."),
		@ResponseCode(code = 409, condition = "The new path conflicts with existing files or folders.")
	})
	PortalImplementationFileResponse updateFile(@PathParam("id") String id, @PathParam("path") String path, PortalImplementationFileModel file,
			@BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Update a file of the Portal Implementation in the default branch.
	 * @see #updateFile(String, String, PortalImplementationFileModel, BranchParameterBean)
	 */
	default PortalImplementationFileResponse updateFile(String id, String path, PortalImplementationFileModel file) throws Exception {
		return updateFile(id, path, file, null);
	}

	/**
	 * Delete a file of the Portal Implementation
	 * @param id internal or external Portal Implementation ID
	 * @param path path of the file
	 * @param branch optional branch (local ID, global ID or name). If set, the Portal Implementation is handled in the branch
	 * @return response
	 * @throws Exception
	 */
	@DELETE
	@Path("/{id}/files/{path: .+}")
	@StatusCodes({
		@ResponseCode(code = 204, condition = "File was deleted."),
		@ResponseCode(code = 404, condition = "Portal Implementation {id} or the file does not exist.")
	})
	Response deleteFile(@PathParam("id") String id, @PathParam("path") String path, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Delete a file of the Portal Implementation in the default branch.
	 * @see #deleteFile(String, String, BranchParameterBean)
	 */
	default Response deleteFile(String id, String path) throws Exception {
		return deleteFile(id, path, null);
	}

	/**
	 * Get the contents of a file of the Portal Implementation. The response has the mimetype of the file as content type.
	 * @param id internal or external Portal Implementation ID
	 * @param path path of the file
	 * @param branch optional branch (local ID, global ID or name). If set, the Portal Implementation is handled in the branch
	 * @return response containing the file contents
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/content/{path: .+}")
	@Produces(MediaType.WILDCARD)
	@StatusCodes({
		@ResponseCode(code = 200, condition = "File contents are returned."),
		@ResponseCode(code = 404, condition = "Portal Implementation {id} or the file does not exist.")
	})
	Response getContent(@PathParam("id") String id, @PathParam("path") String path, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Get the contents of a file of the Portal Implementation in the default branch.
	 * @see #getContent(String, String, BranchParameterBean)
	 */
	default Response getContent(String id, String path) throws Exception {
		return getContent(id, path, null);
	}

	/**
	 * Create or replace a file of the Portal Implementation with the request body as contents. The content type of the request is used as mimetype of the file.
	 * If no content type is given (or <code>application/octet-stream</code>), the mimetype is determined from the filename and the contents.
	 * Missing folders are created implicitly.
	 * @param id internal or external Portal Implementation ID
	 * @param path path of the file
	 * @param contentType content type of the request
	 * @param branch optional branch (local ID, global ID or name). If set, the Portal Implementation is handled in the branch
	 * @param content file contents
	 * @return created or updated file
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}/content/{path: .+}")
	@Consumes(MediaType.WILDCARD)
	@StatusCodes({
		@ResponseCode(code = 200, condition = "File was created or replaced."),
		@ResponseCode(code = 400, condition = "The path is invalid."),
		@ResponseCode(code = 404, condition = "Portal Implementation {id} does not exist."),
		@ResponseCode(code = 409, condition = "The path conflicts with existing files or folders.")
	})
	PortalImplementationFileResponse putContent(@PathParam("id") String id, @PathParam("path") String path,
			@HeaderParam(HttpHeaders.CONTENT_TYPE) String contentType, @BeanParam BranchParameterBean branch, InputStream content) throws Exception;

	/**
	 * Create or replace a file of the Portal Implementation in the default branch.
	 * @see #putContent(String, String, String, BranchParameterBean, InputStream)
	 */
	default PortalImplementationFileResponse putContent(String id, String path, String contentType, InputStream content) throws Exception {
		return putContent(id, path, contentType, null, content);
	}

	/**
	 * Reset a Portal Implementation in a branch to its state in the default branch. Modifications and the deletion of a Portal Implementation of the default branch
	 * are discarded. A Portal Implementation created in the branch is deleted. Resetting a Portal Implementation, which was not modified in the branch,
	 * does not change anything.<br>
	 * Resetting requires the permission to edit the branch and the permission to view the Portal Implementation of the default branch
	 * (or to delete the Portal Implementation created in the branch).
	 * @param id ID of the Portal Implementation in the default branch (also if it was deleted there, like reported in the merge conflict) or in the branch
	 * @param branch branch (mandatory)
	 * @return empty response
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/reset")
	@StatusCodes({
		@ResponseCode(code = 204, condition = "Portal Implementation {id} was reset."),
		@ResponseCode(code = 400, condition = "No branch was given."),
		@ResponseCode(code = 404, condition = "Portal Implementation {id} or the branch does not exist.")
	})
	Response reset(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;

	/**
	 * Keep the modified Portal Implementation in a branch, so that merging the branch does not report a conflict for it. This resolves merge conflicts of the reasons
	 * "modified" and "deleted" in favour of the branch:
	 * <ul>
	 * <li>When the Portal Implementation was modified in the default branch after it was copied into the branch, the current state in the default branch becomes the
	 * new base of the copy. Merging will overwrite the modifications made in the default branch. Files added in the default branch are added to the copy.</li>
	 * <li>When the Portal Implementation was deleted in the default branch after it was copied into the branch, the copy becomes a Portal Implementation created
	 * in the branch. Merging will create it in the default branch with the ID of the copy.</li>
	 * </ul>
	 * Keeping requires the permission to edit the branch and the permission to edit the Portal Implementation of the default branch (if it still exists).
	 * @param id ID of the Portal Implementation in the default branch (also if it was deleted there, like reported in the merge conflict) or of the copy in the branch
	 * @param branch branch (mandatory)
	 * @return response containing the Portal Implementation in the branch
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/keep")
	@StatusCodes({
		@ResponseCode(code = 200, condition = "Portal Implementation {id} was kept."),
		@ResponseCode(code = 400, condition = "No branch was given, or Portal Implementation {id} was not modified or was deleted in the branch."),
		@ResponseCode(code = 404, condition = "Portal Implementation {id} or the branch does not exist.")
	})
	PortalImplementationResponse keep(@PathParam("id") String id, @BeanParam BranchParameterBean branch) throws Exception;
}
