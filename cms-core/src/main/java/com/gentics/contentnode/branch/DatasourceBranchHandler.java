package com.gentics.contentnode.branch;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Collection;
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
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.exception.RestMappedException;
import com.gentics.contentnode.factory.C;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.Datasource;
import com.gentics.contentnode.object.DatasourceEntry;
import com.gentics.contentnode.object.Part;
import com.gentics.contentnode.rest.exceptions.EntityNotFoundException;
import com.gentics.contentnode.rest.exceptions.InsufficientPrivilegesException;
import com.gentics.contentnode.rest.model.perm.PermType;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Conflict;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Reason;
import com.gentics.contentnode.rest.model.response.ResponseCode;
import com.gentics.lib.log.NodeLogger;

import jakarta.ws.rs.core.Response.Status;

/**
 * Handling of datasources in branches.<br>
 * Datasources, which are modified in a branch, are stored as copies (including copies of all their entries) in the same tables as the
 * datasources of the default branch. The copies have the following properties set:
 * <ul>
 * <li><code>branch_id</code>: ID of the branch (0 for datasources of the default branch)</li>
 * <li><code>branch_origin_id</code>: ID of the datasource in the default branch, which is overridden by the copy (0 for datasources,
 * which were created in the branch)</li>
 * <li><code>branch_deleted</code>: flag for marking the original datasource as deleted in the branch</li>
 * <li><code>branch_base_hash</code>: hash of the original at the time the copy was made (used to detect conflicts when merging)</li>
 * </ul>
 * The entries of a copy have <code>branch_origin_id</code> set to the ID of the corresponding entry of the original and keep its <code>dsid</code>
 * (values of select parts reference entries by their dsid).
 * Entries of the original, which were deleted in the copy, are recorded in the table <code>datasource_value_branch_deleted</code>.<br>
 * Parts of constructs (<code>part.info_int</code>) may reference copies. When a copy is removed (merge, reset, deletion), these references are changed
 * to the original.<br>
 * Internal datasources (without name, used by a single value) are not branched. Copies use the permissions of their originals.
 */
public final class DatasourceBranchHandler {
	/**
	 * Object type used in merge conflicts
	 */
	public final static String CONFLICT_TYPE = "datasource";

	/**
	 * Prefix for temporary names, which are set while merging, so that names can be swapped and reused.
	 * The prefix contains a control character, which is not allowed in regular names.
	 */
	private final static String TEMP_PREFIX = "\u0001merge-";

	/**
	 * Part types referencing a datasource with <code>info_int</code> (single select and multiselect)
	 */
	private final static String SELECT_PART_TYPES = "29, 30";

	/**
	 * Mapper used to serialize the data for calculating the hash
	 */
	private final static ObjectMapper HASH_MAPPER = new ObjectMapper();

	/**
	 * Logger
	 */
	private final static NodeLogger logger = NodeLogger.getNodeLogger(DatasourceBranchHandler.class);

	/**
	 * Private constructor
	 */
	private DatasourceBranchHandler() {
	}

	/**
	 * Resolve the given datasource for the branch:
	 * <ul>
	 * <li>Without branch, only datasources of the default branch are visible.</li>
	 * <li>For a datasource of the default branch, which is overridden in the branch, the copy in the branch is returned
	 * (or null, if it is marked as deleted).</li>
	 * <li>Datasources of the branch are returned (unless marked as deleted).</li>
	 * <li>Datasources of other branches are not visible.</li>
	 * </ul>
	 * @param branch branch (may be null for the default branch)
	 * @param datasource datasource (may be null)
	 * @return resolved datasource or null, if not visible
	 * @throws NodeException
	 */
	public static Datasource resolve(Branch branch, Datasource datasource) throws NodeException {
		if (datasource == null) {
			return null;
		}
		if (branch == null) {
			return datasource.getBranchId() == 0 ? datasource : null;
		}
		if (datasource.getBranchId() == 0) {
			Datasource row = getBranchRow(branch, datasource.getId());
			if (row == null) {
				return datasource;
			}
			return row.isBranchDeleted() ? null : row;
		}
		if (datasource.getBranchId() == branch.getId()) {
			return datasource.isBranchDeleted() ? null : datasource;
		}
		return null;
	}

	/**
	 * Get the variant of the given datasource, which is used while the given branch is set into the transaction (see {@link BranchTrx}).
	 * The rules are the same as in {@link #resolve(Branch, Datasource)}, but the lookup uses a mapping, which is loaded once per transaction.
	 * Internal datasources are never branched and are returned unchanged.
	 * @param branch branch
	 * @param datasource datasource
	 * @return variant of the datasource in the branch, or null if it does not exist in the branch
	 * @throws NodeException
	 */
	public static Datasource renderVariant(Branch branch, Datasource datasource) throws NodeException {
		int branchId = datasource.getBranchId();
		if (branchId == 0) {
			Integer copyId = getRenderMapping(branch).get(datasource.getId());
			if (copyId == null) {
				return datasource;
			}
			return copyId > 0 ? TransactionManager.getCurrentTransaction().getObject(Datasource.class, copyId) : null;
		}
		if (branchId == branch.getId()) {
			return datasource.isBranchDeleted() ? null : datasource;
		}
		return null;
	}

	/**
	 * Get the datasource belonging to the branch for modifying it or its entries. If the given (resolved) datasource belongs to the default branch,
	 * it will be copied into the branch (copy-on-write) including all its entries.
	 * @param branch branch
	 * @param resolved datasource, which was resolved with {@link #resolve(Branch, Datasource)}
	 * @return datasource belonging to the branch (not editable)
	 * @throws NodeException if the datasource is an internal datasource
	 */
	public static Datasource getForModification(Branch branch, Datasource resolved) throws NodeException {
		if (resolved.isInternal()) {
			throw BranchView.badRequest("datasource.branch.internal", Integer.toString(resolved.getId()));
		}
		if (resolved.getBranchId() != branch.getId()) {
			resolved = copyOnWrite(branch, resolved);
		}
		return resolved;
	}

	/**
	 * Translate the ID of an entry given for a datasource in the branch. If the datasource is a copy and the ID (local or global) belongs to an entry of the original,
	 * the local ID of the corresponding entry of the copy is returned. In all other cases, the ID is returned unchanged.
	 * @param resolved datasource, which was resolved with {@link #resolve(Branch, Datasource)}
	 * @param entryId entry ID (local or global)
	 * @return translated entry ID
	 * @throws NodeException
	 */
	public static String translateEntryId(Datasource resolved, String entryId) throws NodeException {
		if (resolved.getBranchOriginId() <= 0 || StringUtils.isBlank(entryId)) {
			return entryId;
		}
		DatasourceEntry entry = TransactionManager.getCurrentTransaction().getObject(DatasourceEntry.class, entryId);
		if (entry == null || entry.getDatasourceId() != resolved.getBranchOriginId()) {
			return entryId;
		}
		int originEntryId = entry.getId();
		return resolved.getEntries().stream().filter(e -> e.getBranchOriginId() == originEntryId).findFirst().map(e -> Integer.toString(e.getId()))
				.orElse(entryId);
	}

	/**
	 * Get the IDs of the constructs visible in the given branch, which use one of the given datasources in a part
	 * @param branch branch (null for the default branch)
	 * @param datasourceIds datasource IDs
	 * @return set of construct IDs
	 * @throws NodeException
	 */
	public static Set<Integer> getUsingConstructIds(Branch branch, Collection<Integer> datasourceIds) throws NodeException {
		Set<Integer> ids = datasourceIds.stream().filter(id -> id != null && id > 0).collect(Collectors.toSet());
		if (ids.isEmpty()) {
			return new HashSet<>();
		}
		Set<Integer> constructIds = DBUtils.select("SELECT DISTINCT construct_id id FROM part WHERE type_id IN (" + SELECT_PART_TYPES
				+ ") AND branch_deleted = 0 AND info_int IN (" + StringUtils.repeat("?", ",", ids.size()) + ")", ps -> {
					int index = 1;
					for (Integer id : ids) {
						ps.setInt(index++, id);
					}
				}, DBUtils.IDS);
		constructIds.retainAll(BranchView.getVisibleIds(C.Tables.CONSTRUCT, branch));
		return constructIds;
	}

	/**
	 * Delete the given datasource in the branch. Datasources created in the branch are removed,
	 * datasources of the default branch are marked as deleted in the branch.
	 * The caller must check that the datasource is not used by constructs visible in the branch.
	 * @param branch branch
	 * @param resolved datasource, which was resolved with {@link #resolve(Branch, Datasource)}
	 * @throws NodeException
	 */
	public static void delete(Branch branch, Datasource resolved) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		if (resolved.isInternal()) {
			throw BranchView.badRequest("datasource.branch.internal", Integer.toString(resolved.getId()));
		}
		if (resolved.getBranchId() == branch.getId()) {
			if (resolved.getBranchOriginId() == 0) {
				t.getObject(resolved, true).delete();
				return;
			}
			// the copy becomes the deletion marker, its entries are not needed anymore
			Datasource marker = t.getObject(resolved, true);
			marker.getEntries().clear();
			marker.setBranchDeleted(true);
			marker.save();
			rewriteParts(resolved.getId(), resolved.getBranchOriginId());
		} else {
			// create a deletion marker (without entries)
			Datasource marker = t.createObject(Datasource.class);
			copyFields(resolved, marker);
			marker.setBranchId(branch.getId());
			marker.setBranchOriginId(resolved.getId());
			marker.setBranchBaseHash(hash(resolved));
			marker.setBranchDeleted(true);
			marker.save();
		}
	}

	/**
	 * Reset the datasource in the branch to its state in the default branch:
	 * <ul>
	 * <li>Copies of modified datasources and deletion markers are removed, so the datasource of the default branch is visible in the branch again</li>
	 * <li>Datasources created in the branch are deleted, unless they are used by constructs visible in the branch</li>
	 * <li>Datasources, which were not modified in the branch, are not changed</li>
	 * </ul>
	 * Besides the edit permission on the branch (checked by the caller), resetting requires the view permission on the datasource of the default branch,
	 * or the delete permission on the datasource created in the branch.
	 * @param branch branch
	 * @param id ID (local or global) of the datasource of the default branch (also if it was deleted there) or of the datasource in the branch
	 * @throws NodeException
	 */
	public static void reset(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Pair<Datasource, Datasource> found = findInBranch(branch, id);
		Datasource origin = found.getLeft();
		Datasource row = found.getRight();

		if (row != null && row.getBranchOriginId() == 0) {
			// created in the branch, so resetting deletes it
			if (!t.getPermHandler().canDelete(row)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("datasource.nopermission", id), row, PermType.delete);
			}
			if (!getUsingConstructIds(branch, List.of(row.getId())).isEmpty()) {
				throw inUse();
			}
		} else {
			Datasource checked = origin != null ? origin : row;
			if (!t.getPermHandler().canView(checked)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("datasource.nopermission", id), checked, PermType.read);
			}
			if (row == null) {
				// not modified in the branch, nothing to reset
				return;
			}
			if (row.getBranchOriginId() > 0) {
				rewriteParts(row.getId(), row.getBranchOriginId());
			}
		}

		t.getObject(row, true).delete(true);
	}

	/**
	 * Keep the modified datasource in the branch, so that merging the branch will not report a conflict for it:
	 * <ul>
	 * <li>When the datasource was modified in the default branch after it was copied into the branch (merge conflict "modified"),
	 * the current state of the original becomes the new base of the copy. Merging will overwrite the modifications made in the default branch.
	 * Entries added to the original after it was copied are added to the copy, so they are kept. If such an entry has the dsid of an entry created
	 * in the branch, the entry created in the branch gets a new dsid.</li>
	 * <li>When the datasource was deleted in the default branch after it was copied into the branch (merge conflict "deleted"),
	 * the copy becomes a datasource created in the branch. Merging will create it in the default branch (with the ID of the copy).</li>
	 * </ul>
	 * Besides the edit permission on the branch (checked by the caller), keeping requires the edit permission on the original (if it still exists).
	 * @param branch branch
	 * @param id ID (local or global) of the datasource of the default branch (also if it was deleted there) or of the copy in the branch
	 * @return datasource in the branch
	 * @throws NodeException
	 */
	public static Datasource keep(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Pair<Datasource, Datasource> found = findInBranch(branch, id);
		Datasource origin = found.getLeft();
		Datasource row = found.getRight();

		if (row == null || row.getBranchOriginId() == 0) {
			throw BranchView.badRequest("datasource.keep.notmodified", id);
		}
		if (row.isBranchDeleted()) {
			throw BranchView.badRequest("datasource.keep.deleted", id);
		}

		if (origin == null) {
			// the original was deleted in the default branch, the copy becomes a datasource created in the branch.
			DBUtils.update("DELETE FROM " + C.Tables.DATASOURCE_VALUE_BRANCH_DELETED + " WHERE datasource_id = ?", row.getId());
			DBUtils.update("UPDATE " + C.Tables.DATASOURCE + " SET branch_origin_id = 0, branch_base_hash = '' WHERE id = ?", row.getId());
			DBUtils.update("UPDATE " + C.Tables.DATASOURCE_ENTRY + " SET branch_origin_id = 0 WHERE datasource_id = ?", row.getId());
			dirtCaches(row.getId());
		} else {
			if (!t.getPermHandler().canEdit(origin)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("datasource.nopermission", id), origin, PermType.update);
			}
			adoptNewEntries(row, origin);
			DBUtils.update("UPDATE " + C.Tables.DATASOURCE + " SET branch_base_hash = ? WHERE id = ?", hash(origin), row.getId());
			dirtCaches(row.getId());
		}

		return t.getObject(Datasource.class, row.getId());
	}

	/**
	 * Remove all datasources of the given branch (copies, datasources created in the branch and deletion markers).
	 * Parts referencing copies are changed to reference the originals. This must be called after the constructs of the branch were removed.
	 * @param branch branch
	 * @throws NodeException
	 */
	static void deleteAll(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		for (Datasource row : getBranchRows(branch)) {
			if (row.getBranchOriginId() > 0) {
				rewriteParts(row.getId(), row.getBranchOriginId());
			}
			t.getObject(row, true).delete(true);
		}
	}

	/**
	 * Check, whether the datasources of the given branch can be merged into the default branch (see {@link BranchMerge#merge(Branch)}).
	 * Nothing is changed.
	 * @param branch branch
	 * @return list of conflicts (empty, if the datasources can be merged)
	 * @throws NodeException if the current user is not allowed to merge a datasource
	 */
	static List<Conflict> checkMerge(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		List<Datasource> rows = getBranchRows(branch);

		for (Datasource row : rows) {
			checkMergePermission(row);
		}

		List<Conflict> conflicts = new ArrayList<>();
		List<Integer> overriddenIds = rows.stream().map(Datasource::getBranchOriginId).filter(id -> id > 0).collect(Collectors.toList());
		for (Datasource row : rows) {
			int conflictId = row.getBranchOriginId() > 0 ? row.getBranchOriginId() : row.getId();
			if (row.getBranchOriginId() > 0) {
				Datasource origin = t.getObject(Datasource.class, row.getBranchOriginId());
				if (origin == null) {
					conflicts.add(new Conflict(CONFLICT_TYPE, conflictId, row.getName(), Reason.deleted));
					continue;
				}
				if (!StringUtils.equals(hash(origin), row.getBranchBaseHash())) {
					conflicts.add(new Conflict(CONFLICT_TYPE, conflictId, origin.getName(), Reason.modified));
					continue;
				}
			}
			if (row.isBranchDeleted()) {
				// constructs visible in the branch are the constructs of the default branch after merging
				if (!getUsingConstructIds(branch, List.of(row.getId(), row.getBranchOriginId())).isEmpty()) {
					conflicts.add(new Conflict(CONFLICT_TYPE, conflictId, row.getName(), Reason.inuse));
				}
				continue;
			}
			if (isNameUsedInDefault(row.getName(), row.getBranchOriginId(), overriddenIds)) {
				conflicts.add(new Conflict(CONFLICT_TYPE, conflictId, row.getName(), Reason.duplicate));
			}
		}
		return conflicts;
	}

	/**
	 * Apply the datasources of the given branch to the default branch. This must only be called, when {@link #checkMerge(Branch)} did not detect conflicts
	 * (see {@link BranchMerge#merge(Branch)}). Parts referencing copies are changed to reference the originals.
	 * @param branch branch
	 * @return list of conflicts detected while applying (always empty, since duplicate names are detected by {@link #checkMerge(Branch)})
	 * @throws NodeException
	 */
	static List<Conflict> applyMerge(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		List<Datasource> rows = getBranchRows(branch);

		// datasources of the default branch, which will be deleted or get the data of their copies, get temporary names,
		// so that their names can be used by other datasources (deleting is done when the transaction is committed)
		List<Integer> originIds = rows.stream().map(Datasource::getBranchOriginId).filter(id -> id > 0).collect(Collectors.toList());
		for (Integer originId : originIds) {
			DBUtils.update("UPDATE " + C.Tables.DATASOURCE + " SET name = ? WHERE id = ?", TEMP_PREFIX + originId, originId);
			t.dirtObjectCache(Datasource.class, originId);
		}

		// apply deletions
		for (Datasource row : rows) {
			if (row.isBranchDeleted()) {
				rewriteParts(row.getId(), row.getBranchOriginId());
				t.getObject(Datasource.class, row.getBranchOriginId(), true).delete(true);
				t.getObject(row, true).delete(true);
			}
		}

		// apply modifications and creations
		for (Datasource row : rows) {
			if (row.isBranchDeleted()) {
				continue;
			}
			if (row.getBranchOriginId() > 0) {
				applyToOrigin(row);
				rewriteParts(row.getId(), row.getBranchOriginId());
				t.getObject(row, true).delete(true);
			} else {
				Datasource editable = t.getObject(row, true);
				editable.setBranchId(0);
				editable.save();
			}
		}
		return new ArrayList<>();
	}

	/**
	 * Calculate the hash of the given datasource (including its entries in their order)
	 * @param datasource datasource
	 * @return hash as hex string
	 * @throws NodeException
	 */
	public static String hash(Datasource datasource) throws NodeException {
		Map<String, Object> data = new LinkedHashMap<>();
		data.put("name", datasource.getName());
		data.put("sourceType", datasource.getSourceTypeVal());
		data.put("paramId", datasource.getParamId());
		List<Map<String, Object>> entries = new ArrayList<>();
		for (DatasourceEntry entry : datasource.getEntries()) {
			Map<String, Object> entryData = new LinkedHashMap<>();
			entryData.put("dsid", entry.getDsid());
			entryData.put("key", entry.getKey());
			entryData.put("value", entry.getValue());
			entries.add(entryData);
		}
		data.put("entries", entries);

		try {
			byte[] digest = MessageDigest.getInstance("SHA-256").digest(HASH_MAPPER.writeValueAsBytes(data));
			StringBuilder hex = new StringBuilder(digest.length * 2);
			for (byte b : digest) {
				hex.append(String.format("%02x", b));
			}
			return hex.toString();
		} catch (JsonProcessingException | NoSuchAlgorithmException e) {
			throw new NodeException("Error while calculating hash of " + datasource, e);
		}
	}

	/**
	 * Copy the given datasource of the default branch (including all its entries) into the branch
	 * @param branch branch
	 * @param origin datasource of the default branch
	 * @return copy
	 * @throws NodeException
	 */
	private static Datasource copyOnWrite(Branch branch, Datasource origin) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();

		Datasource copy = t.createObject(Datasource.class);
		copyFields(origin, copy);
		copy.setBranchId(branch.getId());
		copy.setBranchOriginId(origin.getId());
		copy.setBranchBaseHash(hash(origin));
		for (DatasourceEntry originEntry : origin.getEntries()) {
			copy.getEntries().add(copyEntry(originEntry, originEntry.getId()));
		}
		copy.save();

		if (logger.isDebugEnabled()) {
			logger.debug(String.format("Copied %s into %s as %s", origin, branch, copy));
		}
		return t.getObject(Datasource.class, copy.getId());
	}

	/**
	 * Create a new (unsaved) entry with dsid, key and value of the given entry
	 * @param source source entry
	 * @param branchOriginId ID of the original entry to be set (0 for none)
	 * @return new entry
	 * @throws NodeException
	 */
	private static DatasourceEntry copyEntry(DatasourceEntry source, int branchOriginId) throws NodeException {
		DatasourceEntry entry = TransactionManager.getCurrentTransaction().createObject(DatasourceEntry.class);
		entry.setDsid(source.getDsid());
		entry.setKey(source.getKey());
		entry.setValue(source.getValue());
		entry.setBranchOriginId(branchOriginId);
		return entry;
	}

	/**
	 * Copy name, source type and param ID
	 * @param source source
	 * @param target editable target
	 * @throws NodeException
	 */
	private static void copyFields(Datasource source, Datasource target) throws NodeException {
		target.setName(source.getName());
		target.setSourceType(source.getSourceType());
		target.setParamId(source.getParamId());
	}

	/**
	 * Apply the data and the entries of the given copy (in a branch) to its original in the default branch.
	 * Entries of the copy, which correspond to entries of the original, are applied to these entries (so they keep their IDs), entries created in the branch are created,
	 * entries deleted in the branch are deleted. The order of the entries is the order in the copy.
	 * @param copy copy in a branch
	 * @throws NodeException
	 */
	private static void applyToOrigin(Datasource copy) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Datasource origin = t.getObject(Datasource.class, copy.getBranchOriginId(), true);
		copyFields(copy, origin);

		List<DatasourceEntry> originEntries = origin.getEntries();
		Map<Integer, DatasourceEntry> originEntryMap = new HashMap<>();
		for (DatasourceEntry entry : originEntries) {
			originEntryMap.put(entry.getId(), entry);
		}

		List<DatasourceEntry> newEntries = new ArrayList<>();
		for (DatasourceEntry copyEntry : copy.getEntries()) {
			DatasourceEntry originEntry = originEntryMap.get(copyEntry.getBranchOriginId());
			if (originEntry != null) {
				originEntry.setKey(copyEntry.getKey());
				originEntry.setValue(copyEntry.getValue());
				newEntries.add(originEntry);
			} else {
				newEntries.add(copyEntry(copyEntry, 0));
			}
		}

		// entries of the original, which are not contained in the new list, are deleted when saving
		originEntries.clear();
		originEntries.addAll(newEntries);
		origin.save();
	}

	/**
	 * Add the entries, which were added to the original after it was copied into the branch, to the copy.
	 * Entries of the original, which were deleted in the branch, are recognized by the recorded deletions and are not added.
	 * If an added entry has the dsid of an entry created in the branch, the entry created in the branch gets a new dsid.
	 * @param copy copy in the branch
	 * @param origin original in the default branch
	 * @throws NodeException
	 */
	private static void adoptNewEntries(Datasource copy, Datasource origin) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Set<Integer> knownIds = new HashSet<>();
		knownIds.addAll(DBUtils.select("SELECT branch_origin_id id FROM " + C.Tables.DATASOURCE_ENTRY + " WHERE datasource_id = ? AND branch_origin_id > 0",
				ps -> ps.setInt(1, copy.getId()), DBUtils.IDS));
		knownIds.addAll(DBUtils.select("SELECT origin_entry_id id FROM " + C.Tables.DATASOURCE_VALUE_BRANCH_DELETED + " WHERE datasource_id = ?",
				ps -> ps.setInt(1, copy.getId()), DBUtils.IDS));
		List<DatasourceEntry> newOriginEntries = origin.getEntries().stream().filter(e -> !knownIds.contains(e.getId())).collect(Collectors.toList());
		if (newOriginEntries.isEmpty()) {
			return;
		}

		Datasource editable = t.getObject(copy, true);
		List<DatasourceEntry> entries = editable.getEntries();
		int maxDsid = entries.stream().mapToInt(DatasourceEntry::getDsid).max().orElse(0);
		maxDsid = Math.max(maxDsid, origin.getEntries().stream().mapToInt(DatasourceEntry::getDsid).max().orElse(0));
		// new dsids of entries created in the branch (the factory does not update the dsid of existing entries)
		Map<Integer, Integer> newDsids = new HashMap<>();
		for (DatasourceEntry originEntry : newOriginEntries) {
			for (DatasourceEntry entry : entries) {
				if (entry.getDsid() == originEntry.getDsid() && entry.getBranchOriginId() == 0) {
					entry.setDsid(++maxDsid);
					newDsids.put(entry.getId(), maxDsid);
				}
			}
			entries.add(copyEntry(originEntry, originEntry.getId()));
		}
		editable.save();
		for (Map.Entry<Integer, Integer> newDsid : newDsids.entrySet()) {
			DBUtils.update("UPDATE " + C.Tables.DATASOURCE_ENTRY + " SET dsid = ? WHERE id = ?", newDsid.getValue(), newDsid.getKey());
			t.dirtObjectCache(DatasourceEntry.class, newDsid.getKey());
		}
	}

	/**
	 * Change the parts (single select and multiselect), which reference the datasource with given ID, to reference the other datasource
	 * @param fromId ID of the currently referenced datasource
	 * @param toId ID of the datasource to be referenced
	 * @throws NodeException
	 */
	private static void rewriteParts(int fromId, int toId) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Set<Integer> partIds = DBUtils.select("SELECT id FROM part WHERE type_id IN (" + SELECT_PART_TYPES + ") AND info_int = ?", ps -> ps.setInt(1, fromId),
				DBUtils.IDS);
		if (partIds.isEmpty()) {
			return;
		}
		DBUtils.update("UPDATE part SET info_int = ? WHERE type_id IN (" + SELECT_PART_TYPES + ") AND info_int = ?", toId, fromId);
		for (Integer partId : partIds) {
			t.dirtObjectCache(Part.class, partId);
		}
	}

	/**
	 * Find the datasource in the branch
	 * @param branch branch
	 * @param id ID (local or global) of the datasource of the default branch or of the datasource in the branch.
	 * If the datasource of the default branch was deleted, its former local ID still finds the copy in the branch (merge conflicts of reason "deleted" contain this ID)
	 * @return pair of the datasource of the default branch (null if it was created in the branch or the original was deleted)
	 * and the datasource in the branch (null if it was not modified in the branch)
	 * @throws NodeException
	 * @throws EntityNotFoundException if the datasource does not exist or belongs to another branch
	 */
	private static Pair<Datasource, Datasource> findInBranch(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Datasource datasource = t.getObject(Datasource.class, id);
		if (datasource == null) {
			Datasource row = StringUtils.isNumeric(id) ? getBranchRow(branch, Integer.parseInt(id)) : null;
			if (row == null) {
				throw new EntityNotFoundException(I18NHelper.get("datasource.notfound", id));
			}
			return Pair.of(null, row);
		}
		if (datasource.getBranchId() == 0) {
			return Pair.of(datasource, getBranchRow(branch, datasource.getId()));
		}
		if (datasource.getBranchId() == branch.getId()) {
			Datasource origin = datasource.getBranchOriginId() > 0 ? t.getObject(Datasource.class, datasource.getBranchOriginId()) : null;
			return Pair.of(origin, datasource);
		}
		throw new EntityNotFoundException(I18NHelper.get("datasource.notfound", id));
	}

	/**
	 * Check whether the given name is used by a datasource in the default branch, which will still exist with this name after merging.
	 * @param name name
	 * @param originId ID of the original (which is excluded), 0 if none
	 * @param overriddenIds IDs of datasources, which are overridden in the branch (their names will be the names of the copies)
	 * @return true iff the name is used
	 * @throws NodeException
	 */
	private static boolean isNameUsedInDefault(String name, int originId, List<Integer> overriddenIds) throws NodeException {
		List<Integer> ids = DBUtils.select("SELECT id FROM " + C.Tables.DATASOURCE + " WHERE branch_id = 0 AND name = ? AND id != ?", ps -> {
			ps.setString(1, name);
			ps.setInt(2, originId);
		}, DBUtils.IDLIST);
		return ids.stream().anyMatch(id -> !overriddenIds.contains(id));
	}

	/**
	 * Check whether the current user is allowed to apply the modification of the given datasource in the branch to the default branch
	 * @param row datasource in the branch
	 * @throws NodeException if the permission is not granted
	 */
	private static void checkMergePermission(Datasource row) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		if (row.getBranchOriginId() > 0) {
			Datasource origin = t.getObject(Datasource.class, row.getBranchOriginId());
			if (origin == null) {
				// will be detected as conflict
				return;
			}
			boolean granted = row.isBranchDeleted() ? t.getPermHandler().canDelete(origin) : t.getPermHandler().canEdit(origin);
			if (!granted) {
				throw new InsufficientPrivilegesException(I18NHelper.get("datasource.nopermission", Integer.toString(origin.getId())), origin,
						row.isBranchDeleted() ? PermType.delete : PermType.update);
			}
		} else if (!t.getPermHandler().canCreate(null, Datasource.class, null)) {
			throw new InsufficientPrivilegesException(I18NHelper.get("datasource.nopermission", Integer.toString(row.getId())), row, PermType.create);
		}
	}

	/**
	 * Get all datasources (copies, new ones and deletion markers) of the given branch
	 * @param branch branch
	 * @return list of datasources
	 * @throws NodeException
	 */
	private static List<Datasource> getBranchRows(Branch branch) throws NodeException {
		List<Integer> ids = DBUtils.select("SELECT id FROM " + C.Tables.DATASOURCE + " WHERE branch_id = ? ORDER BY id", ps -> ps.setInt(1, branch.getId()),
				DBUtils.IDLIST);
		return TransactionManager.getCurrentTransaction().getObjects(Datasource.class, ids);
	}

	/**
	 * Get the datasource in the branch, which overrides the datasource with given ID
	 * @param branch branch
	 * @param originId ID of the datasource in the default branch
	 * @return datasource in the branch or null
	 * @throws NodeException
	 */
	private static Datasource getBranchRow(Branch branch, int originId) throws NodeException {
		Integer id = DBUtils.select("SELECT id FROM " + C.Tables.DATASOURCE + " WHERE branch_id = ? AND branch_origin_id = ?", ps -> {
			ps.setInt(1, branch.getId());
			ps.setInt(2, originId);
		}, rs -> rs.next() ? rs.getInt("id") : null);
		return id != null ? TransactionManager.getCurrentTransaction().getObject(Datasource.class, id) : null;
	}

	/**
	 * Remove the datasource with given ID and its entries from the object cache (after changing them with SQL statements)
	 * @param datasourceId ID of the datasource
	 * @throws NodeException
	 */
	private static void dirtCaches(int datasourceId) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		t.dirtObjectCache(Datasource.class, datasourceId);
		for (Integer entryId : DBUtils.select("SELECT id FROM " + C.Tables.DATASOURCE_ENTRY + " WHERE datasource_id = ?", ps -> ps.setInt(1, datasourceId),
				DBUtils.IDS)) {
			t.dirtObjectCache(DatasourceEntry.class, entryId);
		}
	}

	/**
	 * Create the exception for responding with 409, when a datasource is still used by constructs
	 * @return exception
	 */
	public static RestMappedException inUse() {
		return new RestMappedException(I18NHelper.get("datasource_delete_error")).setResponseCode(ResponseCode.INVALIDDATA).setStatus(Status.CONFLICT);
	}

	/**
	 * Get the mapping of the datasources of the default branch to their copies in the branch, which is used while rendering in the branch.
	 * The mapping is loaded once per transaction and branch, and stored as transaction attribute.
	 * @param branch branch
	 * @return map of IDs of overridden datasources to the IDs of the copies (0 for datasources deleted in the branch)
	 * @throws NodeException
	 */
	@SuppressWarnings("unchecked")
	private static Map<Integer, Integer> getRenderMapping(Branch branch) throws NodeException {
		Map<String, Object> attributes = TransactionManager.getCurrentTransaction().getAttributes();
		String key = DatasourceBranchHandler.class.getName() + ".renderMapping." + branch.getId();
		Map<Integer, Integer> mapping = (Map<Integer, Integer>) attributes.get(key);
		if (mapping == null) {
			Map<Integer, Integer> loaded = new HashMap<>();
			DBUtils.select("SELECT id, branch_origin_id, branch_deleted FROM " + C.Tables.DATASOURCE + " WHERE branch_id = ? AND branch_origin_id > 0",
					ps -> ps.setInt(1, branch.getId()), rs -> {
						while (rs.next()) {
							loaded.put(rs.getInt("branch_origin_id"), rs.getBoolean("branch_deleted") ? 0 : rs.getInt("id"));
						}
						return null;
					});
			mapping = loaded;
			attributes.put(key, mapping);
		}
		return mapping;
	}
}
