export interface McpServerConfig {
  enabled: boolean;
  port: number;
  host: string;
  authToken?: string;
  autoStart: boolean;
  allowDeviceCommands: boolean;
  logLevel: "debug" | "info" | "warn" | "error";
}

export interface McpToolParameterProperty {
  type: string;
  description?: string;
  enum?: string[];
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, McpToolParameterProperty>;
    required?: string[];
  };
}

export interface McpServerStatus {
  isRunning: boolean;
  port: number;
  url: string;
  connectedClients: number;
  startTime?: string;
  toolsCount: number;
}

export interface AISkillResource {
  id: string;
  title: string;
  category: "flash" | "magisk" | "reverse" | "rom" | "kernel" | "tuning";
  description: string;
  author: string;
  tags: string[];
  systemPrompt: string;
  recommendedModels: string[];
  /** 可执行技能绑定的工具白名单；缺省表示不限制工具（纯提示词技能） */
  allowedTools?: string[];
  /** 推荐执行步骤，注入系统提示词指导 AI 编排工具 */
  steps?: string[];
  /** 是否为绑定工具集的可执行流程技能 */
  executable?: boolean;
}

export interface McpServerResource {
  id: string;
  name: string;
  description: string;
  category: "official" | "community" | "device" | "system" | "web" | "dev" | "ai";
  transport: "sse" | "stdio" | "http";
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  configSnippets: {
    cursor: string;
    claudeDesktop: string;
    antigravity: string;
    windsurf: string;
  };
}
