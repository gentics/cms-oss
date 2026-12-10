package com.gentics.contentnode.object;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.api.lib.exception.ReadOnlyException;
import com.gentics.api.lib.resolving.Resolvable;
import com.gentics.contentnode.etc.BiFunction;
import com.gentics.contentnode.etc.ContentNodeDate;
import com.gentics.contentnode.etc.Function;
import com.gentics.contentnode.factory.FieldGetter;
import com.gentics.contentnode.factory.FieldSetter;
import com.gentics.contentnode.factory.ObjectReadOnlyException;
import com.gentics.contentnode.factory.TType;
import com.gentics.contentnode.rest.model.BranchModel;
import com.gentics.contentnode.rest.util.ModelBuilder;

/**
 * Interface for Branch NodeObjects.
 * A branch is based on the default branch and contains modifications of objects, which are not visible in the default branch until the branch is merged.
 */
@TType(Branch.TYPE_BRANCH)
public interface Branch extends NamedNodeObject, Resolvable {
	/**
	 * TType of the branches admin (used for permissions). Value: {@value}
	 */
	public static final int TYPE_BRANCHES = 10600;

	/**
	 * TType of a single branch. Value: {@value}
	 */
	public static final int TYPE_BRANCH = 10601;

	/**
	 * Maximum length of the name
	 */
	public static final int MAX_LENGTH = 255;

	/**
	 * Transform the node object into its rest model
	 */
	public final static Function<Branch, BranchModel> TRANSFORM2REST = branch -> {
		BranchModel model = new BranchModel()
				.setId(branch.getId())
				.setName(branch.getName())
				.setDescription(branch.getDescription())
				.setCreator(ModelBuilder.getUser(branch.getCreator()))
				.setCdate(branch.getCDate().getIntTimestamp())
				.setEditor(ModelBuilder.getUser(branch.getEditor()))
				.setEdate(branch.getEDate().getIntTimestamp());
		if (branch.getGlobalId() != null) {
			model.setGlobalId(branch.getGlobalId().toString());
		}
		return model;
	};

	/**
	 * Transfer the attributes set in the rest model into the given node object. Attributes, which are not set (null) in the rest model are not changed.
	 */
	public final static BiFunction<BranchModel, Branch, Branch> REST2NODE = (restModel, branch) -> {
		if (restModel.getName() != null) {
			branch.setName(restModel.getName());
		}
		if (restModel.getDescription() != null) {
			branch.setDescription(restModel.getDescription());
		}
		return branch;
	};

	@Override
	default Integer getTType() {
		return TYPE_BRANCH;
	}

	/**
	 * Get the name
	 * @return name
	 */
	@Override
	@FieldGetter("name")
	String getName();

	/**
	 * Set the name
	 * @param name name
	 * @throws ReadOnlyException
	 */
	@FieldSetter("name")
	default void setName(String name) throws ReadOnlyException {
		throw new ObjectReadOnlyException(this);
	}

	/**
	 * Get the description
	 * @return description
	 */
	@FieldGetter("description")
	String getDescription();

	/**
	 * Set the description
	 * @param description description
	 * @throws ReadOnlyException
	 */
	@FieldSetter("description")
	default void setDescription(String description) throws ReadOnlyException {
		throw new ObjectReadOnlyException(this);
	}

	/**
	 * Get the creation date
	 * @return creation date
	 */
	ContentNodeDate getCDate();

	/**
	 * Get the creator
	 * @return creator, null if the user does not exist (anymore)
	 * @throws NodeException
	 */
	SystemUser getCreator() throws NodeException;

	/**
	 * Get the date of last editing
	 * @return edit date
	 */
	ContentNodeDate getEDate();

	/**
	 * Get the last editor
	 * @return editor, null if the user does not exist (anymore)
	 * @throws NodeException
	 */
	SystemUser getEditor() throws NodeException;
}
