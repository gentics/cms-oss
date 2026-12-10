package com.gentics.contentnode.branch;

import java.util.Map;

import com.gentics.api.lib.exception.NodeException;
import com.gentics.contentnode.factory.Transaction;
import com.gentics.contentnode.factory.TransactionManager;
import com.gentics.contentnode.object.Branch;

/**
 * {@link AutoCloseable} implementation that will set the given branch into the current transaction when created and
 * restore the previous state in {@link #close()}.<br>
 * While a branch is set, all objects loaded (not for update) through the transaction are replaced by their variants in the branch,
 * see {@link com.gentics.contentnode.factory.ObjectFactory#doBranchFallback(com.gentics.contentnode.object.NodeObject, Branch)}.
 */
public class BranchTrx implements AutoCloseable {
	/**
	 * Name of the transaction attribute holding the current branch
	 */
	public final static String ATTRIBUTE = "branch";

	/**
	 * Modified transaction
	 */
	protected Transaction t;

	/**
	 * Branch, which was set before
	 */
	protected Object previous;

	/**
	 * Flag marking whether a branch was set before
	 */
	protected boolean hadPrevious;

	/**
	 * Get the branch, which is currently set in the current transaction
	 * @return branch or null (if no branch is set or no transaction is active)
	 */
	public static Branch getCurrentBranch() {
		Transaction t = TransactionManager.getCurrentTransactionOrNull();
		if (t == null) {
			return null;
		}
		Object branch = t.getAttributes().get(ATTRIBUTE);
		return branch instanceof Branch ? (Branch) branch : null;
	}

	/**
	 * Create an instance, which sets the given branch into the current transaction.
	 * If the branch is null, no branch is set (objects are loaded as they are) until the instance is closed.
	 * @param branch branch (may be null)
	 * @throws NodeException
	 */
	public BranchTrx(Branch branch) throws NodeException {
		t = TransactionManager.getCurrentTransaction();
		Map<String, Object> attributes = t.getAttributes();
		hadPrevious = attributes.containsKey(ATTRIBUTE);
		previous = attributes.put(ATTRIBUTE, branch);
	}

	@Override
	public void close() {
		Map<String, Object> attributes = t.getAttributes();
		if (hadPrevious) {
			attributes.put(ATTRIBUTE, previous);
		} else {
			attributes.remove(ATTRIBUTE);
		}
	}
}
