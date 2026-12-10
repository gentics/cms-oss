package com.gentics.contentnode.object;

import java.util.List;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.api.lib.exception.ReadOnlyException;
import com.gentics.api.lib.resolving.Resolvable;
import com.gentics.contentnode.devtools.SynchronizableNodeObject;
import com.gentics.contentnode.etc.BiFunction;
import com.gentics.contentnode.etc.ContentNodeDate;
import com.gentics.contentnode.etc.Function;
import com.gentics.contentnode.factory.FieldGetter;
import com.gentics.contentnode.factory.FieldSetter;
import com.gentics.contentnode.factory.ObjectReadOnlyException;
import com.gentics.contentnode.factory.TType;
import com.gentics.contentnode.rest.model.PortalImplementationModel;
import com.gentics.contentnode.rest.util.ModelBuilder;

/**
 * Interface for Portal Implementation NodeObjects
 */
@TType(PortalImplementation.TYPE_PORTAL_IMPLEMENTATION)
public interface PortalImplementation extends NamedNodeObject, SynchronizableNodeObject, Resolvable {
	/**
	 * TType of the Portal Implementations admin (used for permissions). Value: {@value}
	 */
	public static final int TYPE_PORTAL_IMPLEMENTATIONS = 10500;

	/**
	 * TType of a single Portal Implementation. Value: {@value}
	 */
	public static final int TYPE_PORTAL_IMPLEMENTATION = 10501;

	/**
	 * Maximum length of keyword and name
	 */
	public static final int MAX_LENGTH = 255;

	/**
	 * Transform the node object into its rest model
	 */
	public final static Function<PortalImplementation, PortalImplementationModel> TRANSFORM2REST = impl -> {
		PortalImplementationModel model = new PortalImplementationModel()
				.setId(impl.getId())
				.setKeyword(impl.getKeyword())
				.setName(impl.getName())
				.setDescription(impl.getDescription())
				.setType(impl.getType())
				.setCreator(ModelBuilder.getUser(impl.getCreator()))
				.setCdate(impl.getCDate().getIntTimestamp())
				.setEditor(ModelBuilder.getUser(impl.getEditor()))
				.setEdate(impl.getEDate().getIntTimestamp());
		if (impl.getGlobalId() != null) {
			model.setGlobalId(impl.getGlobalId().toString());
		}
		return model;
	};

	/**
	 * Transfer the attributes set in the rest model into the given node object. Attributes, which are not set (null) in the rest model are not changed.
	 */
	public final static BiFunction<PortalImplementationModel, PortalImplementation, PortalImplementation> REST2NODE = (restModel, impl) -> {
		if (restModel.getKeyword() != null) {
			impl.setKeyword(restModel.getKeyword());
		}
		if (restModel.getName() != null) {
			impl.setName(restModel.getName());
		}
		if (restModel.getDescription() != null) {
			impl.setDescription(restModel.getDescription());
		}
		if (restModel.getType() != null) {
			impl.setType(restModel.getType());
		}
		return impl;
	};

	@Override
	default Integer getTType() {
		return TYPE_PORTAL_IMPLEMENTATION;
	}

	/**
	 * Get the keyword
	 * @return keyword
	 */
	@FieldGetter("keyword")
	String getKeyword();

	/**
	 * Set the keyword
	 * @param keyword keyword
	 * @throws ReadOnlyException
	 */
	@FieldSetter("keyword")
	default void setKeyword(String keyword) throws ReadOnlyException {
		throw new ObjectReadOnlyException(this);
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
	 * Get the type
	 * @return type (may be null for new objects)
	 */
	PortalImplementationModel.Type getType();

	/**
	 * Set the type
	 * @param type type
	 * @throws ReadOnlyException
	 */
	default void setType(PortalImplementationModel.Type type) throws ReadOnlyException {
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
	/**
	 * Get the files contained in the given folder (including all subfolders)
	 * @param folder path of the folder, empty for the root folder (i.e. all files)
	 * @return list of files
	 * @throws NodeException
	 */
	List<PortalImplementationFile> getFiles(String folder) throws NodeException;

	/**
	 * Get the file with the given path
	 * @param path path of the file
	 * @return file or null, if no such file exists
	 * @throws NodeException
	 */
	PortalImplementationFile getFile(String path) throws NodeException;

	/**
	 * Get the nodes, the Portal Implementation is assigned to
	 * @return list of nodes
	 * @throws NodeException
	 */
	List<Node> getNodes() throws NodeException;

	/**
	 * Get the ID of the branch, this Portal Implementation belongs to. 0 for Portal Implementations of the default branch.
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
	 * Get the ID of the Portal Implementation in the default branch, which is overridden by this Portal Implementation (in a branch).
	 * 0 for Portal Implementations of the default branch and for Portal Implementations, which were created in a branch.
	 * @return ID of the original Portal Implementation
	 */
	int getBranchOriginId();

	/**
	 * Set the ID of the original Portal Implementation
	 * @param branchOriginId ID of the original
	 * @throws ReadOnlyException
	 */
	default void setBranchOriginId(int branchOriginId) throws ReadOnlyException {
		throw new ObjectReadOnlyException(this);
	}

	/**
	 * Check whether this Portal Implementation (in a branch) marks the original Portal Implementation as deleted in the branch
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
	 * Get the hash of the original Portal Implementation at the time, it was copied into the branch. This is used to detect conflicts when merging.
	 * @return hash
	 */
	String getBranchBaseHash();

	/**
	 * Set the hash of the original Portal Implementation
	 * @param branchBaseHash hash
	 * @throws ReadOnlyException
	 */
	default void setBranchBaseHash(String branchBaseHash) throws ReadOnlyException {
		throw new ObjectReadOnlyException(this);
	}

	/**
	 * Get the ID of the object, which holds the permissions for this Portal Implementation.
	 * Copies in branches use the permissions of the original Portal Implementation.
	 * @return ID for checking permissions (null for new objects)
	 */
	default Integer getPermissionId() {
		return getBranchOriginId() > 0 ? Integer.valueOf(getBranchOriginId()) : getId();
	}
}
