package com.gentics.contentnode.object.cr;

import java.util.List;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.api.lib.exception.ReadOnlyException;
import com.gentics.api.lib.resolving.Resolvable;
import com.gentics.contentnode.devtools.SynchronizableNodeObject;
import com.gentics.contentnode.factory.FieldGetter;
import com.gentics.contentnode.factory.FieldSetter;
import com.gentics.contentnode.factory.ObjectReadOnlyException;
import com.gentics.contentnode.factory.TType;
import com.gentics.contentnode.object.NamedNodeObject;
import com.gentics.contentnode.object.NodeObjectWithModel;
import com.gentics.contentnode.rest.model.ContentRepositoryFragmentModel;

/**
 * Interface for CR Fragment NodeObjects
 */
@TType(CrFragment.TYPE_CR_FRAGMENT)
public interface CrFragment extends NodeObjectWithModel<ContentRepositoryFragmentModel>, SynchronizableNodeObject, Resolvable, NamedNodeObject {
	public static final int TYPE_CR_FRAGMENTS = 10300;

	public static final int TYPE_CR_FRAGMENT = 10301;

	/**
	 * Get the name
	 * @return name
	 */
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
	 * Get the entries of the CR fragment
	 * @return list of entries
	 * @throws NodeException
	 */
	List<CrFragmentEntry> getEntries() throws NodeException;

	/**
	 * Get the ID of the branch, this CR fragment belongs to. 0 for CR fragments of the default branch.
	 * @return branch ID
	 */
	int getBranchId();

	/**
	 * Set the branch ID
	 * @param branchId branch ID
	 * @throws ReadOnlyException
	 */
	default void setBranchId(int branchId) throws ReadOnlyException {
		throw new ObjectReadOnlyException(this);
	}

	/**
	 * Get the ID of the CR fragment in the default branch, which is overridden by this CR fragment (in a branch).
	 * 0 for CR fragments of the default branch and for CR fragments, which were created in a branch.
	 * @return ID of the original CR fragment
	 */
	int getBranchOriginId();

	/**
	 * Set the ID of the original CR fragment
	 * @param branchOriginId ID of the original
	 * @throws ReadOnlyException
	 */
	default void setBranchOriginId(int branchOriginId) throws ReadOnlyException {
		throw new ObjectReadOnlyException(this);
	}

	/**
	 * Check whether this CR fragment (in a branch) marks the original CR fragment as deleted in the branch
	 * @return true for deletion markers
	 */
	boolean isBranchDeleted();

	/**
	 * Set the deletion marker flag
	 * @param branchDeleted flag
	 * @throws ReadOnlyException
	 */
	default void setBranchDeleted(boolean branchDeleted) throws ReadOnlyException {
		throw new ObjectReadOnlyException(this);
	}

	/**
	 * Get the hash of the original CR fragment at the time, it was copied into the branch. This is used to detect conflicts when merging.
	 * @return hash
	 */
	String getBranchBaseHash();

	/**
	 * Set the hash of the original CR fragment
	 * @param branchBaseHash hash
	 * @throws ReadOnlyException
	 */
	default void setBranchBaseHash(String branchBaseHash) throws ReadOnlyException {
		throw new ObjectReadOnlyException(this);
	}

	/**
	 * Get the ID of the object, which holds the permissions for this CR fragment.
	 * Copies in branches use the permissions of the original CR fragment.
	 * @return ID for checking permissions (null for new objects)
	 */
	default Integer getPermissionId() {
		return getBranchOriginId() > 0 ? Integer.valueOf(getBranchOriginId()) : getId();
	}
}
