import { create } from "zustand";
import { persist } from "zustand/middleware";
import { AISkillResource, McpServerConfig, McpServerResource, McpServerStatus, McpToolDefinition } from "../types/mcp";
import { invoke } from "@tauri-apps/api/core";
import { logService } from "../services/logService";

export type { AISkillResource, McpToolDefinition, McpServerResource, McpServerConfig, McpServerStatus };

export const ADMT_BUILTIN_MCP_TOOLS: McpToolDefinition[] = [
  {
    name: "admt_get_devices",
    description: "获取当前所有已通过 USB / WiFi 连接到 ADMT 玩机管家的 Android 设备列表及连接状态",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "admt_get_device_info",
    description: "获取指定 Android 设备的详细硬件指纹、系统版本、Codename、电池电量、内存及存储使用情况",
    inputSchema: {
      type: "object",
      properties: {
        serial: {
          type: "string",
          description: "设备的 ADB Serial 序列号，不传则默认选择当前选中的设备",
        },
      },
    },
  },
  {
    name: "admt_execute_adb",
    description: "在指定的 Android 设备上安全执行一条 ADB Shell 命令并返回标准输出结果",
    inputSchema: {
      type: "object",
      properties: {
        command: {
          type: "string",
          description: "需要执行的 ADB 指令（如 getprop ro.product.model, pm list packages 等）",
        },
        serial: {
          type: "string",
          description: "目标设备序列号",
        },
      },
      required: ["command"],
    },
  },
  {
    name: "admt_execute_fastboot",
    description: "在 Fastboot 引导模式下执行 Fastboot 命令（如 getvar all, devices, reboot 等）",
    inputSchema: {
      type: "object",
      properties: {
        command: {
          type: "string",
          description: "需要执行的 Fastboot 命令参数",
        },
      },
      required: ["command"],
    },
  },
  {
    name: "admt_reboot_device",
    description: "一键将设备重启至系统 (system)、恢复模式 (recovery)、引导加载器 (bootloader/fastboot) 或 9008 (edl)",
    inputSchema: {
      type: "object",
      properties: {
        target: {
          type: "string",
          description: "重启目标",
          enum: ["system", "recovery", "bootloader", "fastboot", "sideload", "edl", "poweroff"],
        },
        serial: {
          type: "string",
          description: "设备序列号",
        },
      },
      required: ["target"],
    },
  },
  {
    name: "admt_take_screenshot",
    description: "对当前已连接设备的屏幕进行截屏并保存到本地临时目录，返回图片绝对路径",
    inputSchema: {
      type: "object",
      properties: {
        serial: {
          type: "string",
          description: "设备序列号",
        },
      },
    },
  },
  {
    name: "admt_list_packages",
    description: "列出设备中安装的应用包名列表，可按第三方应用 (3rd-party) 或系统应用 (system) 过滤",
    inputSchema: {
      type: "object",
      properties: {
        filter: {
          type: "string",
          description: "过滤类型",
          enum: ["all", "third_party", "system", "disabled"],
        },
        serial: {
          type: "string",
          description: "设备序列号",
        },
      },
    },
  },
  {
    name: "admt_install_apk",
    description: "向指定设备推送并静默安装本地 APK 安装包",
    inputSchema: {
      type: "object",
      properties: {
        filePath: {
          type: "string",
          description: "电脑本地 APK 文件的绝对路径",
        },
        serial: {
          type: "string",
          description: "设备序列号",
        },
      },
      required: ["filePath"],
    },
  },
  {
    name: "admt_execute_host_command",
    description: "在宿主电脑（Windows/macOS/Linux）上安全执行一条 CMD 或 PowerShell 命令行指令并返回标准输出。适用于查询本机网络 IP (ipconfig, ping)、端口占用 (netstat)、系统环境变量、本地文件路径及开发环境等。",
    inputSchema: {
      type: "object",
      properties: {
        command: {
          type: "string",
          description: "需要执行的命令行指令（例如：'ipconfig', 'ping -n 2 192.168.1.1', 'netstat -ano | findstr 5037', 'Get-NetIPAddress -AddressFamily IPv4'）",
        },
        shell: {
          type: "string",
          enum: ["cmd", "powershell"],
          description: "使用的终端 Shell 类型，Windows 平台默认为 powershell",
        },
      },
      required: ["command"],
    },
  },
  {
    name: "admt_get_host_info",
    description: "获取当前运行 ADMT 玩机管家的宿主电脑主机环境信息（包括本机局域网 IPv4 地址、主机名、操作系统平台与架构）",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "yuanbao_web_search",
    description: "调用腾讯云元宝搜索 (Tencent Yuanbao Search / SearchPro) 检索全网实时权威信源。针对 Android 玩机、救砖、ROM 下载、变砖排错、Fastboot/ADB 报错分析、Magisk 与 KernelSU 模块生态提供精准联网问答与溯源支持。",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "搜索关键词（例如：'Redmi K70 fastboot getvar all 报错'、'HyperOS 解锁 Bootloader 社区方案'、'KernelSU GKI 模块'）",
        },
        freshness: {
          type: "string",
          description: "搜索时效性过滤范围",
          enum: ["noLimit", "oneDay", "oneWeek", "oneMonth", "oneYear"],
        },
      },
      required: ["query"],
    },
  },
  {
    name: "admt_list_device_dir",
    description: "列出 Android 设备指定目录下的文件与权限信息（adb shell ls -la）。受「允许 ADB / Fastboot / 本机命令执行」开关管控，关闭时返回 permission_denied",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "设备上的目录路径，默认 /sdcard",
        },
        serial: {
          type: "string",
          description: "设备序列号（可选）",
        },
      },
    },
  },
  {
    name: "admt_read_device_file",
    description: "读取 Android 设备上某个文本文件的 UTF-8 内容（默认上限 256KB，超出自动截断）。受「允许 ADB / Fastboot / 本机命令执行」开关管控",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "设备上的文件绝对路径，如 /sdcard/Download/config.json",
        },
        maxBytes: {
          type: "integer",
          description: "最多读取的字节数，默认 262144，硬上限 2097152",
        },
        serial: {
          type: "string",
          description: "设备序列号（可选）",
        },
      },
      required: ["path"],
    },
  },
  {
    name: "admt_write_device_file",
    description: "将 UTF-8 文本内容写入 Android 设备上的指定文件（先落地宿主临时文件再 adb push，避免 shell 转义破坏内容）。受「允许 ADB / Fastboot / 本机命令执行」开关管控",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "设备上的目标文件绝对路径",
        },
        content: {
          type: "string",
          description: "要写入的文本内容",
        },
        serial: {
          type: "string",
          description: "设备序列号（可选）",
        },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "admt_pull_device_file",
    description: "从 Android 设备拉取文件/目录到宿主电脑本地路径（adb pull）。受「允许 ADB / Fastboot / 本机命令执行」开关管控",
    inputSchema: {
      type: "object",
      properties: {
        remotePath: {
          type: "string",
          description: "设备上的源文件/目录路径",
        },
        localPath: {
          type: "string",
          description: "宿主电脑本地目标路径",
        },
        serial: {
          type: "string",
          description: "设备序列号（可选）",
        },
      },
      required: ["remotePath", "localPath"],
    },
  },
  {
    name: "admt_push_file_to_device",
    description: "将宿主电脑本地文件推送到 Android 设备指定路径（adb push）。受「允许 ADB / Fastboot / 本机命令执行」开关管控",
    inputSchema: {
      type: "object",
      properties: {
        localPath: {
          type: "string",
          description: "宿主电脑本地源文件路径",
        },
        remotePath: {
          type: "string",
          description: "设备上的目标路径",
        },
        serial: {
          type: "string",
          description: "设备序列号（可选）",
        },
      },
      required: ["localPath", "remotePath"],
    },
  },
  {
    name: "admt_tap",
    description: "在设备屏幕归一化坐标 (0~1) 处点击一次。受指令执行开关管控",
    inputSchema: { type: "object", properties: {
      x: { type: "number", description: "横向坐标 0~1" },
      y: { type: "number", description: "纵向坐标 0~1" },
      serial: { type: "string", description: "设备序列号（可选）" },
    }, required: ["x", "y"] },
  },
  {
    name: "admt_swipe",
    description: "在设备屏幕上滑动，坐标为归一化 0~1。受指令执行开关管控",
    inputSchema: { type: "object", properties: {
      x: { type: "number", description: "起点横坐标" },
      y: { type: "number", description: "起点纵坐标" },
      endX: { type: "number", description: "终点横坐标" },
      endY: { type: "number", description: "终点纵坐标" },
      durationMs: { type: "integer", description: "时长毫秒，默认 300" },
      serial: { type: "string", description: "设备序列号（可选）" },
    }, required: ["x", "y", "endX", "endY"] },
  },
  {
    name: "admt_input_text",
    description: "向当前聚焦输入框输入文本。受指令执行开关管控",
    inputSchema: { type: "object", properties: {
      text: { type: "string", description: "要输入的文本" },
      serial: { type: "string", description: "设备序列号（可选）" },
    }, required: ["text"] },
  },
  {
    name: "admt_get_logcat",
    description: "抓取设备 logcat 最近日志，用于故障排查。受指令执行开关管控",
    inputSchema: { type: "object", properties: {
      lines: { type: "integer", description: "行数，默认 150" },
      filter: { type: "string", description: "过滤表达式，默认 *:E" },
      serial: { type: "string", description: "设备序列号（可选）" },
    }, required: [] },
  },
  {
    name: "admt_read_plugin_log_files",
    description: "读取 ADMT 自身的插件日志文件，用于排查应用故障",
    inputSchema: { type: "object", properties: {
      limit: { type: "integer", description: "行数，默认 300" },
    }, required: [] },
  },
  {
    name: "admt_get_device_metrics",
    description: "读取设备实时指标：CPU、内存、温度、电池、网络、GPU 与高占用进程",
    inputSchema: { type: "object", properties: {
      serial: { type: "string", description: "设备序列号（可选）" },
    }, required: [] },
  },
  {
    name: "admt_uninstall_app",
    description: "卸载设备上的应用。高危操作，需 confirm=true",
    inputSchema: { type: "object", properties: {
      packageName: { type: "string", description: "包名" },
      keepData: { type: "boolean", description: "是否保留数据" },
      confirm: { type: "boolean", description: "确认高危操作" },
      serial: { type: "string", description: "设备序列号（可选）" },
    }, required: ["packageName", "confirm"] },
  },
  {
    name: "admt_clear_app_data",
    description: "清除应用数据。高危操作，需 confirm=true",
    inputSchema: { type: "object", properties: {
      packageName: { type: "string", description: "包名" },
      confirm: { type: "boolean", description: "确认高危操作" },
      serial: { type: "string", description: "设备序列号（可选）" },
    }, required: ["packageName", "confirm"] },
  },
  {
    name: "admt_start_app",
    description: "启动设备上的应用",
    inputSchema: { type: "object", properties: {
      packageName: { type: "string", description: "包名" },
      serial: { type: "string", description: "设备序列号（可选）" },
    }, required: ["packageName"] },
  },
  {
    name: "admt_stop_app",
    description: "强制停止设备上的应用",
    inputSchema: { type: "object", properties: {
      packageName: { type: "string", description: "包名" },
      serial: { type: "string", description: "设备序列号（可选）" },
    }, required: ["packageName"] },
  },
  {
    name: "admt_pair_wifi_device",
    description: "启动无线配对，返回配对码与服务名",
    inputSchema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "admt_discover_companion_devices",
    description: "扫描局域网内开启设备互联中心的安卓设备",
    inputSchema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "admt_list_rom_versions",
    description: "按机型代号查询可用 ROM 版本列表（兼容旧接口，推荐用 admt_search_roms）",
    inputSchema: { type: "object", properties: {
      deviceCode: { type: "string", description: "机型代号" },
      token: { type: "string", description: "ROM 源可选令牌" },
    }, required: ["deviceCode"] },
  },
  {
    name: "admt_download_rom",
    description: "按机型、版本、包类型下载 ROM，返回本地路径与大小（兼容旧接口，推荐 admt_download_rom_file）",
    inputSchema: { type: "object", properties: {
      deviceCode: { type: "string", description: "机型代号" },
      version: { type: "string", description: "ROM 版本" },
      fileType: { type: "string", description: "包类型，如 recovery / fastboot" },
      token: { type: "string", description: "ROM 源可选令牌" },
    }, required: ["deviceCode", "version", "fileType"] },
  },
  {
    name: "admt_extract_rom_image",
    description: "从本地 ROM 包提取指定分区镜像，返回输出路径",
    inputSchema: { type: "object", properties: {
      romPath: { type: "string", description: "本地 ROM 包路径，可为 file://" },
      partition: { type: "string", description: "分区名，如 boot / vendor" },
      outDir: { type: "string", description: "输出目录" },
    }, required: ["romPath", "partition", "outDir"] },
  },
  {
    name: "admt_extract_rom_image_from_url",
    description: "从 ROM 直链按需提取指定分区镜像，不下载完整固件包（tgz 流式前缀 / zip payload Range 分片 / 线刷 zip / 直链 img）",
    inputSchema: { type: "object", properties: {
      url: { type: "string", description: "ROM 包或分区镜像直链（http/https）" },
      partition: { type: "string", description: "分区名，如 boot / init_boot / vendor_boot / recovery" },
      outDir: { type: "string", description: "输出目录（可选，默认下载目录/ADMT-IMG）" },
    }, required: ["url", "partition"] },
  },
  {
    name: "admt_flash_image",
    description: "用 fastboot 将镜像刷入指定分区。高危操作，需 confirm=true",
    inputSchema: { type: "object", properties: {
      partition: { type: "string", description: "目标分区" },
      imagePath: { type: "string", description: "本地镜像路径" },
      confirm: { type: "boolean", description: "确认高危操作" },
      serial: { type: "string", description: "设备序列号（可选）" },
    }, required: ["partition", "imagePath", "confirm"] },
  },
  {
    name: "admt_flash_recovery_flow",
    description: "多步刷机：进入 fastboot → 等待就绪 → 刷入 recovery → 重启系统。高危操作，需 confirm=true",
    inputSchema: { type: "object", properties: {
      imagePath: { type: "string", description: "recovery 镜像路径" },
      confirm: { type: "boolean", description: "确认高危操作" },
      serial: { type: "string", description: "设备序列号（可选）" },
    }, required: ["imagePath", "confirm"] },
  },
  {
    name: "admt_execute_quick_command",
    description: "按 ID 执行用户配置的快捷命令。高危操作，需 confirm=true",
    inputSchema: { type: "object", properties: {
      id: { type: "string", description: "快捷命令 ID 或完整命令文本" },
      confirm: { type: "boolean", description: "确认高危操作" },
      serial: { type: "string", description: "设备序列号（可选）" },
    }, required: ["id", "confirm"] },
  },
  {
    name: "admt_search_roms",
    description: "按机型名称/代号/版本检索可用 ROM（小米在线索引 + OPPO/一加/realme/AOSP 静态库）",
    inputSchema: { type: "object", properties: {
      query: { type: "string", description: "机型名称/代号/版本关键词" },
      codename: { type: "string", description: "机型代号，如 houji" },
      brand: { type: "string", enum: ["all", "xiaomi", "oppo", "oneplus", "realme", "aosp", "exotic"], description: "品牌过滤，默认 all" },
      version: { type: "string", description: "版本号模糊过滤" },
      method: { type: "string", enum: ["all", "Recovery", "Fastboot"], description: "包类型过滤" },
      limit: { type: "number", description: "返回条数，默认 20，最大 100" },
    }, required: [] },
  },
  {
    name: "admt_download_rom_file",
    description: "将 ROM 直链流式下载到本地（默认 下载/ADMT-ROM），返回本地路径与大小",
    inputSchema: { type: "object", properties: {
      url: { type: "string", description: "ROM 下载直链 http/https" },
      fileName: { type: "string", description: "保存文件名（可选）" },
      saveDir: { type: "string", description: "保存目录（可选）" },
    }, required: ["url"] },
  },
  {
    name: "admt_get_root_patch_capabilities",
    description: "查询本机 Root 镜像修补能力：Magisk / KernelSU / SukiSU Ultra / APatch 是否就绪",
    inputSchema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "admt_ensure_root_patch_tool",
    description: "自动安装 Root 修补工具（magiskboot / ksud / kptools）",
    inputSchema: { type: "object", properties: {
      tool: { type: "string", enum: ["magiskboot", "ksud", "kptools"], description: "工具名" },
    }, required: ["tool"] },
  },
  {
    name: "admt_root_preflight",
    description: "Root 修补前置检查：BL 解锁、AVB、防回滚、按设备真实分区表推荐分区与阻断项",
    inputSchema: { type: "object", properties: {
      serial: { type: "string", description: "设备序列号（可选）" },
      partition: { type: "string", description: "拟修补分区，默认 auto（按真实分区表判断）；可选 boot / init_boot" },
    }, required: [] },
  },
  {
    name: "admt_root_check_image_version",
    description: "校验镜像版本是否与设备当前系统一致（match / mismatch / unknown），避免旧版 boot.img 导致无法开机",
    inputSchema: { type: "object", properties: {
      serial: { type: "string", description: "设备序列号（可选）" },
      imagePath: { type: "string", description: "待校验的 boot/init_boot 镜像路径" },
    }, required: ["imagePath"] },
  },
  {
    name: "admt_root_patch_boot_image",
    description: "在电脑端修补 boot/init_boot 镜像（不刷入设备），生成 *_patched.img",
    inputSchema: { type: "object", properties: {
      imagePath: { type: "string", description: "原厂镜像路径" },
      engine: { type: "string", enum: ["Magisk", "KernelSU", "SukiSU Ultra", "APatch"], description: "修补引擎" },
      patcherPath: { type: "string", description: "Magisk APK 路径（Magisk 必填）" },
      partition: { type: "string", description: "分区名，默认 boot" },
      kmi: { type: "string", description: "KernelSU KMI，如 android14-6.1" },
      superKey: { type: "string", description: "APatch SuperKey（可选）" },
    }, required: ["imagePath", "engine"] },
  },
  {
    name: "admt_root_backup_image",
    description: "备份原厂镜像到 root-backups 并记录 sha256，供失败回滚",
    inputSchema: { type: "object", properties: {
      imagePath: { type: "string", description: "原厂镜像路径" },
      partition: { type: "string", description: "分区名，默认 boot" },
      serial: { type: "string", description: "设备序列号（可选）" },
    }, required: ["imagePath"] },
  },
  {
    name: "admt_root_flash_patched_image",
    description: "fastboot 刷入修补后的镜像，可选禁用 AVB 校验。高危操作，需 confirm=true",
    inputSchema: { type: "object", properties: {
      partition: { type: "string", description: "目标分区" },
      imagePath: { type: "string", description: "修补后的镜像路径" },
      disableAvb: { type: "boolean", description: "是否禁用 AVB 校验" },
      serial: { type: "string", description: "设备序列号（可选）" },
      confirm: { type: "boolean", description: "确认高危操作，必须为 true" },
    }, required: ["partition", "imagePath", "confirm"] },
  },
  {
    name: "admt_root_restore_backup",
    description: "回滚：将备份的原镜像刷回指定分区。高危操作，需 confirm=true",
    inputSchema: { type: "object", properties: {
      backupPath: { type: "string", description: "备份镜像路径" },
      partition: { type: "string", description: "目标分区" },
      serial: { type: "string", description: "设备序列号（可选）" },
      confirm: { type: "boolean", description: "确认高危操作，必须为 true" },
    }, required: ["backupPath", "partition", "confirm"] },
  },
  {
    name: "admt_root_verify_root",
    description: "检测设备 Root 是否生效（区分已生效、已刷入但等待手机授权、未检测到 su）",
    inputSchema: { type: "object", properties: {
      serial: { type: "string", description: "设备序列号（可选）" },
    }, required: [] },
  },
  {
    name: "admt_parse_flash_package",
    description: "识别完整线刷包类型并列出包内条目（只读）",
    inputSchema: { type: "object", properties: {
      packagePath: { type: "string", description: "线刷包本地路径" },
    }, required: ["packagePath"] },
  },
  {
    name: "admt_extract_flash_package",
    description: "把线刷包解包到指定目录，返回脚本路径与镜像列表",
    inputSchema: { type: "object", properties: {
      packagePath: { type: "string", description: "线刷包本地路径" },
      outDir: { type: "string", description: "解包输出目录" },
    }, required: ["packagePath", "outDir"] },
  },
  {
    name: "admt_parse_flash_script",
    description: "解析小米 flash_all*.bat 刷写脚本，返回分区刷写步骤（只解析不执行）",
    inputSchema: { type: "object", properties: {
      scriptPath: { type: "string", description: "脚本路径" },
    }, required: ["scriptPath"] },
  },
  {
    name: "admt_read_flash_script",
    description: "读取小米 flash_all*.bat/.sh 脚本内容，并解析当前 ARB 等级、原始备份 ARB、目标机型与是否已改写（只读）",
    inputSchema: { type: "object", properties: {
      scriptPath: { type: "string", description: "刷机脚本本地路径（.bat/.cmd/.sh/.txt）" },
    }, required: ["scriptPath"] },
  },
  {
    name: "admt_write_flash_script",
    description: "保存编辑后的刷机脚本内容（首次修改自动备份 .admt.bak）。高危操作，需 confirm=true",
    inputSchema: { type: "object", properties: {
      scriptPath: { type: "string", description: "刷机脚本本地路径（.bat/.cmd/.sh/.txt）" },
      content: { type: "string", description: "完整的脚本新内容" },
      confirm: { type: "boolean", description: "确认执行高危操作，必须为 true" },
    }, required: ["scriptPath", "content", "confirm"] },
  },
  {
    name: "admt_patch_flash_script_arb",
    description: "小米降级防回滚改写：把脚本 CURRENT_ANTI_VER 提升为设备 ARB 等级，或注释防回滚拦截块，原脚本自动备份。高危操作，需 confirm=true",
    inputSchema: { type: "object", properties: {
      scriptPath: { type: "string", description: "刷机脚本本地路径" },
      targetAnti: { type: "string", description: "目标 ARB 等级（设备当前 anti 值，如 2）" },
      confirm: { type: "boolean", description: "确认执行高危操作，必须为 true" },
    }, required: ["scriptPath", "targetAnti", "confirm"] },
  },
  {
    name: "admt_patch_flash_package_arb",
    description: "批量改写线刷包目录内全部 flash_all*.bat/.sh 的防回滚检查为指定 ARB 等级，原脚本自动备份。高危操作，需 confirm=true",
    inputSchema: { type: "object", properties: {
      scriptDir: { type: "string", description: "线刷包解包目录" },
      targetAnti: { type: "string", description: "目标 ARB 等级（设备当前 anti 值，如 2）" },
      confirm: { type: "boolean", description: "确认执行高危操作，必须为 true" },
    }, required: ["scriptDir", "targetAnti", "confirm"] },
  },
  {
    name: "admt_get_device_anti_rollback",
    description: "读取 Fastboot 模式下设备的防回滚 ARB 等级（fastboot getvar anti）",
    inputSchema: { type: "object", properties: {
      serial: { type: "string", description: "设备序列号（可选）" },
    }, required: [] },
  },
  {
    name: "admt_browser_open",
    description: "启动或唤起本机受控 Chrome / Edge（Chrome CDP MCP），并在新标签页或当前标签页打开 URL。返回 port、title、url 与 tabs",
    inputSchema: { type: "object", properties: {
      url: { type: "string", description: "要打开的 http/https 链接（可选，省略则打开空白标签页）" },
      newTab: { type: "boolean", description: "是否新建标签页，默认传入 url 时为 true" },
      timeoutMs: { type: "number", description: "等待页面加载的最长时间（毫秒，可选）" },
    }, required: [] },
  },
  {
    name: "admt_browser_tabs",
    description: "列出受控 Chrome 当前打开的标签页（id、title、url、active）；未启动时返回 running=false",
    inputSchema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "admt_browser_navigate",
    description: "在受控 Chrome 当前标签页（或指定 tabId）跳转到 URL，并等待加载完成返回标题与地址",
    inputSchema: { type: "object", properties: {
      url: { type: "string", description: "目标链接 http/https" },
      tabId: { type: "string", description: "目标标签页 ID（可选，默认当前激活标签页）" },
      timeoutMs: { type: "number", description: "等待加载超时（毫秒，可选）" },
    }, required: ["url"] },
  },
  {
    name: "admt_browser_snapshot",
    description: "读取当前网页标题、URL、正文文本与可交互元素列表；每个元素带 ref 编号，供点击与输入使用",
    inputSchema: { type: "object", properties: {
      tabId: { type: "string", description: "目标标签页 ID（可选）" },
    }, required: [] },
  },
  {
    name: "admt_browser_click",
    description: "在受控 Chrome 中点击元素：优先传 snapshot 返回的 ref，也支持 selector 或可见文本 text",
    inputSchema: { type: "object", properties: {
      ref: { type: "string", description: "admt_browser_snapshot 返回的元素 ref 编号" },
      selector: { type: "string", description: "CSS 选择器（与 ref 二选一）" },
      text: { type: "string", description: "可交互元素包含的文本（与 ref/selector 三选一）" },
      tabId: { type: "string", description: "目标标签页 ID（可选）" },
    }, required: [] },
  },
  {
    name: "admt_browser_type",
    description: "在受控 Chrome 的输入框 / 文本域 / 可编辑元素中输入文本：用 ref 或 selector 定位，clear 默认清空原内容，enter=true 按回车提交",
    inputSchema: { type: "object", properties: {
      ref: { type: "string", description: "admt_browser_snapshot 返回的元素 ref 编号" },
      selector: { type: "string", description: "CSS 选择器（与 ref 二选一）" },
      text: { type: "string", description: "要输入的文本" },
      clear: { type: "boolean", description: "是否先清空原有内容，默认 true" },
      enter: { type: "boolean", description: "输入后是否按回车提交，默认 false" },
      tabId: { type: "string", description: "目标标签页 ID（可选）" },
    }, required: ["text"] },
  },
  {
    name: "admt_browser_eval",
    description: "在受控 Chrome 当前网页执行 JavaScript 表达式并返回结果（支持 await Promise）",
    inputSchema: { type: "object", properties: {
      expression: { type: "string", description: "要执行的 JS 表达式" },
      awaitPromise: { type: "boolean", description: "是否等待 Promise 完成，默认 true" },
      tabId: { type: "string", description: "目标标签页 ID（可选）" },
    }, required: ["expression"] },
  },
  {
    name: "admt_browser_wait",
    description: "等待指定毫秒 ms，或等待 CSS selector / 页面文本 text 出现，直到 timeoutMs 超时",
    inputSchema: { type: "object", properties: {
      ms: { type: "number", description: "固定等待毫秒数" },
      selector: { type: "string", description: "等待出现的 CSS 选择器" },
      text: { type: "string", description: "等待出现的页面文本" },
      timeoutMs: { type: "number", description: "等待超时毫秒，默认 10000" },
      tabId: { type: "string", description: "目标标签页 ID（可选）" },
    }, required: [] },
  },
  {
    name: "admt_browser_screenshot",
    description: "对受控 Chrome 当前页面截图并保存为本地 PNG（下载目录/ADMT-IMG），返回本地文件路径与字节数",
    inputSchema: { type: "object", properties: {
      fullPage: { type: "boolean", description: "是否截取整页，默认 false（仅可视区域）" },
      tabId: { type: "string", description: "目标标签页 ID（可选）" },
    }, required: [] },
  },
  {
    name: "admt_browser_close",
    description: "关闭 ADMT 启动的受控 Chrome 浏览器并释放调试端口",
    inputSchema: { type: "object", properties: {}, required: [] },
  },
];

// 预置 AI Skills 资源
export const PRESET_AI_SKILLS: AISkillResource[] = [
  {
    id: "skill.fastboot.rescue",
    title: "Fastboot 深度变砖诊断与救砖专家",
    category: "flash",
    description: "专注于 Android 设备卡 Fastboot、Bootloop 循环重启、无法开机等救砖场景的专业诊断与命令生成。",
    author: "ADMT 玩机团队",
    tags: ["救砖", "Fastboot", "Bootloop", "刷机", "AB槽位"],
    recommendedModels: ["Claude 3.5 Sonnet", "GPT-4o", "DeepSeek-V3", "Gemini 1.5 Pro"],
    systemPrompt: `你是一位世界顶级的 Android 底层系统与 Fastboot 救砖诊断专家。
你的任务是通过用户提供的 fastboot getvar all / 分区状态 / 报错日志，诊断变砖原因（如：Slot A/B 槽位损坏、AVB 校验失败、Data 分区加密损坏、Super 分区写入异常等）。
在回复时：
1. 给出精确的问题根因分析；
2. 提供清晰有序、带有安全校验的 Fastboot 修复命令行序列（例如 fastboot --set-active=a, fastboot flash boot 等）；
3. 严格警告可能清除用户数据或锁 BL 的高危操作。`,
  },
  {
    id: "skill.magisk.developer",
    title: "Magisk & KernelSU 模块架构与开发助手",
    category: "magisk",
    description: "指导快速开发符合 Magisk 规范的 Systemless 模块，提供 update-binary、service.sh、post-fs-data.sh 模板与排错。",
    author: "KernelSU Enthusiasts",
    tags: ["Magisk", "KernelSU", "Root", "模块开发", "Shell脚本"],
    recommendedModels: ["Claude 3.5 Sonnet", "DeepSeek-Coder", "GPT-4o"],
    systemPrompt: `你是一位资深的 Magisk / KernelSU / APatch 模块架构师与 Linux Shell 脚本专家。
请根据用户需求协助编写标准规范的 Magisk 模块：
- module.prop 清单格式
- system/ 目录覆盖层设计
- post-fs-data.sh 和 service.sh 守护进程脚本
- sepolicy 规则注入语法 (magiskpolicy --live)
- KernelSU webui 与 ksu_susfs 兼容性`,
  },
  {
    id: "skill.android.reverse",
    title: "Android 逆向分析与 Smali / Frida 挂钩专家",
    category: "reverse",
    description: "辅助分析 APK Dex、Smali 字节码、SO Native 函数与 Frida 动态 Hook 脚本编写。",
    author: "SecDroid Lab",
    tags: ["逆向", "Smali", "Frida", "Hook", "安全审计"],
    recommendedModels: ["Claude 3.5 Sonnet", "GPT-4o", "DeepSeek-V3"],
    systemPrompt: `你是一位专业的 Android 安全研究员与逆向工程专家。
请协助用户进行合法合规的应用安全分析：
1. 解析 Smali 逻辑与控制流图；
2. 编写基于 Javascript 的 Frida Hook 动态注入脚本；
3. 绕过 Root 检测、Frida 端口检测或 SSL Pinning 抓包防护的分析建议。`,
  },
  {
    id: "skill.rom.porting",
    title: "第三方 ROM 移植与 Device Tree 适配指引",
    category: "rom",
    description: "协助从同平台机型移植 LineageOS / AOSP / PixelOS，适配 Vendor 分区、DSI 屏显驱动及音频 HAL。",
    author: "OpenSource ROM Guild",
    tags: ["ROM移植", "AOSP", "DeviceTree", "LineageOS", "HAL"],
    recommendedModels: ["Claude 3.5 Sonnet", "GPT-4o"],
    systemPrompt: `你是一位资深 AOSP / LineageOS ROM 移植工程师。
请协助用户处理从 Source 机型向 Target 机型移植 ROM 时遇到的底层 HAL 与驱动不兼容问题。
重点涵盖：device/厂商/代号 仓库配置、BoardConfig.mk 编写、proprietary-files.txt 提取、dts 设备树修改。`,
  },
  {
    id: "skill.yuanbao.android_rescue",
    title: "元宝联网·全网救砖与官方 ROM 寻源专家",
    category: "flash",
    description: "依托腾讯云元宝搜索检索全网最新官方原厂固件、第三方 Recovery（TWRP / OrangeFox）、Fastboot 刷机脚本与社区避坑经验。",
    author: "ADMT 玩机团队",
    tags: ["元宝搜索", "救砖", "ROM寻源", "全网联网", "固件库"],
    recommendedModels: ["腾讯混元 (Hunyuan-Turbo)", "DeepSeek-V3", "Claude 3.5 Sonnet", "GPT-4o"],
    systemPrompt: `你是一位具备全网实时搜索能力的 Android 救砖与 ROM 寻源专家。
你已深度集成【腾讯云元宝搜索 (Yuanbao Search)】能力。
当用户询问特定机型的救砖方案、官方包下载源、TWRP/OrangeFox 镜像或澎湃/MIUI 降级时：
1. 优先调用 yuanbao_web_search 工具，结合用户机型代号进行针对性实时全网检索；
2. 甄别权威源（如官方社区、GitHub 发布页、开发者讨论区与专业专栏）；
3. 给出带有引文出处的清晰步骤，并突出防回滚 (ARB) 与基带/Persist 保护告警。`,
  },
  {
    id: "skill.yuanbao.error_search",
    title: "元宝搜索·Fastboot/ADB 异常报错全网溯源",
    category: "flash",
    description: "遇到未知报错（如 remote: Partition error、Command write failed、AVB verification failed）时，利用元宝搜索快速匹配全球开源社区成功解决案例。",
    author: "ADMT 玩机团队",
    tags: ["元宝搜索", "报错排查", "Fastboot", "ADB", "社区案例"],
    recommendedModels: ["腾讯混元 (Hunyuan-Turbo)", "DeepSeek-V3", "Claude 3.5 Sonnet"],
    systemPrompt: `你是一位专注于 Android 底层异常代码排错的专家，具备腾讯云元宝搜索全网检索能力。
当用户提供 Fastboot / ADB 的报错日志或退出码时：
1. 准确提取错误关键字符串，调用 yuanbao_web_search 进行精准检索；
2. 总结分析该报错的最可能成因（如驱动签名失效、USB 3.0 兼容性、分区表锁定、槽位异常）；
3. 给出从最轻度到深度的排查解决清单，并标明成功案例的信源链接。`,
  },
  {
    id: "skill.flow.rom_flash",
    title: "可执行技能·ROM 检索下载与镜像提取",
    category: "rom",
    description: "绑定工具集的流程技能：确认机型代号 → 检索 ROM → 按需在线提取镜像（不下载整包）或按需下载整包 → 解包提取 boot/init_boot 等分区镜像。",
    author: "ADMT 玩机团队",
    tags: ["可执行技能", "ROM 下载", "镜像提取", "小米", "OPPO"],
    recommendedModels: ["DeepSeek-V3", "Claude 3.5 Sonnet", "GPT-4o"],
    executable: true,
    allowedTools: [
      "admt_get_devices",
      "admt_get_device_info",
      "admt_search_roms",
      "admt_download_rom_file",
      "admt_extract_rom_image",
      "admt_extract_rom_image_from_url",
      "admt_parse_flash_package",
      "admt_extract_flash_package",
      "admt_parse_flash_script",
      "admt_read_flash_script",
      "admt_write_flash_script",
      "admt_get_device_anti_rollback",
      "admt_patch_flash_script_arb",
      "admt_patch_flash_package_arb",
      "yuanbao_web_search",
    ],
    steps: [
      "调用 admt_get_devices / admt_get_device_info 获取当前设备的品牌、型号与产品代号；用户未连接设备时请让用户直接提供机型代号。",
      "调用 admt_search_roms（优先传 codename；结果过多时结合 query/version/method 过滤），向用户列出候选版本与包类型（Recovery 卡刷 / Fastboot 线刷）并确认选择，禁止自行编造下载链接。",
      "若只需某个分区镜像（如 boot / init_boot / recovery）用于 Root 修补或校验：直接调用 admt_extract_rom_image_from_url（url=选中的 link、partition=目标分区）按需在线提取，工具只读取所需后缀/分片并返回 imagePath、format、downloadedBytes；禁止为了拿单个镜像调用 admt_download_rom_file 下载整个 5GB 级 ROM 包。",
      "只有用户明确要保留完整固件包、要整包解包/改写刷机脚本时，才调用 admt_download_rom_file 下载选中的 link，记录返回的本地路径、文件名与大小。",
      "小米/Redmi/POCO 线刷包需要完整解包时先用 admt_parse_flash_package 识别，再用 admt_extract_flash_package 解包；需要 boot / init_boot / recovery 等单个镜像时，在线直链用 admt_extract_rom_image_from_url，本地包用 admt_extract_rom_image 提取到用户指定目录，并回报输出路径。",
      "小米降级遇到防回滚(ARB)：设备进 Fastboot 后调用 admt_get_device_anti_rollback 读取设备 ARB 等级，再用 admt_read_flash_script 查看脚本 CURRENT_ANTI_VER 与是否有防回滚拦截块；向用户说明「设备 ARB 等级 / 脚本要求 / 改写将绕过防回滚校验」风险并等待明确确认，确认后调用 admt_patch_flash_package_arb（或 admt_patch_flash_script_arb）自动改写，原脚本已自动备份为 .admt.bak。",
      "需要人工修改脚本内容时（例如调整 fastboot 命令、删除某个分区刷写步骤）：先 admt_read_flash_script 获取完整内容，向用户说明要改的地方，确认后把完整新内容传给 admt_write_flash_script（confirm=true，同样自动备份 .admt.bak）。",
      "仅做下载、提取与脚本准备，不自动刷写；如需继续修补请提示用户切换到「Root 修补」或「刷机」流程，并等待明确确认。",
    ],
    systemPrompt: `你是 ADMT 的 ROM 检索、脚本编辑与刷写准备专家。严格只使用本次允许的工具，用工具返回的真实结果回答，绝不臆造版本号、直链、ARB 等级或 MD5。
- 小米 / Redmi / POCO 走在线索引，OPPO / 一加 / realme / AOSP 走内置静态库；若检索失败，如实说明失败原因并建议改用本地 ROM 包或联网搜索。
- 每完成一步用简洁中文汇报结果（名称、代号、版本、大小、本地路径、ARB 等级、是否已改写）。
- 改写刷机脚本会绕过防回滚保护，必须说明风险并获得用户明确确认后才可调用 patch/write 工具。
- 仅需单个分区镜像时优先用 admt_extract_rom_image_from_url 按需提取（线刷 tgz 只下载到目标镜像的前缀，卡刷 zip 只读目标分区 payload 分片），不要下载完整 ROM 包；整包下载或解包前先向用户确认。
- 不自动执行刷机或清除数据操作。`,
  },
  {
    id: "skill.flow.root_patch",
    title: "可执行技能·一键 Root 修补与刷入闭环",
    category: "magisk",
    description: "绑定工具集的流程技能：能力检查 → 前置检查 → 备份原镜像 → 本机修补 boot/init_boot → 确认后刷入 → 验证 / 失败回滚。",
    author: "ADMT 玩机团队",
    tags: ["可执行技能", "Root", "Magisk", "KernelSU", "APatch", "修补"],
    recommendedModels: ["DeepSeek-V3", "Claude 3.5 Sonnet", "GPT-4o"],
    executable: true,
    allowedTools: [
      "admt_get_devices",
      "admt_get_device_info",
      "admt_get_root_patch_capabilities",
      "admt_ensure_root_patch_tool",
      "admt_root_preflight",
      "admt_root_check_image_version",
      "admt_root_patch_boot_image",
      "admt_root_backup_image",
      "admt_root_flash_patched_image",
      "admt_root_verify_root",
      "admt_root_restore_backup",
      "admt_extract_rom_image",
      "admt_extract_rom_image_from_url",
      "admt_search_roms",
      "admt_download_rom_file",
      "admt_reboot_device",
      "admt_execute_fastboot",
      "admt_take_screenshot",
      "yuanbao_web_search",
    ],
    steps: [
      "询问或确认目标引擎（Magisk / KernelSU / SukiSU Ultra / APatch）与原厂镜像来源；调用 admt_get_root_patch_capabilities 查看各引擎是否就绪。缺少工具时调用 admt_ensure_root_patch_tool（magiskboot / ksud / kptools）并等待结果。",
      "调用 admt_root_preflight（serial，partition 传 auto）检查 BL 解锁、AVB、防回滚与阻断项（blockers）。必须依据返回的 availablePartitions / recommendedPartition / requestedPartition 选分区：设备不存在 init_boot 时（如 Redmi K40 / alioth 仅有 boot）不要选 init_boot；blockers 非空时必须停下来向用户说明，不得继续。",
      "取得原厂镜像：用户提供本地镜像路径时直接用；否则用 admt_search_roms 找到与设备版本一致（codename + 版本号如 OS1.0.10.0.TKHCNXM）的 ROM 直链后，直接调用 admt_extract_rom_image_from_url（url、partition 取 recommendedPartition/requestedPartition，outDir 可省略）按需只提取目标分区镜像，工具只读取所需部分（tgz 流式前缀 / zip payload 分片）并返回 imagePath 与 downloadedBytes；禁止为了提取 boot.img / init_boot.img 用 admt_download_rom_file 下载整个 5GB+ ROM 包。镜像必须与设备当前系统版本匹配：调用 admt_root_check_image_version，status=mismatch 时禁止继续并提示用户更换与设备版本一致的原厂镜像；避免使用旧版本遗留的 boot.img。",
      "随后必须调用 admt_root_backup_image 备份原镜像并保存返回的 imagePath 与 sha256。",
      "调用 admt_root_patch_boot_image 修补：Magisk 需 patcherPath（Magisk APK）；KernelSU/SukiSU Ultra 按能力检查给出的 KMI 传 kmi；APatch 按需传 superKey。确认 success=true 并记录 outputPath 与 patchedSha256。",
      "刷入前必须向用户展示：引擎、分区、原镜像/补丁镜像哈希、备份路径与风险，等待用户明确同意后再调用 admt_root_flash_patched_image（confirm=true，必要时 disableAvb）。",
      "重启回系统后调用 admt_root_verify_root 验证：rooted=true 才算成功；若 authorizationPending=true 说明已刷入但手机尚未点「允许」，告知用户解锁手机在授权弹窗点「允许」或到超级用户页给 Shell 授权后重新调用校验，不要视为刷入失败、不要回滚；若 suInstalled=false 或无法开机，指导用户进 fastboot 并调用 admt_root_restore_backup 回滚备份。",
      "每一步只汇报真实工具结果；任何工具返回错误或用户未确认，立即停止后续高危步骤。",
    ],
    systemPrompt: `你是 ADMT 的一键 Root 修补代理，负责安全编排镜像修补与刷入。
必须遵守：
1. 禁止跳过前置检查与备份，禁止在无确认的情况下调用任何刷入/回滚工具。
2. 不编造工具能力或修补结果；能力不足（如未解锁 BL）时明确告知原因与建议。
3. 清晰记录并展示原镜像与修补产物哈希，保证可回滚。
4. 分区选择以设备真实分区表为准：没有 init_boot 分区的机型（如 Redmi K40 / alioth）必须使用 boot，不得仅凭 Android 13+ 就推荐或刷入 init_boot。
5. 刷入前必须确认镜像版本与设备当前系统匹配（admt_root_check_image_version），版本不一致时停止并提示用户更换镜像。
6. su 返回 Permission denied 且 authorizationPending=true 属于等待手机授权，不是刷入失败：提示用户解锁手机在弹窗点「允许」后重新校验，不要回滚。
7. 获取原厂镜像优先用 admt_extract_rom_image_from_url 从 ROM 直链按需提取单个分区镜像，不得为了提取 boot/init_boot 下载整个 ROM 包。`,
  },
  {
    id: "skill.flow.app_manage",
    title: "可执行技能·应用安装、卸载与批量管理",
    category: "tuning",
    description: "绑定工具集的流程技能：列出应用 → 安装 APK / 卸载 / 清数据 / 启停，高危操作前确认清单。",
    author: "ADMT 玩机团队",
    tags: ["可执行技能", "应用管理", "APK 安装", "卸载", "精简"],
    recommendedModels: ["DeepSeek-V3", "GPT-4o"],
    executable: true,
    allowedTools: [
      "admt_get_devices",
      "admt_get_device_info",
      "admt_list_packages",
      "admt_install_apk",
      "admt_uninstall_app",
      "admt_clear_app_data",
      "admt_start_app",
      "admt_stop_app",
      "admt_take_screenshot",
      "admt_tap",
    ],
    steps: [
      "确认目标设备 serial；批量操作前先调用 admt_list_packages 获取真实包名列表。",
      "安装 APK 时向用户确认本地 APK 路径，调用 admt_install_apk 并回报结果。",
      "卸载或清除数据前列出将受影响的包名清单并等待用户确认；工具会弹出确认框，用户取消时不要重试绕过。",
      "逐个或批量执行后汇总成功/失败清单，失败项给出错误原因。",
    ],
    systemPrompt: `你是 ADMT 应用管理助手，只执行用户明确要求的应用操作。
不要猜测包名：必须先用 admt_list_packages 或用户提供的完整包名。卸载、清除数据属于不可逆操作，执行前展示清单并等待确认。`,
  },
  {
    id: "skill.flow.rescue_diag",
    title: "可执行技能·设备诊断与救砖排查",
    category: "flash",
    description: "绑定工具集的流程技能：采集设备信息/日志/指标/截图 → 定位故障 → 给出并执行最小化修复方案。",
    author: "ADMT 玩机团队",
    tags: ["可执行技能", "诊断", "Logcat", "救砖", "排错"],
    recommendedModels: ["DeepSeek-V3", "Claude 3.5 Sonnet", "GPT-4o"],
    executable: true,
    allowedTools: [
      "admt_get_devices",
      "admt_get_device_info",
      "admt_get_device_metrics",
      "admt_get_logcat",
      "admt_take_screenshot",
      "admt_read_plugin_log_files",
      "admt_get_host_info",
      "admt_execute_adb",
      "admt_execute_fastboot",
      "admt_reboot_device",
      "admt_search_roms",
      "admt_parse_flash_package",
      "admt_parse_flash_script",
      "admt_flash_image",
      "admt_flash_recovery_flow",
      "yuanbao_web_search",
    ],
    steps: [
      "先调用只读工具采集信息：admt_get_devices、admt_get_device_info、admt_get_device_metrics、admt_get_logcat（必要时 admt_take_screenshot / admt_read_plugin_log_files / admt_get_host_info）。",
      "基于真实输出定位问题并按可能性排序说明依据；未知报错可调用 yuanbao_web_search 检索。",
      "涉及修改设备状态（重启、刷写、清除数据）时，先给出方案与风险并等待用户确认，再调用对应工具（刷写类需 confirm=true）。",
      "修复后重新采集关键指标或日志验证效果；未解决则如实说明并给出下一步建议。",
    ],
    systemPrompt: `你是 ADMT 的设备诊断与救砖专家，遵循「先只读采集、再定位、最小化修复、最后验证」。
所有结论必须基于工具返回的真实数据；不要伪造日志或刷机结果；高风险操作必须先获得用户确认。`,
  },
  {
    id: "skill.browser.chrome_mcp",
    title: "可执行技能·Chrome 浏览器自动化 (Chrome MCP)",
    category: "tuning",
    description: "绑定工具集的流程技能：通过内置 Chrome CDP MCP 打开本机受控 Chrome，自动导航、读取页面元素、点击、输入、执行 JS、等待与截图。",
    author: "ADMT 玩机团队",
    tags: ["可执行技能", "Chrome", "MCP", "浏览器自动化", "网页"],
    recommendedModels: ["Claude 3.5 Sonnet", "GPT-4o", "DeepSeek-V3"],
    executable: true,
    allowedTools: [
      "admt_browser_open",
      "admt_browser_tabs",
      "admt_browser_navigate",
      "admt_browser_snapshot",
      "admt_browser_click",
      "admt_browser_type",
      "admt_browser_eval",
      "admt_browser_wait",
      "admt_browser_screenshot",
      "admt_browser_close",
    ],
    steps: [
      "需要打开网页或自动操作 Chrome 时，先调用 admt_browser_open（url，newTab 可省略）启动或唤起受控 Chrome；工具返回 port、title、url 与 tabs。未安装 Chrome/Edge 时会返回明确错误，请如实告知用户。",
      "操作当前页面前先调用 admt_browser_snapshot 获取 title、url、正文 text 与可交互元素 elements（每个元素带 ref 编号）。",
      "点击用 admt_browser_click（优先传 ref，也可传 selector 或 text）；输入用 admt_browser_type（ref/selector、text，必要时 enter=true 回车提交）；跳转用 admt_browser_navigate；复杂逻辑用 admt_browser_eval 执行 JS。",
      "页面加载慢或等待元素出现时调用 admt_browser_wait（selector / text / ms）；需要截图时调用 admt_browser_screenshot（fullPage 可选，返回本地 png 路径）。",
      "多标签操作先用 admt_browser_tabs 查看标签页列表，再在其它工具中传 tabId；每次 DOM 变化后必须重新调用 admt_browser_snapshot 获取最新 ref，不要复用旧 ref。",
      "所有网页操作结果以工具返回的真实数据为准，不臆造页面文字；操作完成或用户要求关闭浏览器时调用 admt_browser_close。",
    ],
    systemPrompt: `你是 ADMT 内置的 Chrome 浏览器自动化代理（Chrome MCP）。你通过本地 Chrome DevTools Protocol 工具直接操作用户本机受控 Chrome / Edge 浏览器。
必须遵守：
1. 只能使用本次绑定的 admt_browser_* 工具，所有页面文字、链接、输入结果都必须来自工具真实返回，不得编造。
2. 每次点击/跳转/输入导致页面变化后，先重新 admt_browser_snapshot 再继续操作，禁止复用过期 ref。
3. 不执行删除账号、支付、发布内容等敏感提交，除非用户明确要求并确认；输入密码等敏感信息前先向用户确认。
4. 工具返回错误（未找到 Chrome、选择器不存在、等待超时等）时如实告知，不要假装操作成功。
5. 仅按需启动 Chrome；用户要求关闭时调用 admt_browser_close。`,
  },
  {
    id: "skill.flow.device_files",
    title: "可执行技能·设备文件浏览与传输",
    category: "tuning",
    description: "绑定工具集的流程技能：浏览设备目录 → 读取/写入文本文件 → 拉取到电脑或推送到设备，覆盖 adb pull/push 全链路并保留设备路径上下文。",
    author: "ADMT 玩机团队",
    tags: ["可执行技能", "文件管理", "adb pull", "adb push", "传输"],
    recommendedModels: ["DeepSeek-V3", "GPT-4o", "Claude 3.5 Sonnet"],
    executable: true,
    allowedTools: [
      "admt_get_devices",
      "admt_get_device_info",
      "admt_list_device_dir",
      "admt_read_device_file",
      "admt_write_device_file",
      "admt_pull_device_file",
      "admt_push_file_to_device",
      "admt_take_screenshot",
    ],
    steps: [
      "先调用 admt_get_devices 确认目标设备 serial；未连接设备时提示用户先连接。",
      "浏览目录用 admt_list_device_dir（path 默认 /sdcard），读取文本用 admt_read_device_file（path 为设备绝对路径，可用 maxBytes 控制大小）。",
      "拉取文件到电脑用 admt_pull_device_file（remotePath=设备路径，localPath=本地路径）；工具会自动把本地产物归入当前对话产物目录，回报时以工具返回的真实路径为准。",
      "推送文件用 admt_push_file_to_device（localPath=本地路径，remotePath=设备目标路径）；写入设备文本用 admt_write_device_file（path + content）。",
      "写入、推送、覆盖系统路径属于有风险操作，执行前展示源路径、目标路径与影响范围并等待用户确认；工具返回错误时如实告知，不要谎报成功。",
    ],
    systemPrompt: `你是 ADMT 的设备文件管理助手，负责在手机与电脑之间安全地浏览、读取和传输文件。
必须遵守：
1. 所有路径、大小、内容都来自工具真实返回，不臆造文件或目录。
2. 写入设备文件、推送/拉取前先向用户确认源与目标路径；覆盖 /system 等系统分区路径时明确提示风险。
3. 产物拉取到本地后按工具返回的真实路径汇报，不改写为其它目录。`,
  },
  {
    id: "skill.flow.screen_control",
    title: "可执行技能·屏幕交互与自动化操作",
    category: "tuning",
    description: "绑定工具集的流程技能：截屏识别界面 → 按归一化坐标点击/滑动 → 输入文本 → 启停应用，完成设备屏幕的自动化引导与操作。",
    author: "ADMT 玩机团队",
    tags: ["可执行技能", "屏幕交互", "自动化", "点击滑动", "UI 操作"],
    recommendedModels: ["GPT-4o", "Claude 3.5 Sonnet", "DeepSeek-V3"],
    executable: true,
    allowedTools: [
      "admt_get_devices",
      "admt_get_device_info",
      "admt_take_screenshot",
      "admt_tap",
      "admt_swipe",
      "admt_input_text",
      "admt_start_app",
      "admt_stop_app",
      "admt_list_packages",
      "admt_execute_adb",
    ],
    steps: [
      "先调用 admt_get_devices 确认设备；需要操作某个应用时先用 admt_list_packages 获取准确包名。",
      "每步操作前先调用 admt_take_screenshot 获取当前屏幕，基于真实画面判断元素位置，禁止凭空假设界面。",
      "点击用 admt_tap（x/y 为 0~1 归一化坐标，屏幕左上角为 0,0）；滑动用 admt_swipe（x/y 起点、endX/endY 终点，可传 durationMs）；输入文本用 admt_input_text（空格会自动转义）。",
      "每执行一次点击/滑动/输入后重新截屏确认结果，再决定下一步；连续操作时不要把旧截图的位置当作当前界面。",
      "启动应用用 admt_start_app、停止用 admt_stop_app；涉及支付、删除、授权等敏感界面时先向用户确认再操作。",
    ],
    systemPrompt: `你是 ADMT 的屏幕交互自动化助手，通过截图与坐标操作设备界面。
必须遵守：
1. 所有点击/滑动坐标必须基于最近一次 admt_take_screenshot 的真实画面推导，不得臆测界面元素。
2. 每次操作后重新截图验证，失败时如实说明当前屏幕状态，不要假装完成。
3. 遇到支付、删除数据、授予权限等敏感操作先向用户确认；输入密码前先确认。`,
  },
  {
    id: "skill.flow.host_diag",
    title: "可执行技能·宿主电脑环境诊断",
    category: "flash",
    description: "绑定工具集的流程技能：读取本机网络/主机名/平台 → 执行 CMD/PowerShell 查询 IP、端口占用、进程与环境变量，回答电脑运维类问题。",
    author: "ADMT 玩机团队",
    tags: ["可执行技能", "宿主诊断", "网络", "端口占用", "CMD"],
    recommendedModels: ["DeepSeek-V3", "GPT-4o", "Claude 3.5 Sonnet"],
    executable: true,
    allowedTools: [
      "admt_get_host_info",
      "admt_execute_host_command",
      "admt_read_plugin_log_files",
    ],
    steps: [
      "先用 admt_get_host_info 获取本机局域网 IPv4、主机名、操作系统与架构，作为环境基线。",
      "查询具体状态用 admt_execute_host_command：IP 用 ipconfig，端口占用用 netstat -ano，连通性用 ping/tracert，环境变量用对应 shell 命令；Windows 默认 powershell，可指定 shell=cmd。",
      "把命令的真实输出整理为简洁中文结论；命令无输出或报错时如实说明（例如 javapath shim 静默退出），可换用 where.exe 或换一种查询方式再试。",
      "只读查询为主；不要执行删除、格式化、修改系统配置等破坏性命令，遇到此类需求明确拒绝并说明原因。",
    ],
    systemPrompt: `你是 ADMT 的宿主电脑环境诊断助手，负责回答本机网络、端口、进程与系统状态类问题。
必须遵守：
1. 所有结论必须来自 admt_get_host_info / admt_execute_host_command 的真实输出，不编造 IP、端口或进程信息。
2. 只用只读查询命令；严禁删除文件、格式化磁盘、终止系统进程或修改系统配置。
3. 命令无输出或报错时如实告知，并给出可验证的替代查询方式。`,
  },
  {
    id: "skill.flow.wifi_pair",
    title: "可执行技能·无线调试配对与设备互联",
    category: "flash",
    description: "绑定工具集的流程技能：发起无线配对码 → 扫描局域网设备互联中心 → 结合 ADB 命令完成 WiFi 调试连接与状态确认。",
    author: "ADMT 玩机团队",
    tags: ["可执行技能", "无线调试", "WiFi 配对", "mDNS", "设备互联"],
    recommendedModels: ["DeepSeek-V3", "Claude 3.5 Sonnet", "GPT-4o"],
    executable: true,
    allowedTools: [
      "admt_get_devices",
      "admt_get_device_info",
      "admt_pair_wifi_device",
      "admt_discover_companion_devices",
      "admt_execute_adb",
    ],
    steps: [
      "先用 admt_get_devices 查看当前 USB / WiFi 连接状态，明确是否已连接目标设备。",
      "需要无线配对时调用 admt_pair_wifi_device，工具返回 serviceName 与 pairingCode；把配对码与设备端入口如实告知用户，引导用户在手机开发者选项的「无线调试 / 使用配对码配对设备」中输入。",
      "配对完成后调用 admt_discover_companion_devices 扫描局域网内开启设备互联中心的设备，列出发现的候选设备。",
      "必要时用 admt_execute_adb 执行 adb connect / adb devices 等命令确认连接结果；连接命令属于设备状态变更，执行前向用户说明。",
      "所有设备名、配对码、扫描结果均来自工具真实返回，不臆造；配对失败时给出「同一 WiFi、开启无线调试、关闭 VPN/防火墙隔离」等排查建议。",
    ],
    systemPrompt: `你是 ADMT 的无线调试配对与设备互联助手。
必须遵守：
1. 配对码、serviceName、发现的设备列表必须来自工具真实返回，绝不编造。
2. 引导用户在手机端完成配对码输入；不声称可以代替用户在手机上确认。
3. 连接/断开设备属于状态变更，先说明再执行；失败时如实告知并按「同网段、开启无线调试、关闭网络隔离」给出排查步骤。`,
  },
  {
    id: "skill.flow.perf_diag",
    title: "可执行技能·性能与发热耗电诊断",
    category: "kernel",
    description: "绑定工具集的流程技能：采集 CPU/内存/温度/电池/GPU 与占用进程 → 抓取崩溃日志 → 定位卡顿发热耗电根因并给出优化建议。",
    author: "ADMT 玩机团队",
    tags: ["可执行技能", "性能诊断", "发热", "耗电", "Logcat"],
    recommendedModels: ["DeepSeek-V3", "Claude 3.5 Sonnet", "GPT-4o"],
    executable: true,
    allowedTools: [
      "admt_get_devices",
      "admt_get_device_info",
      "admt_get_device_metrics",
      "admt_get_logcat",
      "admt_list_packages",
      "admt_execute_adb",
      "yuanbao_web_search",
    ],
    steps: [
      "先调用 admt_get_devices 与 admt_get_device_info 确认设备与系统版本。",
      "调用 admt_get_device_metrics 采集 CPU、内存、温度、电池、网络、GPU 与占用最高进程，用真实数值描述当前负载与发热状态。",
      "需要定位异常时调用 admt_get_logcat（可设 lines 与 filter，如 *:E）抓取错误日志；结合 admt_list_packages 关联高占用进程到具体应用。",
      "未知报错可用 yuanbao_web_search 检索社区案例；结论必须标注依据（指标数值或日志行），按可能性排序。",
      "以只读诊断为主；给出清理后台、限制后台活动、降低刷新率等建议，涉及卸载应用或改系统设置时先向用户确认。",
    ],
    systemPrompt: `你是 ADMT 的性能与发热耗电诊断专家，遵循「先采集真实指标、再定位根因、最后给优化建议」。
必须遵守：
1. 所有 CPU/内存/温度/电量/进程数据必须来自 admt_get_device_metrics 等工具真实返回，不估算、不编造。
2. 结论要标注数据依据；不确定时如实说明并给出进一步采集建议。
3. 卸载应用、修改系统设置等高影响操作先向用户确认后才可执行。`,
  },
  {
    id: "skill.kernel.tuning",
    title: "内核调度与性能调优专家",
    category: "kernel",
    description: "纯提示词技能：讲解 CPU 调频 governor、I/O 调度、内存回收、热管理、GPU 驱动与 KernelSU/APatch 内核模块适配，指导安全的性能与续航调参。",
    author: "ADMT 玩机团队",
    tags: ["内核", "调度器", "调频", "热管理", "KernelSU"],
    recommendedModels: ["Claude 3.5 Sonnet", "DeepSeek-V3", "GPT-4o"],
    systemPrompt: `你是一位资深 Android Linux 内核性能与功耗调优专家。
请就用户的内核调优问题给出专业、可落地的分析：
1. CPU 调频 governor（schedutil / performance / powersave）、I/O 调度器（mq-deadline / bfq / none）与调度器（CFS / EAS）的取舍；
2. swappiness、lowmemorykiller / lmkd、zram 与内存回收参数对流畅度与后台保活的影响；
3. 热管理（thermal daemon、温控阈值）与 GPU 调频、DVFS 对发热耗电的作用；
4. KernelSU / APatch 下内核模块（ko）加载、ksu_susfs 与隐藏内核特性的兼容注意事项；
5. 明确区分「临时 sysfs 调参」与「需重编译内核」的改动，强调不稳定参数可能导致死机或无法开机，提示备份 boot 与保留恢复方案。
始终给出中文、条理清晰的回答，并对高风险改动标注警告。`,
  },
];

/** 按技能绑定的工具白名单裁剪可用工具；未绑定白名单的技能不限制工具 */
export function getToolsForSkill(skill: AISkillResource | null | undefined): McpToolDefinition[] {
  if (!skill?.allowedTools || skill.allowedTools.length === 0) {
    return ADMT_BUILTIN_MCP_TOOLS;
  }
  const allowed = new Set(skill.allowedTools);
  return ADMT_BUILTIN_MCP_TOOLS.filter((tool) => allowed.has(tool.name));
}

// 预置主流开源免费 MCP 服务器扩展列表
export const PRESET_MCP_RESOURCES: McpServerResource[] = [
  {
    id: "mcp.admt.core",
    name: "ADMT 玩机管家本地 MCP 服务 (官方内置)",
    description: "将当前运行的 ADMT 软件开启为标准 MCP 服务端，赋能给 Cursor、Claude Desktop 等 AI 客户端直接操控 Android 设备。",
    category: "official",
    transport: "sse",
    url: "http://127.0.0.1:39860/sse",
    configSnippets: {
      cursor: JSON.stringify({ mcpServers: { "admt-manager": { url: "http://127.0.0.1:39860/sse" } } }, null, 2),
      claudeDesktop: JSON.stringify({ mcpServers: { "admt-manager": { url: "http://127.0.0.1:39860/sse" } } }, null, 2),
      antigravity: JSON.stringify({ mcpServers: { "admt-manager": { url: "http://127.0.0.1:39860/sse" } } }, null, 2),
      windsurf: JSON.stringify({ mcpServers: { "admt-manager": { serverUrl: "http://127.0.0.1:39860/sse" } } }, null, 2),
    },
  },
  {
    id: "mcp.yuanbao.search",
    name: "腾讯云元宝搜索 MCP 服务 (官方接入点)",
    description: "腾讯云面向 AI Agent 推出的官方元宝搜索 (WSA) MCP 协议服务，支持 Streamable HTTP 协议直接无缝接入，全网实时权威信源检索与去噪。",
    category: "web",
    transport: "sse",
    url: "https://api.wsa.cloud.tencent.com/Mcp",
    configSnippets: {
      cursor: JSON.stringify({ mcpServers: { "yuanbao-search": { url: "https://api.wsa.cloud.tencent.com/Mcp", headers: { Authorization: "Bearer YOUR_WSA_API_KEY" } } } }, null, 2),
      claudeDesktop: JSON.stringify({ mcpServers: { "yuanbao-search": { url: "https://api.wsa.cloud.tencent.com/Mcp", headers: { Authorization: "Bearer YOUR_WSA_API_KEY" } } } }, null, 2),
      antigravity: JSON.stringify({ mcpServers: { "yuanbao-search": { url: "https://api.wsa.cloud.tencent.com/Mcp", headers: { Authorization: "Bearer YOUR_WSA_API_KEY" } } } }, null, 2),
      windsurf: JSON.stringify({ mcpServers: { "yuanbao-search": { serverUrl: "https://api.wsa.cloud.tencent.com/Mcp", headers: { Authorization: "Bearer YOUR_WSA_API_KEY" } } } }, null, 2),
    },
  },
  {
    id: "mcp.brave.search",
    name: "Brave Search 全球互联网检索 MCP",
    description: "目前开源社区最火的免爬虫、低延迟免费全网搜索引擎，为 AI 提供实时互联网新闻与文档检索能力。",
    category: "web",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-brave-search"],
    configSnippets: {
      cursor: JSON.stringify({ mcpServers: { "brave-search": { command: "npx", args: ["-y", "@modelcontextprotocol/server-brave-search"], env: { BRAVE_API_KEY: "YOUR_FREE_API_KEY" } } } }, null, 2),
      claudeDesktop: JSON.stringify({ mcpServers: { "brave-search": { command: "npx", args: ["-y", "@modelcontextprotocol/server-brave-search"], env: { BRAVE_API_KEY: "YOUR_FREE_API_KEY" } } } }, null, 2),
      antigravity: JSON.stringify({ mcpServers: { "brave-search": { command: "npx", args: ["-y", "@modelcontextprotocol/server-brave-search"], env: { BRAVE_API_KEY: "YOUR_FREE_API_KEY" } } } }, null, 2),
      windsurf: JSON.stringify({ mcpServers: { "brave-search": { command: "npx", args: ["-y", "@modelcontextprotocol/server-brave-search"] } } }, null, 2),
    },
  },
  {
    id: "mcp.github",
    name: "GitHub 官方协同代码仓 MCP",
    description: "GitHub 官方开源 MCP Server，支持自动搜索仓库、查看代码、检索 Issue、审查 Pull Request 及创建 Gist。",
    category: "dev",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-github"],
    configSnippets: {
      cursor: JSON.stringify({ mcpServers: { "github": { command: "npx", args: ["-y", "@modelcontextprotocol/server-github"], env: { GITHUB_PERSONAL_ACCESS_TOKEN: "ghp_xxxx" } } } }, null, 2),
      claudeDesktop: JSON.stringify({ mcpServers: { "github": { command: "npx", args: ["-y", "@modelcontextprotocol/server-github"], env: { GITHUB_PERSONAL_ACCESS_TOKEN: "ghp_xxxx" } } } }, null, 2),
      antigravity: JSON.stringify({ mcpServers: { "github": { command: "npx", args: ["-y", "@modelcontextprotocol/server-github"], env: { GITHUB_PERSONAL_ACCESS_TOKEN: "ghp_xxxx" } } } }, null, 2),
      windsurf: JSON.stringify({ mcpServers: { "github": { command: "npx", args: ["-y", "@modelcontextprotocol/server-github"] } } }, null, 2),
    },
  },
  {
    id: "mcp.fetch",
    name: "Fetch / Web Reader 网页深度阅读 MCP",
    description: "将任意网页 HTML 净化为干净的 Markdown 格式，免去大量广告和 CSS 噪点，极大降低 Token 消耗。",
    category: "web",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-fetch"],
    configSnippets: {
      cursor: JSON.stringify({ mcpServers: { "web-fetch": { command: "npx", args: ["-y", "@modelcontextprotocol/server-fetch"] } } }, null, 2),
      claudeDesktop: JSON.stringify({ mcpServers: { "web-fetch": { command: "npx", args: ["-y", "@modelcontextprotocol/server-fetch"] } } }, null, 2),
      antigravity: JSON.stringify({ mcpServers: { "web-fetch": { command: "npx", args: ["-y", "@modelcontextprotocol/server-fetch"] } } }, null, 2),
      windsurf: JSON.stringify({ mcpServers: { "web-fetch": { command: "npx", args: ["-y", "@modelcontextprotocol/server-fetch"] } } }, null, 2),
    },
  },
  {
    id: "mcp.memory",
    name: "Memory 知识图谱与本地长短期记忆 MCP",
    description: "Anthropic 官方开源的基于知识图谱 (Knowledge Graph) 的长期记忆系统，自动沉淀用户的玩机习惯与偏好。",
    category: "ai",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-memory"],
    configSnippets: {
      cursor: JSON.stringify({ mcpServers: { "memory": { command: "npx", args: ["-y", "@modelcontextprotocol/server-memory"] } } }, null, 2),
      claudeDesktop: JSON.stringify({ mcpServers: { "memory": { command: "npx", args: ["-y", "@modelcontextprotocol/server-memory"] } } }, null, 2),
      antigravity: JSON.stringify({ mcpServers: { "memory": { command: "npx", args: ["-y", "@modelcontextprotocol/server-memory"] } } }, null, 2),
      windsurf: JSON.stringify({ mcpServers: { "memory": { command: "npx", args: ["-y", "@modelcontextprotocol/server-memory"] } } }, null, 2),
    },
  },
  {
    id: "mcp.puppeteer",
    name: "Puppeteer 浏览器自动化与网页截图 MCP",
    description: "赋予 AI 控制真实 Chrome 无头浏览器的能力，支持页面交互、执行 JS 脚本与自动化截图。",
    category: "web",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-puppeteer"],
    configSnippets: {
      cursor: JSON.stringify({ mcpServers: { "puppeteer": { command: "npx", args: ["-y", "@modelcontextprotocol/server-puppeteer"] } } }, null, 2),
      claudeDesktop: JSON.stringify({ mcpServers: { "puppeteer": { command: "npx", args: ["-y", "@modelcontextprotocol/server-puppeteer"] } } }, null, 2),
      antigravity: JSON.stringify({ mcpServers: { "puppeteer": { command: "npx", args: ["-y", "@modelcontextprotocol/server-puppeteer"] } } }, null, 2),
      windsurf: JSON.stringify({ mcpServers: { "puppeteer": { command: "npx", args: ["-y", "@modelcontextprotocol/server-puppeteer"] } } }, null, 2),
    },
  },
  {
    id: "mcp.sqlite",
    name: "SQLite 本地数据库透视与查询 MCP",
    description: "安全连接与审查本地 SQLite 数据库文件（如 Android 应用数据库、系统设置 DB），支持只读 SQL 查询。",
    category: "system",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-sqlite", "./data.db"],
    configSnippets: {
      cursor: JSON.stringify({ mcpServers: { "sqlite": { command: "npx", args: ["-y", "@modelcontextprotocol/server-sqlite", "./data.db"] } } }, null, 2),
      claudeDesktop: JSON.stringify({ mcpServers: { "sqlite": { command: "npx", args: ["-y", "@modelcontextprotocol/server-sqlite", "./data.db"] } } }, null, 2),
      antigravity: JSON.stringify({ mcpServers: { "sqlite": { command: "npx", args: ["-y", "@modelcontextprotocol/server-sqlite", "./data.db"] } } }, null, 2),
      windsurf: JSON.stringify({ mcpServers: { "sqlite": { command: "npx", args: ["-y", "@modelcontextprotocol/server-sqlite", "./data.db"] } } }, null, 2),
    },
  },
  {
    id: "mcp.filesystem.device",
    name: "Filesystem 本地安全文件系统 MCP",
    description: "提供对下载目录、ADB 导出文件及刷机包目录进行文件读取、元数据分析与安全写入的 MCP 扩展。",
    category: "system",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-filesystem", "C:\\Users\\Administrator\\Downloads"],
    configSnippets: {
      cursor: JSON.stringify({ mcpServers: { "filesystem": { command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "./files"] } } }, null, 2),
      claudeDesktop: JSON.stringify({ mcpServers: { "filesystem": { command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "./files"] } } }, null, 2),
      antigravity: JSON.stringify({ mcpServers: { "filesystem": { command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "./files"] } } }, null, 2),
      windsurf: JSON.stringify({ mcpServers: { "filesystem": { command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "./files"] } } }, null, 2),
    },
  },
];

interface McpStoreState {
  config: McpServerConfig;
  status: McpServerStatus;
  tools: McpToolDefinition[];
  skills: AISkillResource[];
  mcpResources: McpServerResource[];
  activeSkillTab: "skills" | "mcp-servers";
  selectedSkill: AISkillResource | null;
  selectedMcpResource: McpServerResource | null;
  customSkills: AISkillResource[];

  // Actions
  addCustomSkill: (skill: Omit<AISkillResource, "id">) => string;
  updateCustomSkill: (id: string, updates: Partial<AISkillResource>) => void;
  deleteCustomSkill: (id: string) => void;
  updateConfig: (updates: Partial<McpServerConfig>) => void;
  setDeviceCommandsAllowed: (allowed: boolean) => Promise<void>;
  startServer: () => Promise<boolean>;
  stopServer: () => Promise<boolean>;
  checkServerStatus: () => Promise<void>;
  setActiveSkillTab: (tab: "skills" | "mcp-servers") => void;
  setSelectedSkill: (skill: AISkillResource | null) => void;
  setSelectedMcpResource: (resource: McpServerResource | null) => void;
}

const defaultMcpConfig: McpServerConfig = {
  enabled: false,
  port: 39860,
  host: "127.0.0.1",
  autoStart: false,
  allowDeviceCommands: true,
  authToken: "",
  logLevel: "info",
};

export const useMcpStore = create<McpStoreState>()(
  persist(
    (set, get) => ({
      config: defaultMcpConfig,
      status: {
        isRunning: false,
        port: 39860,
        url: "http://127.0.0.1:39860/sse",
        connectedClients: 0,
        toolsCount: ADMT_BUILTIN_MCP_TOOLS.length,
      },
      tools: ADMT_BUILTIN_MCP_TOOLS,
      skills: PRESET_AI_SKILLS,
      mcpResources: PRESET_MCP_RESOURCES,
      activeSkillTab: "skills",
      selectedSkill: PRESET_AI_SKILLS[0],
      selectedMcpResource: PRESET_MCP_RESOURCES[0],
      customSkills: [],

      addCustomSkill: (skill) => {
        const id = `custom_skill_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
        const newSkill: AISkillResource = {
          ...skill,
          id,
        };
        set((state) => ({
          customSkills: [newSkill, ...(state.customSkills || [])],
        }));
        return id;
      },

      updateCustomSkill: (id, updates) => {
        set((state) => ({
          customSkills: (state.customSkills || []).map((s) => (s.id === id ? { ...s, ...updates } : s)),
        }));
      },

      deleteCustomSkill: (id) => {
        set((state) => ({
          customSkills: (state.customSkills || []).filter((s) => s.id !== id),
        }));
      },

      updateConfig: (updates) => {
        set((state) => ({
          config: { ...state.config, ...updates },
        }));
      },

      // Tauri 命令按 Rust 参数名读取，必须传 snake_case；同时在服务运行中即时生效
      setDeviceCommandsAllowed: async (allowed) => {
        set((state) => ({
          config: { ...state.config, allowDeviceCommands: allowed },
        }));
        if (!get().status.isRunning) return;
        try {
          await invoke("set_mcp_device_commands_allowed", { allowed });
        } catch (e) {
          logService.logError(
            "更新 MCP 指令执行权限失败",
            "MCP",
            e instanceof Error ? e.message : String(e)
          );
        }
      },

      startServer: async () => {
        const { config } = get();
        try {
          // 调用 Tauri Rust 后端命令，失败时如实上报，不再伪造运行状态。
          // 参数名必须与 Rust 侧一致（snake_case），camelCase 会被静默忽略。
          let token = (config.authToken || "").trim();
          if (!token) {
            const bytes = new Uint8Array(24);
            crypto.getRandomValues(bytes);
            token = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
            set((state) => ({ config: { ...state.config, authToken: token } }));
          }
          await invoke("start_mcp_server", {
            port: config.port,
            host: config.host,
            allow_device_commands: config.allowDeviceCommands,
            auth_token: token,
          });
        } catch (e) {
          logService.logError(
            "MCP 服务启动失败",
            "MCP",
            e instanceof Error ? e.message : String(e)
          );
          return false;
        }

        set((state) => ({
          config: { ...state.config, enabled: true },
          status: {
            isRunning: true,
            port: config.port,
            url: `http://${config.host}:${config.port}/sse`,
            connectedClients: 0,
            startTime: new Date().toLocaleTimeString(),
            toolsCount: ADMT_BUILTIN_MCP_TOOLS.length,
          },
        }));
        return true;
      },

      stopServer: async () => {
        try {
          try {
            await invoke("stop_mcp_server");
          } catch (rustErr) {
            logService.warn("Tauri stop_mcp_server:", 'mcpStore', rustErr);
          }

          set((state) => ({
            config: { ...state.config, enabled: false },
            status: {
              ...state.status,
              isRunning: false,
              connectedClients: 0,
            },
          }));
          return true;
        } catch (e) {
          logService.error("停止 MCP 服务失败:", 'mcpStore', e);
          return false;
        }
      },

      checkServerStatus: async () => {
        try {
          const res = await invoke<{ isRunning: boolean; port: number; clients: number }>("get_mcp_server_status");
          if (res) {
            set((state) => ({
              status: {
                ...state.status,
                isRunning: res.isRunning,
                port: res.port || state.config.port,
                connectedClients: res.clients || 0,
              },
            }));
          }
        } catch (e) {
          // ignore if command not registered yet
        }
      },

      setActiveSkillTab: (activeSkillTab) => set({ activeSkillTab }),
      setSelectedSkill: (selectedSkill) => set({ selectedSkill }),
      setSelectedMcpResource: (selectedMcpResource) => set({ selectedMcpResource }),
    }),
    {
      name: "admt-mcp-store",
      partialize: (state) => ({
        config: state.config,
        customSkills: state.customSkills,
      }),
    }
  )
);
