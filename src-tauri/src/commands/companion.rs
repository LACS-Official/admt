//! 设备互联中心：局域网发现 ADMTCompanion + 右下角悬浮窗口
//!
//! 双端互联发现（同一 Wi-Fi 即可）：
//! - UDP 广播（主路径）：向 255.255.255.255:41234 发 `ADMT_DISCOVER?`，
//!   对端以 `ADMT_PEER|1|<role>|<name>|<ports>` 单播应答。桌面与安卓均实现
//!   探测 + 应答，互为可见，无需手动配 IP。
//! - TCP 端口扫描（兼容回退）：扫描 /24 子网的 8989/8888/9091，对开放端口
//!   请求 `GET /api/auth_challenge`，兼容尚未支持 UDP 发现的旧版安卓端。

use std::collections::BTreeMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use futures_util::stream::{FuturesUnordered, StreamExt};
use serde::Serialize;
use tauri::{AppHandle, Manager, PhysicalPosition, WebviewUrl};

/// 与 companionService 的服务端口定义保持一致
const SERVICE_PORTS: [u16; 3] = [8989, 8888, 9091];
const CONNECT_TIMEOUT: Duration = Duration::from_millis(300);
const CONFIRM_TIMEOUT: Duration = Duration::from_millis(800);

/// 双端发现 UDP 端口（与安卓端 LanDiscovery 保持一致）
const DISCOVERY_PORT: u16 = 41234;
const DISCOVERY_PROBE: &[u8] = b"ADMT_DISCOVER?";
const DISCOVERY_REPLY_PREFIX: &str = "ADMT_PEER|1|";

const WINDOW_LABEL: &str = "companion";
const WINDOW_W: f64 = 430.0;
const WINDOW_H: f64 = 700.0;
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
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    // connect 不发包，仅确定默认路由出口 IP
    socket.connect("8.8.8.8:80").ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(v4) => Some(v4),
        _ => None,
    }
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

/// 启动 UDP 发现应答线程：让安卓端在同一 Wi-Fi 下能发现本机。
/// 应答 `ADMT_PEER|1|pc|<hostname>|`。幂等，可重复调用。
pub fn start_discovery_responder() {
    static STARTED: AtomicBool = AtomicBool::new(false);
    if STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(|| {
        let socket = match UdpSocket::bind(("0.0.0.0", DISCOVERY_PORT)) {
            Ok(s) => s,
            Err(e) => {
                log::warn!("[discovery] UDP {DISCOVERY_PORT} 绑定失败（应答器未启动）: {e}");
                return;
            }
        };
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
    });
}

// ---------- TCP 兼容扫描（旧版安卓端） ----------

/// 局域网发现装了 ADMTCompanion 的安卓设备：
/// 先 UDP 广播（快、同 Wi-Fi 即可），再 TCP 端口扫描兜底（兼容旧版），按 IP 合并。
#[tauri::command]
pub async fn discover_companion_devices() -> Result<Vec<DiscoveredDevice>, String> {
    let local = local_ipv4().ok_or_else(|| "无法获取本机局域网 IP".to_string())?;
    let o = local.octets();

    // 并行：UDP 广播探测 + TCP /24 扫描
    let udp_fut = probe_udp_peers(local);
    let tcp_fut = tcp_scan_companion(local, o);

    let (udp_hits, tcp_hits) = tokio::join!(udp_fut, tcp_fut);

    // 按 IP 合并：UDP 自报端口优先补充，TCP 实测端口取并集
    let mut merged: BTreeMap<String, DiscoveredDevice> = BTreeMap::new();

    for (ip, name, ports) in udp_hits {
        merged.insert(
            ip.clone(),
            DiscoveredDevice {
                ip,
                ports,
                name,
                source: "udp".to_string(),
            },
        );
    }

    for (ip, mut ports) in tcp_hits {
        ports.sort_unstable();
        match merged.get_mut(&ip) {
            Some(dev) => {
                for p in ports {
                    if !dev.ports.contains(&p) {
                        dev.ports.push(p);
                    }
                }
                dev.ports.sort_unstable();
                dev.source = "both".to_string();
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
    .min_inner_size(WINDOW_W, WINDOW_H)
    .max_inner_size(WINDOW_W, WINDOW_H)
    .resizable(false)
    .decorations(false)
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
