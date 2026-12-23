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

// ============================================================================
// 刷机脚本读写 / 防回滚（ARB）自动改写
// ============================================================================

/// 防回滚拦截块被注释后的行标记；再次读取脚本时可据此识别「已绕过 ARB」。
const ARB_PATCH_TAG: &str = "[ADMT-ARB]";
/// 脚本编辑大小上限，避免误把镜像当文本加载进编辑器。
const MAX_SCRIPT_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashScriptInfo {
    pub script_path: String,
    pub content: String,
    pub bytes: usize,
    /// 脚本当前要求的 ARB 等级（`CURRENT_ANTI_VER`）
    pub anti_version: Option<String>,
    /// 修改前 `.admt.bak` 备份中的原始 ARB 等级
    pub original_anti: Option<String>,
    /// 脚本给出的目标机型代号（`findstr product: *xxx` / `TARGET_PRODUCT`）
    pub product: Option<String>,
    /// 脚本是否已被 ADMT 改写以绕过防回滚校验
    pub arb_patched: bool,
    pub has_backup: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashScriptPatchResult {
    pub script_path: String,
    pub changed: bool,
    /// `anti_variable` = 已把 CURRENT_ANTI_VER 提到目标等级；`disabled_abort_block` = 已注释防回滚拦截块；`none` = 未找到可改写的检查
    pub strategy: String,
    pub old_anti: Option<String>,
    pub new_anti: Option<String>,
    pub backup_path: Option<String>,
    pub message: String,
    pub script: FlashScriptInfo,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashPackageArbPatchResult {
    pub script_dir: String,
    pub target_anti: String,
    pub changed_count: usize,
    pub results: Vec<FlashScriptPatchResult>,
}

/// 后端内部改写结果
struct ScriptPatchOutcome {
    content: String,
    changed: bool,
    strategy: String,
    old_anti: Option<String>,
    new_anti: Option<String>,
}

fn ensure_script_extension(path: &Path) -> Result<()> {
    if !path.is_file() && path.extension().is_none() {
        return Err(crate::error::AdmtError::InvalidInput {
            message: format!("无效的脚本路径：{}", path.display()),
        });
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if !matches!(ext.as_str(), "bat" | "cmd" | "sh" | "txt") {
        return Err(crate::error::AdmtError::InvalidInput {
            message: format!(
                "仅支持读写文本刷机脚本（.bat / .cmd / .sh / .txt）：{}",
                path.display()
            ),
        });
    }
    Ok(())
}

fn script_backup_path(path: &Path) -> PathBuf {
    let file_name = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "script".to_string());
    path.with_file_name(format!("{file_name}.admt.bak"))
}

/// 读取脚本文本：限制大小，剥离 UTF-8 BOM 并记录原本是否带 BOM；非 UTF-8（如 GBK 注释）宽松解码。
fn read_script_text(path: &Path) -> Result<(String, bool)> {
    let meta = std::fs::metadata(path).map_err(|e| {
        crate::error::AdmtError::FileNotFound {
            path: format!("{}（{e}）", path.display()),
        }
    })?;
    if meta.len() > MAX_SCRIPT_BYTES {
        return Err(crate::error::AdmtError::InvalidInput {
            message: format!(
                "脚本文件过大（{} 字节），超过 {}MB 上限",
                meta.len(),
                MAX_SCRIPT_BYTES / 1024 / 1024
            ),
        });
    }
    let bytes = std::fs::read(path).map_err(|e| {
        crate::error::AdmtError::FileOperationFailed {
            message: format!("读取脚本失败：{e}"),
        }
    })?;
    let had_bom = bytes.starts_with(&[0xEF, 0xBB, 0xBF]);
    let data = if had_bom { &bytes[3..] } else { &bytes[..] };
    let text = match std::str::from_utf8(data) {
        Ok(s) => s.to_string(),
        Err(_) => String::from_utf8_lossy(data).to_string(),
    };
    Ok((text, had_bom))
}

fn write_script_text(path: &Path, content: &str, bom: bool) -> Result<()> {
    let mut data = Vec::with_capacity(content.len() + 3);
    if bom {
        data.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
    }
    data.extend_from_slice(content.as_bytes());
    std::fs::write(path, &data).map_err(|e| {
        crate::error::AdmtError::FileOperationFailed {
            message: format!("写入脚本失败（{}）：{e}", path.display()),
        }
    })
}

/// 首次修改前把原脚本备份为 `<name>.admt.bak`；已有备份则保留最初的原始版本。
fn ensure_script_backup(path: &Path) -> Result<String> {
    let bak = script_backup_path(path);
    if !bak.exists() {
        std::fs::copy(path, &bak).map_err(|e| {
            crate::error::AdmtError::FileOperationFailed {
                message: format!("备份原始脚本失败（{}）：{e}", bak.display()),
            }
        })?;
    }
    Ok(bak.to_string_lossy().to_string())
}

fn is_comment_line(line: &str) -> bool {
    let lower = line.trim_start().to_ascii_lowercase();
    if lower.starts_with("::") || lower.starts_with('#') {
        return true;
    }
    if let Some(rest) = lower.strip_prefix("rem") {
        return rest.is_empty() || rest.starts_with(|c: char| c.is_whitespace() || c == ':');
    }
    false
}

/// 从脚本内容提取 CURRENT_ANTI_VER 数字（忽略注释行）。
fn extract_anti_from_content(content: &str) -> Option<String> {
    let keyword = "CURRENT_ANTI_VER";
    for line in content.lines() {
        if is_comment_line(line) {
            continue;
        }
        let trimmed = line.trim();
        let lower = trimmed.to_ascii_lowercase();
        if lower.starts_with("echo") {
            continue;
        }
        let upper = trimmed.to_ascii_uppercase();
        let Some(pos) = upper.find(keyword) else { continue };
        let after = &trimmed[pos + keyword.len()..];
        let Some(eq) = after.find('=') else { continue };
        let value = after[eq + 1..]
            .trim()
            .trim_matches(|c| c == '"' || c == '\'');
        let digits: String = value.chars().take_while(|c| c.is_ascii_digit()).collect();
        if !digits.is_empty() {
            return Some(digits);
        }
    }
    None
}

fn extract_product_from_content(content: &str) -> Option<String> {
    for line in content.lines() {
        if is_comment_line(line) {
            continue;
        }
        let lower = line.to_ascii_lowercase();
        if lower.contains("fastboot") && lower.contains("findstr") {
            if let Some(idx) = lower.find("product:") {
                let after = &line[idx + "product:".len()..];
                let rest = after
                    .trim_start_matches(|c: char| c == ' ' || c == '*' || c == '"')
                    .trim_end_matches('"');
                let token: String = rest
                    .chars()
                    .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
                    .collect();
                if !token.is_empty() {
                    return Some(token);
                }
            }
        }
        if let Some(idx) = lower.find("target_product") {
            let after = &line[idx + "target_product".len()..];
            if let Some(eq) = after.find('=') {
                let value = after[eq + 1..]
                    .trim()
                    .trim_matches(|c| c == '"' || c == '\'');
                let token: String = value
                    .chars()
                    .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
                    .collect();
                if !token.is_empty() {
                    return Some(token);
                }
            }
        }
    }
    None
}

fn read_backup_anti(path: &Path) -> Option<String> {
    let bak = script_backup_path(path);
    let bytes = std::fs::read(&bak).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    let text = text.strip_prefix('\u{feff}').unwrap_or(&text);
    extract_anti_from_content(text)
}

fn build_script_info(path: &Path, content: String, bytes: usize) -> FlashScriptInfo {
    let backup_path = script_backup_path(path);
    let has_backup = backup_path.exists();
    let original_anti = if has_backup { read_backup_anti(path) } else { None };
    let anti_version = extract_anti_from_content(&content);
    let product = extract_product_from_content(&content);
    let anti_changed = matches!((original_anti.as_deref(), anti_version.as_deref()), (Some(a), Some(b)) if a != b);
    let arb_patched = content.contains(ARB_PATCH_TAG) || anti_changed;
    FlashScriptInfo {
        script_path: path.to_string_lossy().to_string(),
        content,
        bytes,
        anti_version,
        original_anti,
        product,
        arb_patched,
        has_backup,
    }
}

fn split_line_ending(raw: &str) -> (&str, &str) {
    if let Some(stripped) = raw.strip_suffix('\n') {
        if let Some(body) = stripped.strip_suffix('\r') {
            (body, "\r\n")
        } else {
            (stripped, "\n")
        }
    } else {
        (raw, "")
    }
}

/// 把形如 `set CURRENT_ANTI_VER=1` / `set "CURRENT_ANTI_VER=1"` / `CURRENT_ANTI_VER=1` 的赋值改成目标等级。
/// 返回 (替换后的行, 原等级)；不匹配注释行、echo 行或无关变量。
fn replace_anti_assignment(line: &str, target: &str) -> Option<(String, String)> {
    if is_comment_line(line) {
        return None;
    }
    let keyword = "CURRENT_ANTI_VER";
    let upper = line.to_ascii_uppercase();
    let pos = upper.find(keyword)?;
    let before = line[..pos].trim().trim_start_matches('@');
    let before_lower = before.to_ascii_lowercase();
    let before_ok = before_lower.is_empty()
        || before_lower == "set"
        || before_lower == "set \""
        || before_lower == "set\""
        || before_lower == "export";
    if !before_ok {
        return None;
    }
    let after = &line[pos + keyword.len()..];
    let after_lower = after.to_ascii_lowercase();
    if let Some(first) = after_lower.chars().next() {
        if first.is_ascii_alphanumeric() || first == '_' {
            return None;
        }
    }
    let eq = after_lower.find('=')?;
    let between = &after[..eq];
    if !between
        .chars()
        .all(|c| c.is_whitespace() || c == '"' || c == '\'')
    {
        return None;
    }
    let after_eq = &after[eq + 1..];
    let ws_len = after_eq.len()
        - after_eq
            .trim_start_matches(|c: char| c == ' ' || c == '\t')
            .len();
    let rest = &after_eq[ws_len..];
    let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        return None;
    }
    let remainder = &rest[digits.len()..];
    if let Some(first) = remainder.chars().next() {
        if !(first.is_whitespace()
            || matches!(first, '"' | '\'' | '&' | '|' | ')'))
        {
            return None;
        }
    }
    let prefix_end = pos + keyword.len() + eq + 1 + ws_len;
    let replaced = format!("{}{}{}", &line[..prefix_end], target, remainder);
    Some((replaced, digits))
}

fn patch_anti_variable(content: &str, target: &str) -> Option<ScriptPatchOutcome> {
    let mut out = String::with_capacity(content.len() + 8);
    let mut found = false;
    let mut changed = false;
    let mut old_anti: Option<String> = None;
    for raw in content.split_inclusive('\n') {
        let (line, ending) = split_line_ending(raw);
        let mut new_line = line.to_string();
        if let Some((replaced, old)) = replace_anti_assignment(line, target) {
            found = true;
            if old_anti.is_none() {
                old_anti = Some(old);
            }
            if replaced != line {
                changed = true;
                new_line = replaced;
            }
        }
        out.push_str(&new_line);
        out.push_str(ending);
    }
    if !found {
        return None;
    }
    Some(ScriptPatchOutcome {
        content: out,
        changed,
        strategy: "anti_variable".to_string(),
        old_anti,
        new_anti: Some(target.to_string()),
    })
}

/// 回退策略：脚本没有 CURRENT_ANTI_VER 赋值时，注释掉 `if %version% GTR ... ( ... )` 防回滚拦截块。
fn disable_arb_abort_block(content: &str) -> Option<ScriptPatchOutcome> {
    let lines: Vec<&str> = content.split_inclusive('\n').collect();
    let search_from = lines
        .iter()
        .position(|raw| {
            let (line, _) = split_line_ending(raw);
            if is_comment_line(line) {
                return false;
            }
            let lower = line.to_ascii_lowercase();
            lower.contains("getvar") && lower.contains("anti")
        })
        .unwrap_or(0);

    let mut start: Option<usize> = None;
    for (i, raw) in lines.iter().enumerate().skip(search_from) {
        let (line, _) = split_line_ending(raw);
        if is_comment_line(line) {
            continue;
        }
        let lower = line.to_ascii_lowercase();
        let trimmed = lower.trim_start().trim_start_matches('@');
        if !trimmed.starts_with("if") {
            continue;
        }
        let has_cmp = lower.contains("gtr")
            || lower.contains("geq")
            || lower.contains("lss")
            || lower.contains("leq");
        if has_cmp && (lower.contains("anti") || lower.contains("version")) {
            start = Some(i);
            break;
        }
    }
    let start = start?;
    let (start_body, _) = split_line_ending(lines[start]);
    // 仅处理括号块，单行 goto 形式结构各异，返回 none 让用户手动编辑更安全
    if !start_body.contains('(') {
        return None;
    }
    let mut depth = 0i32;
    let mut end = start;
    let mut closed = false;
    for (i, raw) in lines.iter().enumerate().skip(start).take(200) {
        let (body, _) = split_line_ending(raw);
        depth += body.matches('(').count() as i32 - body.matches(')').count() as i32;
        end = i;
        if depth <= 0 {
            closed = true;
            break;
        }
    }
    if !closed {
        return None;
    }

    let mut out = String::with_capacity(content.len() + 64);
    let mut changed = false;
    for (i, raw) in lines.iter().enumerate() {
        let (line, ending) = split_line_ending(raw);
        if i >= start && i <= end && !line.trim().is_empty() && !line.contains(ARB_PATCH_TAG) {
            out.push_str(&format!("REM {ARB_PATCH_TAG} {line}"));
            changed = true;
        } else {
            out.push_str(line);
        }
        out.push_str(ending);
    }
    Some(ScriptPatchOutcome {
        content: out,
        changed,
        strategy: if changed {
            "disabled_abort_block".to_string()
        } else {
            "none".to_string()
        },
        old_anti: extract_anti_from_content(content),
        new_anti: None,
    })
}

fn patch_script_content(content: &str, target: &str) -> ScriptPatchOutcome {
    if let Some(outcome) = patch_anti_variable(content, target) {
        return outcome;
    }
    if let Some(outcome) = disable_arb_abort_block(content) {
        return outcome;
    }
    ScriptPatchOutcome {
        content: content.to_string(),
        changed: false,
        strategy: "none".to_string(),
        old_anti: extract_anti_from_content(content),
        new_anti: None,
    }
}

fn validate_anti_level(value: &str) -> Result<String> {
    let t = value.trim();
    if t.is_empty() || t.len() > 4 || !t.chars().all(|c| c.is_ascii_digit()) {
        return Err(crate::error::AdmtError::InvalidInput {
            message: format!("无效的 ARB 等级：{value}（应为非负整数，如 0 / 1 / 2）"),
        });
    }
    Ok(t.to_string())
}

/// 读取刷机脚本内容与 ARB/机型解析信息（供编辑器与 MCP 使用）。
#[tauri::command]
pub async fn read_flash_script(script_path: String) -> Result<FlashScriptInfo> {
    let path = PathBuf::from(&script_path);
    ensure_script_extension(&path)?;
    let (content, _bom) = read_script_text(&path)?;
    let bytes = std::fs::metadata(&path).map(|m| m.len() as usize).unwrap_or(content.len());
    log::info!("[flash-package] 读取刷机脚本 {script_path}（{bytes} 字节）");
    Ok(build_script_info(&path, content, bytes))
}

/// 保存编辑器中的脚本内容：首次修改自动备份 `.admt.bak`，保留原 BOM 与换行风格。
#[tauri::command]
pub async fn write_flash_script(script_path: String, content: String) -> Result<FlashScriptInfo> {
    let path = PathBuf::from(&script_path);
    ensure_script_extension(&path)?;
    if content.len() as u64 > MAX_SCRIPT_BYTES {
        return Err(crate::error::AdmtError::InvalidInput {
            message: format!("脚本内容过大，超过 {}MB 上限", MAX_SCRIPT_BYTES / 1024 / 1024),
        });
    }
    if path.exists() {
        let (orig, bom) = read_script_text(&path)?;
        if orig == content {
            let bytes = std::fs::metadata(&path).map(|m| m.len() as usize).unwrap_or(content.len());
            return Ok(build_script_info(&path, content, bytes));
        }
        ensure_script_backup(&path)?;
        write_script_text(&path, &content, bom)?;
    } else {
        write_script_text(&path, &content, false)?;
    }
    log::info!("[flash-package] 保存刷机脚本 {script_path}（{} 字节）", content.len());
    Ok(build_script_info(&path, content.clone(), content.len()))
}

/// 小米降级触发防回滚时自动改写单个脚本：
/// 1) 把 `CURRENT_ANTI_VER` 提升为设备当前 ARB 等级，使脚本自带的 ARB 比对通过；
/// 2) 若脚本没有该变量，则注释 `if %version% GTR ... ( ... )` 防回滚拦截块。
/// 修改前自动备份为 `.admt.bak`。
#[tauri::command]
pub async fn patch_flash_script_arb(
    script_path: String,
    target_anti: String,
) -> Result<FlashScriptPatchResult> {
    let path = PathBuf::from(&script_path);
    ensure_script_extension(&path)?;
    let target = validate_anti_level(&target_anti)?;
    let (content, bom) = read_script_text(&path)?;
    let outcome = patch_script_content(&content, &target);

    if outcome.changed {
        if let Some(old) = outcome.old_anti.as_deref() {
            if let (Ok(o), Ok(t)) = (old.parse::<u32>(), target.parse::<u32>()) {
                if t < o {
                    return Err(crate::error::AdmtError::InvalidInput {
                        message: format!(
                            "目标 ARB 等级 {t} 低于脚本当前要求 {o}，拒绝削弱防回滚保护"
                        ),
                    });
                }
            }
        }
    }

    let backup_path = if outcome.changed {
        let bak = ensure_script_backup(&path)?;
        write_script_text(&path, &outcome.content, bom)?;
        log::warn!(
            "[flash-package] 已改写刷机脚本 {script_path}（策略 {}，原 ARB {:?} -> 目标 {target}）",
            outcome.strategy,
            outcome.old_anti
        );
        Some(bak)
    } else {
        let bak = script_backup_path(&path);
        if bak.exists() {
            Some(bak.to_string_lossy().to_string())
        } else {
            None
        }
    };

    let message = match (outcome.changed, outcome.strategy.as_str()) {
        (true, "anti_variable") => format!(
            "已将脚本防回滚等级由 {} 提升为 {target}，原脚本已备份为 .admt.bak",
            outcome.old_anti.as_deref().unwrap_or("?")
        ),
        (true, "disabled_abort_block") => {
            "已注释脚本中的防回滚拦截块（REM [ADMT-ARB]），原脚本已备份为 .admt.bak".to_string()
        }
        (false, "anti_variable") => {
            format!("脚本防回滚等级已是 {target}，无需修改")
        }
        _ => "未在脚本中找到可自动改写的防回滚校验（CURRENT_ANTI_VER 或括号拦截块），请手动编辑脚本"
            .to_string(),
    };

    let script = build_script_info(&path, outcome.content.clone(), outcome.content.len());
    Ok(FlashScriptPatchResult {
        script_path,
        changed: outcome.changed,
        strategy: outcome.strategy,
        old_anti: outcome.old_anti,
        new_anti: outcome.new_anti,
        backup_path,
        message,
        script,
    })
}

/// 批量自动改写目录内全部 `flash_all*.bat` / `flash_all*.sh` 的防回滚检查。
#[tauri::command]
pub async fn patch_flash_package_arb(
    script_dir: String,
    target_anti: String,
) -> Result<FlashPackageArbPatchResult> {
    let dir = PathBuf::from(&script_dir);
    if !dir.is_dir() {
        return Err(crate::error::AdmtError::InvalidInput {
            message: format!("线刷包目录不存在：{script_dir}"),
        });
    }
    validate_anti_level(&target_anti)?;

    let mut scripts: Vec<PathBuf> = std::fs::read_dir(&dir)
        .map_err(|e| crate::error::AdmtError::FileOperationFailed {
            message: format!("读取目录失败：{e}"),
        })?
        .flatten()
        .map(|entry| entry.path())
        .filter(|p| {
            if !p.is_file() {
                return false;
            }
            let name = p
                .file_name()
                .map(|s| s.to_string_lossy().to_ascii_lowercase())
                .unwrap_or_default();
            let ext = p
                .extension()
                .and_then(|e| e.to_str())
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default();
            (name.starts_with("flash_all") || name.contains("flash_all"))
                && matches!(ext.as_str(), "bat" | "sh" | "cmd")
        })
        .collect();
    scripts.sort();
    if scripts.is_empty() {
        return Err(crate::error::AdmtError::FileNotFound {
            path: format!("{script_dir} 下未找到 flash_all*.bat / .sh 刷机脚本"),
        });
    }

    let mut results = Vec::with_capacity(scripts.len());
    for script in scripts {
        let res = patch_flash_script_arb(
            script.to_string_lossy().to_string(),
            target_anti.trim().to_string(),
        )
        .await?;
        results.push(res);
    }
    let changed_count = results.iter().filter(|r| r.changed).count();
    log::info!(
        "[flash-package] 批量改写目录 {script_dir} 刷机脚本：{} 个脚本，修改 {changed_count} 个，目标 ARB {target_anti}",
        results.len()
    );
    Ok(FlashPackageArbPatchResult {
        script_dir,
        target_anti: target_anti.trim().to_string(),
        changed_count,
        results,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_BAT: &str = "@ECHO OFF\r\nset CURRENT_ANTI_VER=1\r\nfor /f \"tokens=2 delims=: \" %%i in ('fastboot %* getvar anti 2^>^&1 ^| findstr /r /c:\"^anti\"') do (set version=%%i)\r\nif [%version%] EQU [] set version=0\r\nif %version% GTR %CURRENT_ANTI_VER% (\r\n    cls\r\n    @echo This package is not allowed to be flashed on this device.\r\n    pause\r\n    exit /B 1\r\n)\r\nfastboot %* getvar product 2>&1 | findstr /r /c:\"^product: *vermeer\" || @echo Missmatching image and device & exit /B 1\r\n";

    #[test]
    fn replace_anti_assignment_handles_common_forms() {
        assert_eq!(
            replace_anti_assignment("set CURRENT_ANTI_VER=1", "5"),
            Some(("set CURRENT_ANTI_VER=5".to_string(), "1".to_string()))
        );
        assert_eq!(
            replace_anti_assignment("set \"CURRENT_ANTI_VER=2\"", "7"),
            Some(("set \"CURRENT_ANTI_VER=7\"".to_string(), "2".to_string()))
        );
        assert_eq!(
            replace_anti_assignment("CURRENT_ANTI_VER = 3", "4"),
            Some(("CURRENT_ANTI_VER = 4".to_string(), "3".to_string()))
        );
        assert_eq!(replace_anti_assignment("REM set CURRENT_ANTI_VER=1", "9"), None);
        assert_eq!(replace_anti_assignment(":: set CURRENT_ANTI_VER=1", "9"), None);
        assert_eq!(replace_anti_assignment("echo CURRENT_ANTI_VER=1", "9"), None);
        assert_eq!(replace_anti_assignment("set MY_CURRENT_ANTI_VER=1", "9"), None);
        assert_eq!(replace_anti_assignment("if %version% GTR %CURRENT_ANTI_VER% (", "9"), None);
    }

    #[test]
    fn patches_current_anti_var_and_preserves_crlf() {
        let out = patch_script_content(SAMPLE_BAT, "4");
        assert!(out.changed);
        assert_eq!(out.strategy, "anti_variable");
        assert_eq!(out.old_anti.as_deref(), Some("1"));
        assert!(out.content.contains("set CURRENT_ANTI_VER=4\r\n"));
        assert_eq!(out.content.matches("\r\n").count(), SAMPLE_BAT.matches("\r\n").count());
        assert_eq!(out.content.replace("CURRENT_ANTI_VER=4", "CURRENT_ANTI_VER=1"), SAMPLE_BAT);
    }

    #[test]
    fn already_matching_anti_is_noop() {
        let out = patch_script_content(SAMPLE_BAT, "1");
        assert!(!out.changed);
        assert_eq!(out.strategy, "anti_variable");
        assert_eq!(out.content, SAMPLE_BAT);
    }

    #[test]
    fn falls_back_to_disabling_abort_block() {
        let script = concat!(
            "@echo off\r\n",
            "fastboot %* getvar anti\r\n",
            "if %version% GTR 1 (\r\n",
            "    echo This package is not allowed to be flashed.\r\n",
            "    exit /B 1\r\n",
            ")\r\n",
            "fastboot %* flash boot boot.img\r\n",
        );
        let out = patch_script_content(script, "5");
        assert!(out.changed);
        assert_eq!(out.strategy, "disabled_abort_block");
        assert!(out.content.contains("REM [ADMT-ARB] if %version% GTR 1 (\r\n"));
        assert!(out.content.contains("REM [ADMT-ARB] )\r\n"));
        assert!(out.content.contains("fastboot %* flash boot boot.img\r\n"));
        assert!(!out.content.contains("\r\n)\r\n"));
    }

    #[test]
    fn unknown_script_reports_none() {
        let out = patch_script_content("@echo off\r\nfastboot flash boot boot.img\r\n", "2");
        assert!(!out.changed);
        assert_eq!(out.strategy, "none");
    }

    #[test]
    fn extracts_anti_and_product() {
        assert_eq!(extract_anti_from_content(SAMPLE_BAT).as_deref(), Some("1"));
        assert_eq!(extract_product_from_content(SAMPLE_BAT).as_deref(), Some("vermeer"));
        assert_eq!(
            extract_anti_from_content("REM set CURRENT_ANTI_VER=9\r\nset CURRENT_ANTI_VER=2\r\n").as_deref(),
            Some("2")
        );
    }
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
