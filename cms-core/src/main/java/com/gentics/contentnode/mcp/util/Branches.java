package com.gentics.contentnode.mcp.util;

import static com.gentics.contentnode.mcp.McpArgs.intArg;
import static com.gentics.contentnode.mcp.McpSchemas.schema;

import java.util.Map;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.branch.BranchTrx;
import com.gentics.contentnode.branch.BranchView;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.perm.PermHandler.ObjectPermission;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;

/**
 * The optional argument {@value #ARG_BRANCH} of the branch-aware tools: the local ID of the CMS branch to work in (the REST query
 * parameter {@code branch}). Without it, the tools work in the default branch, as before.
 */
public final class Branches {
	/**
	 * Name of the argument
	 */
	public static final String ARG_BRANCH = "branch";

	/**
	 * Private constructor
	 */
	private Branches() {
	}

	/**
	 * Schema of the argument
	 * @return schema
	 */
	public static Map<String, Object> schemaProperty() {
		return schema("integer", "The CMS branch (its local ID) to work in. Without it the default branch.", "minimum", 1);
	}

	/**
	 * Get the branch argument
	 * @param arguments tool arguments
	 * @return branch ID or null
	 */
	public static Integer id(Map<String, Object> arguments) {
		return intArg(arguments, ARG_BRANCH, 1, Integer.MAX_VALUE);
	}

	/**
	 * Get the REST parameter bean for the branch argument
	 * @param arguments tool arguments
	 * @return parameter bean, selecting no branch if the argument is not set
	 */
	public static BranchParameterBean param(Map<String, Object> arguments) {
		Integer id = id(arguments);
		return new BranchParameterBean().setBranch(id != null ? Integer.toString(id) : null);
	}

	/**
	 * Load the branch of the argument and check the given permission on it, like the REST resources do
	 * @param arguments tool arguments
	 * @param perm permission (view for reading, update for modifying)
	 * @return branch or null, if the argument is not set
	 * @throws NodeException if the branch does not exist or the permission is not granted
	 */
	public static Branch load(Map<String, Object> arguments, ObjectPermission perm) throws NodeException {
		return BranchView.getBranch(param(arguments), perm);
	}

	/**
	 * Set the branch into the current transaction, so that objects the tool loads itself are the branch's variants
	 * @param branch branch, may be null
	 * @return auto closeable, which restores the previous state
	 * @throws NodeException
	 */
	public static BranchTrx trx(Branch branch) throws NodeException {
		return new BranchTrx(branch);
	}
}
