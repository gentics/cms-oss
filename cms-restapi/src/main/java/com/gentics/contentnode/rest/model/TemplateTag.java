package com.gentics.contentnode.rest.model;

import java.util.List;
import java.util.Map;

import jakarta.xml.bind.annotation.XmlRootElement;

/**
 * Tag object representing a templaetag in the GCN
 * 
 * @author johannes
 */
@XmlRootElement
public class TemplateTag extends Tag {

	/**
	 * Default uid
	 */
	private static final long serialVersionUID = 4482787195062242170L;

	/**
	 * Flag that is used to determine whether the template tag is editable in page or not
	 */
	Boolean editableInPage;

	/**
	 * Flag that is used to determine whether the template tag is mandatory or not
	 */
	Boolean mandatory;

	/**
	 * Restrictions for constructs, which may be embedded into parts of the template tag
	 */
	Map<String, List<Integer>> allowedConstructs;

	/**
	 * Get the flag that defines whether the tag is mandatory or not
	 * 
	 * @return
	 */
	public Boolean getMandatory() {
		return mandatory;
	}

	/**
	 * Set the mandatory flag for this template tag
	 * 
	 * @param Flag
	 *            that defines whether the tag is mandatory
	 */
	public void setMandatory(Boolean mandatory) {
		this.mandatory = mandatory;
	}

	/**
	 * Get the flag that defines whether the tag is editable in page or not
	 * 
	 * @return
	 */
	public Boolean getEditableInPage() {
		return editableInPage;
	}

	/**
	 * Set the editable in page flag for this template tag
	 * 
	 * @param Flag
	 *            that defines whether the tag is editable in page
	 */
	public void setEditableInPage(Boolean editableInPage) {
		this.editableInPage = editableInPage;
	}

	/**
	 * Restrictions for constructs, which may be embedded into text parts of the template tag.
	 * The keys are the keywords of the restricted parts, the values are the lists of IDs of constructs, which are allowed to be
	 * embedded into the part. Parts, which are not contained in the map (or have a null value), are not restricted. An empty
	 * list means that no tags may be embedded into the part at all.
	 * When saving, a null map leaves the current restrictions unchanged, a non-null map replaces all restrictions of the tag.
	 * @return map of part keywords to lists of allowed construct IDs
	 */
	public Map<String, List<Integer>> getAllowedConstructs() {
		return allowedConstructs;
	}

	/**
	 * Set the restrictions for embedded constructs
	 * @param allowedConstructs map of part keywords to lists of allowed construct IDs
	 */
	public void setAllowedConstructs(Map<String, List<Integer>> allowedConstructs) {
		this.allowedConstructs = allowedConstructs;
	}
}
