//! ROM 检索与下载目录服务（供 MCP 工具调用）。
//!
//! 数据来源：
//! - 小米 / Redmi / POCO：XiaomiFirmwareUpdater 社区索引 `latest.yml`（多镜像按序回退）
//! - OPPO / 一加 / realme / AOSP / 移植项目：内置静态库 `rom_static.json`
//!
//! 设计约束：不静默返回空结果；在线索引失败且无静态命中时返回明确错误并附带失败原因。

use futures_util::StreamExt;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

const XIAOMI_INDEX_URLS: [&str; 5] = [
    "https://testingcf.jsdelivr.net/gh/XiaomiFirmwareUpdater/miui-updates-tracker@master/data/latest.yml",
    "https://gcore.jsdelivr.net/gh/XiaomiFirmwareUpdater/miui-updates-tracker@master/data/latest.yml",
    "https://cdn.jsdelivr.net/gh/XiaomiFirmwareUpdater/miui-updates-tracker@master/data/latest.yml",
    "https://fastly.jsdelivr.net/gh/XiaomiFirmwareUpdater/miui-updates-tracker@master/data/latest.yml",
    "https://raw.githubusercontent.com/XiaomiFirmwareUpdater/miui-updates-tracker/master/data/latest.yml",
];

const INDEX_TTL: Duration = Duration::from_secs(600);
const ROM_STATIC_JSON: &str = include_str!("rom_static.json");

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RomEntry {
    #[serde(default)]
    pub brand: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub codename: String,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub android: String,
    #[serde(default)]
    pub branch: String,
    #[serde(default)]
    pub method: String,
    #[serde(default)]
    pub date: String,
    #[serde(default)]
    pub size: String,
    #[serde(default)]
    pub link: String,
    #[serde(default)]
    pub md5: String,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub description: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RomSearchResult {
    pub count: usize,
    pub items: Vec<RomEntry>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RomDownloadResult {
    pub path: String,
    pub file_name: String,
    pub size: u64,
    pub url: String,
}

static XIAOMI_INDEX_CACHE: Lazy<Mutex<Option<(Instant, Vec<RomEntry>)>>> =
    Lazy::new(|| Mutex::new(None));

fn http_client(timeout_secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent("ADMT-ROM-Center/1.6 (+https://github.com/LACS-Official/admt)")
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {e}"))
}

fn unquote(raw: &str) -> String {
    let v = raw.trim();
    if v.len() >= 2 {
        let bytes = v.as_bytes();
        let first = bytes[0];
        let last = bytes[bytes.len() - 1];
        if (first == b'\'' && last == b'\'') || (first == b'"' && last == b'"') {
            return v[1..v.len() - 1].replace("''", "'").to_string();
        }
    }
    v.to_string()
}

fn flush_yaml_item(map: &mut HashMap<String, String>, out: &mut Vec<RomEntry>) {
    if map.is_empty() {
        return;
    }
    let mut take = |k: &str| map.remove(k).unwrap_or_default();
    let codename = take("codename").to_lowercase();
    let link = take("link");
    if codename.is_empty() || link.is_empty() {
        map.clear();
        return;
    }
    let method = match take("method").as_str() {
        "Fastboot" => "Fastboot".to_string(),
        _ => "Recovery".to_string(),
    };
    out.push(RomEntry {
        brand: "xiaomi".to_string(),
        name: take("name"),
        codename,
        version: take("version"),
        android: take("android"),
        branch: {
            let b = take("branch");
            if b.is_empty() { "Stable".to_string() } else { b }
        },
        method,
        date: take("date"),
        size: take("size"),
        link,
        md5: take("md5"),
        source: "xiaomi-index".to_string(),
        tags: Vec::new(),
        description: String::new(),
    });
    map.clear();
}

/// 解析 XiaomiFirmwareUpdater `latest.yml`（顶层为对象数组，字段均为单行标量）。
fn parse_xiaomi_yaml(text: &str) -> Vec<RomEntry> {
    let mut out = Vec::new();
    let mut current: HashMap<String, String> = HashMap::new();
    for line in text.lines() {
        let trimmed = line.trim_end();
        if trimmed.trim().is_empty() || trimmed.trim_start().starts_with('#') {
            continue;
        }
        let is_new_item = trimmed.starts_with("- ");
        let body = if is_new_item {
            flush_yaml_item(&mut current, &mut out);
            trimmed[2..].trim()
        } else {
            trimmed.trim_start()
        };
        if let Some((k, v)) = body.split_once(':') {
            let key = k.trim();
            if key.is_empty() || key.contains(' ') {
                continue;
            }
            current.insert(key.to_string(), unquote(v));
        }
    }
    flush_yaml_item(&mut current, &mut out);
    out
}

async fn fetch_xiaomi_index() -> Result<Vec<RomEntry>, String> {
    {
        let guard = XIAOMI_INDEX_CACHE.lock().await;
        if let Some((at, items)) = guard.as_ref() {
            if at.elapsed() < INDEX_TTL {
                return Ok(items.clone());
            }
        }
    }

    let client = http_client(30)?;
    let mut failures: Vec<String> = Vec::new();
    let mut parsed: Vec<RomEntry> = Vec::new();

    for url in XIAOMI_INDEX_URLS {
        match client.get(url).send().await {
            Ok(resp) if resp.status().is_success() => match resp.text().await {
                Ok(text) if text.len() > 1000 => {
                    let items = parse_xiaomi_yaml(&text);
                    if items.is_empty() {
                        failures.push(format!("{}: 解析到 0 条记录", host_of(url)));
                    } else {
                        parsed = items;
                        break;
                    }
                }
                Ok(_) => failures.push(format!("{}: 返回内容过短", host_of(url))),
                Err(e) => failures.push(format!("{}: 读取响应失败 {e}", host_of(url))),
            },
            Ok(resp) => failures.push(format!("{}: HTTP {}", host_of(url), resp.status())),
            Err(e) => failures.push(format!("{}: {e}", host_of(url))),
        }
    }

    if parsed.is_empty() {
        return Err(if failures.is_empty() {
            "小米 ROM 索引不可用".to_string()
        } else {
            failures.join("；")
        });
    }

    let mut guard = XIAOMI_INDEX_CACHE.lock().await;
    *guard = Some((Instant::now(), parsed.clone()));
    Ok(parsed)
}

fn host_of(url: &str) -> &str {
    url.split("://")
        .nth(1)
        .and_then(|s| s.split('/').next())
        .unwrap_or(url)
}

fn static_roms() -> Vec<RomEntry> {
    serde_json::from_str::<Vec<RomEntry>>(ROM_STATIC_JSON).unwrap_or_default()
}

fn matches_method(item_method: &str, filter: &str) -> bool {
    let f = filter.trim().to_lowercase();
    if f.is_empty() || f == "all" {
        return true;
    }
    let m = item_method.to_lowercase();
    if f == "recovery" || f == "卡刷" {
        return m == "recovery";
    }
    if f == "fastboot" || f == "线刷" {
        return m == "fastboot";
    }
    m == f
}

fn matches_query(item: &RomEntry, tokens: &[String]) -> bool {
    if tokens.is_empty() {
        return true;
    }
    let haystack = format!(
        "{} {} {} {} {} {}",
        item.name, item.codename, item.version, item.branch, item.android, item.brand
    )
    .to_lowercase();
    tokens.iter().all(|t| haystack.contains(t))
}

fn matches_codename(item: &RomEntry, code: &str) -> bool {
    if code.is_empty() {
        return true;
    }
    let c = item.codename.to_lowercase();
    let target = code.to_lowercase();
    c == target || c.starts_with(&format!("{target}_")) || c.contains(&target)
}

/// 按条件检索 ROM 列表。`brand` 为空或 `all` 时同时检索小米在线索引与内置静态库。
pub async fn search_roms(
    query: Option<&str>,
    codename: Option<&str>,
    brand: Option<&str>,
    version: Option<&str>,
    method: Option<&str>,
    limit: Option<usize>,
) -> Result<RomSearchResult, String> {
    let brand_filter = brand.unwrap_or("all").trim().to_lowercase();
    let code = codename.unwrap_or("").trim().to_lowercase();
    let version_filter = version.unwrap_or("").trim().to_lowercase();
    let method_filter = method.unwrap_or("all");
    let tokens: Vec<String> = query
        .unwrap_or("")
        .to_lowercase()
        .split_whitespace()
        .map(|s| s.to_string())
        .collect();
    let limit = limit.unwrap_or(20).clamp(1, 100);

    let include_xiaomi = brand_filter.is_empty() || brand_filter == "all" || brand_filter == "xiaomi";
    let include_static = brand_filter.is_empty() || brand_filter != "xiaomi";

    let mut candidates: Vec<RomEntry> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();

    if include_xiaomi {
        match fetch_xiaomi_index().await {
            Ok(items) => candidates.extend(items),
            Err(err) => warnings.push(format!("小米在线索引获取失败: {err}")),
        }
    }
    if include_static {
        let statics = static_roms();
        for item in statics {
            if brand_filter.is_empty() || brand_filter == "all" || item.brand.to_lowercase() == brand_filter {
                candidates.push(item);
            }
        }
    }

    if include_xiaomi && warnings.iter().any(|w| w.contains("小米在线索引获取失败"))
        && candidates.is_empty()
    {
        return Err(warnings.join("；"));
    }

    let mut filtered: Vec<RomEntry> = candidates
        .into_iter()
        .filter(|item| {
            matches_codename(item, &code)
                && matches_query(item, &tokens)
                && (version_filter.is_empty() || item.version.to_lowercase().contains(&version_filter))
                && matches_method(&item.method, method_filter)
                && item.link.starts_with("http")
        })
        .collect();

    filtered.sort_by(|a, b| {
        b.date
            .cmp(&a.date)
            .then_with(|| b.version.cmp(&a.version))
            .then_with(|| a.codename.cmp(&b.codename))
    });

    let count = filtered.len();
    filtered.truncate(limit);
    Ok(RomSearchResult {
        count,
        items: filtered,
        warnings,
    })
}

fn sanitize_file_name(raw: &str) -> String {
    let base = raw
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .trim();
    let cleaned: String = base
        .chars()
        .map(|c| if "<>:\"/\\|?*\0".contains(c) || c.is_control() { '_' } else { c })
        .collect();
    let cleaned = cleaned.trim_matches('.');
    if cleaned.is_empty() {
        "rom.zip".to_string()
    } else {
        cleaned.to_string()
    }
}

fn derive_file_name(url: &str) -> String {
    let no_query = url.split(['?', '#']).next().unwrap_or(url);
    let last = no_query.rsplit('/').next().unwrap_or("");
    let decoded = last.replace("%20", " ").replace("%28", "(").replace("%29", ")");
    if decoded.is_empty() || !decoded.contains('.') {
        "rom.zip".to_string()
    } else {
        sanitize_file_name(&decoded)
    }
}

fn default_rom_dir(app: Option<&tauri::AppHandle>) -> PathBuf {
    if let Some(handle) = app {
        use tauri::Manager;
        if let Ok(dir) = handle.path().download_dir() {
            return dir.join("ADMT-ROM");
        }
    }
    if let Some(dir) = dirs::download_dir() {
        return dir.join("ADMT-ROM");
    }
    std::env::temp_dir().join("ADMT-ROM")
}

fn unique_path(dir: &Path, file_name: &str) -> PathBuf {
    let candidate = dir.join(file_name);
    if !candidate.exists() {
        return candidate;
    }
    let path = Path::new(file_name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("rom");
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("");
    for index in 1..10_000 {
        let name = if ext.is_empty() {
            format!("{stem}({index})")
        } else {
            format!("{stem}({index}).{ext}")
        };
        let candidate = dir.join(name);
        if !candidate.exists() {
            return candidate;
        }
    }
    dir.join(format!("{stem}-{}.{ext}", chrono::Local::now().timestamp()))
}

/// 下载 ROM 到本地并返回文件路径。文件流式写盘，先写 `.part` 再原子改名。
pub async fn download_rom_file(
    app: Option<&tauri::AppHandle>,
    url: &str,
    file_name: Option<&str>,
    save_dir: Option<&str>,
) -> Result<RomDownloadResult, String> {
    let url = url.trim();
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("下载地址需以 http:// 或 https:// 开头".to_string());
    }

    let dir = match save_dir.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        Some(custom) => PathBuf::from(custom),
        None => default_rom_dir(app),
    };
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| format!("创建下载目录失败 ({}): {e}", dir.display()))?;

    let desired_name = match file_name.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        Some(name) => sanitize_file_name(name),
        None => derive_file_name(url),
    };
    let target = unique_path(&dir, &desired_name);
    // 并发下载同一文件时各自使用独立的临时文件，避免互相覆盖同一个 .part
    let unique_token = format!(
        "{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    );
    let part = target.with_extension(format!(
        "{}-{}.part",
        target.extension().and_then(|s| s.to_str()).unwrap_or("tmp"),
        unique_token
    ));

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .user_agent("ADMT-ROM-Center/1.6 (+https://github.com/LACS-Official/admt)")
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {e}"))?;

    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("发起下载请求失败: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("下载失败: HTTP {}", resp.status()));
    }

    let mut file = tokio::fs::File::create(&part)
        .await
        .map_err(|e| format!("创建临时文件失败: {e}"))?;
    let mut size: u64 = 0;
    let mut stream = resp.bytes_stream();
    let result: Result<(), String> = async {
        use tokio::io::AsyncWriteExt;
        const CHUNK_TIMEOUT: Duration = Duration::from_secs(60);
        loop {
            let chunk = match tokio::time::timeout(CHUNK_TIMEOUT, stream.next()).await {
                Ok(Some(chunk)) => chunk,
                Ok(None) => break,
                Err(_) => {
                    return Err(
                        "下载超时：60 秒未收到新的数据，请检查网络连接后重试".to_string(),
                    );
                }
            };
            let bytes = chunk.map_err(|e| format!("下载中断: {e}"))?;
            file.write_all(&bytes)
                .await
                .map_err(|e| format!("写入下载文件失败: {e}"))?;
            size += bytes.len() as u64;
        }
        file.flush()
            .await
            .map_err(|e| format!("刷新下载文件失败: {e}"))?;
        Ok(())
    }
    .await;

    if let Err(err) = result {
        drop(file);
        let _ = tokio::fs::remove_file(&part).await;
        return Err(err);
    }
    drop(file);

    if size == 0 {
        let _ = tokio::fs::remove_file(&part).await;
        return Err("下载完成但文件为空（0 字节）".to_string());
    }

    tokio::fs::rename(&part, &target)
        .await
        .map_err(|e| format!("重命名下载文件失败: {e}"))?;

    Ok(RomDownloadResult {
        path: target.to_string_lossy().into_owned(),
        file_name: target
            .file_name()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default(),
        size,
        url: url.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_xiaomi_yaml_blocks() {
        let sample = "- android: '4.2'\n  branch: Stable\n  codename: HM2013022\n  date: 2015-03-26\n  link: https://cdn.example/a.zip\n  md5: abc\n  method: Recovery\n  name: Redmi 1 China\n  size: 315.9 MB\n  version: JHACNBH22.0\n- android: '14'\n  codename: houji\n  link: https://cdn.example/b.tgz\n  method: Fastboot\n  name: Xiaomi 14\n  version: OS1.0\n";
        let items = parse_xiaomi_yaml(sample);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].codename, "hm2013022");
        assert_eq!(items[0].name, "Redmi 1 China");
        assert_eq!(items[0].android, "4.2");
        assert_eq!(items[1].method, "Fastboot");
        assert_eq!(items[1].version, "OS1.0");
    }

    #[test]
    fn derives_and_sanitizes_file_names() {
        assert_eq!(derive_file_name("https://x/y/miui_HOUJI_OS1.zip?sign=1"), "miui_HOUJI_OS1.zip");
        assert_eq!(sanitize_file_name("../a/b:c.zip"), "b_c.zip");
        assert_eq!(derive_file_name("https://x/y/download?id=1"), "rom.zip");
    }

    #[test]
    fn static_library_is_parseable() {
        let items = static_roms();
        assert!(!items.is_empty());
        assert!(items.iter().any(|i| i.brand == "oppo"));
    }
}
