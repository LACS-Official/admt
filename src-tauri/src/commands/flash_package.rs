//! 完整线刷包支持
//!
//! 三大品牌的「完整线刷包」形态与处理方式：
//! - 小米：fastboot 脚本包（.tgz，含 flash_all.bat + 分区镜像）——解包后解析脚本顺序，
//!   逐分区 `fastboot flash` 执行，与官方 MiFlash 语义一致。
//! - OPPO / 一加 / realme：官方不提供 fastboot 脚本包。高通平台完整线刷 = .ofp/.ops 包
//!   （9008 EDL + Firehose Programmer），需先用 bkerler/oppo_decrypt 解包；解包产物
//!   （rawprogram*.xml + programmer + 镜像）与本工具 9008 线刷向导 rawxml 模式完全一致。
//!   MTK 平台 = mtkclient `wl` + 固件包内镜像目录。
//!
//! 命令：
//! - `parse_flash_package`：识别包类型并列出条目
//! - `extract_flash_package`：解包到指定目录
//! - `parse_flash_script`：解析 flash_all*.bat 官方刷写顺序
//! - `decrypt_oppo_package`：调用 bkerler/oppo_decrypt 解密解包 .ofp/.ops

use crate::error::Result;
use serde::Serialize;
use std::path::{Path, PathBuf};

fn run_tar(args: &[&str]) -> Result<std::process::Output> {
    std::process::Command::new("tar")
        .args(args)
        .output()
        .map_err(|e| crate::error::AdmtError::CommandFailed {
            command: format!("tar {}", args.join(" ")),
            error: format!("调用系统 tar 失败：{e}（Windows 10 1803+ 自带 bsdtar）"),
        })
}

fn detect_package_type(path: &str) -> (&'static str, bool) {
    let lower = path.to_lowercase();
    if lower.ends_with(".ofp") {
        ("oppo-ofp", true)
    } else if lower.ends_with(".ops") {
        ("oneplus-ops", true)
    } else if lower.ends_with(".tgz") || lower.ends_with(".tar.gz") || lower.ends_with(".tar") {
        ("tar-archive", false)
    } else if lower.ends_with(".zip") {
        ("zip-archive", false)
    } else {
        ("unknown", false)
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashPackageParseResult {
    pub package_type: String,
    pub needs_decrypt: bool,
    pub entries: Vec<String>,
}

/// 识别完整线刷包类型并列出包内条目（只读）。
#[tauri::command]
pub async fn parse_flash_package(package_path: String) -> Result<FlashPackageParseResult> {
    let (package_type, needs_decrypt) = detect_package_type(&package_path);
    log::info!("[flash-package] 解析包 {package_path}：类型 {package_type}");

    if needs_decrypt {
        // .ofp/.ops 为加密容器，需先经 bkerler/oppo_decrypt 解密解包
        return Ok(FlashPackageParseResult {
            package_type: package_type.to_string(),
            needs_decrypt,
            entries: Vec::new(),
        });
    }

    if package_type == "unknown" {
        return Err(crate::error::AdmtError::InvalidInput {
            message: format!("不支持的线刷包格式：{package_path}（支持 .tgz/.tar.gz/.tar/.zip/.ofp/.ops）"),
        });
    }

    let list_args: Vec<Vec<&str>> = if package_type == "zip-archive" {
        vec![vec!["-tf", &package_path]]
    } else {
        vec![vec!["-tzf", &package_path], vec!["-tf", &package_path]]
    };
    let mut entries = Vec::new();
    for args in list_args {
        let out = run_tar(&args)?;
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout);
            entries = text
                .lines()
                .map(|l| l.trim().to_string())
                .filter(|l| !l.is_empty())
                .collect();
            break;
        }
    }
    if entries.is_empty() {
        return Err(crate::error::AdmtError::CommandFailed {
            command: format!("tar -t {package_path}"),
            error: "无法读取包内条目（tar 解析失败或格式不支持）".to_string(),
        });
    }

    Ok(FlashPackageParseResult {
        package_type: package_type.to_string(),
        needs_decrypt,
        entries,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashPackageExtractResult {
    pub output_dir: String,
    pub files: Vec<String>,
    pub script_path: Option<String>,
    pub images: Vec<String>,
}

fn collect_files(dir: &Path, out: &mut Vec<PathBuf>) {
    if let Ok(rd) = std::fs::read_dir(dir) {
        for entry in rd.flatten() {
            let p = entry.path();
            if p.is_dir() {
                collect_files(&p, out);
            } else {
                out.push(p);
            }
        }
    }
}

/// 解包完整线刷包到指定目录（tar/zip 均走系统 bsdtar）。
#[tauri::command]
pub async fn extract_flash_package(
    package_path: String,
    out_dir: String,
) -> Result<FlashPackageExtractResult> {
    let (package_type, needs_decrypt) = detect_package_type(&package_path);
    if needs_decrypt {
        return Err(crate::error::AdmtError::InvalidInput {
            message: format!("{package_type} 为加密容器，请先使用解密解包命令"),
        });
    }
    if package_type == "unknown" {
        return Err(crate::error::AdmtError::InvalidInput {
            message: format!("不支持的线刷包格式：{package_path}"),
        });
    }

    let out = if package_type == "zip-archive" {
        run_tar(&["-xf", &package_path, "-C", &out_dir])?
    } else {
        match run_tar(&["-xzf", &package_path, "-C", &out_dir]) {
            Ok(o) if o.status.success() => o,
            _ => run_tar(&["-xf", &package_path, "-C", &out_dir])?,
        }
    };
    if !out.status.success() {
        return Err(crate::error::AdmtError::CommandFailed {
            command: format!("tar -x {package_path}"),
            error: String::from_utf8_lossy(&out.stderr).trim().to_string(),
        });
    }
    log::info!("[flash-package] 解包完成：{package_path} -> {out_dir}");

    let mut files = Vec::new();
    collect_files(Path::new(&out_dir), &mut files);
    let mut script_path = None;
    let mut images = Vec::new();
    for f in &files {
        let name = f
            .file_name()
            .map(|s| s.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if name.starts_with("flash_all") && name.ends_with(".bat") && script_path.is_none() {
            script_path = Some(f.to_string_lossy().to_string());
        }
        if name.ends_with(".img") || name.ends_with(".bin") {
            images.push(f.to_string_lossy().to_string());
        }
    }
    images.sort();

    Ok(FlashPackageExtractResult {
        output_dir: out_dir,
        files: files.iter().map(|p| p.to_string_lossy().to_string()).collect(),
        script_path,
        images,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashScriptStep {
    pub index: usize,
    /// `flash` = 刷写步骤；`other` = 其它 fastboot 指令（reboot/format/oem 等）
    pub kind: String,
    pub partition: Option<String>,
    pub image: Option<String>,
    pub command: String,
}

/// 解析小米 flash_all*.bat 的官方刷写顺序。
#[tauri::command]
pub async fn parse_flash_script(script_path: String) -> Result<Vec<FlashScriptStep>> {
    let content = std::fs::read_to_string(&script_path).map_err(|e| {
        crate::error::AdmtError::FileOperationFailed {
            message: format!("读取刷写脚本失败：{e}"),
        }
    })?;
    log::info!("[flash-package] 解析刷写脚本 {script_path}");

    let mut steps = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim();
        let lower = trimmed.to_lowercase();
        if trimmed.is_empty() || lower.starts_with("rem ") || lower.starts_with("::") {
            continue;
        }
        if !lower.contains("fastboot") {
            continue;
        }
        if lower.contains(" flash ") {
            // 形如：fastboot %* flash boot boot.img / "%FASTBOOT%" flash aboot aboot.img
            let tokens: Vec<&str> = trimmed.split_whitespace().collect();
            if let Some(pos) = tokens.iter().position(|t| t.eq_ignore_ascii_case("flash")) {
                let rest = &tokens[pos + 1..];
                let (partition, image) = match rest {
                    [p, i, ..]
                        if i.to_lowercase().ends_with(".img")
                            || i.to_lowercase().ends_with(".bin") =>
                    {
                        (
                            Some(p.trim_start_matches("%*").to_string()),
                            Some(i.to_string()),
                        )
                    }
                    _ => (None, None),
                };
                if let Some(image) = image {
                    steps.push(FlashScriptStep {
                        index: steps.len(),
                        kind: "flash".to_string(),
                        partition,
                        image: Some(image),
                        command: trimmed.to_string(),
                    });
                    continue;
                }
            }
        }
        steps.push(FlashScriptStep {
            index: steps.len(),
            kind: "other".to_string(),
            partition: None,
            image: None,
            command: trimmed.to_string(),
        });
    }

    Ok(steps)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OppoDecryptResult {
    pub output_dir: String,
    pub files: Vec<String>,
    pub programmers: Vec<String>,
    pub rawprogram_xmls: Vec<String>,
    pub images: Vec<String>,
}

fn classify_oppo_output(files: &[PathBuf]) -> (Vec<String>, Vec<String>, Vec<String>) {
    let mut programmers = Vec::new();
    let mut rawprogram_xmls = Vec::new();
    let mut images = Vec::new();
    for f in files {
        let name = f
            .file_name()
            .map(|s| s.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        let path = f.to_string_lossy().to_string();
        if name.starts_with("rawprogram") && name.ends_with(".xml") {
            rawprogram_xmls.push(path);
        } else if name.contains("firehose")
            || name.starts_with("prog_")
            || name.ends_with(".mbn")
            || name.ends_with(".elf")
        {
            programmers.push(path);
        } else if name.ends_with(".img") || name.ends_with(".bin") {
            images.push(path);
        }
    }
    (programmers, rawprogram_xmls, images)
}

/// 调用 bkerler/oppo_decrypt 解密解包 OPPO/一加/realme 的 .ofp/.ops 包。
/// 解包产物（rawprogram*.xml + programmer + 镜像）可直接载入 9008 线刷向导。
#[tauri::command]
pub async fn decrypt_oppo_package(
    package_path: String,
    out_dir: String,
    script_path: Option<String>,
    timeout_secs: Option<u64>,
    platform: Option<String>,
) -> Result<OppoDecryptResult> {
    let package = PathBuf::from(&package_path);
    let is_ops = package
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("ops"))
        .unwrap_or(false);

    // bkerler/oppo_decrypt 的真实脚本名（旧代码用的 ofp_qc_download.py/ofp.py/ops.py 均不存在）。
    // .ofp 需按芯片平台选 qc / mtk；.ops 固定走 opscrypto.py 且需要 decrypt 子命令。
    let (script, ops_mode) = if let Some(p) = script_path.filter(|s| !s.trim().is_empty()) {
        (PathBuf::from(p.trim()), is_ops)
    } else if is_ops {
        (
            crate::commands::flash::find_tool(&["opscrypto.py"])
                .map(PathBuf::from)
                .ok_or_else(|| crate::error::AdmtError::FileNotFound {
                    path: "未找到 opscrypto.py，请手动指定 bkerler/oppo_decrypt 仓库中的脚本"
                        .to_string(),
                })?,
            true,
        )
    } else {
        let prefer_mtk = platform
            .as_deref()
            .map(|p| p.eq_ignore_ascii_case("mtk"))
            .unwrap_or_else(|| {
                // 未指定平台时按文件名/文件头粗判，避免 MTK 包误用高通脚本
                let name_hint = package_path.to_ascii_lowercase();
                if name_hint.contains("mtk") || name_hint.contains("mt67") || name_hint.contains("dimensity") {
                    return true;
                }
                std::fs::File::open(&package)
                    .ok()
                    .and_then(|mut f| {
                        use std::io::Read;
                        let mut buf = [0u8; 4096];
                        let n = f.read(&mut buf).ok()?;
                        let head = String::from_utf8_lossy(&buf[..n]).to_ascii_lowercase();
                        Some(head.contains("mtk") || head.contains("mt676") || head.contains("mt683"))
                    })
                    .unwrap_or(false)
            });
        let script_name = if prefer_mtk { "ofp_mtk_decrypt.py" } else { "ofp_qc_decrypt.py" };
        (
            crate::commands::flash::find_tool(&[script_name])
                .map(PathBuf::from)
                .ok_or_else(|| crate::error::AdmtError::FileNotFound {
                    path: format!(
                        "未找到 {}，请手动指定 bkerler/oppo_decrypt 仓库中的脚本",
                        script_name
                    ),
                })?,
            false,
        )
    };

    let python = crate::commands::flash::find_tool(&["python3", "python"])
        .map(PathBuf::from)
        .ok_or_else(|| crate::error::AdmtError::FileNotFound {
            path: "未找到 Python，oppo_decrypt 需要 Python 3.8+ 运行环境".to_string(),
        })?;

    std::fs::create_dir_all(&out_dir).map_err(|e| crate::error::AdmtError::CommandFailed {
        command: format!("mkdir {}", out_dir),
        error: e.to_string(),
    })?;

    let mut cmd = tokio::process::Command::new(&python);
    cmd.arg(&script);
    if ops_mode {
        // 官方用法：python opscrypto.py decrypt <file.ops>，产物固定落在 extract/ 子目录
        cmd.arg("decrypt").arg(&package_path);
    } else {
        // 官方用法：python ofp_qc_decrypt.py <file.ofp> <directory to extract>
        cmd.arg(&package_path).arg(&out_dir);
    }
    // opscrypto.py 在当前工作目录生成 extract/，限定到 out_dir 避免污染应用启动目录
    cmd.current_dir(&out_dir);

    let command_desc = format!("python {} {}", script.display(), if ops_mode { "decrypt" } else { "" });
    log::info!("[flash-package] 解密解包 {package_path} -> {out_dir} (ops={ops_mode})");

    let timeout = std::time::Duration::from_secs(timeout_secs.unwrap_or(600).clamp(30, 3600));
    let run = tokio::time::timeout(timeout, cmd.output())
        .await
        .map_err(|_| crate::error::AdmtError::CommandTimeout {
            command: command_desc.clone(),
        })?
        .map_err(|e| crate::error::AdmtError::CommandFailed {
            command: command_desc.clone(),
            error: e.to_string(),
        })?;

    if !run.status.success() {
        let err = String::from_utf8_lossy(&run.stderr);
        let stdout = String::from_utf8_lossy(&run.stdout);
        return Err(crate::error::AdmtError::CommandFailed {
            command: command_desc,
            error: format!(
                "解密解包失败：{}",
                if err.trim().is_empty() { stdout.trim() } else { err.trim() }
            ),
        });
    }

    // .ops 的产物在 extract/；部分版本仍写回脚本目录，两处都收，避免「解包成功但产物为空」
    let mut files = Vec::new();
    collect_files(Path::new(&out_dir), &mut files);
    if ops_mode {
        if let Some(parent) = script.parent() {
            let script_extract = parent.join("extract");
            if script_extract.is_dir() && script_extract != Path::new(&out_dir).join("extract") {
                collect_files(&script_extract, &mut files);
            }
        }
    }
    files.sort();
    files.dedup();

    let (programmers, rawprogram_xmls, images) = classify_oppo_output(&files);
    log::info!(
        "[flash-package] 解包完成：{} 个文件（programmer {}，rawprogram {}）",
        files.len(),
        programmers.len(),
        rawprogram_xmls.len()
    );

    Ok(OppoDecryptResult {
        output_dir: out_dir,
        files: files.iter().map(|p| p.to_string_lossy().to_string()).collect(),
        programmers,
        rawprogram_xmls,
        images,
    })
}
