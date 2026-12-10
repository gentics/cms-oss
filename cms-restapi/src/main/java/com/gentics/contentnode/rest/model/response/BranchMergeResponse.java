package com.gentics.contentnode.rest.model.response;

import java.io.Serializable;
import java.util.ArrayList;
import java.util.List;

import jakarta.xml.bind.annotation.XmlRootElement;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * Response to merging a branch into the default branch.
 * If the merge was rejected, the list of conflicts contains the reasons.
 */
@XmlRootElement
public class BranchMergeResponse extends GenericResponse {
	/**
	 * Serial Version UID
	 */
	private static final long serialVersionUID = 6619028446725183730L;

	private List<Conflict> conflicts = new ArrayList<>();

	/**
	 * Create empty instance
	 */
	public BranchMergeResponse() {
	}

	/**
	 * Create instance with message and response info
	 * @param message message
	 * @param responseInfo response info
	 */
	public BranchMergeResponse(Message message, ResponseInfo responseInfo) {
		super(message, responseInfo);
	}

	/**
	 * List of conflicts, which prevented the merge. Empty if the merge succeeded.
	 * @return list of conflicts
	 */
	public List<Conflict> getConflicts() {
		return conflicts;
	}

	/**
	 * Set the conflicts
	 * @param conflicts list of conflicts
	 */
	public void setConflicts(List<Conflict> conflicts) {
		this.conflicts = conflicts;
	}

	/**
	 * Reason of a merge conflict
	 */
	public static enum Reason {
		/**
		 * The original object was modified in the default branch after it was modified in the branch
		 */
		modified,

		/**
		 * The original object was deleted in the default branch after it was modified in the branch
		 */
		deleted,

		/**
		 * The keyword of the object is already used by another object in the default branch
		 */
		duplicate,

		/**
		 * The object was deleted in the branch, but the original object is still in use
		 */
		inuse
	}

	/**
	 * A single merge conflict
	 */
	@XmlRootElement
	@JsonIgnoreProperties(ignoreUnknown = true)
	public static class Conflict implements Serializable {
		/**
		 * Serial Version UID
		 */
		private static final long serialVersionUID = -3195738110427683254L;

		private String type;

		private Integer id;

		private String keyword;

		private Reason reason;

		/**
		 * Create empty instance
		 */
		public Conflict() {
		}

		/**
		 * Create an instance
		 * @param type object type
		 * @param id object ID (ID of the object in the default branch, if the object exists there, otherwise ID in the branch)
		 * @param keyword object keyword
		 * @param reason reason
		 */
		public Conflict(String type, Integer id, String keyword, Reason reason) {
			this.type = type;
			this.id = id;
			this.keyword = keyword;
			this.reason = reason;
		}

		/**
		 * Type of the conflicting object (e.g. <code>construct</code>)
		 * @return type
		 */
		public String getType() {
			return type;
		}

		/**
		 * Set the type
		 * @param type type
		 */
		public void setType(String type) {
			this.type = type;
		}

		/**
		 * ID of the conflicting object. This is the ID of the object in the default branch, if the object exists there, otherwise the ID in the branch.
		 * @return ID
		 */
		public Integer getId() {
			return id;
		}

		/**
		 * Set the ID
		 * @param id ID
		 */
		public void setId(Integer id) {
			this.id = id;
		}

		/**
		 * Keyword of the conflicting object
		 * @return keyword
		 */
		public String getKeyword() {
			return keyword;
		}

		/**
		 * Set the keyword
		 * @param keyword keyword
		 */
		public void setKeyword(String keyword) {
			this.keyword = keyword;
		}

		/**
		 * Reason of the conflict
		 * @return reason
		 */
		public Reason getReason() {
			return reason;
		}

		/**
		 * Set the reason
		 * @param reason reason
		 */
		public void setReason(Reason reason) {
			this.reason = reason;
		}
	}
}
