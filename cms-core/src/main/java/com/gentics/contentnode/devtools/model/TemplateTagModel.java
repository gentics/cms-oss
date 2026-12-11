package com.gentics.contentnode.devtools.model;

import java.util.List;
import java.util.Map;

import jakarta.xml.bind.annotation.XmlRootElement;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;

@XmlRootElement
@JsonIgnoreProperties(ignoreUnknown = true)
public class TemplateTagModel extends TagModel {
	private boolean editableInPage;

	private boolean mandatory;

	@JsonInclude(Include.NON_NULL)
	private Map<String, List<String>> allowedConstructs;

	public boolean isEditableInPage() {
		return editableInPage;
	}

	public void setEditableInPage(boolean editableInPage) {
		this.editableInPage = editableInPage;
	}

	public boolean isMandatory() {
		return mandatory;
	}

	public void setMandatory(boolean mandatory) {
		this.mandatory = mandatory;
	}

	/**
	 * Restrictions for constructs, which may be embedded into parts of the template tag.
	 * Keys are the part keywords, values are the global IDs of the allowed constructs. Parts not contained in the map
	 * are not restricted, an empty list means that no tags may be embedded at all.
	 * @return map of part keywords to construct global IDs (may be null)
	 */
	public Map<String, List<String>> getAllowedConstructs() {
		return allowedConstructs;
	}

	/**
	 * Set the restrictions for constructs
	 * @param allowedConstructs map of part keywords to construct global IDs
	 */
	public void setAllowedConstructs(Map<String, List<String>> allowedConstructs) {
		this.allowedConstructs = allowedConstructs;
	}
}
