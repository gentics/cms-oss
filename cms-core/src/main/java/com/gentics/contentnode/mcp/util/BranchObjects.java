package com.gentics.contentnode.mcp.util;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.branch.ConstructBranchHandler;
import com.gentics.contentnode.branch.CrFragmentBranchHandler;
import com.gentics.contentnode.branch.DatasourceBranchHandler;
import com.gentics.contentnode.branch.ObjectTagDefinitionBranchHandler;
import com.gentics.contentnode.branch.PortalImplementationBranchHandler;
import com.gentics.contentnode.branch.TemplateBranchHandler;
import com.gentics.contentnode.db.DBUtils;
import com.gentics.contentnode.factory.C;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.object.Construct;
import com.gentics.contentnode.object.Datasource;
import com.gentics.contentnode.object.NodeObject;
import com.gentics.contentnode.object.ObjectTagDefinition;
import com.gentics.contentnode.object.PortalImplementation;
import com.gentics.contentnode.object.Template;
import com.gentics.contentnode.object.cr.CrFragment;

/**
 * The objects a branch creates, changes or deletes, for the branch tools: read from the branch columns of the tables
 * of every object type the CMS branches ({@code branch_id}, {@code branch_origin_id}, {@code branch_deleted}), with a
 * fingerprint over their contents made of the CMS's own per-object hashes (which leave out metadata like timestamps).
 */
public final class BranchObjects {
	/**
	 * The object types, as named by the contract (and by the conflicts of a merge)
	 */
	public static final List<String> TYPES = List.of("construct", "template", "portalimplementation", "datasource",
			"cr_fragment", "objectproperty");

	/**
	 * One object the branch changes
	 * @param type object type
	 * @param id ID by which the branch addresses it: the original's ID for a copy, its own ID for an object created
	 *        in the branch
	 * @param originalId ID of the original, null for an object created in the branch
	 * @param change created, modified or deleted
	 */
	@JsonInclude(Include.ALWAYS)
	public record Change(String type, int id, Integer originalId, String change) {
	}

	/**
	 * Private constructor
	 */
	private BranchObjects() {
	}

	/**
	 * Get the changes of the branch, sorted by type and ID. Must be called in a transaction.
	 * @param branch branch
	 * @return changes
	 * @throws NodeException
	 */
	public static List<Change> changes(Branch branch) throws NodeException {
		List<Change> changes = new ArrayList<>();
		for (String type : TYPES) {
			String sql = "SELECT %s AS own_id, branch_origin_id, branch_deleted FROM %s WHERE branch_id = ? ORDER BY own_id"
					.formatted(idColumn(type), table(type));
			DBUtils.select(sql, ps -> ps.setInt(1, branch.getId()), rs -> {
				while (rs.next()) {
					int origin = rs.getInt("branch_origin_id");
					String change = origin == 0 ? "created" : rs.getBoolean("branch_deleted") ? "deleted" : "modified";
					changes.add(new Change(type, origin > 0 ? origin : rs.getInt("own_id"), origin > 0 ? origin : null,
							change));
				}
				return null;
			});
		}
		return changes;
	}

	/**
	 * Calculate the fingerprint of the branch: a SHA-256 over every changed object's type, ID, kind of change and the
	 * CMS's hash of its contents in the branch. Equal contents give equal fingerprints. Must be called in a transaction.
	 * @param branch branch
	 * @param changes changes of the branch
	 * @return fingerprint, prefixed with "sha256:"
	 * @throws NodeException
	 */
	public static String fingerprint(Branch branch, List<Change> changes) throws NodeException {
		try {
			MessageDigest digest = MessageDigest.getInstance("SHA-256");
			for (Change change : changes) {
				String contents = change.change().equals("deleted") ? "" : hash(change.type(), ownId(branch, change));
				digest.update("%s:%d:%s:%s\n".formatted(change.type(), change.id(), change.change(), contents)
						.getBytes(StandardCharsets.UTF_8));
			}
			return "sha256:" + HexFormat.of().formatHex(digest.digest());
		} catch (java.security.NoSuchAlgorithmException e) {
			throw new NodeException("SHA-256 is not available", e);
		}
	}

	/**
	 * Get the ID of the branch's own row of a changed object
	 * @param branch branch
	 * @param change change
	 * @return ID of the row in the branch
	 * @throws NodeException
	 */
	private static int ownId(Branch branch, Change change) throws NodeException {
		if (change.originalId() == null) {
			return change.id();
		}
		String sql = "SELECT %s AS own_id FROM %s WHERE branch_id = ? AND branch_origin_id = ?".formatted(idColumn(change.type()),
				table(change.type()));
		return DBUtils.select(sql, ps -> {
			ps.setInt(1, branch.getId());
			ps.setInt(2, change.originalId());
		}, DBUtils.firstInt("own_id"));
	}

	/**
	 * Hash the contents of an object row with the CMS's branch handler for its type
	 * @param type object type
	 * @param id ID of the row
	 * @return hash, empty if the object cannot be loaded
	 * @throws NodeException
	 */
	private static String hash(String type, int id) throws NodeException {
		Transaction t = TransactionManager.getCurrentTransaction();
		NodeObject object = t.getObject(objectClass(type), id);
		if (object == null) {
			return "";
		}
		return switch (type) {
		case "construct" -> ConstructBranchHandler.hash((Construct) object);
		case "template" -> TemplateBranchHandler.hash((Template) object);
		case "portalimplementation" -> PortalImplementationBranchHandler.hash((PortalImplementation) object);
		case "datasource" -> DatasourceBranchHandler.hash((Datasource) object);
		case "cr_fragment" -> CrFragmentBranchHandler.hash((CrFragment) object);
		default -> ObjectTagDefinitionBranchHandler.hash((ObjectTagDefinition) object);
		};
	}

	/**
	 * Get the table of an object type
	 * @param type object type
	 * @return table
	 */
	private static String table(String type) {
		return switch (type) {
		case "construct" -> "construct";
		case "template" -> "template";
		case "portalimplementation" -> C.Tables.PORTAL_IMPLEMENTATION;
		case "datasource" -> C.Tables.DATASOURCE;
		case "cr_fragment" -> C.Tables.CR_FRAGMENT;
		default -> C.Tables.OBJPROP;
		};
	}

	/**
	 * Get the ID column of an object type's table (object properties are keyed by their definition)
	 * @param type object type
	 * @return column
	 */
	private static String idColumn(String type) {
		return type.equals("objectproperty") ? "objtag_id" : "id";
	}

	/**
	 * Get the object class of an object type
	 * @param type object type
	 * @return class
	 */
	private static Class<? extends NodeObject> objectClass(String type) {
		return switch (type) {
		case "construct" -> Construct.class;
		case "template" -> Template.class;
		case "portalimplementation" -> PortalImplementation.class;
		case "datasource" -> Datasource.class;
		case "cr_fragment" -> CrFragment.class;
		default -> ObjectTagDefinition.class;
		};
	}
}
