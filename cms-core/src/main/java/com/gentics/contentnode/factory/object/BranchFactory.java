package com.gentics.contentnode.factory.object;

import static com.gentics.contentnode.perm.PermHandler.PERM_CHANGE_PERM;
import static com.gentics.contentnode.perm.PermHandler.PERM_CONTENTREPOSITORY_DELETE;
import static com.gentics.contentnode.perm.PermHandler.PERM_CONTENTREPOSITORY_UPDATE;
import static com.gentics.contentnode.perm.PermHandler.PERM_VIEW;

import java.sql.SQLException;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Map;

import jakarta.ws.rs.core.Response.Status;

import org.apache.commons.lang3.StringUtils;

import com.gentics.api.lib.etc.ObjectTransformer;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.api.lib.exception.ReadOnlyException;
import com.gentics.contentnode.branch.ConstructBranchHandler;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.etc.ContentNodeDate;
import com.gentics.contentnode.events.Events;
import com.gentics.contentnode.events.TransactionalTriggerEvent;
import com.gentics.contentnode.exception.RestMappedException;
import com.gentics.contentnode.factory.C;
import com.gentics.contentnode.factory.DBTable;
import com.gentics.contentnode.factory.DBTables;
import com.gentics.contentnode.factory.FactoryHandle;
import com.gentics.contentnode.factory.RemovePermsTransactional;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.log.ActionLogger;
import com.gentics.contentnode.object.AbstractContentObject;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.NodeObject;
import com.gentics.contentnode.object.NodeObjectInfo;
import com.gentics.contentnode.object.SystemUser;
import com.gentics.contentnode.object.UserGroup;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.perm.Permissions;
import com.gentics.contentnode.rest.exceptions.InsufficientPrivilegesException;
import com.gentics.contentnode.rest.model.response.Message;
import com.gentics.contentnode.rest.model.response.ResponseCode;

/**
 * Factory for {@link Branch}
 */
@DBTables({ @DBTable(clazz = Branch.class, name = C.Tables.BRANCH) })
public class BranchFactory extends AbstractFactory {
	static {
		// register the factory class
		try {
			registerFactoryClass(C.Tables.BRANCH, Branch.TYPE_BRANCH, true, FactoryBranch.class);
		} catch (NodeException e) {
			logger.error("Error while registering factory", e);
		}
	}

	/**
	 * Create an instance
	 */
	public BranchFactory() {
		super();
	}

	@SuppressWarnings("unchecked")
	@Override
	public <T extends NodeObject> T createObject(FactoryHandle handle, Class<T> clazz) throws NodeException {
		if (Branch.class.equals(clazz)) {
			return (T) new EditableFactoryBranch(handle.createObjectInfo(Branch.class, true));
		} else {
			return null;
		}
	}

	@SuppressWarnings("unchecked")
	@Override
	protected <T extends NodeObject> T loadResultSet(Class<T> clazz, Integer id, NodeObjectInfo info, FactoryDataRow rs,
			List<Integer>[] idLists) throws SQLException, NodeException {
		if (Branch.class.equals(clazz)) {
			return (T) new FactoryBranch(id, info, rs.getValues(), getUdate(rs), getGlobalId(rs, C.Tables.BRANCH));
		} else {
			return null;
		}
	}

	@SuppressWarnings("unchecked")
	@Override
	public <T extends NodeObject> T getEditableCopy(T object, NodeObjectInfo info) throws NodeException, ReadOnlyException {
		if (object == null) {
			return null;
		}
		if (object instanceof FactoryBranch) {
			return (T) new EditableFactoryBranch((FactoryBranch) object, info, false);
		} else {
			throw new NodeException("BranchFactory cannot create editable copy for object of " + object.getObjectInfo().getObjectClass());
		}
	}

	@Override
	public void flush() throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();

		if (!isEmptyDeleteList(t, Branch.class)) {
			@SuppressWarnings("unchecked")
			Collection<Branch> deleted = getDeleteList(t, Branch.class);

			for (Branch branch : deleted) {
				ActionLogger.logCmd(ActionLogger.DEL, Branch.TYPE_BRANCH, branch.getId(), 0, "Branch.delete");
				Events.trigger(branch, null, Events.DELETE);
			}

			// delete the branches
			flushDelete("DELETE FROM " + C.Tables.BRANCH + " WHERE id IN", Branch.class);

			// permissions
			flushDelete("DELETE FROM perm WHERE o_type = " + Branch.TYPE_BRANCH + " AND o_id IN", Branch.class);
			// update the PermissionStore
			for (Branch branch : deleted) {
				t.addTransactional(new RemovePermsTransactional(Branch.TYPE_BRANCH, ObjectTransformer.getInt(branch.getId(), 0)));
			}
		}
	}

	/**
	 * Set the initial permissions for the (just created) branch for the groups of the transaction user
	 * (or the given group) and all their parent groups. This is done like for ContentRepositories.
	 * @param branch branch
	 * @param startUserGroup optional group
	 * @throws NodeException
	 */
	private static void setInitialPermissions(Branch branch, UserGroup startUserGroup) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();

		List<UserGroup> groups = null;
		if (startUserGroup == null) {
			SystemUser user = t.getObject(SystemUser.class, t.getUserId());
			groups = user.getAllGroupsWithParents();
		} else {
			groups = startUserGroup.getParents();
			groups.add(startUserGroup);
		}

		for (UserGroup userGroup : groups) {
			PermHandler groupPermHandler = t.getGroupPermHandler(userGroup.getId());
			String perm = null;

			// Check if the group has permission to grant someone else permissions on branches.
			if (groupPermHandler.checkPermissionBit(Branch.TYPE_BRANCHES, null, PERM_CHANGE_PERM)) {
				// Give View, Modify, Grant & Delete permissions
				perm = Permissions.get(PERM_VIEW, PERM_CHANGE_PERM, PERM_CONTENTREPOSITORY_UPDATE, PERM_CONTENTREPOSITORY_DELETE).toString();
			} else {
				// Give View, Modify & Delete, but no Grant permission
				perm = Permissions.get(PERM_VIEW, PERM_CONTENTREPOSITORY_UPDATE, PERM_CONTENTREPOSITORY_DELETE).toString();
			}

			PermHandler.setPermissions(Branch.TYPE_BRANCH, branch.getId(), Arrays.asList(userGroup), perm);
		}
	}

	/**
	 * Readonly factory implementation of {@link Branch}
	 */
	private static class FactoryBranch extends AbstractContentObject implements Branch {
		/**
		 * Serial Version UID
		 */
		private static final long serialVersionUID = -2786415590123784331L;

		@DataField("name")
		@Updateable
		protected String name;

		@DataField("description")
		@Updateable
		protected String description;

		@DataField("cdate")
		protected ContentNodeDate cDate = new ContentNodeDate(0);

		@DataField("creator")
		protected int creatorId = 0;

		@DataField("edate")
		@Updateable
		protected ContentNodeDate eDate = new ContentNodeDate(0);

		@DataField("editor")
		@Updateable
		protected int editorId = 0;

		/**
		 * Create an empty instance
		 * @param info info
		 */
		protected FactoryBranch(NodeObjectInfo info) {
			super(null, info);
		}

		/**
		 * Create an instance
		 * @param id id
		 * @param info info
		 * @param dataMap data map
		 * @param udate udate
		 * @param globalId global id
		 * @throws NodeException
		 */
		protected FactoryBranch(Integer id, NodeObjectInfo info, Map<String, Object> dataMap, int udate, GlobalId globalId)
				throws NodeException {
			super(id, info);
			setDataMap(this, dataMap);
			this.udate = udate;
			this.globalId = globalId;
		}

		/**
		 * Set the id after saving the object
		 * @param id id of the object
		 */
		@SuppressWarnings("unused")
		public void setId(Integer id) {
			if (this.id == null) {
				this.id = id;
			}
		}

		@Override
		public NodeObject copy() throws NodeException {
			return null;
		}

		@Override
		public String getName() {
			return name;
		}

		@Override
		public String getDescription() {
			return description;
		}

		@Override
		public ContentNodeDate getCDate() {
			return cDate;
		}

		@Override
		public SystemUser getCreator() throws NodeException {
			return TransactionManager.getCurrentTransaction().getObject(SystemUser.class, creatorId);
		}

		@Override
		public ContentNodeDate getEDate() {
			return eDate;
		}

		@Override
		public SystemUser getEditor() throws NodeException {
			return TransactionManager.getCurrentTransaction().getObject(SystemUser.class, editorId);
		}

		@Override
		public void delete(boolean force) throws InsufficientPrivilegesException, NodeException {
			// remove all modifications made in the branch
			ConstructBranchHandler.deleteAll(this);
			deletedFactoryObject(this);
		}

		@Override
		public Object get(String key) {
			try {
				switch (key) {
				case "name":
					return getName();
				case "description":
					return getDescription();
				case "cdate":
					return getCDate().getIntTimestamp();
				case "edate":
					return getEDate().getIntTimestamp();
				case "creator":
					return getCreator();
				case "editor":
					return getEditor();
				default:
					return super.get(key);
				}
			} catch (NodeException e) {
				return null;
			}
		}

		@Override
		public String toString() {
			return String.format("Branch {id: %d, name: %s}", id, name);
		}
	}

	/**
	 * Editable factory implementation of {@link Branch}
	 */
	private static class EditableFactoryBranch extends FactoryBranch {
		/**
		 * Serial Version UID
		 */
		private static final long serialVersionUID = 8094405712263981127L;

		/**
		 * Flag to mark modified objects
		 */
		private boolean modified = false;

		/**
		 * Create an empty instance
		 * @param info info
		 */
		protected EditableFactoryBranch(NodeObjectInfo info) {
			super(info);
			modified = true;
		}

		/**
		 * Create an editable copy of the given object
		 * @param branch original
		 * @param info info
		 * @param asNewObject true for a new object, false for an editable version of the given object
		 * @throws NodeException
		 */
		protected EditableFactoryBranch(FactoryBranch branch, NodeObjectInfo info, boolean asNewObject) throws NodeException {
			super(asNewObject ? null : branch.getId(), info, getDataMap(branch), asNewObject ? -1 : branch.getUdate(),
					asNewObject ? null : branch.getGlobalId());
			if (asNewObject) {
				modified = true;
			}
		}

		@Override
		public void setName(String name) throws ReadOnlyException {
			if (!StringUtils.equals(this.name, name)) {
				this.name = name;
				this.modified = true;
			}
		}

		@Override
		public void setDescription(String description) throws ReadOnlyException {
			if (!StringUtils.equals(this.description, description)) {
				this.description = description;
				this.modified = true;
			}
		}

		@Override
		public boolean save() throws InsufficientPrivilegesException, NodeException {
			return save(null);
		}

		@Override
		public boolean save(Integer userGroupId) throws InsufficientPrivilegesException, NodeException {
			assertEditable();

			Transaction t = TransactionManager.getCurrentTransaction();

			name = StringUtils.trimToEmpty(name);
			description = StringUtils.defaultString(description);

			boolean isNew = isEmptyId(getId());
			boolean isModified = this.modified;

			if (isModified) {
				validate();

				// set creator data for new objects
				if (isNew) {
					creatorId = t.getUserId();
					cDate = new ContentNodeDate(t.getUnixTimestamp());
				}

				// set the editor data
				editorId = t.getUserId();
				eDate = new ContentNodeDate(t.getUnixTimestamp());

				saveFactoryObject(this);
				this.modified = false;

				if (isNew) {
					UserGroup userGroup = null;
					if (userGroupId != null) {
						userGroup = t.getObject(UserGroup.class, userGroupId);
					}
					setInitialPermissions(this, userGroup);

					ActionLogger.logCmd(ActionLogger.CREATE, Branch.TYPE_BRANCH, getId(), 0, "Branch.create");
					t.addTransactional(new TransactionalTriggerEvent(Branch.class, getId(), null, Events.CREATE));
				} else {
					ActionLogger.logCmd(ActionLogger.EDIT, Branch.TYPE_BRANCH, getId(), 0, "Branch.update");
					t.addTransactional(new TransactionalTriggerEvent(Branch.class, getId(), null, Events.UPDATE));
				}

				t.dirtObjectCache(Branch.class, getId());
			}

			return isModified;
		}

		/**
		 * Validate the data: name is mandatory, must not exceed the maximum length and must be unique
		 * @throws NodeException if validation fails
		 */
		protected void validate() throws NodeException {
			if (StringUtils.isEmpty(name)) {
				throw new RestMappedException(I18NHelper.get("branch.missing", "name")).setMessageType(Message.Type.CRITICAL)
						.setResponseCode(ResponseCode.INVALIDDATA).setStatus(Status.BAD_REQUEST);
			}
			if (name.length() > MAX_LENGTH) {
				throw new RestMappedException(I18NHelper.get("branch.toolong", "name", Integer.toString(MAX_LENGTH)))
						.setMessageType(Message.Type.CRITICAL).setResponseCode(ResponseCode.INVALIDDATA).setStatus(Status.BAD_REQUEST);
			}

			int ownId = ObjectTransformer.getInt(getId(), -1);
			boolean duplicate = !DBUtils.select("SELECT id FROM " + C.Tables.BRANCH + " WHERE name = ? AND id != ?", ps -> {
				ps.setString(1, name);
				ps.setInt(2, ownId);
			}, DBUtils.IDS).isEmpty();

			if (duplicate) {
				throw new RestMappedException(I18NHelper.get("branch.duplicate.name", name)).setMessageType(Message.Type.CRITICAL)
						.setResponseCode(ResponseCode.INVALIDDATA).setStatus(Status.CONFLICT);
			}
		}
	}
}
