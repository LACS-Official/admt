use std::env;
use std::process::Command;

fn main() {
    // 确保OUT_DIR环境变量可用
    let _out_dir = env::var("OUT_DIR").unwrap_or_else(|_| {
        // 如果OUT_DIR未设置，使用默认值
        println!("cargo:warning=OUT_DIR not set, using default value");
        "target/build".to_string()
    });

    // 设置构建时间
    let build_date = chrono::Utc::now()
        .format("%Y-%m-%d %H:%M:%S UTC")
        .to_string();
    println!("cargo:rustc-env=BUILD_DATE={}", build_date);

    // 尝试获取Git提交哈希
    if let Ok(output) = Command::new("git")
        .args(["rev-parse", "--short", "HEAD"])
        .output()
    {
        if output.status.success() {
            let git_hash = String::from_utf8_lossy(&output.stdout).trim().to_string();
            println!("cargo:rustc-env=GIT_HASH={}", git_hash);
        }
    }

    // 设置构建环境
    let profile = env::var("PROFILE").unwrap_or_else(|_| "unknown".to_string());
    println!("cargo:rustc-env=BUILD_PROFILE={}", profile);

    // 检查是否为调试构建
    if profile == "debug" {
        println!("cargo:rustc-cfg=debug_build");
    }

    // 在发布构建中自动启用隐藏控制台特性
    if profile == "release" {
        println!("cargo:rustc-cfg=hide_console");
        println!("cargo:rustc-cfg=release_build");
        println!("cargo:warning=Building in release mode with hidden console windows");
    }

    // Windows平台特定配置
    if cfg!(target_os = "windows") {
        println!("cargo:rustc-link-lib=user32");
        println!("cargo:rustc-link-lib=kernel32");
        println!("cargo:rustc-cfg=windows_platform");

        // 清理后台可能遗留并锁死 tools/adb-bin 文件的残留进程（如卡住的 fastboot / adb 僵尸进程），
        // 避免 Tauri 复制静态资源时发生 "另一个程序正在使用此文件，进程无法访问。(os error 32)"
        let _ = Command::new("taskkill")
            .args(["/F", "/IM", "fastboot.exe", "/T"])
            .output();
        let _ = Command::new("taskkill")
            .args(["/F", "/IM", "adb.exe", "/T"])
            .output();
    }

    // 设置环境变量区分开发/发布模式
    if profile == "debug" {
        println!("cargo:rustc-env=APP_MODE=development");
    } else {
        println!("cargo:rustc-env=APP_MODE=production");
    }

    // 注入 Tauri / Rust 工具链版本，供关于页「运行环境」卡片展示
    let rustc_v = Command::new("rustc")
        .arg("-V")
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default();
    println!("cargo:rustc-env=ADMT_RUSTC_VERSION={}", rustc_v);

    let mut tauri_v = String::new();
    if let Ok(lock) = std::fs::read_to_string("Cargo.lock") {
        let mut hit = false;
        for line in lock.lines() {
            let l = line.trim();
            if l == "name = \"tauri\"" {
                hit = true;
                continue;
            }
            if hit {
                if let Some(v) = l.strip_prefix("version = \"") {
                    tauri_v = v.trim_end_matches('"').to_string();
                    break;
                }
            }
        }
    }
    println!("cargo:rustc-env=ADMT_TAURI_VERSION={}", tauri_v);

    tauri_build::build()
}
