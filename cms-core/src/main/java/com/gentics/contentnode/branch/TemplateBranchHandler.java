package com.gentics.contentnode.branch;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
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
import com.gentics.contentnode.exception.EntityInUseException;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.factory.Wastebin;
import com.gentics.contentnode.factory.WastebinFilter;
import com.gentics.contentnode.factory.object.TemplateFactory;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.Folder;
import com.gentics.contentnode.object.Template;
import com.gentics.contentnode.rest.exceptions.EntityNotFoundException;
import com.gentics.contentnode.rest.exceptions.InsufficientPrivilegesException;
import com.gentics.contentnode.rest.model.Reference;
import com.gentics.contentnode.rest.model.perm.PermType;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Conflict;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Reason;
import com.gentics.contentnode.rest.util.ModelBuilder;
import com.gentics.lib.i18n.CNI18nString;
import com.gentics.lib.log.NodeLogger;

/**
 * Handling of templates in branches.<br>
 * Templates, which are modified in a branch, are stored as copies (new <code>template</code> rows with their own template tags and object tags).
 * The branch data is stored in the <code>template</code> row:
 * <ul>
 * <li><code>branch_id</code>: ID of the branch (0 for templates of the default branch)</li>
 * <li><code>branch_origin_id</code>: ID of the template in the default branch, which is overridden by the copy (0 for templates,
 * which were created in the branch)</li>
 * <li><code>branch_deleted</code>: flag for marking the original template as deleted in the branch</li>
 * <li><code>branch_base_hash</code>: hash of the original at the time the copy was made (used to detect conflicts when merging)</li>
 * </ul>
 * Only master templates can be modified in branches. Copies have no folder links and node assignments of their own: they use those of their originals
 * (and therefore their permissions). Templates created in a branch have their own folder links and node assignments, which are hidden outside of the branch
 * and become effective, when the branch is merged.<br>
 * Pages always reference templates of the default branch and are not changed in the branch. While a branch is set into the transaction (see {@link BranchTrx}),
 * templates are substituted with their copies in the branch (see {@link #renderVariant(Branch, Template)}). When the branch is merged, the copies are
 * applied to their originals (template tags and object tags are matched by name, so the tags of the originals keep their IDs) and the pages are synchronized.
 */
public final class TemplateBranchHandler {
	/**
	 * Object type used in merge conflicts
	 */
	public final static String CONFLICT_TYPE = "template";

	/**
	 * Table name
	 */
	private final static String TABLE = "template";

	/**
	 * Mapper used to serialize the data for calculating the hash (with deterministic ordering of properties and map entries)
	 */
	private final static ObjectMapper HASH_MAPPER = JsonMapper.builder().enable(MapperFeature.SORT_PROPERTIES_ALPHABETICALLY)
			.enable(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS).build();

	/**
	 * Logger
	 */
	private final static NodeLogger logger = NodeLogger.getNodeLogger(TemplateBranchHandler.class);

	/**
	 * Private constructor
	 */
	private TemplateBranchHandler() {
	}

	/**
	 * Resolve the given template for the branch:
	 * <ul>
	 * <li>Without branch, only templates of the default branch are visible.</li>
	 * <li>For a template of the default branch, which is overridden in the branch, the copy in the branch is returned
	 * (or null, if it is marked as deleted).</li>
	 * <li>Templates of the branch are returned (unless marked as deleted).</li>
	 * <li>Templates of other branches are not visible.</li>
	 * </ul>
	 * @param branch branch (may be null for the default branch)
	 * @param template template (may be null)
	 * @return resolved template or null, if not visible
	 * @throws NodeException
	 */
	public static Template resolve(Branch branch, Template template) throws NodeException {
		if (template == null) {
			return null;
		}
		if (branch == null) {
			return template.getBranchId() == 0 ? template : null;
		}
		if (template.getBranchId() == 0) {
			Template row = getBranchRow(branch, template.getId());
			if (row == null) {
				return template;
			}
			return row.isBranchDeleted() ? null : row;
		}
		if (template.getBranchId() == branch.getId()) {
			return template.isBranchDeleted() ? null : template;
		}
		return null;
	}

	/**
	 * Get the variant of the given template, which is used while the given branch is set into the transaction (see {@link BranchTrx}),
	 * e.g. when a page is rendered in the branch. A template of the default branch is replaced by its copy in the branch.
	 * Templates marked as deleted in the branch are still returned, because pages may use them (the deletion is refused when merging).
	 * Templates of other branches are not visible.
	 * @param branch branch
	 * @param template template
	 * @return variant of the template in the branch, or null if it does not exist in the branch
	 * @throws NodeException
	 */
	public static Template renderVariant(Branch branch, Template template) throws NodeException {
		int branchId = template.getBranchId();
		if (branchId == 0) {
			Integer copyId = getRenderMapping(branch).get(template.getId());
			if (copyId == null) {
				return template;
			}
			return TransactionManager.getCurrentTransaction().getObject(Template.class, copyId);
		}
		if (branchId == branch.getId()) {
			return template;
		}
		return null;
	}

	/**
	 * Get the template belonging to the branch for modifying it. If the given (resolved) template belongs to the default branch,
	 * it will be copied into the branch (copy-on-write).
	 * @param branch branch
	 * @param resolved template, which was resolved with {@link #resolve(Branch, Template)}
	 * A new copy is committed (the transaction stays open), because templates are locked in a separate transaction
	 * (see {@link com.gentics.contentnode.factory.object.TemplateFactory}), which must see the copy.
	 * @return template belonging to the branch (not editable)
	 * @throws NodeException
	 */
	public static Template getForModification(Branch branch, Template resolved) throws NodeException {
		if (resolved.getBranchId() != branch.getId()) {
			resolved = copyOnWrite(branch, resolved, false);
			TransactionManager.getCurrentTransaction().commit(false);
		}
		return resolved;
	}

	/**
	 * Delete the given template in the branch. Templates created in the branch are removed (including their folder links and node assignments),
	 * templates of the default branch are marked as deleted in the branch. Like in the default branch, templates which are used by pages cannot be deleted.
	 * @param branch branch
	 * @param resolved template, which was resolved with {@link #resolve(Branch, Template)}
	 * @throws NodeException
	 */
	public static void delete(Branch branch, Template resolved) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		if (resolved.getBranchId() == branch.getId() && resolved.getBranchOriginId() == 0) {
			resolved.delete();
			return;
		}

		Template origin = resolved.getBranchOriginId() > 0 ? t.getObject(Template.class, resolved.getBranchOriginId()) : resolved;
		if (origin != null) {
			assertUnused(origin);
		}

		if (resolved.getBranchId() == branch.getId()) {
			// the copy becomes the deletion marker
			DBUtils.update("UPDATE " + TABLE + " SET branch_deleted = 1 WHERE id = ?", resolved.getId());
			t.dirtObjectCache(Template.class, resolved.getId());
		} else {
			copyOnWrite(branch, resolved, true);
		}
	}

	/**
	 * Reset the template in the branch to its state in the default branch:
	 * <ul>
	 * <li>Copies of modified templates and deletion markers are removed, so the template of the default branch is visible in the branch again</li>
	 * <li>Templates created in the branch are deleted</li>
	 * <li>Templates, which were not modified in the branch, are not changed</li>
	 * </ul>
	 * Besides the edit permission on the branch (checked by the caller), resetting requires the view permission on the template of the default branch,
	 * or the delete permission on the template created in the branch.
	 * @param branch branch
	 * @param id ID (local or global) of the template of the default branch (also if it was deleted there) or of the template in the branch
	 * @throws NodeException
	 */
	public static void reset(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Pair<Template, Template> found = findInBranch(branch, id);
		Template origin = found.getLeft();
		Template row = found.getRight();

		if (row != null && row.getBranchOriginId() == 0) {
			// created in the branch, so resetting deletes it
			if (!t.getPermHandler().canDelete(row)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("template.nopermission", id), row, PermType.delete);
			}
		} else {
			Template checked = origin != null ? origin : row;
			if (!t.getPermHandler().canView(checked)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("template.nopermission", id), checked, PermType.read);
			}
			if (row == null) {
				// not modified in the branch, nothing to reset
				return;
			}
		}

		row.delete();
	}

	/**
	 * Keep the modified template in the branch, so that merging the branch will not report a conflict for it:
	 * <ul>
	 * <li>When the template was modified in the default branch after it was copied into the branch (merge conflict "modified"),
	 * the current state of the original becomes the new base of the copy. Merging will overwrite the modifications made in the default branch.</li>
	 * <li>When the template was deleted in the default branch after it was copied into the branch (merge conflict "deleted"),
	 * the copy becomes a template created in the branch, which is linked to the folder stored in the copy (the folder of the original), if it still exists.
	 * Merging will create it in the default branch (with the ID of the copy).</li>
	 * </ul>
	 * Besides the edit permission on the branch (checked by the caller), keeping requires the edit permission on the original (if it still exists).
	 * @param branch branch
	 * @param id ID (local or global) of the template of the default branch (also if it was deleted there) or of the copy in the branch
	 * @return template in the branch
	 * @throws NodeException
	 */
	public static Template keep(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Pair<Template, Template> found = findInBranch(branch, id);
		Template origin = found.getLeft();
		Template row = found.getRight();

		if (row == null || row.getBranchOriginId() == 0) {
			throw BranchView.badRequest("template.keep.notmodified", id);
		}
		if (row.isBranchDeleted()) {
			throw BranchView.badRequest("template.keep.deleted", id);
		}

		if (origin == null) {
			// the original was deleted in the default branch, the copy becomes a template created in the branch
			DBUtils.update("UPDATE " + TABLE + " SET branch_origin_id = 0, branch_base_hash = '' WHERE id = ?", row.getId());
			t.dirtObjectCache(Template.class, row.getId());
			Template kept = t.getObject(Template.class, row.getId());
			Folder folder = kept.getFolder();
			if (folder != null) {
				TemplateFactory.link(kept, Set.of(folder));
			}
		} else {
			if (!t.getPermHandler().canEdit(origin)) {
				throw new InsufficientPrivilegesException(I18NHelper.get("template.nopermission", id), origin, PermType.update);
			}
			DBUtils.update("UPDATE " + TABLE + " SET branch_base_hash = ? WHERE id = ?", hash(origin), row.getId());
			t.dirtObjectCache(Template.class, row.getId());
		}

		return t.getObject(Template.class, row.getId());
	}

	/**
	 * Remove all templates of the given branch (copies, templates created in the branch and deletion markers), including the folder links and
	 * node assignments of the templates created in the branch
	 * @param branch branch
	 * @throws NodeException
	 */
	static void deleteAll(Branch branch) throws NodeException {
		for (Template row : getBranchRows(branch)) {
			row.delete();
		}
	}

	/**
	 * Check, whether the templates of the given branch can be merged into the default branch (see {@link BranchMerge#merge(Branch)}).
	 * Nothing is changed.
	 * @param branch branch
	 * @return list of conflicts (empty, if the templates can be merged)
	 * @throws NodeException if the current user is not allowed to merge a template
	 */
	static List<Conflict> checkMerge(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		List<Template> rows = getBranchRows(branch);

		for (Template row : rows) {
			checkMergePermission(row);
		}

		List<Conflict> conflicts = new ArrayList<>();
		List<Integer> overriddenIds = rows.stream().map(Template::getBranchOriginId).filter(id -> id > 0).collect(Collectors.toList());
		for (Template row : rows) {
			int conflictId = row.getBranchOriginId() > 0 ? row.getBranchOriginId() : row.getId();
			if (row.getBranchOriginId() > 0) {
				Template origin = t.getObject(Template.class, row.getBranchOriginId());
				if (origin == null) {
					conflicts.add(new Conflict(CONFLICT_TYPE, conflictId, row.getName(), Reason.deleted));
					continue;
				}
				if (!StringUtils.equals(hash(origin), row.getBranchBaseHash())) {
					conflicts.add(new Conflict(CONFLICT_TYPE, conflictId, origin.getName(), Reason.modified));
					continue;
				}
				if (row.isBranchDeleted()) {
					if (isUsed(origin)) {
						conflicts.add(new Conflict(CONFLICT_TYPE, conflictId, origin.getName(), Reason.inuse));
					}
					continue;
				}
			}
			if (isNameUsedInDefault(row, overriddenIds)) {
				conflicts.add(new Conflict(CONFLICT_TYPE, conflictId, row.getName(), Reason.duplicate));
			}
		}
		return conflicts;
	}

	/**
	 * Apply the templates of the given branch to the default branch. This must only be called, when {@link #checkMerge(Branch)} did not detect conflicts
	 * (see {@link BranchMerge#merge(Branch)}).
	 * <ul>
	 * <li>Templates deleted in the branch are deleted.</li>
	 * <li>Modifications are applied to the originals (which keep their IDs and the IDs of their tags, which are matched by name),
	 * the pages using the templates are synchronized.</li>
	 * <li>Templates created in the branch get the ID of the branch row, their folder links and node assignments become effective.</li>
	 * </ul>
	 * @param branch branch
	 * @return list of conflicts detected while applying (names, which had to be changed to make them unique). If not empty, the transaction must be rolled back.
	 * @throws NodeException
	 */
	static List<Conflict> applyMerge(Branch branch) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		List<Template> rows = getBranchRows(branch);
		List<Conflict> conflicts = new ArrayList<>();

		Map<Integer, String> expectedNames = new LinkedHashMap<>();
		for (Template row : rows) {
			if (row.isBranchDeleted()) {
				t.getObject(Template.class, row.getBranchOriginId()).delete();
				row.delete();
			} else if (row.getBranchOriginId() > 0) {
				applyToOrigin(row);
				expectedNames.put(row.getBranchOriginId(), row.getName());
				row.delete();
			} else {
				DBUtils.update("UPDATE " + TABLE + " SET branch_id = 0 WHERE id = ?", row.getId());
				t.dirtObjectCache(Template.class, row.getId());
				expectedNames.put(row.getId(), row.getName());
			}
		}

		// names might have been changed to make them unique, this is treated as conflict
		for (Map.Entry<Integer, String> entry : expectedNames.entrySet()) {
			Template merged = t.getObject(Template.class, entry.getKey());
			if (merged == null || !StringUtils.equals(merged.getName(), entry.getValue())) {
				conflicts.add(new Conflict(CONFLICT_TYPE, entry.getKey(), entry.getValue(), Reason.duplicate));
			}
		}
		return conflicts;
	}

	/**
	 * Calculate the hash of the given template (source, markup language, name, description, template tags and object tags), which is used
	 * to detect modifications of the original after it was copied into a branch
	 * @param template template
	 * @return hash
	 * @throws NodeException
	 */
	public static String hash(Template template) throws NodeException {
		com.gentics.contentnode.rest.model.Template model = ModelBuilder.getTemplate(template,
				Arrays.asList(Reference.TEMPLATE_SOURCE, Reference.TEMPLATE_TAGS, Reference.OBJECT_TAGS));
		// remove volatile data, which does not belong to the content of the template
		model.setId(null);
		model.setGlobalId(null);
		model.setCreator(null);
		model.setCdate(0);
		model.setEditor(null);
		model.setEdate(0);
		model.setLocked(false);
		model.setInherited(false);
		model.setInheritedFrom(null);
		model.setMasterNode(null);
		model.setMasterId(null);
		model.setFolderId(null);
		model.setPath(null);
		model.setChannelSetId(null);
		model.setChannelId(null);

		try {
			byte[] digest = MessageDigest.getInstance("SHA-256").digest(HASH_MAPPER.writeValueAsBytes(model));
			StringBuilder hex = new StringBuilder(digest.length * 2);
			for (byte b : digest) {
				hex.append(String.format("%02x", b));
			}
			return hex.toString();
		} catch (JsonProcessingException | NoSuchAlgorithmException e) {
			throw new NodeException("Error while calculating hash of " + template, e);
		}
	}

	/**
	 * Copy the given template of the default branch into the branch (with {@link Template#copy()}, like copying templates with the REST API).
	 * The copy is not linked to folders or nodes (it uses the links of the original).
	 * @param branch branch
	 * @param origin template of the default branch
	 * @param deletionMarker true to create a deletion marker
	 * @return copy
	 * @throws NodeException
	 */
	private static Template copyOnWrite(Branch branch, Template origin, boolean deletionMarker) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();

		Template copy = (Template) origin.copy();
		copy.setBranchId(branch.getId());
		copy.setBranchOriginId(origin.getId());
		copy.setBranchBaseHash(hash(origin));
		copy.setBranchDeleted(deletionMarker);
		copy.save();
		copy.unlock();

		if (logger.isDebugEnabled()) {
			logger.debug(String.format("Copied %s into %s as %s", origin, branch, copy));
		}
		return t.getObject(Template.class, copy.getId());
	}

	/**
	 * Apply the data of the given copy (in a branch) to its original template in the default branch and synchronize the pages
	 * @param copy copy in a branch
	 * @throws NodeException
	 */
	private static void applyToOrigin(Template copy) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Template origin = t.getObject(Template.class, copy.getBranchOriginId(), true);
		origin.copyFrom(copy);
		// like TemplateSaveJob: the pages are synchronized after saving (save(true) synchronizes before the cached template is updated,
		// so the pages would not get new tags). Synchronizing does not commit in between, so the merge stays atomic
		origin.save(false);
		origin.updatePages(0, 0, null, false);
		origin.unlock();
	}

	/**
	 * Check that the given template is not used by pages (also pages in the wastebin), like when deleting templates in the default branch
	 * @param template template
	 * @throws NodeException if the template is used
	 */
	private static void assertUnused(Template template) throws NodeException {
		if (isUsed(template)) {
			CNI18nString message = new CNI18nString("notification.templatedelete.islinked");
			message.setParameter("0", template.getName());
			throw new EntityInUseException(message.toString());
		}
	}

	/**
	 * Check whether the given template is used by pages (also pages in the wastebin)
	 * @param template template
	 * @return true iff used
	 * @throws NodeException
	 */
	private static boolean isUsed(Template template) throws NodeException {
		try (WastebinFilter wb = Wastebin.INCLUDE.set()) {
			return !template.getPages().isEmpty();
		}
	}

	/**
	 * Find the template of the default branch and its row in the branch for the given ID
	 * @param branch branch
	 * @param id ID (local or global) of the template in the default branch (also if it was deleted there) or of the row in the branch
	 * @return pair of template in the default branch (null if it does not exist) and row in the branch (null if none)
	 * @throws NodeException if nothing was found
	 */
	private static Pair<Template, Template> findInBranch(Branch branch, String id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		Template template = t.getObject(Template.class, id);
		if (template == null) {
			Template row = StringUtils.isNumeric(id) ? getBranchRow(branch, Integer.parseInt(id)) : null;
			if (row == null) {
				throw new EntityNotFoundException(I18NHelper.get("template.notfound", id));
			}
			return Pair.of(null, row);
		}
		if (template.getBranchId() == 0) {
			return Pair.of(template, getBranchRow(branch, template.getId()));
		}
		if (template.getBranchId() == branch.getId()) {
			Template origin = template.getBranchOriginId() > 0 ? t.getObject(Template.class, template.getBranchOriginId()) : null;
			return Pair.of(origin, template);
		}
		throw new EntityNotFoundException(I18NHelper.get("template.notfound", id));
	}

	/**
	 * Check whether the name of the given template (in the branch) is used by another template of the default branch, which shares a folder with it
	 * and will still exist with this name after merging
	 * @param row template in the branch
	 * @param overriddenIds IDs of templates, which are overridden in the branch (their names will be the names of the copies)
	 * @return true iff the name is used
	 * @throws NodeException
	 */
	private static boolean isNameUsedInDefault(Template row, List<Integer> overriddenIds) throws NodeException {
		Set<Integer> folderIds = row.getFolderIds();
		if (folderIds.isEmpty()) {
			return false;
		}
		List<Object> params = new ArrayList<>(folderIds);
		params.add(row.getName());
		params.add(row.getBranchOriginId());
		List<Integer> ids = DBUtils.select("SELECT DISTINCT t.id FROM " + TABLE + " t JOIN template_folder tf ON tf.template_id = t.id WHERE tf.folder_id IN ("
				+ StringUtils.repeat("?", ",", folderIds.size()) + ") AND t.branch_id = 0 AND t.name = ? AND t.id != ?", ps -> {
					int index = 1;
					for (Object param : params) {
						ps.setObject(index++, param);
					}
				}, DBUtils.IDLIST);
		return ids.stream().anyMatch(id -> !overriddenIds.contains(id));
	}

	/**
	 * Check whether the current user is allowed to apply the modification of the given template in the branch to the default branch
	 * @param row template in the branch
	 * @throws NodeException if the permission is not granted
	 */
	private static void checkMergePermission(Template row) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		if (row.getBranchOriginId() > 0) {
			Template origin = t.getObject(Template.class, row.getBranchOriginId());
			if (origin == null) {
				// will be detected as conflict
				return;
			}
			boolean granted = row.isBranchDeleted() ? t.getPermHandler().canDelete(origin) : t.getPermHandler().canEdit(origin);
			if (!granted) {
				throw new InsufficientPrivilegesException(I18NHelper.get("template.nopermission", Integer.toString(origin.getId())), origin,
						row.isBranchDeleted() ? PermType.delete : PermType.update);
			}
		} else {
			for (Folder folder : row.getFolders()) {
				if (!t.getPermHandler().canCreate(folder, Template.class, null)) {
					throw new InsufficientPrivilegesException(I18NHelper.get("folder.nopermission", Integer.toString(folder.getId())), folder,
							PermType.create);
				}
			}
		}
	}

	/**
	 * Get all templates (copies, new ones and deletion markers) of the given branch
	 * @param branch branch
	 * @return list of templates
	 * @throws NodeException
	 */
	private static List<Template> getBranchRows(Branch branch) throws NodeException {
		List<Integer> ids = DBUtils.select("SELECT id FROM " + TABLE + " WHERE branch_id = ? ORDER BY id", ps -> ps.setInt(1, branch.getId()), DBUtils.IDLIST);
		return TransactionManager.getCurrentTransaction().getObjects(Template.class, ids);
	}

	/**
	 * Get the template in the branch, which overrides the template with given ID
	 * @param branch branch
	 * @param originId ID of the template in the default branch
	 * @return template in the branch or null
	 * @throws NodeException
	 */
	private static Template getBranchRow(Branch branch, int originId) throws NodeException {
		Integer id = DBUtils.select("SELECT id FROM " + TABLE + " WHERE branch_id = ? AND branch_origin_id = ?", ps -> {
			ps.setInt(1, branch.getId());
			ps.setInt(2, originId);
		}, rs -> rs.next() ? rs.getInt("id") : null);
		return id != null ? TransactionManager.getCurrentTransaction().getObject(Template.class, id) : null;
	}

	/**
	 * Get the IDs of the templates created in the given branch, which are assigned to the given node
	 * @param branch branch
	 * @param nodeId node ID
	 * @return set of template IDs
	 * @throws NodeException
	 */
	public static Set<Integer> getCreatedIds(Branch branch, int nodeId) throws NodeException {
		return DBUtils.select("SELECT t.id FROM " + TABLE + " t JOIN template_node tn ON tn.template_id = t.id WHERE t.branch_id = ? AND t.branch_origin_id = 0"
				+ " AND t.branch_deleted = 0 AND tn.node_id = ?", ps -> {
					ps.setInt(1, branch.getId());
					ps.setInt(2, nodeId);
				}, DBUtils.IDS);
	}

	/**
	 * Get the mapping of the templates of the default branch to their copies in the branch, which is used while the branch is set into the transaction.
	 * Deletion markers are not included (see {@link #renderVariant(Branch, Template)}).
	 * The mapping is loaded once per transaction and branch, and stored as transaction attribute.
	 * @param branch branch
	 * @return map of IDs of overridden templates to the IDs of the copies
	 * @throws NodeException
	 */
	@SuppressWarnings("unchecked")
	private static Map<Integer, Integer> getRenderMapping(Branch branch) throws NodeException {
		Map<String, Object> attributes = TransactionManager.getCurrentTransaction().getAttributes();
		String key = TemplateBranchHandler.class.getName() + ".renderMapping." + branch.getId();
		Map<Integer, Integer> mapping = (Map<Integer, Integer>) attributes.get(key);
		if (mapping == null) {
			Map<Integer, Integer> loaded = new HashMap<>();
			DBUtils.select("SELECT id, branch_origin_id FROM " + TABLE + " WHERE branch_id = ? AND branch_origin_id > 0 AND branch_deleted = 0",
					ps -> ps.setInt(1, branch.getId()), rs -> {
						while (rs.next()) {
							loaded.put(rs.getInt("branch_origin_id"), rs.getInt("id"));
						}
						return null;
					});
			mapping = loaded;
			attributes.put(key, mapping);
		}
		return mapping;
	}
}
