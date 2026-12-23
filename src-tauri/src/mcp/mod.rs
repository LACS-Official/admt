use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU16, AtomicUsize, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Mutex;
use once_cell::sync::Lazy;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerStatus {
    pub is_running: bool,
    pub port: u16,
    pub clients: usize,
    pub url: String,
}

struct McpServerState {
    is_running: AtomicBool,
    port: AtomicU16,
    /// 设备指令执行权限（用户可在 ADMT 设置中关闭「允许 ADB 指令执行」）
    device_commands_allowed: AtomicBool,
    active_clients: AtomicUsize,
    shutdown_sender: Arc<Mutex<Option<tokio::sync::broadcast::Sender<()>>>>,
    /// Bearer token。为空表示未启用鉴权（仅回环监听，启动时前端强制生成）。
    auth_token: Mutex<Option<String>>,
    /// 每个 SSE 连接独享的响应通道，按 sessionId 索引，避免多客户端串消息。
    session_senders: Mutex<HashMap<String, tokio::sync::broadcast::Sender<String>>>,
}

static SERVER_STATE: Lazy<McpServerState> = Lazy::new(|| McpServerState {
    is_running: AtomicBool::new(false),
    port: AtomicU16::new(39860),
    device_commands_allowed: AtomicBool::new(true),
    active_clients: AtomicUsize::new(0),
    shutdown_sender: Arc::new(Mutex::new(None)),
    auth_token: Mutex::new(None),
    session_senders: Mutex::new(HashMap::new()),
});

#[derive(Debug)]
struct HttpRequest {
    method: String,
    uri: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

fn find_subsequence(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|window| window == needle)
}

/// MCP HTTP 请求体上限：JSON-RPC 请求远小于此值；未鉴权客户端也不得借此撑爆内存。
const MAX_HTTP_BODY_SIZE: usize = 8 * 1024 * 1024;
/// 读取一个 HTTP 请求的整体超时（含慢速发送 / 慢速维持连接）。
const HTTP_READ_TIMEOUT_SECS: u64 = 30;

async fn read_http_request(socket: &mut TcpStream) -> Result<HttpRequest, String> {
    tokio::time::timeout(
        std::time::Duration::from_secs(HTTP_READ_TIMEOUT_SECS),
        read_http_request_inner(socket),
    )
    .await
    .map_err(|_| "HTTP 请求读取超时".to_string())?
}

async fn read_http_request_inner(socket: &mut TcpStream) -> Result<HttpRequest, String> {
    let mut buf = Vec::with_capacity(4096);
    let mut temp = [0u8; 2048];
    let mut header_end = None;

    loop {
        let n = socket.read(&mut temp).await.map_err(|e| e.to_string())?;
        if n == 0 {
            if buf.is_empty() {
                return Err("EOF".to_string());
            }
            break;
        }
        buf.extend_from_slice(&temp[..n]);
        if let Some(pos) = find_subsequence(&buf, b"\r\n\r\n") {
            header_end = Some(pos);
            break;
        }
        if buf.len() > 65536 {
            return Err("HTTP header too large".to_string());
        }
    }

    let header_pos = header_end.ok_or_else(|| "Incomplete HTTP headers".to_string())?;
    let header_bytes = &buf[..header_pos];
    let body_start = header_pos + 4;
    let initial_body = buf[body_start..].to_vec();

    let header_str = String::from_utf8_lossy(header_bytes);
    let mut lines = header_str.lines();
    let request_line = lines.next().ok_or_else(|| "Empty request line".to_string())?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("GET").to_uppercase();
    let uri = parts.next().unwrap_or("/").to_string();

    let mut headers = HashMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_lowercase(), v.trim().to_string());
        }
    }

    let content_length: usize = match headers.get("content-length") {
        Some(v) => v
            .trim()
            .parse::<usize>()
            .map_err(|_| "Invalid Content-Length".to_string())?,
        None => 0,
    };
    // 在鉴权之前就拒绝超大请求体：未授权的本地进程不得触发无上限的 Vec 增长
    if content_length > MAX_HTTP_BODY_SIZE {
        return Err(format!(
            "HTTP body too large: {} > {}",
            content_length, MAX_HTTP_BODY_SIZE
        ));
    }
    if initial_body.len() > MAX_HTTP_BODY_SIZE {
        return Err("HTTP body too large".to_string());
    }

    let mut full_body = initial_body;
    while full_body.len() < content_length {
        let needed = content_length - full_body.len();
        let chunk_size = needed.min(temp.len());
        let n = socket.read(&mut temp[..chunk_size]).await.map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        full_body.extend_from_slice(&temp[..n]);
        if full_body.len() > MAX_HTTP_BODY_SIZE {
            return Err("HTTP body too large".to_string());
        }
    }

    Ok(HttpRequest {
        method,
        uri,
        headers,
        body: full_body,
    })
}

/// 内置 MCP 工具 Schema。权限关闭时从 tools/list 中裁剪掉命令类与文件类工具，
/// 避免客户端看到却调用失败。
fn get_all_mcp_tools(allowed: bool) -> serde_json::Value {
    let all = serde_json::json!({
        "tools": [
            {
                "name": "admt_get_devices",
                "description": "获取当前所有已通过 USB / WiFi 连接到 ADMT 玩机管家的 Android 设备列表及连接状态 (Device / Fastboot / Recovery)",
                "inputSchema": {
                    "type": "object",
                    "properties": {}
                }
            },
            {
                "name": "admt_get_device_info",
                "description": "获取指定 Android 设备的详细硬件指纹、型号、厂商、安卓系统版本、电量、内存及存储使用情况",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "serial": {
                            "type": "string",
                            "description": "设备的 ADB Serial 序列号，不传则默认选择首个已连接设备"
                        }
                    }
                }
            },
            {
                "name": "admt_execute_adb",
                "description": "在指定的 Android 设备上安全执行一条 ADB Shell 命令并返回标准输出结果",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "command": {
                            "type": "string",
                            "description": "需要执行的 ADB 指令（如 getprop ro.product.model, pm list packages 等）"
                        },
                        "serial": {
                            "type": "string",
                            "description": "目标设备序列号（可选）"
                        }
                    },
                    "required": ["command"]
                }
            },
            {
                "name": "admt_execute_fastboot",
                "description": "在 Fastboot 引导模式下执行 Fastboot 命令（如 getvar all, devices, reboot 等）",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "command": {
                            "type": "string",
                            "description": "需要执行的 Fastboot 命令参数（如 getvar all, devices 等）"
                        }
                    },
                    "required": ["command"]
                }
            },
            {
                "name": "admt_reboot_device",
                "description": "一键将设备重启至系统 (system)、恢复模式 (recovery)、引导加载器 (bootloader/fastboot) 或 9008 (edl)",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "target": {
                            "type": "string",
                            "description": "重启目标模式",
                            "enum": ["system", "recovery", "bootloader", "fastboot", "sideload", "edl", "poweroff"]
                        },
                        "serial": {
                            "type": "string",
                            "description": "设备序列号（可选）"
                        }
                    },
                    "required": ["target"]
                }
            },
            {
                "name": "admt_take_screenshot",
                "description": "对当前已连接设备的屏幕进行截屏并保存到本地临时目录，返回 Base64 编码图片与时间戳",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "serial": {
                            "type": "string",
                            "description": "设备序列号（可选）"
                        }
                    }
                }
            },
            {
                "name": "admt_list_packages",
                "description": "列出设备中安装的应用包名列表，可按第三方应用 (third_party)、系统应用 (system) 或已停用应用 (disabled) 过滤",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "filter": {
                            "type": "string",
                            "description": "过滤分类",
                            "enum": ["all", "third_party", "system", "disabled"]
                        },
                        "serial": {
                            "type": "string",
                            "description": "设备序列号（可选）"
                        }
                    }
                }
            },
            {
                "name": "admt_install_apk",
                "description": "向指定设备推送并静默安装本地 APK 安装包",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "filePath": {
                            "type": "string",
                            "description": "电脑本地 APK 文件的绝对路径"
                        },
                        "serial": {
                            "type": "string",
                            "description": "设备序列号（可选）"
                        }
                    },
                    "required": ["filePath"]
                }
            },
            {
                "name": "admt_execute_host_command",
                "description": "在宿主电脑（Windows/macOS/Linux）上安全执行一条 CMD 或 PowerShell 命令行指令并返回标准输出。适用于查询本机网络 IP (ipconfig, ping)、端口占用 (netstat)、系统环境变量等",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "command": {
                            "type": "string",
                            "description": "需要执行的命令行指令（如 ipconfig, ping -n 2 127.0.0.1 等）"
                        },
                        "shell": {
                            "type": "string",
                            "enum": ["powershell", "cmd"],
                            "description": "使用的终端 Shell 类型，Windows 平台默认为 powershell"
                        }
                    },
                    "required": ["command"]
                }
            },
            {
                "name": "admt_get_host_info",
                "description": "获取当前运行 ADMT 玩机管家的宿主电脑主机环境信息（包括本机局域网 IPv4 地址、主机名、操作系统平台与架构）",
                "inputSchema": {
                    "type": "object",
                    "properties": {}
                }
            },
            {
                "name": "yuanbao_web_search",
                "description": "调用腾讯云元宝搜索 (Tencent Yuanbao Search / SearchPro) 检索全网实时权威信源。针对 Android 玩机、救砖、ROM 下载、变砖排错、Fastboot/ADB 报错分析提供精准联网问答与溯源支持",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "query": {
                            "type": "string",
                            "description": "搜索关键词（例如：'Redmi K70 fastboot getvar all 报错'、'HyperOS 解锁 Bootloader 社区方案'）"
                        },
                        "freshness": {
                            "type": "string",
                            "description": "搜索时效性过滤范围",
                            "enum": ["noLimit", "oneDay", "oneWeek", "oneMonth", "oneYear"]
                        },
                        "apiKey": {
                            "type": "string",
                            "description": "可选的元宝搜索 API Key，不传则自动使用 ADMT 内部已配置的 Key"
                        }
                    },
                    "required": ["query"]
                }
            },
            {
                "name": "admt_list_device_dir",
                "description": "列出 Android 设备（通过 ADB 连接）指定目录下的文件与权限信息（ls -la）。受「允许 ADB / Fastboot / 本机命令执行」开关管控，关闭时返回 permission_denied",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "path": {
                            "type": "string",
                            "description": "设备上的目录路径，默认 /sdcard"
                        },
                        "serial": {
                            "type": "string",
                            "description": "设备序列号（可选）"
                        }
                    }
                }
            },
            {
                "name": "admt_read_device_file",
                "description": "读取 Android 设备上某个文本文件的 UTF-8 内容（上限默认 256KB，超出自动截断）。受「允许 ADB / Fastboot / 本机命令执行」开关管控",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "path": {
                            "type": "string",
                            "description": "设备上的文件绝对路径，如 /sdcard/Download/config.json"
                        },
                        "maxBytes": {
                            "type": "integer",
                            "description": "最多读取的字节数，默认 262144，硬上限 2097152"
                        },
                        "serial": {
                            "type": "string",
                            "description": "设备序列号（可选）"
                        }
                    },
                    "required": ["path"]
                }
            },
            {
                "name": "admt_write_device_file",
                "description": "将 UTF-8 文本内容写入 Android 设备上的指定文件（先落地到宿主临时文件再 adb push，避免 shell 转义破坏内容）。受「允许 ADB / Fastboot / 本机命令执行」开关管控",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "path": {
                            "type": "string",
                            "description": "设备上的目标文件绝对路径"
                        },
                        "content": {
                            "type": "string",
                            "description": "要写入的文本内容"
                        },
                        "serial": {
                            "type": "string",
                            "description": "设备序列号（可选）"
                        }
                    },
                    "required": ["path", "content"]
                }
            },
            {
                "name": "admt_pull_device_file",
                "description": "从 Android 设备拉取文件/目录到宿主电脑本地路径（adb pull）。受「允许 ADB / Fastboot / 本机命令执行」开关管控",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "remotePath": {
                            "type": "string",
                            "description": "设备上的源文件/目录路径"
                        },
                        "localPath": {
                            "type": "string",
                            "description": "宿主电脑本地目标路径"
                        },
                        "serial": {
                            "type": "string",
                            "description": "设备序列号（可选）"
                        }
                    },
                    "required": ["remotePath", "localPath"]
                }
            },
            {
                "name": "admt_push_file_to_device",
                "description": "将宿主电脑本地文件推送到 Android 设备指定路径（adb push）。受「允许 ADB / Fastboot / 本机命令执行」开关管控",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "localPath": {
                            "type": "string",
                            "description": "宿主电脑本地源文件路径"
                        },
                        "remotePath": {
                            "type": "string",
                            "description": "设备上的目标路径"
                        },
                        "serial": {
                            "type": "string",
                            "description": "设备序列号（可选）"
                        }
                    },
                    "required": ["localPath", "remotePath"]
                }
            },
            {
                "name": "admt_tap",
                "description": "在设备屏幕的归一化坐标 (0~1) 处点击一次。受指令执行开关管控",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "x": { "type": "number", "description": "横向归一化坐标 0~1" },
                        "y": { "type": "number", "description": "纵向归一化坐标 0~1" },
                        "serial": { "type": "string", "description": "设备序列号（可选）" }
                    },
                    "required": ["x", "y"]
                }
            },
            {
                "name": "admt_swipe",
                "description": "在设备屏幕上从起点滑动到终点，坐标为归一化 0~1。受指令执行开关管控",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "x": { "type": "number", "description": "起点横坐标 0~1" },
                        "y": { "type": "number", "description": "起点纵坐标 0~1" },
                        "endX": { "type": "number", "description": "终点横坐标 0~1" },
                        "endY": { "type": "number", "description": "终点纵坐标 0~1" },
                        "durationMs": { "type": "integer", "description": "滑动时长毫秒，默认 300" },
                        "serial": { "type": "string", "description": "设备序列号（可选）" }
                    },
                    "required": ["x", "y", "endX", "endY"]
                }
            },
            {
                "name": "admt_input_text",
                "description": "向当前聚焦输入框输入文本（adb shell input text，空格自动转义）。受指令执行开关管控",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "text": { "type": "string", "description": "要输入的文本" },
                        "serial": { "type": "string", "description": "设备序列号（可选）" }
                    },
                    "required": ["text"]
                }
            },
            {
                "name": "admt_get_logcat",
                "description": "抓取设备 logcat 最近若干行，用于故障排查。受指令执行开关管控",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "lines": { "type": "integer", "description": "抓取行数，默认 150，最多 2000" },
                        "filter": { "type": "string", "description": "logcat 过滤表达式，默认 *:E" },
                        "serial": { "type": "string", "description": "设备序列号（可选）" }
                    },
                    "required": []
                }
            },
            {
                "name": "admt_read_plugin_log_files",
                "description": "读取 ADMT 自身的插件日志文件（最近 N 行），用于排查应用故障",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "limit": { "type": "integer", "description": "读取行数，默认 300，最多 5000" }
                    },
                    "required": []
                }
            },
            {
                "name": "admt_get_device_metrics",
                "description": "读取设备实时指标：CPU、内存、温度、电池、网络、GPU 与占用最高的进程",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "serial": { "type": "string", "description": "设备序列号（可选）" }
                    },
                    "required": []
                }
            },
            {
                "name": "admt_uninstall_app",
                "description": "卸载设备上的应用（adb uninstall）。高危操作，需显式传 confirm=true",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "packageName": { "type": "string", "description": "包名" },
                        "keepData": { "type": "boolean", "description": "是否保留数据，默认 false" },
                        "confirm": { "type": "boolean", "description": "确认执行高危操作，必须为 true" },
                        "serial": { "type": "string", "description": "设备序列号（可选）" }
                    },
                    "required": ["packageName", "confirm"]
                }
            },
            {
                "name": "admt_clear_app_data",
                "description": "清除应用数据（pm clear）。高危操作，需显式传 confirm=true",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "packageName": { "type": "string", "description": "包名" },
                        "confirm": { "type": "boolean", "description": "确认执行高危操作，必须为 true" },
                        "serial": { "type": "string", "description": "设备序列号（可选）" }
                    },
                    "required": ["packageName", "confirm"]
                }
            },
            {
                "name": "admt_start_app",
                "description": "启动设备上的应用（am start）",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "packageName": { "type": "string", "description": "包名" },
                        "serial": { "type": "string", "description": "设备序列号（可选）" }
                    },
                    "required": ["packageName"]
                }
            },
            {
                "name": "admt_stop_app",
                "description": "强制停止设备上的应用（am force-stop）",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "packageName": { "type": "string", "description": "包名" },
                        "serial": { "type": "string", "description": "设备序列号（可选）" }
                    },
                    "required": ["packageName"]
                }
            },
            {
                "name": "admt_pair_wifi_device",
                "description": "启动无线配对流程：生成配对码并通过 mDNS 发现设备，返回 serviceName 与 pairingCode",
                "inputSchema": { "type": "object", "properties": {}, "required": [] }
            },
            {
                "name": "admt_discover_companion_devices",
                "description": "扫描局域网内已开启设备互联中心的安卓设备（UDP 广播 + TCP 兼容扫描）",
                "inputSchema": { "type": "object", "properties": {}, "required": [] }
            },
            {
                "name": "admt_list_rom_versions",
                "description": "按机型代号查询可用 ROM 版本列表（小米在线索引 + 内置静态库；新调用建议用 admt_search_roms）",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "deviceCode": { "type": "string", "description": "机型代号，如 miatoll" },
                        "token": { "type": "string", "description": "ROM 源可选访问令牌" }
                    },
                    "required": ["deviceCode"]
                }
            },
            {
                "name": "admt_download_rom",
                "description": "按机型代号、版本和包类型下载 ROM，返回本地路径与大小（新调用建议用 admt_search_roms + admt_download_rom_file）",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "deviceCode": { "type": "string", "description": "机型代号" },
                        "version": { "type": "string", "description": "ROM 版本号，可用 admt_list_rom_versions 查询" },
                        "fileType": { "type": "string", "description": "包类型，如 recovery / fastboot" },
                        "token": { "type": "string", "description": "ROM 源可选访问令牌" }
                    },
                    "required": ["deviceCode", "version", "fileType"]
                }
            },
            {
                "name": "admt_extract_rom_image",
                "description": "从本地 ROM 包（zip / payload.bin / 单 img）提取指定分区镜像，返回输出文件路径",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "romPath": { "type": "string", "description": "本地 ROM 包路径" },
                        "partition": { "type": "string", "description": "分区名，如 boot / vendor / system" },
                        "outDir": { "type": "string", "description": "输出目录" }
                    },
                    "required": ["romPath", "partition", "outDir"]
                }
            },
            {
                "name": "admt_flash_image",
                "description": "通过 fastboot 将指定镜像刷入设备分区。高危操作，需显式传 confirm=true",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "partition": { "type": "string", "description": "目标分区名" },
                        "imagePath": { "type": "string", "description": "本地镜像文件路径" },
                        "confirm": { "type": "boolean", "description": "确认执行高危操作，必须为 true" },
                        "serial": { "type": "string", "description": "设备序列号（可选）" }
                    },
                    "required": ["partition", "imagePath", "confirm"]
                }
            },
            {
                "name": "admt_flash_recovery_flow",
                "description": "多步刷机工作流：重启到 fastboot → 等待设备就绪 → 刷入 recovery → 重启回系统。高危操作，需 confirm=true",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "imagePath": { "type": "string", "description": "recovery 镜像本地路径" },
                        "confirm": { "type": "boolean", "description": "确认执行高危操作，必须为 true" },
                        "serial": { "type": "string", "description": "设备序列号（可选）" }
                    },
                    "required": ["imagePath", "confirm"]
                }
            },
            {
                "name": "admt_search_roms",
                "description": "按机型名称/代号/版本检索可用 ROM（小米/Redmi/POCO 走在线官方索引，OPPO/一加/realme/AOSP 等走内置静态库），返回名称、代号、版本、Android 版本、包类型、大小、直链与 md5",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "query": { "type": "string", "description": "机型名称/代号/版本关键词，如 Xiaomi 14、houji、OS1.0" },
                        "codename": { "type": "string", "description": "机型代号（精确/前缀/包含匹配），如 houji" },
                        "brand": { "type": "string", "enum": ["all", "xiaomi", "oppo", "oneplus", "realme", "aosp", "exotic"], "description": "品牌过滤，默认 all" },
                        "version": { "type": "string", "description": "版本号过滤（模糊匹配）" },
                        "method": { "type": "string", "enum": ["all", "Recovery", "Fastboot"], "description": "包类型过滤，默认 all" },
                        "limit": { "type": "integer", "description": "返回条数，默认 20，最大 100" }
                    },
                    "required": []
                }
            },
            {
                "name": "admt_download_rom_file",
                "description": "将 ROM 包直链流式下载到本地（默认下载目录下 ADMT-ROM），返回本地路径、文件名与字节数。受指令执行开关管控",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "url": { "type": "string", "description": "ROM 下载直链（http/https）" },
                        "fileName": { "type": "string", "description": "保存文件名（可选，默认从 URL 推断）" },
                        "saveDir": { "type": "string", "description": "保存目录（可选，默认 下载/ADMT-ROM）" }
                    },
                    "required": ["url"]
                }
            },
            {
                "name": "admt_extract_rom_image_from_url",
                "description": "从 ROM 下载直链按需提取指定分区镜像到本地，不下载完整固件包：支持小米线刷包 .tgz/.tar.gz（流式解压，找到目标镜像即停止，只下载到该镜像为止的前缀）、卡刷/OTA zip（按 Range 分片仅读取 payload.bin 中该分区的压缩块）、线刷 zip（直接取 images/分区.img）、payload.bin 直链与单分区镜像直链。返回 imagePath、format、downloadedBytes、size 与 note。受指令执行开关管控",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "url": { "type": "string", "description": "ROM 包或分区镜像直链（http/https）" },
                        "partition": { "type": "string", "description": "要提取的分区名，如 boot / init_boot / vendor_boot / recovery" },
                        "outDir": { "type": "string", "description": "输出目录（可选，默认下载目录下 ADMT-IMG）" }
                    },
                    "required": ["url", "partition"]
                }
            },
            {
                "name": "admt_get_root_patch_capabilities",
                "description": "查询本机 Root 镜像修补能力：Magisk / KernelSU / SukiSU Ultra / APatch 各自是否可用、所需文件与提示。受指令执行开关管控",
                "inputSchema": { "type": "object", "properties": {}, "required": [] }
            },
            {
                "name": "admt_ensure_root_patch_tool",
                "description": "自动安装 Root 修补工具（magiskboot / ksud / kptools），Windows 下自动下载，失败给出手动下载地址",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "tool": { "type": "string", "enum": ["magiskboot", "ksud", "kptools"], "description": "要安装的工具名" }
                    },
                    "required": ["tool"]
                }
            },
            {
                "name": "admt_root_preflight",
                "description": "Root 修补前置检查：设备连接、BL 解锁状态、AVB、防回滚、按真实分区表推荐分区（boot/init_boot，如无 init_boot 则推荐 boot）与风险阻断项",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "serial": { "type": "string", "description": "设备序列号（可选）" },
                        "partition": { "type": "string", "description": "拟修补分区，默认 auto（按设备真实分区表自动判断）；可选 boot / init_boot" }
                    },
                    "required": []
                }
            },
            {
                "name": "admt_root_check_image_version",
                "description": "校验待刷入的 boot/init_boot 镜像版本是否与设备当前系统一致，返回 match / mismatch / unknown；mismatch 时禁止继续刷入以免无法开机",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "serial": { "type": "string", "description": "设备序列号（可选）" },
                        "imagePath": { "type": "string", "description": "待校验的 boot/init_boot 镜像路径" }
                    },
                    "required": ["imagePath"]
                }
            },
            {
                "name": "admt_root_patch_boot_image",
                "description": "在本机电脑端修补 boot/init_boot 镜像（不刷入设备），生成 *_patched.img 并返回输出路径与校验哈希。Magisk 需传 patcherPath（Magisk APK 路径），KernelSU/SukiSU Ultra 需按需传 kmi，APatch 需传 superKey",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "imagePath": { "type": "string", "description": "原厂 boot/init_boot 镜像路径" },
                        "engine": { "type": "string", "enum": ["Magisk", "KernelSU", "SukiSU Ultra", "APatch"], "description": "修补引擎" },
                        "patcherPath": { "type": "string", "description": "Magisk APK 路径（Magisk 引擎必填）" },
                        "partition": { "type": "string", "description": "分区名，默认 boot" },
                        "kmi": { "type": "string", "description": "KernelSU 内核模块接口（KMI），如 android14-6.1" },
                        "superKey": { "type": "string", "description": "APatch SuperKey（可选）" }
                    },
                    "required": ["imagePath", "engine"]
                }
            },
            {
                "name": "admt_root_backup_image",
                "description": "把原厂镜像备份到 ADMT 数据目录的 root-backups 并写入 sha256 元数据，刷机失败可用于回滚",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "imagePath": { "type": "string", "description": "待备份的原厂镜像路径" },
                        "partition": { "type": "string", "description": "对应分区名，默认 boot" },
                        "serial": { "type": "string", "description": "设备序列号（可选）" }
                    },
                    "required": ["imagePath"]
                }
            },
            {
                "name": "admt_root_flash_patched_image",
                "description": "通过 fastboot 将修补后的镜像刷入设备分区（可选 --disable-verification 规避 AVB 校验）。高危操作，需 confirm=true",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "partition": { "type": "string", "description": "目标分区名，如 boot / init_boot" },
                        "imagePath": { "type": "string", "description": "修补后的镜像路径" },
                        "disableAvb": { "type": "boolean", "description": "是否先刷 vbmeta 禁用校验，默认 false" },
                        "vbmetaPath": { "type": "string", "description": "disableAvb 为 true 时必须提供的 vbmeta.img 路径" },
                        "serial": { "type": "string", "description": "设备序列号（可选）" },
                        "confirm": { "type": "boolean", "description": "确认执行高危操作，必须为 true" }
                    },
                    "required": ["partition", "imagePath", "confirm"]
                }
            },
            {
                "name": "admt_root_restore_backup",
                "description": "回滚：把 root_backup_image 备份的原镜像刷回指定分区。高危操作，需 confirm=true",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "backupPath": { "type": "string", "description": "备份镜像路径" },
                        "partition": { "type": "string", "description": "目标分区名" },
                        "serial": { "type": "string", "description": "设备序列号（可选）" },
                        "confirm": { "type": "boolean", "description": "确认执行高危操作，必须为 true" }
                    },
                    "required": ["backupPath", "partition", "confirm"]
                }
            },
            {
                "name": "admt_root_verify_root",
                "description": "检测设备 Root 是否生效：返回 rooted（su -c id 是否 uid=0）、suInstalled、authorizationPending（已刷入但等待手机授权）、engine 与 hint",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "serial": { "type": "string", "description": "设备序列号（可选）" }
                    },
                    "required": []
                }
            },
            {
                "name": "admt_parse_flash_package",
                "description": "识别完整线刷包类型（小米 tar/tgz、zip、OPPO .ofp、一加 .ops）并列出包内条目，只读",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "packagePath": { "type": "string", "description": "线刷包本地路径" }
                    },
                    "required": ["packagePath"]
                }
            },
            {
                "name": "admt_extract_flash_package",
                "description": "把线刷包解包到指定目录，返回文件列表、flash_all 脚本路径与镜像列表；.ofp/.ops 需先解密",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "packagePath": { "type": "string", "description": "线刷包本地路径" },
                        "outDir": { "type": "string", "description": "解包输出目录" }
                    },
                    "required": ["packagePath", "outDir"]
                }
            },
            {
                "name": "admt_parse_flash_script",
                "description": "解析小米 flash_all*.bat 官方刷写脚本，返回按顺序的分区刷写步骤（只解析，不执行）",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "scriptPath": { "type": "string", "description": "flash_all*.bat 脚本路径" }
                    },
                    "required": ["scriptPath"]
                }
            },
            {
                "name": "admt_read_flash_script",
                "description": "读取小米 flash_all*.bat/.sh 刷机脚本内容，并解析当前 ARB 等级、原始备份 ARB、目标机型与是否已被改写（只读）",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "scriptPath": { "type": "string", "description": "刷机脚本本地路径（.bat/.cmd/.sh/.txt）" }
                    },
                    "required": ["scriptPath"]
                }
            },
            {
                "name": "admt_write_flash_script",
                "description": "保存编辑后的刷机脚本内容（首次修改自动备份 .admt.bak）。会修改主机上的刷机脚本，高危操作，需 confirm=true",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "scriptPath": { "type": "string", "description": "刷机脚本本地路径（.bat/.cmd/.sh/.txt）" },
                        "content": { "type": "string", "description": "完整的脚本新内容" },
                        "confirm": { "type": "boolean", "description": "确认执行高危操作，必须为 true" }
                    },
                    "required": ["scriptPath", "content", "confirm"]
                }
            },
            {
                "name": "admt_patch_flash_script_arb",
                "description": "小米降级防回滚改写：把脚本 CURRENT_ANTI_VER 提升为设备 ARB 等级，或注释防回滚拦截块，原脚本自动备份 .admt.bak。高危操作，需 confirm=true",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "scriptPath": { "type": "string", "description": "刷机脚本本地路径" },
                        "targetAnti": { "type": "string", "description": "目标 ARB 等级（设备当前 anti 值，如 2）" },
                        "confirm": { "type": "boolean", "description": "确认执行高危操作，必须为 true" }
                    },
                    "required": ["scriptPath", "targetAnti", "confirm"]
                }
            },
            {
                "name": "admt_patch_flash_package_arb",
                "description": "批量改写线刷包目录内全部 flash_all*.bat/.sh 的防回滚检查为指定 ARB 等级，原脚本自动备份。高危操作，需 confirm=true",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "scriptDir": { "type": "string", "description": "线刷包解包目录" },
                        "targetAnti": { "type": "string", "description": "目标 ARB 等级（设备当前 anti 值，如 2）" },
                        "confirm": { "type": "boolean", "description": "确认执行高危操作，必须为 true" }
                    },
                    "required": ["scriptDir", "targetAnti", "confirm"]
                }
            },
            {
                "name": "admt_get_device_anti_rollback",
                "description": "读取 Fastboot 模式下设备的防回滚 ARB 等级（fastboot getvar anti）",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "serial": { "type": "string", "description": "设备序列号（可选）" }
                    },
                    "required": []
                }
            },
            {
                "name": "admt_execute_quick_command",
                "description": "按 ID 或标签执行用户在 ADMT 中配置的快捷命令。高危操作，需 confirm=true",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "id": { "type": "string", "description": "快捷命令 ID 或完整命令文本" },
                        "confirm": { "type": "boolean", "description": "确认执行高危操作，必须为 true" },
                        "serial": { "type": "string", "description": "设备序列号（可选）" }
                    },
                    "required": ["id", "confirm"]
                }
            },
            {
                "name": "admt_browser_open",
                "description": "启动或唤起本机受控 Chrome / Edge（Chrome CDP MCP），并在新标签页或当前标签页打开 URL。返回 port、title、url 与 tabs。受指令执行开关管控",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "url": { "type": "string", "description": "要打开的 http/https 链接（可选，省略则打开空白标签页）" },
                        "newTab": { "type": "boolean", "description": "是否新建标签页，默认传入 url 时为 true" },
                        "timeoutMs": { "type": "number", "description": "等待页面加载的最长时间（毫秒，可选）" }
                    },
                    "required": []
                }
            },
            {
                "name": "admt_browser_tabs",
                "description": "列出受控 Chrome 当前打开的标签页（id、title、url、active）；未启动时返回 running=false",
                "inputSchema": { "type": "object", "properties": {}, "required": [] }
            },
            {
                "name": "admt_browser_navigate",
                "description": "在受控 Chrome 当前标签页（或指定 tabId）跳转到 URL，并等待加载完成返回标题与地址",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "url": { "type": "string", "description": "目标链接 http/https" },
                        "tabId": { "type": "string", "description": "目标标签页 ID（可选，默认当前激活标签页）" },
                        "timeoutMs": { "type": "number", "description": "等待加载超时（毫秒，可选）" }
                    },
                    "required": ["url"]
                }
            },
            {
                "name": "admt_browser_snapshot",
                "description": "读取当前网页标题、URL、正文文本与可交互元素列表；每个元素带 ref 编号，供 admt_browser_click / admt_browser_type 使用",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "tabId": { "type": "string", "description": "目标标签页 ID（可选）" }
                    },
                    "required": []
                }
            },
            {
                "name": "admt_browser_click",
                "description": "在受控 Chrome 中点击元素：优先传 snapshot 返回的 ref，也支持 selector 或可见文本 text。点击后返回当前标题与地址",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "ref": { "type": "string", "description": "admt_browser_snapshot 返回的元素 ref 编号" },
                        "selector": { "type": "string", "description": "CSS 选择器（与 ref 二选一）" },
                        "text": { "type": "string", "description": "可交互元素包含的文本（与 ref/selector 三选一）" },
                        "tabId": { "type": "string", "description": "目标标签页 ID（可选）" }
                    },
                    "required": []
                }
            },
            {
                "name": "admt_browser_type",
                "description": "在受控 Chrome 的输入框 / 文本域 / 可编辑元素中输入文本：用 ref 或 selector 定位，clear 默认清空原内容，enter=true 会按回车提交",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "ref": { "type": "string", "description": "admt_browser_snapshot 返回的元素 ref 编号" },
                        "selector": { "type": "string", "description": "CSS 选择器（与 ref 二选一）" },
                        "text": { "type": "string", "description": "要输入的文本" },
                        "clear": { "type": "boolean", "description": "是否先清空原有内容，默认 true" },
                        "enter": { "type": "boolean", "description": "输入后是否按回车提交，默认 false" },
                        "tabId": { "type": "string", "description": "目标标签页 ID（可选）" }
                    },
                    "required": ["text"]
                }
            },
            {
                "name": "admt_browser_eval",
                "description": "在受控 Chrome 当前网页执行 JavaScript 表达式并返回结果（支持 await Promise）",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "expression": { "type": "string", "description": "要执行的 JS 表达式" },
                        "awaitPromise": { "type": "boolean", "description": "是否等待 Promise 完成，默认 true" },
                        "tabId": { "type": "string", "description": "目标标签页 ID（可选）" }
                    },
                    "required": ["expression"]
                }
            },
            {
                "name": "admt_browser_wait",
                "description": "等待指定毫秒 ms，或等待 CSS selector / 页面文本 text 出现，直到 timeoutMs 超时",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "ms": { "type": "number", "description": "固定等待毫秒数" },
                        "selector": { "type": "string", "description": "等待出现的 CSS 选择器" },
                        "text": { "type": "string", "description": "等待出现的页面文本" },
                        "timeoutMs": { "type": "number", "description": "等待超时毫秒，默认 10000" },
                        "tabId": { "type": "string", "description": "目标标签页 ID（可选）" }
                    },
                    "required": []
                }
            },
            {
                "name": "admt_browser_screenshot",
                "description": "对受控 Chrome 当前页面截图并保存为本地 PNG（下载目录/ADMT-IMG），返回本地文件路径与字节数",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "fullPage": { "type": "boolean", "description": "是否截取整页，默认 false（仅可视区域）" },
                        "tabId": { "type": "string", "description": "目标标签页 ID（可选）" }
                    },
                    "required": []
                }
            },
            {
                "name": "admt_browser_close",
                "description": "关闭 ADMT 启动的受控 Chrome 浏览器并释放调试端口",
                "inputSchema": { "type": "object", "properties": {}, "required": [] }
            }
        ]
    });

    if allowed {
        return all;
    }
    let restricted = [
        "admt_execute_adb", "admt_execute_fastboot", "admt_reboot_device", "admt_install_apk",
        "admt_execute_host_command", "admt_list_device_dir", "admt_read_device_file",
        "admt_write_device_file", "admt_pull_device_file", "admt_push_file_to_device",
        "admt_tap", "admt_swipe", "admt_input_text", "admt_get_logcat",
        "admt_uninstall_app", "admt_clear_app_data", "admt_start_app", "admt_stop_app",
        "admt_pair_wifi_device", "admt_execute_quick_command", "admt_flash_recovery_flow",
        "admt_download_rom", "admt_extract_rom_image", "admt_flash_image",
        "admt_download_rom_file", "admt_extract_rom_image_from_url",
        "admt_get_root_patch_capabilities", "admt_ensure_root_patch_tool",
        "admt_root_preflight", "admt_root_check_image_version", "admt_root_patch_boot_image", "admt_root_backup_image",
        "admt_root_flash_patched_image", "admt_root_restore_backup", "admt_root_verify_root",
        "admt_parse_flash_package", "admt_extract_flash_package", "admt_parse_flash_script",
        "admt_read_flash_script", "admt_write_flash_script", "admt_patch_flash_script_arb",
        "admt_patch_flash_package_arb", "admt_get_device_anti_rollback",
    ];
    let mut filtered = all;
    if let Some(arr) = filtered.get_mut("tools").and_then(|v| v.as_array_mut()) {
        arr.retain(|t| {
            t.get("name")
                .and_then(|n| n.as_str())
                .map(|n| !restricted.contains(&n))
                .unwrap_or(true)
        });
    }
    filtered
}

/// 解析或自动匹配首个可用的设备 Serial
async fn resolve_serial(explicit_serial: Option<&str>) -> Result<String, String> {    if let Some(s) = explicit_serial {
        let trimmed = s.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }

    let devs = crate::commands::device::scan_devices().await.map_err(|e| e.to_string())?;
    devs.into_iter()
        .next()
        .map(|d| d.serial)
        .ok_or_else(|| "未检测到已连接的 Android 设备，请连接手机并开启 USB 调试".to_string())
}

/// 指令执行权限检查：被用户禁用时拒绝设备级与宿主级命令类工具。
/// 注意：该开关必须在每次调用时读取 AtomicBool，不能只在服务启动时读取，
/// 否则用户在设置里关闭后，已运行的 MCP 服务仍可执行命令。
fn ensure_device_commands_allowed() -> Result<(), String> {
    if SERVER_STATE.device_commands_allowed.load(Ordering::SeqCst) {
        Ok(())
    } else {
        Err("[permission_denied] 指令执行已被用户在 ADMT 设置中禁用（允许 ADB / Fastboot / 本机命令执行 = 关）".to_string())
    }
}

/// 设备文件读写工具纳入「允许 ADB / Fastboot / 本机命令执行」同一开关。
/// 命中禁用时返回带 `[permission_denied]` 标记的结构化错误，调用方（AI 客户端）
/// 可据此区分「被权限网关拒绝」与「命令本身执行失败」，而非静默放行。
fn ensure_file_ops_allowed() -> Result<(), String> {
    if SERVER_STATE.device_commands_allowed.load(Ordering::SeqCst) {
        Ok(())
    } else {
        Err("[permission_denied] 设备文件读写已被用户在 ADMT「AI 资源与 MCP」设置中禁用（允许 ADB / Fastboot / 本机命令执行 = 关）".to_string())
    }
}

/// 高危工具必须显式确认。返回带 [confirm_required] 标记的结构化错误，
/// 便于 AI 客户端识别并二次询问用户，而不是静默执行。
const HIGH_RISK_TOOLS: [&str; 11] = [
    "admt_execute_host_command",
    "admt_uninstall_app",
    "admt_clear_app_data",
    "admt_flash_image",
    "admt_flash_recovery_flow",
    "admt_execute_quick_command",
    "admt_root_flash_patched_image",
    "admt_root_restore_backup",
    "admt_write_flash_script",
    "admt_patch_flash_script_arb",
    "admt_patch_flash_package_arb",
];

fn ensure_dangerous_confirmed(name: &str, args: &serde_json::Value) -> Result<(), String> {
    if HIGH_RISK_TOOLS.contains(&name)
        && args.get("confirm").and_then(|v| v.as_bool()) != Some(true)
    {
        return Err(format!(
            "[confirm_required] 工具 {name} 属于高危操作，必须在参数中显式传 confirm=true 才能执行"
        ));
    }
    Ok(())
}

/// 执行 MCP 工具的核心分发器。带进入 / 成功 / 失败三段审计日志。
/// 日志只记录工具名、参数键与结果字节数，不记录命令内容与文件内容。
/// 将 AI 传入的命令整理成 adb 参数：
/// - `shell ...`：保留 shell 关键字，后续整段命令作为单个参数交给设备端 sh；
/// - 常见 adb 子命令（install / push / reboot 等）：直接透传；
/// - 其余（`uname -r; getprop ...` 等设备 shell 命令）：自动包装为 `adb shell "<command>"`。
fn build_adb_execute_args(command: &str, serial: Option<&str>) -> Vec<String> {
    let mut args: Vec<String> = Vec::new();
    if let Some(s) = serial {
        if !s.is_empty() {
            args.push("-s".to_string());
            args.push(s.to_string());
        }
    }
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return args;
    }
    let first = trimmed.split_whitespace().next().unwrap_or("");
    const ADB_DIRECT_COMMANDS: [&str; 24] = [
        "install", "install-multiple", "uninstall", "push", "pull", "devices", "reboot",
        "root", "unroot", "remount", "forward", "reverse", "backup", "restore", "bugreport",
        "get-state", "wait-for-device", "connect", "disconnect", "pair", "tcpip", "emu",
        "version", "keygen",
    ];
    if first == "shell" {
        args.push("shell".to_string());
        let rest = trimmed.strip_prefix("shell").unwrap_or("").trim();
        if !rest.is_empty() {
            args.push(rest.to_string());
        }
    } else if ADB_DIRECT_COMMANDS.contains(&first) {
        args.extend(trimmed.split_whitespace().map(|part| part.to_string()));
    } else {
        args.push("shell".to_string());
        args.push(trimmed.to_string());
    }
    args
}

async fn dispatch_tool_call(
    name: &str,
    args: &serde_json::Value,
    app: Option<&AppHandle>,
    window: Option<&WebviewWindow>,
) -> Result<String, String> {
    let arg_keys = args
        .as_object()
        .map(|o| o.keys().cloned().collect::<Vec<_>>().join(","))
        .unwrap_or_default();
    log::info!("[mcp] 工具调用进入 tool={name} args=[{arg_keys}]");
    let result = dispatch_tool_call_inner(name, args, app, window).await;
    match &result {
        Ok(output) => log::info!("[mcp] 工具调用成功 tool={name} bytes={}", output.len()),
        Err(err) => log::error!("[mcp] 工具调用失败 tool={name} error={err}"),
    }
    result
}

async fn dispatch_tool_call_inner(
    name: &str,
    args: &serde_json::Value,
    app: Option<&AppHandle>,
    window: Option<&WebviewWindow>,
) -> Result<String, String> {
    ensure_dangerous_confirmed(name, args)?;
    match name {
        "admt_get_devices" => {
            let devs = crate::commands::device::scan_devices().await.map_err(|e| e.to_string())?;
            if devs.is_empty() {
                return Ok("当前未检测到任何已连接的 Android 设备。请将设备通过 USB 或无线连接，并确保开启 USB 调试。".to_string());
            }
            let list: Vec<serde_json::Value> = devs.into_iter().map(|d| {
                serde_json::json!({
                    "serial": d.serial,
                    "mode": format!("{:?}", d.mode),
                    "connected": true
                })
            }).collect();
            let json_res = serde_json::json!({
                "devicesCount": list.len(),
                "devices": list
            });
            Ok(serde_json::to_string_pretty(&json_res).unwrap_or_default())
        }

        "admt_get_device_info" => {
            let target_serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            match crate::adb::device::device_info::get_device_properties_batch(&target_serial).await {
                Ok(props) => {
                    let info = serde_json::json!({
                        "serial": target_serial,
                        "brand": props.brand,
                        "model": props.model,
                        "productName": props.product_name,
                        "marketName": props.market_name,
                        "androidVersion": props.android_version,
                        "sdkVersion": props.sdk_version,
                        "cpuAbi": props.cpu_abi,
                        "batteryLevel": props.battery_level,
                        "screenResolution": props.screen_resolution,
                        "totalMemory": props.total_memory,
                        "availableStorage": props.available_storage
                    });
                    Ok(serde_json::to_string_pretty(&info).unwrap_or_default())
                }
                Err(_) => {
                    let res = crate::utils::execute_adb_command(&["-s", &target_serial, "shell", "getprop"], Some(10))
                        .await
                        .map_err(|e| format!("获取设备参数失败: {}", e))?;
                    Ok(res.output)
                }
            }
        }

        "admt_execute_adb" => {
            ensure_device_commands_allowed()?;
            let command = args.get("command").and_then(|v| v.as_str()).ok_or_else(|| "缺少 command 参数".to_string())?;
            let lower = command.to_lowercase();
            if lower.contains("rm -rf /") || lower.contains("mkfs") || lower.contains("dd if=/dev/zero") {
                return Err("安全拦截：该指令包含破坏性清空风险，已被 ADMT 安全网关拒绝执行".to_string());
            }

            if command.trim().is_empty() {
                return Err("命令内容为空".to_string());
            }

            let serial = args.get("serial").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty());
            let cmd_args = build_adb_execute_args(command, serial);
            let cmd_arg_refs: Vec<&str> = cmd_args.iter().map(|s| s.as_str()).collect();

            let res = crate::utils::execute_adb_command(&cmd_arg_refs, Some(30))
                .await
                .map_err(|e| format!("执行 ADB 异常: {}", e))?;

            if res.success {
                if res.output.trim().is_empty() {
                    Ok("命令执行成功，无标准输出返回。".to_string())
                } else {
                    Ok(res.output)
                }
            } else {
                Err(res.error.unwrap_or(res.output))
            }
        }

        "admt_execute_fastboot" => {
            ensure_device_commands_allowed()?;
            let command = args.get("command").and_then(|v| v.as_str()).ok_or_else(|| "缺少 command 参数".to_string())?;
            let parts: Vec<&str> = command.split_whitespace().collect();
            if parts.is_empty() {
                return Err("Fastboot 命令内容为空".to_string());
            }

            let res = crate::utils::execute_fastboot_command(&parts, Some(30))
                .await
                .map_err(|e| format!("执行 Fastboot 异常: {}", e))?;

            if res.success {
                let out = if res.output.trim().is_empty() {
                    res.error.unwrap_or_else(|| "Fastboot 命令执行完成".to_string())
                } else {
                    res.output
                };
                Ok(out)
            } else {
                Err(res.error.unwrap_or(res.output))
            }
        }

        "admt_reboot_device" => {
            ensure_device_commands_allowed()?;
            let target = args.get("target").and_then(|v| v.as_str()).unwrap_or("system");
            let target_serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;

            let res = crate::adb::device::device_reboot::reboot_device(target_serial.clone(), target.to_string())
                .await
                .map_err(|e| format!("重启设备指令失败: {}", e))?;

            if res.success {
                Ok(format!("设备 [{}] 已成功发送重启至 {} 模式指令", target_serial, target))
            } else {
                Err(res.error.unwrap_or(res.output))
            }
        }

        "admt_take_screenshot" => {
            let target_serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let base64_img = crate::adb::scrcpy::key_mapping::capture_device_screen(target_serial.clone())
                .await
                .map_err(|e| format!("截屏失败: {}", e))?;

            let res = serde_json::json!({
                "message": format!("已成功截取设备 [{}] 实时屏幕", target_serial),
                "imageBase64": base64_img,
                "timestamp": chrono::Utc::now().to_rfc3339()
            });
            Ok(serde_json::to_string(&res).unwrap_or_default())
        }

        "admt_list_packages" => {
            let filter = args.get("filter").and_then(|v| v.as_str()).unwrap_or("all");
            let target_serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;

            let mut pm_args = vec!["-s", &target_serial, "shell", "pm", "list", "packages"];
            match filter {
                "third_party" => pm_args.push("-3"),
                "system" => pm_args.push("-s"),
                "disabled" => pm_args.push("-d"),
                _ => {}
            }

            let res = crate::utils::execute_adb_command(&pm_args, Some(20))
                .await
                .map_err(|e| format!("获取应用列表失败: {}", e))?;

            let packages: Vec<String> = res.output
                .lines()
                .map(|l| l.trim().trim_start_matches("package:").to_string())
                .filter(|p| !p.is_empty())
                .collect();

            let sample = if packages.len() > 60 { &packages[..60] } else { &packages[..] };
            let json_res = serde_json::json!({
                "total": packages.len(),
                "filter": filter,
                "samplePackages": sample,
                "hasMore": packages.len() > 60
            });
            Ok(serde_json::to_string_pretty(&json_res).unwrap_or_default())
        }

        "admt_install_apk" => {
            ensure_device_commands_allowed()?;
            let file_path = args.get("filePath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 filePath 参数".to_string())?;
            let target_serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;

            let res = crate::adb::app::app_management::install_apk(target_serial.clone(), file_path.to_string(), true)
                .await
                .map_err(|e| format!("安装 APK 异常: {}", e))?;

            if res.success {
                Ok(format!("APK [{}] 已成功安装到设备 [{}]", file_path, target_serial))
            } else {
                Err(res.error.unwrap_or(res.output))
            }
        }

        "admt_execute_host_command" => {
            // 宿主命令比 ADB 更危险，必须同样受「允许指令执行」开关约束
            ensure_device_commands_allowed()?;
            let command = args.get("command").and_then(|v| v.as_str()).ok_or_else(|| "缺少 command 参数".to_string())?;
            let shell = args.get("shell").and_then(|v| v.as_str()).map(|s| s.to_string());

            // MCP 工具为无界面的自动化调用，不允许弹出交互式终端窗口
            let res = crate::commands::system::execute_host_command(command.to_string(), shell, None)
                .await
                .map_err(|e| format!("执行宿主命令失败: {}", e))?;

            let out = if !res.output.trim().is_empty() {
                res.output
            } else if let Some(err) = res.error {
                err
            } else {
                "命令执行完成，无输出返回".to_string()
            };
            Ok(out)
        }

        "admt_get_host_info" => {
            let info = crate::commands::system::get_host_network_info()
                .await
                .map_err(|e| format!("获取宿主信息失败: {}", e))?;
            Ok(serde_json::to_string_pretty(&info).unwrap_or_default())
        }

        "yuanbao_web_search" => {
            let query = args.get("query").and_then(|v| v.as_str()).ok_or_else(|| "缺少 query 搜索关键词参数".to_string())?;
            let freshness = args.get("freshness").and_then(|v| v.as_str()).unwrap_or("noLimit");

            let mut api_key = args.get("apiKey").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            if api_key.is_empty() {
                if let Ok(env_key) = std::env::var("YUANBAO_API_KEY") {
                    api_key = env_key.trim().to_string();
                } else if let Ok(env_key) = std::env::var("WSA_API_KEY") {
                    api_key = env_key.trim().to_string();
                }
            }
            if api_key.is_empty() {
                // 尝试从本地配置文件读取：优先 Tauri app_data_dir，兼容旧 config_dir 路径
                let mut candidates: Vec<std::path::PathBuf> = Vec::new();
                if let Some(app_h) = app {
                    if let Ok(dir) = app_h.path().app_data_dir() {
                        candidates.push(dir.join("config").join("app_config.json"));
                    }
                }
                if let Some(mut p) = dirs::config_dir() {
                    p.push("com.admt.app");
                    p.push("config");
                    p.push("app_config.json");
                    candidates.push(p);
                }
                for p in candidates {
                    if api_key.is_empty() && p.exists() {
                        if let Ok(content) = std::fs::read_to_string(&p) {
                            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&content) {
                                if let Some(key) = val.pointer("/userConfig/ai/yuanbaoSearch/apiKey").and_then(|k| k.as_str()) {
                                    api_key = key.trim().to_string();
                                }
                            }
                        }
                    }
                }
            }

            if api_key.is_empty() {
                return Err("未配置腾讯云元宝搜索 API Key，请在 ADMT「AI 资源与 MCP」面板中配置元宝 API Key，或在工具参数中传入 apiKey".to_string());
            }

            let search_res = crate::commands::ai::yuanbao_search(
                query.to_string(),
                api_key,
                Some(10),
                Some(0),
                Some(freshness.to_string()),
            ).await.map_err(|e| format!("元宝搜索失败: {}", e))?;

            if !search_res.success {
                return Err(search_res.error.unwrap_or_else(|| "元宝搜索未返回有效结果".to_string()));
            }

            let formatted = serde_json::json!({
                "query": query,
                "hitsCount": search_res.pages.len(),
                "sources": search_res.pages.into_iter().enumerate().map(|(idx, p)| {
                    serde_json::json!({
                        "index": idx + 1,
                        "title": p.title,
                        "snippet": p.passage,
                        "url": p.url,
                        "date": p.date,
                        "site": p.site
                    })
                }).collect::<Vec<_>>()
            });
            Ok(serde_json::to_string_pretty(&formatted).unwrap_or_default())
        }

        "admt_list_device_dir" => {
            ensure_file_ops_allowed()?;
            let target_serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let path = args.get("path").and_then(|v| v.as_str()).unwrap_or("/sdcard");
            let res = crate::utils::execute_adb_command(&["-s", &target_serial, "shell", "ls", "-la", path], Some(20))
                .await
                .map_err(|e| format!("列目录失败: {}", e))?;
            if res.success {
                if res.output.trim().is_empty() {
                    Ok(format!("目录 [{}] 为空或不存在", path))
                } else {
                    Ok(res.output)
                }
            } else {
                Err(res.error.unwrap_or(res.output))
            }
        }

        "admt_read_device_file" => {
            ensure_file_ops_allowed()?;
            let target_serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let path = args.get("path").and_then(|v| v.as_str()).ok_or_else(|| "缺少 path 参数".to_string())?;
            let max_bytes = args
                .get("maxBytes")
                .and_then(|v| v.as_u64())
                .unwrap_or(256 * 1024)
                .min(2 * 1024 * 1024) as usize;
            let res = crate::utils::execute_adb_command(&["-s", &target_serial, "exec-out", "cat", path], Some(20))
                .await
                .map_err(|e| format!("读取设备文件失败: {}", e))?;
            if !res.success {
                return Err(res.error.unwrap_or(res.output));
            }
            let mut text = res.output;
            if text.len() > max_bytes {
                text.truncate(max_bytes);
                text.push_str("\n...[内容过大已截断]");
            }
            Ok(text)
        }

        "admt_write_device_file" => {
            ensure_file_ops_allowed()?;
            let target_serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let path = args.get("path").and_then(|v| v.as_str()).ok_or_else(|| "缺少 path 参数".to_string())?;
            let content = args.get("content").and_then(|v| v.as_str()).ok_or_else(|| "缺少 content 参数".to_string())?;
            // 先落地宿主临时文件再 push，避免把内容塞进 shell 命令带来的转义/截断问题
            let tmp = std::env::temp_dir()
                .join(format!("admt_mcp_write_{}.tmp", chrono::Utc::now().timestamp_millis()));
            std::fs::write(&tmp, content.as_bytes()).map_err(|e| format!("写入临时文件失败: {}", e))?;
            let tmp_str = tmp.to_string_lossy().to_string();
            let res = crate::utils::execute_adb_command(&["-s", &target_serial, "push", &tmp_str, path], Some(30))
                .await
                .map_err(|e| format!("写入设备文件失败: {}", e));
            // 清理的是本函数刚创建的临时产物，非用户数据
            let _ = std::fs::remove_file(&tmp);
            let res = res?;
            if res.success {
                Ok(format!("已写入设备文件 [{}]，{} 字节", path, content.len()))
            } else {
                Err(res.error.unwrap_or(res.output))
            }
        }

        "admt_pull_device_file" => {
            ensure_file_ops_allowed()?;
            let target_serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let remote = args.get("remotePath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 remotePath 参数".to_string())?;
            let requested_local = args.get("localPath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 localPath 参数".to_string())?;
            let local_path = crate::conversation_workspace::resolve_artifact_path(requested_local, "pulled_file").await;
            let local = local_path.to_string_lossy().into_owned();
            if let Some(parent) = local_path.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            let res = crate::utils::execute_adb_command(&["-s", &target_serial, "pull", remote, &local], Some(120))
                .await
                .map_err(|e| format!("拉取文件失败: {}", e))?;
            if res.success {
                Ok(format!("已拉取 [{}] -> [{}]", remote, local))
            } else {
                Err(res.error.unwrap_or(res.output))
            }
        }

        "admt_push_file_to_device" => {
            ensure_file_ops_allowed()?;
            let target_serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let local = args.get("localPath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 localPath 参数".to_string())?;
            let remote = args.get("remotePath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 remotePath 参数".to_string())?;
            let res = crate::utils::execute_adb_command(&["-s", &target_serial, "push", local, remote], Some(120))
                .await
                .map_err(|e| format!("推送文件失败: {}", e))?;
            if res.success {
                Ok(format!("已推送 [{}] -> 设备 [{}]", local, remote))
            } else {
                Err(res.error.unwrap_or(res.output))
            }
        }

        // ---------- P1：屏幕交互 ----------
        "admt_tap" => {
            ensure_device_commands_allowed()?;
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let x = args.get("x").and_then(|v| v.as_f64()).ok_or_else(|| "缺少 x 坐标".to_string())? as f32;
            let y = args.get("y").and_then(|v| v.as_f64()).ok_or_else(|| "缺少 y 坐标".to_string())? as f32;
            let ok = crate::adb::scrcpy::key_mapping::simulate_key_mapping_touch(
                serial, "tap".to_string(), x, y, None, None, None, None,
            ).await.map_err(|e| format!("点击失败: {e}"))?;
            Ok(if ok { "已点击屏幕指定位置".to_string() } else { "点击未生效（设备可能未开启 USB 调试）".to_string() })
        }

        "admt_swipe" => {
            ensure_device_commands_allowed()?;
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let num = |k: &str| args.get(k).and_then(|v| v.as_f64()).map(|v| v as f32);
            let x = num("x").ok_or_else(|| "缺少 x 坐标".to_string())?;
            let y = num("y").ok_or_else(|| "缺少 y 坐标".to_string())?;
            let end_x = num("endX").ok_or_else(|| "缺少 endX 坐标".to_string())?;
            let end_y = num("endY").ok_or_else(|| "缺少 endY 坐标".to_string())?;
            let duration = args.get("durationMs").and_then(|v| v.as_u64()).unwrap_or(300) as u32;
            let ok = crate::adb::scrcpy::key_mapping::simulate_key_mapping_touch(
                serial, "swipe".to_string(), x, y, Some(end_x), Some(end_y), Some(duration), None,
            ).await.map_err(|e| format!("滑动失败: {e}"))?;
            Ok(if ok { "已完成屏幕滑动".to_string() } else { "滑动未生效（设备可能未开启 USB 调试）".to_string() })
        }

        "admt_input_text" => {
            ensure_device_commands_allowed()?;
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let text = args.get("text").and_then(|v| v.as_str()).ok_or_else(|| "缺少 text 参数".to_string())?;
            let escaped = text.replace('\\', "\\\\").replace(' ', "%s").replace('&', "\\&").replace('\'', "\\'");
            let res = crate::utils::execute_adb_command(
                &["-s", &serial, "shell", "input", "text", &escaped], Some(20),
            ).await.map_err(|e| format!("输入文本失败: {e}"))?;
            if res.success { Ok(format!("已输入文本：{text}")) } else { Err(res.error.unwrap_or(res.output)) }
        }

        // ---------- P1：诊断 ----------
        "admt_get_logcat" => {
            ensure_device_commands_allowed()?;
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let lines = args.get("lines").and_then(|v| v.as_u64()).unwrap_or(150).min(2000);
            let filter = args.get("filter").and_then(|v| v.as_str()).unwrap_or("*:E");
            let lines_str = lines.to_string();
            let res = crate::utils::execute_adb_command(
                &["-s", &serial, "logcat", "-d", "-t", &lines_str, "-v", "threadtime", filter], Some(30),
            ).await.map_err(|e| format!("抓取 logcat 失败: {e}"))?;
            if res.success { Ok(res.output) } else { Err(res.error.unwrap_or(res.output)) }
        }

        "admt_read_plugin_log_files" => {
            let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(300) as usize;
            let app_handle = app.cloned().ok_or_else(|| "缺少应用句柄，无法读取日志目录".to_string())?;
            let history = crate::core::log::read_plugin_log_files(app_handle, Some(limit))
                .map_err(|e| format!("读取插件日志失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&history).unwrap_or_default())
        }

        "admt_get_device_metrics" => {
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let data = crate::commands::system::get_device_realtime_monitor_data(serial)
                .await.map_err(|e| format!("读取设备指标失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&data).unwrap_or_default())
        }

        // ---------- P1：应用管理 ----------
        "admt_uninstall_app" => {
            ensure_device_commands_allowed()?;
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let pkg = args.get("packageName").and_then(|v| v.as_str()).ok_or_else(|| "缺少 packageName".to_string())?;
            let keep_data = args.get("keepData").and_then(|v| v.as_bool()).unwrap_or(false);
            let res = crate::adb::app::app_management::uninstall_app(serial, pkg.to_string(), keep_data)
                .await.map_err(|e| format!("卸载失败: {e}"))?;
            if res.success { Ok(format!("已卸载应用 [{}]", pkg)) } else { Err(res.error.unwrap_or(res.output)) }
        }

        "admt_clear_app_data" => {
            ensure_device_commands_allowed()?;
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let pkg = args.get("packageName").and_then(|v| v.as_str()).ok_or_else(|| "缺少 packageName".to_string())?;
            let res = crate::utils::execute_adb_command(
                &["-s", &serial, "shell", "pm", "clear", pkg], Some(30),
            ).await.map_err(|e| format!("清除数据失败: {e}"))?;
            if res.success { Ok(format!("已清除应用 [{}] 的数据", pkg)) } else { Err(res.error.unwrap_or(res.output)) }
        }

        "admt_start_app" => {
            ensure_device_commands_allowed()?;
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let pkg = args.get("packageName").and_then(|v| v.as_str()).ok_or_else(|| "缺少 packageName".to_string())?;
            let res = crate::utils::execute_adb_command(
                &["-s", &serial, "shell", "am", "start", pkg], Some(20),
            ).await.map_err(|e| format!("启动应用失败: {e}"))?;
            if res.success { Ok(format!("已启动应用 [{}]", pkg)) } else { Err(res.error.unwrap_or(res.output)) }
        }

        "admt_stop_app" => {
            ensure_device_commands_allowed()?;
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let pkg = args.get("packageName").and_then(|v| v.as_str()).ok_or_else(|| "缺少 packageName".to_string())?;
            let res = crate::utils::execute_adb_command(
                &["-s", &serial, "shell", "am", "force-stop", pkg], Some(20),
            ).await.map_err(|e| format!("停止应用失败: {e}"))?;
            if res.success { Ok(format!("已停止应用 [{}]", pkg)) } else { Err(res.error.unwrap_or(res.output)) }
        }

        // ---------- P1：设备连接与快捷命令 ----------
        "admt_pair_wifi_device" => {
            ensure_device_commands_allowed()?;
            let app_handle = app.cloned().ok_or_else(|| "缺少应用句柄，无法启动无线配对".to_string())?;
            let info = crate::adb::pairing::start_adb_pairing_server(app_handle)
                .await.map_err(|e| format!("启动无线配对失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&info).unwrap_or_default())
        }

        "admt_discover_companion_devices" => {
            let app_handle = app.cloned().ok_or_else(|| "缺少应用句柄，无法扫描设备".to_string())?;
            let devices = crate::commands::companion::discover_companion_devices(app_handle)
                .await.map_err(|e| format!("扫描互联设备失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&devices).unwrap_or_default())
        }

        "admt_execute_quick_command" => {
            ensure_device_commands_allowed()?;
            let id = args.get("id").and_then(|v| v.as_str()).ok_or_else(|| "缺少 id 参数".to_string())?;
            let cmd = resolve_quick_command(app, id)?;
            let parts: Vec<&str> = cmd.split_whitespace().collect();
            if parts.is_empty() { return Err("快捷命令为空".to_string()); }
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let res = match parts[0] {
                "adb" => crate::utils::execute_adb_command(&parts[1..], Some(60)).await,
                "fastboot" => crate::utils::execute_fastboot_command(&parts[1..], Some(300)).await,
                "powershell" | "cmd" => {
                    let shell = if parts[0] == "cmd" { Some("cmd".to_string()) } else { Some("powershell".to_string()) };
                    crate::commands::system::execute_host_command(parts[1..].join(" "), shell, None).await
                }
                _ => crate::utils::execute_adb_command(&["-s", &serial, "shell", &parts[1..].join(" ")], Some(60)).await,
            }.map_err(|e| format!("执行快捷命令失败: {e}"))?;
            if res.success { Ok(format!("快捷命令 [{}] 执行成功：{}", id, res.output)) }
            else { Err(res.error.unwrap_or(res.output)) }
        }

        // ---------- P2：ROM 下载 / 提取 / 刷入 ----------
        "admt_list_rom_versions" => {
            let code = args.get("deviceCode").and_then(|v| v.as_str()).ok_or_else(|| "缺少 deviceCode".to_string())?;
            let result = crate::downloads::rom_catalog::search_roms(
                None, Some(code), Some("all"), None, None, Some(50),
            )
            .await
            .map_err(|e| format!("查询 ROM 版本失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&result).unwrap_or_default())
        }

        "admt_download_rom" => {
            ensure_device_commands_allowed()?;
            let code = args.get("deviceCode").and_then(|v| v.as_str()).ok_or_else(|| "缺少 deviceCode".to_string())?;
            let version = args.get("version").and_then(|v| v.as_str()).ok_or_else(|| "缺少 version".to_string())?;
            let file_type = args.get("fileType").and_then(|v| v.as_str()).ok_or_else(|| "缺少 fileType".to_string())?;
            let method = if file_type.to_lowercase().contains("fast") || file_type.contains("线刷") {
                "Fastboot"
            } else if file_type.to_lowercase().contains("recovery") || file_type.contains("卡刷") {
                "Recovery"
            } else {
                "all"
            };
            let found = crate::downloads::rom_catalog::search_roms(
                None, Some(code), Some("all"), Some(version), Some(method), Some(10),
            )
            .await
            .map_err(|e| format!("查询 ROM 失败: {e}"))?;
            let item = found
                .items
                .iter()
                .find(|it| it.version.to_lowercase().contains(&version.to_lowercase()))
                .ok_or_else(|| format!("未在 ROM 索引中找到 {code} / {version} / {file_type} 对应的下载链接"))?;
            let save_dir = crate::conversation_workspace::resolve_artifact_dir(
                None, std::env::temp_dir().join("ADMT-ROM"),
            ).await;
            let save_dir_str = save_dir.to_string_lossy().into_owned();
            let res = crate::downloads::rom_catalog::download_rom_file(
                app, &item.link, None, Some(save_dir_str.as_str()),
            )
            .await
            .map_err(|e| format!("下载 ROM 失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_default())
        }

        "admt_extract_rom_image" => {
            let rom_path = args.get("romPath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 romPath".to_string())?;
            let partition = args.get("partition").and_then(|v| v.as_str()).ok_or_else(|| "缺少 partition".to_string())?;
            let requested_out = args.get("outDir").and_then(|v| v.as_str()).ok_or_else(|| "缺少 outDir".to_string())?;
            let out_dir = crate::conversation_workspace::resolve_artifact_dir(
                Some(requested_out), std::env::temp_dir().join("ADMT-IMG"),
            ).await;
            let out_dir = out_dir.to_string_lossy().into_owned();
            let rom_path = rom_path.strip_prefix("file://").unwrap_or(rom_path);
            let target_window = window.cloned()
                .or_else(|| app.and_then(|a| a.get_webview_window("main")))
                .ok_or_else(|| "缺少窗口句柄，无法推送提取进度".to_string())?;
            let out = crate::commands::rom::extract_local_partition(
                rom_path.to_string(), partition.to_string(), out_dir.to_string(), target_window,
            ).await.map_err(|e| format!("提取镜像失败: {e}"))?;
            Ok(format!("已提取分区 [{}] 到：{}", partition, out))
        }

        "admt_flash_image" => {
            ensure_device_commands_allowed()?;
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let partition = args.get("partition").and_then(|v| v.as_str()).ok_or_else(|| "缺少 partition".to_string())?;
            let image = args.get("imagePath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 imagePath".to_string())?;
            let res = crate::commands::adb_fastboot::fastboot_flash_image(serial.clone(), image.to_string(), partition.to_string())
                .await.map_err(|e| format!("刷入镜像失败: {e}"))?;
            if res.success { Ok(format!("已将 [{}] 刷入设备 [{}] 的 [{}] 分区", image, serial, partition)) }
            else { Err(res.error.unwrap_or(res.output)) }
        }

        "admt_flash_recovery_flow" => {
            ensure_device_commands_allowed()?;
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let image = args.get("imagePath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 imagePath".to_string())?;
            let reboot = crate::adb::device::device_reboot::reboot_device(serial.clone(), "bootloader".to_string())
                .await.map_err(|e| format!("重启到 fastboot 失败: {e}"))?;
            if !reboot.success { return Err(reboot.error.unwrap_or(reboot.output)); }
            let mut ready = false;
            for _ in 0..30 {
                let check = crate::utils::execute_fastboot_command(&["-s", &serial, "devices"], Some(5)).await;
                if let Ok(r) = check {
                    if r.success && r.output.contains(&serial) { ready = true; break; }
                }
                tokio::time::sleep(std::time::Duration::from_secs(1)).await;
            }
            if !ready { return Err("等待设备进入 fastboot 超时（30 秒）".to_string()); }
            let flashed = crate::commands::adb_fastboot::fastboot_flash_image(
                serial.clone(), image.to_string(), "recovery".to_string(),
            ).await.map_err(|e| format!("刷入 recovery 失败: {e}"))?;
            if !flashed.success { return Err(flashed.error.unwrap_or(flashed.output)); }
            let back = crate::utils::execute_fastboot_command(&["-s", &serial, "reboot"], Some(30))
                .await.map_err(|e| format!("重启回系统失败: {e}"))?;
            if !back.success { return Err(back.error.unwrap_or(back.output)); }
            Ok(format!("工作流完成：已进入 fastboot、刷入 recovery [{}]、重启回系统", image))
        }

        // ---------- ROM 检索与下载（小米社区索引 + 内置静态库） ----------
        "admt_search_roms" => {
            let query = args.get("query").and_then(|v| v.as_str());
            let codename = args.get("codename").and_then(|v| v.as_str());
            let brand = args.get("brand").and_then(|v| v.as_str());
            let version = args.get("version").and_then(|v| v.as_str());
            let method = args.get("method").and_then(|v| v.as_str());
            let limit = args.get("limit").and_then(|v| v.as_u64()).map(|v| v as usize);
            let result = crate::downloads::rom_catalog::search_roms(
                query, codename, brand, version, method, limit,
            )
            .await
            .map_err(|e| format!("检索 ROM 失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&result).unwrap_or_default())
        }

        "admt_download_rom_file" => {
            ensure_device_commands_allowed()?;
            let url = args.get("url").and_then(|v| v.as_str()).ok_or_else(|| "缺少 url".to_string())?;
            let file_name = args.get("fileName").and_then(|v| v.as_str());
            let requested_dir = args.get("saveDir").and_then(|v| v.as_str());
            let save_dir = crate::conversation_workspace::resolve_artifact_dir(
                requested_dir, std::env::temp_dir().join("ADMT-ROM"),
            ).await;
            let save_dir_str = save_dir.to_string_lossy().into_owned();
            let result = crate::downloads::rom_catalog::download_rom_file(
                app, url, file_name, Some(save_dir_str.as_str()),
            )
            .await
            .map_err(|e| format!("下载 ROM 失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&result).unwrap_or_default())
        }

        "admt_extract_rom_image_from_url" => {
            ensure_device_commands_allowed()?;
            let url = args
                .get("url")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "缺少 url".to_string())?
                .trim()
                .to_string();
            let partition = args
                .get("partition")
                .and_then(|v| v.as_str())
                .or_else(|| args.get("partName").and_then(|v| v.as_str()))
                .ok_or_else(|| "缺少 partition".to_string())?
                .trim()
                .to_string();
            let requested_out = args
                .get("outDir")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let fallback = app
                .and_then(|a| a.path().download_dir().ok())
                .or_else(dirs::download_dir)
                .unwrap_or_else(std::env::temp_dir)
                .join("ADMT-IMG");
            let out_dir = crate::conversation_workspace::resolve_artifact_dir(
                requested_out, fallback,
            ).await;
            let out_dir = out_dir.to_string_lossy().into_owned();
            let win = window
                .cloned()
                .or_else(|| app.and_then(|a| a.get_webview_window("main")));
            let result = tokio::task::spawn_blocking(move || {
                crate::commands::rom::extract_online_image_sync(
                    &url,
                    &partition,
                    &out_dir,
                    |progress, status| {
                        if let Some(w) = win.as_ref() {
                            let _ = w.emit(
                                "rom-extract-progress",
                                crate::commands::rom::ExtractProgress {
                                    progress,
                                    status: status.to_string(),
                                    ..Default::default()
                                },
                            );
                        }
                    },
                )
            })
            .await
            .map_err(|e| format!("在线提取任务执行失败: {e}"))?
            .map_err(|e| format!("在线提取镜像失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&result).unwrap_or_default())
        }

        // ---------- Root 镜像修补与回滚 ----------
        "admt_get_root_patch_capabilities" => {
            ensure_device_commands_allowed()?;
            let app_h = app.cloned().ok_or_else(|| "缺少应用句柄，无法检查修补工具".to_string())?;
            let caps = crate::root::patch::get_root_patch_capabilities(app_h)
                .await
                .map_err(|e| format!("读取修补能力失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&caps).unwrap_or_default())
        }

        "admt_ensure_root_patch_tool" => {
            ensure_device_commands_allowed()?;
            let tool = args.get("tool").and_then(|v| v.as_str()).ok_or_else(|| "缺少 tool".to_string())?;
            let app_h = app.cloned().ok_or_else(|| "缺少应用句柄，无法安装修补工具".to_string())?;
            let path = crate::root::patch::ensure_root_patch_tool(app_h, tool.to_string())
                .await
                .map_err(|e| format!("安装修补工具失败: {e}"))?;
            Ok(format!("修补工具 [{}] 已就绪：{}", tool, path))
        }

        "admt_root_preflight" => {
            ensure_device_commands_allowed()?;
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let partition = args.get("partition").and_then(|v| v.as_str()).unwrap_or("auto").to_string();
            let res = crate::root::workflow::root_preflight(serial, partition)
                .await
                .map_err(|e| format!("Root 前置检查失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_default())
        }

        "admt_root_check_image_version" => {
            ensure_device_commands_allowed()?;
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let image_path = args.get("imagePath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 imagePath".to_string())?;
            let res = crate::root::workflow::root_check_image_version(serial, image_path.to_string())
                .await
                .map_err(|e| format!("校验镜像版本失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_default())
        }

        "admt_root_patch_boot_image" => {
            ensure_device_commands_allowed()?;
            let image_path = args.get("imagePath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 imagePath".to_string())?;
            let engine = args.get("engine").or_else(|| args.get("patchType"))
                .and_then(|v| v.as_str()).ok_or_else(|| "缺少 engine".to_string())?;
            let patcher_path = args.get("patcherPath").or_else(|| args.get("magiskApkPath"))
                .and_then(|v| v.as_str()).unwrap_or("").to_string();
            if engine.eq_ignore_ascii_case("magisk") && patcher_path.trim().is_empty() {
                return Err("Magisk 引擎需要提供 patcherPath（Magisk APK 路径）".to_string());
            }
            let partition = args.get("partition").and_then(|v| v.as_str()).map(|s| s.to_string());
            let kmi = args.get("kmi").and_then(|v| v.as_str()).map(|s| s.to_string());
            let super_key = args.get("superKey").and_then(|v| v.as_str()).map(|s| s.to_string());
            let app_h = app.cloned().ok_or_else(|| "缺少应用句柄，无法执行本机修补".to_string())?;
            let outcome = crate::root::patch::patch_boot_image_local(
                app_h,
                image_path.to_string(),
                patcher_path,
                engine.to_string(),
                partition,
                kmi,
                super_key,
            )
            .await
            .map_err(|e| format!("镜像修补失败: {e}"))?;
            if !outcome.success {
                return Err(outcome.error.unwrap_or(outcome.output));
            }
            Ok(serde_json::to_string_pretty(&outcome).unwrap_or_default())
        }

        "admt_root_backup_image" => {
            ensure_device_commands_allowed()?;
            let image_path = args.get("imagePath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 imagePath".to_string())?;
            let partition = args.get("partition").and_then(|v| v.as_str()).unwrap_or("boot").to_string();
            let serial = args.get("serial").and_then(|v| v.as_str()).unwrap_or_default().to_string();
            let app_h = app.cloned().ok_or_else(|| "缺少应用句柄，无法写入备份目录".to_string())?;
            let record = crate::root::workflow::root_backup_image(app_h, image_path.to_string(), serial, partition)
                .await
                .map_err(|e| format!("备份原镜像失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&record).unwrap_or_default())
        }

        "admt_root_flash_patched_image" => {
            ensure_device_commands_allowed()?;
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let partition = args.get("partition").and_then(|v| v.as_str()).ok_or_else(|| "缺少 partition".to_string())?;
            let image_path = args.get("imagePath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 imagePath".to_string())?;
            let disable_avb = args.get("disableAvb").and_then(|v| v.as_bool());
            let vbmeta_path = args.get("vbmetaPath").and_then(|v| v.as_str()).map(|s| s.to_string());
            let res = crate::root::workflow::root_flash_patched_image(
                serial,
                partition.to_string(),
                image_path.to_string(),
                disable_avb,
                vbmeta_path,
            )
            .await
            .map_err(|e| format!("刷入修补镜像失败: {e}"))?;
            if !res.success {
                return Err(res.error.unwrap_or(res.output));
            }
            Ok(serde_json::to_string_pretty(&res).unwrap_or_default())
        }

        "admt_root_restore_backup" => {
            ensure_device_commands_allowed()?;
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let backup_path = args.get("backupPath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 backupPath".to_string())?;
            let partition = args.get("partition").and_then(|v| v.as_str()).ok_or_else(|| "缺少 partition".to_string())?;
            let res = crate::root::workflow::root_restore_backup(
                serial,
                backup_path.to_string(),
                partition.to_string(),
            )
            .await
            .map_err(|e| format!("回滚备份失败: {e}"))?;
            if !res.success {
                return Err(res.error.unwrap_or(res.output));
            }
            Ok(serde_json::to_string_pretty(&res).unwrap_or_default())
        }

        "admt_root_verify_root" => {
            ensure_device_commands_allowed()?;
            let serial = resolve_serial(args.get("serial").and_then(|v| v.as_str())).await?;
            let res = crate::root::workflow::root_verify_root(serial)
                .await
                .map_err(|e| format!("验证 Root 失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_default())
        }

        // ---------- 完整线刷包解析 ----------
        "admt_parse_flash_package" => {
            ensure_device_commands_allowed()?;
            let package_path = args.get("packagePath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 packagePath".to_string())?;
            let res = crate::commands::flash_package::parse_flash_package(package_path.to_string())
                .await
                .map_err(|e| format!("解析线刷包失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_default())
        }

        "admt_extract_flash_package" => {
            ensure_device_commands_allowed()?;
            let package_path = args.get("packagePath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 packagePath".to_string())?;
            let out_dir = args.get("outDir").and_then(|v| v.as_str()).ok_or_else(|| "缺少 outDir".to_string())?;
            std::fs::create_dir_all(out_dir).map_err(|e| format!("创建输出目录失败: {e}"))?;
            let res = crate::commands::flash_package::extract_flash_package(
                package_path.to_string(), out_dir.to_string(),
            )
            .await
            .map_err(|e| format!("解包线刷包失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_default())
        }

        "admt_parse_flash_script" => {
            ensure_device_commands_allowed()?;
            let script_path = args.get("scriptPath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 scriptPath".to_string())?;
            let res = crate::commands::flash_package::parse_flash_script(script_path.to_string())
                .await
                .map_err(|e| format!("解析刷写脚本失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_default())
        }

        "admt_read_flash_script" => {
            ensure_device_commands_allowed()?;
            let script_path = args.get("scriptPath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 scriptPath".to_string())?;
            let res = crate::commands::flash_package::read_flash_script(script_path.to_string())
                .await
                .map_err(|e| format!("读取刷写脚本失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_default())
        }

        "admt_write_flash_script" => {
            ensure_device_commands_allowed()?;
            let requested_path = args.get("scriptPath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 scriptPath".to_string())?;
            let script_path = crate::conversation_workspace::resolve_artifact_path(requested_path, "flash_script.txt").await;
            let script_path = script_path.to_string_lossy().into_owned();
            let content = args.get("content").and_then(|v| v.as_str()).ok_or_else(|| "缺少 content".to_string())?;
            let res = crate::commands::flash_package::write_flash_script(script_path, content.to_string())
                .await
                .map_err(|e| format!("保存刷写脚本失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_default())
        }

        "admt_patch_flash_script_arb" => {
            ensure_device_commands_allowed()?;
            let script_path = args.get("scriptPath").and_then(|v| v.as_str()).ok_or_else(|| "缺少 scriptPath".to_string())?;
            let target_anti = args.get("targetAnti").and_then(|v| v.as_str()).ok_or_else(|| "缺少 targetAnti".to_string())?;
            let res = crate::commands::flash_package::patch_flash_script_arb(script_path.to_string(), target_anti.to_string())
                .await
                .map_err(|e| format!("改写刷写脚本失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_default())
        }

        "admt_patch_flash_package_arb" => {
            ensure_device_commands_allowed()?;
            let script_dir = args.get("scriptDir").and_then(|v| v.as_str()).ok_or_else(|| "缺少 scriptDir".to_string())?;
            let target_anti = args.get("targetAnti").and_then(|v| v.as_str()).ok_or_else(|| "缺少 targetAnti".to_string())?;
            let res = crate::commands::flash_package::patch_flash_package_arb(script_dir.to_string(), target_anti.to_string())
                .await
                .map_err(|e| format!("批量改写刷写脚本失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_default())
        }

        "admt_get_device_anti_rollback" => {
            ensure_device_commands_allowed()?;
            let serial = args.get("serial").and_then(|v| v.as_str()).map(|s| s.to_string());
            let res = crate::commands::adb_fastboot::fastboot_get_anti_rollback(serial)
                .await
                .map_err(|e| format!("读取设备 ARB 等级失败: {e}"))?;
            Ok(serde_json::to_string_pretty(&res).unwrap_or_default())
        }

        "admt_browser_open" => {
            ensure_device_commands_allowed()?;
            crate::browser::browser_tool_open(args).await
        }

        "admt_browser_tabs" => {
            ensure_device_commands_allowed()?;
            crate::browser::browser_tool_tabs(args).await
        }

        "admt_browser_navigate" => {
            ensure_device_commands_allowed()?;
            crate::browser::browser_tool_navigate(args).await
        }

        "admt_browser_snapshot" => {
            ensure_device_commands_allowed()?;
            crate::browser::browser_tool_snapshot(args).await
        }

        "admt_browser_click" => {
            ensure_device_commands_allowed()?;
            crate::browser::browser_tool_click(args).await
        }

        "admt_browser_type" => {
            ensure_device_commands_allowed()?;
            crate::browser::browser_tool_type(args).await
        }

        "admt_browser_eval" => {
            ensure_device_commands_allowed()?;
            crate::browser::browser_tool_eval(args).await
        }

        "admt_browser_wait" => {
            ensure_device_commands_allowed()?;
            crate::browser::browser_tool_wait(args).await
        }

        "admt_browser_screenshot" => {
            ensure_device_commands_allowed()?;
            crate::browser::browser_tool_screenshot(args).await
        }

        "admt_browser_close" => {
            ensure_device_commands_allowed()?;
            crate::browser::browser_tool_close(args).await
        }

        unknown => Err(format!("未知的 MCP 工具: {}", unknown)),
    }
}

/// 解析快捷命令：允许直接传命令文本，否则从用户配置的 adbCommands.json 按 id / label 查找。
fn resolve_quick_command(app: Option<&AppHandle>, id: &str) -> Result<String, String> {
    if ["adb ", "fastboot ", "powershell ", "cmd "].iter().any(|p| id.starts_with(p)) {
        return Ok(id.to_string());
    }
    let app = app.ok_or_else(|| "缺少应用句柄，无法读取快捷命令配置".to_string())?;
    let mut paths = Vec::new();
    if let Ok(dir) = app.path().resource_dir() { paths.push(dir.join("config/adbCommands.json")); }
    if let Ok(dir) = app.path().app_data_dir() { paths.push(dir.join("config/adbCommands.json")); }
    if let Ok(dir) = app.path().app_config_dir() { paths.push(dir.join("config/adbCommands.json")); }
    paths.push(std::path::PathBuf::from("src-tauri/config/adbCommands.json"));
    for path in paths {
        let Ok(text) = std::fs::read_to_string(&path) else { continue };
        let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) else { continue };
        if let Some(categories) = value.get("categories").and_then(|v| v.as_array()) {
            for category in categories {
                if let Some(commands) = category.get("commands").and_then(|v| v.as_array()) {
                    for cmd in commands {
                        let cmd_id = cmd.get("id").and_then(|v| v.as_str()).unwrap_or("");
                        let label = cmd.get("label").and_then(|v| v.as_str()).unwrap_or("");
                        if cmd_id == id || label == id {
                            if let Some(command) = cmd.get("command").and_then(|v| v.as_str()) {
                                return Ok(command.to_string());
                            }
                        }
                    }
                }
            }
        }
    }
    Err(format!("未找到快捷命令 [{}]，可直接传完整命令文本", id))
}

/// 处理单条 JSON-RPC 请求
async fn handle_jsonrpc_request(
    req_val: serde_json::Value,
    app: Option<&AppHandle>,
    window: Option<&WebviewWindow>,
) -> Option<serde_json::Value> {
    let id = req_val.get("id").cloned();
    let method = match req_val.get("method").and_then(|v| v.as_str()) {
        Some(m) => m,
        None => {
            if id.is_some() {
                return Some(serde_json::json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "error": { "code": -32600, "message": "Invalid Request: missing method" }
                }));
            }
            return None;
        }
    };

    match method {
        "initialize" => {
            Some(serde_json::json!({
                "jsonrpc": "2.0",
                "id": id.unwrap_or(serde_json::Value::Number(1.into())),
                "result": {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {
                        "tools": { "listChanged": false }
                    },
                    "serverInfo": {
                        "name": "admt-mcp-server",
                        "version": "1.0.0"
                    }
                }
            }))
        }

        "ping" => {
            Some(serde_json::json!({
                "jsonrpc": "2.0",
                "id": id.unwrap_or(serde_json::Value::Number(1.into())),
                "result": {}
            }))
        }

        "notifications/initialized" => {
            // MCP 通知消息无需返回响应
            None
        }

        "tools/list" => {
            let tools = get_all_mcp_tools(SERVER_STATE.device_commands_allowed.load(Ordering::SeqCst));
            Some(serde_json::json!({
                "jsonrpc": "2.0",
                "id": id.unwrap_or(serde_json::Value::Number(1.into())),
                "result": tools
            }))
        }

        "tools/call" => {
            let params = req_val.get("params").cloned().unwrap_or(serde_json::Value::Null);
            let tool_name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let tool_args = params.get("arguments").cloned().unwrap_or(serde_json::json!({}));

            let result_response = match dispatch_tool_call(tool_name, &tool_args, app, window).await {
                Ok(output) => {
                    serde_json::json!({
                        "jsonrpc": "2.0",
                        "id": id.unwrap_or(serde_json::Value::Number(1.into())),
                        "result": {
                            "content": [
                                {
                                    "type": "text",
                                    "text": output
                                }
                            ],
                            "isError": false
                        }
                    })
                }
                Err(err_msg) => {
                    serde_json::json!({
                        "jsonrpc": "2.0",
                        "id": id.unwrap_or(serde_json::Value::Number(1.into())),
                        "result": {
                            "content": [
                                {
                                    "type": "text",
                                    "text": format!("执行失败: {}", err_msg)
                                }
                            ],
                            "isError": true
                        }
                    })
                }
            };
            Some(result_response)
        }

        unknown_method => {
            if id.is_some() {
                Some(serde_json::json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "error": { "code": -32601, "message": format!("Method not found: {}", unknown_method) }
                }))
            } else {
                None
            }
        }
    }
}

/// 运行时更新指令执行权限。前端开关在 MCP 服务已启动时也必须立即生效。
#[tauri::command]
pub fn set_mcp_device_commands_allowed(allowed: bool) -> Result<bool, String> {
    SERVER_STATE.device_commands_allowed.store(allowed, Ordering::SeqCst);
    log::info!("[MCP] 指令执行权限已更新: {}", allowed);
    Ok(allowed)
}

/// 启动 ADMT MCP 本地服务端（标准 MCP 2024-11-05 SSE & HTTP 双协议支持）
#[tauri::command]
pub async fn start_mcp_server(
    app: AppHandle,
    port: Option<u16>,
    host: Option<String>,
    allow_device_commands: Option<bool>,
    auth_token: Option<String>,
) -> Result<McpServerStatus, String> {
    // 落盘用户权限开关：禁用时拒绝所有设备级/宿主级命令类 MCP 工具。
    // Tauri 按 Rust 参数名反序列化，前端必须传 snake_case 的 allow_device_commands，
    // 传 camelCase 会被静默忽略并退化成 true（历史 bug）。
    SERVER_STATE
        .device_commands_allowed
        .store(allow_device_commands.unwrap_or(true), Ordering::SeqCst);
    let target_port = port.unwrap_or(39860);
    let target_host = host.unwrap_or_else(|| "127.0.0.1".to_string());

    // 该服务没有鉴权层，绑定到非回环地址等于把设备命令与本机命令开放给局域网。
    if target_host != "127.0.0.1" && target_host != "localhost" && target_host != "::1" {
        return Err(format!(
            "出于安全考虑，MCP 服务仅允许绑定本地回环地址（127.0.0.1 / localhost / ::1），拒绝绑定到 {}",
            target_host
        ));
    }

    // 无鉴权的命令服务等于把本机命令执行能力开放给所有本地进程，必须强制设置 token。
    let token = auth_token.unwrap_or_default().trim().to_string();
    if token.is_empty() {
        return Err("必须设置 MCP 访问令牌才能启动服务（请在 AI 设置中生成或填写）".to_string());
    }
    *SERVER_STATE.auth_token.lock().await = Some(token);

    if SERVER_STATE.is_running.load(Ordering::SeqCst) {
        let current_port = SERVER_STATE.port.load(Ordering::SeqCst);
        let clients = SERVER_STATE.active_clients.load(Ordering::SeqCst);
        return Ok(McpServerStatus {
            is_running: true,
            port: current_port,
            clients,
            url: format!("http://{}:{}/sse", target_host, current_port),
        });
    }

    let bind_addr = format!("{}:{}", target_host, target_port);
    let listener = TcpListener::bind(&bind_addr)
        .await
        .map_err(|e| format!("绑定 MCP 端口 {} 失败: {}", target_port, e))?;

    SERVER_STATE.is_running.store(true, Ordering::SeqCst);
    SERVER_STATE.port.store(target_port, Ordering::SeqCst);

    let (shutdown_tx, mut shutdown_rx) = tokio::sync::broadcast::channel::<()>(1);
    {
        let mut sender_lock = SERVER_STATE.shutdown_sender.lock().await;
        *sender_lock = Some(shutdown_tx.clone());
    }

    // 在后台协程中监听并处理客户端的 HTTP / SSE / JSON-RPC 2.0 请求
    tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = shutdown_rx.recv() => {
                    log::info!("MCP Server 收到停机指令");
                    break;
                }
                accept_res = listener.accept() => {
                    match accept_res {
                        Ok((mut socket, _addr)) => {
                            let mut shutdown_rx_conn = shutdown_tx.subscribe();
                            let app_for_conn = app.clone();
                            tokio::spawn(async move {
                                // 循环处理长连接中可能的连续 HTTP/1.1 请求
                                loop {
                                    let req = tokio::select! {
                                        _ = shutdown_rx_conn.recv() => break,
                                        read_res = read_http_request(&mut socket) => {
                                            match read_res {
                                                Ok(r) => r,
                                                Err(_) => break, // 客户端断开连接或 EOF
                                            }
                                        }
                                    };

                                    // Bearer token 鉴权：支持 Authorization 头与 ?token= 查询参数
                                    if req.method != "OPTIONS" {
                                        let token = SERVER_STATE.auth_token.lock().await.clone().unwrap_or_default();
                                        let expected = format!("Bearer {token}");
                                        let header_ok = req.headers.get("authorization")
                                            .map(|v| v == &expected).unwrap_or(false);
                                        let query = req.uri.split('?').nth(1).unwrap_or("");
                                        let query_ok = query.split('&').any(|kv| kv == format!("token={token}"));
                                        // SSE 端点返回的 /message?sessionId=... 不带 token，
                                        // 已鉴权会话凭随机 sessionId 继续访问，避免客户端二次携带。
                                        let session_ok = match query.split('&').find_map(|kv| kv.strip_prefix("sessionId=")) {
                                            Some(sid) => SERVER_STATE.session_senders.lock().await.contains_key(sid),
                                            None => false,
                                        };
                                        if !header_ok && !query_ok && !session_ok {
                                            log::warn!("[mcp] 拒绝未鉴权请求 method={} uri={}", req.method, req.uri);
                                            let _ = socket.write_all(b"HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n").await;
                                            break;
                                        }
                                    }

                                    // 预检响应不再携带 CORS 通配符，避免浏览器跨站调用本机命令服务
                                    if req.method == "OPTIONS" {
                                        let _ = socket.write_all(b"HTTP/1.1 204 No Content\r\nContent-Length: 0\r\n\r\n").await;
                                        continue;
                                    }

                                    // 处理 GET /sse (或 /events)：每连接分配独立 sessionId 与响应通道
                                    if req.method == "GET" && (req.uri.starts_with("/sse") || req.uri.starts_with("/events")) {
                                        let session_id = Uuid::new_v4().to_string();
                                        let (session_tx, mut sse_rx) = tokio::sync::broadcast::channel::<String>(256);
                                        SERVER_STATE.session_senders.lock().await.insert(session_id.clone(), session_tx);
                                        let sse_header = format!(
                                            "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache, no-transform\r\nConnection: keep-alive\r\n\r\nevent: endpoint\r\ndata: /message?sessionId={session_id}\r\n\r\n"
                                        );
                                        if socket.write_all(sse_header.as_bytes()).await.is_err() {
                                            SERVER_STATE.session_senders.lock().await.remove(&session_id);
                                            break;
                                        }

                                        SERVER_STATE.active_clients.fetch_add(1, Ordering::SeqCst);
                                        let mut ping_interval = tokio::time::interval(std::time::Duration::from_secs(15));
                                        let (mut reader, mut writer) = socket.into_split();
                                        let mut client_buf = [0u8; 128];

                                        loop {
                                            tokio::select! {
                                                _ = shutdown_rx_conn.recv() => break,
                                                _ = ping_interval.tick() => {
                                                    if writer.write_all(b": keep-alive\r\n\r\n").await.is_err() {
                                                        break;
                                                    }
                                                }
                                                msg = sse_rx.recv() => {
                                                    if let Ok(data) = msg {
                                                        let sse_msg = format!("event: message\r\ndata: {}\r\n\r\n", data);
                                                        if writer.write_all(sse_msg.as_bytes()).await.is_err() {
                                                            break;
                                                        }
                                                    }
                                                }
                                                read_res = reader.read(&mut client_buf) => {
                                                    match read_res {
                                                        Ok(0) => break,
                                                        Err(_) => break,
                                                        _ => {}
                                                    }
                                                }
                                            }
                                        }

                                        SERVER_STATE.session_senders.lock().await.remove(&session_id);
                                        SERVER_STATE.active_clients.fetch_sub(1, Ordering::SeqCst);
                                        break;
                                    }

                                    // 处理 POST 请求（/message, /, /rpc）
                                    if req.method == "POST" {
                                        let session_id = req.uri.split('?').nth(1).unwrap_or("")
                                            .split('&').find_map(|kv| kv.strip_prefix("sessionId="))
                                            .map(|s| s.to_string());
                                        let target_window = app_for_conn.get_webview_window("main");
                                        if let Ok(body_json) = serde_json::from_slice::<serde_json::Value>(&req.body) {
                                            let response_json = if let Some(arr) = body_json.as_array() {
                                                // Batch 请求
                                                let mut results = Vec::new();
                                                for item in arr {
                                                    if let Some(r) = handle_jsonrpc_request(item.clone(), Some(&app_for_conn), target_window.as_ref()).await {
                                                        results.push(r);
                                                    }
                                                }
                                                if results.is_empty() {
                                                    None
                                                } else {
                                                    Some(serde_json::Value::Array(results))
                                                }
                                            } else {
                                                // 单个请求
                                                handle_jsonrpc_request(body_json, Some(&app_for_conn), target_window.as_ref()).await
                                            };

                                            if let Some(resp_val) = response_json {
                                                let resp_body = serde_json::to_string(&resp_val).unwrap_or_default();
                                                // 定向回投到发起请求的 SSE 会话，避免多客户端串消息
                                                if let Some(sid) = &session_id {
                                                    let senders = SERVER_STATE.session_senders.lock().await;
                                                    if let Some(tx) = senders.get(sid) {
                                                        let _ = tx.send(resp_body.clone());
                                                    }
                                                }

                                                let response = format!(
                                                    "HTTP/1.1 200 OK\r\n\
                                                    Content-Type: application/json\r\n\
                                                    Content-Length: {}\r\n\r\n{}",
                                                    resp_body.len(),
                                                    resp_body
                                                );
                                                let _ = socket.write_all(response.as_bytes()).await;
                                            } else {
                                                // 通知 (Notification) 返回 202
                                                let response = "HTTP/1.1 202 Accepted\r\n\
                                                    Content-Length: 0\r\n\r\n";
                                                let _ = socket.write_all(response.as_bytes()).await;
                                            }
                                        } else {
                                            let err_body = serde_json::json!({
                                                "jsonrpc": "2.0",
                                                "id": serde_json::Value::Null,
                                                "error": { "code": -32700, "message": "Parse error: Invalid JSON payload" }
                                            }).to_string();
                                            let response = format!(
                                                "HTTP/1.1 400 Bad Request\r\n\
                                                Content-Type: application/json\r\n\
                                                Content-Length: {}\r\n\r\n{}",
                                                err_body.len(),
                                                err_body
                                            );
                                            let _ = socket.write_all(response.as_bytes()).await;
                                        }

                                        // 若连接头标明 close，则退出连接
                                        if let Some(conn_header) = req.headers.get("connection") {
                                            if conn_header.eq_ignore_ascii_case("close") {
                                                break;
                                            }
                                        }
                                        continue;
                                    }

                                    // 其他未定义路径返回 404
                                    let not_found = "HTTP/1.1 404 Not Found\r\n\
                                        Content-Type: text/plain\r\n\
                                        Content-Length: 9\r\n\r\nNot Found";
                                    let _ = socket.write_all(not_found.as_bytes()).await;
                                    break;
                                }
                            });
                        }
                        Err(e) => {
                            log::warn!("MCP Server accept error: {}", e);
                        }
                    }
                }
            }
        }
        SERVER_STATE.is_running.store(false, Ordering::SeqCst);
    });

    Ok(McpServerStatus {
        is_running: true,
        port: target_port,
        clients: 0,
        url: format!("http://{}:{}/sse", target_host, target_port),
    })
}

/// 前端 AI 对话与工具调试统一走此命令，复用与本地 MCP Server 完全相同的分发器。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpExecutionResult {
    pub success: bool,
    pub tool_name: String,
    pub result: Option<serde_json::Value>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn mcp_execute_tool(
    app: AppHandle,
    window: tauri::Window,
    tool_name: String,
    args: serde_json::Value,
) -> McpExecutionResult {
    let target_window = app.get_webview_window(&window.label());
    match dispatch_tool_call(&tool_name, &args, Some(&app), target_window.as_ref()).await {
        Ok(output) => {
            let parsed = serde_json::from_str::<serde_json::Value>(&output)
                .unwrap_or_else(|_| serde_json::Value::String(output));
            McpExecutionResult {
                success: true,
                tool_name,
                result: Some(parsed),
                error: None,
            }
        }
        Err(err) => McpExecutionResult {
            success: false,
            tool_name,
            result: None,
            error: Some(err),
        },
    }
}

/// 停止 ADMT MCP 本地服务端
#[tauri::command]
pub async fn stop_mcp_server() -> Result<bool, String> {
    let mut sender_lock = SERVER_STATE.shutdown_sender.lock().await;
    if let Some(sender) = sender_lock.take() {
        let _ = sender.send(());
    }
    SERVER_STATE.is_running.store(false, Ordering::SeqCst);
    SERVER_STATE.active_clients.store(0, Ordering::SeqCst);
    Ok(true)
}

/// 获取当前 MCP 服务端状态
#[tauri::command]
pub fn get_mcp_server_status() -> McpServerStatus {
    let running = SERVER_STATE.is_running.load(Ordering::SeqCst);
    let port = SERVER_STATE.port.load(Ordering::SeqCst);
    let clients = SERVER_STATE.active_clients.load(Ordering::SeqCst);
    McpServerStatus {
        is_running: running,
        port,
        clients,
        url: format!("http://127.0.0.1:{}/sse", port),
    }
}

#[cfg(test)]
mod adb_execute_args_tests {
    use super::build_adb_execute_args;

    #[test]
    fn wraps_shell_commands_with_serial() {
        let args = build_adb_execute_args("uname -r; getprop ro.kernel.version", Some("1c6fd5d9"));
        assert_eq!(
            args,
            vec![
                "-s",
                "1c6fd5d9",
                "shell",
                "uname -r; getprop ro.kernel.version"
            ]
        );
    }

    #[test]
    fn keeps_explicit_shell_as_single_argument() {
        let args = build_adb_execute_args("shell getprop ro.product.model", None);
        assert_eq!(args, vec!["shell", "getprop ro.product.model"]);
    }

    #[test]
    fn passes_direct_adb_subcommands_through() {
        let args = build_adb_execute_args("reboot bootloader", Some("abc"));
        assert_eq!(args, vec!["-s", "abc", "reboot", "bootloader"]);
    }

    #[test]
    fn returns_only_serial_for_empty_command() {
        let args = build_adb_execute_args("   ", Some("abc"));
        assert_eq!(args, vec!["-s", "abc"]);
    }
}
