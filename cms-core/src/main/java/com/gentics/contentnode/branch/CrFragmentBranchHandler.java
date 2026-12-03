package com.gentics.contentnode.branch;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Comparator;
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
import com.gentics.contentnode.factory.C;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.factory.object.ContentRepositoryFactory;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.cr.CrFragment;
import com.gentics.contentnode.object.cr.CrFragmentEntry;
import com.gentics.contentnode.rest.exceptions.EntityNotFoundException;
import com.gentics.contentnode.rest.exceptions.InsufficientPrivilegesException;
import com.gentics.contentnode.rest.model.perm.PermType;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Conflict;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Reason;
import com.gentics.lib.log.NodeLogger;

/**
 * Handling of CR fragments in branches.<br>
 * CR fragments, which are modified in a branch, are stored as copies (including copies of all their entries) in the same tables as the
 * CR fragments of the default branch. The copies have the following properties set:
 * <ul>
 * <li><code>branch_id</code>: ID of the branch (0 for CR fragments of the default branch)</li>
 * <li><code>branch_origin_id</code>: ID of the CR fragment in the default branch, which is overridden by the copy (0 for CR fragments,
 * which were created in the branch)</li>
 * <li><code>branch_deleted</code>: flag for marking the original CR fragment as deleted in the branch</li>
 * <li><code>branch_base_hash</code>: hash of the original at the time the copy was made (used to detect conflicts when merging)</li>
 * </ul>
 * The entries of a copy have <code>branch_origin_id</code> set to the ID of the corresponding entry of the original.
 * Entries of the original, which were deleted in the copy, are recorded in the table <code>cr_fragment_entry_branch_deleted</code>.<br>
 * The assignments of CR fragments to ContentRepositories are not branched: they always reference CR fragments of the default branch,
 * so publishing uses the CR fragments of the default branch. While a branch is set into the transaction (e.g. when rendering the preview of a page
 * in a branch with a portal), the assigned CR fragments are substituted with their variants in the branch (see {@link #renderVariant(Branch, CrFragment)}).
 * Copies use the permissions of their originals.
 */
public final class CrFragmentBranchHandler {
	/**
	 * Object type used in merge conflicts
	 */
	public final static String CONFLICT_TYPE = "cr_fragment";

	/**
	 * Prefix for temporary names, which are set while merging, so that names can be swapped and reused.
	 * The prefix contains a control character, which is not allowed in regular names.
	 */
	private final static String TEMP_PREFIX = "\u0001merge-";

	/**
	 * Mapper used to serialize the data for calculating the hash
	 */
	private final static ObjectMapper HASH_MAPPER = new ObjectMapper();

	/**
	 * Logger
	 */
	private final static NodeLogger logger = NodeLogger.getNodeLogger(CrFragmentBranchHandler.class);

	/**
	 * Private constructor
	 */
	private CrFragmentBranchHandler() {
	}

	/**
	 * Resolve the given CR fragment for the branch:
	 * <ul>
	 * <li>Without branch, only CR fragments of the default branch are visible.</li>
	 * <li>For a CR fragment of the default branch, which is overridden in the branch, the copy in the branch is returned
	 * (or null, if it is marked as deleted).</li>
	 * <li>CR fragments of the branch are returned (unless marked as deleted).</li>
	 * <li>CR fragments of other branches are not visible.</li>
	 * </ul>
	 * @param branch branch (may be null for the default branch)
	 * @param fragment CR fragment (may be null)
	 * @return resolved CR fragment or null, if not visible
	 * @throws NodeException
	 */
	public static CrFragment resolve(Branch branch, CrFragment fragment) throws NodeException {
		if (fragment == null) {
			return null;
		}
		if (branch == null) {
			return fragment.getBranchId() == 0 ? fragment : null;
		}
		if (fragment.getBranchId() == 0) {
			CrFragment row = getBranchRow(branch, fragment.getId());
			if (row == null) {
				return fragment;
			}
			return row.isBranchDeleted() ? null : row;
		}
		if (fragment.getBranchId() == branch.getId()) {
			return fragment.isBranchDeleted() ? null : fragment;
		}
		return null;
	}

	/**
	 * Get the variant of the given CR fragment, which is used while the given branch is set into the transaction (see {@link BranchTrx}),
	 * e.g. for the entries of a ContentRepository, which are posted to a portal when rendering the preview of a page in the branch.
	 * The rules are the same as in {@link #resolve(Branch, CrFragment)}, but the lookup uses a mapping, which is loaded once per transaction.
	 * @param branch branch
	 * @param fragment CR fragment
	 * @return variant of the CR fragment in the branch, or null if it does not exist in the branch
	 * @throws NodeException
	 */
	public static CrFragment renderVariant(Branch branch, CrFragment fragment) throws NodeException {
		int branchId = fragment.getBranchId();
		if (branchId == 0) {
			Integer copyId = getRenderMapping(branch).get(fragment.getId());
			if (copyId == null) {
				return fragment;
			}
			return copyId > 0 ? TransactionManager.getCurrentTransaction().getObject(CrFragment.class, copyId) : null;
		}
		if (branchId == branch.getId()) {
			return fragment.isBranchDeleted() ? null : fragment;
		}
		return null;
	}

	/**
	 * Get the CR fragment belonging to the branch for modifying it or its entries. If the given (resolved) CR fragment belongs to the default branch,
	 * it will be copied into the branch (copy-on-write) including all its entries.
	 * @param branch branch
	 * @param resolved CR fragment, which was resolved with {@link #resolve(Branch, CrFragment)}
	 * @return CR fragment belonging to the branch (not editable)
	 * @throws NodeException
	 */
	public static CrFragment getForModification(Branch branch, CrFragment resolved) throws NodeException {
		if (resolved.getBranchId() != branch.getId()) {
			resolved = copyOnWrite(branch, resolved);
		}
		return resolved;
	}

	/**
	 * Translate the ID of an entry given for a CR fragment in the branch. If the CR fragment is a copy and the ID (local or global) belongs to an entry of the original,
	 * the local ID of the corresponding entry of the copy is returned. In all other cases, the ID is returned unchanged.
	 * @param resolved CR fragment, which was resolved with {@link #resolve(Branch, CrFragment)}
	 * @param entryId entry ID (local or global)
	 * @return translated entry ID
	 * @throws NodeException
	 */
	public static String translateEntryId(CrFragment resolved, String entryId) throws NodeException {
		if (resolved.getBranchOriginId() <= 0 || StringUtils.isBlank(entryId)) {
			return entryId;
		}
		CrFragmentEntry entry = TransactionManager.getCurrentTransaction().getObject(CrFragmentEntry.class, entryId);
		if (entry == null || entry.getCrFragmentId() != resolved.getBranchOriginId()) {
			return entryId;
		}
		int originEntryId = entry.getId();
		return resolved.getEntries().stream().filter(e -> e.getBranchOriginId() == originEntryId).findFirst().map(e -> Integer.toString(e.getId()))
				.orElse(entryId);
	}

	/**
	 * Delete the given CR fragment in the branch. CR fragments created in the branch are removed,
	 * CR fragments of the default branch are marked as deleted in the branch.
	 * @param branch branch
	 * @param resolved CR fragment, which was resolved with {@link #resolve(Branch, CrFragment)}
	 * @throws NodeException
	 */
	public static void delete(Branch branch, CrFragment resolved) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		if (resolved.getBranchId() == branch.getId()) {
			if (resolved.getBranchOriginId() == 0) {
				t.getObject(resolved, true).delete();
				return;
			}
			// the copy becomes the deletion marker, its entries are not needed anymore
			CrFragment marker = t.getObject(resolved, true);
			marker.getEntries().clear();
			marker.setBranchDeleted(true);
			marker.save();
		} else {
			// create a deletion marker (without entries)
			CrFragment marker = t.createObject(CrFragment.class);
			marker.setName(resolved.getName());
			marker.setBranchId(branch.getId());
			marker.setBranchOriginId(resolved.getId());
			marker.setBranchBaseHash(hash(resolved));
			marker.setBranchDeleted(true);
			marker.save();
		}
	}

	/**
	 * Reset the CR fragment in the branch to its state in the default branch:
	 * <ul>
	 * <li>Copies of modified CR fragments and deletion markers are removed, so the CR fragment of the default branch is visible in the branch again</li>
	 * <li>CR fragments created in the branch are deleted</li>
	 * <li>CR fragments, which were not modified in the branch, are not changed</li>
	 * </ul>
	 * Besides the edit permission on the branch (checked by the caller), resetting requires the view permission on the CR fragment of the default branch,
	 * or the delete permission on the CR fragment created in the branch.
	 * @param branch branch
	 * @param id ID (local or global) of the CR fragment of the default branch (also if it was deleted there) or of the CR fragment in the branch
	 * @throws NodeException
	 */
	public static void reset(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Pair<CrFragment, CrFragment> found = findInBranch(branch, id);
		CrFragment origin = found.getLeft();
		CrFragment row = found.getRight();

		if (row != null && row.getBranchOriginId() == 0) {
			// created in the branch, so resetting deletes it
			if (!t.getPermHandler().canDelete(row)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("cr_fragment.nopermission", id), row, PermType.delete);
			}
		} else {
			CrFragment checked = origin != null ? origin : row;
			if (!t.getPermHandler().canView(checked)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("cr_fragment.nopermission", id), checked, PermType.read);
			}
			if (row == null) {
				// not modified in the branch, nothing to reset
				return;
			}
		}

		t.getObject(row, true).delete(true);
	}

	/**
	 * Keep the modified CR fragment in the branch, so that merging the branch will not report a conflict for it:
	 * <ul>
	 * <li>When the CR fragment was modified in the default branch after it was copied into the branch (merge conflict "modified"),
	 * the current state of the original becomes the new base of the copy. Merging will overwrite the modifications made in the default branch.
	 * Entries added to the original after it was copied are added to the copy, so they are kept.</li>
	 * <li>When the CR fragment was deleted in the default branch after it was copied into the branch (merge conflict "deleted"),
	 * the copy becomes a CR fragment created in the branch (with its own permissions). Merging will create it in the default branch (with the ID of the copy).</li>
	 * </ul>
	 * Besides the edit permission on the branch (checked by the caller), keeping requires the edit permission on the original (if it still exists).
	 * @param branch branch
	 * @param id ID (local or global) of the CR fragment of the default branch (also if it was deleted there) or of the copy in the branch
	 * @return CR fragment in the branch
	 * @throws NodeException
	 */
	public static CrFragment keep(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Pair<CrFragment, CrFragment> found = findInBranch(branch, id);
		CrFragment origin = found.getLeft();
		CrFragment row = found.getRight();

		if (row == null || row.getBranchOriginId() == 0) {
			throw BranchView.badRequest("cr_fragment.keep.notmodified", id);
		}
		if (row.isBranchDeleted()) {
			throw BranchView.badRequest("cr_fragment.keep.deleted", id);
		}

		if (origin == null) {
			// the original was deleted in the default branch, the copy becomes a CR fragment created in the branch.
			DBUtils.update("DELETE FROM " + C.Tables.CR_FRAGMENT_ENTRY_BRANCH_DELETED + " WHERE cr_fragment_id = ?", row.getId());
			DBUtils.update("UPDATE " + C.Tables.CR_FRAGMENT + " SET branch_origin_id = 0, branch_base_hash = '' WHERE id = ?", row.getId());
			DBUtils.update("UPDATE " + C.Tables.CR_FRAGMENT_ENTRY + " SET branch_origin_id = 0 WHERE cr_fragment_id = ?", row.getId());
			dirtCaches(row.getId());
			ContentRepositoryFactory.setInitialPermissions(t.getObject(CrFragment.class, row.getId()), null);
		} else {
			if (!t.getPermHandler().canEdit(origin)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("cr_fragment.nopermission", id), origin, PermType.update);
			}
			adoptNewEntries(row, origin);
			DBUtils.update("UPDATE " + C.Tables.CR_FRAGMENT + " SET branch_base_hash = ? WHERE id = ?", hash(origin), row.getId());
			dirtCaches(row.getId());
		}

		return t.getObject(CrFragment.class, row.getId());
	}

	/**
	 * Remove all CR fragments of the given branch (copies, CR fragments created in the branch and deletion markers).
	 * @param branch branch
	 * @throws NodeException
	 */
	static void deleteAll(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		for (CrFragment row : getBranchRows(branch)) {
			t.getObject(row, true).delete(true);
		}
	}

	/**
	 * Check, whether the CR fragments of the given branch can be merged into the default branch (see {@link BranchMerge#merge(Branch)}).
	 * Nothing is changed.
	 * @param branch branch
	 * @return list of conflicts (empty, if the CR fragments can be merged)
	 * @throws NodeException if the current user is not allowed to merge a CR fragment
	 */
	static List<Conflict> checkMerge(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		List<CrFragment> rows = getBranchRows(branch);

		for (CrFragment row : rows) {
			checkMergePermission(row);
		}

		List<Conflict> conflicts = new ArrayList<>();
		List<Integer> overriddenIds = rows.stream().map(CrFragment::getBranchOriginId).filter(id -> id > 0).collect(Collectors.toList());
		for (CrFragment row : rows) {
			int conflictId = row.getBranchOriginId() > 0 ? row.getBranchOriginId() : row.getId();
			if (row.getBranchOriginId() > 0) {
				CrFragment origin = t.getObject(CrFragment.class, row.getBranchOriginId());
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
				continue;
			}
			if (isNameUsedInDefault(row.getName(), row.getBranchOriginId(), overriddenIds)) {
				conflicts.add(new Conflict(CONFLICT_TYPE, conflictId, row.getName(), Reason.duplicate));
			}
		}
		return conflicts;
	}

	/**
	 * Apply the CR fragments of the given branch to the default branch. This must only be called, when {@link #checkMerge(Branch)} did not detect conflicts
	 * (see {@link BranchMerge#merge(Branch)}). Modified CR fragments keep their IDs (so their assignments to ContentRepositories are kept),
	 * CR fragments created in the branch get the ID of the branch row.
	 * @param branch branch
	 * @return list of conflicts detected while applying (always empty, since duplicate names are detected by {@link #checkMerge(Branch)})
	 * @throws NodeException
	 */
	static List<Conflict> applyMerge(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		List<CrFragment> rows = getBranchRows(branch);

		// CR fragments of the default branch, which will be deleted or get the data of their copies, get temporary names,
		// so that their names can be used by other CR fragments (deleting is done when the transaction is committed)
		List<Integer> originIds = rows.stream().map(CrFragment::getBranchOriginId).filter(id -> id > 0).collect(Collectors.toList());
		for (Integer originId : originIds) {
			DBUtils.update("UPDATE " + C.Tables.CR_FRAGMENT + " SET name = ? WHERE id = ?", TEMP_PREFIX + originId, originId);
			t.dirtObjectCache(CrFragment.class, originId);
		}

		// apply deletions
		for (CrFragment row : rows) {
			if (row.isBranchDeleted()) {
				t.getObject(CrFragment.class, row.getBranchOriginId(), true).delete(true);
				t.getObject(row, true).delete(true);
			}
		}

		// apply modifications and creations
		for (CrFragment row : rows) {
			if (row.isBranchDeleted()) {
				continue;
			}
			if (row.getBranchOriginId() > 0) {
				applyToOrigin(row);
				t.getObject(row, true).delete(true);
			} else {
				CrFragment editable = t.getObject(row, true);
				editable.setBranchId(0);
				editable.save();
			}
		}
		return new ArrayList<>();
	}

	/**
	 * Calculate the hash of the given CR fragment (name and the data of the entries, ordered by entry ID)
	 * @param fragment CR fragment
	 * @return hash as hex string
	 * @throws NodeException
	 */
	public static String hash(CrFragment fragment) throws NodeException {
		Map<String, Object> data = new LinkedHashMap<>();
		data.put("name", fragment.getName());
		List<Map<String, Object>> entries = new ArrayList<>();
		List<CrFragmentEntry> sorted = new ArrayList<>(fragment.getEntries());
		sorted.sort(Comparator.comparing(CrFragmentEntry::getId));
		for (CrFragmentEntry entry : sorted) {
			Map<String, Object> entryData = new LinkedHashMap<>();
			entryData.put("id", entry.getId());
			entryData.put("tagname", entry.getTagname());
			entryData.put("mapname", entry.getMapname());
			entryData.put("objType", entry.getObjType());
			entryData.put("attributeType", entry.getAttributeTypeId());
			entryData.put("targetType", entry.getTargetType());
			entryData.put("multivalue", entry.isMultivalue());
			entryData.put("optimized", entry.isOptimized());
			entryData.put("filesystem", entry.isFilesystem());
			entryData.put("foreignlinkAttribute", entry.getForeignlinkAttribute());
			entryData.put("foreignlinkAttributeRule", entry.getForeignlinkAttributeRule());
			entryData.put("category", entry.getCategory());
			entryData.put("segmentfield", entry.isSegmentfield());
			entryData.put("displayfield", entry.isDisplayfield());
			entryData.put("urlfield", entry.isUrlfield());
			entryData.put("noIndex", entry.isNoIndex());
			entryData.put("elasticsearch", entry.getElasticsearch());
			entryData.put("micronodeFilter", entry.getMicronodeFilter());
			entryData.put("jsonSchemaFilter", entry.getJsonSchemaFilter());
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
			throw new NodeException("Error while calculating hash of " + fragment, e);
		}
	}

	/**
	 * Copy the given CR fragment of the default branch (including all its entries) into the branch
	 * @param branch branch
	 * @param origin CR fragment of the default branch
	 * @return copy
	 * @throws NodeException
	 */
	private static CrFragment copyOnWrite(Branch branch, CrFragment origin) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();

		CrFragment copy = t.createObject(CrFragment.class);
		copy.setName(origin.getName());
		copy.setBranchId(branch.getId());
		copy.setBranchOriginId(origin.getId());
		copy.setBranchBaseHash(hash(origin));
		for (CrFragmentEntry originEntry : origin.getEntries()) {
			copy.getEntries().add(copyEntry(originEntry, originEntry.getId()));
		}
		copy.save();

		if (logger.isDebugEnabled()) {
			logger.debug(String.format("Copied %s into %s as %s", origin, branch, copy));
		}
		return t.getObject(CrFragment.class, copy.getId());
	}

	/**
	 * Create a new (unsaved) entry with the data of the given entry
	 * @param source source entry
	 * @param branchOriginId ID of the original entry to be set (0 for none)
	 * @return new entry
	 * @throws NodeException
	 */
	private static CrFragmentEntry copyEntry(CrFragmentEntry source, int branchOriginId) throws NodeException {
		CrFragmentEntry entry = TransactionManager.getCurrentTransaction().createObject(CrFragmentEntry.class);
		copyEntryFields(source, entry);
		entry.setBranchOriginId(branchOriginId);
		return entry;
	}

	/**
	 * Copy all data of the source entry to the target entry. The setters are used (instead of updating the model), so that empty values are also copied.
	 * @param source source entry
	 * @param target editable target entry
	 * @throws NodeException
	 */
	private static void copyEntryFields(CrFragmentEntry source, CrFragmentEntry target) throws NodeException {
		target.setTagname(source.getTagname());
		target.setMapname(source.getMapname());
		target.setObjType(source.getObjType());
		target.setAttributeTypeId(source.getAttributeTypeId());
		target.setTargetType(source.getTargetType());
		target.setMultivalue(source.isMultivalue());
		target.setOptimized(source.isOptimized());
		target.setFilesystem(source.isFilesystem());
		target.setForeignlinkAttribute(source.getForeignlinkAttribute());
		target.setForeignlinkAttributeRule(source.getForeignlinkAttributeRule());
		target.setCategory(source.getCategory());
		target.setSegmentfield(source.isSegmentfield());
		target.setDisplayfield(source.isDisplayfield());
		target.setUrlfield(source.isUrlfield());
		target.setNoIndex(source.isNoIndex());
		target.setElasticsearch(source.getElasticsearch());
		target.setMicronodeFilter(source.getMicronodeFilter());
		target.setJSONSchemaFilter(source.getJsonSchemaFilter());
	}

	/**
	 * Apply the data and the entries of the given copy (in a branch) to its original in the default branch.
	 * Entries of the copy, which correspond to entries of the original, are applied to these entries (so they keep their IDs), entries created in the branch are created,
	 * entries deleted in the branch are deleted.
	 * @param copy copy in a branch
	 * @throws NodeException
	 */
	private static void applyToOrigin(CrFragment copy) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		CrFragment origin = t.getObject(CrFragment.class, copy.getBranchOriginId(), true);
		origin.setName(copy.getName());

		List<CrFragmentEntry> originEntries = origin.getEntries();
		Map<Integer, CrFragmentEntry> originEntryMap = new HashMap<>();
		for (CrFragmentEntry entry : originEntries) {
			originEntryMap.put(entry.getId(), entry);
		}

		List<CrFragmentEntry> newEntries = new ArrayList<>();
		for (CrFragmentEntry copyEntry : copy.getEntries()) {
			CrFragmentEntry originEntry = originEntryMap.get(copyEntry.getBranchOriginId());
			if (originEntry != null) {
				copyEntryFields(copyEntry, originEntry);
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
	 * @param copy copy in the branch
	 * @param origin original in the default branch
	 * @throws NodeException
	 */
	private static void adoptNewEntries(CrFragment copy, CrFragment origin) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Set<Integer> knownIds = new HashSet<>();
		knownIds.addAll(DBUtils.select("SELECT branch_origin_id id FROM " + C.Tables.CR_FRAGMENT_ENTRY + " WHERE cr_fragment_id = ? AND branch_origin_id > 0",
				ps -> ps.setInt(1, copy.getId()), DBUtils.IDS));
		knownIds.addAll(DBUtils.select("SELECT origin_entry_id id FROM " + C.Tables.CR_FRAGMENT_ENTRY_BRANCH_DELETED + " WHERE cr_fragment_id = ?",
				ps -> ps.setInt(1, copy.getId()), DBUtils.IDS));
		List<CrFragmentEntry> newOriginEntries = origin.getEntries().stream().filter(e -> !knownIds.contains(e.getId())).collect(Collectors.toList());
		if (newOriginEntries.isEmpty()) {
			return;
		}

		CrFragment editable = t.getObject(copy, true);
		for (CrFragmentEntry originEntry : newOriginEntries) {
			editable.getEntries().add(copyEntry(originEntry, originEntry.getId()));
		}
		editable.save();
	}

	/**
	 * Find the CR fragment in the branch
	 * @param branch branch
	 * @param id ID (local or global) of the CR fragment of the default branch or of the CR fragment in the branch.
	 * If the CR fragment of the default branch was deleted, its former local ID still finds the copy in the branch (merge conflicts of reason "deleted" contain this ID)
	 * @return pair of the CR fragment of the default branch (null if it was created in the branch or the original was deleted)
	 * and the CR fragment in the branch (null if it was not modified in the branch)
	 * @throws NodeException
	 * @throws EntityNotFoundException if the CR fragment does not exist or belongs to another branch
	 */
	private static Pair<CrFragment, CrFragment> findInBranch(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		CrFragment fragment = t.getObject(CrFragment.class, id);
		if (fragment == null) {
			CrFragment row = StringUtils.isNumeric(id) ? getBranchRow(branch, Integer.parseInt(id)) : null;
			if (row == null) {
				throw new EntityNotFoundException(I18NHelper.get("cr_fragment.notfound", id));
			}
			return Pair.of(null, row);
		}
		if (fragment.getBranchId() == 0) {
			return Pair.of(fragment, getBranchRow(branch, fragment.getId()));
		}
		if (fragment.getBranchId() == branch.getId()) {
			CrFragment origin = fragment.getBranchOriginId() > 0 ? t.getObject(CrFragment.class, fragment.getBranchOriginId()) : null;
			return Pair.of(origin, fragment);
		}
		throw new EntityNotFoundException(I18NHelper.get("cr_fragment.notfound", id));
	}

	/**
	 * Check whether the given name is used by a CR fragment in the default branch, which will still exist with this name after merging.
	 * @param name name
	 * @param originId ID of the original (which is excluded), 0 if none
	 * @param overriddenIds IDs of CR fragments, which are overridden in the branch (their names will be the names of the copies)
	 * @return true iff the name is used
	 * @throws NodeException
	 */
	private static boolean isNameUsedInDefault(String name, int originId, List<Integer> overriddenIds) throws NodeException {
		List<Integer> ids = DBUtils.select("SELECT id FROM " + C.Tables.CR_FRAGMENT + " WHERE branch_id = 0 AND name = ? AND id != ?", ps -> {
			ps.setString(1, name);
			ps.setInt(2, originId);
		}, DBUtils.IDLIST);
		return ids.stream().anyMatch(id -> !overriddenIds.contains(id));
	}

	/**
	 * Check whether the current user is allowed to apply the modification of the given CR fragment in the branch to the default branch
	 * @param row CR fragment in the branch
	 * @throws NodeException if the permission is not granted
	 */
	private static void checkMergePermission(CrFragment row) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		if (row.getBranchOriginId() > 0) {
			CrFragment origin = t.getObject(CrFragment.class, row.getBranchOriginId());
			if (origin == null) {
				// will be detected as conflict
				return;
			}
			boolean granted = row.isBranchDeleted() ? t.getPermHandler().canDelete(origin) : t.getPermHandler().canEdit(origin);
			if (!granted) {
				throw new InsufficientPrivilegesException(I18NHelper.get("cr_fragment.nopermission", Integer.toString(origin.getId())), origin,
						row.isBranchDeleted() ? PermType.delete : PermType.update);
			}
		} else if (!t.getPermHandler().canCreate(null, CrFragment.class, null)) {
			throw new InsufficientPrivilegesException(I18NHelper.get("cr_fragment.nopermission", Integer.toString(row.getId())), row, PermType.create);
		}
	}

	/**
	 * Get all CR fragments (copies, new ones and deletion markers) of the given branch
	 * @param branch branch
	 * @return list of CR fragments
	 * @throws NodeException
	 */
	private static List<CrFragment> getBranchRows(Branch branch) throws NodeException {
		List<Integer> ids = DBUtils.select("SELECT id FROM " + C.Tables.CR_FRAGMENT + " WHERE branch_id = ? ORDER BY id", ps -> ps.setInt(1, branch.getId()),
				DBUtils.IDLIST);
		return TransactionManager.getCurrentTransaction().getObjects(CrFragment.class, ids);
	}

	/**
	 * Get the CR fragment in the branch, which overrides the CR fragment with given ID
	 * @param branch branch
	 * @param originId ID of the CR fragment in the default branch
	 * @return CR fragment in the branch or null
	 * @throws NodeException
	 */
	private static CrFragment getBranchRow(Branch branch, int originId) throws NodeException {
		Integer id = DBUtils.select("SELECT id FROM " + C.Tables.CR_FRAGMENT + " WHERE branch_id = ? AND branch_origin_id = ?", ps -> {
			ps.setInt(1, branch.getId());
			ps.setInt(2, originId);
		}, rs -> rs.next() ? rs.getInt("id") : null);
		return id != null ? TransactionManager.getCurrentTransaction().getObject(CrFragment.class, id) : null;
	}

	/**
	 * Get the mapping of the CR fragments of the default branch to their copies in the branch, which is used while the branch is set into the transaction.
	 * The mapping is loaded once per transaction and branch, and stored as transaction attribute.
	 * @param branch branch
	 * @return map of IDs of overridden CR fragments to the IDs of the copies (0 for CR fragments deleted in the branch)
	 * @throws NodeException
	 */
	@SuppressWarnings("unchecked")
	private static Map<Integer, Integer> getRenderMapping(Branch branch) throws NodeException {
		Map<String, Object> attributes = TransactionManager.getCurrentTransaction().getAttributes();
		String key = CrFragmentBranchHandler.class.getName() + ".renderMapping." + branch.getId();
		Map<Integer, Integer> mapping = (Map<Integer, Integer>) attributes.get(key);
		if (mapping == null) {
			Map<Integer, Integer> loaded = new HashMap<>();
			DBUtils.select("SELECT id, branch_origin_id, branch_deleted FROM " + C.Tables.CR_FRAGMENT + " WHERE branch_id = ? AND branch_origin_id > 0",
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

	/**
	 * Remove the CR fragment with given ID and its entries from the object cache (after changing them with SQL statements)
	 * @param fragmentId ID of the CR fragment
	 * @throws NodeException
	 */
	private static void dirtCaches(int fragmentId) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		t.dirtObjectCache(CrFragment.class, fragmentId);
		for (Integer entryId : DBUtils.select("SELECT id FROM " + C.Tables.CR_FRAGMENT_ENTRY + " WHERE cr_fragment_id = ?", ps -> ps.setInt(1, fragmentId),
				DBUtils.IDS)) {
			t.dirtObjectCache(CrFragmentEntry.class, entryId);
		}
	}
}
