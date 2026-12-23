#![recursion_limit = "512"]

mod adb;
mod adb_commands;
mod browser;
mod cache;
mod commands;
mod conversation_workspace;
mod core;
mod device;
mod download_manager;
mod downloads;
mod error;
mod fastboot;
mod mcp;
mod paths;
mod pty;
mod root;
mod sys;
mod system_features;
mod utils;
mod version;
use crate::commands::{
    activate_application, backup_partition, cancel_download, check_activation_status,
    check_adb_availability, check_device_connection, check_fastboot_availability,
    check_file_exists, check_process_alive, cleanup_downloads, clear_all_cache, delete_file,
    diagnose_adb_fastboot_paths, download_and_extract_software, download_apk, download_file,
    execute_adb_command_with_path, execute_script_in_new_window, exit_app, fastboot_flash_image,
    fastboot_get_anti_rollback, fastboot_get_var,
    get_apk_files, get_app_config, get_app_environment, get_cache_stats,
    get_default_download_directory, list_ai_artifacts, get_detailed_device_fingerprint, get_device_connection_info,
    get_device_fingerprint, get_device_memory_storage_info, get_device_partitions,
    get_device_performance_info, get_device_properties, get_device_realtime_monitor_data,
    get_download_size, get_downloads_directory, get_file_hash, get_platform_info,
    get_resource_path, get_security_config, get_system_arch, get_window_always_on_top,
    invalidate_device_cache, is_debug_mode, open_devtools, open_folder, launch_software_resource, read_chat_text_file, read_json_file,
    read_resource_file, save_app_config, scan_devices, set_window_always_on_top, set_window_material, terminate_process,
    validate_activation_code_format, validate_local_activation_data, validate_security_config,
    webdav_get_config, webdav_save_config, webdav_test_connection, webdav_upload_backup,
    webdav_list_backups, webdav_download_backup, webdav_delete_backup, webdav_record_backup,
    check_activation_expiry, verify_command_safety, watch_config_file, watch_fastboot_config_file, write_json_file, parse_local_rom,
    extract_local_partition, parse_online_rom, extract_online_partition, cancel_online_extraction,
    is_admin, restart_as_admin,
    detect_flash_device, check_flash_env, launch_flash_tool, flash_cli_run, flash_cli_stop,
    check_adb_conflicts, get_diagnostic_info,
    parse_flash_package, extract_flash_package, parse_flash_script, decrypt_oppo_package,
    read_flash_script, write_flash_script, patch_flash_script_arb, patch_flash_package_arb,
            get_host_network_info, execute_host_command, yuanbao_search,
    discover_companion_devices, toggle_companion_window, start_discovery_responder,
    get_companion_hotkey, set_companion_hotkey, get_companion_enabled, set_companion_enabled,
    prepare_companion_upload, cleanup_companion_upload,
};

use crate::adb::app::app_management::*;
use crate::adb::command::adb_command_runer::{
    execute_adb_command, execute_adb_command_direct, execute_ssh_command, execute_batch_file, execute_batch_file_stream,
    finish_adb_service,
};
use crate::adb::command::adb_system_controler::{
    fix_usb3_connection, restart_adb_service, unfix_usb3_connection,
};
use crate::adb::device::device_reboot::reboot_device;
use crate::adb::file::file::{list_device_files, pull_file, push_file};
use crate::adb::scrcpy::key_mapping::{
    capture_device_screen, delete_key_mapping_profile, get_key_mapping_diagnostics,
    get_key_mapping_profiles, inject_key_mapping_event, is_key_mapping_active,
    save_key_mapping_profile, simulate_key_mapping_touch, start_key_mapping, stop_key_mapping,
    KeyMappingManager,
};
use crate::adb::scrcpy::screen_mirror::{
    check_screen_mirror_support, diagnose_scrcpy, get_active_mirror_sessions, is_device_mirroring,
    start_screen_mirror, stop_screen_mirror, stop_all_screen_mirrors, MirrorManager,
};
use crate::adb_commands::{get_adb_tools_info, verify_adb_tools_integrity};
use crate::cache::cache_cleanup_task;
use crate::core::log::{
    cleanup_expired_logs, clear_all_logs, clear_logs, get_log_file_info, get_log_statistics,
    get_logs, get_tool_paths_status, initialize_log_directory, persist_log, persist_log_to_file,
    read_plugin_log_files, verify_tools_integrity,
};
use core::log::*;
use downloads::get_rom::{download_rom, fetch_rom_list, get_rom_download_url};
use fastboot::command::fastboot_command_runner::{
    execute_fastboot_command, execute_fastboot_command_with_path, get_current_active_slot,
    get_slot_info, switch_ab_partition,
};
use sys::sys_tool_opener::{open_device_manager, open_task_manager};
use tauri::Manager;
use tauri_plugin_global_shortcut::{Builder as GlobalShortcutBuilder, GlobalShortcutExt, ShortcutState};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(MirrorManager::new())
        .manage(KeyMappingManager::new())
        .manage(pty::PtyManager::new())
        // 固定自启动注册表键名，避免随 productName 变化（v1.5.8 曾从「玩机管家」改为「ADMT」）
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name(system_features::autostart_entry_name())
                .build(),
        )
        .plugin(
            tauri_plugin_log::Builder::new()
                .targets([
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Stdout),
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::LogDir { file_name: Some("admt".into()) }),
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Webview),
                ])
                .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepAll)
                .build(),
        )
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(
            GlobalShortcutBuilder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        let a = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = crate::commands::companion::toggle_companion_window(a).await;
                        });
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            log::info!("[app] 检测到重复启动，唤起主窗口");
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_skip_taskbar(false);
                // 最小化的窗口 show() 不会还原，必须先 unminimize；
                // 置顶闪现规避 Windows 前台权限限制，窗口已在置顶时跳过以免覆盖用户设置。
                let was_topmost = window.is_always_on_top().unwrap_or(false);
                if let Err(e) = window.unminimize() {
                    log::warn!("[app] unminimize 失败: {e}");
                }
                if let Err(e) = window.show() {
                    log::error!("[app] show 主窗口失败: {e}");
                }
                if !was_topmost {
                    let _ = window.set_always_on_top(true);
                }
                if let Err(e) = window.set_focus() {
                    log::warn!("[app] set_focus 失败: {e}");
                }
                if !was_topmost {
                    let _ = window.set_always_on_top(false);
                }
                // 防止窗口被记到已断开的显示器/屏幕外：拉回当前显示器工作区
                if let (Ok(pos), Some(monitor)) = (window.outer_position(), window.current_monitor().ok().flatten().or_else(|| window.primary_monitor().ok().flatten())) {
                    let wa = monitor.work_area();
                    let size = window.outer_size().unwrap_or_default();
                    let (x, y, w, h) = (pos.x, pos.y, size.width as i32, size.height as i32);
                    let out = x + w < wa.position.x
                        || y + h < wa.position.y
                        || x > wa.position.x + wa.size.width as i32
                        || y > wa.position.y + wa.size.height as i32;
                    if out {
                        let nx = wa.position.x + ((wa.size.width as i32 - w) / 2).max(0);
                        let ny = wa.position.y + ((wa.size.height as i32 - h) / 2).max(0);
                        log::warn!("[app] 主窗口在可视区外，拉回显示器中央 ({nx},{ny})");
                        let _ = window.set_position(tauri::PhysicalPosition::new(nx, ny));
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                }
                // 校验最终可见性，便于日志排查「点了没反应只能杀后台」
                match window.is_visible() {
                    Ok(true) => log::info!("[app] 主窗口已唤起"),
                    Ok(false) => log::error!("[app] 主窗口仍不可见，用户可能需要从托盘恢复或重启"),
                    Err(e) => log::warn!("[app] 查询窗口可见性失败: {e}"),
                }
            } else {
                log::error!("[app] 重复启动但找不到 main 窗口");
            }
        }))
        .invoke_handler(tauri::generate_handler![
            version::get_app_version,
            version::get_app_info,
            version::check_for_updates,
            crate::adb::pairing::start_adb_pairing_server,
            crate::adb::pairing::stop_adb_pairing_server,
            scan_devices,
            execute_adb_command,
            execute_adb_command_direct,
            execute_ssh_command,
            get_resource_path,
            read_resource_file,
            execute_adb_command_with_path,
            verify_command_safety,
            read_chat_text_file,
            yuanbao_search,
            discover_companion_devices,
            toggle_companion_window,
            get_companion_hotkey,
            set_companion_hotkey,
            get_companion_enabled,
            set_companion_enabled,
            prepare_companion_upload,
            cleanup_companion_upload,
            execute_fastboot_command,
            execute_fastboot_command_with_path,
            switch_ab_partition,
            get_current_active_slot,
            get_slot_info,
            get_adb_tools_info,
            verify_adb_tools_integrity,
            reboot_device,
            install_apk,
            get_current_app,
            get_frozen_apps,
            push_file,
            pull_file,
            list_device_files,
            get_device_properties,
            get_installed_apps,
            get_installed_apps_batch,
            uninstall_app,
            get_apk_info,
            batch_install_apks,
            batch_uninstall_apps,
            check_adb_availability,
            check_fastboot_availability,
            fastboot_flash_image,
            fastboot_get_anti_rollback,
            fastboot_get_var,
            diagnose_adb_fastboot_paths,
            get_device_performance_info,
            get_device_memory_storage_info,
            get_device_realtime_monitor_data,
            check_device_connection,
            get_device_connection_info,
            // 深度刷机 Phase 1：检测与环境体检（零写入）
            detect_flash_device,
            check_flash_env,
    check_adb_conflicts,
    get_diagnostic_info,
            launch_flash_tool,
            flash_cli_run,
            flash_cli_stop,
            // 完整线刷包：小米 fastboot 脚本包 / OPPO·一加·realme 加密容器解包
            parse_flash_package,
            extract_flash_package,
            parse_flash_script,
            decrypt_oppo_package,
            // 刷机脚本编辑与防回滚（ARB）自动改写
            read_flash_script,
            write_flash_script,
            patch_flash_script_arb,
            patch_flash_package_arb,
            download_apk,
            get_download_size,
            download_file,
            cancel_download,
            get_downloads_directory,
            get_apk_files,
            cleanup_downloads,
            get_file_hash,
            check_screen_mirror_support,
            diagnose_scrcpy,
            start_screen_mirror,
            stop_screen_mirror,
            stop_all_screen_mirrors,
            get_active_mirror_sessions,
            is_device_mirroring,
            // 投屏按键映射
            start_key_mapping,
            stop_key_mapping,
            is_key_mapping_active,
            get_key_mapping_profiles,
            save_key_mapping_profile,
            delete_key_mapping_profile,
            simulate_key_mapping_touch,
            capture_device_screen,
            inject_key_mapping_event,
            get_key_mapping_diagnostics,
            validate_activation_code_format,
            activate_application,
            check_activation_status,
            validate_local_activation_data,
            check_activation_expiry,
            get_device_fingerprint,
            get_app_config,
            save_app_config,
            get_security_config,
            validate_security_config,
            get_platform_info,
            get_system_arch,
            open_devtools,
            is_debug_mode,
            is_admin,
            restart_as_admin,
            get_host_network_info,
            execute_host_command,
            set_window_always_on_top,
            set_window_material,
            get_window_always_on_top,
            get_app_environment,
            download_and_extract_software,
            get_default_download_directory,
            list_ai_artifacts,
            conversation_workspace::set_active_conversation,
            conversation_workspace::get_conversation_workspace,
            browser::browser_open_window,
            open_folder,
            launch_software_resource,
            check_file_exists,
            delete_file,
            read_json_file,
            write_json_file,
            watch_config_file,
            watch_fastboot_config_file,
            execute_script_in_new_window,
            get_cache_stats,
            clear_all_cache,
            invalidate_device_cache,
            // 设置备份（WebDAV）
            webdav_get_config,
            webdav_save_config,
            webdav_test_connection,
            webdav_upload_backup,
            webdav_list_backups,
            webdav_download_backup,
            webdav_delete_backup,
            webdav_record_backup,
            fetch_rom_list,
            download_rom,
            get_rom_download_url,
            // 日志系统命令
            initialize_log_directory,
            persist_log,
            persist_log_to_file,
            get_logs,
            get_log_statistics,
            clear_logs,
            cleanup_expired_logs,
            cleanup_logs_by_retention,
            write_logs_to_file,
            clear_all_logs,
            get_log_file_info,
            read_plugin_log_files,
            // 工具路径监控命令
            get_tool_paths_status,
            verify_tools_integrity,
            // 杂项控制功能命令
            restart_adb_service,
            fix_usb3_connection,
            unfix_usb3_connection,
            execute_batch_file,
            execute_batch_file_stream,
            finish_adb_service,
            open_device_manager,
            open_task_manager,
            get_detailed_device_fingerprint,
            // 系统功能
            system_features::set_window_close_behavior,
            system_features::should_minimize_to_tray,
            system_features::get_window_close_behavior,
            system_features::create_system_tray,
            system_features::setup_tray_event_listener,
            system_features::update_tray_menu,
            system_features::update_tray_icon,
            system_features::update_tray_tooltip,
            system_features::is_system_tray_supported,
            system_features::destroy_system_tray,
            system_features::get_current_app_path,
            system_features::get_autostart_state,
            system_features::apply_autostart,
            system_features::get_system_theme,
            exit_app,
            terminate_process,
            check_process_alive,
            crate::root::patch::patch_boot_image_local,
            crate::root::patch::get_root_patch_capabilities,
            crate::root::patch::ensure_root_patch_tool,
            crate::root::workflow::root_preflight,
            crate::root::workflow::root_wait_for_fastboot,
            crate::root::workflow::root_wait_for_adb,
            crate::root::workflow::root_verify_root,
            crate::root::workflow::root_backup_image,
            crate::root::workflow::root_list_backups,
            crate::root::workflow::root_append_workflow_log,
            crate::root::workflow::root_prepare_device_patch,
            crate::root::workflow::root_scan_device_patched_images,
            crate::root::workflow::root_collect_device_patch,
            crate::root::workflow::root_restore_backup,
            crate::root::workflow::root_flash_patched_image,
            crate::root::workflow::root_detect_kmi,
            crate::root::workflow::root_check_image_version,
            get_device_partitions,
            backup_partition,
            export_apk,
            parse_local_rom,
            extract_local_partition,
            parse_online_rom,
            extract_online_partition,
            cancel_online_extraction,
            // Fastboot 分区管理与镜像解析命令
            fastboot::img::image_parser::inspect_partition_image,
            fastboot::img::image_parser::unpack_partition_image,
            fastboot::command::fastboot_partition::get_fastboot_partitions,
            fastboot::command::fastboot_partition::fastboot_flash_partition,
            fastboot::command::fastboot_partition::fastboot_fetch_partition,
            fastboot::command::fastboot_partition::extract_partition_via_adb,
            fastboot::command::fastboot_partition::fastboot_erase_partition,
            // MCP 本地服务命令
            mcp::start_mcp_server,
            mcp::stop_mcp_server,
            mcp::get_mcp_server_status,
            mcp::set_mcp_device_commands_allowed,
            mcp::mcp_execute_tool,
            // 内置交互式终端（ConPTY 会话）
            pty::pty_create,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_close,
            pty::pty_list,
        ])
        .setup(|_app| {
            // 初始化应用状态
            println!("ADMT Tauri application starting...");

            // 校正 Windows 开机自启项：迁移 productName 改名前的旧键并修复失效路径
            system_features::migrate_legacy_autostart_entry();

            // 设备互联中心总开关（持久化于 app_config_dir/companion.json）：
            // 关闭时既不启动 UDP 发现应答器，也不注册全局快捷键，
            // 与设置页里的「启用设备互联中心」开关保持一致。
            let hk_handle = _app.handle();
            let (hotkey, companion_enabled) = crate::commands::companion::read_companion_config(&hk_handle);
            if !companion_enabled {
                log::info!("[companion] 设备互联中心已在设置中关闭，跳过 UDP 发现应答器与全局快捷键注册");
            } else {
                // 启动 UDP 双端发现应答器：同一 Wi-Fi 下安卓端可发现本机
                if let Err(e) = start_discovery_responder() {
                    log::warn!("[companion] 启动 UDP 发现应答器失败: {e}");
                }

                // 全局快捷键呼出/隐藏「设备互联中心」——可在设置页自定义
                if hotkey.is_empty() {
                    log::info!("[global-shortcut] 呼出设备互联中心的全局快捷键已被用户禁用");
                } else if let Err(e) = _app.global_shortcut().register(hotkey.as_str()) {
                    log::warn!("[global-shortcut] 注册 {hotkey} 失败: {e}");
                } else {
                    log::info!("[global-shortcut] 已注册 {hotkey} 呼出设备互联中心");
                }
            }

            // 启动缓存清理任务（在应用启动后）
            tauri::async_runtime::spawn(async move {
                cache_cleanup_task().await;
            });

            // 启动日志保留定时清理任务：应用常驻期间按配置自动删除过期日志
            let retention_handle = _app.handle().clone();
            tauri::async_runtime::spawn(async move {
                log_retention_cleanup_task(retention_handle).await;
            });

            // PC 剪贴板变更监听：轮询系统剪贴板，变化时 emit 事件，
            // 前端据「电脑剪贴板自动同步」开关决定是否推送到手机（防回环由前端处理）
            let clip_handle = _app.handle().clone();
            std::thread::spawn(move || {
                use tauri::Emitter;
                let mut last: Option<String> = None;
                loop {
                    std::thread::sleep(std::time::Duration::from_millis(800));
                    let cur = match arboard::Clipboard::new().and_then(|mut cb| cb.get_text()) {
                        Ok(s) => s,
                        Err(_) => continue,
                    };
                    if cur.trim().is_empty() {
                        continue;
                    }
                    if last.as_deref() == Some(cur.as_str()) {
                        continue;
                    }
                    let had_baseline = last.is_some();
                    last = Some(cur.clone());
                    if !had_baseline {
                        continue; // 首次读取仅作基线，不广播
                    }
                    let _ = clip_handle.emit("companion://pc-clipboard-changed", cur);
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            // 主窗口关闭或销毁时兜底：未启用托盘最小化（直接关闭）或主窗口已被销毁时，
            // 同步清理后台工具与子窗口并退出整个进程，防止隐藏子窗口驻留后台导致二次启动无响应。
            if window.label() == "main" {
                if let tauri::WindowEvent::Destroyed = event {
                    log::info!("[app] 主窗口已销毁，清理后台任务并退出进程");
                    let app_handle = window.app_handle();
                    if let Some(mirror_mgr) = app_handle.try_state::<crate::adb::scrcpy::screen_mirror::MirrorManager>() {
                        mirror_mgr.cleanup_all();
                    }
                    app_handle.exit(0);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
