package com.gentics.contentnode.rest.resource.parameter;

import jakarta.ws.rs.QueryParam;

/**
 * Parameter bean for selecting a branch
 */
public class BranchParameterBean {
	/**
	 * Local ID, global ID or name of the branch. If not set, the default branch is used.
	 * IDs take precedence over names: a branch with a name like the ID of another branch can only be selected by its ID.
	 */
	@QueryParam("branch")
	public String branch;

	/**
	 * Set the branch (local ID, global ID or name)
	 * @param branch branch ID or name
	 * @return fluent API
	 */
	public BranchParameterBean setBranch(String branch) {
		this.branch = branch;
		return this;
	}
}
