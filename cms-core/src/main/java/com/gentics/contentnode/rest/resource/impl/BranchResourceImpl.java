package com.gentics.contentnode.rest.resource.impl;

import static com.gentics.contentnode.rest.util.MiscUtils.permFunction;

import java.util.Set;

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

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.branch.ConstructBranchHandler;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.etc.ContentNodeHelper;
import com.gentics.contentnode.factory.C;
import com.gentics.contentnode.factory.Trx;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.PermHandler.ObjectPermission;
import com.gentics.contentnode.rest.filters.Authenticated;
import com.gentics.contentnode.rest.filters.RequiredPerm;
import com.gentics.contentnode.rest.model.BranchListResponse;
import com.gentics.contentnode.rest.model.BranchModel;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse;
import com.gentics.contentnode.rest.model.response.BranchResponse;
import com.gentics.contentnode.rest.model.response.ResponseInfo;
import com.gentics.contentnode.rest.resource.BranchResource;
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
 * Implementation of {@link BranchResource}
 */
@Produces({ MediaType.APPLICATION_JSON })
@Consumes({ MediaType.APPLICATION_JSON })
@Path("/branch")
@Authenticated
@RequiredPerm(type = PermHandler.TYPE_ADMIN, bit = PermHandler.PERM_VIEW)
@RequiredPerm(type = PermHandler.TYPE_CONADMIN, bit = PermHandler.PERM_VIEW)
@RequiredPerm(type = Branch.TYPE_BRANCHES, bit = PermHandler.PERM_VIEW)
public class BranchResourceImpl implements BranchResource {
	@Override
	@GET
	public BranchListResponse list(@BeanParam FilterParameterBean filter, @BeanParam SortParameterBean sorting,
			@BeanParam PagingParameterBean paging, @BeanParam PermsParameterBean perms) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			trx.success();
			Set<Integer> ids = DBUtils.select("SELECT id FROM " + C.Tables.BRANCH, DBUtils.IDS);
			return ListBuilder.from(trx.getTransaction().getObjects(Branch.class, ids), Branch.TRANSFORM2REST)
					.filter(o -> PermFilter.get(ObjectPermission.view).matches(o))
					.filter(ResolvableFilter.get(filter, "id", "globalId", "name", "description"))
					.perms(permFunction(perms, ObjectPermission.view, ObjectPermission.edit, ObjectPermission.delete))
					.sort(ResolvableComparator.get(sorting, "id", "globalId", "name", "description", "cdate", "edate"))
					.page(paging).to(new BranchListResponse());
		}
	}

	@Override
	@POST
	@RequiredPerm(type = Branch.TYPE_BRANCHES, bit = PermHandler.PERM_CONTENTREPOSITORY_CREATE)
	public BranchResponse create(BranchModel item) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = trx.getTransaction().createObject(Branch.class);
			Branch.REST2NODE.apply(item, branch);
			branch.save();
			trx.success();
			return new BranchResponse(Branch.TRANSFORM2REST.apply(trx.getTransaction().getObject(branch)), ResponseInfo.ok("Successfully created Branch"));
		}
	}

	@Override
	@GET
	@Path("/{id}")
	public BranchResponse get(@PathParam("id") String id) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = MiscUtils.load(Branch.class, id);
			trx.success();
			return new BranchResponse(Branch.TRANSFORM2REST.apply(branch), ResponseInfo.ok("Successfully loaded Branch"));
		}
	}

	@Override
	@PUT
	@Path("/{id}")
	public BranchResponse update(@PathParam("id") String id, BranchModel item) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = MiscUtils.load(Branch.class, id, ObjectPermission.edit);
			branch = trx.getTransaction().getObject(branch, true);
			Branch.REST2NODE.apply(item, branch);
			branch.save();
			branch = trx.getTransaction().getObject(branch);
			trx.success();
			return new BranchResponse(Branch.TRANSFORM2REST.apply(branch), ResponseInfo.ok("Successfully updated Branch"));
		}
	}

	@Override
	@DELETE
	@Path("/{id}")
	public Response delete(@PathParam("id") String id) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = MiscUtils.load(Branch.class, id, ObjectPermission.delete);
			branch = trx.getTransaction().getObject(branch, true);
			branch.delete();
			trx.success();
			return Response.noContent().build();
		}
	}

	@Override
	@POST
	@Path("/{id}/merge")
	public BranchMergeResponse merge(@PathParam("id") String id) throws NodeException {
		try (Trx trx = ContentNodeHelper.trx()) {
			Branch branch = MiscUtils.load(Branch.class, id, ObjectPermission.edit);
			ConstructBranchHandler.merge(branch);
			trx.success();
			return new BranchMergeResponse(null, ResponseInfo.ok(I18NHelper.get("branch.merge.success", branch.getName())));
		}
	}
}
