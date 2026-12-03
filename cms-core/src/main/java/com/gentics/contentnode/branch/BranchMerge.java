package com.gentics.contentnode.branch;

import java.util.ArrayList;
import java.util.List;

import jakarta.ws.rs.core.Response.Status;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.exception.RestMappedException;
import com.gentics.contentnode.i18n.I18NHelper;
import com.gentics.contentnode.object.Branch;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse;
import com.gentics.contentnode.rest.model.response.BranchMergeResponse.Conflict;
import com.gentics.contentnode.rest.model.response.Message;
import com.gentics.contentnode.rest.model.response.ResponseCode;
import com.gentics.contentnode.rest.model.response.ResponseInfo;

/**
 * Merging and deleting branches for all object types, which can be modified in branches.
 * The conflicts of all object types are detected before anything is changed, so a branch is merged as a whole or not at all.
 */
public final class BranchMerge {
	/**
	 * Private constructor
	 */
	private BranchMerge() {
	}

	/**
	 * Merge the given branch into the default branch. If any conflicts are detected, nothing is changed and a {@link RestMappedException}
	 * containing a {@link BranchMergeResponse} with the list of conflicts is thrown.
	 * @param branch branch
	 * @throws NodeException
	 */
	public static void merge(Branch branch) throws NodeException {
		List<Conflict> conflicts = new ArrayList<>();
		conflicts.addAll(ConstructBranchHandler.checkMerge(branch));
		conflicts.addAll(PortalImplementationBranchHandler.checkMerge(branch));
		conflicts.addAll(DatasourceBranchHandler.checkMerge(branch));
		conflicts.addAll(CrFragmentBranchHandler.checkMerge(branch));
		conflicts.addAll(ObjectTagDefinitionBranchHandler.checkMerge(branch));
		conflicts.addAll(TemplateBranchHandler.checkMerge(branch));
		if (!conflicts.isEmpty()) {
			throwConflicts(branch, conflicts);
		}

		conflicts.addAll(ConstructBranchHandler.applyMerge(branch));
		conflicts.addAll(PortalImplementationBranchHandler.applyMerge(branch));
		// datasources after constructs: parts of merged constructs, which reference datasource copies, are changed to reference the originals
		conflicts.addAll(DatasourceBranchHandler.applyMerge(branch));
		conflicts.addAll(CrFragmentBranchHandler.applyMerge(branch));
		conflicts.addAll(ObjectTagDefinitionBranchHandler.applyMerge(branch));
		// templates last: their tags may use constructs and datasources, which were merged before
		conflicts.addAll(TemplateBranchHandler.applyMerge(branch));
		if (!conflicts.isEmpty()) {
			// the exception causes the transaction to be rolled back, so the changes made so far are discarded
			throwConflicts(branch, conflicts);
		}
	}

	/**
	 * Remove all modifications made in the given branch (for all object types)
	 * @param branch branch
	 * @throws NodeException
	 */
	public static void deleteAll(Branch branch) throws NodeException {
		// templates first: their tags may use constructs created in the branch
		TemplateBranchHandler.deleteAll(branch);
		ConstructBranchHandler.deleteAll(branch);
		PortalImplementationBranchHandler.deleteAll(branch);
		// datasources after constructs, so that no construct of the branch references a removed datasource
		DatasourceBranchHandler.deleteAll(branch);
		CrFragmentBranchHandler.deleteAll(branch);
		ObjectTagDefinitionBranchHandler.deleteAll(branch);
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
}
