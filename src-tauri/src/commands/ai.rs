use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SafetyCheckResult {
    pub is_safe: bool,
    pub danger_level: String, // "safe" | "warn" | "blocked"
    pub message: String,
}

/// 验证由 AI 助手建议的 ADB / Fastboot 命令是否安全
#[tauri::command]
pub fn verify_command_safety(command: String) -> SafetyCheckResult {
    fn result(level: &str, message: &str) -> SafetyCheckResult {
        SafetyCheckResult {
            is_safe: level != "blocked",
            danger_level: level.to_string(),
            message: message.to_string(),
        }
    }

    let raw_cmd = command.trim();
    if raw_cmd.is_empty() {
        return result("safe", "命令为空");
    }

    // 统一小写并去掉引号，避免 of='/dev/...'、"fastboot erase boot_a" 等写法绕过整词匹配
    let normalized = raw_cmd.to_lowercase().replace(['\'', '"'], "");
    let parts: Vec<&str> = normalized.split_whitespace().collect();
    if parts.is_empty() {
        return result("safe", "");
    }

    let normalize_partition = |token: &str| -> String {
        let trimmed = token.trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '_');
        trimmed
            .strip_suffix("_a")
            .or_else(|| trimmed.strip_suffix("_b"))
            .unwrap_or(trimmed)
            .to_string()
    };

    // 1. dd 直接写系统分区 / 物理设备
    if parts.contains(&"dd") && parts.iter().any(|p| p.starts_with("of=/dev/")) {
        return result(
            "blocked",
            "高危操作：检测到试图使用 dd 直接向系统分区或物理设备写入数据，这极易导致设备彻底砖化（Brick）。该操作已被系统拦截。",
        );
    }

    // 2. 擦除 / 格式化：覆盖 A/B 槽位后缀与 init_boot / vbmeta 等关键分区
    let is_erase_or_format = parts.iter().any(|p| {
        let t = p.trim_matches(|c: char| !c.is_ascii_alphanumeric());
        t == "erase" || t == "format"
    });
    if is_erase_or_format {
        const CRITICAL_PARTITIONS: [&str; 15] = [
            "system", "vendor", "boot", "init_boot", "vendor_boot", "bootloader", "radio",
            "recovery", "rawdump", "metadata", "partition", "vbmeta", "dtbo", "super", "modem",
        ];
        for part in &parts {
            let candidate = normalize_partition(part);
            if !candidate.is_empty() && CRITICAL_PARTITIONS.contains(&candidate.as_str()) {
                return result(
                    "blocked",
                    &format!(
                        "高危操作：检测到试图格式化/擦除关键系统分区 '{}'。这会导致系统无法启动，已被系统拦截。",
                        part
                    ),
                );
            }
        }
    }

    // 3. 递归删除（rm -rf）：收集每一处 rm 的目标，避免后一个普通 rm 掩盖前面的根目录删除
    if parts.iter().any(|p| *p == "rm" || p.ends_with("/rm")) {
        let has_recursive = parts.iter().any(|p| {
            p.starts_with('-') && !p.starts_with("--") && (p.contains('r') || p.contains('f'))
        });
        let mut targets: Vec<&str> = Vec::new();
        for (i, part) in parts.iter().enumerate() {
            if *part != "rm" && !part.ends_with("/rm") {
                continue;
            }
            if let Some(target) = parts[i + 1..].iter().find(|p| !p.starts_with('-')) {
                for seg in target.split(';').filter(|s| !s.is_empty()) {
                    targets.push(seg);
                }
            }
        }
        let is_root_like = |t: &str| {
            let cleaned = t.trim_end_matches('*').trim_end_matches('/');
            cleaned.is_empty() || t == "*" || t == "/*" || t == "//*"
        };
        let is_protected = |t: &str| {
            is_root_like(t)
                || t.starts_with("/system")
                || t.starts_with("/vendor")
                || t.starts_with("/boot")
                || t.starts_with("/init_boot")
                || t.starts_with("/vbmeta")
                || t.starts_with("/dtbo")
        };
        if has_recursive && targets.iter().any(|t| is_protected(t)) {
            return result(
                "blocked",
                "高危操作：检测到试图对根目录或系统关键目录执行递归删除 (rm -rf)。该操作已被系统拦截。",
            );
        }
        if let Some(first) = targets.iter().find(|t| {
            !t.is_empty()
                && !t.starts_with("/data/local/tmp")
                && !t.starts_with("/sdcard")
                && !t.contains("tmp")
        }) {
            return result(
                "warn",
                &format!(
                    "敏感操作：此指令将删除设备中的路径 '{}'。请确认该路径非系统关键文件，且操作后果可控。",
                    first
                ),
            );
        }
    }

    // 4. 重启到特殊模式
    if parts.contains(&"reboot") {
        if parts.contains(&"bootloader")
            || parts.contains(&"recovery")
            || parts.contains(&"fastboot")
            || parts.contains(&"edl")
        {
            return result(
                "warn",
                &format!(
                    "提示：此操作将导致您的设备重启进入 '{}' 模式。重启过程中设备会暂时断开连接。",
                    parts.last().unwrap_or(&"")
                ),
            );
        }
    }

    // 5. fastboot 刷写
    if let Some(pos) = parts.iter().position(|p| *p == "flash") {
        let mut partition = "未知";
        for token in &parts[pos + 1..] {
            if token.starts_with('-') {
                continue;
            }
            partition = *token;
            break;
        }
        return result(
            "warn",
            &format!(
                "敏感操作：此指令将向设备的 '{}' 分区刷写镜像文件。写入错误的分区镜像可能导致设备无法开机，请确保刷入的文件与当前机型完美适配。",
                partition
            ),
        );
    }

    // 6. 权限修改
    if parts.contains(&"chmod") || parts.contains(&"chown") {
        return result(
            "warn",
            "提示：该指令会修改设备中文件或目录的权限。如果修改了系统核心路径权限，可能会导致应用闪退或系统异常。",
        );
    }

    // 7. 清理应用数据
    if parts.contains(&"clear") && parts.contains(&"pm") {
        return result(
            "warn",
            "提示：该命令将清除指定应用的全部数据（包括账号和本地缓存），操作不可逆。",
        );
    }

    result("safe", "")
}

#[cfg(test)]
mod safety_tests {
    use super::verify_command_safety;

    #[test]
    fn blocks_dd_even_with_quotes() {
        let res = verify_command_safety("adb shell dd of='/dev/block/by-name/boot'".to_string());
        assert!(!res.is_safe);
        assert_eq!(res.danger_level, "blocked");
    }

    #[test]
    fn blocks_erase_and_format_on_ab_slot_and_init_boot() {
        for cmd in [
            "fastboot erase boot_a",
            "fastboot erase init_boot_b",
            "fastboot format system_a",
            "fastboot erase vbmeta_a",
        ] {
            let res = verify_command_safety(cmd.to_string());
            assert_eq!(res.danger_level, "blocked", "cmd={cmd}");
            assert!(!res.is_safe, "cmd={cmd}");
        }
    }

    #[test]
    fn blocks_rm_root_wildcard_and_later_harmless_rm() {
        for cmd in [
            "adb shell rm -rf /*",
            "adb shell rm -rf / ; rm -f /data/local/tmp/x",
            "adb shell rm -rf /system/",
        ] {
            let res = verify_command_safety(cmd.to_string());
            assert_eq!(res.danger_level, "blocked", "cmd={cmd}");
        }
    }

    #[test]
    fn warns_flash_and_deletion_but_allows_safe_command() {
        let flash = verify_command_safety("fastboot flash boot patched.img".to_string());
        assert!(flash.is_safe);
        assert_eq!(flash.danger_level, "warn");
        let safe = verify_command_safety("adb shell getprop ro.product.model".to_string());
        assert!(safe.is_safe);
        assert_eq!(safe.danger_level, "safe");
    }
}

/// 读取本地文本文件内容（限制最大 2MB，仅支持 UTF-8）
#[tauri::command]
pub fn read_chat_text_file(path: String) -> Result<String, String> {
    use std::fs::File;
    use std::io::Read;
    
    let path_buf = std::path::PathBuf::from(&path);
    if !path_buf.exists() {
        return Err("所选文件不存在，请检查路径。".to_string());
    }
    
    let mut file = File::open(&path_buf).map_err(|e| format!("打开文件失败: {}", e))?;
    let metadata = file.metadata().map_err(|e| format!("读取文件元数据失败: {}", e))?;
    
    // 2MB 大小限制
    if metadata.len() > 2 * 1024 * 1024 {
        return Err("文件过大，为了性能和AI交互体验，附件最大限制为 2MB。".to_string());
    }
    
    let mut content = String::new();
    file.read_to_string(&mut content).map_err(|e| {
        format!(
            "读取文件内容失败（仅支持 UTF-8 编码的文本文件，请勿上传二进制或音视频等非文本格式文件）: {}",
            e
        )
    })?;
    
    Ok(content)
}

/// 腾讯云元宝搜索单条网页信息
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YuanbaoSearchPage {
    pub title: String,
    pub url: String,
    pub passage: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub site: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub score: Option<f64>,
}

/// 腾讯云元宝搜索统一响应结构
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YuanbaoSearchResponse {
    pub success: bool,
    pub query: String,
    pub pages: Vec<YuanbaoSearchPage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub request_id: Option<String>,
}

/// 腾讯云元宝搜索 API 原生调用 (WSA / SearchPro)
#[tauri::command]
pub async fn yuanbao_search(
    query: String,
    api_key: String,
    cnt: Option<u32>,
    mode: Option<u32>,
    freshness: Option<String>,
) -> Result<YuanbaoSearchResponse, String> {
    let clean_query = query.trim();
    if clean_query.is_empty() {
        return Ok(YuanbaoSearchResponse {
            success: false,
            query: query.clone(),
            pages: vec![],
            error: Some("搜索关键词不能为空".to_string()),
            request_id: None,
        });
    }

    let clean_key = api_key.trim();
    if clean_key.is_empty() {
        return Ok(YuanbaoSearchResponse {
            success: false,
            query: clean_query.to_string(),
            pages: vec![],
            error: Some("请先配置腾讯云元宝搜索 API Key".to_string()),
            request_id: None,
        });
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {}", e))?;

    let target_cnt = cnt.unwrap_or(0);
    // 腾讯云 SearchPro 接口：极速版/Lite 不支持 Cnt 和 Mode；标准版要求 10/20/30/40/50
    let api_cnt = if target_cnt == 0 {
        0
    } else if target_cnt <= 10 {
        10
    } else if target_cnt <= 20 {
        20
    } else if target_cnt <= 30 {
        30
    } else if target_cnt <= 40 {
        40
    } else {
        50
    };

    let mut body = serde_json::json!({
        "Query": clean_query,
    });

    if api_cnt > 0 {
        if let Some(obj) = body.as_object_mut() {
            obj.insert("Cnt".to_string(), serde_json::Value::Number(api_cnt.into()));
            if let Some(m) = mode {
                if m > 0 {
                    obj.insert("Mode".to_string(), serde_json::Value::Number(m.into()));
                }
            }
        }
    }

    if let Some(fresh) = freshness.as_deref() {
        if !fresh.is_empty() && fresh != "noLimit" {
            if let Some(obj) = body.as_object_mut() {
                obj.insert("Freshness".to_string(), serde_json::Value::String(fresh.to_string()));
            }
        }
    }

    log::info!("发起腾讯云元宝搜索请求: query='{}', cnt={}, body={}", clean_query, api_cnt, body);

    let send_request = |req_body: serde_json::Value| {
        let client_clone = client.clone();
        let key_clone = clean_key.to_string();
        async move {
            client_clone
                .post("https://api.wsa.cloud.tencent.com/SearchPro")
                .header("Authorization", format!("Bearer {}", key_clone))
                .header("Content-Type", "application/json")
                .json(&req_body)
                .send()
                .await
        }
    };

    let res = send_request(body.clone())
        .await
        .map_err(|e| format!("请求腾讯云元宝搜索服务失败: {}", e))?;

    let mut status = res.status();
    let mut res_text = res
        .text()
        .await
        .map_err(|e| format!("读取搜索响应内容失败: {}", e))?;

    // 检查是否因 Cnt 或 Mode 被极速版拒收 (InvalidParameter: illegal Cnt / illegal Mode)
    let needs_lite_retry = res_text.contains("illegal Cnt") || res_text.contains("illegal Mode");
    if needs_lite_retry {
        log::warn!("检测到元宝搜索接口提示参数限制 (如极速版/Lite 不支持 Cnt/Mode)，自动降级无 Cnt 参数重试...");
        let mut lite_body = serde_json::json!({
            "Query": clean_query,
        });
        if let Some(fresh) = freshness.as_deref() {
            if !fresh.is_empty() && fresh != "noLimit" {
                if let Some(obj) = lite_body.as_object_mut() {
                    obj.insert("Freshness".to_string(), serde_json::Value::String(fresh.to_string()));
                }
            }
        }

        if let Ok(retry_res) = send_request(lite_body).await {
            status = retry_res.status();
            if let Ok(retry_text) = retry_res.text().await {
                res_text = retry_text;
            }
        }
    }

    if !status.is_success() {
        log::error!("元宝搜索接口返回错误: HTTP {}, body: {}", status, res_text);
        return Ok(YuanbaoSearchResponse {
            success: false,
            query: clean_query.to_string(),
            pages: vec![],
            error: Some(format!("HTTP {} ({})", status, res_text)),
            request_id: None,
        });
    }

    // 解析 JSON 结果
    let json_val: serde_json::Value = serde_json::from_str(&res_text)
        .map_err(|e| format!("解析元宝搜索响应 JSON 失败: {}, 原始文本: {}", e, res_text))?;

    // 检查是否有 Error 节点
    if let Some(err_node) = json_val
        .get("Response")
        .and_then(|r| r.get("Error"))
        .or_else(|| json_val.get("Error"))
    {
        let err_code = err_node.get("Code").and_then(|c| c.as_str()).unwrap_or("Unknown");
        let err_msg = err_node.get("Message").and_then(|m| m.as_str()).unwrap_or("元宝搜索服务返回未知错误");
        return Ok(YuanbaoSearchResponse {
            success: false,
            query: clean_query.to_string(),
            pages: vec![],
            error: Some(format!("{}: {}", err_code, err_msg)),
            request_id: json_val.get("Response").and_then(|r| r.get("RequestId")).and_then(|id| id.as_str()).map(|s| s.to_string()),
        });
    }

    let request_id = json_val
        .get("Response")
        .and_then(|r| r.get("RequestId"))
        .or_else(|| json_val.get("RequestId"))
        .and_then(|id| id.as_str())
        .map(|s| s.to_string());

    let raw_pages = json_val
        .get("Response")
        .and_then(|r| r.get("Pages"))
        .or_else(|| json_val.get("Pages"))
        .and_then(|p| p.as_array());

    let mut pages: Vec<YuanbaoSearchPage> = Vec::new();

    if let Some(page_arr) = raw_pages {
        for item in page_arr {
            // Pages 可能是字符串化的 JSON，也可能是直接的对象
            let item_obj = if let Some(s) = item.as_str() {
                serde_json::from_str::<serde_json::Value>(s).ok()
            } else if item.is_object() {
                Some(item.clone())
            } else {
                None
            };

            if let Some(obj) = item_obj {
                let title = obj.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let url = obj
                    .get("url")
                    .or_else(|| obj.get("href"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let passage = obj
                    .get("passage")
                    .or_else(|| obj.get("snippet"))
                    .or_else(|| obj.get("content"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let date = obj.get("date").and_then(|v| v.as_str()).map(|s| s.to_string());
                let site = obj.get("site").and_then(|v| v.as_str()).map(|s| s.to_string());
                let score = obj.get("score").and_then(|v| v.as_f64());

                if !title.is_empty() || !passage.is_empty() || !url.is_empty() {
                    pages.push(YuanbaoSearchPage {
                        title,
                        url,
                        passage,
                        date,
                        site,
                        score,
                    });
                }
            }
        }
    }

    if target_cnt > 0 && pages.len() > target_cnt as usize {
        pages.truncate(target_cnt as usize);
    }

    log::info!("元宝搜索解析成功: 命中 {} 条搜索结果", pages.len());

    Ok(YuanbaoSearchResponse {
        success: true,
        query: clean_query.to_string(),
        pages,
        error: None,
        request_id,
    })
}
