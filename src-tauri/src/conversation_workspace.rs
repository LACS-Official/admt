//! AI 对话产物工作目录。
//!
//! 每个对话（conversation）在临时目录下拥有独立子目录：
//!   <temp>/admt-conversations/<conversation-id>/
//! 所有由 AI 工具生成的产物（下载的 ROM、提取的镜像、截图、脚本、报告等）
//! 都写入当前会话目录，避免不同对话的产物互相混淆。
//!
//! 前端在会话创建 / 切换时调用 `set_active_conversation` 告知后端当前会话；
//! 产物类 MCP 工具落盘前通过 `resolve_artifact_dir` 解析到该目录。

use once_cell::sync::Lazy;
use std::path::PathBuf;
use tauri::command;
use tokio::sync::Mutex;

/// 当前激活的会话 id（由前端在会话创建 / 切换时设置）。
static ACTIVE_CONVERSATION_ID: Lazy<Mutex<Option<String>>> = Lazy::new(|| Mutex::new(None));

fn sanitize_conversation_id(id: &str) -> String {
    let safe: String = id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if safe.is_empty() {
        "default".to_string()
    } else {
        safe
    }
}

/// 返回某个会话的产物目录（不创建）。
pub fn conversation_dir(conversation_id: &str) -> PathBuf {
    std::env::temp_dir()
        .join("admt-conversations")
        .join(sanitize_conversation_id(conversation_id))
}

/// 确保会话产物目录存在并返回其路径。
pub fn ensure_conversation_dir(conversation_id: &str) -> Result<PathBuf, String> {
    let dir = conversation_dir(conversation_id);
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建对话产物目录失败: {e}"))?;
    Ok(dir)
}

/// 当前会话的产物目录；未设置会话时返回 None。
pub async fn current_conversation_dir() -> Option<PathBuf> {
    let id = ACTIVE_CONVERSATION_ID.lock().await.clone()?;
    ensure_conversation_dir(&id).ok()
}

/// 解析产物输出目录：会话激活时强制使用会话目录，否则回退到显式传入的
/// 目录 / 默认目录。保证「对话产物只落在当前对话目录」。
pub async fn resolve_artifact_dir(requested: Option<&str>, fallback: PathBuf) -> PathBuf {
    if let Some(dir) = current_conversation_dir().await {
        return dir;
    }
    match requested {
        Some(s) if !s.trim().is_empty() => PathBuf::from(s.trim()),
        _ => fallback,
    }
}

/// 解析产物文件路径：会话激活时保留原文件名但写入会话目录，否则原样返回。
pub async fn resolve_artifact_path(requested: &str, default_file_name: &str) -> PathBuf {
    let path = PathBuf::from(requested);
    let name = path
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default_file_name.to_string());
    if let Some(dir) = current_conversation_dir().await {
        return dir.join(name);
    }
    path
}

/// 前端在会话创建 / 切换时调用，设置当前会话并创建对应产物目录。
/// 返回该会话的产物目录绝对路径。
#[command]
pub async fn set_active_conversation(conversation_id: String) -> Result<String, String> {
    if conversation_id.trim().is_empty() {
        return Err("会话 id 不能为空".to_string());
    }
    let dir = ensure_conversation_dir(&conversation_id)?;
    *ACTIVE_CONVERSATION_ID.lock().await = Some(conversation_id);
    Ok(dir.to_string_lossy().into_owned())
}

/// 查询（并确保）某个会话的产物目录；前端注入系统提示词时使用。
#[command]
pub async fn get_conversation_workspace(conversation_id: String) -> Result<String, String> {
    if conversation_id.trim().is_empty() {
        return Err("会话 id 不能为空".to_string());
    }
    let dir = ensure_conversation_dir(&conversation_id)?;
    Ok(dir.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conversation_dir_is_isolated_and_sanitized() {
        let a = conversation_dir("conv_111_abc");
        let b = conversation_dir("conv_222_def");
        assert_ne!(a, b);
        assert!(a.ends_with("admt-conversations/conv_111_abc")
            || a.ends_with("admt-conversations\\conv_111_abc"));
        assert!(conversation_dir("../escape")
            .to_string_lossy()
            .contains("admt-conversations"));
    }

    #[test]
    fn sanitize_replaces_unsafe_chars() {
        assert_eq!(sanitize_conversation_id("a/b\\c:d"), "a_b_c_d");
        assert_eq!(sanitize_conversation_id(""), "default");
    }
}
