package com.gentics.contentnode.branch;

import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.DigestInputStream;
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
import com.gentics.contentnode.factory.object.PortalImplementationFactory;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.PortalImplementation;
import com.gentics.contentnode.object.PortalImplementationFile;
import com.gentics.contentnode.rest.exceptions.EntityNotFoundException;
import com.gentics.contentnode.rest.exceptions.InsufficientPrivilegesException;
import com.gentics.contentnode.rest.model.perm.PermType;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Conflict;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Reason;
import com.gentics.lib.log.NodeLogger;

/**
 * Handling of Portal Implementations in branches.<br>
 * Portal Implementations, which are modified in a branch, are stored as copies (including copies of all their files) in the same tables as the
 * Portal Implementations of the default branch. The copies have the following properties set:
 * <ul>
 * <li><code>branch_id</code>: ID of the branch (0 for Portal Implementations of the default branch)</li>
 * <li><code>branch_origin_id</code>: ID of the Portal Implementation in the default branch, which is overridden by the copy (0 for Portal Implementations,
 * which were created in the branch)</li>
 * <li><code>branch_deleted</code>: flag for marking the original Portal Implementation as deleted in the branch</li>
 * <li><code>branch_base_hash</code>: hash of the original at the time the copy was made (used to detect conflicts when merging)</li>
 * </ul>
 * The files of a copy have <code>branch_origin_id</code> set to the ID of the corresponding file of the original.
 * Files of the original, which were deleted in the copy, are recorded in the table <code>portal_implementation_file_branch_deleted</code>.<br>
 * Node assignments are not branched: they always refer to the Portal Implementations of the default branch, copies have the assignments of their originals.
 * Copies also use the permissions of their originals.
 */
public final class PortalImplementationBranchHandler {
	/**
	 * Object type used in merge conflicts
	 */
	public final static String CONFLICT_TYPE = "portalimplementation";

	/**
	 * Prefix for temporary values (of keywords, names and paths), which are set while merging, so that values can be swapped and reused.
	 * The prefix contains a control character, which is not allowed in regular values.
	 */
	private final static String TEMP_PREFIX = "\u0001merge-";

	/**
	 * Mapper used to serialize the data for calculating the hash
	 */
	private final static ObjectMapper HASH_MAPPER = new ObjectMapper();

	/**
	 * Logger
	 */
	private final static NodeLogger logger = NodeLogger.getNodeLogger(PortalImplementationBranchHandler.class);

	/**
	 * Private constructor
	 */
	private PortalImplementationBranchHandler() {
	}

	/**
	 * Resolve the given Portal Implementation for the branch:
	 * <ul>
	 * <li>Without branch, only Portal Implementations of the default branch are visible.</li>
	 * <li>For a Portal Implementation of the default branch, which is overridden in the branch, the copy in the branch is returned
	 * (or null, if it is marked as deleted).</li>
	 * <li>Portal Implementations of the branch are returned (unless marked as deleted).</li>
	 * <li>Portal Implementations of other branches are not visible.</li>
	 * </ul>
	 * @param branch branch (may be null for the default branch)
	 * @param impl Portal Implementation (may be null)
	 * @return resolved Portal Implementation or null, if not visible
	 * @throws NodeException
	 */
	public static PortalImplementation resolve(Branch branch, PortalImplementation impl) throws NodeException {
		if (impl == null) {
			return null;
		}
		if (branch == null) {
			return impl.getBranchId() == 0 ? impl : null;
		}
		if (impl.getBranchId() == 0) {
			PortalImplementation row = getBranchRow(branch, impl.getId());
			if (row == null) {
				return impl;
			}
			return row.isBranchDeleted() ? null : row;
		}
		if (impl.getBranchId() == branch.getId()) {
			return impl.isBranchDeleted() ? null : impl;
		}
		return null;
	}

	/**
	 * Get the Portal Implementation belonging to the branch for modifying it or its files. If the given (resolved) Portal Implementation belongs to the default branch,
	 * it will be copied into the branch (copy-on-write) including all its files.
	 * @param branch branch
	 * @param resolved Portal Implementation, which was resolved with {@link #resolve(Branch, PortalImplementation)}
	 * @return Portal Implementation belonging to the branch (not editable)
	 * @throws NodeException
	 */
	public static PortalImplementation getForModification(Branch branch, PortalImplementation resolved) throws NodeException {
		if (resolved.getBranchId() != branch.getId()) {
			resolved = copyOnWrite(branch, resolved);
		}
		return resolved;
	}

	/**
	 * Delete the given Portal Implementation in the branch. Portal Implementations created in the branch are removed,
	 * Portal Implementations of the default branch are marked as deleted in the branch.
	 * @param branch branch
	 * @param resolved Portal Implementation, which was resolved with {@link #resolve(Branch, PortalImplementation)}
	 * @throws NodeException
	 */
	public static void delete(Branch branch, PortalImplementation resolved) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		if (resolved.getBranchId() == branch.getId()) {
			if (resolved.getBranchOriginId() == 0) {
				t.getObject(resolved, true).delete();
				return;
			}
			// the copy becomes the deletion marker, its files are not needed anymore
			for (PortalImplementationFile file : resolved.getFiles(null)) {
				t.getObject(file, true).delete();
			}
			PortalImplementation marker = t.getObject(resolved, true);
			marker.setBranchDeleted(true);
			marker.save();
		} else {
			// create a deletion marker (without files)
			PortalImplementation marker = t.createObject(PortalImplementation.class);
			copyFields(resolved, marker);
			marker.setBranchId(branch.getId());
			marker.setBranchOriginId(resolved.getId());
			marker.setBranchBaseHash(hash(resolved));
			marker.setBranchDeleted(true);
			marker.save();
		}
	}

	/**
	 * Reset the Portal Implementation in the branch to its state in the default branch:
	 * <ul>
	 * <li>Copies of modified Portal Implementations and deletion markers are removed, so the Portal Implementation of the default branch is visible in the branch again</li>
	 * <li>Portal Implementations created in the branch are deleted</li>
	 * <li>Portal Implementations, which were not modified in the branch, are not changed</li>
	 * </ul>
	 * Besides the edit permission on the branch (checked by the caller), resetting requires the view permission on the Portal Implementation of the default branch,
	 * or the delete permission on the Portal Implementation created in the branch.
	 * @param branch branch
	 * @param id ID (local or global) of the Portal Implementation of the default branch (also if it was deleted there) or of the Portal Implementation in the branch
	 * @throws NodeException
	 */
	public static void reset(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Pair<PortalImplementation, PortalImplementation> found = findInBranch(branch, id);
		PortalImplementation origin = found.getLeft();
		PortalImplementation row = found.getRight();

		if (row != null && row.getBranchOriginId() == 0) {
			// created in the branch, so resetting deletes it
			if (!t.getPermHandler().canDelete(row)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("portal_implementation.nopermission", id), row, PermType.delete);
			}
		} else {
			PortalImplementation checked = origin != null ? origin : row;
			if (!t.getPermHandler().canView(checked)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("portal_implementation.nopermission", id), checked, PermType.read);
			}
			if (row == null) {
				// not modified in the branch, nothing to reset
				return;
			}
		}

		t.getObject(row, true).delete(true);
	}

	/**
	 * Keep the modified Portal Implementation in the branch, so that merging the branch will not report a conflict for it:
	 * <ul>
	 * <li>When the Portal Implementation was modified in the default branch after it was copied into the branch (merge conflict "modified"),
	 * the current state of the original becomes the new base of the copy. Merging will overwrite the modifications made in the default branch.
	 * Files added to the original after it was copied are added to the copy, so they are kept.</li>
	 * <li>When the Portal Implementation was deleted in the default branch after it was copied into the branch (merge conflict "deleted"),
	 * the copy becomes a Portal Implementation created in the branch. Merging will create it in the default branch (with the ID of the copy).</li>
	 * </ul>
	 * Besides the edit permission on the branch (checked by the caller), keeping requires the edit permission on the original (if it still exists).
	 * @param branch branch
	 * @param id ID (local or global) of the Portal Implementation of the default branch (also if it was deleted there) or of the copy in the branch
	 * @return Portal Implementation in the branch
	 * @throws NodeException
	 */
	public static PortalImplementation keep(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Pair<PortalImplementation, PortalImplementation> found = findInBranch(branch, id);
		PortalImplementation origin = found.getLeft();
		PortalImplementation row = found.getRight();

		if (row == null || row.getBranchOriginId() == 0) {
			throw BranchView.badRequest("portal_implementation.keep.notmodified", id);
		}
		if (row.isBranchDeleted()) {
			throw BranchView.badRequest("portal_implementation.keep.deleted", id);
		}

		if (origin == null) {
			// the original was deleted in the default branch, the copy becomes a Portal Implementation created in the branch.
			// Since the permissions of the original were removed with it, the copy gets the initial permissions
			DBUtils.update("DELETE FROM " + C.Tables.PORTAL_IMPLEMENTATION_FILE_BRANCH_DELETED + " WHERE portal_implementation_id = ?", row.getId());
			DBUtils.update("UPDATE " + C.Tables.PORTAL_IMPLEMENTATION + " SET branch_origin_id = 0, branch_base_hash = '' WHERE id = ?", row.getId());
			DBUtils.update("UPDATE " + C.Tables.PORTAL_IMPLEMENTATION_FILE + " SET branch_origin_id = 0 WHERE portal_implementation_id = ?", row.getId());
			dirtCaches(row.getId());
			PortalImplementationFactory.setInitialPermissions(t.getObject(PortalImplementation.class, row.getId()), null);
		} else {
			if (!t.getPermHandler().canEdit(origin)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("portal_implementation.nopermission", id), origin, PermType.update);
			}
			adoptNewFiles(row, origin);
			DBUtils.update("UPDATE " + C.Tables.PORTAL_IMPLEMENTATION + " SET branch_base_hash = ? WHERE id = ?", hash(origin), row.getId());
			dirtCaches(row.getId());
		}

		return t.getObject(PortalImplementation.class, row.getId());
	}

	/**
	 * Remove all Portal Implementations of the given branch (copies, Portal Implementations created in the branch and deletion markers)
	 * @param branch branch
	 * @throws NodeException
	 */
	static void deleteAll(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		for (PortalImplementation impl : getBranchRows(branch)) {
			t.getObject(impl, true).delete(true);
		}
	}

	/**
	 * Check, whether the Portal Implementations of the given branch can be merged into the default branch (see {@link BranchMerge#merge(Branch)}).
	 * Nothing is changed.
	 * @param branch branch
	 * @return list of conflicts (empty, if the Portal Implementations can be merged)
	 * @throws NodeException if the current user is not allowed to merge a Portal Implementation
	 */
	static List<Conflict> checkMerge(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		List<PortalImplementation> rows = getBranchRows(branch);

		for (PortalImplementation row : rows) {
			checkMergePermission(row);
		}

		List<Conflict> conflicts = new ArrayList<>();
		List<Integer> overriddenIds = rows.stream().map(PortalImplementation::getBranchOriginId).filter(id -> id > 0).collect(Collectors.toList());
		for (PortalImplementation row : rows) {
			int conflictId = row.getBranchOriginId() > 0 ? row.getBranchOriginId() : row.getId();
			if (row.getBranchOriginId() > 0) {
				PortalImplementation origin = t.getObject(PortalImplementation.class, row.getBranchOriginId());
				if (origin == null) {
					conflicts.add(new Conflict(CONFLICT_TYPE, conflictId, row.getKeyword(), Reason.deleted));
					continue;
				}
				if (!StringUtils.equals(hash(origin), row.getBranchBaseHash())) {
					conflicts.add(new Conflict(CONFLICT_TYPE, conflictId, origin.getKeyword(), Reason.modified));
					continue;
				}
			}
			if (row.isBranchDeleted()) {
				continue;
			}
			if (isUsedInDefault("keyword", row.getKeyword(), row.getBranchOriginId(), overriddenIds)
					|| isUsedInDefault("name", row.getName(), row.getBranchOriginId(), overriddenIds)) {
				conflicts.add(new Conflict(CONFLICT_TYPE, conflictId, row.getKeyword(), Reason.duplicate));
			}
		}
		return conflicts;
	}

	/**
	 * Apply the Portal Implementations of the given branch to the default branch. This must only be called, when {@link #checkMerge(Branch)} did not detect conflicts
	 * (see {@link BranchMerge#merge(Branch)}).
	 * @param branch branch
	 * @return list of conflicts detected while applying (always empty, since duplicate keywords and names are detected by {@link #checkMerge(Branch)})
	 * @throws NodeException
	 */
	static List<Conflict> applyMerge(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		List<PortalImplementation> rows = getBranchRows(branch);

		// Portal Implementations of the default branch, which will be deleted or get the data of their copies, get temporary keywords and names,
		// so that their keywords and names can be used by other Portal Implementations (deleting is done when the transaction is committed)
		List<Integer> originIds = rows.stream().map(PortalImplementation::getBranchOriginId).filter(id -> id > 0).collect(Collectors.toList());
		for (Integer originId : originIds) {
			DBUtils.update("UPDATE " + C.Tables.PORTAL_IMPLEMENTATION + " SET keyword = ?, name = ? WHERE id = ?", TEMP_PREFIX + originId, TEMP_PREFIX + originId,
					originId);
			t.dirtObjectCache(PortalImplementation.class, originId);
		}

		// apply deletions
		for (PortalImplementation row : rows) {
			if (row.isBranchDeleted()) {
				t.getObject(PortalImplementation.class, row.getBranchOriginId(), true).delete(true);
				t.getObject(row, true).delete(true);
			}
		}

		// apply modifications and creations
		for (PortalImplementation row : rows) {
			if (row.isBranchDeleted()) {
				continue;
			}
			if (row.getBranchOriginId() > 0) {
				applyToOrigin(row);
				t.getObject(row, true).delete(true);
			} else {
				PortalImplementation editable = t.getObject(row, true);
				editable.setBranchId(0);
				editable.save();
			}
		}
		return new ArrayList<>();
	}

	/**
	 * Calculate the hash of the given Portal Implementation (including its files). Metadata (creator, editor, timestamps) is not included.
	 * @param impl Portal Implementation
	 * @return hash as hex string
	 * @throws NodeException
	 */
	public static String hash(PortalImplementation impl) throws NodeException {
		Map<String, Object> data = new LinkedHashMap<>();
		data.put("keyword", impl.getKeyword());
		data.put("name", impl.getName());
		data.put("description", impl.getDescription());
		data.put("type", impl.getType() != null ? impl.getType().name() : null);
		List<Map<String, Object>> files = new ArrayList<>();
		List<PortalImplementationFile> sortedFiles = new ArrayList<>(impl.getFiles(null));
		sortedFiles.sort(Comparator.comparing(PortalImplementationFile::getPath));
		for (PortalImplementationFile file : sortedFiles) {
			Map<String, Object> fileData = new LinkedHashMap<>();
			fileData.put("path", file.getPath());
			fileData.put("mimetype", file.getMimetype());
			fileData.put("contents", contentHash(file));
			files.add(fileData);
		}
		data.put("files", files);

		try {
			return toHex(MessageDigest.getInstance("SHA-256").digest(HASH_MAPPER.writeValueAsBytes(data)));
		} catch (JsonProcessingException | NoSuchAlgorithmException e) {
			throw new NodeException("Error while calculating hash of " + impl, e);
		}
	}

	/**
	 * Copy the given Portal Implementation of the default branch (including all its files) into the branch
	 * @param branch branch
	 * @param origin Portal Implementation of the default branch
	 * @return copy
	 * @throws NodeException
	 */
	private static PortalImplementation copyOnWrite(Branch branch, PortalImplementation origin) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();

		PortalImplementation copy = t.createObject(PortalImplementation.class);
		copyFields(origin, copy);
		copy.setBranchId(branch.getId());
		copy.setBranchOriginId(origin.getId());
		copy.setBranchBaseHash(hash(origin));
		copy.save();

		for (PortalImplementationFile originFile : origin.getFiles(null)) {
			copyFile(originFile, copy.getId(), originFile.getId());
		}

		if (logger.isDebugEnabled()) {
			logger.debug(String.format("Copied %s into %s as %s", origin, branch, copy));
		}
		return t.getObject(PortalImplementation.class, copy.getId());
	}

	/**
	 * Copy the given file (with path, mimetype and contents) into the Portal Implementation with given ID
	 * @param source source file
	 * @param targetImplId ID of the target Portal Implementation
	 * @param branchOriginId ID of the original file to be set (0 for none)
	 * @throws NodeException
	 */
	private static void copyFile(PortalImplementationFile source, int targetImplId, int branchOriginId) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		PortalImplementationFile file = t.createObject(PortalImplementationFile.class);
		file.setPortalImplementationId(targetImplId);
		file.setBranchOriginId(branchOriginId);
		file.setPath(source.getPath());
		file.setMimetype(source.getMimetype());
		setContents(file, source);
		file.save();
	}

	/**
	 * Set the contents of the source file into the (editable) target file
	 * @param target target file
	 * @param source source file
	 * @throws NodeException
	 */
	private static void setContents(PortalImplementationFile target, PortalImplementationFile source) throws NodeException {
		java.io.File binFile = source.getBinFile();
		if (!binFile.exists()) {
			logger.warn(String.format("Contents of %s not found in %s, copy will be empty", source, binFile.getAbsolutePath()));
			return;
		}
		try (InputStream in = new FileInputStream(binFile)) {
			target.setContents(in);
		} catch (IOException e) {
			throw new NodeException("Error while copying contents of " + source, e);
		}
	}

	/**
	 * Copy keyword, name, description and type
	 * @param source source
	 * @param target editable target
	 * @throws NodeException
	 */
	private static void copyFields(PortalImplementation source, PortalImplementation target) throws NodeException {
		target.setKeyword(source.getKeyword());
		target.setName(source.getName());
		target.setDescription(source.getDescription());
		target.setType(source.getType());
	}

	/**
	 * Apply the data and the files of the given copy (in a branch) to its original in the default branch.
	 * Files of the copy, which correspond to files of the original, are applied to these files (so they keep their IDs), files created in the branch are created,
	 * files deleted in the branch are deleted.
	 * @param copy copy in a branch
	 * @throws NodeException
	 */
	private static void applyToOrigin(PortalImplementation copy) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		PortalImplementation origin = t.getObject(PortalImplementation.class, copy.getBranchOriginId(), true);
		copyFields(copy, origin);
		origin.save();

		Map<Integer, PortalImplementationFile> originFiles = new HashMap<>();
		for (PortalImplementationFile file : origin.getFiles(null)) {
			originFiles.put(file.getId(), file);
		}
		List<PortalImplementationFile> copyFiles = copy.getFiles(null);
		Set<Integer> mappedIds = new HashSet<>();
		for (PortalImplementationFile file : copyFiles) {
			if (originFiles.containsKey(file.getBranchOriginId())) {
				mappedIds.add(file.getBranchOriginId());
			}
		}

		// files of the original, which will be deleted or moved, get temporary paths, so that their paths can be used by other files
		for (PortalImplementationFile originFile : originFiles.values()) {
			DBUtils.update("UPDATE " + C.Tables.PORTAL_IMPLEMENTATION_FILE + " SET path = ? WHERE id = ?", TEMP_PREFIX + originFile.getId(), originFile.getId());
			t.dirtObjectCache(PortalImplementationFile.class, originFile.getId());
		}

		// delete the files of the original, which were deleted in the branch
		for (PortalImplementationFile originFile : originFiles.values()) {
			if (!mappedIds.contains(originFile.getId())) {
				t.getObject(PortalImplementationFile.class, originFile.getId(), true).delete();
			}
		}

		// apply the files of the copy
		for (PortalImplementationFile copyFile : copyFiles) {
			PortalImplementationFile originFile = originFiles.get(copyFile.getBranchOriginId());
			if (originFile != null) {
				PortalImplementationFile editable = t.getObject(PortalImplementationFile.class, originFile.getId(), true);
				editable.setPath(copyFile.getPath());
				editable.setMimetype(copyFile.getMimetype());
				if (!StringUtils.equals(contentHash(copyFile), contentHash(originFile))) {
					setContents(editable, copyFile);
				}
				editable.save();
			} else {
				copyFile(copyFile, origin.getId(), 0);
			}
		}
	}

	/**
	 * Add the files, which were added to the original after it was copied into the branch, to the copy.
	 * Files of the original, which were deleted in the branch, are recognized by the recorded deletions and are not added.
	 * @param copy copy in the branch
	 * @param origin original in the default branch
	 * @throws NodeException
	 */
	private static void adoptNewFiles(PortalImplementation copy, PortalImplementation origin) throws NodeException {
		Set<Integer> knownIds = new HashSet<>();
		knownIds.addAll(DBUtils.select("SELECT branch_origin_id id FROM " + C.Tables.PORTAL_IMPLEMENTATION_FILE + " WHERE portal_implementation_id = ? AND branch_origin_id > 0",
				ps -> ps.setInt(1, copy.getId()), DBUtils.IDS));
		knownIds.addAll(DBUtils.select("SELECT origin_file_id id FROM " + C.Tables.PORTAL_IMPLEMENTATION_FILE_BRANCH_DELETED + " WHERE portal_implementation_id = ?",
				ps -> ps.setInt(1, copy.getId()), DBUtils.IDS));
		for (PortalImplementationFile originFile : origin.getFiles(null)) {
			if (!knownIds.contains(originFile.getId())) {
				copyFile(originFile, copy.getId(), originFile.getId());
			}
		}
	}

	/**
	 * Find the Portal Implementation in the branch
	 * @param branch branch
	 * @param id ID (local or global) of the Portal Implementation of the default branch or of the Portal Implementation in the branch.
	 * If the Portal Implementation of the default branch was deleted, its former local ID still finds the copy in the branch (merge conflicts of reason "deleted" contain this ID)
	 * @return pair of the Portal Implementation of the default branch (null if it was created in the branch or the original was deleted)
	 * and the Portal Implementation in the branch (null if it was not modified in the branch)
	 * @throws NodeException
	 * @throws EntityNotFoundException if the Portal Implementation does not exist or belongs to another branch
	 */
	private static Pair<PortalImplementation, PortalImplementation> findInBranch(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		PortalImplementation impl = t.getObject(PortalImplementation.class, id);
		if (impl == null) {
			PortalImplementation row = StringUtils.isNumeric(id) ? getBranchRow(branch, Integer.parseInt(id)) : null;
			if (row == null) {
				throw new EntityNotFoundException(I18NHelper.get("portal_implementation.notfound", id));
			}
			return Pair.of(null, row);
		}
		if (impl.getBranchId() == 0) {
			return Pair.of(impl, getBranchRow(branch, impl.getId()));
		}
		if (impl.getBranchId() == branch.getId()) {
			PortalImplementation origin = impl.getBranchOriginId() > 0 ? t.getObject(PortalImplementation.class, impl.getBranchOriginId()) : null;
			return Pair.of(origin, impl);
		}
		throw new EntityNotFoundException(I18NHelper.get("portal_implementation.notfound", id));
	}

	/**
	 * Check whether the given value of the attribute is used by a Portal Implementation in the default branch, which will still exist with this value after merging.
	 * @param attribute attribute (column)
	 * @param value value
	 * @param originId ID of the original (which is excluded), 0 if none
	 * @param overriddenIds IDs of Portal Implementations, which are overridden in the branch (their values will be the values of the copies)
	 * @return true iff the value is used
	 * @throws NodeException
	 */
	private static boolean isUsedInDefault(String attribute, String value, int originId, List<Integer> overriddenIds) throws NodeException {
		List<Integer> ids = DBUtils.select("SELECT id FROM " + C.Tables.PORTAL_IMPLEMENTATION + " WHERE branch_id = 0 AND " + attribute + " = ? AND id != ?", ps -> {
			ps.setString(1, value);
			ps.setInt(2, originId);
		}, DBUtils.IDLIST);
		return ids.stream().anyMatch(id -> !overriddenIds.contains(id));
	}

	/**
	 * Check whether the current user is allowed to apply the modification of the given Portal Implementation in the branch to the default branch
	 * @param row Portal Implementation in the branch
	 * @throws NodeException if the permission is not granted
	 */
	private static void checkMergePermission(PortalImplementation row) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		if (row.getBranchOriginId() > 0) {
			PortalImplementation origin = t.getObject(PortalImplementation.class, row.getBranchOriginId());
			if (origin == null) {
				// will be detected as conflict
				return;
			}
			boolean granted = row.isBranchDeleted() ? t.getPermHandler().canDelete(origin) : t.getPermHandler().canEdit(origin);
			if (!granted) {
				throw new InsufficientPrivilegesException(I18NHelper.get("portal_implementation.nopermission", Integer.toString(origin.getId())), origin,
						row.isBranchDeleted() ? PermType.delete : PermType.update);
			}
		} else if (!t.getPermHandler().canCreate(null, PortalImplementation.class, null)) {
			throw new InsufficientPrivilegesException(I18NHelper.get("portal_implementation.nopermission", Integer.toString(row.getId())), row, PermType.create);
		}
	}

	/**
	 * Get all Portal Implementations (copies, new ones and deletion markers) of the given branch
	 * @param branch branch
	 * @return list of Portal Implementations
	 * @throws NodeException
	 */
	private static List<PortalImplementation> getBranchRows(Branch branch) throws NodeException {
		List<Integer> ids = DBUtils.select("SELECT id FROM " + C.Tables.PORTAL_IMPLEMENTATION + " WHERE branch_id = ? ORDER BY id", ps -> ps.setInt(1, branch.getId()),
				DBUtils.IDLIST);
		return TransactionManager.getCurrentTransaction().getObjects(PortalImplementation.class, ids);
	}

	/**
	 * Get the Portal Implementation in the branch, which overrides the Portal Implementation with given ID
	 * @param branch branch
	 * @param originId ID of the Portal Implementation in the default branch
	 * @return Portal Implementation in the branch or null
	 * @throws NodeException
	 */
	private static PortalImplementation getBranchRow(Branch branch, int originId) throws NodeException {
		Integer id = DBUtils.select("SELECT id FROM " + C.Tables.PORTAL_IMPLEMENTATION + " WHERE branch_id = ? AND branch_origin_id = ?", ps -> {
			ps.setInt(1, branch.getId());
			ps.setInt(2, originId);
		}, rs -> rs.next() ? rs.getInt("id") : null);
		return id != null ? TransactionManager.getCurrentTransaction().getObject(PortalImplementation.class, id) : null;
	}

	/**
	 * Remove the Portal Implementation with given ID and its files from the object cache (after changing them with SQL statements)
	 * @param implId ID of the Portal Implementation
	 * @throws NodeException
	 */
	private static void dirtCaches(int implId) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		t.dirtObjectCache(PortalImplementation.class, implId);
		for (Integer fileId : DBUtils.select("SELECT id FROM " + C.Tables.PORTAL_IMPLEMENTATION_FILE + " WHERE portal_implementation_id = ?",
				ps -> ps.setInt(1, implId), DBUtils.IDS)) {
			t.dirtObjectCache(PortalImplementationFile.class, fileId);
		}
	}

	/**
	 * Calculate the SHA-256 hash of the contents of the given file
	 * @param file file
	 * @return hash as hex string (empty, if the contents do not exist)
	 * @throws NodeException
	 */
	private static String contentHash(PortalImplementationFile file) throws NodeException {
		java.io.File binFile = file.getBinFile();
		if (!binFile.exists()) {
			return "";
		}
		try (DigestInputStream in = new DigestInputStream(new FileInputStream(binFile), MessageDigest.getInstance("SHA-256"))) {
			in.transferTo(java.io.OutputStream.nullOutputStream());
			return toHex(in.getMessageDigest().digest());
		} catch (IOException | NoSuchAlgorithmException e) {
			throw new NodeException("Error while calculating hash of contents of " + file, e);
		}
	}

	/**
	 * Convert the given bytes into a hex string
	 * @param bytes bytes
	 * @return hex string
	 */
	private static String toHex(byte[] bytes) {
		StringBuilder hex = new StringBuilder(bytes.length * 2);
		for (byte b : bytes) {
			hex.append(String.format("%02x", b));
		}
		return hex.toString();
	}
}
