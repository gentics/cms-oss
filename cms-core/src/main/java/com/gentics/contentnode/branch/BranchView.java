package com.gentics.contentnode.branch;

import java.util.List;

import jakarta.ws.rs.core.Response.Status;

import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.tuple.Pair;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.exception.RestMappedException;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.perm.PermHandler.ObjectPermission;
import com.gentics.contentnode.rest.model.response.Message;
import com.gentics.contentnode.rest.model.response.ResponseCode;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;
import com.gentics.contentnode.rest.util.MiscUtils;

/**
 * Helpers for working in branches, which are common to all object types that can be modified in branches.
 * The tables of such object types have the columns <code>branch_id</code>, <code>branch_origin_id</code> and <code>branch_deleted</code>.
 */
public final class BranchView {
	/**
	 * Private constructor
	 */
	private BranchView() {
	}

	/**
	 * Get the branch selected with the given parameter bean and check the given permission on it.
	 * The branch is identified by local ID, global ID or name (in this order, like in PackageResourceImpl.getContentRepository()).
	 * @param branchParam parameter bean (may be null)
	 * @param perm permission to check
	 * @return branch or null, if no branch was selected
	 * @throws NodeException if the branch does not exist or the permission is not granted
	 */
	public static Branch getBranch(BranchParameterBean branchParam, ObjectPermission perm) throws NodeException {
		if (branchParam == null || StringUtils.isBlank(branchParam.branch)) {
			return null;
		}
		String idOrName = branchParam.branch;
		if (TransactionManager.getCurrentTransaction().getObject(Branch.class, idOrName) == null) {
			String name = idOrName;
			int idByName = DBUtils.select("SELECT id FROM branch WHERE name = ?", ps -> ps.setString(1, name), DBUtils.firstInt("id"));
			if (idByName > 0) {
				idOrName = Integer.toString(idByName);
			}
		}
		// if neither found by ID nor by name, this throws the "not found" error with the given value
		return MiscUtils.load(Branch.class, idOrName, perm);
	}

	/**
	 * Get the IDs of all objects in the given table, which are visible in the given branch: the objects of the branch (unless marked as deleted)
	 * and the objects of the default branch, which are not overridden in the branch. Without branch, the objects of the default branch are returned.
	 * @param table table name
	 * @param branch branch (may be null for the default branch)
	 * @return list of IDs
	 * @throws NodeException
	 */
	public static List<Integer> getVisibleIds(String table, Branch branch) throws NodeException {
		if (branch == null) {
			return DBUtils.select("SELECT id FROM " + table + " WHERE branch_id = 0", DBUtils.IDLIST);
		}
		return DBUtils.select("SELECT id FROM " + table + " WHERE (branch_id = ? AND branch_deleted = 0) OR (branch_id = 0 AND id NOT IN (SELECT branch_origin_id FROM "
				+ table + " WHERE branch_id = ?))", ps -> {
					ps.setInt(1, branch.getId());
					ps.setInt(2, branch.getId());
				}, DBUtils.IDLIST);
	}

	/**
	 * Get the SQL restriction (and its parameters) for the given table of a branchable object type, which selects all objects that are visible in the given branch,
	 * excluding the object with the given ID and its original. This is used to make attributes (like names or keywords) unique within the view of a branch.
	 * @param table table name
	 * @param branchId branch ID (0 for the default branch)
	 * @param ownId ID of the object, which shall be excluded (-1 for new objects)
	 * @param originId ID of the original object, which shall also be excluded (0 if none)
	 * @return pair of SQL restriction (without "WHERE") and parameters
	 */
	public static Pair<String, Object[]> getRestriction(String table, int branchId, int ownId, int originId) {
		if (branchId <= 0) {
			return Pair.of("id != ? AND branch_id = 0", new Object[] { ownId });
		} else {
			return Pair.of(
					"id != ? AND id != ? AND ((branch_id = ? AND branch_deleted = 0) OR (branch_id = 0 AND id NOT IN (SELECT branch_origin_id FROM " + table
							+ " WHERE branch_id = ?)))",
					new Object[] { ownId, originId, branchId, branchId });
		}
	}

	/**
	 * Create an exception for responding with 400 Bad Request
	 * @param key i18n key
	 * @param params i18n parameters
	 * @return exception
	 */
	public static RestMappedException badRequest(String key, String... params) {
		return new RestMappedException(I18NHelper.get(key, params)).setMessageType(Message.Type.CRITICAL).setResponseCode(ResponseCode.INVALIDDATA)
				.setStatus(Status.BAD_REQUEST);
	}
}
