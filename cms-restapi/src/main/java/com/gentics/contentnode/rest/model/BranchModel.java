package com.gentics.contentnode.rest.model;

import java.io.Serializable;

import jakarta.xml.bind.annotation.XmlRootElement;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * REST Model of a branch
 */
@XmlRootElement
@JsonIgnoreProperties(ignoreUnknown=true)
public class BranchModel extends AbstractModel implements Serializable {
	/**
	 * Serial Version UID
	 */
	private static final long serialVersionUID = -4083452618936207121L;

	private Integer id;

	private String name;

	private String description;

	private User creator;

	private int cdate;

	private User editor;

	private int edate;

	/**
	 * Internal ID of the branch
	 * @return ID
	 */
	public Integer getId() {
		return id;
	}

	/**
	 * Set the internal ID
	 * @param id ID
	 * @return fluent API
	 */
	public BranchModel setId(Integer id) {
		this.id = id;
		return this;
	}

	/**
	 * Name of the branch, which must be unique
	 * @return name
	 */
	public String getName() {
		return name;
	}

	/**
	 * Set the name
	 * @param name name
	 * @return fluent API
	 */
	public BranchModel setName(String name) {
		this.name = name;
		return this;
	}

	/**
	 * Description of the branch
	 * @return description
	 */
	public String getDescription() {
		return description;
	}

	/**
	 * Set the description
	 * @param description description
	 * @return fluent API
	 */
	public BranchModel setDescription(String description) {
		this.description = description;
		return this;
	}

	/**
	 * Creator of the branch
	 * @return creator
	 */
	public User getCreator() {
		return creator;
	}

	/**
	 * Set the creator
	 * @param creator creator
	 * @return fluent API
	 */
	public BranchModel setCreator(User creator) {
		this.creator = creator;
		return this;
	}

	/**
	 * Creation timestamp
	 * @return creation timestamp
	 */
	public int getCdate() {
		return cdate;
	}

	/**
	 * Set the creation timestamp
	 * @param cdate creation timestamp
	 * @return fluent API
	 */
	public BranchModel setCdate(int cdate) {
		this.cdate = cdate;
		return this;
	}

	/**
	 * Last editor of the branch
	 * @return editor
	 */
	public User getEditor() {
		return editor;
	}

	/**
	 * Set the editor
	 * @param editor editor
	 * @return fluent API
	 */
	public BranchModel setEditor(User editor) {
		this.editor = editor;
		return this;
	}

	/**
	 * Timestamp of the last edit
	 * @return edit timestamp
	 */
	public int getEdate() {
		return edate;
	}

	/**
	 * Set the edit timestamp
	 * @param edate edit timestamp
	 * @return fluent API
	 */
	public BranchModel setEdate(int edate) {
		this.edate = edate;
		return this;
	}
}
