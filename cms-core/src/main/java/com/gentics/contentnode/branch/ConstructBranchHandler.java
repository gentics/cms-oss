package com.gentics.contentnode.branch;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.stream.Collectors;

import jakarta.ws.rs.core.Response.Status;

import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.tuple.Pair;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.MapperFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.gentics.api.lib.etc.ObjectTransformer;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.exception.EntityInUseException;
import com.gentics.contentnode.exception.RestMappedException;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.Construct;
import com.gentics.contentnode.object.Node;
import com.gentics.contentnode.object.Part;
import com.gentics.contentnode.perm.PermHandler.ObjectPermission;
import com.gentics.contentnode.rest.exceptions.EntityNotFoundException;
import com.gentics.contentnode.rest.exceptions.InsufficientPrivilegesException;
import com.gentics.contentnode.rest.model.RegexModel;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Conflict;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Reason;
import com.gentics.contentnode.rest.model.response.Message;
import com.gentics.contentnode.rest.model.response.ResponseCode;
import com.gentics.contentnode.rest.model.response.ResponseInfo;
import com.gentics.contentnode.rest.resource.parameter.BranchParameterBean;
import com.gentics.contentnode.rest.util.MiscUtils;
import com.gentics.lib.log.NodeLogger;

/**
 * Handling of constructs in branches.<br>
 * Constructs, which are modified in a branch, are stored as copies (with their own parts) in the same table as the constructs of the default branch.
 * The copies have the following properties set:
 * <ul>
 * <li><code>branch_id</code>: ID of the branch (0 for constructs of the default branch)</li>
 * <li><code>branch_origin_id</code>: ID of the construct in the default branch, which is overridden by the copy (0 for constructs, which were created in the branch)</li>
 * <li><code>branch_deleted</code>: flag for marking the original construct as deleted in the branch</li>
 * <li><code>branch_base_hash</code>: hash of the original construct at the time the copy was made (used to detect conflicts when merging)</li>
 * </ul>
 * The parts of a copy have <code>branch_origin_id</code> set to the ID of the corresponding part of the original construct.
 * The view of a branch contains all constructs of the default branch, which are not overridden in the branch, and all constructs of the branch, which are not marked as deleted.
 */
public final class ConstructBranchHandler {
	/**
	 * Object type used in merge conflicts
	 */
	public final static String CONFLICT_TYPE = "construct";

	/**
	 * SQL Statement to select the IDs of the constructs visible in a branch (parameters: branch ID, branch ID)
	 */
	private final static String VIEW_SQL = "SELECT id FROM construct WHERE (branch_id = ? AND branch_deleted = 0) OR (branch_id = 0 AND id NOT IN (SELECT branch_origin_id FROM construct WHERE branch_id = ?))";

	/**
	 * Mapper used to serialize constructs for calculating the hash (with deterministic ordering of properties and map entries)
	 */
	private final static ObjectMapper HASH_MAPPER = JsonMapper.builder().enable(MapperFeature.SORT_PROPERTIES_ALPHABETICALLY)
			.enable(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS).build();

	/**
	 * Logger
	 */
	private final static NodeLogger logger = NodeLogger.getNodeLogger(ConstructBranchHandler.class);

	/**
	 * Private constructor
	 */
	private ConstructBranchHandler() {
	}

	/**
	 * Get the SQL restriction (and its parameters) for the construct table, which selects all constructs, that are visible in the given branch, excluding
	 * the construct with the given ID and its original. This is used to make names and keywords unique within the view of a branch.
	 * @param branchId branch ID (0 for the default branch)
	 * @param ownId ID of the construct, which shall be excluded (-1 for new constructs)
	 * @param originId ID of the original construct, which shall also be excluded (0 if none)
	 * @return pair of SQL restriction (without "WHERE") and parameters
	 */
	public static Pair<String, Object[]> getViewRestriction(int branchId, int ownId, int originId) {
		if (branchId <= 0) {
			return Pair.of("id != ? AND branch_id = 0", new Object[] { ownId });
		} else {
			return Pair.of(
					"id != ? AND id != ? AND ((branch_id = ? AND branch_deleted = 0) OR (branch_id = 0 AND id NOT IN (SELECT branch_origin_id FROM construct WHERE branch_id = ?)))",
					new Object[] { ownId, originId, branchId, branchId });
		}
	}

	/**
	 * Get the branch selected with the given parameter bean and check the given permission on it.
	 * The branch is identified by local ID, global ID or name (in this order, like in PackageResourceImpl.getContentRepository()).
	 * @param branchParam parameter bean (may be null)
	 * @param perm permission to check
	 * @return branch or null, if no branch was selected
	 * @throws NodeException if the branch does not exist or the permission is not granted
	 */
	public static Branch getBranch(BranchParameterBean branchParam, ObjectPermission perm) throws NodeException {
		if (branchParam == null || StringUtils.isBlank(branchParam.branch)) {
			return null;
		}
		String idOrName = branchParam.branch;
		if (TransactionManager.getCurrentTransaction().getObject(Branch.class, idOrName) == null) {
			String name = idOrName;
			int idByName = DBUtils.select("SELECT id FROM branch WHERE name = ?", ps -> ps.setString(1, name), DBUtils.firstInt("id"));
			if (idByName > 0) {
				idOrName = Integer.toString(idByName);
			}
		}
		// if neither found by ID nor by name, this throws the "not found" error with the given value
		return MiscUtils.load(Branch.class, idOrName, perm);
	}

	/**
	 * Get all constructs visible in the given branch
	 * @param branch branch
	 * @return list of constructs
	 * @throws NodeException
	 */
	public static List<Construct> getView(Branch branch) throws NodeException {
		List<Integer> ids = DBUtils.select(VIEW_SQL, ps -> {
			ps.setInt(1, branch.getId());
			ps.setInt(2, branch.getId());
		}, DBUtils.IDLIST);
		return TransactionManager.getCurrentTransaction().getObjects(Construct.class, ids);
	}

	/**
	 * Get the variant of the given construct, which is used while the given branch is set into the transaction (see {@link BranchTrx}).
	 * The rules are the same as in {@link #resolve(Branch, Construct)}, but the lookup uses the {@link RenderMapping} of the transaction.
	 * @param branch branch
	 * @param construct construct
	 * @return variant of the construct in the branch, or null if it does not exist in the branch
	 * @throws NodeException
	 */
	public static Construct renderVariant(Branch branch, Construct construct) throws NodeException {
		int branchId = construct.getBranchId();
		if (branchId == 0) {
			Integer copyId = getRenderMapping(branch).constructCopies.get(construct.getId());
			if (copyId == null) {
				return construct;
			}
			return copyId > 0 ? TransactionManager.getCurrentTransaction().getObject(Construct.class, copyId) : null;
		}
		if (branchId == branch.getId()) {
			return construct.isBranchDeleted() ? null : construct;
		}
		return null;
	}

	/**
	 * Get the variant of the given part, which is used while the given branch is set into the transaction (see {@link BranchTrx}).
	 * <ul>
	 * <li>Parts of constructs of the default branch, which are not overridden in the branch, are returned unchanged</li>
	 * <li>For parts of overridden constructs, the corresponding part of the copy is returned (null, if the part was deleted in the branch or does not exist in the copy)</li>
	 * <li>Parts of constructs of the branch are returned unchanged</li>
	 * <li>For parts of constructs of other branches, null is returned</li>
	 * </ul>
	 * @param branch branch
	 * @param part part
	 * @return variant of the part in the branch, or null if it does not exist in the branch
	 * @throws NodeException
	 */
	public static Part renderVariant(Branch branch, Part part) throws NodeException {
		RenderMapping mapping = getRenderMapping(branch);
		int constructId = ObjectTransformer.getInt(part.getConstructId(), 0);
		Integer constructBranchId = mapping.constructBranches.get(constructId);
		if (constructBranchId == null) {
			if (!mapping.constructCopies.containsKey(constructId)) {
				return part;
			}
			int copyPartId = mapping.partCopies.getOrDefault(part.getId(), 0);
			return copyPartId > 0 ? TransactionManager.getCurrentTransaction().getObject(Part.class, copyPartId) : null;
		}
		return constructBranchId.intValue() == branch.getId().intValue() ? part : null;
	}

	/**
	 * Get the ID of the part, which is equivalent to the part with given ID in the branch set into the current transaction (see {@link BranchTrx}).
	 * For a part of a construct of the default branch, this is the ID of the corresponding part of the copy in the branch.
	 * For a part of a copy in the branch, this is the ID of the corresponding part of the original construct.
	 * This is used to match values (which reference the parts of the original constructs) with parts of the copies.
	 * @param partId part ID
	 * @return ID of the equivalent part, or null if no branch is set or there is no equivalent part
	 * @throws NodeException
	 */
	public static Integer getEquivalentPartId(Object partId) throws NodeException {
		Branch branch = BranchTrx.getCurrentBranch();
		if (branch == null) {
			return null;
		}
		int id = ObjectTransformer.getInt(partId, 0);
		if (id <= 0) {
			return null;
		}
		RenderMapping mapping = getRenderMapping(branch);
		Integer copyId = mapping.partCopies.get(id);
		if (copyId != null) {
			return copyId > 0 ? copyId : null;
		}
		return mapping.partOrigins.get(id);
	}

	/**
	 * Get the render mapping for the branch. The mapping is loaded once per transaction and branch, and stored as transaction attribute.
	 * @param branch branch
	 * @return render mapping
	 * @throws NodeException
	 */
	private static RenderMapping getRenderMapping(Branch branch) throws NodeException {
		Map<String, Object> attributes = TransactionManager.getCurrentTransaction().getAttributes();
		String key = RenderMapping.class.getName() + "." + branch.getId();
		RenderMapping mapping = (RenderMapping) attributes.get(key);
		if (mapping == null) {
			mapping = new RenderMapping(branch.getId());
			attributes.put(key, mapping);
		}
		return mapping;
	}

	/**
	 * Resolve the given construct in the view of the given branch.
	 * <ul>
	 * <li>Without branch, only constructs of the default branch are visible.</li>
	 * <li>For a construct of the default branch, which is overridden in the branch, the copy in the branch is returned (or null, if it is marked as deleted).</li>
	 * <li>Constructs of the branch are returned (unless marked as deleted).</li>
	 * <li>Constructs of other branches are not visible.</li>
	 * </ul>
	 * @param branch branch (may be null for the default branch)
	 * @param construct construct (may be null)
	 * @return resolved construct or null, if not visible
	 * @throws NodeException
	 */
	public static Construct resolve(Branch branch, Construct construct) throws NodeException {
		if (construct == null) {
			return null;
		}
		if (branch == null) {
			return construct.getBranchId() == 0 ? construct : null;
		}
		if (construct.getBranchId() == 0) {
			Construct row = getBranchRow(branch, construct.getId());
			if (row == null) {
				return construct;
			}
			return row.isBranchDeleted() ? null : row;
		}
		if (construct.getBranchId() == branch.getId()) {
			return construct.isBranchDeleted() ? null : construct;
		}
		return null;
	}

	/**
	 * Get an editable version of the given (resolved) construct in the branch. If the construct belongs to the default branch,
	 * it will be copied into the branch (copy-on-write).
	 * @param branch branch
	 * @param resolved construct, which was resolved with {@link #resolve(Branch, Construct)}
	 * @return editable construct belonging to the branch
	 * @throws NodeException
	 */
	public static Construct getEditable(Branch branch, Construct resolved) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		if (resolved.getBranchId() != branch.getId()) {
			resolved = copyOnWrite(branch, resolved);
		}
		return t.getObject(Construct.class, resolved.getId(), true);
	}

	/**
	 * Make the references in the given REST model of a construct refer to the given target construct (in a branch).
	 * Clients may send the data of the original construct (e.g. because they loaded the construct before it was copied into the branch).
	 * <ul>
	 * <li>The global ID of the construct is ignored (original and copy have different global IDs, but represent the same construct in the branch).</li>
	 * <li>Parts of the original are replaced with the corresponding parts of the copy. Parts of the original, which do not exist in the copy, are treated as new parts.</li>
	 * </ul>
	 * @param model REST model
	 * @param target target construct in the branch
	 * @throws NodeException if the model references parts of other constructs
	 */
	public static void translateModel(com.gentics.contentnode.rest.model.Construct model, Construct target) throws NodeException {
		model.setGlobalId(null);
		if (model.getParts() == null) {
			return;
		}
		Transaction t = TransactionManager.getCurrentTransaction();
		int targetId = ObjectTransformer.getInt(target.getId(), 0);
		for (com.gentics.contentnode.rest.model.Part restPart : model.getParts()) {
			if (restPart.getGlobalId() == null) {
				continue;
			}
			Part part = t.getObject(Part.class, restPart.getGlobalId());
			if (part == null) {
				continue;
			}
			int partConstructId = ObjectTransformer.getInt(part.getConstructId(), 0);
			if (partConstructId == targetId) {
				continue;
			}
			if (target.getBranchOriginId() > 0 && partConstructId == target.getBranchOriginId()) {
				int originPartId = part.getId();
				Optional<Part> mapped = target.getParts().stream().filter(p -> p.getBranchOriginId() == originPartId).findFirst();
				if (mapped.isPresent()) {
					restPart.setGlobalId(mapped.get().getGlobalId().toString());
					restPart.setId(mapped.get().getId());
				} else {
					restPart.setGlobalId(null);
					restPart.setId(null);
				}
				continue;
			}
			throw new RestMappedException(I18NHelper.get("construct.part.notfound", restPart.getGlobalId())).setMessageType(Message.Type.CRITICAL)
					.setResponseCode(ResponseCode.INVALIDDATA).setStatus(Status.BAD_REQUEST);
		}
	}

	/**
	 * Delete the given construct in the branch. Constructs created in the branch are removed, constructs of the default branch are marked as deleted in the branch.
	 * @param branch branch
	 * @param resolved construct, which was resolved with {@link #resolve(Branch, Construct)}
	 * @throws NodeException
	 */
	public static void delete(Branch branch, Construct resolved) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		if (resolved.getBranchId() == branch.getId() && resolved.getBranchOriginId() == 0) {
			t.getObject(Construct.class, resolved.getId(), true).delete();
		} else {
			Construct marker = getEditable(branch, resolved);
			marker.setBranchDeleted(true);
			marker.save();
		}
	}

	/**
	 * Reset the construct in the branch to its state in the default branch:
	 * <ul>
	 * <li>Copies of modified constructs and deletion markers are removed, so the construct of the default branch is visible in the branch again</li>
	 * <li>Constructs created in the branch are deleted, unless they are used</li>
	 * <li>Constructs, which were not modified in the branch, are not changed</li>
	 * </ul>
	 * Besides the edit permission on the branch (checked by the caller), resetting requires the view permission on the construct of the default branch,
	 * or the delete permission on the construct created in the branch.
	 * @param branch branch
	 * @param id ID (local or global) of the construct of the default branch (also if it was deleted there) or of the construct in the branch
	 * @throws NodeException
	 * @throws EntityNotFoundException if the construct does not exist or belongs to another branch
	 * @throws InsufficientPrivilegesException if the permission on the construct is not granted
	 * @throws EntityInUseException if the construct was created in the branch and is used
	 */
	public static void reset(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Pair<Construct, Construct> found = findInBranch(branch, id);
		Construct origin = found.getLeft();
		Construct row = found.getRight();

		if (row != null && row.getBranchOriginId() == 0) {
			// construct was created in the branch, so resetting deletes it
			if (!t.getPermHandler().canDelete(row)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("construct.nopermission", id), row,
						com.gentics.contentnode.rest.model.perm.PermType.delete);
			}
			if (row.isUsed()) {
				throw new EntityInUseException(I18NHelper.get("construct.cannotdelete.used", I18NHelper.getName(row)));
			}
		} else {
			// when the construct was deleted in the default branch after it was modified in the branch (merge conflict "deleted"),
			// resetting removes the remaining row in the branch
			Construct checked = origin != null ? origin : row;
			if (!t.getPermHandler().canView(checked)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("construct.nopermission", id), checked,
						com.gentics.contentnode.rest.model.perm.PermType.read);
			}
			if (row == null) {
				// not modified in the branch, nothing to reset
				return;
			}
		}

		t.getObject(Construct.class, row.getId(), true).delete(true);
	}

	/**
	 * Keep the modified construct in the branch, so that merging the branch will not report a conflict for it:
	 * <ul>
	 * <li>When the construct was modified in the default branch after it was copied into the branch (merge conflict "modified"),
	 * the current state of the construct in the default branch becomes the new base of the copy. Merging will overwrite the modifications
	 * made in the default branch. Parts added to the construct in the default branch after it was copied are added to the copy, so they are kept.</li>
	 * <li>When the construct was deleted in the default branch after it was copied into the branch (merge conflict "deleted"),
	 * the copy becomes a construct created in the branch. Merging will create it in the default branch (with the ID of the copy).</li>
	 * </ul>
	 * Besides the edit permission on the branch (checked by the caller), keeping requires the edit permission on the construct of the default branch
	 * (if it still exists).
	 * @param branch branch
	 * @param id ID (local or global) of the construct of the default branch (also if it was deleted there) or of the copy in the branch
	 * @return construct in the branch
	 * @throws NodeException
	 * @throws EntityNotFoundException if the construct does not exist or belongs to another branch
	 * @throws InsufficientPrivilegesException if the permission on the construct is not granted
	 * @throws RestMappedException (400) if the construct was not modified in the branch or was deleted in the branch
	 */
	public static Construct keep(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Pair<Construct, Construct> found = findInBranch(branch, id);
		Construct origin = found.getLeft();
		Construct row = found.getRight();

		if (row == null || row.getBranchOriginId() == 0) {
			throw badRequest("construct.keep.notmodified", id);
		}
		if (row.isBranchDeleted()) {
			throw badRequest("construct.keep.deleted", id);
		}

		if (origin == null) {
			// the original was deleted in the default branch, the copy becomes a construct created in the branch.
			// The parts marked as deleted in the branch belonged to the deleted original, so they are removed
			for (Part part : t.getObjects(Part.class, getDeletedPartIds(row))) {
				t.getObject(Part.class, part.getId(), true).delete();
			}
			DBUtils.update("UPDATE construct SET branch_origin_id = 0, branch_base_hash = '' WHERE id = ?", row.getId());
			DBUtils.update("UPDATE part SET branch_origin_id = 0 WHERE construct_id = ?", row.getId());
		} else {
			if (!t.getPermHandler().canEdit(origin)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("construct.nopermission", id), origin,
						com.gentics.contentnode.rest.model.perm.PermType.update);
			}
			adoptNewParts(row, origin);
			DBUtils.update("UPDATE construct SET branch_base_hash = ? WHERE id = ?", hash(origin), row.getId());
		}

		// the cached objects contain the old values of the fields, which were changed with SQL statements
		t.dirtObjectCache(Construct.class, row.getId());
		for (Integer partId : DBUtils.select("SELECT id FROM part WHERE construct_id = ?", ps -> ps.setInt(1, row.getId()), DBUtils.IDLIST)) {
			t.dirtObjectCache(Part.class, partId);
		}
		return t.getObject(Construct.class, row.getId());
	}

	/**
	 * Add the parts, which were added to the original construct after it was copied into the branch, to the copy.
	 * Parts of the original, which were deleted in the branch, are recognized by the parts marked as deleted in the copy and are not added.
	 * @param copy copy in the branch
	 * @param origin original construct in the default branch
	 * @throws NodeException
	 */
	private static void adoptNewParts(Construct copy, Construct origin) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		// IDs of the parts of the original, which correspond to parts of the copy (including the parts marked as deleted)
		List<Integer> knownIds = DBUtils.select("SELECT branch_origin_id AS id FROM part WHERE construct_id = ? AND branch_origin_id > 0",
				ps -> ps.setInt(1, copy.getId()), DBUtils.IDLIST);
		List<Part> newParts = origin.getParts().stream().filter(part -> !knownIds.contains(part.getId())).collect(Collectors.toList());
		if (newParts.isEmpty()) {
			return;
		}

		Construct editable = t.getObject(Construct.class, copy.getId(), true);
		for (Part originPart : newParts) {
			// like in copyOnWrite(), the part is copied via its REST model (without IDs)
			com.gentics.contentnode.rest.model.Part model = Part.TRANSFORM2REST.apply(originPart);
			model.setId(null);
			model.setGlobalId(null);
			Part adopted = t.createObject(Part.class);
			Part.REST2NODE.apply(model, adopted);
			adopted.setBranchOriginId(originPart.getId());
			editable.getParts().add(adopted);
		}
		editable.save();
	}

	/**
	 * Mark the given part of a copy in a branch as deleted. Parts marked as deleted are not returned by {@link Construct#getParts()}, but they keep the
	 * information, which parts of the original construct were deleted in the branch.
	 * @param part part of a copy in a branch, which corresponds to a part of the original construct
	 * @throws NodeException
	 */
	public static void markPartDeleted(Part part) throws NodeException {
		DBUtils.update("UPDATE part SET branch_deleted = 1 WHERE id = ?", part.getId());
		TransactionManager.getCurrentTransaction().dirtObjectCache(Part.class, part.getId());
	}

	/**
	 * Get the IDs of the parts of the given construct, which are marked as deleted
	 * @param construct construct in a branch
	 * @return list of part IDs
	 * @throws NodeException
	 */
	private static List<Integer> getDeletedPartIds(Construct construct) throws NodeException {
		return DBUtils.select("SELECT id FROM part WHERE construct_id = ? AND branch_deleted = 1", ps -> ps.setInt(1, construct.getId()), DBUtils.IDLIST);
	}

	/**
	 * Find the construct in the branch
	 * @param branch branch
	 * @param id ID (local or global) of the construct of the default branch or of the construct in the branch. If the construct of the default branch
	 * was deleted, its former local ID still finds the copy in the branch (merge conflicts of reason "deleted" contain this ID)
	 * @return pair of the construct of the default branch (null if the construct was created in the branch or the original was deleted)
	 * and the construct in the branch (null if the construct was not modified in the branch)
	 * @throws NodeException
	 * @throws EntityNotFoundException if the construct does not exist or belongs to another branch
	 */
	private static Pair<Construct, Construct> findInBranch(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Construct construct = t.getObject(Construct.class, id);
		if (construct == null) {
			Construct row = StringUtils.isNumeric(id) ? getBranchRow(branch, Integer.parseInt(id)) : null;
			if (row == null) {
				throw new EntityNotFoundException(I18NHelper.get("construct.notfound", id));
			}
			return Pair.of(null, row);
		}
		if (construct.getBranchId() == 0) {
			return Pair.of(construct, getBranchRow(branch, construct.getId()));
		}
		if (construct.getBranchId() == branch.getId()) {
			Construct origin = construct.getBranchOriginId() > 0 ? t.getObject(Construct.class, construct.getBranchOriginId()) : null;
			return Pair.of(origin, construct);
		}
		throw new EntityNotFoundException(I18NHelper.get("construct.notfound", id));
	}

	/**
	 * Create an exception for responding with 400 Bad Request
	 * @param key i18n key
	 * @param params i18n parameters
	 * @return exception
	 */
	public static RestMappedException badRequest(String key, String... params) {
		return new RestMappedException(I18NHelper.get(key, params)).setMessageType(Message.Type.CRITICAL).setResponseCode(ResponseCode.INVALIDDATA)
				.setStatus(Status.BAD_REQUEST);
	}

	/**
	 * Remove all constructs of the given branch (copies, constructs created in the branch and deletion markers)
	 * @param branch branch
	 * @throws NodeException
	 */
	public static void deleteAll(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		for (Construct construct : getBranchRows(branch)) {
			t.getObject(Construct.class, construct.getId(), true).delete(true);
		}
	}

	/**
	 * Merge the constructs of the given branch into the default branch. If any conflicts are detected, nothing is changed and a {@link RestMappedException}
	 * containing a {@link BranchMergeResponse} with the list of conflicts is thrown.
	 * @param branch branch
	 * @throws NodeException
	 */
	public static void merge(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		List<Construct> rows = getBranchRows(branch);

		// check permissions
		for (Construct row : rows) {
			checkMergePermission(row);
		}

		// detect conflicts
		List<Conflict> conflicts = new ArrayList<>();
		List<Integer> overriddenIds = rows.stream().map(Construct::getBranchOriginId).filter(id -> id > 0).collect(Collectors.toList());
		for (Construct row : rows) {
			Construct origin = row.getBranchOriginId() > 0 ? t.getObject(Construct.class, row.getBranchOriginId()) : null;
			if (row.getBranchOriginId() > 0) {
				if (origin == null) {
					conflicts.add(new Conflict(CONFLICT_TYPE, row.getBranchOriginId(), row.getKeyword(), Reason.deleted));
					continue;
				}
				if (!StringUtils.equals(hash(origin), row.getBranchBaseHash())) {
					conflicts.add(new Conflict(CONFLICT_TYPE, origin.getId(), origin.getKeyword(), Reason.modified));
					continue;
				}
			}
			if (row.isBranchDeleted()) {
				// deletion markers always have an origin (constructs created in the branch are removed immediately)
				if (origin != null && origin.isUsed()) {
					conflicts.add(new Conflict(CONFLICT_TYPE, origin.getId(), origin.getKeyword(), Reason.inuse));
				}
				continue;
			}
			if (isKeywordUsedInDefault(row.getKeyword(), row.getBranchOriginId(), overriddenIds)) {
				conflicts.add(new Conflict(CONFLICT_TYPE, row.getBranchOriginId() > 0 ? row.getBranchOriginId() : row.getId(), row.getKeyword(), Reason.duplicate));
			}
		}
		if (!conflicts.isEmpty()) {
			throwConflicts(branch, conflicts);
		}

		// apply deletions
		for (Construct row : rows) {
			if (row.isBranchDeleted()) {
				t.getObject(Construct.class, row.getBranchOriginId(), true).delete();
				t.getObject(Construct.class, row.getId(), true).delete(true);
			}
		}

		// apply modifications and creations
		Map<Integer, String> expectedKeywords = new LinkedHashMap<>();
		for (Construct row : rows) {
			if (row.isBranchDeleted()) {
				continue;
			}
			if (row.getBranchOriginId() > 0) {
				applyToOrigin(row);
				expectedKeywords.put(row.getBranchOriginId(), row.getKeyword());
				t.getObject(Construct.class, row.getId(), true).delete(true);
			} else {
				Construct editable = t.getObject(Construct.class, row.getId(), true);
				editable.setBranchId(0);
				editable.save();
				expectedKeywords.put(row.getId(), row.getKeyword());
			}
		}

		// keywords might have been changed to make them unique (e.g. when keywords were swapped in the branch), this is treated as conflict
		for (Map.Entry<Integer, String> entry : expectedKeywords.entrySet()) {
			Construct merged = t.getObject(Construct.class, entry.getKey());
			if (merged == null || !StringUtils.equals(merged.getKeyword(), entry.getValue())) {
				conflicts.add(new Conflict(CONFLICT_TYPE, entry.getKey(), entry.getValue(), Reason.duplicate));
			}
		}
		if (!conflicts.isEmpty()) {
			throwConflicts(branch, conflicts);
		}
	}

	/**
	 * Calculate the hash of the given construct (including its parts and node assignments). Attributes, which depend on the current user
	 * (translated names, permissions) or which are only metadata (creator, editor, timestamps) are not included.
	 * @param construct construct
	 * @return hash as hex string
	 * @throws NodeException
	 */
	public static String hash(Construct construct) throws NodeException {
		com.gentics.contentnode.rest.model.Construct model = Construct.TRANSFORM2REST.apply(construct);
		model.setName(null);
		model.setDescription(null);
		model.setVisibleInMenu(null);
		model.setCategory(null);
		model.setCreator(null);
		model.setEditor(null);
		model.setCdate(0);
		model.setEdate(0);
		if (model.getParts() != null) {
			for (com.gentics.contentnode.rest.model.Part part : model.getParts()) {
				part.setName(null);
				if (part.getRegex() != null) {
					RegexModel regex = new RegexModel();
					regex.setId(part.getRegex().getId());
					part.setRegex(regex);
				}
			}
		}

		Map<String, Object> data = new LinkedHashMap<>();
		data.put("construct", model);
		data.put("nodes", construct.getNodes().stream().map(Node::getId).sorted().collect(Collectors.toList()));

		try {
			byte[] digest = MessageDigest.getInstance("SHA-256").digest(HASH_MAPPER.writeValueAsString(data).getBytes(StandardCharsets.UTF_8));
			StringBuilder hex = new StringBuilder(digest.length * 2);
			for (byte b : digest) {
				hex.append(String.format("%02x", b));
			}
			return hex.toString();
		} catch (JsonProcessingException | NoSuchAlgorithmException e) {
			throw new NodeException("Error while calculating hash of " + construct, e);
		}
	}

	/**
	 * Get all constructs (copies, new constructs and deletion markers) of the given branch
	 * @param branch branch
	 * @return list of constructs
	 * @throws NodeException
	 */
	private static List<Construct> getBranchRows(Branch branch) throws NodeException {
		List<Integer> ids = DBUtils.select("SELECT id FROM construct WHERE branch_id = ? ORDER BY id", ps -> ps.setInt(1, branch.getId()), DBUtils.IDLIST);
		return TransactionManager.getCurrentTransaction().getObjects(Construct.class, ids);
	}

	/**
	 * Get the construct in the branch, which overrides the construct with given ID
	 * @param branch branch
	 * @param originId ID of the construct in the default branch
	 * @return construct in the branch or null
	 * @throws NodeException
	 */
	private static Construct getBranchRow(Branch branch, int originId) throws NodeException {
		Integer id = DBUtils.select("SELECT id FROM construct WHERE branch_id = ? AND branch_origin_id = ?", ps -> {
			ps.setInt(1, branch.getId());
			ps.setInt(2, originId);
		}, rs -> rs.next() ? rs.getInt("id") : null);
		return id != null ? TransactionManager.getCurrentTransaction().getObject(Construct.class, id) : null;
	}

	/**
	 * Copy the given construct of the default branch into the branch
	 * @param branch branch
	 * @param origin construct in the default branch
	 * @return copy
	 * @throws NodeException
	 */
	private static Construct copyOnWrite(Branch branch, Construct origin) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();

		com.gentics.contentnode.rest.model.Construct model = Construct.TRANSFORM2REST.apply(origin);
		model.setId(null);
		model.setGlobalId(null);
		if (model.getParts() != null) {
			for (com.gentics.contentnode.rest.model.Part part : model.getParts()) {
				part.setId(null);
				part.setGlobalId(null);
			}
		}

		Construct copy = t.createObject(Construct.class);
		Construct.REST2NODE.apply(model, copy);
		copy.setBranchId(branch.getId());
		copy.setBranchOriginId(origin.getId());
		copy.setBranchBaseHash(hash(origin));

		// map the parts of the copy to the parts of the original. REST2NODE created the parts in the order of the original parts and stable-sorted them by partorder,
		// so stable-sorting the original parts by partorder gives the same order
		List<Part> originParts = new ArrayList<>(origin.getParts());
		originParts.sort(Comparator.comparingInt(Part::getPartOrder));
		List<Part> copyParts = copy.getParts();
		if (originParts.size() != copyParts.size()) {
			throw new NodeException(String.format("Error while copying %s into %s: copy has %d parts, original has %d parts", origin, branch, copyParts.size(),
					originParts.size()));
		}
		for (int i = 0; i < originParts.size(); i++) {
			copyParts.get(i).setBranchOriginId(originParts.get(i).getId());
		}

		copy.getNodes().addAll(origin.getNodes());
		copy.save();

		if (logger.isDebugEnabled()) {
			logger.debug(String.format("Copied %s into %s as %s", origin, branch, copy));
		}
		return t.getObject(Construct.class, copy.getId());
	}

	/**
	 * Apply the data of the given copy (in a branch) to its original construct in the default branch.
	 * The parts of the copy are mapped to the parts of the original (so that existing tags remain valid), parts created in the branch are created,
	 * parts removed in the branch are removed.
	 * @param copy copy in a branch
	 * @throws NodeException
	 */
	private static void applyToOrigin(Construct copy) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();

		com.gentics.contentnode.rest.model.Construct model = Construct.TRANSFORM2REST.apply(copy);
		model.setGlobalId(null);
		if (model.getParts() != null) {
			for (com.gentics.contentnode.rest.model.Part restPart : model.getParts()) {
				Part copyPart = t.getObject(Part.class, restPart.getId());
				Part originPart = copyPart != null && copyPart.getBranchOriginId() > 0 ? t.getObject(Part.class, copyPart.getBranchOriginId()) : null;
				if (originPart != null && ObjectTransformer.getInt(originPart.getConstructId(), 0) == copy.getBranchOriginId()) {
					restPart.setId(originPart.getId());
					restPart.setGlobalId(originPart.getGlobalId().toString());
				} else {
					restPart.setId(null);
					restPart.setGlobalId(null);
				}
			}
		}

		Construct origin = t.getObject(Construct.class, copy.getBranchOriginId(), true);
		Construct.REST2NODE.apply(model, origin);
		List<Node> nodes = origin.getNodes();
		nodes.clear();
		nodes.addAll(copy.getNodes());
		origin.save();
	}

	/**
	 * Check whether the given keyword is used by a construct in the default branch, which will still exist with this keyword after merging.
	 * @param keyword keyword
	 * @param originId ID of the original construct (which is excluded), 0 if none
	 * @param overriddenIds IDs of constructs, which are overridden in the branch (their keywords will be the keywords of the copies)
	 * @return true iff the keyword is used
	 * @throws NodeException
	 */
	private static boolean isKeywordUsedInDefault(String keyword, int originId, List<Integer> overriddenIds) throws NodeException {
		List<Integer> ids = DBUtils.select("SELECT id FROM construct WHERE branch_id = 0 AND keyword = ? AND id != ?", ps -> {
			ps.setString(1, keyword);
			ps.setInt(2, originId);
		}, DBUtils.IDLIST);
		return ids.stream().anyMatch(id -> !overriddenIds.contains(id));
	}

	/**
	 * Check whether the current user is allowed to apply the modification of the given construct in the branch to the default branch
	 * @param row construct in the branch
	 * @throws NodeException if the permission is not granted
	 */
	private static void checkMergePermission(Construct row) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		if (row.getBranchOriginId() > 0) {
			Construct origin = t.getObject(Construct.class, row.getBranchOriginId());
			if (origin == null) {
				// will be detected as conflict
				return;
			}
			boolean granted = row.isBranchDeleted() ? t.getPermHandler().canDelete(origin) : t.getPermHandler().canEdit(origin);
			if (!granted) {
				throw new InsufficientPrivilegesException(I18NHelper.get("construct.nopermission", Integer.toString(origin.getId())), origin,
						row.isBranchDeleted() ? com.gentics.contentnode.rest.model.perm.PermType.delete : com.gentics.contentnode.rest.model.perm.PermType.update);
			}
		} else {
			for (Node node : row.getNodes()) {
				if (!t.getPermHandler().canCreate(node.getFolder(), Construct.class, null)) {
					throw new InsufficientPrivilegesException(I18NHelper.get("node.nopermission", Objects.toString(node.getFolder().getId())), null, null,
							Construct.TYPE_CONSTRUCT, node.getId(), com.gentics.contentnode.rest.model.perm.PermType.create);
				}
			}
		}
	}

	/**
	 * Throw a {@link RestMappedException} with status 409 containing the list of conflicts
	 * @param branch branch
	 * @param conflicts list of conflicts
	 * @throws RestMappedException
	 */
	private static void throwConflicts(Branch branch, List<Conflict> conflicts) throws RestMappedException {
		String message = I18NHelper.get("branch.merge.conflict", branch.getName());
		BranchMergeResponse response = new BranchMergeResponse(new Message(Message.Type.CRITICAL, message), new ResponseInfo(ResponseCode.FAILURE, message));
		response.setConflicts(conflicts);
		throw new RestMappedException(response).setStatus(Status.CONFLICT);
	}

	/**
	 * Mapping of the constructs and parts of the default branch to their copies in a branch.
	 * The mapping reflects the state when it was loaded, it is used while rendering in a branch (which does not modify constructs).
	 */
	private static class RenderMapping {
		/**
		 * Map of construct IDs (of all constructs not belonging to the default branch) to their branch IDs
		 */
		private final Map<Integer, Integer> constructBranches = new HashMap<>();

		/**
		 * Map of IDs of constructs of the default branch, which are overridden in the branch, to the IDs of the copies (0 for constructs deleted in the branch)
		 */
		private final Map<Integer, Integer> constructCopies = new HashMap<>();

		/**
		 * Map of IDs of parts of overridden constructs to the IDs of the parts of the copies (0 for parts deleted in the branch)
		 */
		private final Map<Integer, Integer> partCopies = new HashMap<>();

		/**
		 * Map of IDs of (not deleted) parts of the copies to the IDs of the original parts
		 */
		private final Map<Integer, Integer> partOrigins = new HashMap<>();

		/**
		 * Load the mapping for the branch
		 * @param branchId branch ID
		 * @throws NodeException
		 */
		private RenderMapping(int branchId) throws NodeException {
			DBUtils.select("SELECT id, branch_id, branch_origin_id, branch_deleted FROM construct WHERE branch_id != 0", rs -> {
				while (rs.next()) {
					int id = rs.getInt("id");
					int constructBranchId = rs.getInt("branch_id");
					constructBranches.put(id, constructBranchId);
					int originId = rs.getInt("branch_origin_id");
					if (constructBranchId == branchId && originId > 0) {
						constructCopies.put(originId, rs.getBoolean("branch_deleted") ? 0 : id);
					}
				}
				return null;
			});
			DBUtils.select(
					"SELECT p.id, p.branch_origin_id, p.branch_deleted FROM part p INNER JOIN construct c ON p.construct_id = c.id WHERE c.branch_id = ? AND p.branch_origin_id > 0",
					ps -> ps.setInt(1, branchId), rs -> {
						while (rs.next()) {
							int id = rs.getInt("id");
							int originId = rs.getInt("branch_origin_id");
							if (rs.getBoolean("branch_deleted")) {
								partCopies.put(originId, 0);
							} else {
								partCopies.put(originId, id);
								partOrigins.put(id, originId);
							}
						}
						return null;
					});
		}
	}
}
