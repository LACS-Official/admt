//! WebDAV 自动备份：把「软件设置快照」上传到用户自己的 WebDAV 空间（群晖 / Nextcloud /
//! 坚果云 / Alist 等），并支持列出版本、下载恢复、删除旧版本。
//!
//! 安全约束：
//! - 密码不落明文。用 AES-256-GCM 加密后写入本地配置，密钥由本机指纹派生
//!   （OS + 架构 + 主机名 + 用户名 + 静态盐）。换机或换用户名后旧密码解不开，
//!   需要重新填写——这是有意的，避免配置文件被拷走即泄密。
//! - 前端永远拿不到密码明文，`webdav_get_config` 只回 `hasPassword`。
//! - 默认只接受 https；http 需要用户显式打开 allowInsecureHttp（自建 NAS 常见）。
//! - 远端返回的清单只取 href / 大小 / 时间三个字段，不做任何回显渲染。
//!
//! 目录清单优先读我们自己维护的 `admt-settings-index.json`（PUT 幂等、跨端一致）；
//! 索引缺失时回退 PROPFIND 现场扫描并顺手重建索引。

use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::time::Duration;

const INDEX_FILE: &str = "admt-settings-index.json";
const ENC_SALT: &str = "admt.webdav.v1";

/// 统一的备份文件名校验：只允许 `admt-settings-*.json` 这一种形态。
/// 拒绝路径分隔符、上级目录引用与控制字符 —— 远端清单（索引文件 / PROPFIND）
/// 和前端传参都要过这一关，避免把请求带出配置的远程目录。
fn is_valid_backup_name(name: &str) -> bool {
    name.starts_with("admt-settings-")
        && name.ends_with(".json")
        && name.len() <= 128
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
        && !name.chars().any(|c| c.is_control())
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct WebDavConfig {
    pub enabled: bool,
    pub base_url: String,
    pub username: String,
    pub remote_dir: String,
    /// 0 表示不定时（仅手动 / 启动时）
    pub interval_hours: u32,
    pub keep_versions: u32,
    pub backup_on_start: bool,
    pub allow_insecure_http: bool,
    pub last_backup_at: Option<i64>,
    pub last_backup_status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct StoredConfig {
    #[serde(flatten)]
    config: WebDavConfig,
    /// base64(nonce || AES-256-GCM 密文)
    password_enc: Option<String>,
}

/// 返回给前端的视图：不含密码明文
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WebDavConfigView {
    #[serde(flatten)]
    pub config: WebDavConfig,
    pub has_password: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebDavEntry {
    pub name: String,
    pub size: u64,
    pub modified: String,
}

fn config_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法定位应用数据目录: {}", e))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建应用数据目录失败: {}", e))?;
    Ok(dir.join("webdav_config.json"))
}

fn load_stored(app: &tauri::AppHandle) -> Result<StoredConfig, String> {
    let path = config_path(app)?;
    if !path.exists() {
        return Ok(StoredConfig::default());
    }
    let raw = std::fs::read_to_string(&path).map_err(|e| format!("读取 WebDAV 配置失败: {}", e))?;
    serde_json::from_str(&raw).map_err(|e| format!("解析 WebDAV 配置失败: {}", e))
}

fn save_stored(app: &tauri::AppHandle, cfg: &StoredConfig) -> Result<(), String> {
    let path = config_path(app)?;
    let raw = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    std::fs::write(&path, raw).map_err(|e| format!("写入 WebDAV 配置失败: {}", e))
}

fn view_of(stored: &StoredConfig) -> WebDavConfigView {
    WebDavConfigView {
        config: stored.config.clone(),
        has_password: stored
            .password_enc
            .as_ref()
            .map(|v| !v.is_empty())
            .unwrap_or(false),
    }
}

/// 本机密钥：同一台机器同一用户稳定，换机/换用户名即失效
fn local_key() -> [u8; 32] {
    let hostname = hostname::get()
        .unwrap_or_else(|_| std::ffi::OsString::from("unknown"))
        .to_string_lossy()
        .to_string();
    let user = std::env::var("USERNAME")
        .or_else(|_| std::env::var("USER"))
        .unwrap_or_else(|_| "unknown".to_string());
    let mut hasher = Sha256::new();
    hasher.update(ENC_SALT.as_bytes());
    hasher.update(std::env::consts::OS.as_bytes());
    hasher.update(std::env::consts::ARCH.as_bytes());
    hasher.update(hostname.as_bytes());
    hasher.update(user.as_bytes());
    let digest = hasher.finalize();
    let mut key = [0u8; 32];
    key.copy_from_slice(&digest[..32]);
    key
}

fn encrypt_password(plain: &str) -> Result<String, String> {
    use aes_gcm::aead::{Aead, OsRng};
    use aes_gcm::{AeadCore, Aes256Gcm, KeyInit};
    let cipher = Aes256Gcm::new_from_slice(&local_key()).map_err(|e| e.to_string())?;
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
    let ciphertext = cipher
        .encrypt(&nonce, plain.as_bytes())
        .map_err(|_| "密码加密失败".to_string())?;
    let mut out = nonce.to_vec();
    out.extend_from_slice(&ciphertext);
    Ok(base64::engine::general_purpose::STANDARD.encode(out))
}

fn decrypt_password(enc: &str) -> Result<String, String> {
    use aes_gcm::aead::Aead;
    use aes_gcm::{Aes256Gcm, KeyInit, Nonce};
    let raw = base64::engine::general_purpose::STANDARD
        .decode(enc)
        .map_err(|_| "凭据格式损坏".to_string())?;
    if raw.len() < 13 {
        return Err("凭据格式损坏".to_string());
    }
    let (nonce_bytes, ciphertext) = raw.split_at(12);
    let cipher = Aes256Gcm::new_from_slice(&local_key()).map_err(|e| e.to_string())?;
    let plain = cipher
        .decrypt(Nonce::from_slice(nonce_bytes), ciphertext)
        .map_err(|_| "凭据无法解密（可能换了机器或用户），请重新填写 WebDAV 密码".to_string())?;
    String::from_utf8(plain).map_err(|_| "凭据解码失败".to_string())
}

fn normalize_base(base: &str) -> Result<String, String> {
    let trimmed = base.trim();
    if trimmed.is_empty() {
        return Err("WebDAV 地址不能为空".to_string());
    }
    let lower = trimmed.to_lowercase();
    if lower.starts_with("file://") || lower.starts_with("ftp://") {
        return Err("仅支持 http(s) WebDAV 地址".to_string());
    }
    if !lower.starts_with("http://") && !lower.starts_with("https://") {
        return Err("地址需以 https:// 或 http:// 开头".to_string());
    }
    Ok(trimmed.trim_end_matches('/').to_string())
}

fn join_url(base: &str, segment: &str) -> String {
    let seg = segment.trim_matches('/');
    if seg.is_empty() {
        base.to_string()
    } else {
        format!("{}/{}", base.trim_end_matches('/'), seg)
    }
}

/// 目标目录 URL（已带 remoteDir）
fn target_dir(cfg: &WebDavConfig) -> Result<String, String> {
    let base = normalize_base(&cfg.base_url)?;
    Ok(join_url(&base, &cfg.remote_dir))
}

fn client(cfg: &WebDavConfig) -> Result<reqwest::Client, String> {
    let is_http = cfg.base_url.trim().to_lowercase().starts_with("http://");
    if is_http && !cfg.allow_insecure_http {
        return Err("目标为 http 明文地址。如确实需要（自建 NAS），请先勾选「允许 HTTP 明文传输」".to_string());
    }
    reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("ADMT-WebDAV-Backup/1.0")
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {}", e))
}

fn password_of(stored: &StoredConfig) -> Result<String, String> {
    let enc = stored
        .password_enc
        .as_ref()
        .filter(|v| !v.is_empty())
        .ok_or_else(|| "尚未配置 WebDAV 密码".to_string())?;
    decrypt_password(enc)
}

async fn request(
    cfg: &WebDavConfig,
    password: &str,
    method: reqwest::Method,
    url: &str,
    body: Option<(Vec<u8>, &str)>,
    headers: Vec<(&str, String)>,
) -> Result<reqwest::Response, String> {
    let http = client(cfg)?;
    let mut req = http.request(method, url);
    if !cfg.username.trim().is_empty() {
        req = req.basic_auth(cfg.username.trim(), Some(password));
    }
    for (k, v) in headers {
        req = req.header(k, v);
    }
    if let Some((bytes, mime)) = body {
        req = req.header("Content-Type", mime).body(bytes);
    }
    req.send().await.map_err(|e| format!("请求 WebDAV 失败: {}", e))
}

/// 逐级 MKCOL，已存在（405/301）视为成功
async fn ensure_dir(cfg: &WebDavConfig, password: &str) -> Result<(), String> {
    let base = normalize_base(&cfg.base_url)?;
    let mut current = base.clone();
    for seg in cfg.remote_dir.split('/').filter(|s| !s.trim().is_empty()) {
        current = join_url(&current, seg);
        let resp = request(
            cfg,
            password,
            reqwest::Method::from_bytes(b"MKCOL").map_err(|e| e.to_string())?,
            &current,
            None,
            vec![],
        )
        .await?;
        let status = resp.status();
        if status.is_success() || status.as_u16() == 405 || status.as_u16() == 301 {
            continue;
        }
        return Err(format!("创建远程目录失败: HTTP {}", status.as_u16()));
    }
    Ok(())
}

/// 从 PROPFIND 响应里取本层文件（只取 href / 大小 / 时间）
fn parse_propfind(xml: &str, dir_url: &str) -> Vec<WebDavEntry> {
    fn tag_text(chunk: &str, local: &str) -> Option<String> {
        let markers = [format!(":{}", local), format!("<{}", local)];
        for marker in markers {
            if let Some(pos) = chunk.find(&marker) {
                let rest = &chunk[pos..];
                let open_end = rest.find('>')?;
                let after = &rest[open_end + 1..];
                let close_patterns = [format!("</d:{}>", local), format!("</D:{}>", local), format!("</{}>", local)];
                for cp in close_patterns {
                    if let Some(end) = after.find(&cp) {
                        return Some(after[..end].trim().to_string());
                    }
                }
            }
        }
        None
    }

    let mut out = Vec::new();
    let mut rest = xml;
    while let Some(start) = rest
        .find("<d:response")
        .or_else(|| rest.find("<D:response"))
        .or_else(|| rest.find("<response"))
    {
        let chunk_start = &rest[start..];
        let end = if let Some(i) = chunk_start.find("</d:response>") {
            i + "</d:response>".len()
        } else if let Some(i) = chunk_start.find("</D:response>") {
            i + "</D:response>".len()
        } else if let Some(i) = chunk_start.find("</response>") {
            i + "</response>".len()
        } else {
            chunk_start.len().min(4096)
        }
        .min(chunk_start.len());
        let chunk = &chunk_start[..end];
        rest = &chunk_start[end..];

        let Some(href) = tag_text(chunk, "href") else {
            continue;
        };
        if href.ends_with('/') {
            continue;
        }
        let name = href
            .trim_end_matches('/')
            .rsplit('/')
            .next()
            .unwrap_or("")
            .to_string();
        if name.is_empty() || name == INDEX_FILE {
            continue;
        }
        // 过滤掉自身目录
        if dir_url.ends_with(&name) {
            continue;
        }
        let size = tag_text(chunk, "getcontentlength")
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(0);
        let modified = tag_text(chunk, "getlastmodified").unwrap_or_default();
        if !is_valid_backup_name(&name) {
            continue;
        }
        out.push(WebDavEntry { name, size, modified });
    }
    out.sort_by(|a, b| b.name.cmp(&a.name));
    out.dedup_by(|a, b| a.name == b.name);
    out
}

async fn read_index(cfg: &WebDavConfig, password: &str) -> Result<Option<Vec<WebDavEntry>>, String> {
    let url = join_url(&target_dir(cfg)?, INDEX_FILE);
    let resp = request(cfg, password, reqwest::Method::GET, &url, None, vec![]).await?;
    if resp.status().as_u16() == 404 {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Ok(None);
    }
    let text = resp.text().await.unwrap_or_default();
    let parsed = match serde_json::from_str::<Vec<WebDavEntry>>(&text) {
        Ok(v) => v,
        // 解析失败当作「索引不可用」，让调用方回退到 PROPFIND 现场扫描
        Err(_) => return Ok(None),
    };
    let mut entries = parsed;
    // 索引文件来自远端，可能被篡改或由其他客户端写入非法名，读入后仍需过一遍校验
    let before = entries.len();
    entries.retain(|e| is_valid_backup_name(&e.name));
    // 整份清单都被判为非法时同样回退现场扫描，避免把「被篡改」当成「没有备份」
    if before > 0 && entries.is_empty() {
        return Ok(None);
    }
    Ok(Some(entries))
}

async fn write_index(
    cfg: &WebDavConfig,
    password: &str,
    entries: &[WebDavEntry],
) -> Result<(), String> {
    let url = join_url(&target_dir(cfg)?, INDEX_FILE);
    let body = serde_json::to_vec_pretty(entries).map_err(|e| e.to_string())?;
    let resp = request(
        cfg,
        password,
        reqwest::Method::PUT,
        &url,
        Some((body, "application/json")),
        vec![],
    )
    .await?;
    if resp.status().is_success() {
        Ok(())
    } else {
        Err(format!("写入远端索引失败: HTTP {}", resp.status().as_u16()))
    }
}

/// 列出远端目录：优先索引，缺失时 PROPFIND 现场扫描并重建索引
async fn list_remote(cfg: &WebDavConfig, password: &str) -> Result<Vec<WebDavEntry>, String> {
    if let Some(index) = read_index(cfg, password).await? {
        let mut index = index;
        index.sort_by(|a, b| b.name.cmp(&a.name));
        return Ok(index);
    }

    let dir = target_dir(cfg)?;
    let resp = request(
        cfg,
        password,
        reqwest::Method::from_bytes(b"PROPFIND").map_err(|e| e.to_string())?,
        &dir,
        Some((br#"<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>"#.to_vec(), "application/xml")),
        vec![("Depth", "1".to_string())],
    )
    .await?;
    if !resp.status().is_success() && resp.status().as_u16() != 207 {
        return Err(format!("读取远程目录失败: HTTP {}", resp.status().as_u16()));
    }
    let xml = resp.text().await.unwrap_or_default();
    let entries = parse_propfind(&xml, &dir);
    if !entries.is_empty() {
        let _ = write_index(cfg, password, &entries).await;
    }
    Ok(entries)
}

#[tauri::command]
pub async fn webdav_get_config(app: tauri::AppHandle) -> Result<WebDavConfigView, String> {
    Ok(view_of(&load_stored(&app)?))
}

/// 保存配置。password 传 None 表示「保持原密码」，传 Some("") 表示清除
#[tauri::command]
pub async fn webdav_save_config(
    app: tauri::AppHandle,
    config: WebDavConfig,
    password: Option<String>,
) -> Result<WebDavConfigView, String> {
    let mut stored = load_stored(&app)?;
    match password {
        Some(p) if p.is_empty() => stored.password_enc = None,
        Some(p) => stored.password_enc = Some(encrypt_password(&p)?),
        None => {}
    }
    stored.config = config;
    stored.config.base_url = stored.config.base_url.trim().to_string();
    stored.config.remote_dir = stored.config.remote_dir.trim().trim_matches('/').to_string();
    save_stored(&app, &stored)?;
    Ok(view_of(&stored))
}

/// 测试连接：确保目录存在 + PROPFIND 可读，返回一句人话
#[tauri::command]
pub async fn webdav_test_connection(app: tauri::AppHandle) -> Result<String, String> {
    let stored = load_stored(&app)?;
    if stored.config.base_url.trim().is_empty() {
        return Err("请先填写 WebDAV 地址".to_string());
    }
    let password = password_of(&stored)?;
    ensure_dir(&stored.config, &password).await?;
    let entries = list_remote(&stored.config, &password).await?;
    Ok(format!(
        "连接成功，目录内已有 {} 个备份文件",
        entries.len()
    ))
}

#[tauri::command]
pub async fn webdav_upload_backup(
    app: tauri::AppHandle,
    file_name: String,
    content: String,
) -> Result<WebDavEntry, String> {
    if !is_valid_backup_name(&file_name) || file_name == INDEX_FILE {
        return Err("备份文件名不合规".to_string());
    }
    if content.len() > 8 * 1024 * 1024 {
        return Err("设置快照过大（超过 8MB），请检查是否混入了日志数据".to_string());
    }
    let stored = load_stored(&app)?;
    let password = password_of(&stored)?;
    ensure_dir(&stored.config, &password).await?;

    let url = join_url(&target_dir(&stored.config)?, &file_name);
    let resp = request(
        &stored.config,
        &password,
        reqwest::Method::PUT,
        &url,
        Some((content.clone().into_bytes(), "application/json")),
        vec![],
    )
    .await?;
    if !resp.status().is_success() {
        return Err(format!("上传失败: HTTP {}", resp.status().as_u16()));
    }

    let entry = WebDavEntry {
        name: file_name.clone(),
        size: content.len() as u64,
        modified: chrono::Utc::now().to_rfc3339(),
    };

    // 维护索引 + 按保留份数裁剪旧版本
    let mut entries = list_remote(&stored.config, &password).await?;
    entries.retain(|e| e.name != file_name);
    entries.push(entry.clone());
    entries.sort_by(|a, b| b.name.cmp(&a.name));

    let keep = stored.config.keep_versions.max(1) as usize;
    while entries.len() > keep {
        let old = entries.pop().unwrap();
        let old_url = join_url(&target_dir(&stored.config)?, &old.name);
        let deleted = match request(
            &stored.config,
            &password,
            reqwest::Method::DELETE,
            &old_url,
            None,
            vec![],
        )
        .await
        {
            Ok(resp) => resp.status().is_success() || resp.status().as_u16() == 404,
            Err(_) => false,
        };
        if !deleted {
            // 删除失败时保留索引条目，避免远端文件仍在但索引丢失
            entries.push(old);
            entries.sort_by(|a, b| b.name.cmp(&a.name));
            break;
        }
    }

    write_index(&stored.config, &password, &entries).await?;

    let mut stored = stored;
    stored.config.last_backup_at = Some(chrono::Utc::now().timestamp());
    stored.config.last_backup_status = Some(format!("成功上传 {}", file_name));
    save_stored(&app, &stored)?;

    Ok(entry)
}

#[tauri::command]
pub async fn webdav_list_backups(app: tauri::AppHandle) -> Result<Vec<WebDavEntry>, String> {
    let stored = load_stored(&app)?;
    let password = password_of(&stored)?;
    list_remote(&stored.config, &password).await
}

#[tauri::command]
pub async fn webdav_download_backup(
    app: tauri::AppHandle,
    file_name: String,
) -> Result<String, String> {
    // 索引文件由插件自己维护，不对外提供下载/删除入口
    if !is_valid_backup_name(&file_name) || file_name == INDEX_FILE {
        return Err("非法文件名".to_string());
    }
    let stored = load_stored(&app)?;
    let password = password_of(&stored)?;
    let url = join_url(&target_dir(&stored.config)?, &file_name);
    let resp = request(&stored.config, &password, reqwest::Method::GET, &url, None, vec![]).await?;
    if resp.status().as_u16() == 404 {
        return Err("该备份已不存在，可能被其他设备清理".to_string());
    }
    if !resp.status().is_success() {
        return Err(format!("下载失败: HTTP {}", resp.status().as_u16()));
    }
    let text = resp.text().await.map_err(|e| format!("读取备份内容失败: {}", e))?;
    if text.len() > 8 * 1024 * 1024 {
        return Err("备份内容异常（超过 8MB）".to_string());
    }
    Ok(text)
}

#[tauri::command]
pub async fn webdav_delete_backup(app: tauri::AppHandle, file_name: String) -> Result<(), String> {
    // 索引文件由插件自己维护，不对外提供下载/删除入口
    if !is_valid_backup_name(&file_name) || file_name == INDEX_FILE {
        return Err("非法文件名".to_string());
    }
    let stored = load_stored(&app)?;
    let password = password_of(&stored)?;
    let url = join_url(&target_dir(&stored.config)?, &file_name);
    let resp = request(&stored.config, &password, reqwest::Method::DELETE, &url, None, vec![]).await?;
    if !resp.status().is_success() && resp.status().as_u16() != 404 {
        return Err(format!("删除失败: HTTP {}", resp.status().as_u16()));
    }
    let mut entries = list_remote(&stored.config, &password).await?;
    entries.retain(|e| e.name != file_name);
    write_index(&stored.config, &password, &entries).await?;
    Ok(())
}

/// 记录一次自动备份的结果（不触发上传，供前端调度器回报状态）
#[tauri::command]
pub async fn webdav_record_backup(
    app: tauri::AppHandle,
    success: bool,
    message: String,
) -> Result<WebDavConfigView, String> {
    let mut stored = load_stored(&app)?;
    stored.config.last_backup_status = Some(message);
    if success {
        stored.config.last_backup_at = Some(chrono::Utc::now().timestamp());
    }
    save_stored(&app, &stored)?;
    Ok(view_of(&stored))
}
