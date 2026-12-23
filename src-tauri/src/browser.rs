//! 内置 Chrome 浏览器自动化（Chrome CDP MCP）
//!
//! 通过启动带远程调试端口的本机 Chrome / Edge，并用最小 WebSocket 客户端直连
//! DevTools Protocol，为 AI 对话与本地 MCP 客户端提供打开浏览器、标签页管理、
//! 导航、页面快照、点击、输入、执行 JS、等待与截图能力。

use base64::Engine as _;
use once_cell::sync::Lazy;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU16, Ordering};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::Mutex;

static BROWSER_PORT: AtomicU16 = AtomicU16::new(0);
static ACTIVE_TARGET_ID: Lazy<Mutex<Option<String>>> = Lazy::new(|| Mutex::new(None));
static LAUNCHED_CHILD: Lazy<Mutex<Option<std::process::Child>>> = Lazy::new(|| Mutex::new(None));

const BASE_DEBUG_PORT: u16 = 9333;
const PORT_SCAN_COUNT: u16 = 24;
const CDP_WAIT_SECS: u64 = 60;

fn pretty(value: &Value) -> String {
    serde_json::to_string_pretty(value).unwrap_or_else(|_| value.to_string())
}

// ---------------------------------------------------------------------------
// 浏览器进程与 HTTP 调试端点
// ---------------------------------------------------------------------------

async fn http_request(method: reqwest::Method, url: &str) -> Result<Value, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .no_proxy()
        .build()
        .map_err(|e| format!("初始化本地 HTTP 客户端失败: {e}"))?;
    let resp = client
        .request(method, url)
        .send()
        .await
        .map_err(|e| format!("请求浏览器调试端点失败: {e}"))?;
    let status = resp.status();
    let text = resp.text().await.map_err(|e| format!("读取浏览器响应失败: {e}"))?;
    if !status.is_success() {
        return Err(format!("浏览器调试端点返回 HTTP {}: {}", status.as_u16(), text));
    }
    serde_json::from_str(&text).map_err(|e| format!("解析浏览器响应失败: {e}"))
}

async fn probe_port(port: u16) -> Option<Value> {
    let url = format!("http://127.0.0.1:{port}/json/version");
    match tokio::time::timeout(Duration::from_millis(900), http_request(reqwest::Method::GET, &url)).await {
        Ok(Ok(v)) if v.get("webSocketDebuggerUrl").is_some() || v.get("Browser").is_some() => Some(v),
        _ => None,
    }
}

async fn find_existing_port() -> Option<u16> {
    let cached = BROWSER_PORT.load(Ordering::SeqCst);
    if cached != 0 {
        if probe_port(cached).await.is_some() {
            return Some(cached);
        }
        BROWSER_PORT.store(0, Ordering::SeqCst);
    }
    for offset in 0..PORT_SCAN_COUNT {
        let port = BASE_DEBUG_PORT + offset;
        if probe_port(port).await.is_some() {
            BROWSER_PORT.store(port, Ordering::SeqCst);
            return Some(port);
        }
    }
    None
}

#[cfg(target_os = "linux")]
fn find_in_path(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path) {
        let candidate = dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn find_browser_from_registry() -> Option<PathBuf> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;
    for hive in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
        let root = RegKey::predef(hive);
        for key in [
            "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe",
            "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe",
        ] {
            if let Ok(sub) = root.open_subkey(key) {
                if let Ok(path) = sub.get_value::<String, _>("") {
                    let trimmed = path.trim().trim_matches('"');
                    let candidate = PathBuf::from(trimmed);
                    if candidate.is_file() {
                        return Some(candidate);
                    }
                }
            }
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn find_edgecore_browser() -> Option<PathBuf> {
    for var in ["PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"] {
        let Ok(root) = std::env::var(var) else {
            continue;
        };
        let base = PathBuf::from(&root);
        let direct = base.join("Microsoft").join("Edge").join("Application").join("msedge.exe");
        if direct.is_file() {
            return Some(direct);
        }
        let edge_core = base.join("Microsoft").join("EdgeCore");
        if let Ok(entries) = std::fs::read_dir(&edge_core) {
            let mut versions: Vec<PathBuf> = entries
                .flatten()
                .filter_map(|entry| {
                    let candidate = entry.path().join("msedge.exe");
                    if candidate.is_file() {
                        Some(candidate)
                    } else {
                        None
                    }
                })
                .collect();
            versions.sort();
            if let Some(found) = versions.pop() {
                return Some(found);
            }
        }
    }
    None
}

fn push_candidate(out: &mut Vec<PathBuf>, path: PathBuf) {
    if path.is_file() {
        let key = path.to_string_lossy().to_lowercase();
        if !out.iter().any(|p| p.to_string_lossy().to_lowercase() == key) {
            out.push(path);
        }
    }
}

fn find_chrome_candidates() -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    if let Ok(p) = std::env::var("ADMT_CHROME_PATH") {
        let trimmed = p.trim();
        if !trimmed.is_empty() {
            push_candidate(&mut out, PathBuf::from(trimmed));
        }
    }

    #[cfg(target_os = "windows")]
    {
        let mut roots: Vec<PathBuf> = Vec::new();
        for var in ["PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMW6432", "LOCALAPPDATA"] {
            if let Ok(v) = std::env::var(var) {
                if !v.trim().is_empty() {
                    roots.push(PathBuf::from(v));
                }
            }
        }
        for root in &roots {
            push_candidate(&mut out, root.join("Google/Chrome/Application/chrome.exe"));
            push_candidate(&mut out, root.join("Google/Chrome for Testing/chrome-win64/chrome.exe"));
            push_candidate(&mut out, root.join("Google/Chrome for Testing/chrome-win32/chrome.exe"));
            push_candidate(&mut out, root.join("Google/Chrome for Testing/chrome.exe"));
            push_candidate(&mut out, root.join("Microsoft/Edge/Application/msedge.exe"));
        }
        push_candidate(&mut out, PathBuf::from("C:/Program Files/Google/Chrome/Application/chrome.exe"));
        push_candidate(&mut out, PathBuf::from("C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"));
        push_candidate(&mut out, PathBuf::from("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"));
        push_candidate(&mut out, PathBuf::from("C:/Program Files/Microsoft/Edge/Application/msedge.exe"));
        if let Some(found) = find_browser_from_registry() {
            push_candidate(&mut out, found);
        }
        if let Some(found) = find_edgecore_browser() {
            push_candidate(&mut out, found);
        }
    }

    #[cfg(target_os = "macos")]
    {
        for path in [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ] {
            push_candidate(&mut out, PathBuf::from(path));
        }
    }

    #[cfg(target_os = "linux")]
    {
        for name in [
            "google-chrome",
            "google-chrome-stable",
            "chromium",
            "chromium-browser",
            "microsoft-edge",
            "microsoft-edge-stable",
        ] {
            if let Some(found) = find_in_path(name) {
                push_candidate(&mut out, found);
            }
        }
    }

    out
}

fn pick_free_port() -> Result<u16, String> {
    for offset in 0..PORT_SCAN_COUNT {
        let port = BASE_DEBUG_PORT + offset;
        if std::net::TcpListener::bind(("127.0.0.1", port)).is_ok() {
            return Ok(port);
        }
    }
    Err("未找到可用的 Chrome 调试端口（9333-9356 均被占用），请关闭占用端口的程序后重试".to_string())
}

async fn wait_candidate_ready(port: u16, child: &mut std::process::Child) -> Result<(), String> {
    for _ in 0..140 {
        match child.try_wait() {
            Ok(Some(status)) => return Err(format!("浏览器提前退出（{status}）")),
            Ok(None) => {}
            Err(e) => return Err(format!("检查浏览器进程状态失败: {e}")),
        }
        if probe_port(port).await.is_some() {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(120)).await;
    }
    Err("等待 Chrome 远程调试端口超时（请检查浏览器是否正常打开）".to_string())
}

async fn launch_browser(port: u16) -> Result<(), String> {
    let candidates = find_chrome_candidates();
    if candidates.is_empty() {
        return Err(
            "未找到 Chrome / Edge 浏览器，请安装 Google Chrome 或设置环境变量 ADMT_CHROME_PATH 后重试"
                .to_string(),
        );
    }
    let profile_dir = std::env::temp_dir().join("admt-chrome-profile");
    std::fs::create_dir_all(&profile_dir).map_err(|e| format!("创建浏览器配置目录失败: {e}"))?;

    let mut errors: Vec<String> = Vec::new();
    for exe in candidates {
        let mut cmd = std::process::Command::new(&exe);
        cmd.arg(format!("--remote-debugging-port={port}"))
            .arg("--remote-allow-origins=*")
            .arg(format!("--user-data-dir={}", profile_dir.display()))
            .arg("--no-first-run")
            .arg("--no-default-browser-check")
            .arg("--disable-popup-blocking")
            .arg("--disable-features=Translate,MediaRouter")
            .arg("--new-window");
        cmd.stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());

        match cmd.spawn() {
            Ok(mut child) => match wait_candidate_ready(port, &mut child).await {
                Ok(()) => {
                    *LAUNCHED_CHILD.lock().await = Some(child);
                    BROWSER_PORT.store(port, Ordering::SeqCst);
                    return Ok(());
                }
                Err(e) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    errors.push(format!("{}: {e}", exe.display()));
                }
            },
            Err(e) => errors.push(format!("{}: {e}", exe.display())),
        }
    }
    Err(format!("启动浏览器失败：{}", errors.join("；")))
}

async fn ensure_browser() -> Result<u16, String> {
    if let Some(port) = find_existing_port().await {
        return Ok(port);
    }
    let port = pick_free_port()?;
    launch_browser(port).await?;
    Ok(port)
}

async fn list_pages(port: u16) -> Result<Vec<Value>, String> {
    let url = format!("http://127.0.0.1:{port}/json/list");
    let value = http_request(reqwest::Method::GET, &url).await?;
    Ok(value
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter(|t| t.get("type").and_then(|v| v.as_str()) == Some("page"))
        .collect())
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.as_bytes() {
        let c = *b as char;
        if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '~') {
            out.push(c);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

async fn create_tab(port: u16, url: &str) -> Result<Value, String> {
    let endpoint = format!("http://127.0.0.1:{port}/json/new?{}", percent_encode(url));
    let mut res = http_request(reqwest::Method::PUT, &endpoint).await;
    if res.is_err() {
        res = http_request(reqwest::Method::GET, &endpoint).await;
    }
    let target = res.map_err(|e| format!("创建浏览器标签页失败: {e}"))?;
    if let Some(id) = target.get("id").and_then(|v| v.as_str()) {
        *ACTIVE_TARGET_ID.lock().await = Some(id.to_string());
    }
    Ok(target)
}

async fn pick_page(port: u16, tab_id: Option<&str>) -> Result<Value, String> {
    let pages = list_pages(port).await?;
    if let Some(tid) = tab_id.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        if let Some(page) = pages
            .iter()
            .find(|p| p.get("id").and_then(|v| v.as_str()) == Some(tid))
        {
            *ACTIVE_TARGET_ID.lock().await = Some(tid.to_string());
            return Ok(page.clone());
        }
        return Err(format!("未找到标签页 {tid}，可调用 admt_browser_tabs 查看可用标签页"));
    }
    if pages.is_empty() {
        return create_tab(port, "about:blank").await;
    }
    let active = ACTIVE_TARGET_ID.lock().await.clone();
    let chosen = active
        .as_ref()
        .and_then(|id| {
            pages
                .iter()
                .find(|p| p.get("id").and_then(|v| v.as_str()) == Some(id.as_str()))
        })
        .cloned()
        .unwrap_or_else(|| pages[0].clone());
    if let Some(id) = chosen.get("id").and_then(|v| v.as_str()) {
        *ACTIVE_TARGET_ID.lock().await = Some(id.to_string());
    }
    Ok(chosen)
}

async fn pages_summary(port: u16) -> Result<Value, String> {
    let pages = list_pages(port).await?;
    let active = ACTIVE_TARGET_ID.lock().await.clone();
    let list: Vec<Value> = pages
        .into_iter()
        .map(|p| {
            let id = p.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            json!({
                "id": id,
                "title": p.get("title").and_then(|v| v.as_str()).unwrap_or(""),
                "url": p.get("url").and_then(|v| v.as_str()).unwrap_or(""),
                "active": active.as_deref() == Some(id.as_str()),
            })
        })
        .collect();
    Ok(Value::Array(list))
}

// ---------------------------------------------------------------------------
// 最小 WebSocket 客户端（直连 CDP，不依赖第三方 ws 依赖）
// ---------------------------------------------------------------------------

struct WsClient {
    stream: TcpStream,
    buf: Vec<u8>,
    next_id: u64,
}

impl WsClient {
    async fn connect(ws_url: &str) -> Result<Self, String> {
        let rest = ws_url
            .strip_prefix("ws://")
            .ok_or_else(|| format!("不支持的 WebSocket 地址: {ws_url}"))?;
        let (host_port, path) = match rest.find('/') {
            Some(i) => (&rest[..i], &rest[i..]),
            None => (rest, "/"),
        };
        let stream = tokio::time::timeout(Duration::from_secs(5), TcpStream::connect(host_port))
            .await
            .map_err(|_| "连接浏览器调试端口超时".to_string())?
            .map_err(|e| format!("连接浏览器调试端口失败: {e}"))?;
        let _ = stream.set_nodelay(true);

        let mut client = WsClient {
            stream,
            buf: Vec::new(),
            next_id: 1,
        };
        let key = base64::engine::general_purpose::STANDARD.encode(uuid::Uuid::new_v4().as_bytes());
        let request = format!(
            "GET {path} HTTP/1.1\r\nHost: {host_port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
        );
        client
            .stream
            .write_all(request.as_bytes())
            .await
            .map_err(|e| format!("WebSocket 握手发送失败: {e}"))?;

        let mut header_buf: Vec<u8> = Vec::new();
        let mut tmp = [0u8; 1024];
        let header_end = loop {
            let n = tokio::time::timeout(Duration::from_secs(5), client.stream.read(&mut tmp))
                .await
                .map_err(|_| "WebSocket 握手超时".to_string())?
                .map_err(|e| format!("WebSocket 握手读取失败: {e}"))?;
            if n == 0 {
                return Err("WebSocket 握手连接被关闭".to_string());
            }
            header_buf.extend_from_slice(&tmp[..n]);
            if let Some(pos) = header_buf.windows(4).position(|w| w == b"\r\n\r\n") {
                break pos;
            }
            if header_buf.len() > 16384 {
                return Err("WebSocket 握手响应过大".to_string());
            }
        };
        let head = String::from_utf8_lossy(&header_buf[..header_end]).to_string();
        if !head.starts_with("HTTP/1.1 101") {
            return Err(format!(
                "WebSocket 握手失败: {}",
                head.lines().next().unwrap_or("未知响应")
            ));
        }
        client.buf.extend_from_slice(&header_buf[header_end + 4..]);
        Ok(client)
    }

    async fn write_frame(&mut self, opcode: u8, payload: &[u8]) -> Result<(), String> {
        let mut frame = Vec::with_capacity(payload.len() + 14);
        frame.push(0x80 | (opcode & 0x0f));
        let mask_owner = uuid::Uuid::new_v4();
        let mask = &mask_owner.as_bytes()[..4];
        let len = payload.len();
        if len < 126 {
            frame.push(0x80 | len as u8);
        } else if len <= 65535 {
            frame.push(0x80 | 126);
            frame.extend_from_slice(&(len as u16).to_be_bytes());
        } else {
            frame.push(0x80 | 127);
            frame.extend_from_slice(&(len as u64).to_be_bytes());
        }
        frame.extend_from_slice(mask);
        for (i, b) in payload.iter().enumerate() {
            frame.push(b ^ mask[i % 4]);
        }
        tokio::time::timeout(Duration::from_secs(15), self.stream.write_all(&frame))
            .await
            .map_err(|_| "发送浏览器指令超时".to_string())?
            .map_err(|e| format!("发送浏览器指令失败: {e}"))
    }

    async fn read_exact_bytes(&mut self, n: usize) -> Result<Vec<u8>, String> {
        let mut tmp = [0u8; 8192];
        while self.buf.len() < n {
            let read = tokio::time::timeout(Duration::from_secs(CDP_WAIT_SECS), self.stream.read(&mut tmp))
                .await
                .map_err(|_| "等待浏览器响应超时".to_string())?
                .map_err(|e| format!("读取浏览器响应失败: {e}"))?;
            if read == 0 {
                return Err("浏览器调试连接已关闭".to_string());
            }
            self.buf.extend_from_slice(&tmp[..read]);
        }
        let out = self.buf[..n].to_vec();
        self.buf.drain(..n);
        Ok(out)
    }

    async fn read_frame(&mut self) -> Result<(bool, u8, Vec<u8>), String> {
        let header = self.read_exact_bytes(2).await?;
        let fin = header[0] & 0x80 != 0;
        let opcode = header[0] & 0x0f;
        let masked = header[1] & 0x80 != 0;
        let mut len = (header[1] & 0x7f) as usize;
        if len == 126 {
            let bytes = self.read_exact_bytes(2).await?;
            len = u16::from_be_bytes([bytes[0], bytes[1]]) as usize;
        } else if len == 127 {
            let bytes = self.read_exact_bytes(8).await?;
            let mut arr = [0u8; 8];
            arr.copy_from_slice(&bytes);
            len = u64::from_be_bytes(arr) as usize;
        }
        if len > 64 * 1024 * 1024 {
            return Err("浏览器响应帧过大".to_string());
        }
        let mask = if masked {
            Some(self.read_exact_bytes(4).await?)
        } else {
            None
        };
        let mut payload = if len > 0 {
            self.read_exact_bytes(len).await?
        } else {
            Vec::new()
        };
        if let Some(m) = mask {
            for (i, b) in payload.iter_mut().enumerate() {
                *b ^= m[i % 4];
            }
        }
        Ok((fin, opcode, payload))
    }

    async fn recv_text(&mut self) -> Result<String, String> {
        let mut assembled: Vec<u8> = Vec::new();
        loop {
            let (fin, opcode, payload) = self.read_frame().await?;
            match opcode {
                0x1 | 0x0 => {
                    assembled.extend_from_slice(&payload);
                    if fin {
                        return String::from_utf8(assembled)
                            .map_err(|e| format!("浏览器响应不是合法 UTF-8: {e}"));
                    }
                }
                0x8 => return Err("浏览器调试连接已关闭".to_string()),
                0x9 => {
                    self.write_frame(0xA, &payload).await?;
                }
                0xA => {}
                _ => {}
            }
        }
    }

    async fn call(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id += 1;
        let msg = json!({"id": id, "method": method, "params": params});
        let text = serde_json::to_string(&msg).map_err(|e| e.to_string())?;
        self.write_frame(0x1, text.as_bytes()).await?;
        let deadline = tokio::time::Instant::now() + Duration::from_secs(CDP_WAIT_SECS);
        loop {
            let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
            if remaining.is_zero() {
                return Err(format!("等待浏览器指令 {method} 响应超时"));
            }
            let frame = tokio::time::timeout(remaining, self.recv_text())
                .await
                .map_err(|_| format!("等待浏览器指令 {method} 响应超时"))??;
            let Ok(val) = serde_json::from_str::<Value>(&frame) else {
                continue;
            };
            if val.get("id").and_then(|v| v.as_u64()) != Some(id) {
                continue;
            }
            if let Some(err) = val.get("error") {
                let message = err
                    .get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("未知错误");
                return Err(format!("浏览器指令 {method} 失败: {message}"));
            }
            return Ok(val.get("result").cloned().unwrap_or(Value::Null));
        }
    }
}

async fn connect_page(port: u16, tab_id: Option<&str>) -> Result<WsClient, String> {
    let target = pick_page(port, tab_id).await?;
    let ws_url = target
        .get("webSocketDebuggerUrl")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "标签页缺少 webSocketDebuggerUrl".to_string())?;
    WsClient::connect(ws_url).await
}

async fn evaluate(ws: &mut WsClient, expression: &str, await_promise: bool) -> Result<Value, String> {
    let res = ws
        .call(
            "Runtime.evaluate",
            json!({
                "expression": expression,
                "returnByValue": true,
                "awaitPromise": await_promise,
                "userGesture": true,
            }),
        )
        .await?;
    if let Some(exc) = res.get("exceptionDetails") {
        let desc = exc
            .pointer("/exception/description")
            .and_then(|v| v.as_str())
            .or_else(|| exc.get("text").and_then(|v| v.as_str()))
            .unwrap_or("页面脚本异常");
        return Err(format!("页面脚本执行异常: {desc}"));
    }
    Ok(res.pointer("/result/value").cloned().unwrap_or(Value::Null))
}

async fn evaluate_timeout(
    ws: &mut WsClient,
    expression: &str,
    await_promise: bool,
    secs: u64,
) -> Result<Value, String> {
    match tokio::time::timeout(
        Duration::from_secs(secs),
        evaluate(ws, expression, await_promise),
    )
    .await
    {
        Ok(result) => result,
        Err(_) => Err("页面脚本执行超时".to_string()),
    }
}

async fn page_meta(ws: &mut WsClient) -> Value {
    let res = evaluate_timeout(
        ws,
        "({ title: document.title || '', url: location.href || '' })",
        false,
        5,
    )
    .await
    .unwrap_or(Value::Null);
    json!({
        "title": res.get("title").and_then(|v| v.as_str()).unwrap_or(""),
        "url": res.get("url").and_then(|v| v.as_str()).unwrap_or(""),
    })
}

async fn wait_page_ready(ws: &mut WsClient, timeout_ms: u64) {
    let start = tokio::time::Instant::now();
    let limit = Duration::from_millis(timeout_ms);
    while start.elapsed() < limit {
        if let Ok(v) = evaluate_timeout(ws, "document.readyState || ''", false, 3).await {
            if v.as_str() == Some("complete") {
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(180)).await;
    }
    tokio::time::sleep(Duration::from_millis(250)).await;
}

async fn navigate_url(port: u16, tab_id: Option<&str>, url: &str, wait_ms: u64) -> Result<Value, String> {
    let url = url.trim();
    if url.is_empty() {
        return Err("url 不能为空".to_string());
    }
    let mut ws = connect_page(port, tab_id).await?;
    let _ = ws.call("Page.enable", json!({})).await;
    let res = ws.call("Page.navigate", json!({"url": url})).await?;
    if let Some(err) = res.get("errorText").and_then(|v| v.as_str()) {
        if !err.is_empty() {
            return Err(format!("打开页面失败: {err}（{url}）"));
        }
    }
    tokio::time::sleep(Duration::from_millis(180)).await;
    wait_page_ready(&mut ws, wait_ms).await;
    Ok(page_meta(&mut ws).await)
}

/// 启动或复用受控 Chrome，并在新标签页 / 当前标签页打开指定 URL。
pub async fn open_browser_with_url(
    url: Option<String>,
    new_tab: bool,
    wait_ms: u64,
) -> Result<Value, String> {
    let port = ensure_browser().await?;
    let target_url = url.as_deref().map(|s| s.trim()).filter(|s| !s.is_empty());
    let pages = list_pages(port).await?;

    let meta = if let Some(target) = target_url {
        if new_tab || pages.is_empty() {
            create_tab(port, target).await?;
            let mut ws = connect_page(port, None).await?;
            tokio::time::sleep(Duration::from_millis(180)).await;
            wait_page_ready(&mut ws, wait_ms).await;
            page_meta(&mut ws).await
        } else {
            navigate_url(port, None, target, wait_ms).await?
        }
    } else if new_tab || pages.is_empty() {
        create_tab(port, "about:blank").await?;
        let mut ws = connect_page(port, None).await?;
        page_meta(&mut ws).await
    } else {
        let mut ws = connect_page(port, None).await?;
        let _ = ws.call("Page.bringToFront", json!({})).await;
        page_meta(&mut ws).await
    };

    Ok(json!({
        "ok": true,
        "engine": "Chrome CDP MCP",
        "port": port,
        "title": meta.get("title").cloned().unwrap_or(json!("")),
        "url": meta.get("url").cloned().unwrap_or(json!("")),
        "tabs": pages_summary(port).await?,
    }))
}

fn tab_id_from_args(args: &Value) -> Option<&str> {
    args.get("tabId")
        .and_then(|v| v.as_str())
        .or_else(|| args.get("tab_id").and_then(|v| v.as_str()))
}

fn wait_timeout_from_args(args: &Value) -> u64 {
    args.get("timeoutMs")
        .and_then(|v| v.as_u64())
        .unwrap_or(12000)
        .clamp(1000, 60000)
}

// ---------------------------------------------------------------------------
// MCP 工具入口
// ---------------------------------------------------------------------------

pub async fn browser_tool_open(args: &Value) -> Result<String, String> {
    let url = args
        .get("url")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let new_tab = args
        .get("newTab")
        .and_then(|v| v.as_bool())
        .or_else(|| args.get("new_tab").and_then(|v| v.as_bool()))
        .unwrap_or(url.is_some());
    let wait_ms = wait_timeout_from_args(args);
    let res = open_browser_with_url(url, new_tab, wait_ms).await?;
    Ok(pretty(&res))
}

pub async fn browser_tool_tabs(_args: &Value) -> Result<String, String> {
    let Some(port) = find_existing_port().await else {
        return Ok(pretty(&json!({
            "running": false,
            "port": null,
            "tabs": [],
            "hint": "Chrome 尚未启动，可调用 admt_browser_open 启动受控浏览器"
        })));
    };
    Ok(pretty(&json!({
        "running": true,
        "port": port,
        "tabs": pages_summary(port).await?,
    })))
}

pub async fn browser_tool_navigate(args: &Value) -> Result<String, String> {
    let url = args
        .get("url")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "缺少 url 参数".to_string())?;
    let wait_ms = wait_timeout_from_args(args);
    let port = ensure_browser().await?;
    let meta = navigate_url(port, tab_id_from_args(args), url, wait_ms).await?;
    Ok(pretty(&json!({
        "ok": true,
        "port": port,
        "title": meta.get("title").cloned().unwrap_or(json!("")),
        "url": meta.get("url").cloned().unwrap_or(json!("")),
        "tabs": pages_summary(port).await?,
    })))
}

const SNAPSHOT_JS: &str = r#"(() => {
  const candidates = Array.from(document.querySelectorAll('a,button,input,textarea,select,[role="button"],[role="link"],[role="tab"],[contenteditable="true"]'));
  const elements = [];
  let refIndex = 0;
  for (const el of candidates) {
    if (elements.length >= 160) break;
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    if (rect.width < 2 || rect.height < 2 || style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    if ((tag === 'input' || tag === 'textarea') && type === 'hidden') continue;
    refIndex += 1;
    const ref = String(refIndex);
    el.setAttribute('data-admt-ref', ref);
    const text = String(el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('alt') || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    elements.push({
      ref,
      tag,
      type,
      text,
      placeholder: el.getAttribute('placeholder') || '',
      href: tag === 'a' ? (el.getAttribute('href') || '') : '',
      value: ('value' in el) ? String(el.value || '').slice(0, 80) : '',
      checked: ('checked' in el) ? Boolean(el.checked) : false,
    });
  }
  const bodyText = (document.body ? document.body.innerText : '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return {
    title: document.title || '',
    url: location.href || '',
    text: bodyText.slice(0, 6000),
    truncated: bodyText.length > 6000,
    elements,
  };
})()"#;

pub async fn browser_tool_snapshot(args: &Value) -> Result<String, String> {
    let port = ensure_browser().await?;
    let mut ws = connect_page(port, tab_id_from_args(args)).await?;
    let snap = evaluate(&mut ws, SNAPSHOT_JS, false).await?;
    let mut obj = snap.as_object().cloned().unwrap_or_default();
    obj.insert("port".to_string(), json!(port));
    Ok(pretty(&Value::Object(obj)))
}

fn build_locate_script(
    ref_id: Option<&str>,
    selector: Option<&str>,
    text: Option<&str>,
) -> Result<String, String> {
    if ref_id.is_none() && selector.is_none() && text.is_none() {
        return Err(
            "需要提供 ref、selector 或 text 之一（可先调用 admt_browser_snapshot 获取 ref）".to_string(),
        );
    }
    let r = ref_id
        .map(|s| serde_json::to_string(s).unwrap_or_else(|_| "null".to_string()))
        .unwrap_or_else(|| "null".to_string());
    let sel = selector
        .map(|s| serde_json::to_string(s).unwrap_or_else(|_| "null".to_string()))
        .unwrap_or_else(|| "null".to_string());
    let txt = text
        .map(|s| serde_json::to_string(s).unwrap_or_else(|_| "null".to_string()))
        .unwrap_or_else(|| "null".to_string());
    Ok(format!(
        r#"(() => {{
  const refId = {r};
  const selector = {sel};
  const textQuery = {txt};
  let el = null;
  if (refId) {{
    el = document.querySelector('[data-admt-ref="' + String(refId).replace(/"/g, '\\"') + '"]');
    if (!el) return {{ ok: false, error: '未找到 ref=' + refId + ' 的元素，页面可能已变化，请重新调用 admt_browser_snapshot' }};
  }} else if (selector) {{
    try {{ el = document.querySelector(selector); }} catch (e) {{ return {{ ok: false, error: 'selector 无效: ' + String(e) }}; }}
    if (!el) return {{ ok: false, error: '未找到匹配选择器的元素: ' + selector }};
  }} else if (textQuery) {{
    const nodes = Array.from(document.querySelectorAll('a,button,input,textarea,select,[role="button"],[role="link"],[role="tab"],[contenteditable="true"]'));
    const lower = textQuery.toLowerCase();
    el = nodes.find(n => ((n.innerText || n.value || n.getAttribute('aria-label') || n.getAttribute('placeholder') || '').toLowerCase().includes(lower)));
    if (!el) return {{ ok: false, error: '未找到文本包含「' + textQuery + '」的可交互元素' }};
  }}
  el.scrollIntoView({{ block: 'center', inline: 'center' }});
  const rect = el.getBoundingClientRect();
  return {{
    ok: true,
    tag: el.tagName.toLowerCase(),
    text: String(el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim().slice(0, 80),
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
    width: rect.width,
    height: rect.height,
  }};
}})()"#
    ))
}

pub async fn browser_tool_click(args: &Value) -> Result<String, String> {
    let ref_id = args
        .get("ref")
        .and_then(|v| v.as_str())
        .or_else(|| args.get("elementRef").and_then(|v| v.as_str()));
    let selector = args.get("selector").and_then(|v| v.as_str());
    let text = args.get("text").and_then(|v| v.as_str());
    let script = build_locate_script(ref_id, selector, text)?;
    let port = ensure_browser().await?;
    let mut ws = connect_page(port, tab_id_from_args(args)).await?;
    let located = evaluate(&mut ws, &script, false).await?;
    if located.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        return Err(located
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("未找到目标元素")
            .to_string());
    }
    let x = located.get("x").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let y = located.get("y").and_then(|v| v.as_f64()).unwrap_or(0.0);
    tokio::time::sleep(Duration::from_millis(120)).await;
    ws
        .call("Input.dispatchMouseEvent", json!({"type": "mouseMoved", "x": x, "y": y}))
        .await?;
    ws
        .call(
            "Input.dispatchMouseEvent",
            json!({"type": "mousePressed", "x": x, "y": y, "button": "left", "clickCount": 1}),
        )
        .await?;
    ws
        .call(
            "Input.dispatchMouseEvent",
            json!({"type": "mouseReleased", "x": x, "y": y, "button": "left", "clickCount": 1}),
        )
        .await?;
    tokio::time::sleep(Duration::from_millis(450)).await;
    wait_page_ready(&mut ws, 3000).await;
    let meta = page_meta(&mut ws).await;
    Ok(pretty(&json!({
        "ok": true,
        "clicked": {
            "tag": located.get("tag").cloned().unwrap_or(json!("")),
            "text": located.get("text").cloned().unwrap_or(json!("")),
        },
        "title": meta.get("title").cloned().unwrap_or(json!("")),
        "url": meta.get("url").cloned().unwrap_or(json!("")),
        "hint": "已点击目标；如需确认页面变化请调用 admt_browser_snapshot 重新获取元素 ref",
    })))
}

pub async fn browser_tool_type(args: &Value) -> Result<String, String> {
    let ref_id = args
        .get("ref")
        .and_then(|v| v.as_str())
        .or_else(|| args.get("elementRef").and_then(|v| v.as_str()));
    let selector = args.get("selector").and_then(|v| v.as_str());
    let text = args
        .get("text")
        .and_then(|v| v.as_str())
        .or_else(|| args.get("value").and_then(|v| v.as_str()))
        .ok_or_else(|| "缺少 text 参数".to_string())?;
    let clear = args.get("clear").and_then(|v| v.as_bool()).unwrap_or(true);
    let enter = args
        .get("enter")
        .and_then(|v| v.as_bool())
        .or_else(|| args.get("submit").and_then(|v| v.as_bool()))
        .unwrap_or(false);
    let script = build_locate_script(ref_id, selector, None)?;
    let port = ensure_browser().await?;
    let mut ws = connect_page(port, tab_id_from_args(args)).await?;
    let located = evaluate(&mut ws, &script, false).await?;
    if located.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        return Err(located
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("未找到目标输入元素")
            .to_string());
    }
    let x = located.get("x").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let y = located.get("y").and_then(|v| v.as_f64()).unwrap_or(0.0);
    ws.call("Page.bringToFront", json!({})).await?;
    ws
        .call(
            "Input.dispatchMouseEvent",
            json!({"type": "mousePressed", "x": x, "y": y, "button": "left", "clickCount": 1}),
        )
        .await?;
    ws
        .call(
            "Input.dispatchMouseEvent",
            json!({"type": "mouseReleased", "x": x, "y": y, "button": "left", "clickCount": 1}),
        )
        .await?;
    tokio::time::sleep(Duration::from_millis(100)).await;
    if clear {
        let select_js = r#"(() => {
  const el = document.activeElement;
  if (!el) return false;
  if ('value' in el) {
    try { el.select(); return true; } catch (e) { return false; }
  }
  if (el.isContentEditable) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    if (sel) { sel.removeAllRanges(); sel.addRange(range); return true; }
  }
  return false;
})()"#;
        let _ = evaluate_timeout(&mut ws, select_js, false, 3).await;
    }
    if text.is_empty() && clear {
        ws
            .call(
                "Input.dispatchKeyEvent",
                json!({
                    "type": "keyDown",
                    "key": "Backspace",
                    "code": "Backspace",
                    "windowsVirtualKeyCode": 8,
                    "nativeVirtualKeyCode": 8
                }),
            )
            .await?;
        ws
            .call(
                "Input.dispatchKeyEvent",
                json!({
                    "type": "keyUp",
                    "key": "Backspace",
                    "code": "Backspace",
                    "windowsVirtualKeyCode": 8,
                    "nativeVirtualKeyCode": 8
                }),
            )
            .await?;
    } else if !text.is_empty() {
        ws.call("Input.insertText", json!({"text": text})).await?;
    }
    if enter {
        ws
            .call(
                "Input.dispatchKeyEvent",
                json!({
                    "type": "keyDown",
                    "key": "Enter",
                    "code": "Enter",
                    "text": "\r",
                    "windowsVirtualKeyCode": 13,
                    "nativeVirtualKeyCode": 13
                }),
            )
            .await?;
        ws
            .call(
                "Input.dispatchKeyEvent",
                json!({
                    "type": "keyUp",
                    "key": "Enter",
                    "code": "Enter",
                    "windowsVirtualKeyCode": 13,
                    "nativeVirtualKeyCode": 13
                }),
            )
            .await?;
        tokio::time::sleep(Duration::from_millis(350)).await;
        wait_page_ready(&mut ws, 3000).await;
    } else {
        tokio::time::sleep(Duration::from_millis(120)).await;
    }
    let meta = page_meta(&mut ws).await;
    Ok(pretty(&json!({
        "ok": true,
        "typedChars": text.chars().count(),
        "submitted": enter,
        "target": located.get("tag").cloned().unwrap_or(json!("")),
        "title": meta.get("title").cloned().unwrap_or(json!("")),
        "url": meta.get("url").cloned().unwrap_or(json!("")),
    })))
}

pub async fn browser_tool_eval(args: &Value) -> Result<String, String> {
    let expression = args
        .get("expression")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "缺少 expression 参数".to_string())?;
    let await_promise = args
        .get("awaitPromise")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let port = ensure_browser().await?;
    let mut ws = connect_page(port, tab_id_from_args(args)).await?;
    let result = evaluate(&mut ws, expression, await_promise).await?;
    Ok(pretty(&json!({"ok": true, "result": result})))
}

pub async fn browser_tool_wait(args: &Value) -> Result<String, String> {
    let ms = args.get("ms").and_then(|v| v.as_u64());
    let selector = args.get("selector").and_then(|v| v.as_str());
    let text = args.get("text").and_then(|v| v.as_str());
    let timeout_ms = args
        .get("timeoutMs")
        .and_then(|v| v.as_u64())
        .unwrap_or(10000)
        .clamp(100, 120000);

    if let Some(ms) = ms {
        let dur = ms.min(120000);
        tokio::time::sleep(Duration::from_millis(dur)).await;
        return Ok(pretty(&json!({"ok": true, "waitedMs": dur})));
    }
    if selector.is_none() && text.is_none() {
        return Err("需要提供 ms、selector 或 text 之一".to_string());
    }

    let port = ensure_browser().await?;
    let mut ws = connect_page(port, tab_id_from_args(args)).await?;
    let expression = if let Some(sel) = selector {
        format!(
            "Boolean(document.querySelector({}))",
            serde_json::to_string(sel).unwrap_or_else(|_| "null".to_string())
        )
    } else {
        format!(
            "Boolean(document.body && document.body.innerText && document.body.innerText.includes({}))",
            serde_json::to_string(text.unwrap_or("")).unwrap_or_else(|_| "\"\"".to_string())
        )
    };
    let start = tokio::time::Instant::now();
    loop {
        if start.elapsed().as_millis() as u64 >= timeout_ms {
            return Err(format!("等待条件超时（{timeout_ms}ms），可调用 admt_browser_snapshot 查看当前页面"));
        }
        if let Ok(v) = evaluate_timeout(&mut ws, &expression, false, 5).await {
            if v.as_bool() == Some(true) {
                let meta = page_meta(&mut ws).await;
                return Ok(pretty(&json!({
                    "ok": true,
                    "waitedMs": start.elapsed().as_millis() as u64,
                    "title": meta.get("title").cloned().unwrap_or(json!("")),
                    "url": meta.get("url").cloned().unwrap_or(json!("")),
                })));
            }
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

pub async fn browser_tool_screenshot(args: &Value) -> Result<String, String> {
    let full_page = args
        .get("fullPage")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let port = ensure_browser().await?;
    let mut ws = connect_page(port, tab_id_from_args(args)).await?;
    let mut params = json!({"format": "png", "fromSurface": true});
    if full_page {
        params["captureBeyondViewport"] = json!(true);
    }
    let shot = ws.call("Page.captureScreenshot", params).await?;
    let b64 = shot
        .get("data")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "截图失败：未返回图片数据".to_string())?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| format!("解码截图失败: {e}"))?;
    let fallback = dirs::download_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("ADMT-IMG");
    let dir = crate::conversation_workspace::resolve_artifact_dir(None, fallback).await;
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建截图目录失败: {e}"))?;
    let now = chrono::Local::now();
    let file_name = format!("chrome_{}_{}.png", now.format("%Y%m%d_%H%M%S"), now.timestamp_subsec_millis());
    let path = dir.join(file_name);
    std::fs::write(&path, &bytes).map_err(|e| format!("保存截图失败: {e}"))?;
    let meta = page_meta(&mut ws).await;
    Ok(pretty(&json!({
        "ok": true,
        "path": path.to_string_lossy(),
        "bytes": bytes.len(),
        "title": meta.get("title").cloned().unwrap_or(json!("")),
        "url": meta.get("url").cloned().unwrap_or(json!("")),
    })))
}

pub async fn browser_tool_close(_args: &Value) -> Result<String, String> {
    let Some(port) = find_existing_port().await else {
        return Ok(pretty(&json!({"ok": true, "closed": false, "message": "受控 Chrome 未在运行"})));
    };
    let mut close_note = "已请求 Chrome 关闭".to_string();
    if let Ok(mut ws) = connect_page(port, None).await {
        if let Err(e) = ws.call("Browser.close", json!({})).await {
            close_note = format!("已关闭受控调试连接（{e}）");
        }
    }
    let child_to_kill = LAUNCHED_CHILD.lock().await.take();
    if let Some(mut child) = child_to_kill {
        tokio::time::sleep(Duration::from_millis(300)).await;
        let _ = child.kill();
        let _ = child.wait();
    }
    BROWSER_PORT.store(0, Ordering::SeqCst);
    *ACTIVE_TARGET_ID.lock().await = None;
    Ok(pretty(&json!({"ok": true, "closed": true, "message": close_note})))
}

/// 侧边栏「打开浏览器」按钮：启动 / 唤起受控 Chrome 新标签页。
#[tauri::command]
pub async fn browser_open_window(url: Option<String>) -> Result<Value, String> {
    open_browser_with_url(url, true, 12000).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    #[tokio::test]
    #[ignore]
    async fn smoke_chrome_automation() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { break };
                let mut buf = [0u8; 4096];
                stream.set_read_timeout(Some(Duration::from_millis(300))).ok();
                let n = stream.read(&mut buf).unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let body = if req.starts_with("GET /second") {
                    "<!doctype html><html><head><title>Second Page</title></head><body><h1>Second</h1></body></html>"
                        .to_string()
                } else {
                    "<!doctype html><html><head><title>ADMT Browser Smoke</title></head><body><input id=\"name\" placeholder=\"Your name\"/><button id=\"btn\" onclick=\"document.getElementById('out').innerText='Hello '+document.getElementById('name').value\">Greet</button><div id=\"out\"></div><a href=\"/second\">Second Page</a></body></html>"
                        .to_string()
                };
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = stream.write_all(resp.as_bytes());
            }
        });

        let url = format!("http://{addr}/");
        let opened = open_browser_with_url(Some(url.clone()), true, 8000)
            .await
            .expect("open chrome");
        println!("opened={opened}");

        let tabs = browser_tool_tabs(&json!({})).await.unwrap();
        assert!(tabs.contains("\"running\": true"), "tabs={tabs}");

        let snap = browser_tool_snapshot(&json!({})).await.unwrap();
        assert!(snap.contains("ADMT Browser Smoke"), "snapshot missing title: {snap}");
        assert!(snap.contains("\"ref\""), "snapshot missing elements: {snap}");

        browser_tool_type(&json!({"selector": "#name", "text": "ADMT"}))
            .await
            .unwrap();
        browser_tool_click(&json!({"selector": "#btn"})).await.unwrap();
        let out = browser_tool_eval(&json!({"expression": "document.getElementById('out').innerText"}))
            .await
            .unwrap();
        assert!(out.contains("Hello ADMT"), "unexpected out: {out}");

        let shot = browser_tool_screenshot(&json!({})).await.unwrap();
        assert!(shot.contains("ADMT-IMG"), "screenshot={shot}");
        assert!(shot.contains("\"bytes\": "), "screenshot bytes missing: {shot}");

        browser_tool_navigate(&json!({"url": format!("http://{addr}/second")}))
            .await
            .unwrap();
        let snap2 = browser_tool_snapshot(&json!({})).await.unwrap();
        assert!(snap2.contains("Second Page"), "navigate failed: {snap2}");

        let closed = browser_tool_close(&json!({})).await.unwrap();
        println!("closed={closed}");
    }
}
