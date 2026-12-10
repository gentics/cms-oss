package com.gentics.contentnode.rest.model.response;

import jakarta.xml.bind.annotation.XmlRootElement;

import com.gentics.contentnode.rest.model.BranchModel;

/**
 * Response containing a branch
 */
@XmlRootElement
public class BranchResponse extends GenericResponse {
	/**
	 * Serial Version UID
	 */
	private static final long serialVersionUID = -1562377001438915248L;

	private BranchModel branch;

	/**
	 * Create empty instance
	 */
	public BranchResponse() {
	}

	/**
	 * Create instance with message and response info
	 * @param message message
	 * @param responseInfo response info
	 */
	public BranchResponse(Message message, ResponseInfo responseInfo) {
		super(message, responseInfo);
	}

	/**
	 * Create instance with response info and branch
	 * @param branch branch
	 * @param responseInfo response info
	 */
	public BranchResponse(BranchModel branch, ResponseInfo responseInfo) {
		super(null, responseInfo);
		setBranch(branch);
	}

	/**
	 * Branch
	 * @return the branch
	 */
	public BranchModel getBranch() {
		return branch;
	}

	/**
	 * Set the branch
	 * @param branch branch
	 */
	public void setBranch(BranchModel branch) {
		this.branch = branch;
	}
}
