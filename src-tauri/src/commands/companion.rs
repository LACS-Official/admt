//! 设备互联中心：局域网发现 ADMTCompanion + 右下角悬浮窗口
//!
//! 发现协议：扫描本机 /24 子网的 8989/8888/9091 端口，对开放端口请求
//! `GET /api/auth_challenge`，返回 JSON 含 challenge 字段即认定为玩机管家安卓端。

use std::collections::BTreeMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::time::Duration;

use futures_util::stream::{FuturesUnordered, StreamExt};
use serde::Serialize;
use tauri::{AppHandle, Manager, PhysicalPosition, WebviewUrl};

/// 与 companionService 的服务端口定义保持一致
const SERVICE_PORTS: [u16; 3] = [8989, 8888, 9091];
const CONNECT_TIMEOUT: Duration = Duration::from_millis(300);
const CONFIRM_TIMEOUT: Duration = Duration::from_millis(800);

const WINDOW_LABEL: &str = "companion";
const WINDOW_W: f64 = 430.0;
const WINDOW_H: f64 = 700.0;
const EDGE_MARGIN: i32 = 16;

#[derive(Serialize, Clone)]
pub struct DiscoveredDevice {
    pub ip: String,
    pub ports: Vec<u16>,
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

/// 局域网扫描发现装了 ADMTCompanion 且服务已开启的设备
#[tauri::command]
pub async fn discover_companion_devices() -> Result<Vec<DiscoveredDevice>, String> {
    let local = local_ipv4().ok_or_else(|| "无法获取本机局域网 IP".to_string())?;
    let o = local.octets();

    let client = reqwest::Client::builder()
        .timeout(CONFIRM_TIMEOUT)
        .build()
        .map_err(|e| e.to_string())?;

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
                let connect = tokio::time::timeout(CONNECT_TIMEOUT, tokio::net::TcpStream::connect(addr)).await;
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
                    || body.get("success").and_then(|v| v.as_bool()).unwrap_or(false);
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

    let mut devices: Vec<DiscoveredDevice> = hits
        .into_iter()
        .map(|(ip, mut ports)| {
            ports.sort_unstable();
            DiscoveredDevice { ip, ports }
        })
        .collect();
    devices.sort_by(|a, b| a.ip.cmp(&b.ip));
    Ok(devices)
}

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
