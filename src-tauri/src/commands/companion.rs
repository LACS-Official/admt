//! 设备互联中心：局域网发现 ADMTCompanion + 右下角悬浮窗口
//!
//! 双端互联发现（同一 Wi-Fi 即可）：
//! - UDP 广播（主路径）：向 255.255.255.255:41234 发 `ADMT_DISCOVER?`，
//!   对端以 `ADMT_PEER|1|<role>|<name>|<ports>` 单播应答。桌面与安卓均实现
//!   探测 + 应答，互为可见，无需手动配 IP。
//! - TCP 端口扫描（兼容回退）：扫描 /24 子网的 8989/8888/9091，对开放端口
//!   请求 `GET /api/auth_challenge`，兼容尚未支持 UDP 发现的旧版安卓端。

use std::collections::BTreeMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, ToSocketAddrs, UdpSocket};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use futures_util::stream::{FuturesUnordered, StreamExt};
use serde::Serialize;
use tauri::{AppHandle, Manager, PhysicalPosition, WebviewUrl};
use tauri_plugin_global_shortcut::GlobalShortcutExt;

/// 与 companionService 的服务端口定义保持一致
const SERVICE_PORTS: [u16; 3] = [8989, 8888, 9091];
const CONNECT_TIMEOUT: Duration = Duration::from_millis(300);
const CONFIRM_TIMEOUT: Duration = Duration::from_millis(800);

/// 双端发现 UDP 端口（与安卓端 LanDiscovery 保持一致）
const DISCOVERY_PORT: u16 = 41234;
const DISCOVERY_PROBE: &[u8] = b"ADMT_DISCOVER?";
const DISCOVERY_REPLY_PREFIX: &str = "ADMT_PEER|1|";

const WINDOW_LABEL: &str = "companion";
const WINDOW_W: f64 = 380.0;
const WINDOW_H: f64 = 290.0;
const EDGE_MARGIN: i32 = 16;

#[derive(Serialize, Clone)]
pub struct DiscoveredDevice {
    pub ip: String,
    pub ports: Vec<u16>,
    /// 设备名（UDP 发现时由对端自报；TCP 扫描发现的设备可能为空）
    pub name: Option<String>,
    /// 发现来源：udp / tcp / both
    pub source: String,
}

fn local_ipv4() -> Option<Ipv4Addr> {
    route_local_ipv4("8.8.8.8:80").or_else(|| route_local_ipv4("224.0.0.1:8080"))
}

/// 通过 UDP connect（不实际发包）确定默认路由出口的本机 IPv4。
/// 目标为链路本地组播地址 224.0.0.1 时，即使无外网也能拿到局域网网卡 IP。
fn route_local_ipv4(target: &str) -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect(target).ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(v4) => Some(v4),
        _ => None,
    }
}

/// 收集本机所有「私网」IPv4（多网卡 / 虚拟网卡 / VPN 场景），按 /24 子网去重，
/// 用于对每个候选子网分别做 UDP 探测 + TCP 扫描，显著降低「搜索不到设备」的概率。
fn local_ipv4_candidates() -> Vec<Ipv4Addr> {
    let mut out: Vec<Ipv4Addr> = Vec::new();
    // 默认路由 + 常见 DNS + 链路本地/SSDP 组播，覆盖无外网、VPN、多出口等情况
    for target in [
        "8.8.8.8:80",
        "1.1.1.1:80",
        "224.0.0.1:8080",
        "239.255.255.250:1900",
    ] {
        if let Some(ip) = route_local_ipv4(target) {
            if !out.contains(&ip) {
                out.push(ip);
            }
        }
    }
    // 解析主机名，补充其它物理网卡地址（尽力而为）
    if let Ok(hn) = hostname::get() {
        if let Ok(addrs) = (hn.to_string_lossy().as_ref(), 0u16).to_socket_addrs() {
            for a in addrs {
                if let IpAddr::V4(v4) = a.ip() {
                    if v4.is_private() && !out.contains(&v4) {
                        out.push(v4);
                    }
                }
            }
        }
    }
    // 仅保留私网地址，并按 /24 去重，避免重复扫描同一网段
    let mut seen_subnet: Vec<[u8; 3]> = Vec::new();
    out.retain(|ip| {
        if !ip.is_private() {
            return false;
        }
        let o = ip.octets();
        let subnet = [o[0], o[1], o[2]];
        if seen_subnet.contains(&subnet) {
            return false;
        }
        seen_subnet.push(subnet);
        true
    });
    out
}

// ---------- UDP 双端发现 ----------

/// 解析对端应答：`ADMT_PEER|1|<role>|<name>|<ports_csv>`
/// 仅接受 role=android 的对端（本命令用于发现手机）。
fn parse_android_peer(text: &str, src: SocketAddr) -> Option<(String, Option<String>, Vec<u16>)> {
    let t = text.trim();
    if !t.starts_with(DISCOVERY_REPLY_PREFIX) {
        return None;
    }
    let parts: Vec<&str> = t.split('|').collect();
    if parts.len() < 5 || parts[2] != "android" {
        return None;
    }
    let ip = match src.ip() {
        IpAddr::V4(v4) => v4.to_string(),
        _ => return None,
    };
    let name = {
        let n = parts[3].trim();
        if n.is_empty() {
            None
        } else {
            Some(n.to_string())
        }
    };
    let ports = parts[4]
        .split(',')
        .filter_map(|p| p.trim().parse::<u16>().ok())
        .collect();
    Some((ip, name, ports))
}

/// 广播探测同网段安卓端（同一 Wi-Fi / 同一广播域即可，约 1.2s）
async fn probe_udp_peers(local: Ipv4Addr) -> Vec<(String, Option<String>, Vec<u16>)> {
    let sock = match tokio::net::UdpSocket::bind("0.0.0.0:0").await {
        Ok(s) => s,
        Err(e) => {
            log::warn!("[discovery] UDP 探测套接字创建失败: {e}");
            return vec![];
        }
    };
    if sock.set_broadcast(true).is_err() {
        return vec![];
    }

    let o = local.octets();
    let targets: Vec<SocketAddr> = vec![
        SocketAddr::from((Ipv4Addr::BROADCAST, DISCOVERY_PORT)),
        SocketAddr::from((Ipv4Addr::new(o[0], o[1], o[2], 255), DISCOVERY_PORT)),
    ];
    for target in targets {
        let _ = sock.send_to(DISCOVERY_PROBE, target).await;
    }

    let mut found: Vec<(String, Option<String>, Vec<u16>)> = vec![];
    let deadline = tokio::time::Instant::now() + Duration::from_millis(1200);
    let mut buf = [0u8; 1024];
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            break;
        }
        match tokio::time::timeout(remaining, sock.recv_from(&mut buf)).await {
            Ok(Ok((n, src))) => {
                if let Some(peer) = parse_android_peer(&String::from_utf8_lossy(&buf[..n]), src) {
                    if !found.iter().any(|(ip, _, _)| ip == &peer.0) {
                        found.push(peer);
                    }
                }
            }
            _ => break,
        }
    }
    found
}

/// UDP 发现应答线程是否在运行（供总开关启停）
static DISCOVERY_RUNNING: AtomicBool = AtomicBool::new(false);
static DISCOVERY_STARTED: AtomicBool = AtomicBool::new(false);

/// 启动 UDP 发现应答线程：让安卓端在同一 Wi-Fi 下能发现本机。
/// 应答 `ADMT_PEER|1|pc|<hostname>|`。幂等，可重复调用；
/// 被 `stop_discovery_responder` 停掉后可再次启动。
/// 绑定在同一调用线程中同步完成，失败时返回 Err，便于调用方回滚"已启用"状态。
pub fn start_discovery_responder() -> std::result::Result<(), String> {
    DISCOVERY_RUNNING.store(true, Ordering::SeqCst);
    if DISCOVERY_STARTED.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    // 同步绑定 UDP 端口：端口被占用等问题在此立即暴露，而不是线程里静默失败
    let socket = match UdpSocket::bind(("0.0.0.0", DISCOVERY_PORT)) {
        Ok(s) => s,
        Err(e) => {
            log::warn!("[discovery] UDP {DISCOVERY_PORT} 绑定失败（应答器未启动）: {e}");
            DISCOVERY_STARTED.store(false, Ordering::SeqCst);
            DISCOVERY_RUNNING.store(false, Ordering::SeqCst);
            return Err(format!("UDP 端口 {DISCOVERY_PORT} 绑定失败: {e}"));
        }
    };
    std::thread::spawn(move || {
        let _ = socket.set_broadcast(true);
        let hostname = hostname::get()
            .map(|h| h.to_string_lossy().replace('|', "_"))
            .unwrap_or_else(|_| "ADMT-PC".into());
        let mut targets = vec![Ipv4Addr::BROADCAST];
        if let Some(local) = local_ipv4() {
            let o = local.octets();
            targets.push(Ipv4Addr::new(o[0], o[1], o[2], 255));
        }
        targets.dedup();
        let reply = format!("{DISCOVERY_REPLY_PREFIX}pc|{hostname}|");
        let reply = reply.as_bytes();
        let _ = socket.set_read_timeout(Some(Duration::from_secs(2)));
        let mut last_announce = std::time::Instant::now();
        // 启动即广播一次在线状态，随后每 3 秒续播：
        // 即使 Windows 防火墙拦住了手机发来的探测包，手机也能被动收到电脑广播。
        for target in &targets {
            let _ = socket.send_to(reply, SocketAddr::from((*target, DISCOVERY_PORT)));
        }
        log::info!("[discovery] UDP 发现应答器已启动 (port {DISCOVERY_PORT}, name {hostname}, broadcast=3s)");
        let mut buf = [0u8; 512];
        loop {
            // 总开关关闭后由 stop_discovery_responder 置 false，线程随即退出（最多 2s 内）
            if !DISCOVERY_RUNNING.load(Ordering::SeqCst) {
                break;
            }
            match socket.recv_from(&mut buf) {
                Ok((n, from)) => {
                    let msg = String::from_utf8_lossy(&buf[..n]);
                    if msg.trim() == "ADMT_DISCOVER?" {
                        let _ = socket.send_to(reply, from);
                    }
                }
                Err(e)
                    if e.kind() == std::io::ErrorKind::WouldBlock
                        || e.kind() == std::io::ErrorKind::TimedOut => {}
                Err(_) => {
                    // 套接字异常时稍作退避，避免空转
                    std::thread::sleep(Duration::from_millis(200));
                }
            }
            if last_announce.elapsed() >= Duration::from_secs(3) {
                for target in &targets {
                    let _ = socket.send_to(reply, SocketAddr::from((*target, DISCOVERY_PORT)));
                }
                last_announce = std::time::Instant::now();
            }
        }
        DISCOVERY_STARTED.store(false, Ordering::SeqCst);
        log::info!("[discovery] UDP 发现应答器已停止");
        // 竞态兜底：若刚判定退出时总开关又被重新打开（RUNNING 已回到 true），
        // 立刻重启一个新的应答线程，避免「关→开」过快导致发现功能静默失效。
        if DISCOVERY_RUNNING.load(Ordering::SeqCst) {
            log::info!("[discovery] 检测到重新启用请求，重建 UDP 发现应答器");
            if let Err(e) = start_discovery_responder() {
                log::warn!("[discovery] 重建 UDP 发现应答器失败: {e}");
            }
        }
    });
    Ok(())
}

/// 停止 UDP 发现应答线程（设备互联中心总开关关闭时调用）。
pub fn stop_discovery_responder() {
    DISCOVERY_RUNNING.store(false, Ordering::SeqCst);
}

// ---------- TCP 兼容扫描（旧版安卓端） ----------

/// 局域网发现装了 ADMTCompanion 的安卓设备：
/// 先 UDP 广播（快、同 Wi-Fi 即可），再 TCP 端口扫描兜底（兼容旧版），按 IP 合并。
#[tauri::command]
pub async fn discover_companion_devices(app: AppHandle) -> Result<Vec<DiscoveredDevice>, String> {
    // 总开关关闭后不再对外发起 UDP 广播 / TCP 扫描
    if !read_companion_config(&app).1 {
        return Err("companion_disabled".to_string());
    }
    let locals = local_ipv4_candidates();
    if locals.is_empty() {
        return Err("无法获取本机局域网 IP".to_string());
    }

    let mut merged: BTreeMap<String, DiscoveredDevice> = BTreeMap::new();

    // 逐个候选子网跑 UDP 广播 + TCP 扫描，按 IP 合并去重
    for local in &locals {
        let o = local.octets();
        let udp_fut = probe_udp_peers(*local);
        let tcp_fut = tcp_scan_companion(*local, o);
        let (udp_hits, tcp_hits) = tokio::join!(udp_fut, tcp_fut);

        for (ip, name, ports) in udp_hits {
            let dev = merged.entry(ip.clone()).or_insert_with(|| DiscoveredDevice {
                ip: ip.clone(),
                ports: Vec::new(),
                name: None,
                source: "udp".to_string(),
            });
            if dev.name.is_none() {
                dev.name = name;
            }
            if dev.source == "tcp" {
                dev.source = "both".to_string();
            }
            for p in ports {
                if !dev.ports.contains(&p) {
                    dev.ports.push(p);
                }
            }
        }

        for (ip, ports) in tcp_hits {
            match merged.get_mut(&ip) {
                Some(dev) => {
                    for p in ports {
                        if !dev.ports.contains(&p) {
                            dev.ports.push(p);
                        }
                    }
                    if dev.source == "udp" {
                        dev.source = "both".to_string();
                    }
                }
                None => {
                    merged.insert(
                        ip.clone(),
                        DiscoveredDevice {
                            ip,
                            ports,
                            name: None,
                            source: "tcp".to_string(),
                        },
                    );
                }
            }
        }
    }

    for dev in merged.values_mut() {
        dev.ports.sort_unstable();
    }

    Ok(merged.into_values().collect())
}

/// 旧版兼容：TCP 扫描 /24 子网的三个服务端口并用 auth_challenge 验明正身
async fn tcp_scan_companion(local: Ipv4Addr, o: [u8; 4]) -> Vec<(String, Vec<u16>)> {
    let client = match reqwest::Client::builder()
        .timeout(CONFIRM_TIMEOUT)
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            log::warn!("[discovery] TCP 扫描 HTTP 客户端创建失败: {e}");
            return vec![];
        }
    };

    let mut probes = FuturesUnordered::new();
    for host in 1..=254u8 {
        if host == o[3] {
            continue;
        }
        let ip = Ipv4Addr::new(o[0], o[1], o[2], host);
        for port in SERVICE_PORTS {
            let client = client.clone();
            probes.push(async move {
                let addr = SocketAddr::new(IpAddr::V4(ip), port);
                let connect =
                    tokio::time::timeout(CONNECT_TIMEOUT, tokio::net::TcpStream::connect(addr))
                        .await;
                if !matches!(connect, Ok(Ok(_))) {
                    return None;
                }
                let url = format!("http://{ip}:{port}/api/auth_challenge");
                let resp = client.get(&url).send().await.ok()?;
                if !resp.status().is_success() {
                    return None;
                }
                let body = resp.json::<serde_json::Value>().await.ok()?;
                // auth_challenge 返回 { success, challenge, ts }，以此排除同端口的无关服务
                let looks_companion = body.get("challenge").is_some()
                    || body
                        .get("success")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                if looks_companion {
                    Some((ip.to_string(), port))
                } else {
                    None
                }
            });
        }
    }

    let mut hits: BTreeMap<String, Vec<u16>> = BTreeMap::new();
    while let Some(res) = probes.next().await {
        if let Some((ip, port)) = res {
            hits.entry(ip).or_default().push(port);
        }
    }
    let _ = local; // local 仅用于子网推导（o），保留签名一致性
    hits.into_iter().collect()
}

// ---------- 右下角悬浮窗 ----------

fn position_bottom_right(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let monitor = window.current_monitor()?.or(window.primary_monitor()?);
    if let Some(monitor) = monitor {
        let work_area = monitor.work_area();
        let size = window.outer_size()?;
        let x = work_area.position.x + work_area.size.width as i32 - size.width as i32 - EDGE_MARGIN;
        let y = work_area.position.y + work_area.size.height as i32 - size.height as i32 - EDGE_MARGIN;
        window.set_position(PhysicalPosition::new(x, y))?;
    }
    Ok(())
}

/// 显示 / 隐藏「设备互联中心」悬浮窗（固定到屏幕右下角）
///
/// 注意（Tauri 已知问题）：Windows 上在同步命令里 `WebviewWindowBuilder::build()`
/// 会死锁主事件循环（Webview2 限制，见 wry#583），必须用 async 命令
/// 并把建窗放到独立线程执行。
#[tauri::command]
pub async fn toggle_companion_window(app: AppHandle) -> Result<bool, String> {
    // 总开关关闭后拒绝一切打开请求（含全局快捷键回调兜底）
    if !read_companion_config(&app).1 {
        return Err("companion_disabled".to_string());
    }
    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        if window.is_visible().unwrap_or(false) {
            window.hide().map_err(|e| e.to_string())?;
            return Ok(false);
        }
        position_bottom_right(&window).map_err(|e| e.to_string())?;
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
        return Ok(true);
    }

    // 建窗必须离开主线程，否则死锁（见函数文档注释）
    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    std::thread::spawn(move || {
        let result = create_companion_window(&app);
        let _ = tx.send(result);
    });
    rx.recv()
        .map_err(|_| "创建互联窗口失败：建窗线程已退出".to_string())??;
    Ok(true)
}

fn create_companion_window(app: &AppHandle) -> Result<(), String> {
    let window = tauri::webview::WebviewWindowBuilder::new(
        app,
        WINDOW_LABEL,
        WebviewUrl::App("index.html".into()),
    )
    .title("设备互联中心")
    .inner_size(WINDOW_W, WINDOW_H)
    .min_inner_size(300.0, 220.0)
    .max_inner_size(720.0, 900.0)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(true)
    .visible(false)
    .build()
    .map_err(|e| e.to_string())?;

    position_bottom_right(&window).map_err(|e| e.to_string())?;
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    Ok(())
}

// ─────────────────────────────────────────────────────────────
// 全局快捷键可自定义：持久化到 app_config_dir/companion.json，
// 启动时由 lib.rs setup 读取并注册；设置页通过 set 命令热更新。
// 空串 "" 表示用户主动禁用。
// ─────────────────────────────────────────────────────────────

const HOTKEY_CONFIG_FILE: &str = "companion.json";
const DEFAULT_HOTKEY: &str = "Alt+Shift+D";

fn hotkey_config_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join(HOTKEY_CONFIG_FILE))
}

/// 读取互联中心配置：(呼出快捷键, 总开关是否启用)。
/// 文件不存在时用默认值 `(Alt+Shift+D, true)`；hotkey 为空串表示仅禁用快捷键。
pub(crate) fn read_companion_config(app: &AppHandle) -> (String, bool) {
    let defaults = (DEFAULT_HOTKEY.to_string(), true);
    let Some(path) = hotkey_config_path(app) else {
        return defaults;
    };
    match std::fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
    {
        Some(v) => (
            v.get("hotkey")
                .and_then(|h| h.as_str())
                .unwrap_or(DEFAULT_HOTKEY)
                .to_string(),
            // 旧版本配置文件没有 enabled 字段，按启用处理
            v.get("enabled").and_then(|e| e.as_bool()).unwrap_or(true),
        ),
        // 文件不存在/损坏：用默认值
        None => defaults,
    }
}

/// 读取当前配置的呼出快捷键；文件不存在时返回默认值，存在但为空串表示已禁用。
pub(crate) fn read_companion_hotkey(app: &AppHandle) -> String {
    read_companion_config(app).0
}

/// 写入互联中心配置（hotkey 与 enabled 一起落盘，避免互相覆盖）。
fn write_companion_config(app: &AppHandle, hotkey: &str, enabled: bool) -> Result<(), String> {
    let path = hotkey_config_path(app).ok_or_else(|| "无法定位应用配置目录".to_string())?;
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let obj = serde_json::json!({ "hotkey": hotkey, "enabled": enabled });
    let text = serde_json::to_string_pretty(&obj).map_err(|e| e.to_string())?;
    std::fs::write(&path, text).map_err(|e| e.to_string())?;
    Ok(())
}

/// 供前端读取当前生效的呼出快捷键。
#[tauri::command]
pub fn get_companion_hotkey(app: AppHandle) -> String {
    read_companion_hotkey(&app)
}

/// 热更新呼出快捷键：注销全部 → 注册新值 → 成功落盘；失败回滚旧值并返回原因。
/// 传空串表示禁用快捷键。返回最终生效的快捷键（空串=已禁用）。
#[tauri::command]
pub fn set_companion_hotkey(app: AppHandle, hotkey: String) -> Result<String, String> {
    let (old, enabled) = read_companion_config(&app);
    let new = hotkey.trim();
    // 总开关关闭时只落盘，不注册全局热键（否则会绕过「整体关闭」）
    if !enabled {
        write_companion_config(&app, new, false)?;
        log::info!("[global-shortcut] 设备互联中心已关闭，仅保存快捷键配置 {new:?}");
        return Ok(new.to_string());
    }
    let gs = app.global_shortcut();
    // 本应用仅注册了「呼出设备互联中心」这一个全局热键，整体注销后重注册最稳妥。
    let _ = gs.unregister_all();
    if new.is_empty() {
        write_companion_config(&app, "", true)?;
        log::info!("[global-shortcut] 已禁用呼出设备互联中心的全局快捷键");
        return Ok(String::new());
    }
    match gs.register(new) {
        Ok(()) => {
            write_companion_config(&app, new, true)?;
            log::info!("[global-shortcut] 全局快捷键已更新为 {new}");
            Ok(new.to_string())
        }
        Err(e) => {
            // 注册失败回滚到旧值，保证用户不会失去原有快捷键
            if !old.is_empty() {
                let _ = gs.register(old.as_str());
            }
            Err(format!("注册失败（快捷键无效或已被其它程序占用）：{e}"))
        }
    }
}

/// 设备互联中心总开关：关闭后停止 UDP 发现应答、注销全局快捷键并隐藏悬浮窗。
#[tauri::command]
pub fn get_companion_enabled(app: AppHandle) -> bool {
    read_companion_config(&app).1
}

/// 切换设备互联中心总开关。配置落盘成功后再切换运行时状态；
/// 开启时若原快捷键注册失败则回滚为关闭并返回原因。
#[tauri::command]
pub fn set_companion_enabled(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let (hotkey, previous) = read_companion_config(&app);
    if previous == enabled {
        return Ok(enabled);
    }
    write_companion_config(&app, &hotkey, enabled)?;

    let gs = app.global_shortcut();
    // 无论开关方向都先清空已注册的全局热键，避免残留
    let _ = gs.unregister_all();

    if enabled {
        if !hotkey.is_empty() {
            if let Err(e) = gs.register(hotkey.as_str()) {
                // 回滚配置，避免「已启用但快捷键失效」的中间态
                let _ = write_companion_config(&app, &hotkey, false);
                return Err(format!("注册快捷键 {hotkey} 失败: {e}"));
            }
        }
        if let Err(e) = start_discovery_responder() {
            // UDP 绑定失败：回滚快捷键与配置，避免「已启用但实际无法被发现」的假启用
            let _ = gs.unregister_all();
            let _ = write_companion_config(&app, &hotkey, false);
            return Err(format!("启动局域网发现失败: {e}"));
        }
        log::info!("[companion] 设备互联中心已启用（UDP 发现 + 快捷键 {hotkey:?}）");
    } else {
        stop_discovery_responder();
        if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
            let _ = window.hide();
        }
        log::info!("[companion] 设备互联中心已关闭（已停止 UDP 发现与全局快捷键）");
    }
    Ok(enabled)
}

/// 准备一个拖拽/选择的上传路径：目录 → 压缩为临时 zip；普通文件 → 原样返回。
/// 返回 (实际上传的文件路径, 展示给用户的文件名)。
#[tauri::command]
pub async fn prepare_companion_upload(path: String) -> Result<(String, String), String> {
    let p = std::path::PathBuf::from(&path);
    let meta = std::fs::metadata(&p).map_err(|e| format!("无法访问路径: {e}"))?;
    if !meta.is_dir() {
        let name = p
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "file.bin".to_string());
        return Ok((path, name));
    }
    let base = p
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "folder".to_string());
    let sanitize: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let zip_name = format!("{sanitize}_{stamp}.zip");
    let dest = std::env::temp_dir().join(&zip_name);
    let dest_str = dest.to_string_lossy().to_string();

    #[cfg(windows)]
    {
        let script = format!(
            "Compress-Archive -LiteralPath '{}' -DestinationPath '{}' -Force",
            path.replace('\'', "''"),
            dest_str.replace('\'', "''")
        );
        let out = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .output()
            .map_err(|e| format!("调用压缩失败: {e}"))?;
        if !out.status.success() {
            return Err(format!(
                "压缩目录失败: {}",
                String::from_utf8_lossy(&out.stderr)
            ));
        }
    }
    #[cfg(not(windows))]
    {
        let parent = p.parent().ok_or_else(|| "无法定位父目录".to_string())?;
        let out = Command::new("zip")
            .current_dir(parent)
            .args(["-r", "-q", &dest_str, &base])
            .output()
            .map_err(|e| format!("调用 zip 失败（请先安装 zip 工具）: {e}"))?;
        if !out.status.success() {
            return Err(format!(
                "压缩目录失败: {}",
                String::from_utf8_lossy(&out.stderr)
            ));
        }
    }
    Ok((dest_str, format!("{base}.zip")))
}


/// 清理目录压缩生成的临时 zip：仅删除系统临时目录下扩展名为 .zip 的文件，避免误删其它路径。
#[tauri::command]
pub fn cleanup_companion_upload(path: String) {
    let p = std::path::PathBuf::from(&path);
    let temp = std::env::temp_dir();
    let in_temp = p.parent().map(|parent| parent == temp.as_path()).unwrap_or(false);
    let is_zip = p
        .extension()
        .map(|ext| ext.eq_ignore_ascii_case("zip"))
        .unwrap_or(false);
    if in_temp && is_zip {
        let _ = std::fs::remove_file(&p);
    }
}
