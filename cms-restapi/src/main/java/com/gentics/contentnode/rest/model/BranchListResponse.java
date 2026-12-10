package com.gentics.contentnode.rest.model;

import java.util.List;

import jakarta.xml.bind.annotation.XmlRootElement;

import com.gentics.contentnode.rest.model.response.AbstractListResponse;

/**
 * Response containing a list of branches
 */
@XmlRootElement
public class BranchListResponse extends AbstractListResponse<BranchModel> {
	/**
	 * Serial Version UID
	 */
	private static final long serialVersionUID = 3021875520149372412L;

	/**
	 * Branches in the list
	 * @return list of branches
	 */
	@Override
	public List<BranchModel> getItems() {
		return super.getItems();
	}

	/**
	 * Set the branches
	 * @param items list of branches
	 */
	@Override
	public void setItems(List<BranchModel> items) {
		super.setItems(items);
	}
}
