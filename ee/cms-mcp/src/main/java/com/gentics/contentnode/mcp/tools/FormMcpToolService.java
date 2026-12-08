package com.gentics.contentnode.mcp.tools;

import java.util.List;

import com.gentics.contentnode.mcp.AbstractMcpTool;
import com.gentics.contentnode.mcp.McpToolService;

/**
 * Adds the Forms tools to the MCP server. They are always registered: the server registers its tools
 * once at startup, possibly before the form type configuration is loaded, so each tool checks
 * {@link com.gentics.contentnode.etc.Feature#FORMS} when it is called (see {@link Forms#resource()}).
 */
public class FormMcpToolService implements McpToolService {
	@Override
	public List<AbstractMcpTool> tools() {
		return List.of(new GetFormTool(), new ListFormTypesTool(), new GetFormTypeTool(), new CreateFormTool(),
				new UpdateFormTool(), new DeleteFormTool(), new PublishFormTool());
	}
}
