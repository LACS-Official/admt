//! 打包后「资源根目录」解析。
//!
//! Tauri 在 Linux 上把 `bundle.resources` 安装到 `/usr/lib/<productName>/`，
//! 而主程序位于 `/usr/bin/<binary>`，两者不同级；Windows 则放在 exe 同级，
//! macOS 放在 `.app/Contents/Resources`。历史代码只枚举 `current_exe().parent()`，
//! 导致 Linux deb 版找不到 `tools/adb-bin/adb`、`tools/scrcpy/scrcpy`，
//! 表现为 "ADB executable not found"、设备检测不可用。
//!
//! 这里集中给出候选根目录，供 ADB / Fastboot / scrcpy 等工具查找复用。

use std::path::PathBuf;

/// 已知产品名：Linux 专属配置覆盖为 `admt`；1.5.7 及更早的 deb 使用中文产品名；
/// `admt-lacs` 是 Cargo 包名，作为额外兼容项。
#[cfg(target_os = "linux")]
const PRODUCT_NAMES: &[&str] = &["admt", "玩机管家", "admt-lacs"];

/// 按优先级返回资源根目录候选。
pub fn resource_roots() -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = Vec::new();

    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            // Windows / 便携版：资源与 exe 同级
            roots.push(exe_dir.to_path_buf());
            // 旧布局：resources 子目录
            roots.push(exe_dir.join("resources"));

            #[cfg(target_os = "macos")]
            {
                // .app/Contents/MacOS/<binary> -> .app/Contents/Resources。
                // 用词法方式消除 ".."（不做 canonicalize，避免符号链接与 Windows UNC 前缀影响），
                // 与 Tauri 官方 resource_dir() 的 macOS 结果一致，且返回路径不带 .. 。
                if let Some(contents) = exe_dir.parent() {
                    roots.push(contents.join("Resources"));
                } else {
                    roots.push(exe_dir.join("../Resources"));
                }
            }

            #[cfg(target_os = "linux")]
            for name in PRODUCT_NAMES {
                // cargo 输出目录：target/<profile>/../lib/<name>
                roots.push(exe_dir.join("../lib").join(name));
            }
        }
    }

    #[cfg(target_os = "linux")]
    {
        // AppImage：APPDIR/usr/lib/<name>
        if let Ok(appdir) = std::env::var("APPDIR") {
            for name in PRODUCT_NAMES {
                roots.push(
                    PathBuf::from(&appdir)
                        .join("usr")
                        .join("lib")
                        .join(name),
                );
            }
        }
        // deb / rpm：/usr/lib/<name>
        for name in PRODUCT_NAMES {
            roots.push(PathBuf::from("/usr").join("lib").join(name));
        }
        // 兜底：/usr/lib 下任意含 tools/ 的一级目录。
        // 覆盖历史版本或自定义 productName，无需逐个硬编码；只扫一级目录，开销可忽略。
        if let Ok(entries) = std::fs::read_dir("/usr/lib") {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() && path.join("tools").is_dir() && !roots.contains(&path) {
                    roots.push(path);
                }
            }
        }
    }

    roots
}

/// 工具可执行文件的候选相对路径（相对资源根目录，按优先级）。
pub fn tool_relative_paths(filename: &str) -> Vec<PathBuf> {
    let platform_dir = if cfg!(windows) {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    };

    vec![
        // 当前打包布局：tools/adb-bin
        PathBuf::from("tools").join("adb-bin").join(filename),
        // 历史布局：tools/adb/<os> / tools/adb
        PathBuf::from("tools")
            .join("adb")
            .join(platform_dir)
            .join(filename),
        PathBuf::from("tools").join("adb").join(filename),
        // 少数便携版把工具直接放在根或 adb 子目录
        PathBuf::from("tools").join(filename),
        PathBuf::from("adb").join(filename),
        PathBuf::from(filename),
    ]
}

/// 在候选资源根下按相对路径查找第一个存在的文件（纯函数，便于测试）。
pub fn find_in_roots(roots: &[PathBuf], relative_paths: &[PathBuf]) -> Option<PathBuf> {
    for root in roots {
        for rel in relative_paths {
            let candidate = root.join(rel);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

/// 便捷入口：在全部资源根中查找工具可执行文件。
pub fn find_tool(filename: &str) -> Option<PathBuf> {
    find_in_roots(&resource_roots(), &tool_relative_paths(filename))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(tag: &str) -> PathBuf {
        let base = std::env::temp_dir().join(format!(
            "admt-paths-{tag}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&base);
        base
    }

    #[test]
    fn find_in_roots_respects_priority() {
        let base = temp_root("priority");
        let first = base.join("first");
        let second = base.join("second");
        std::fs::create_dir_all(first.join("tools/adb-bin")).unwrap();
        std::fs::create_dir_all(second.join("tools/adb-bin")).unwrap();
        std::fs::write(first.join("tools/adb-bin/adb"), b"x").unwrap();
        std::fs::write(second.join("tools/adb-bin/adb"), b"x").unwrap();

        let roots = vec![first.clone(), second];
        let rels = tool_relative_paths("adb");
        assert_eq!(
            find_in_roots(&roots, &rels),
            Some(first.join("tools/adb-bin/adb"))
        );
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn linux_deb_layout_is_discoverable() {
        // 模拟 deb：exe 在 /usr/bin，资源在 /usr/lib/admt/tools/adb-bin
        let base = temp_root("deb");
        let resource = base.join("usr/lib/admt");
        std::fs::create_dir_all(resource.join("tools/adb-bin")).unwrap();
        std::fs::write(resource.join("tools/adb-bin/adb"), b"x").unwrap();
        std::fs::write(resource.join("tools/adb-bin/fastboot"), b"x").unwrap();

        let roots = vec![base.join("usr/bin"), resource.clone()];
        assert_eq!(
            find_in_roots(&roots, &tool_relative_paths("adb")),
            Some(resource.join("tools/adb-bin/adb"))
        );
        assert_eq!(
            find_in_roots(&roots, &tool_relative_paths("fastboot")),
            Some(resource.join("tools/adb-bin/fastboot"))
        );
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn scrcpy_relative_layout() {
        let base = temp_root("scrcpy");
        let resource = base.join("usr/lib/admt");
        std::fs::create_dir_all(resource.join("tools/scrcpy")).unwrap();
        std::fs::write(resource.join("tools/scrcpy/scrcpy"), b"x").unwrap();

        let rels = vec![
            PathBuf::from("tools").join("scrcpy").join("scrcpy"),
            PathBuf::from("tools").join("scrcpy").join("scrcpy-server"),
        ];
        assert_eq!(
            find_in_roots(&[resource.clone()], &rels),
            Some(resource.join("tools/scrcpy/scrcpy"))
        );
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn macos_app_bundle_layout_is_discoverable() {
        // 模拟 .app：二进制在 Contents/MacOS，资源在 Contents/Resources。
        // macOS 分支产出的根是 exe_dir.join("../Resources")（未规范化的 .. 由 is_file() 解析），
        // 这里用纯函数固定布局假设，任何平台都能跑，不依赖 #[cfg(target_os = "macos")]。
        let base = temp_root("macos");
        let macos_dir = base.join("ADMT.app/Contents/MacOS");
        let resources = base.join("ADMT.app/Contents/Resources");
        std::fs::create_dir_all(resources.join("tools/adb-bin")).unwrap();
        std::fs::create_dir_all(resources.join("tools/scrcpy")).unwrap();
        // 真实 .app 布局中 MacOS 目录必然存在（二进制就在其中）。
        // 平台差异：Linux/macOS 内核逐组件解析路径，`MacOS/../Resources` 要求 MacOS 真实存在；
        // Windows 的 Win32 层在调用前词法规范化消除 `..`，无此要求。
        std::fs::create_dir_all(&macos_dir).unwrap();
        std::fs::write(resources.join("tools/adb-bin/adb"), b"x").unwrap();
        std::fs::write(resources.join("tools/adb-bin/fastboot"), b"x").unwrap();
        std::fs::write(resources.join("tools/scrcpy/scrcpy"), b"x").unwrap();

        // 真实 resource_roots() 在 macOS 产出：exe 同级、exe 同级/resources、Contents/Resources
        let roots = vec![
            macos_dir.clone(),
            macos_dir.join("resources"),
            resources.clone(),
        ];
        let adb_rels = tool_relative_paths("adb");
        let fb_rels = tool_relative_paths("fastboot");
        assert_eq!(
            find_in_roots(&roots, &adb_rels),
            Some(resources.join(&adb_rels[0]))
        );
        assert_eq!(
            find_in_roots(&roots, &fb_rels),
            Some(resources.join(&fb_rels[0]))
        );
        let scrcpy_rels = vec![
            PathBuf::from("tools").join("scrcpy").join("scrcpy"),
            PathBuf::from("tools").join("scrcpy").join("scrcpy-server"),
        ];
        assert_eq!(
            find_in_roots(&roots, &scrcpy_rels),
            Some(resources.join(&scrcpy_rels[0]))
        );

        // 兼容：即便调用方传入带 .. 的旧式根，也应能命中（is_file() 会由 OS 解析 ..）
        let legacy_roots = vec![macos_dir.join("../Resources")];
        assert!(
            find_in_roots(&legacy_roots, &adb_rels)
                .map_or(false, |p| p.is_file()),
            "legacy .. root should still resolve"
        );
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn resource_roots_never_empty() {
        assert!(!resource_roots().is_empty());
    }
}
