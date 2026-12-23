/**
 * 系统功能模块
 * 包含系统托盘和开机自启动的简化实现
 */
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Runtime};

#[cfg(target_os = "windows")]
use winreg::{enums::*, RegKey};

// 全局状态：是否启用最小化到托盘
static MINIMIZE_TO_TRAY: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrayMenuItem {
    pub id: String,
    pub label: String,
    pub enabled: Option<bool>,
    pub checked: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoStartState {
    pub enabled: bool,
    /// 生效方式；未启用时为默认推荐方式
    pub method: String,
    /// 当前平台可选的方式列表
    pub supported_methods: Vec<String>,
    /// 生效项对应的路径或命令
    pub path: Option<String>,
}

/// 自启动方式标识（前后端共用）
pub const AUTOSTART_METHOD_REGISTRY: &str = "registry";
pub const AUTOSTART_METHOD_TASK_SCHEDULER: &str = "taskScheduler";
pub const AUTOSTART_METHOD_STARTUP_FOLDER: &str = "startupFolder";
/// macOS / Linux 沿用 autostart 插件的系统默认方式
#[cfg(not(target_os = "windows"))]
pub const AUTOSTART_METHOD_SYSTEM: &str = "system";

// ============ 系统托盘功能 ============

/// 设置窗口关闭行为
#[tauri::command]
pub async fn set_window_close_behavior(minimize_to_tray: bool) -> Result<(), String> {
    MINIMIZE_TO_TRAY.store(minimize_to_tray, Ordering::Relaxed);
    println!(
        " 窗口关闭行为已设置: {}",
        if minimize_to_tray {
            "最小化到托盘"
        } else {
            "直接关闭"
        }
    );
    Ok(())
}

/// 检查是否应该最小化到托盘
#[tauri::command]
pub async fn should_minimize_to_tray() -> Result<bool, String> {
    Ok(MINIMIZE_TO_TRAY.load(Ordering::Relaxed))
}

/// 获取当前窗口关闭行为设置
#[tauri::command]
pub async fn get_window_close_behavior() -> Result<bool, String> {
    Ok(MINIMIZE_TO_TRAY.load(Ordering::Relaxed))
}

// 全局状态：托盘是否已创建
static TRAY_CREATED: AtomicBool = AtomicBool::new(false);

const TRAY_ID: &str = "main-tray";

/// 根据菜单项构建托盘菜单；None 时使用默认「显示主页面 / 退出程序」菜单。
fn build_tray_menu<R: Runtime>(
    app: &AppHandle<R>,
    items: Option<Vec<TrayMenuItem>>,
) -> Result<Menu<R>, String> {
    let menu = Menu::new(app).map_err(|e| format!("Failed to create menu: {}", e))?;
    let list = items.unwrap_or_else(|| {
        vec![
            TrayMenuItem {
                id: "show".into(),
                label: "显示主页面".into(),
                enabled: Some(true),
                checked: None,
            },
            TrayMenuItem {
                id: "separator1".into(),
                label: "-".into(),
                enabled: None,
                checked: None,
            },
            TrayMenuItem {
                id: "exit".into(),
                label: "退出程序".into(),
                enabled: Some(true),
                checked: None,
            },
        ]
    });

    for it in list {
        if it.label == "-" || it.id.starts_with("separator") {
            let separator = PredefinedMenuItem::separator(app)
                .map_err(|e| format!("Failed to create separator: {}", e))?;
            menu.append(&separator)
                .map_err(|e| format!("Failed to append separator: {}", e))?;
        } else {
            let item = MenuItem::with_id(
                app,
                &it.id,
                &it.label,
                it.enabled.unwrap_or(true),
                None::<&str>,
            )
            .map_err(|e| format!("Failed to create menu item: {}", e))?;
            menu.append(&item)
                .map_err(|e| format!("Failed to append menu item: {}", e))?;
        }
    }
    Ok(menu)
}

/// 创建系统托盘
#[tauri::command]
pub async fn create_system_tray<R: Runtime>(
    app: AppHandle<R>,
    tooltip: Option<String>,
    icon: Option<String>,
    menu_items: Option<Vec<TrayMenuItem>>,
) -> Result<(), String> {
    // 参数名不能带下划线前缀，否则前端传的 `icon` / `menuItems` 无法完成
    // camelCase→snake_case 映射，会被静默忽略并退回默认菜单。
    // 自定义图标需要 tauri 的 image-png / image-ico feature，当前统一用应用默认图标。
    let _ = icon;

    // 同 id 的托盘必须先从资源表移除，否则重复 build 会冲突，
    // 表现为「关闭托盘后再打开就没反应」。
    app.remove_tray_by_id(TRAY_ID);

    let menu_result = build_tray_menu(&app, menu_items)?;

    // 构建托盘
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu_result)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app_handle, event| {
            let id_str = event.id().as_ref().to_string();
            println!(" 托盘菜单项点击: {}", id_str);
            let _ = app_handle.emit("tray-menu-click", &id_str);

            if id_str == "show" || id_str == "custom-显示窗口" || id_str == "显示主页面" || id_str == "显示主界面" {
                if let Some(window) = app_handle.get_webview_window("main") {
                    // 顺序：先解除最小化再显示，否则最小化窗口回不到前台
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            } else if id_str == "exit" || id_str == "custom-退出应用" || id_str == "退出程序" || id_str == "退出玩机管家" {
                if let Some(mirror_mgr) = app_handle.try_state::<crate::adb::scrcpy::screen_mirror::MirrorManager>() {
                    mirror_mgr.cleanup_all();
                }
                std::process::exit(0);
            }
        })
        .on_tray_icon_event(move |tray, event| {
            let app = tray.app_handle();
            match event {
                TrayIconEvent::Click {
                    button,
                    button_state,
                    ..
                } => {
                    // 仅当左键点击释放时唤出/切换主窗口，右键由系统原生弹出菜单
                    if button == MouseButton::Left && button_state == MouseButtonState::Up {
                        let _ = app.emit("tray-icon-click", "click");
                    }
                }
                TrayIconEvent::DoubleClick { button, .. } => {
                    if button == MouseButton::Left {
                        let _ = app.emit("tray-icon-click", "double-click");
                    }
                }
                _ => {}
            }
        });

    if let Some(tt) = tooltip {
        builder = builder.tooltip(tt);
    } else {
        builder = builder.tooltip("玩机管家 (ADMT)");
    }

    let _tray = builder
        .build(&app)
        .map_err(|e| format!("build tray failed: {e}"))?;

    // 标记托盘已创建
    TRAY_CREATED.store(true, Ordering::Relaxed);

    println!(" 系统托盘已成功创建并挂载");
    Ok(())
}

/// 设置托盘事件监听器
#[tauri::command]
pub async fn setup_tray_event_listener<R: Runtime>(_app: AppHandle<R>) -> Result<(), String> {
    // 事件监听在 create_system_tray 中构建托盘时已设置，这里返回成功
    println!(" 托盘事件监听器设置完成");
    Ok(())
}

/// 更新托盘菜单
#[tauri::command]
pub async fn update_tray_menu<R: Runtime>(
    app: AppHandle<R>,
    menu_items: Vec<TrayMenuItem>,
) -> Result<(), String> {
    let tray = app
        .tray_by_id(TRAY_ID)
        .ok_or_else(|| "系统托盘尚未创建".to_string())?;
    let menu = build_tray_menu(&app, Some(menu_items))?;
    tray.set_menu(Some(menu))
        .map_err(|e| format!("Failed to update tray menu: {e}"))?;
    Ok(())
}

/// 更新托盘图标
///
/// 运行时解码 PNG/ICO 需要 tauri 的 `image-png` / `image-ico` feature。
/// 当前命令没有调用方，为避免为一个边缘能力引入图像解码依赖，
/// 这里明确返回未实现，而不是像旧版那样打印日志后返回 Ok 骗过调用方。
#[tauri::command]
pub async fn update_tray_icon<R: Runtime>(
    _app: AppHandle<R>,
    _icon_path: String,
) -> Result<(), String> {
    Err("运行时托盘图标替换未启用（需要 tauri image-png / image-ico feature）".to_string())
}

/// 更新托盘提示文本
#[tauri::command]
pub async fn update_tray_tooltip<R: Runtime>(
    app: AppHandle<R>,
    tooltip: String,
) -> Result<(), String> {
    let tray = app
        .tray_by_id(TRAY_ID)
        .ok_or_else(|| "系统托盘尚未创建".to_string())?;
    tray.set_tooltip(Some(tooltip))
        .map_err(|e| format!("Failed to update tray tooltip: {e}"))?;
    Ok(())
}

/// 检查是否支持系统托盘
#[tauri::command]
pub async fn is_system_tray_supported() -> Result<bool, String> {
    // 托盘是桌面端能力；浏览器预览 / 移动端返回 false，避免前端开关误放行
    #[cfg(desktop)]
    {
        Ok(true)
    }
    #[cfg(not(desktop))]
    {
        Ok(false)
    }
}

/// 销毁系统托盘
#[tauri::command]
pub async fn destroy_system_tray<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    // 仅仅 set_visible(false) 不会释放句柄，资源表里仍占着同 id，
    // 之后再调用 create_system_tray 会创建失败。这里必须真正移除。
    app.remove_tray_by_id(TRAY_ID);
    TRAY_CREATED.store(false, Ordering::Relaxed);
    println!(" 系统托盘已销毁");
    Ok(())
}

// ============ 开机自启动功能 ============

/// 获取当前应用路径
#[tauri::command]
pub async fn get_current_app_path() -> Result<String, String> {
    std::env::current_exe()
        .map_err(|e| format!("Failed to get current exe path: {}", e))?
        .to_string_lossy()
        .to_string()
        .pipe(Ok)
}

/// 查询开机自启动状态（Windows 识别注册表 / 任务计划 / 启动文件夹三种方式）
#[tauri::command]
pub async fn get_autostart_state(app: tauri::AppHandle) -> Result<AutoStartState, String> {
    #[cfg(target_os = "windows")]
    {
        let _ = &app;
        Ok(detect_windows_autostart().await)
    }
    #[cfg(not(target_os = "windows"))]
    {
        system_autostart_state(&app).await
    }
}

/// 设置开机自启动；Windows 下可指定方式，并清理其余方式的旧项避免重复启动
#[tauri::command]
pub async fn apply_autostart(
    app: tauri::AppHandle,
    enabled: bool,
    method: Option<String>,
) -> Result<AutoStartState, String> {
    #[cfg(target_os = "windows")]
    {
        let _ = &app;
        apply_windows_autostart(enabled, method).await
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = method;
        apply_system_autostart(&app, enabled).await
    }
}

// ============ Windows 特定实现 ============

#[cfg(target_os = "windows")]
fn windows_autostart_methods() -> Vec<String> {
    vec![
        AUTOSTART_METHOD_TASK_SCHEDULER.to_string(),
        AUTOSTART_METHOD_REGISTRY.to_string(),
        AUTOSTART_METHOD_STARTUP_FOLDER.to_string(),
    ]
}

/// 读取 Run 键下的规范项与历史遗留项（含值）
#[cfg(target_os = "windows")]
fn run_key_entries() -> Vec<(String, String)> {
    let mut entries = Vec::new();
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if let Ok(key) = hkcu.open_subkey(RUN_KEY_PATH) {
        for name in std::iter::once(AUTOSTART_ENTRY_NAME).chain(LEGACY_AUTOSTART_NAMES.iter().copied()) {
            if let Ok(value) = key.get_value::<String, _>(name) {
                entries.push((name.to_string(), value));
            }
        }
    }
    entries
}

#[cfg(target_os = "windows")]
fn startup_folder_link_path() -> Option<std::path::PathBuf> {
    std::env::var("APPDATA").ok().map(|appdata| {
        std::path::PathBuf::from(appdata)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("Startup")
            .join("ADMT.lnk")
    })
}

#[cfg(target_os = "windows")]
fn system_exe_path(relative: &str) -> std::path::PathBuf {
    let root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_string());
    std::path::PathBuf::from(root).join("System32").join(relative)
}

#[cfg(target_os = "windows")]
async fn task_scheduler_task_exists() -> bool {
    let program = system_exe_path("schtasks.exe");
    match crate::utils::execute_command(&program, &["/Query", "/TN", "ADMT"], Some(15)).await {
        Ok(res) => res.success,
        Err(e) => {
            log::warn!("[autostart] 查询任务计划失败: {}", e);
            false
        }
    }
}

#[cfg(target_os = "windows")]
fn enable_registry_autostart() -> Result<String, String> {
    let exe = std::env::current_exe()
        .map_err(|e| format!("获取程序路径失败: {}", e))?
        .to_string_lossy()
        .to_string();
    let value = format!("\"{}\"", exe);
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let key = hkcu
        .open_subkey_with_flags(RUN_KEY_PATH, KEY_READ | KEY_SET_VALUE)
        .map_err(|e| format!("打开启动项注册表失败: {}", e))?;
    key.set_value(AUTOSTART_ENTRY_NAME, &value)
        .map_err(|e| format!("写入启动项注册表失败: {}", e))?;
    for legacy in LEGACY_AUTOSTART_NAMES {
        let _ = key.delete_value(legacy);
    }
    Ok(value)
}

#[cfg(target_os = "windows")]
fn disable_registry_autostart() -> Result<(), String> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let key = match hkcu.open_subkey_with_flags(RUN_KEY_PATH, KEY_SET_VALUE) {
        Ok(k) => k,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(format!("打开启动项注册表失败: {}", e)),
    };
    for name in std::iter::once(AUTOSTART_ENTRY_NAME).chain(LEGACY_AUTOSTART_NAMES.iter().copied()) {
        match key.delete_value(name) {
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("删除启动项 {} 失败: {}", name, e)),
        }
    }
    Ok(())
}

#[cfg(target_os = "windows")]
async fn enable_task_scheduler_autostart() -> Result<String, String> {
    let exe = std::env::current_exe()
        .map_err(|e| format!("获取程序路径失败: {}", e))?
        .to_string_lossy()
        .to_string();
    let tr = format!("\"{}\"", exe);
    let program = system_exe_path("schtasks.exe");
    let res = crate::utils::execute_command(
        &program,
        &[
            "/Create",
            "/TN",
            "ADMT",
            "/TR",
            &tr,
            "/SC",
            "ONLOGON",
            "/RL",
            "HIGHEST",
            "/F",
        ],
        Some(30),
    )
    .await
    .map_err(|e| format!("创建任务计划失败: {}", e))?;
    if res.success {
        Ok(format!("任务计划 [ADMT] -> {}", exe))
    } else {
        Err(format!("创建任务计划失败: {}", res.error.unwrap_or(res.output)))
    }
}

#[cfg(target_os = "windows")]
async fn disable_task_scheduler_autostart() -> Result<(), String> {
    if !task_scheduler_task_exists().await {
        return Ok(());
    }
    let program = system_exe_path("schtasks.exe");
    let res = crate::utils::execute_command(
        &program,
        &["/Delete", "/TN", "ADMT", "/F"],
        Some(20),
    )
    .await
    .map_err(|e| format!("删除任务计划失败: {}", e))?;
    if res.success {
        Ok(())
    } else {
        Err(format!("删除任务计划失败: {}", res.error.unwrap_or(res.output)))
    }
}

#[cfg(target_os = "windows")]
async fn enable_startup_folder_autostart() -> Result<String, String> {
    let link = startup_folder_link_path().ok_or_else(|| "无法定位启动文件夹".to_string())?;
    if let Some(parent) = link.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建启动文件夹失败: {}", e))?;
    }
    let exe = std::env::current_exe()
        .map_err(|e| format!("获取程序路径失败: {}", e))?
        .to_string_lossy()
        .to_string();
    let esc = |s: &str| s.replace('\'', "''");
    let script = format!(
        "$ws = New-Object -ComObject WScript.Shell; $sc = $ws.CreateShortcut('{}'); $sc.TargetPath = '{}'; $sc.WorkingDirectory = Split-Path -Parent '{}'; $sc.Save()",
        esc(&link.to_string_lossy()),
        esc(&exe),
        esc(&exe)
    );
    let program = system_exe_path("WindowsPowerShell\\v1.0\\powershell.exe");
    let res = crate::utils::execute_command(
        &program,
        &[
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &script,
        ],
        Some(30),
    )
    .await
    .map_err(|e| format!("创建启动快捷方式失败: {}", e))?;
    if res.success && link.exists() {
        Ok(link.to_string_lossy().to_string())
    } else {
        Err(format!("创建启动快捷方式失败: {}", res.error.unwrap_or(res.output)))
    }
}

#[cfg(target_os = "windows")]
fn disable_startup_folder_autostart() -> Result<(), String> {
    if let Some(link) = startup_folder_link_path() {
        if link.exists() {
            std::fs::remove_file(&link).map_err(|e| format!("删除启动快捷方式失败: {}", e))?;
        }
    }
    Ok(())
}

#[cfg(target_os = "windows")]
async fn detect_windows_autostart() -> AutoStartState {
    let supported_methods = windows_autostart_methods();

    // 1) 任务计划（推荐方式，最高权限静默启动）
    if task_scheduler_task_exists().await {
        return AutoStartState {
            enabled: true,
            method: AUTOSTART_METHOD_TASK_SCHEDULER.to_string(),
            supported_methods,
            path: None,
        };
    }

    // 2) 注册表 Run 项（含历史遗留键名）
    if let Some((_, value)) = run_key_entries().first() {
        return AutoStartState {
            enabled: true,
            method: AUTOSTART_METHOD_REGISTRY.to_string(),
            supported_methods,
            path: Some(value.clone()),
        };
    }

    // 3) 启动文件夹快捷方式
    if let Some(link) = startup_folder_link_path() {
        if link.exists() {
            return AutoStartState {
                enabled: true,
                method: AUTOSTART_METHOD_STARTUP_FOLDER.to_string(),
                supported_methods,
                path: Some(link.to_string_lossy().to_string()),
            };
        }
    }

    AutoStartState {
        enabled: false,
        method: AUTOSTART_METHOD_TASK_SCHEDULER.to_string(),
        supported_methods,
        path: None,
    }
}

#[cfg(target_os = "windows")]
async fn apply_windows_autostart(
    enabled: bool,
    method: Option<String>,
) -> Result<AutoStartState, String> {
    let requested = method.unwrap_or_else(|| AUTOSTART_METHOD_TASK_SCHEDULER.to_string());
    if requested != AUTOSTART_METHOD_REGISTRY
        && requested != AUTOSTART_METHOD_TASK_SCHEDULER
        && requested != AUTOSTART_METHOD_STARTUP_FOLDER
    {
        return Err(format!("不支持的自启动方式: {}", requested));
    }

    log::info!("[autostart] 应用自启动设置: enabled={}, method={}", enabled, requested);

    if !enabled {
        let mut errors = Vec::new();
        if let Err(e) = disable_registry_autostart() {
            errors.push(e);
        }
        if let Err(e) = disable_task_scheduler_autostart().await {
            errors.push(e);
        }
        if let Err(e) = disable_startup_folder_autostart() {
            errors.push(e);
        }
        if !errors.is_empty() {
            log::error!("[autostart] 关闭自启动存在失败项: {}", errors.join("; "));
            return Err(errors.join("; "));
        }
        log::info!("[autostart] 已关闭所有自启动项");
        let mut state = detect_windows_autostart().await;
        state.enabled = false;
        state.method = requested;
        state.path = None;
        return Ok(state);
    }

    let enabled_path = match requested.as_str() {
        AUTOSTART_METHOD_REGISTRY => {
            let p = enable_registry_autostart()?;
            if let Err(e) = disable_task_scheduler_autostart().await {
                log::warn!("[autostart] 清理任务计划失败: {}", e);
            }
            if let Err(e) = disable_startup_folder_autostart() {
                log::warn!("[autostart] 清理启动文件夹失败: {}", e);
            }
            p
        }
        AUTOSTART_METHOD_TASK_SCHEDULER => {
            let p = enable_task_scheduler_autostart().await?;
            if let Err(e) = disable_registry_autostart() {
                log::warn!("[autostart] 清理注册表启动项失败: {}", e);
            }
            if let Err(e) = disable_startup_folder_autostart() {
                log::warn!("[autostart] 清理启动文件夹失败: {}", e);
            }
            p
        }
        AUTOSTART_METHOD_STARTUP_FOLDER => {
            let p = enable_startup_folder_autostart().await?;
            if let Err(e) = disable_registry_autostart() {
                log::warn!("[autostart] 清理注册表启动项失败: {}", e);
            }
            if let Err(e) = disable_task_scheduler_autostart().await {
                log::warn!("[autostart] 清理任务计划失败: {}", e);
            }
            p
        }
        _ => unreachable!(),
    };

    log::info!("[autostart] 已启用自启动: method={}, path={}", requested, enabled_path);
    let mut state = detect_windows_autostart().await;
    if !state.enabled {
        state.enabled = true;
        state.method = requested;
        state.path = Some(enabled_path);
    }
    Ok(state)
}

// ============ Windows 自启动项迁移（productName 改名兼容） ============

/// 开机自启注册表项的规范键名。
/// 必须与 lib.rs 中 autostart 插件的 `.app_name(...)` 保持一致，
/// 否则插件 isEnabled() 与注册表实际项会错位。
#[cfg(target_os = "windows")]
pub const AUTOSTART_ENTRY_NAME: &str = "ADMT";

/// 供插件初始化读取的规范键名（跨平台，避免调用方条件编译）。
pub fn autostart_entry_name() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        AUTOSTART_ENTRY_NAME
    }
    #[cfg(not(target_os = "windows"))]
    {
        "ADMT"
    }
}

/// 历史键名：v1.5.8 之前 productName 为「玩机管家」，更早版本曾用 identifier。
#[cfg(target_os = "windows")]
const LEGACY_AUTOSTART_NAMES: [&str; 2] = ["玩机管家", "com.lacs.admt"];

#[cfg(target_os = "windows")]
const RUN_KEY_PATH: &str = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run";

/// 从注册表启动命令中提取 exe 路径（去掉外层引号与参数）。
#[cfg(target_os = "windows")]
fn extract_exe_path(command: &str) -> String {
    let trimmed = command.trim();
    if let Some(rest) = trimmed.strip_prefix('"') {
        if let Some(end) = rest.find('"') {
            return rest[..end].to_string();
        }
    }
    trimmed.split_whitespace().next().unwrap_or("").to_string()
}

/// 迁移历史自启动项到规范键名，并修正失效的程序路径（幂等）。
///
/// 背景：v1.5.8 将 productName 从「玩机管家」改为「ADMT」，而 Tauri autostart
/// 插件以 productName 作为 Run 注册表键名。旧键残留会导致：界面读 ADMT 键显示
/// 未启用、旧键仍在开机拉起旧路径程序，或用户开启后新旧键并存（启动两次）。
/// 每次启动执行以下校正：
///   1. 历史键存在 → 删除；若规范键缺失则按「用户此前已开启」用当前 exe 路径重建。
///   2. 规范键存在但指向的 exe 已不存在 → 用当前 exe 路径更新。
#[cfg(target_os = "windows")]
pub fn migrate_legacy_autostart_entry() {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let run_key = match hkcu.open_subkey_with_flags(RUN_KEY_PATH, KEY_READ | KEY_SET_VALUE) {
        Ok(k) => k,
        Err(e) => {
            log::warn!("[autostart] 打开启动项注册表失败: {}", e);
            return;
        }
    };

    let current_exe = match std::env::current_exe() {
        Ok(p) => p,
        Err(e) => {
            log::warn!("[autostart] 获取当前程序路径失败: {}", e);
            return;
        }
    };
    let exe_str = current_exe.to_string_lossy().to_string();
    let value = format!("\"{}\"", exe_str);

    // 1) 收集并清理历史键
    let mut legacy_was_enabled = false;
    for name in LEGACY_AUTOSTART_NAMES {
        if let Ok(old) = run_key.get_value::<String, _>(name) {
            log::info!("[autostart] 发现历史启动项 [{}] = {}", name, old);
            legacy_was_enabled = true;
            if let Err(e) = run_key.delete_value(name) {
                log::warn!("[autostart] 删除历史启动项 [{}] 失败: {}", name, e);
            }
        }
    }

    // 2) 规范键：路径失效则更新；缺失且历史键曾开启则重建
    match run_key.get_value::<String, _>(AUTOSTART_ENTRY_NAME) {
        Ok(existing) => {
            let path_part = extract_exe_path(&existing);
            if path_part.is_empty() || !std::path::Path::new(&path_part).exists() {
                log::info!(
                    "[autostart] 启动项路径失效 ({})，更新为 {}",
                    path_part,
                    exe_str
                );
                if let Err(e) = run_key.set_value(AUTOSTART_ENTRY_NAME, &value) {
                    log::warn!("[autostart] 更新启动项路径失败: {}", e);
                }
            }
        }
        Err(_) => {
            if legacy_was_enabled {
                log::info!("[autostart] 迁移历史启动项到 [{}] = {}", AUTOSTART_ENTRY_NAME, value);
                if let Err(e) = run_key.set_value(AUTOSTART_ENTRY_NAME, &value) {
                    log::warn!("[autostart] 写入规范启动项失败: {}", e);
                }
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn migrate_legacy_autostart_entry() {}

// ============ macOS / Linux 特定实现（沿用 autostart 插件：LaunchAgent / .desktop） ============

#[cfg(not(target_os = "windows"))]
fn system_autostart_methods() -> Vec<String> {
    vec![AUTOSTART_METHOD_SYSTEM.to_string()]
}

#[cfg(not(target_os = "windows"))]
async fn system_autostart_state(app: &tauri::AppHandle) -> Result<AutoStartState, String> {
    use tauri_plugin_autostart::ManagerExt;

    let enabled = app
        .autolaunch()
        .is_enabled()
        .map_err(|e| format!("读取自启动状态失败: {}", e))?;
    Ok(AutoStartState {
        enabled,
        method: AUTOSTART_METHOD_SYSTEM.to_string(),
        supported_methods: system_autostart_methods(),
        path: None,
    })
}

#[cfg(not(target_os = "windows"))]
async fn apply_system_autostart(
    app: &tauri::AppHandle,
    enabled: bool,
) -> Result<AutoStartState, String> {
    use tauri_plugin_autostart::ManagerExt;

    log::info!("[autostart] 应用自启动设置: enabled={}", enabled);
    let manager = app.autolaunch();
    let result = if enabled {
        manager.enable()
    } else {
        manager.disable()
    };
    result.map_err(|e| {
        log::error!("[autostart] 写入系统自启动失败: {}", e);
        format!("设置自启动失败: {}", e)
    })?;
    system_autostart_state(app).await
}

// 辅助 trait
trait Pipe<T> {
    fn pipe<F, R>(self, f: F) -> R
    where
        F: FnOnce(T) -> R;
}

impl<T> Pipe<T> for T {
    fn pipe<F, R>(self, f: F) -> R
    where
        F: FnOnce(T) -> R,
    {
        f(self)
    }
}

/// 获取系统主题（支持 Windows 注册表和系统检测，返回 "dark" 或 "light"）
#[tauri::command]
pub async fn get_system_theme<R: Runtime>(app: AppHandle<R>) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Ok(key) = hkcu.open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize") {
            if let Ok(val) = key.get_value::<u32, _>("AppsUseLightTheme") {
                if val == 0 {
                    return Ok("dark".to_string());
                } else {
                    return Ok("light".to_string());
                }
            }
        }
    }

    if let Some(window) = app.get_webview_window("main") {
        if let Ok(theme) = window.theme() {
            return match theme {
                tauri::Theme::Dark => Ok("dark".to_string()),
                tauri::Theme::Light => Ok("light".to_string()),
                _ => Ok("light".to_string()),
            };
        }
    }

    Ok("light".to_string())
}

