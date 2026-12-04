package com.gentics.contentnode.rest.resource;

import java.io.InputStream;

import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.HEAD;
import jakarta.ws.rs.OPTIONS;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

import com.webcohesion.enunciate.metadata.rs.ResponseCode;
import com.webcohesion.enunciate.metadata.rs.StatusCodes;

/**
 * Resource for proxying requests to the preview target of a Node.
 * If the request contains the cookie "gcms_portal_preview_branch" (set when the preview of a page was rendered by the portal in a branch),
 * the global ID of the branch is added to the proxied request as query parameter "cmsBranch". This requires the permission to view the branch.
 * A query parameter "cmsBranch" contained in the request is never proxied.
 */
@Produces({ MediaType.APPLICATION_JSON })
@Consumes({ MediaType.APPLICATION_JSON })
@Path("/node")
@StatusCodes({
	@ResponseCode(code = 401, condition = "No valid sid and session secret cookie were provided."),
	@ResponseCode(code = 403, condition = "User has insufficient permissions (on the node or on the branch of the preview)."),
	@ResponseCode(code = 404, condition = "Node with given ID (or the branch of the preview) does not exist."),
	@ResponseCode(code = 409, condition = "Node with given ID has no valid preview URL configured."),
	@ResponseCode(code = 502, condition = "Accessing the preview target is not possible.")
})
public interface NodePreviewProxyResource {
	/**
	 * DELETE request without extra path
	 * @param id node id
	 * @return response
	 * @throws Exception
	 */
	@DELETE
	@Path("/{id}/preview/proxy")
	Response deleteNoPath(@PathParam("id") String id) throws Exception;

	/**
	 * GET request without extra path
	 * @param id node id
	 * @return response
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/preview/proxy")
	Response getNoPath(@PathParam("id") String id) throws Exception;

	/**
	 * HEAD request without extra path
	 * @param id node id
	 * @return response
	 * @throws Exception
	 */
	@HEAD
	@Path("/{id}/preview/proxy")
	Response headNoPath(@PathParam("id") String id) throws Exception;

	/**
	 * OPTIONS request without extra path
	 * @param id node id
	 * @return response
	 * @throws Exception
	 */
	@OPTIONS
	@Path("/{id}/preview/proxy")
	Response optionsNoPath(@PathParam("id") String id) throws Exception;

	/**
	 * POST request without extra path
	 * @param id node id
	 * @param requestBody request body as InputStream
	 * @return response
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/preview/proxy")
	Response postNoPath(@PathParam("id") String id, InputStream requestBody) throws Exception;

	/**
	 * PUT request without extra path
	 * @param id node id
	 * @param requestBody request body as InputStream
	 * @return response
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}/preview/proxy")
	Response putNoPath(@PathParam("id") String id, InputStream requestBody) throws Exception;

	/**
	 * DELETE request
	 * @param id node id
	 * @param path request path
	 * @return response
	 * @throws Exception
	 */
	@DELETE
	@Path("/{id}/preview/proxy/{path: .*}")
	Response delete(@PathParam("id") String id, @PathParam("path") String path) throws Exception;

	/**
	 * GET request
	 * @param id node id
	 * @param path request path
	 * @return response
	 * @throws Exception
	 */
	@GET
	@Path("/{id}/preview/proxy/{path: .*}")
	Response get(@PathParam("id") String id, @PathParam("path") String path) throws Exception;

	/**
	 * HEAD request
	 * @param id node id
	 * @param path request path
	 * @return response
	 * @throws Exception
	 */
	@HEAD
	@Path("/{id}/preview/proxy/{path: .*}")
	Response head(@PathParam("id") String id, @PathParam("path") String path) throws Exception;

	/**
	 * OPTIONS request
	 * @param id node id
	 * @param path request path
	 * @return response
	 * @throws Exception
	 */
	@OPTIONS
	@Path("/{id}/preview/proxy/{path: .*}")
	Response options(@PathParam("id") String id, @PathParam("path") String path) throws Exception;

	/**
	 * POST request
	 * @param id node id
	 * @param path request path
	 * @param requestBody request body as InputStream
	 * @return response
	 * @throws Exception
	 */
	@POST
	@Path("/{id}/preview/proxy/{path: .*}")
	Response post(@PathParam("id") String id, @PathParam("path") String path, InputStream requestBody) throws Exception;

	/**
	 * PUT request
	 * @param id node id
	 * @param path request path
	 * @param requestBody request body as InputStream
	 * @return response
	 * @throws Exception
	 */
	@PUT
	@Path("/{id}/preview/proxy/{path: .*}")
	Response put(@PathParam("id") String id, @PathParam("path") String path, InputStream requestBody) throws Exception;
}
