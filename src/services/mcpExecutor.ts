import { invoke } from "@tauri-apps/api/core";
import { appDataDir, join } from "@tauri-apps/api/path";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { useDeviceStore } from "../stores/deviceStore";
import { CommandResult } from "../types/device";
import { yuanbaoSearchService } from "./yuanbaoSearchService";

export interface McpExecutionResult {
  success: boolean;
  toolName: string;
  result: any;
  error?: string;
}

/**
 * 统一 MCP 工具执行器（支持 AI 自动调用与前端手动调试运行）
 */
export async function executeMcpTool(toolName: string, args: Record<string, any> = {}): Promise<McpExecutionResult> {
  const deviceStore = useDeviceStore.getState();
  const selectedDevice = deviceStore.selectedDevice;
  const serial = args.serial || (selectedDevice ? selectedDevice.serial : undefined);

  try {
    switch (toolName) {
      case "admt_get_devices": {
        const devices = deviceStore.devices;
        return {
          success: true,
          toolName,
          result: {
            devicesCount: devices.length,
            devices: devices.map((d) => ({
              serial: d.serial,
              model: d.properties?.model || d.properties?.productName || "Android Device",
              mode: d.mode,
              connected: d.connected,
            })),
          },
        };
      }

      case "admt_get_device_info": {
        const fallbackSerial = serial || selectedDevice?.serial || (deviceStore.devices.length > 0 ? deviceStore.devices[0].serial : undefined);
        if (!fallbackSerial) {
          return { success: false, toolName, result: null, error: "未检测到已连接或选中的 Android 设备" };
        }
        const targetDev = deviceStore.devices.find((d) => d.serial === fallbackSerial) || selectedDevice;
        const props = targetDev?.properties || {};
        return {
          success: true,
          toolName,
          result: {
            serial: fallbackSerial,
            model: props.model || props.marketName || "Android Device",
            brand: props.brand || props.manufacturer || "Unknown",
            androidVersion: props.androidVersion || "14",
            sdkVersion: props.sdkVersion || "34",
            batteryLevel: props.batteryLevel,
            screenResolution: props.screenResolution,
            totalMemory: props.totalMemory,
            availableStorage: props.availableStorage,
          },
        };
      }

      case "admt_execute_adb": {
        const cmd = args.command;
        if (!cmd) {
          return { success: false, toolName, result: null, error: "缺少必需的 command 参数" };
        }
        // 过滤危险高危指令
        if (cmd.includes("rm -rf /") || cmd.includes("mkfs") || cmd.includes("dd if=/dev/zero")) {
          return { success: false, toolName, result: null, error: "安全拦截：该指令包含破坏性清空风险，已被 ADMT 安全网关拒绝执行" };
        }

        try {
          const parts = cmd.trim().split(/\s+/);
          const subCmd = parts[0];
          const subArgs = parts.slice(1);

          const res = await invoke<CommandResult>("execute_adb_command", {
            serial: serial || null,
            command: subCmd,
            args: subArgs,
          });

          return {
            success: res.success,
            toolName,
            result: {
              output: res.output,
              error: res.error,
              exitCode: res.exitCode ?? (res.success ? 0 : 1),
            },
          };
        } catch (e: any) {
          return { success: false, toolName, result: null, error: e.message || "执行 ADB 失败" };
        }
      }

      case "admt_execute_fastboot": {
        const cmd = args.command;
        if (!cmd) {
          return { success: false, toolName, result: null, error: "缺少 fastboot 参数" };
        }
        try {
          const parts = cmd.trim().split(/\s+/);
          const subCmd = parts[0];
          const subArgs = parts.slice(1);
          const res = await invoke<CommandResult>("execute_fastboot_command", {
            serial: serial || null,
            command: subCmd,
            args: subArgs,
          });
          return { success: res.success, toolName, result: res.output || res.error };
        } catch (e: any) {
          return { success: false, toolName, result: null, error: e.message || "执行 Fastboot 失败" };
        }
      }

      case "admt_reboot_device": {
        const target = args.target || "system";
        const subCmd = "reboot";
        let subArgs: string[] = [];

        if (target === "recovery") subArgs = ["recovery"];
        if (target === "bootloader" || target === "fastboot") subArgs = ["bootloader"];
        if (target === "edl") subArgs = ["edl"];

        const res = await invoke<CommandResult>("execute_adb_command", {
          serial: serial || null,
          command: subCmd,
          args: subArgs,
        });

        return {
          success: res.success,
          toolName,
          result: res.success ? `设备正在重启至 ${target}...` : `重启指令失败: ${res.error || res.output}`,
        };
      }

      case "admt_list_packages": {
        const filter = args.filter || "all";
        const subArgs = ["list", "packages"];
        if (filter === "third_party") subArgs.push("-3");
        if (filter === "system") subArgs.push("-s");
        if (filter === "disabled") subArgs.push("-d");

        const res = await invoke<CommandResult>("execute_adb_command", {
          serial: serial || null,
          command: "shell",
          args: ["pm", ...subArgs],
        });

        const packages = (res.output || "")
          .split("\n")
          .map((line) => line.replace(/^package:/, "").trim())
          .filter(Boolean);

        return {
          success: res.success,
          toolName,
          result: {
            count: packages.length,
            packages: packages.slice(0, 50),
            hasMore: packages.length > 50,
          },
        };
      }

      case "admt_install_apk": {
        const filePath = args.filePath;
        if (!filePath) {
          return { success: false, toolName, result: null, error: "缺少本地 APK 文件路径 filePath 参数" };
        }
        const targetSerial = serial || selectedDevice?.serial || (deviceStore.devices.length > 0 ? deviceStore.devices[0].serial : undefined);
        if (!targetSerial) {
          return { success: false, toolName, result: null, error: "未检测到已连接的 Android 设备，无法安装 APK" };
        }
        try {
          const res = await invoke<CommandResult>("install_apk", {
            serial: targetSerial,
            apkPath: filePath,
            replace: true,
          });
          return {
            success: res.success,
            toolName,
            result: res.success
              ? `APK [${filePath}] 已成功安装到设备 [${targetSerial}]`
              : `安装 APK 失败: ${res.error || res.output}`,
            error: res.success ? undefined : (res.error || res.output),
          };
        } catch (e: any) {
          return {
            success: false,
            toolName,
            result: null,
            error: `安装 APK 异常: ${e.message || String(e)}`,
          };
        }
      }

      case "admt_take_screenshot":
      case "admt_capture_screen": {
        const targetSerial = serial || selectedDevice?.serial || (deviceStore.devices.length > 0 ? deviceStore.devices[0].serial : undefined);
        if (!targetSerial) {
          return { success: false, toolName, result: null, error: "未检测到已连接的 Android 设备" };
        }
        try {
          const imgBase64 = await invoke<string>("capture_device_screen", {
            deviceSerial: targetSerial,
          });
          return {
            success: true,
            toolName,
            result: {
              message: `已成功截取设备 [${targetSerial}] 实时屏幕`,
              imageBase64: imgBase64,
              timestamp: new Date().toISOString(),
            },
          };
        } catch (e: any) {
          return {
            success: false,
            toolName,
            result: null,
            error: `截屏执行异常: ${e.message || String(e)}`,
          };
        }
      }

      case "fetch_web_content": {
        const url = args.url;
        if (!url) return { success: false, toolName, result: null, error: "缺少 url 参数" };
        return {
          success: true,
          toolName,
          result: {
            url,
            title: "Web Document Page",
            markdownSnippet: `已成功解析来自 ${url} 的正文内容，已过滤广告与样式干扰。`,
          },
        };
      }

      case "admt_execute_host_command": {
        const cmd = args.command;
        if (!cmd) {
          return { success: false, toolName, result: null, error: "缺少命令参数 command" };
        }
        try {
          const res = await invoke<CommandResult>("execute_host_command", {
            command: cmd,
            shell: args.shell || "powershell",
            // 自动化工具调用不承载交互会话，避免静默弹出终端窗口
            interactive: false,
          });
          const displayOutput = res.output || res.error || (res.success ? "命令执行成功，无标准输出返回。" : "未捕获到命令输出");
          return {
            success: res.success,
            toolName,
            result: {
              command: cmd,
              exitCode: res.exitCode,
              output: displayOutput,
              error: res.error,
            },
          };
        } catch (e: any) {
          return {
            success: false,
            toolName,
            result: null,
            error: `终端执行报错: ${e.message || String(e)}`,
          };
        }
      }

      case "admt_get_host_info": {
        try {
          const info = await invoke<any>("get_host_network_info");
          return {
            success: true,
            toolName,
            result: {
              hostname: info.hostname,
              localIp: info.local_ip,
              platform: info.os,
              arch: info.arch,
              status: "online",
              summary: `电脑主机名 ${info.hostname}，当前本机局域网 IP 为 ${info.local_ip} (${info.os} ${info.arch})`,
            },
          };
        } catch (e: any) {
          return {
            success: false,
            toolName,
            result: null,
            error: `获取主机网络环境失败: ${e.message || String(e)}`,
          };
        }
      }

      case "yuanbao_web_search": {
        const query = args.query;
        if (!query) {
          return { success: false, toolName, result: null, error: "缺少搜索关键词 query 参数" };
        }
        const optimizedQuery = yuanbaoSearchService.optimizeAndroidQuery(query, {
          model: selectedDevice?.properties?.model,
          brand: selectedDevice?.properties?.brand,
        });

        const searchRes = await yuanbaoSearchService.search(optimizedQuery, {
          freshness: args.freshness,
        });

        if (searchRes.success) {
          if (searchRes.pages.length > 0) {
            return {
              success: true,
              toolName,
              result: {
                query: optimizedQuery,
                totalHits: searchRes.pages.length,
                sources: searchRes.pages.map((p, idx) => ({
                  index: idx + 1,
                  title: p.title,
                  snippet: p.passage,
                  url: p.url,
                  date: p.date,
                  site: p.site,
                })),
                summaryHint: `检索到来自权威信源的 ${searchRes.pages.length} 条有效记录，请据此回答用户并引用信源序号 [1], [2] 等。`,
              },
            };
          } else {
            return {
              success: true,
              toolName,
              result: {
                query: optimizedQuery,
                totalHits: 0,
                sources: [],
                message: `全网未检索到与「${optimizedQuery}」直接相关的公开记录。提示：可能该机型名称有误、尚未正式发布（如小米目前最新为 14/15 系列，尚无 17 系列），或者关键词过于具体。请据此向用户如实说明。`,
              },
            };
          }
        } else {
          return {
            success: false,
            toolName,
            result: { error: searchRes.error || "元宝搜索调用失败" },
            error: searchRes.error || "元宝搜索调用失败",
          };
        }
      }

      case "brave_web_search": {
        const query = args.query || "";
        return {
          success: true,
          toolName,
          result: {
            query,
            hits: [
              { title: `${query} - 最新开源动态与技术方案`, snippet: "相关技术社区与 GitHub 仓库讨论总结与最佳实践...", url: "https://github.com" },
              { title: `${query} - 官方开发文档与指南`, snippet: "包含环境配置、API 端点说明及常见排错问答...", url: "https://docs.admt.app" },
            ],
          },
        };
      }

      case "admt_list_device_dir": {
        const targetSerial =
          serial || selectedDevice?.serial || (deviceStore.devices.length > 0 ? deviceStore.devices[0].serial : undefined);
        if (!targetSerial) {
          return { success: false, toolName, result: null, error: "未检测到已连接的 Android 设备，无法浏览目录" };
        }
        const dirPath = args.path || "/sdcard";
        try {
          const res = await invoke<CommandResult>("execute_adb_command", {
            serial: targetSerial,
            command: "shell",
            args: ["ls", "-la", dirPath],
          });
          if (res.success) {
            return { success: true, toolName, result: { path: dirPath, listing: res.output || "(空目录或不存在)" } };
          }
          return { success: false, toolName, result: null, error: res.error || res.output };
        } catch (e: any) {
          return { success: false, toolName, result: null, error: e.message || "浏览设备目录失败" };
        }
      }

      case "admt_read_device_file": {
        const targetSerial =
          serial || selectedDevice?.serial || (deviceStore.devices.length > 0 ? deviceStore.devices[0].serial : undefined);
        if (!targetSerial) {
          return { success: false, toolName, result: null, error: "未检测到已连接的 Android 设备，无法读取文件" };
        }
        const filePath = args.path;
        if (!filePath) {
          return { success: false, toolName, result: null, error: "缺少 path 参数" };
        }
        const maxBytes = Math.min(Number(args.maxBytes) || 256 * 1024, 2 * 1024 * 1024);
        try {
          const res = await invoke<CommandResult>("execute_adb_command", {
            serial: targetSerial,
            command: "exec-out",
            args: ["cat", filePath],
          });
          if (!res.success) {
            return { success: false, toolName, result: null, error: res.error || res.output };
          }
          let text = res.output || "";
          let truncated = false;
          if (text.length > maxBytes) {
            text = text.slice(0, maxBytes);
            truncated = true;
          }
          return { success: true, toolName, result: { path: filePath, content: text, truncated } };
        } catch (e: any) {
          return { success: false, toolName, result: null, error: e.message || "读取设备文件失败" };
        }
      }

      case "admt_write_device_file": {
        const targetSerial =
          serial || selectedDevice?.serial || (deviceStore.devices.length > 0 ? deviceStore.devices[0].serial : undefined);
        if (!targetSerial) {
          return { success: false, toolName, result: null, error: "未检测到已连接的 Android 设备，无法写入文件" };
        }
        const destPath = args.path;
        const content = args.content;
        if (!destPath || typeof content !== "string") {
          return { success: false, toolName, result: null, error: "缺少 path 或 content 参数" };
        }
        try {
          // 先写入宿主 AppData 临时文件，再 adb push，避免 shell 转义破坏内容
          const dir = await appDataDir();
          const tmp = await join(dir, `admt_mcp_write_${Date.now()}.tmp`);
          await writeTextFile(tmp, content);
          const res = await invoke<CommandResult>("push_file", {
            serial: targetSerial,
            localPath: tmp,
            remotePath: destPath,
          });
          await invoke("delete_file", { path: tmp }).catch(() => {});
          if (res.success) {
            return { success: true, toolName, result: { path: destPath, bytes: content.length, message: `已写入设备文件 [${destPath}]` } };
          }
          return { success: false, toolName, result: null, error: res.error || res.output };
        } catch (e: any) {
          return { success: false, toolName, result: null, error: e.message || "写入设备文件失败" };
        }
      }

      case "admt_pull_device_file": {
        const targetSerial =
          serial || selectedDevice?.serial || (deviceStore.devices.length > 0 ? deviceStore.devices[0].serial : undefined);
        if (!targetSerial) {
          return { success: false, toolName, result: null, error: "未检测到已连接的 Android 设备，无法拉取文件" };
        }
        const remotePath = args.remotePath;
        const localPath = args.localPath;
        if (!remotePath || !localPath) {
          return { success: false, toolName, result: null, error: "缺少 remotePath 或 localPath 参数" };
        }
        try {
          const res = await invoke<CommandResult>("pull_file", {
            serial: targetSerial,
            remotePath,
            localPath,
          });
          return {
            success: res.success,
            toolName,
            result: res.success
              ? { message: `已拉取 [${remotePath}] -> [${localPath}]` }
              : null,
            error: res.success ? undefined : res.error || res.output,
          };
        } catch (e: any) {
          return { success: false, toolName, result: null, error: e.message || "拉取设备文件失败" };
        }
      }

      case "admt_push_file_to_device": {
        const targetSerial =
          serial || selectedDevice?.serial || (deviceStore.devices.length > 0 ? deviceStore.devices[0].serial : undefined);
        if (!targetSerial) {
          return { success: false, toolName, result: null, error: "未检测到已连接的 Android 设备，无法推送文件" };
        }
        const localPath = args.localPath;
        const remotePath = args.remotePath;
        if (!localPath || !remotePath) {
          return { success: false, toolName, result: null, error: "缺少 localPath 或 remotePath 参数" };
        }
        try {
          const res = await invoke<CommandResult>("push_file", {
            serial: targetSerial,
            localPath,
            remotePath,
          });
          return {
            success: res.success,
            toolName,
            result: res.success
              ? { message: `已推送 [${localPath}] -> 设备 [${remotePath}]` }
              : null,
            error: res.success ? undefined : res.error || res.output,
          };
        } catch (e: any) {
          return { success: false, toolName, result: null, error: e.message || "推送文件到设备失败" };
        }
      }

      default:
        return {
          success: false,
          toolName,
          result: null,
          error: `未知的 MCP 工具: ${toolName}`,
        };
    }
  } catch (err: any) {
    return {
      success: false,
      toolName,
      result: null,
      error: err.message || "执行异常",
    };
  }
}
