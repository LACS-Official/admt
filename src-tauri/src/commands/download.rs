use crate::download_manager::{detect_netdisk_url, DownloadManager};
use crate::error::{AdmtError, Result};
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use tauri::Emitter;

/// 用户已请求取消、但下载流尚未退出的任务 id。
/// cancel_download 写入标记，download_file 在写盘的每个分块前检查它。
fn cancelled_downloads() -> &'static Mutex<HashSet<String>> {
    static CANCELLED: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    CANCELLED.get_or_init(|| Mutex::new(HashSet::new()))
}

fn is_cancelled(task_id: &str) -> bool {
    cancelled_downloads()
        .lock()
        .map(|set| set.contains(task_id))
        .unwrap_or(false)
}

fn clear_cancel(task_id: &str) {
    if let Ok(mut set) = cancelled_downloads().lock() {
        set.remove(task_id);
    }
}

/// 获取应用下载目录
pub fn get_app_downloads_dir() -> Result<PathBuf> {
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            return Ok(exe_dir.join("downloads"));
        }
    }
    if let Some(data_dir) = dirs::data_dir() {
        return Ok(data_dir.join("ADMT").join("downloads"));
    }
    Ok(std::env::temp_dir().join("admt_downloads"))
}

/// 校验下载文件名必须是单个普通路径组件。
/// 拒绝 ../、绝对路径、Windows 盘符/UNC、正斜杠与反斜杠，杜绝路径穿越与覆盖任意文件。
fn sanitize_download_file_name(file_name: &str) -> Result<()> {
    use std::path::Component;
    let trimmed = file_name.trim();
    if trimmed.is_empty() || trimmed != file_name {
        return Err(AdmtError::Io("非法文件名：为空或含首尾空白".to_string()));
    }
    // 跨平台显式拒绝分隔符：Unix 下 '\' 不是分隔符，仅靠 components 无法拦截。
    if trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
    {
        return Err(AdmtError::Io(format!("非法文件名：{}", file_name)));
    }
    let mut components = std::path::Path::new(trimmed).components();
    let is_single_normal = matches!(components.next(), Some(Component::Normal(_)))
        && components.next().is_none();
    if !is_single_normal {
        return Err(AdmtError::Io(format!("非法文件名：{}", file_name)));
    }
    Ok(())
}

/// 下载APK文件
#[tauri::command]
pub async fn download_apk(url: String, file_name: String, is_direct: bool) -> Result<String> {
    use tokio::fs;
    use tokio::io::AsyncWriteExt;

    sanitize_download_file_name(&file_name)?;

    if let Some(label) = detect_netdisk_url(&url) {
        return Err(AdmtError::Network(format!(
            "NETDISK_REDIRECT_REQUIRED: {}分享链接，请在浏览器中完成下载",
            label
        )));
    }

    let downloads_dir = get_app_downloads_dir()?;
    fs::create_dir_all(&downloads_dir)
        .await
        .map_err(|e| AdmtError::Io(format!("Failed to create downloads directory: {}", e)))?;

    let file_path = downloads_dir.join(&file_name);
    let part_path = downloads_dir.join(format!("{}.part", file_name));
    // 先清掉可能残留的同名半成品，避免误当作完成文件
    let _ = fs::remove_file(&part_path).await;
    let download_url = if is_direct {
        url
    } else {
        get_redirect_url(&url).await?
    };

    let client = reqwest::Client::new();
    let response = client
        .get(&download_url)
        .send()
        .await
        .map_err(|e| AdmtError::Network(format!("Failed to start download: {}", e)))?;

    if !response.status().is_success() {
        return Err(AdmtError::Network(format!(
            "Download failed with status: {}",
            response.status()
        )));
    }

    let mut file = fs::File::create(&part_path)
        .await
        .map_err(|e| AdmtError::Io(format!("Failed to create file: {}", e)))?;

    let mut stream = response.bytes_stream();
    use futures_util::StreamExt;
    while let Some(chunk) = stream.next().await {
        let chunk = match chunk {
            Ok(c) => c,
            Err(e) => {
                drop(file);
                let _ = fs::remove_file(&part_path).await;
                return Err(AdmtError::Network(format!("Failed to read chunk: {}", e)));
            }
        };
        if let Err(e) = file.write_all(&chunk).await {
            drop(file);
            let _ = fs::remove_file(&part_path).await;
            return Err(AdmtError::Io(format!("Failed to write chunk: {}", e)));
        }
    }
    if let Err(e) = file.flush().await {
        drop(file);
        let _ = fs::remove_file(&part_path).await;
        return Err(AdmtError::Io(format!("Failed to flush file: {}", e)));
    }
    drop(file);
    // 全部写成功才原子改名为最终文件，避免残留半成品被误判为已下载
    fs::rename(&part_path, &file_path)
        .await
        .map_err(|e| AdmtError::Io(format!("Failed to finalize file: {}", e)))?;

    Ok(file_path.to_string_lossy().to_string())
}

async fn get_redirect_url(url: &str) -> Result<String> {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| AdmtError::Network(format!("Failed to create HTTP client: {}", e)))?;

    let response = client
        .head(url)
        .send()
        .await
        .map_err(|e| AdmtError::Network(format!("Failed to send HEAD request: {}", e)))?;

    if response.status().is_redirection() {
        if let Some(location) = response.headers().get("location") {
            let redirect_url = location
                .to_str()
                .map_err(|e| AdmtError::Network(format!("Invalid redirect URL: {}", e)))?;
            return Ok(redirect_url.to_string());
        }
    }
    Ok(url.to_string())
}

/// 获取文件大小
#[tauri::command]
pub async fn get_download_size(url: String, is_direct: bool) -> Result<u64> {
    let download_url = if is_direct {
        url
    } else {
        get_redirect_url(&url).await?
    };
    let client = reqwest::Client::new();
    let response = client
        .head(&download_url)
        .send()
        .await
        .map_err(|e| AdmtError::Network(format!("Failed to get file info: {}", e)))?;

    if let Some(content_length) = response.headers().get("content-length") {
        let size = content_length
            .to_str()
            .map_err(|e| AdmtError::Network(format!("Invalid content-length: {}", e)))?
            .parse::<u64>()
            .map_err(|e| AdmtError::Network(format!("Parse content-length failed: {}", e)))?;
        Ok(size)
    } else {
        Ok(0)
    }
}

/// 下载文件（支持进度回调）
#[tauri::command]
pub async fn download_file(
    url: String,
    file_name: String,
    task_id: String,
    window: tauri::Window,
) -> Result<String> {
    use futures_util::StreamExt;
    use tokio::fs;
    use tokio::io::AsyncWriteExt;

    // 允许同一个 taskId 重新下载，先清掉可能残留的取消标记
    clear_cancel(&task_id);

    sanitize_download_file_name(&file_name)?;

    if let Some(label) = detect_netdisk_url(&url) {
        return Err(AdmtError::Network(format!(
            "NETDISK_REDIRECT_REQUIRED: {}分享链接，请在浏览器中完成下载",
            label
        )));
    }

    let downloads_dir = get_app_downloads_dir()?;
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    let daily_dir = downloads_dir.join(&today);
    fs::create_dir_all(&daily_dir)
        .await
        .map_err(|e| AdmtError::Io(format!("Failed to create downloads directory: {}", e)))?;

    let file_path = daily_dir.join(&file_name);
    let part_path = daily_dir.join(format!("{}.part", file_name));
    let _ = fs::remove_file(&part_path).await;
    let client = reqwest::Client::new();
    let response = client
        .get(&url)
        .send()
        .await
        .map_err(|e| AdmtError::Network(format!("Failed to start download: {}", e)))?;

    if !response.status().is_success() {
        return Err(AdmtError::Network(format!(
            "Download failed with status: {}",
            response.status()
        )));
    }

    // 与软件商店下载链路保持一致：网页落地页不是可直接写入的文件
    if let Some(content_type) = response.headers().get(reqwest::header::CONTENT_TYPE) {
        let value = content_type.to_str().unwrap_or("").to_ascii_lowercase();
        if value.contains("text/html") {
            return Err(AdmtError::Network(
                "DOWNLOAD_PAGE_REQUIRED: 该链接是网页下载页，请在浏览器中完成下载"
                    .to_string(),
            ));
        }
    }

    let total_size = response.content_length().unwrap_or(0);
    let mut downloaded_size = 0u64;
    let mut file = fs::File::create(&part_path)
        .await
        .map_err(|e| AdmtError::Io(format!("Failed to create file: {}", e)))?;

    let mut stream = response.bytes_stream();
    let mut cancelled = false;
    // 任何错误路径都删除 .part 半成品，绝不留下用最终文件名命名的残缺文件
    let mut write_error: Option<AdmtError> = None;
    while let Some(chunk_result) = stream.next().await {
        // 每个分块写盘前检查取消标记，避免 UI 显示已取消但磁盘仍在写入
        if is_cancelled(&task_id) {
            cancelled = true;
            break;
        }
        let chunk = match chunk_result {
            Ok(c) => c,
            Err(e) => {
                write_error = Some(AdmtError::Network(format!("Failed to read chunk: {}", e)));
                break;
            }
        };
        if let Err(e) = file.write_all(&chunk).await {
            write_error = Some(AdmtError::Io(format!("Failed to write chunk: {}", e)));
            break;
        }
        downloaded_size += chunk.len() as u64;
        let progress = if total_size > 0 {
            (downloaded_size as f64 / total_size as f64 * 100.0) as u32
        } else {
            0
        };
        let _ = window.emit("download-progress", serde_json::json!({
            "taskId": task_id, "progress": progress, "downloadedSize": downloaded_size, "totalSize": total_size
        }));
    }

    if cancelled || write_error.is_some() {
        drop(file);
        let _ = fs::remove_file(&part_path).await;
        clear_cancel(&task_id);
        if cancelled {
            return Err(AdmtError::Network("DOWNLOAD_CANCELLED: 下载已取消".to_string()));
        }
        return Err(write_error.unwrap_or_else(|| AdmtError::Io("下载失败".to_string())));
    }

    if let Err(e) = file.flush().await {
        drop(file);
        let _ = fs::remove_file(&part_path).await;
        return Err(AdmtError::Io(format!("Failed to flush file: {}", e)));
    }
    drop(file);
    // 写满整段响应并 flush 后才原子改名为最终文件
    fs::rename(&part_path, &file_path)
        .await
        .map_err(|e| AdmtError::Io(format!("Failed to finalize file: {}", e)))?;
    clear_cancel(&task_id);
    Ok(file_path.to_string_lossy().to_string())
}

/// 取消下载
#[tauri::command]
pub async fn cancel_download(task_id: String, window: tauri::Window) -> Result<()> {
    // 真正通知下载流停止，而不只是发一个前端事件
    if let Ok(mut set) = cancelled_downloads().lock() {
        set.insert(task_id.clone());
    }
    let _ = window.emit(
        "download-cancelled",
        serde_json::json!({ "taskId": task_id }),
    );
    Ok(())
}

/// 下载并解压软件
#[tauri::command]
pub async fn download_and_extract_software<R: tauri::Runtime>(
    app_handle: tauri::AppHandle<R>,
    request: crate::download_manager::DownloadRequest,
) -> Result<String> {
    let download_manager = DownloadManager::new();
    let result_path = download_manager
        .download_and_extract(&app_handle, request)
        .await?;
    Ok(result_path.to_string_lossy().to_string())
}

/// 清理下载文件
#[tauri::command]
pub async fn cleanup_downloads(older_than_days: u64) -> Result<u64> {
    use std::time::{SystemTime, UNIX_EPOCH};
    use tokio::fs;

    let downloads_dir = get_app_downloads_dir()?;
    if !downloads_dir.exists() {
        return Ok(0);
    }

    let cutoff_time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs()
        - (older_than_days * 24 * 60 * 60);
    let mut deleted_count = 0;
    let mut entries = fs::read_dir(&downloads_dir)
        .await
        .map_err(|e| AdmtError::Io(format!("Failed to read downloads directory: {}", e)))?;

    while let Some(entry) = entries
        .next_entry()
        .await
        .map_err(|e| AdmtError::Io(format!("Failed to read directory entry: {}", e)))?
    {
        let metadata = entry
            .metadata()
            .await
            .map_err(|e| AdmtError::Io(format!("Failed to get file metadata: {}", e)))?;
        if let Ok(modified) = metadata.modified() {
            if let Ok(modified_secs) = modified.duration_since(UNIX_EPOCH) {
                if modified_secs.as_secs() < cutoff_time {
                    if metadata.is_file() {
                        fs::remove_file(entry.path()).await?;
                        deleted_count += 1;
                    } else if metadata.is_dir() {
                        fs::remove_dir_all(entry.path()).await?;
                        deleted_count += 1;
                    }
                }
            }
        }
    }
    Ok(deleted_count)
}
