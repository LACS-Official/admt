import React, { useState } from "react";
import {makeStyles, Text, Switch, Field, Input, Select, Slider, Button, Spinner, Divider, Badge, Dialog, DialogSurface, DialogBody, DialogTitle, DialogContent, DialogActions} from "@fluentui/react-components";
import {Wand24Regular, Save24Regular, ArrowUpload24Regular, ArrowDownload24Regular, Delete24Regular, Add24Regular, Eye24Regular, EyeOff24Regular, Server24Regular, Copy24Regular, Checkmark24Regular, Dismiss24Regular, Settings24Regular} from "@fluentui/react-icons";
import { fetch } from "@tauri-apps/plugin-http";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { useAppStore } from "../../stores/appStore";
import { useAIChatStore } from "../../stores/aiChatStore";
import { useMcpStore } from "../../stores/mcpStore";
import { useTranslation } from "react-i18next";
import logService from "../../services/logService";
import AIModelListDialog from "./AIModelListDialog";

const useStyles = makeStyles({
  container: {
    padding: "0",
    height: "auto",
    overflow: "visible",
    backgroundColor: "transparent",
    boxSizing: "border-box",
  },
  content: {
    display: "flex",
    flexDirection: "column",
    gap: "22px",
    width: "100%",
    margin: "0 auto",
  },
  headerSection: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "4px 0",
  },
  titleWrapper: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },
  titleText: {
    fontWeight: "600",
    fontSize: "18px",
    color: "var(--colorNeutralForeground1)",
  },
  subtitleText: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground3)",
  },
  mainGrid: {
    display: "grid",
    gridTemplateColumns: "1.3fr 1fr",
    gap: "12px",
    alignItems: "stretch",
    "@media (max-width: 900px)": {
      gridTemplateColumns: "1fr",
    },
  },
  sideColumn: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    justifyContent: "space-between",
  },
  primaryCard: {
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    boxShadow: "0 1px 2px rgba(0, 0, 0, 0.04)",
    backgroundColor: "var(--colorNeutralBackground1)",
    display: "flex",
    flexDirection: "column",
  },
  cardHeader: {
    padding: "12px 16px 4px 16px",
    "& .fui-CardHeader__image": {
      paddingRight: "10px",
    },
    "& .fui-CardHeader__image svg": {
      width: "20px",
      height: "20px",
    },
  },
  cardContent: {
    padding: "4px 16px 12px 16px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    flex: 1,
    justifyContent: "space-between",
  },
  gridTwoCols: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "12px",
    "@media (max-width: 640px)": {
      gridTemplateColumns: "1fr",
    },
  },
  actionCard: {
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
    padding: "12px 14px",
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    gap: "8px",
    flex: 1,
    boxSizing: "border-box",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    boxShadow: "0 2px 8px rgba(0, 0, 0, 0.02)",
    ":hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
      boxShadow: "0 4px 12px rgba(0, 0, 0, 0.04)",
      transform: "translateY(-1px)",
    },
  },
  actionCardTop: {
    display: "flex",
    alignItems: "flex-start",
    gap: "12px",
  },
  actionCardIcon: {
    padding: "8px",
    borderRadius: "var(--admt-radius-control)",
    backgroundColor: "var(--colorBrandBackground2)",
    color: "var(--colorBrandForeground1)",
    fontSize: "20px",
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  pillButton: {
    borderRadius: "var(--admt-radius-pill)",
    fontWeight: 500,
  },
  input: {
    width: "100%",
  },
  codeBox: {
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    fontSize: "12px",
    backgroundColor: "var(--colorNeutralBackground3)",
    padding: "12px",
    borderRadius: "var(--admt-radius-control)",
    border: "1px solid var(--colorNeutralStroke2)",
    whiteSpace: "pre-wrap",
    overflowX: "auto",
    maxHeight: "160px",
  },
});

const AISettingsPanel: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { config, updateConfig, saveToDisk, setStatusBarMessage } = useAppStore();
  const {
    aiPresets,
    activePresetId,
    savePreset,
    deletePreset,
    applyPreset,
    importPresets,
  } = useAIChatStore();
  const {
    config: mcpConfig,
    status: mcpStatus,
    updateConfig: updateMcpConfig,
    setDeviceCommandsAllowed,
    startServer: startMcpServer,
    stopServer: stopMcpServer,
  } = useMcpStore();

  // 弹窗状态管理（将非主要/过多设置改为弹窗）
  const [isAdvancedModalOpen, setIsAdvancedModalOpen] = useState(false);
  const [isPresetModalOpen, setIsPresetModalOpen] = useState(false);
  const [isMcpModalOpen, setIsMcpModalOpen] = useState(false);
  const [isModelsModalOpen, setIsModelsModalOpen] = useState(false);

  // 核心输入与临时状态
  const [newPresetName, setNewPresetName] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [modelCatalogCount, setModelCatalogCount] = useState(0);
  const [selectedMcpClient, setSelectedMcpClient] = useState<"cursor" | "claudeDesktop" | "antigravity" | "windsurf">("cursor");
  const [isCopiedMcp, setIsCopiedMcp] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [testStatus, setTestStatus] = useState<{
    type: "idle" | "loading" | "success" | "error";
    message?: string;
  }>({ type: "idle" });

  const handleToggleMcpServer = async (checked: boolean) => {
    if (checked) {
      const ok = await startMcpServer();
      if (ok) {
        setStatusBarMessage({
          type: "success",
          message: `ADMT MCP 本地服务已启动 (端口 ${mcpConfig.port})`,
        });
      } else {
        setStatusBarMessage({
          type: "error",
          message: "ADMT MCP 本地服务启动失败",
        });
      }
    } else {
      await stopMcpServer();
      setStatusBarMessage({
        type: "info",
        message: "ADMT MCP 本地服务已停止",
      });
    }
  };

  const getMcpClientSnippet = () => {
    const port = mcpConfig.port || 39860;
    const host = mcpConfig.host || "127.0.0.1";
    const token = (mcpConfig.authToken || "").trim();
    const sseUrl = `http://${host}:${port}/sse${token ? `?token=${encodeURIComponent(token)}` : ""}`;

    switch (selectedMcpClient) {
      case "cursor":
        return JSON.stringify(
          {
            mcpServers: {
              "admt-manager": {
                url: sseUrl,
              },
            },
          },
          null,
          2
        );
      case "claudeDesktop":
        return JSON.stringify(
          {
            mcpServers: {
              "admt-manager": {
                url: sseUrl,
              },
            },
          },
          null,
          2
        );
      case "antigravity":
        return JSON.stringify(
          {
            mcpServers: {
              "admt-manager": {
                url: sseUrl,
              },
            },
          },
          null,
          2
        );
      case "windsurf":
        return JSON.stringify(
          {
            mcpServers: {
              "admt-manager": {
                serverUrl: sseUrl,
              },
            },
          },
          null,
          2
        );
    }
  };

  const handleCopyMcpConfig = async () => {
    try {
      await navigator.clipboard.writeText(getMcpClientSnippet());
      setIsCopiedMcp(true);
      setTimeout(() => setIsCopiedMcp(false), 2000);
      setStatusBarMessage({
        type: "success",
        message: "MCP 客户端配置代码已复制到剪贴板",
      });
    } catch {
      setStatusBarMessage({
        type: "error",
        message: "复制失败，请手动选择复制",
      });
    }
  };

  const handleOpenModelList = () => {
    const { provider, apiKey } = config.ai || {};
    if (!apiKey && provider !== "local") {
      setStatusBarMessage({
        type: "error",
        message: "获取模型前请先填写 API Key",
      });
      return;
    }
    setIsModelsModalOpen(true);
  };

  const handleExportPresets = async () => {
    if (aiPresets.length === 0) {
      setStatusBarMessage({
        type: "warning",
        message: "当前没有任何可导出的 AI 方案",
      });
      return;
    }
    try {
      const filePath = await save({
        filters: [{ name: "JSON", extensions: ["json"] }],
        defaultPath: "ai_presets.json",
      });
      if (filePath) {
        await writeTextFile(filePath, JSON.stringify(aiPresets, null, 2));
        setStatusBarMessage({
          type: "success",
          message: "方案导出成功",
        });
      }
    } catch (error: any) {
      logService.error("导出方案失败", "AISettings", { error: error.message, category: "ai" });
      setStatusBarMessage({
        type: "error",
        message: `导出方案失败: ${error.message}`,
      });
    }
  };

  const handleImportPresets = async () => {
    try {
      const filePath = await open({
        filters: [{ name: "JSON", extensions: ["json"] }],
        multiple: false,
      });
      if (filePath && typeof filePath === "string") {
        const content = await readTextFile(filePath);
        const parsed = JSON.parse(content);
        if (Array.isArray(parsed)) {
          const isValid = parsed.every(p =>
            p && typeof p === "object" && "name" in p && "provider" in p && "apiKey" in p
          );
          if (isValid) {
            importPresets(parsed);
            setStatusBarMessage({
              type: "success",
              message: `成功导入 ${parsed.length} 个方案`,
            });
          } else {
            throw new Error("文件格式不正确，缺少必要的方案字段");
          }
        } else {
          throw new Error("导入的文件必须是方案数组");
        }
      }
    } catch (error: any) {
      logService.error("导入方案失败", "AISettings", { error: error.message, category: "ai" });
      setStatusBarMessage({
        type: "error",
        message: `导入方案失败: ${error.message}`,
      });
    }
  };

  const handleSaveAsPreset = () => {
    if (!newPresetName.trim()) {
      setStatusBarMessage({
        type: "error",
        message: "请输入方案名称",
      });
      return;
    }
    const { provider, apiKey, endpoint, temperature } = config.ai || {};
    const newId = savePreset({
      name: newPresetName.trim(),
      provider: provider || "openai",
      model: config.ai?.model || "",
      apiKey: apiKey || "",
      endpoint: endpoint || "",
      temperature: temperature ?? 1.0,
    });
    setNewPresetName("");
    setStatusBarMessage({
      type: "success",
      message: `方案「${newPresetName.trim()}」保存成功并已应用`,
    });
    applyPreset(newId);
  };

  const handleAIUpdate = (updates: Partial<typeof config.ai>) => {
    if (updates.provider !== undefined || updates.endpoint !== undefined) {
      setModelCatalogCount(0);
    }
    updateConfig({
      ai: {
        ...config.ai,
        ...(updates as any),
      },
    });
  };

  const handleSaveConfig = async () => {
    setIsSaving(true);
    try {
      const success = await saveToDisk();
      if (success) {
        setStatusBarMessage({
          type: "success",
          message: t("settings.ai_save_success"),
        });
      } else {
        setStatusBarMessage({
          type: "error",
          message: t("settings.ai_save_failed", { error: "Unknown error" }),
        });
      }
    } catch (error: any) {
      setStatusBarMessage({
        type: "error",
        message: t("settings.ai_save_failed", { error: error.message || error }),
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTestStatus({ type: "loading" });
    const { provider, apiKey, endpoint } = config.ai || {};
    const safeEndpoint = endpoint ? endpoint.replace(/key=[^&]+/g, "key=******") : "";
    logService.info(`开始测试 AI 连接: ${provider}`, "AISettings", { endpoint: safeEndpoint, category: "network" });

    try {
      if (!apiKey && provider !== "local") {
        throw new Error("API Key 不能为空");
      }

      let url = "";
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      const baseEndpoint = (endpoint || "").trim().replace(/\/+$/, "");
      if (!baseEndpoint) {
        throw new Error("请先填写接口地址");
      }
      if (!/^https?:\/\//i.test(baseEndpoint)) {
        throw new Error("接口地址需以 http:// 或 https:// 开头");
      }
      const isOpenAICompatiblePost = ["zhipu", "deepseek", "groq", "qwen", "siliconflow"].includes(provider);

      // NVIDIA 的 /models 可直接校验 Key 与端点；不要用固定模型发 chat 请求，
      // 平台会下线旧模型并返回 HTTP 410，导致连接测试误报失败。
      if (provider === "openai" || provider === "local" || provider === "nvidia") {
        url = `${baseEndpoint}/models`;
        headers["Authorization"] = `Bearer ${apiKey}`;
      } else if (provider === "anthropic") {
        url = `${baseEndpoint}/messages`;
        headers["x-api-key"] = apiKey;
        headers["anthropic-version"] = "2023-06-01";
        headers["anthropic-dangerous-direct-browser-access"] = "true";
      } else if (provider === "google") {
        url = `${baseEndpoint}/v1beta/models?key=${apiKey}`;
      } else if (isOpenAICompatiblePost) {
        url = `${baseEndpoint}/chat/completions`;
        headers["Authorization"] = `Bearer ${apiKey}`;
      }
      if (!url) {
        throw new Error(`暂不支持测试该服务商: ${provider}`);
      }

      let response: Response;
      const requestOptions = {
        method: provider === "anthropic" || isOpenAICompatiblePost ? "POST" : "GET",
        headers,
        body: provider === "anthropic" ? JSON.stringify({
          model: "claude-3-haiku-20240307",
          max_tokens: 1,
          messages: [{ role: "user", content: "hi" }]
        }) : isOpenAICompatiblePost ? JSON.stringify({
          model: provider === "zhipu" ? "glm-4" :
            provider === "deepseek" ? "deepseek-chat" :
              provider === "groq" ? "llama3-8b-8192" :
                provider === "qwen" ? "qwen-turbo" :
                  provider === "siliconflow" ? "deepseek-ai/DeepSeek-V3" : "gpt-5.6-terra",
          max_tokens: 1,
          messages: [{ role: "user", content: "hi" }]
        }) : undefined,
      };

      try {
        response = await fetch(url, requestOptions);
      } catch (httpErr: any) {
        if (
          typeof window !== "undefined" &&
          window.fetch &&
          (httpErr?.message?.includes("not allowed on the configured scope") ||
            httpErr?.message?.includes("scope"))
        ) {
          logService.warn("Tauri http 插件权限拦截，已回退至原生 fetch", "AISettings", {
            error: httpErr.message,
            url,
          });
          response = await window.fetch(url, requestOptions);
        } else {
          throw httpErr;
        }
      }

      if (response.ok) {
        setTestStatus({ type: "idle" });
        setStatusBarMessage({
          type: "success",
          message: t("settings.ai_test_success"),
        });
        logService.info(`AI 连接测试成功: ${provider} (状态码: ${response.status})`, "AISettings", { category: "network" });
        setTimeout(() => setIsModelsModalOpen(true), 300);
      } else {
        const errorData = await response.text();
        let errorMsg = `HTTP ${response.status} (${response.statusText || "Error"})`;
        try {
          const json = JSON.parse(errorData);
          errorMsg = json.error?.message || json.message || json.detail || json.title || errorMsg;
        } catch {
          errorMsg = `${errorMsg} (解析响应失败)`;
        }
        if (response.status === 410) {
          errorMsg = `${errorMsg}（HTTP 410 通常表示该模型或接口已下线，请点击「获取可用模型」重新选择）`;
        }
        throw new Error(errorMsg);
      }
    } catch (error: any) {
      let errorMsg = error instanceof Error ? error.message : String(error);
      if (endpoint && endpoint.includes("nvidia.com") && !endpoint.endsWith("/v1") && !endpoint.endsWith("/v1/")) {
        errorMsg = `${errorMsg} (请检查 api 链接末尾是否包含 /v1)`;
      }
      setTestStatus({ type: "idle" });
      setStatusBarMessage({
        type: "error",
        message: t("settings.ai_test_failed", { error: errorMsg }),
      });
      logService.error(`AI 连接测试异常: ${provider}`, "AISettings", {
        error: errorMsg,
        endpoint: safeEndpoint,
        category: "network"
      });
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.content}>
        <section className="admt-settings-section" data-settings-section="core">
          <div className="admt-settings-section-head">
            <h2 className="admt-settings-section-title">{t("settings.ai_core_title", "基础服务配置")}</h2>
            <p className="admt-settings-section-desc">选择大语言模型提供商并输入对应鉴权密钥。</p>
          </div>

          <div className="admt-settings-card admt-ai-form-card" style={{ padding: "18px 20px", display: "flex", flexDirection: "column", gap: "14px" }}>
            {/* 供应商与当前生效方案 */}
            <div data-setting-id="ai.provider">
              <Field label={t("settings.ai_provider")}>
                <Select
                  value={config.ai?.provider ?? "openai"}
                  onChange={(_, data) =>
                    handleAIUpdate({
                      provider: data.value as any,
                      endpoint:
                        data.value === "openai"
                          ? "https://api.openai.com/v1"
                          : data.value === "anthropic"
                            ? "https://api.anthropic.com/v1"
                            : data.value === "google"
                              ? "https://generativelanguage.googleapis.com"
                              : data.value === "zhipu"
                                ? "https://open.bigmodel.cn/api/paas/v4"
                                : data.value === "deepseek"
                                  ? "https://api.deepseek.com/v1"
                                  : data.value === "groq"
                                    ? "https://api.groq.com/openai/v1"
                                    : data.value === "qwen"
                                      ? "https://dashscope.aliyuncs.com/compatible-mode/v1"
                                      : data.value === "siliconflow"
                                        ? "https://api.siliconflow.cn/v1"
                                        : data.value === "nvidia"
                                          ? "https://integrate.api.nvidia.com/v1"
                                          : config.ai?.endpoint ?? "",
                    })
                  }
                >
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Anthropic (Claude)</option>
                  <option value="google">Google (Gemini)</option>
                  <option value="deepseek">DeepSeek</option>
                  <option value="qwen">阿里通义千问 (Qwen)</option>
                  <option value="zhipu">智谱AI (GLM)</option>
                  <option value="siliconflow">硅基流动 (SiliconFlow)</option>
                  <option value="groq">Groq</option>
                  <option value="nvidia">英伟达 (Nvidia)</option>
                  <option value="local">Local 本地模型 (Ollama)</option>
                </Select>
              </Field>
            </div>

            {/* 接口地址 */}
            <Field
              data-setting-id="ai.endpoint"
              label={t("settings.ai_endpoint")}
            >
              <Input
                className={styles.input}
                value={config.ai?.endpoint ?? ""}
                onChange={(_, data) => handleAIUpdate({ endpoint: data.value })}
                placeholder="https://api.openai.com/v1"
              />
            </Field>

            {/* 模型名称 */}
            <Field
              data-setting-id="ai.model"
              label={t("settings.ai_model")}
              validationMessage={modelCatalogCount > 0 ? `已获取 ${modelCatalogCount} 个可用模型` : undefined}
              validationState={modelCatalogCount > 0 ? "success" : "none"}
            >
              <div style={{ display: "flex", gap: "10px", width: "100%" }}>
                <Input
                  className={styles.input}
                  value={config.ai?.model ?? ""}
                  onChange={(_, data) => handleAIUpdate({ model: data.value })}
                  placeholder="例如：deepseek-chat, gpt-4o, claude-3-5-sonnet..."
                  style={{ flex: 1 }}
                />
                <Button
                  className={styles.pillButton}
                  onClick={handleOpenModelList}
                >
                  获取可用模型
                </Button>
              </div>
            </Field>

            {/* API Key */}
            <Field label={t("settings.ai_api_key")} data-setting-id="ai.api-key">
              <Input
                type={showApiKey ? "text" : "password"}
                className={styles.input}
                value={config.ai?.apiKey ?? ""}
                onChange={(_, data) => handleAIUpdate({ apiKey: data.value })}
                placeholder="sk-..."
                contentAfter={
                  <Button
                    appearance="subtle"
                    icon={showApiKey ? <EyeOff24Regular /> : <Eye24Regular />}
                    onClick={() => setShowApiKey(!showApiKey)}
                  />
                }
              />
            </Field>

            {/* 主操作栏 */}
            <div style={{ display: "flex", alignItems: "center", gap: "12px", paddingTop: "4px" }}>
              <Button
                appearance="secondary"
                className={styles.pillButton}
                data-setting-id="ai.test"
                onClick={handleTestConnection}
                disabled={testStatus.type === "loading"}
                icon={testStatus.type === "loading" ? <Spinner size="tiny" /> : undefined}
                style={{ flex: 1 }}
              >
                {testStatus.type === "loading" ? t("settings.ai_testing") : t("settings.ai_test_connection")}
              </Button>

              <Button
                appearance="primary"
                className={styles.pillButton}
                data-setting-id="ai.save"
                onClick={handleSaveConfig}
                disabled={isSaving || testStatus.type === "loading"}
                icon={isSaving ? <Spinner size="tiny" /> : <Save24Regular />}
                style={{ flex: 1 }}
              >
                {isSaving ? t("settings.ai_saving") : t("settings.ai_save_config")}
              </Button>
            </div>
          </div>
        </section>

        <section className="admt-settings-section">
          <div className="admt-settings-section-head">
            <h2 className="admt-settings-section-title">{t("settings.ai_extensions_group", "高级与扩展")}</h2>
          </div>
          <div className="admt-settings-card">
            {/* 高级网络与模型参数 */}
            <div className="admt-settings-row" data-settings-section="advanced" data-setting-id="ai.advanced">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t("settings.ai_advanced_title", "高级参数与采样")}</span>
                <span className="admt-settings-row-desc">调节生成采样温度 (Temperature) 等核心推理参数。</span>
              </div>
              <div className="admt-settings-row-control">
                <Button
                  className={styles.pillButton}
                  appearance="secondary"
                  onClick={() => setIsAdvancedModalOpen(true)}
                >
                  配置参数
                </Button>
              </div>
            </div>

            {/* AI 方案导入与管理 */}
            <div className="admt-settings-row" data-settings-section="presets" data-setting-id="ai.presets">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t("settings.ai_presets_title", "方案管理与备份")}</span>
                <span className="admt-settings-row-desc">
                  多配置方案管理、另存当前配置，支持 JSON 格式导入与导出。
                </span>
              </div>
              <div className="admt-settings-row-control">
                {aiPresets.length > 0 && (
                  <Badge size="small" appearance="tint" color="brand">{aiPresets.length} 套</Badge>
                )}
                <Button
                  className={styles.pillButton}
                  appearance="secondary"
                  onClick={() => setIsPresetModalOpen(true)}
                >
                  管理方案
                </Button>
              </div>
            </div>

            {/* 外部 MCP 本地联动 */}
            <div className="admt-settings-row" data-settings-section="mcp" data-setting-id="ai.mcp">
              <div className="admt-settings-row-info">
                <span className="admt-settings-row-title">{t("settings.ai_mcp_title", "外部 MCP 本地联动")}</span>
                <span className="admt-settings-row-desc">
                  供 Cursor、Claude、Antigravity 等外部 AI 编辑器连接控制设备。
                </span>
              </div>
              <div className="admt-settings-row-control">
                <Badge size="small" appearance="tint" color={mcpStatus.isRunning ? "success" : "subtle"}>
                  {mcpStatus.isRunning ? "运行中" : "未启动"}
                </Badge>
                <Button
                  className={styles.pillButton}
                  appearance="secondary"
                  onClick={() => setIsMcpModalOpen(true)}
                >
                  联动配置
                </Button>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* 弹窗 1: 高级网络与模型参数 */}
      <Dialog open={isAdvancedModalOpen} onOpenChange={(_, data) => !data.open && setIsAdvancedModalOpen(false)}>
        <DialogSurface style={{ maxWidth: "560px", width: "90vw", borderRadius: "var(--admt-radius-card)" }}>
          <DialogBody>
            <DialogTitle
              action={
                <Button appearance="subtle" icon={<Dismiss24Regular />} onClick={() => setIsAdvancedModalOpen(false)} />
              }
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Settings24Regular style={{ color: "var(--colorBrandForeground1)" }} />
                <span>高级模型参数设置</span>
              </div>
            </DialogTitle>

            <DialogContent style={{ display: "flex", flexDirection: "column", gap: "16px", marginTop: "10px" }}>
              {/* Temperature */}
              <Field
                label={`生成温度 (Temperature): ${config.ai?.temperature ?? 1.0}`}
                hint="较低值更严谨精确，默认值为 1.0（部分新模型仅支持 1.0）"
              >
                <Slider
                  min={0}
                  max={2}
                  step={0.1}
                  value={config.ai?.temperature ?? 1.0}
                  onChange={(_, data) => handleAIUpdate({ temperature: data.value })}
                />
              </Field>
            </DialogContent>

            <DialogActions>
              <Button appearance="primary" onClick={() => {
                handleSaveConfig();
                setIsAdvancedModalOpen(false);
              }}>
                保存参数
              </Button>
              <Button appearance="secondary" onClick={() => setIsAdvancedModalOpen(false)}>
                关闭
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* 弹窗 2: AI 方案管理与备份导入导出 */}
      <Dialog open={isPresetModalOpen} onOpenChange={(_, data) => !data.open && setIsPresetModalOpen(false)}>
        <DialogSurface style={{ maxWidth: "620px", width: "90vw", borderRadius: "var(--admt-radius-card)" }}>
          <DialogBody>
            <DialogTitle
              action={
                <Button appearance="subtle" icon={<Dismiss24Regular />} onClick={() => setIsPresetModalOpen(false)} />
              }
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Wand24Regular style={{ color: "var(--colorBrandForeground1)" }} />
                <span>AI 方案管理与备份</span>
              </div>
            </DialogTitle>

            <DialogContent style={{ display: "flex", flexDirection: "column", gap: "16px", marginTop: "10px" }}>
              {/* 另存为新方案 */}
              <div style={{
                padding: "12px 14px",
                borderRadius: "var(--admt-radius-panel)",
                backgroundColor: "var(--colorNeutralBackground2)",
                border: "1px solid var(--colorNeutralStroke2)",
                display: "flex",
                flexDirection: "column",
                gap: "8px"
              }}>
                <Text size={200} weight="semibold">将当前参数保存为新方案</Text>
                <div style={{ display: "flex", gap: "10px" }}>
                  <Input
                    value={newPresetName}
                    onChange={(_, data) => setNewPresetName(data.value)}
                    placeholder="输入新方案名称（例如：DeepSeek-V3 生产环境）"
                    style={{ flex: 1 }}
                  />
                  <Button
                    icon={<Add24Regular />}
                    appearance="primary"
                    className={styles.pillButton}
                    onClick={handleSaveAsPreset}
                    disabled={!newPresetName.trim()}
                  >
                    保存方案
                  </Button>
                </div>
              </div>

              {/* 方案列表 */}
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", maxHeight: "240px", overflowY: "auto" }}>
                <Text size={200} style={{ color: "var(--colorNeutralForeground3)" }}>
                  已保存的方案列表：
                </Text>
                {aiPresets.length === 0 ? (
                  <div style={{ padding: "20px", textAlign: "center", color: "var(--colorNeutralForeground4)", fontSize: "13px" }}>
                    暂无保存的方案，请在上方另存或从 JSON 导入。
                  </div>
                ) : (
                  aiPresets.map(preset => {
                    const isActive = activePresetId === preset.id;
                    return (
                      <div
                        key={preset.id}
                        style={{
                          padding: "10px 14px",
                          borderRadius: "var(--admt-radius-control)",
                          border: isActive ? "1px solid var(--colorBrandStroke1)" : "1px solid var(--colorNeutralStroke2)",
                          backgroundColor: isActive ? "var(--colorBrandBackground2)" : "var(--colorNeutralBackground2)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                      >
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <Text weight={isActive ? "semibold" : "medium"} size={300}>{preset.name}</Text>
                            {isActive && <Badge size="small" appearance="filled" color="brand">当前使用</Badge>}
                          </div>
                          <Text size={100} style={{ color: "var(--colorNeutralForeground3)" }}>
                            通道: {preset.provider} | 模型: {preset.model || "默认"}
                          </Text>
                        </div>
                        <div style={{ display: "flex", gap: "6px" }}>
                          {!isActive && (
                            <Button
                              size="small"
                              appearance="secondary"
                              onClick={() => {
                                applyPreset(preset.id);
                                setStatusBarMessage({
                                  type: "success",
                                  message: `已切换至方案: ${preset.name}`,
                                });
                              }}
                            >
                              应用
                            </Button>
                          )}
                          <Button
                            size="small"
                            appearance="subtle"
                            icon={<Delete24Regular />}
                            onClick={() => {
                              deletePreset(preset.id);
                              setStatusBarMessage({
                                type: "info",
                                message: `已删除方案: ${preset.name}`,
                              });
                            }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <Divider />

              {/* 导入与导出 */}
              <div style={{ display: "flex", gap: "12px" }}>
                <Button
                  icon={<ArrowUpload24Regular />}
                  className={styles.pillButton}
                  onClick={handleImportPresets}
                  style={{ flex: 1 }}
                >
                  导入方案 (JSON)
                </Button>
                <Button
                  icon={<ArrowDownload24Regular />}
                  className={styles.pillButton}
                  onClick={handleExportPresets}
                  style={{ flex: 1 }}
                  disabled={aiPresets.length === 0}
                >
                  导出方案 (JSON)
                </Button>
              </div>
            </DialogContent>

            <DialogActions>
              <Button appearance="secondary" onClick={() => setIsPresetModalOpen(false)}>
                完成
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* 弹窗 3: 外部 MCP 本地联动配置 */}
      <Dialog open={isMcpModalOpen} onOpenChange={(_, data) => !data.open && setIsMcpModalOpen(false)}>
        <DialogSurface style={{ maxWidth: "620px", width: "90vw", borderRadius: "var(--admt-radius-card)" }}>
          <DialogBody>
            <DialogTitle
              action={
                <Button appearance="subtle" icon={<Dismiss24Regular />} onClick={() => setIsMcpModalOpen(false)} />
              }
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Server24Regular style={{ color: "var(--colorBrandForeground1)" }} />
                <span>ADMT 本地 MCP 服务端与客户端联动</span>
              </div>
            </DialogTitle>

            <DialogContent style={{ display: "flex", flexDirection: "column", gap: "16px", marginTop: "10px" }}>
              {/* 服务端主开关 */}
              <div style={{
                padding: "12px 14px",
                borderRadius: "var(--admt-radius-panel)",
                backgroundColor: "var(--colorNeutralBackground2)",
                border: "1px solid var(--colorNeutralStroke2)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <Text weight="semibold" size={300}>本地 MCP SSE 服务端</Text>
                    <Badge size="small" appearance="tint" color={mcpStatus.isRunning ? "success" : "subtle"}>
                      {mcpStatus.isRunning ? "运行中" : "未启动"}
                    </Badge>
                  </div>
                  <Text size={200} style={{ color: "var(--colorNeutralForeground3)", marginTop: "2px" }}>
                    {mcpStatus.isRunning
                      ? `已监听: http://${mcpConfig.host}:${mcpConfig.port}/sse (挂载 ${mcpStatus.toolsCount} 项玩机工具)`
                      : "开启后外部 AI 可通过 Model Context Protocol 直接控制 ADB 设备"}
                  </Text>
                </div>
                <Switch
                  checked={mcpStatus.isRunning}
                  onChange={(_, data) => handleToggleMcpServer(data.checked)}
                />
              </div>

              {/* 端口与安全权限 */}
              <div style={{ display: "flex", gap: "14px", alignItems: "center", flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <Text size={200}>监听端口:</Text>
                  <Input
                    type="number"
                    size="small"
                    value={String(mcpConfig.port || 39860)}
                    onChange={(_, data) => updateMcpConfig({ port: parseInt(data.value, 10) || 39860 })}
                    disabled={mcpStatus.isRunning}
                    style={{ width: "90px" }}
                  />
                </div>

                <Switch
                  size="small"
                  label="允许 ADB / Fastboot / 本机命令执行"
                  checked={mcpConfig.allowDeviceCommands}
                  onChange={(_, data) => setDeviceCommandsAllowed(data.checked)}
                />
              </div>

              <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                <Text size={200}>访问令牌:</Text>
                <Input
                  size="small"
                  type="password"
                  value={mcpConfig.authToken || ""}
                  onChange={(_, data) => updateMcpConfig({ authToken: data.value })}
                  disabled={mcpStatus.isRunning}
                  placeholder="启动时自动生成"
                  style={{ width: "260px" }}
                />
                <Button
                  size="small"
                  appearance="subtle"
                  disabled={!!mcpConfig.authToken || mcpStatus.isRunning}
                  onClick={() => {
                    const bytes = new Uint8Array(24);
                    crypto.getRandomValues(bytes);
                    updateMcpConfig({
                      authToken: Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""),
                    });
                  }}
                >
                  生成
                </Button>
                <Text size={100} style={{ color: "var(--colorNeutralForeground3)" }}>
                  外部客户端需携带此令牌，下方配置代码已自动附带
                </Text>
              </div>

              <Divider />

              {/* 外部客户端配置代码生成与复制 */}
              <div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <Text weight="semibold" size={200}>外部客户端快速配置代码：</Text>
                    <Select
                      size="small"
                      value={selectedMcpClient}
                      onChange={(_, data) => setSelectedMcpClient(data.value as any)}
                      style={{ width: "130px" }}
                    >
                      <option value="cursor">Cursor</option>
                      <option value="claudeDesktop">Claude Desktop</option>
                      <option value="antigravity">Antigravity</option>
                      <option value="windsurf">Windsurf</option>
                    </Select>
                  </div>

                  <Button
                    size="small"
                    className={styles.pillButton}
                    appearance="primary"
                    icon={isCopiedMcp ? <Checkmark24Regular /> : <Copy24Regular />}
                    onClick={handleCopyMcpConfig}
                  >
                    {isCopiedMcp ? "已复制到剪贴板" : "复制配置代码"}
                  </Button>
                </div>

                <pre className={styles.codeBox}>
                  {getMcpClientSnippet()}
                </pre>
              </div>
            </DialogContent>

            <DialogActions>
              <Button appearance="secondary" onClick={() => setIsMcpModalOpen(false)}>
                关闭
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* 弹窗 4: 可用模型列表（搜索 / 能力筛选 / 状态检测 / 显示隐藏） */}
      <AIModelListDialog
        open={isModelsModalOpen}
        provider={config.ai?.provider ?? "openai"}
        endpoint={config.ai?.endpoint ?? ""}
        apiKey={config.ai?.apiKey ?? ""}
        currentModel={config.ai?.model ?? ""}
        onClose={() => setIsModelsModalOpen(false)}
        onSelectModel={(modelId) => {
          handleAIUpdate({ model: modelId });
          setStatusBarMessage({
            type: "success",
            message: `已选择模型: ${modelId}`,
          });
        }}
        onModelsLoaded={(count) => setModelCatalogCount(count)}
        onNotify={(type, message) => setStatusBarMessage({ type, message })}
      />
    </div>
  );
};

export default AISettingsPanel;
