package com.gentics.contentnode.branch;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.tuple.Pair;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.MapperFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.factory.C;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.ObjectTag;
import com.gentics.contentnode.object.ObjectTagDefinition;
import com.gentics.contentnode.perm.PermHandler;
import com.gentics.contentnode.rest.exceptions.EntityNotFoundException;
import com.gentics.contentnode.rest.exceptions.InsufficientPrivilegesException;
import com.gentics.contentnode.rest.model.ObjectProperty;
import com.gentics.contentnode.rest.model.perm.PermType;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Conflict;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Reason;
import com.gentics.contentnode.rest.resource.impl.ObjectPropertyResourceImpl;
import com.gentics.lib.log.NodeLogger;

/**
 * Handling of object property definitions in branches.<br>
 * A definition consists of an <code>objtag</code> row (with <code>obj_id = 0</code>, its ID and global ID are the ID and global ID of the definition)
 * and an <code>objprop</code> row (plus names and descriptions in the dictionary). Definitions, which are modified in a branch, are stored as copies
 * (new <code>objtag</code> and <code>objprop</code> rows). The branch data is stored in the <code>objprop</code> row:
 * <ul>
 * <li><code>branch_id</code>: ID of the branch (0 for definitions of the default branch)</li>
 * <li><code>branch_origin_id</code>: ID of the definition in the default branch, which is overridden by the copy (0 for definitions,
 * which were created in the branch)</li>
 * <li><code>branch_deleted</code>: flag for marking the original definition as deleted in the branch</li>
 * <li><code>branch_base_hash</code>: hash of the original at the time the copy was made (used to detect conflicts when merging)</li>
 * </ul>
 * The instances (object tags of pages, folders, ...) are found by object type and keyword. They always belong to the definitions of the default branch
 * and are not changed in the branch. When the branch is merged, construct, inheritable and required of modified definitions are propagated to the
 * instances, and the instances of definitions deleted in the branch are deleted (like when updating or deleting definitions in the default branch).<br>
 * Node assignments of definitions of the default branch are not branched (copies use the node assignments of their originals),
 * definitions created in a branch can be assigned to nodes in the branch. Copies use the permissions of their originals.<br>
 * While a branch is set into the transaction (see {@link BranchTrx}), definitions are substituted with their variants in the branch
 * (see {@link #renderVariant(Branch, ObjectTagDefinition)}), and instances of definitions deleted in the branch are hidden (see {@link #isDeletedInBranch(ObjectTag)}).
 */
public final class ObjectTagDefinitionBranchHandler {
	/**
	 * Object type used in merge conflicts
	 */
	public final static String CONFLICT_TYPE = "objectproperty";

	/**
	 * SQL statement selecting the IDs of all definitions, which are not visible in the default branch
	 * (to be used as <code>... NOT IN (DEFAULT_HIDDEN)</code> in queries for definitions)
	 */
	public final static String DEFAULT_HIDDEN = "SELECT objtag_id FROM " + C.Tables.OBJPROP + " WHERE branch_id != 0";

	/**
	 * Prefix for temporary keywords, which are set while merging, so that keywords can be swapped.
	 * The prefix contains a control character, which is not allowed in regular keywords.
	 */
	private final static String TEMP_PREFIX = "\u0001merge-";

	/**
	 * Mapper used to serialize the data for calculating the hash (with deterministic ordering of properties and map entries)
	 */
	private final static ObjectMapper HASH_MAPPER = JsonMapper.builder().enable(MapperFeature.SORT_PROPERTIES_ALPHABETICALLY)
			.enable(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS).build();

	/**
	 * Logger
	 */
	private final static NodeLogger logger = NodeLogger.getNodeLogger(ObjectTagDefinitionBranchHandler.class);

	/**
	 * Private constructor
	 */
	private ObjectTagDefinitionBranchHandler() {
	}

	/**
	 * Get the SQL statement (and its parameters) selecting the IDs of all definitions, which are not visible in the given branch.
	 * In a branch, these are the definitions of other branches, deletion markers, the definitions overridden in the branch and the given original.
	 * In the default branch, these are all definitions of branches.
	 * @param branchId branch ID (0 for the default branch)
	 * @param ownId ID of the definition, for which the statement is used (-1 for new definitions). It is not included, the caller must exclude it if necessary.
	 * @param originId ID of the original of the definition (0 if none), which is also included
	 * @return pair of SQL statement and parameters
	 */
	public static Pair<String, Object[]> getHiddenIdsSql(int branchId, int ownId, int originId) {
		if (branchId <= 0) {
			return Pair.of(DEFAULT_HIDDEN, new Object[0]);
		}
		return Pair.of("SELECT objtag_id FROM " + C.Tables.OBJPROP + " WHERE (branch_id != 0 AND branch_id != ?) OR (branch_id = ? AND branch_deleted = 1)"
				+ " OR (branch_id = 0 AND (objtag_id = ? OR objtag_id IN (SELECT branch_origin_id FROM " + C.Tables.OBJPROP + " WHERE branch_id = ?)))",
				new Object[] { branchId, branchId, originId, branchId });
	}

	/**
	 * Get the IDs of the definitions (optionally restricted to the given object types), which are visible in the given branch
	 * @param branch branch (may be null for the default branch)
	 * @param types optional object types (null or empty for all)
	 * @return set of IDs
	 * @throws NodeException
	 */
	public static Set<Integer> getVisibleIds(Branch branch, List<Integer> types) throws NodeException {
		Pair<String, Object[]> hidden = getHiddenIdsSql(branch != null ? branch.getId() : 0, -1, 0);
		StringBuilder sql = new StringBuilder("SELECT id FROM " + C.Tables.OBJTAG + " WHERE obj_id = 0 AND id NOT IN (").append(hidden.getLeft()).append(")");
		List<Object> params = new ArrayList<>(List.of(hidden.getRight()));
		if (types != null && !types.isEmpty()) {
			sql.append(" AND obj_type IN (").append(StringUtils.repeat("?", ",", types.size())).append(")");
			params.addAll(types);
		}
		return DBUtils.select(sql.toString(), ps -> {
			int index = 1;
			for (Object param : params) {
				ps.setObject(index++, param);
			}
		}, DBUtils.IDS);
	}

	/**
	 * Resolve the given definition for the branch:
	 * <ul>
	 * <li>Without branch, only definitions of the default branch are visible.</li>
	 * <li>For a definition of the default branch, which is overridden in the branch, the copy in the branch is returned
	 * (or null, if it is marked as deleted).</li>
	 * <li>Definitions of the branch are returned (unless marked as deleted).</li>
	 * <li>Definitions of other branches are not visible.</li>
	 * </ul>
	 * @param branch branch (may be null for the default branch)
	 * @param definition definition (may be null)
	 * @return resolved definition or null, if not visible
	 * @throws NodeException
	 */
	public static ObjectTagDefinition resolve(Branch branch, ObjectTagDefinition definition) throws NodeException {
		if (definition == null) {
			return null;
		}
		if (branch == null) {
			return definition.getBranchId() == 0 ? definition : null;
		}
		if (definition.getBranchId() == 0) {
			ObjectTagDefinition row = getBranchRow(branch, definition.getId());
			if (row == null) {
				return definition;
			}
			return row.isBranchDeleted() ? null : row;
		}
		if (definition.getBranchId() == branch.getId()) {
			return definition.isBranchDeleted() ? null : definition;
		}
		return null;
	}

	/**
	 * Get the variant of the given definition, which is used while the given branch is set into the transaction (see {@link BranchTrx}),
	 * e.g. when the object tags of a page, which is rendered in the branch, are filtered by the node restrictions of their definitions.
	 * The rules are the same as in {@link #resolve(Branch, ObjectTagDefinition)}, but the lookup uses a mapping, which is loaded once per transaction.
	 * @param branch branch
	 * @param definition definition
	 * @return variant of the definition in the branch, or null if it does not exist in the branch
	 * @throws NodeException
	 */
	public static ObjectTagDefinition renderVariant(Branch branch, ObjectTagDefinition definition) throws NodeException {
		int branchId = definition.getBranchId();
		if (branchId == 0) {
			Integer copyId = getRenderMapping(branch).get(definition.getId());
			if (copyId == null) {
				return definition;
			}
			return copyId > 0 ? TransactionManager.getCurrentTransaction().getObject(ObjectTagDefinition.class, copyId) : null;
		}
		if (branchId == branch.getId()) {
			return definition.isBranchDeleted() ? null : definition;
		}
		return null;
	}

	/**
	 * Check whether the definition of the given object tag (instance) is deleted in the branch, which is currently set into the transaction.
	 * Such object tags are hidden, while the branch is set.
	 * @param tag object tag (instance)
	 * @return true iff a branch is set and the definition of the object tag is deleted in the branch
	 * @throws NodeException
	 */
	public static boolean isDeletedInBranch(ObjectTag tag) throws NodeException {
		Branch branch = BranchTrx.getCurrentBranch();
		if (branch == null || tag == null) {
			return false;
		}
		return getDeletedKeys(branch).contains(tag.getObjType() + ":" + tag.getName());
	}

	/**
	 * Get the level2 cache key for data, which depends on the definitions visible in the branch currently set into the transaction
	 * (e.g. the object tags of an object, which are filtered by their definitions)
	 * @param key cache key
	 * @return the key, extended by the branch ID if a branch is set
	 */
	public static String getLevel2CacheKey(String key) {
		Branch branch = BranchTrx.getCurrentBranch();
		return branch == null ? key : key + "|branch:" + branch.getId();
	}

	/**
	 * Get the definition belonging to the branch for modifying it. If the given (resolved) definition belongs to the default branch,
	 * it will be copied into the branch (copy-on-write).
	 * @param branch branch
	 * @param resolved definition, which was resolved with {@link #resolve(Branch, ObjectTagDefinition)}
	 * @return definition belonging to the branch (not editable)
	 * @throws NodeException
	 */
	public static ObjectTagDefinition getForModification(Branch branch, ObjectTagDefinition resolved) throws NodeException {
		if (resolved.getBranchId() != branch.getId()) {
			resolved = copyOnWrite(branch, resolved, false);
		}
		return resolved;
	}

	/**
	 * Delete the given definition in the branch. Definitions created in the branch are removed (including their node assignments),
	 * definitions of the default branch are marked as deleted in the branch. Instances are not changed.
	 * @param branch branch
	 * @param resolved definition, which was resolved with {@link #resolve(Branch, ObjectTagDefinition)}
	 * @throws NodeException
	 */
	public static void delete(Branch branch, ObjectTagDefinition resolved) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		if (resolved.getBranchId() == branch.getId()) {
			if (resolved.getBranchOriginId() == 0) {
				t.getObject(resolved, true).delete();
				return;
			}
			// the copy becomes the deletion marker
			ObjectTagDefinition marker = t.getObject(resolved, true);
			marker.setBranchDeleted(true);
			marker.save();
		} else {
			copyOnWrite(branch, resolved, true);
		}
	}

	/**
	 * Reset the definition in the branch to its state in the default branch:
	 * <ul>
	 * <li>Copies of modified definitions and deletion markers are removed, so the definition of the default branch is visible in the branch again</li>
	 * <li>Definitions created in the branch are deleted</li>
	 * <li>Definitions, which were not modified in the branch, are not changed</li>
	 * </ul>
	 * Besides the edit permission on the branch (checked by the caller), resetting requires the view permission on the definition of the default branch,
	 * or the delete permission on the definition created in the branch.
	 * @param branch branch
	 * @param id ID (local or global) of the definition of the default branch (also if it was deleted there) or of the definition in the branch
	 * @throws NodeException
	 */
	public static void reset(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Pair<ObjectTagDefinition, ObjectTagDefinition> found = findInBranch(branch, id);
		ObjectTagDefinition origin = found.getLeft();
		ObjectTagDefinition row = found.getRight();

		if (row != null && row.getBranchOriginId() == 0) {
			// created in the branch, so resetting deletes it
			if (!t.getPermHandler().canDelete(row)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("objectproperty.nopermission"), row, PermType.delete);
			}
		} else {
			ObjectTagDefinition checked = origin != null ? origin : row;
			if (!t.getPermHandler().canView(checked)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("objectproperty.nopermission"), checked, PermType.read);
			}
			if (row == null) {
				// not modified in the branch, nothing to reset
				return;
			}
		}

		t.getObject(row, true).delete();
	}

	/**
	 * Keep the modified definition in the branch, so that merging the branch will not report a conflict for it:
	 * <ul>
	 * <li>When the definition was modified in the default branch after it was copied into the branch (merge conflict "modified"),
	 * the current state of the original becomes the new base of the copy. Merging will overwrite the modifications made in the default branch.</li>
	 * <li>When the definition was deleted in the default branch after it was copied into the branch (merge conflict "deleted"),
	 * the copy becomes a definition created in the branch (with its own permissions). Merging will create it in the default branch (with the ID of the copy).</li>
	 * </ul>
	 * Besides the edit permission on the branch (checked by the caller), keeping requires the edit permission on the original (if it still exists).
	 * @param branch branch
	 * @param id ID (local or global) of the definition of the default branch (also if it was deleted there) or of the copy in the branch
	 * @return definition in the branch
	 * @throws NodeException
	 */
	public static ObjectTagDefinition keep(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Pair<ObjectTagDefinition, ObjectTagDefinition> found = findInBranch(branch, id);
		ObjectTagDefinition origin = found.getLeft();
		ObjectTagDefinition row = found.getRight();

		if (row == null || row.getBranchOriginId() == 0) {
			throw BranchView.badRequest("objectproperty.keep.notmodified", id);
		}
		if (row.isBranchDeleted()) {
			throw BranchView.badRequest("objectproperty.keep.deleted", id);
		}

		if (origin == null) {
			// the original was deleted in the default branch, the copy becomes a definition created in the branch
			DBUtils.update("UPDATE " + C.Tables.OBJPROP + " SET branch_origin_id = 0, branch_base_hash = '' WHERE objtag_id = ?", row.getId());
			t.dirtObjectCache(ObjectTagDefinition.class, row.getId());
			PermHandler.duplicatePermissions(ObjectTagDefinition.TYPE_OBJTAG_DEF_FOR_TYPE, row.getTargetType(), ObjectTagDefinition.TYPE_OBJTAG_DEF,
					row.getId());
		} else {
			if (!t.getPermHandler().canEdit(origin)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("objectproperty.nopermission"), origin, PermType.update);
			}
			DBUtils.update("UPDATE " + C.Tables.OBJPROP + " SET branch_base_hash = ? WHERE objtag_id = ?", hash(origin), row.getId());
			t.dirtObjectCache(ObjectTagDefinition.class, row.getId());
		}

		return t.getObject(ObjectTagDefinition.class, row.getId());
	}

	/**
	 * Remove all definitions of the given branch (copies, definitions created in the branch and deletion markers), including the node assignments
	 * of the definitions created in the branch
	 * @param branch branch
	 * @throws NodeException
	 */
	static void deleteAll(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		for (ObjectTagDefinition row : getBranchRows(branch)) {
			t.getObject(row, true).delete();
		}
	}

	/**
	 * Check, whether the definitions of the given branch can be merged into the default branch (see {@link BranchMerge#merge(Branch)}).
	 * Nothing is changed.
	 * @param branch branch
	 * @return list of conflicts (empty, if the definitions can be merged)
	 * @throws NodeException if the current user is not allowed to merge a definition
	 */
	static List<Conflict> checkMerge(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		List<ObjectTagDefinition> rows = getBranchRows(branch);

		for (ObjectTagDefinition row : rows) {
			checkMergePermission(row);
		}

		List<Conflict> conflicts = new ArrayList<>();
		List<Integer> overriddenIds = rows.stream().map(ObjectTagDefinition::getBranchOriginId).filter(id -> id > 0).collect(Collectors.toList());
		for (ObjectTagDefinition row : rows) {
			int conflictId = row.getBranchOriginId() > 0 ? row.getBranchOriginId() : row.getId();
			String keyword = row.getObjectTag().getName();
			if (row.getBranchOriginId() > 0) {
				ObjectTagDefinition origin = t.getObject(ObjectTagDefinition.class, row.getBranchOriginId());
				if (origin == null) {
					conflicts.add(new Conflict(CONFLICT_TYPE, conflictId, keyword, Reason.deleted));
					continue;
				}
				if (!StringUtils.equals(hash(origin), row.getBranchBaseHash())) {
					conflicts.add(new Conflict(CONFLICT_TYPE, conflictId, origin.getObjectTag().getName(), Reason.modified));
					continue;
				}
			}
			if (row.isBranchDeleted()) {
				continue;
			}
			if (isKeywordUsedInDefault(row.getTargetType(), keyword, row.getBranchOriginId(), overriddenIds)) {
				conflicts.add(new Conflict(CONFLICT_TYPE, conflictId, keyword, Reason.duplicate));
			}
		}
		return conflicts;
	}

	/**
	 * Apply the definitions of the given branch to the default branch. This must only be called, when {@link #checkMerge(Branch)} did not detect conflicts
	 * (see {@link BranchMerge#merge(Branch)}).
	 * <ul>
	 * <li>Definitions deleted in the branch are deleted with all their instances (like when deleting in the default branch).</li>
	 * <li>Modifications are applied to the originals (which keep their IDs), construct, inheritable and required are propagated to the instances
	 * (like when updating in the default branch).</li>
	 * <li>Definitions created in the branch get the ID of the branch row, their node assignments become effective.</li>
	 * </ul>
	 * @param branch branch
	 * @return list of conflicts detected while applying (keywords, which had to be changed to make them unique). If not empty, the transaction must be rolled back.
	 * @throws NodeException
	 */
	static List<Conflict> applyMerge(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		List<ObjectTagDefinition> rows = getBranchRows(branch);
		List<Conflict> conflicts = new ArrayList<>();

		// apply deletions
		for (ObjectTagDefinition row : rows) {
			if (row.isBranchDeleted()) {
				ObjectPropertyResourceImpl.deleteWithInstances(t.getObject(ObjectTagDefinition.class, row.getBranchOriginId()));
				t.getObject(row, true).delete();
			}
		}

		// definitions of the default branch, which will get the data of their copies, get temporary keywords,
		// so that their keywords can be used by other definitions (e.g. when keywords were swapped in the branch)
		for (ObjectTagDefinition row : rows) {
			if (!row.isBranchDeleted() && row.getBranchOriginId() > 0) {
				DBUtils.update("UPDATE " + C.Tables.OBJTAG + " SET name = ? WHERE id = ?", TEMP_PREFIX + row.getBranchOriginId(), row.getBranchOriginId());
				t.dirtObjectCache(ObjectTag.class, row.getBranchOriginId());
				t.dirtObjectCache(ObjectTagDefinition.class, row.getBranchOriginId());
			}
		}

		// apply modifications and creations
		Map<Integer, String> expectedKeywords = new LinkedHashMap<>();
		for (ObjectTagDefinition row : rows) {
			if (row.isBranchDeleted()) {
				continue;
			}
			String keyword = row.getObjectTag().getName();
			if (row.getBranchOriginId() > 0) {
				applyToOrigin(row);
				expectedKeywords.put(row.getBranchOriginId(), keyword);
				t.getObject(row, true).delete();
			} else {
				ObjectTagDefinition editable = t.getObject(row, true);
				editable.setBranchId(0);
				editable.save();
				expectedKeywords.put(row.getId(), keyword);
			}
		}

		// keywords might have been changed to make them unique, this is treated as conflict
		for (Map.Entry<Integer, String> entry : expectedKeywords.entrySet()) {
			ObjectTagDefinition merged = t.getObject(ObjectTagDefinition.class, entry.getKey());
			if (merged == null || !StringUtils.equals(merged.getObjectTag().getName(), entry.getValue())) {
				conflicts.add(new Conflict(CONFLICT_TYPE, entry.getKey(), entry.getValue(), Reason.duplicate));
			}
		}
		return conflicts;
	}

	/**
	 * Calculate the hash of the given definition. The data is the REST model without IDs and without the attributes, which depend on the language of
	 * the current user (the translations are included). Node assignments (which are not branched) are not included.
	 * @param definition definition
	 * @return hash as hex string
	 * @throws NodeException
	 */
	public static String hash(ObjectTagDefinition definition) throws NodeException {
		ObjectProperty model = ObjectTagDefinition.TRANSFORM2REST.apply(definition);
		model.setId(null);
		model.setGlobalId(null);
		model.setName(null);
		model.setDescription(null);

		try {
			byte[] digest = MessageDigest.getInstance("SHA-256").digest(HASH_MAPPER.writeValueAsBytes(model));
			StringBuilder hex = new StringBuilder(digest.length * 2);
			for (byte b : digest) {
				hex.append(String.format("%02x", b));
			}
			return hex.toString();
		} catch (JsonProcessingException | NoSuchAlgorithmException e) {
			throw new NodeException("Error while calculating hash of " + definition, e);
		}
	}

	/**
	 * Copy the given definition of the default branch into the branch. The data is copied via the REST model (like for constructs).
	 * @param branch branch
	 * @param origin definition of the default branch
	 * @param deletionMarker true to create a deletion marker
	 * @return copy
	 * @throws NodeException
	 */
	private static ObjectTagDefinition copyOnWrite(Branch branch, ObjectTagDefinition origin, boolean deletionMarker) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();

		ObjectProperty model = ObjectTagDefinition.TRANSFORM2REST.apply(origin);
		model.setId(null);
		model.setGlobalId(null);

		ObjectTagDefinition copy = t.createObject(ObjectTagDefinition.class);
		ObjectTagDefinition.REST2NODE.apply(model, copy);
		copy.setBranchId(branch.getId());
		copy.setBranchOriginId(origin.getId());
		copy.setBranchBaseHash(hash(origin));
		copy.setBranchDeleted(deletionMarker);
		copy.save();

		if (logger.isDebugEnabled()) {
			logger.debug(String.format("Copied %s into %s as %s", origin, branch, copy));
		}
		return t.getObject(ObjectTagDefinition.class, copy.getId());
	}

	/**
	 * Apply the data of the given copy (in a branch) to its original definition in the default branch (like updating it with the REST API)
	 * and propagate construct, inheritable and required to the instances
	 * @param copy copy in a branch
	 * @throws NodeException
	 */
	private static void applyToOrigin(ObjectTagDefinition copy) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();

		ObjectProperty model = ObjectTagDefinition.TRANSFORM2REST.apply(copy);
		model.setId(null);
		model.setGlobalId(null);

		ObjectTagDefinition origin = t.getObject(ObjectTagDefinition.class, copy.getBranchOriginId(), true);
		ObjectTagDefinition.REST2NODE.apply(model, origin);
		origin.save();
		ObjectPropertyResourceImpl.updateCorrespondingObjectTags(origin.getObjectTag());
	}

	/**
	 * Find the definition of the default branch and its row in the branch for the given ID
	 * @param branch branch
	 * @param id ID (local or global) of the definition in the default branch (also if it was deleted there) or of the row in the branch
	 * @return pair of definition in the default branch (null if it does not exist) and row in the branch (null if none)
	 * @throws NodeException if nothing was found
	 */
	private static Pair<ObjectTagDefinition, ObjectTagDefinition> findInBranch(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		ObjectTagDefinition definition = t.getObject(ObjectTagDefinition.class, id);
		if (definition == null) {
			ObjectTagDefinition row = StringUtils.isNumeric(id) ? getBranchRow(branch, Integer.parseInt(id)) : null;
			if (row == null) {
				throw new EntityNotFoundException(I18NHelper.get("objectproperty.notfound", id));
			}
			return Pair.of(null, row);
		}
		if (definition.getBranchId() == 0) {
			return Pair.of(definition, getBranchRow(branch, definition.getId()));
		}
		if (definition.getBranchId() == branch.getId()) {
			ObjectTagDefinition origin = definition.getBranchOriginId() > 0 ? t.getObject(ObjectTagDefinition.class, definition.getBranchOriginId()) : null;
			return Pair.of(origin, definition);
		}
		throw new EntityNotFoundException(I18NHelper.get("objectproperty.notfound", id));
	}

	/**
	 * Check whether the given keyword is used by a definition of the given type in the default branch, which will still exist with this keyword after merging.
	 * @param type object type
	 * @param keyword keyword
	 * @param originId ID of the original (which is excluded), 0 if none
	 * @param overriddenIds IDs of definitions, which are overridden in the branch (their keywords will be the keywords of the copies)
	 * @return true iff the keyword is used
	 * @throws NodeException
	 */
	private static boolean isKeywordUsedInDefault(int type, String keyword, int originId, List<Integer> overriddenIds) throws NodeException {
		List<Integer> ids = DBUtils.select("SELECT id FROM " + C.Tables.OBJTAG + " WHERE obj_id = 0 AND obj_type = ? AND name = ? AND id != ? AND id NOT IN ("
				+ DEFAULT_HIDDEN + ")", ps -> {
					ps.setInt(1, type);
					ps.setString(2, keyword);
					ps.setInt(3, originId);
				}, DBUtils.IDLIST);
		return ids.stream().anyMatch(id -> !overriddenIds.contains(id));
	}

	/**
	 * Check whether the current user is allowed to apply the modification of the given definition in the branch to the default branch
	 * @param row definition in the branch
	 * @throws NodeException if the permission is not granted
	 */
	private static void checkMergePermission(ObjectTagDefinition row) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		if (row.getBranchOriginId() > 0) {
			ObjectTagDefinition origin = t.getObject(ObjectTagDefinition.class, row.getBranchOriginId());
			if (origin == null) {
				// will be detected as conflict
				return;
			}
			boolean granted = row.isBranchDeleted() ? t.getPermHandler().canDelete(origin) : t.getPermHandler().canEdit(origin);
			if (!granted) {
				throw new InsufficientPrivilegesException(I18NHelper.get("objectproperty.nopermission"), origin,
						row.isBranchDeleted() ? PermType.delete : PermType.update);
			}
		} else if (!t.getPermHandler().canCreate(null, ObjectTagDefinition.class, null)) {
			throw new InsufficientPrivilegesException(I18NHelper.get("objectproperty.nopermission"), row, PermType.create);
		}
	}

	/**
	 * Get all definitions (copies, new ones and deletion markers) of the given branch
	 * @param branch branch
	 * @return list of definitions
	 * @throws NodeException
	 */
	private static List<ObjectTagDefinition> getBranchRows(Branch branch) throws NodeException {
		List<Integer> ids = DBUtils.select("SELECT objtag_id id FROM " + C.Tables.OBJPROP + " WHERE branch_id = ? ORDER BY objtag_id",
				ps -> ps.setInt(1, branch.getId()), DBUtils.IDLIST);
		return TransactionManager.getCurrentTransaction().getObjects(ObjectTagDefinition.class, ids);
	}

	/**
	 * Get the definition in the branch, which overrides the definition with given ID
	 * @param branch branch
	 * @param originId ID of the definition in the default branch
	 * @return definition in the branch or null
	 * @throws NodeException
	 */
	private static ObjectTagDefinition getBranchRow(Branch branch, int originId) throws NodeException {
		Integer id = DBUtils.select("SELECT objtag_id id FROM " + C.Tables.OBJPROP + " WHERE branch_id = ? AND branch_origin_id = ?", ps -> {
			ps.setInt(1, branch.getId());
			ps.setInt(2, originId);
		}, rs -> rs.next() ? rs.getInt("id") : null);
		return id != null ? TransactionManager.getCurrentTransaction().getObject(ObjectTagDefinition.class, id) : null;
	}

	/**
	 * Get the mapping of the definitions of the default branch to their copies in the branch, which is used while the branch is set into the transaction.
	 * The mapping is loaded once per transaction and branch, and stored as transaction attribute.
	 * @param branch branch
	 * @return map of IDs of overridden definitions to the IDs of the copies (0 for definitions deleted in the branch)
	 * @throws NodeException
	 */
	@SuppressWarnings("unchecked")
	private static Map<Integer, Integer> getRenderMapping(Branch branch) throws NodeException {
		Map<String, Object> attributes = TransactionManager.getCurrentTransaction().getAttributes();
		String key = ObjectTagDefinitionBranchHandler.class.getName() + ".renderMapping." + branch.getId();
		Map<Integer, Integer> mapping = (Map<Integer, Integer>) attributes.get(key);
		if (mapping == null) {
			Map<Integer, Integer> loaded = new HashMap<>();
			DBUtils.select("SELECT objtag_id, branch_origin_id, branch_deleted FROM " + C.Tables.OBJPROP + " WHERE branch_id = ? AND branch_origin_id > 0",
					ps -> ps.setInt(1, branch.getId()), rs -> {
						while (rs.next()) {
							loaded.put(rs.getInt("branch_origin_id"), rs.getBoolean("branch_deleted") ? 0 : rs.getInt("objtag_id"));
						}
						return null;
					});
			mapping = loaded;
			attributes.put(key, mapping);
		}
		return mapping;
	}

	/**
	 * Get the keys (object type and keyword, separated by a colon) of the definitions, which are deleted in the given branch.
	 * The keys are loaded once per transaction and branch, and stored as transaction attribute.
	 * @param branch branch
	 * @return set of keys
	 * @throws NodeException
	 */
	@SuppressWarnings("unchecked")
	private static Set<String> getDeletedKeys(Branch branch) throws NodeException {
		Map<String, Object> attributes = TransactionManager.getCurrentTransaction().getAttributes();
		String key = ObjectTagDefinitionBranchHandler.class.getName() + ".deletedKeys." + branch.getId();
		Set<String> keys = (Set<String>) attributes.get(key);
		if (keys == null) {
			Set<String> loaded = new HashSet<>();
			DBUtils.select("SELECT o.obj_type, o.name FROM " + C.Tables.OBJPROP + " p JOIN " + C.Tables.OBJTAG
					+ " o ON o.id = p.objtag_id WHERE p.branch_id = ? AND p.branch_deleted = 1", ps -> ps.setInt(1, branch.getId()), rs -> {
						while (rs.next()) {
							loaded.add(rs.getInt("obj_type") + ":" + rs.getString("name"));
						}
						return null;
					});
			keys = loaded;
			attributes.put(key, keys);
		}
		return keys;
	}
}
