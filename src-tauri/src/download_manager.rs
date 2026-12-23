use crate::error::{AdmtError, Result};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use tauri::Emitter;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadProgress {
    pub id: String,
    pub total_size: u64,
    pub downloaded: u64,
    pub percentage: f64,
    pub speed: f64, // bytes per second
    pub status: DownloadStatus,
    pub file_path: Option<String>,
    pub extract_path: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum DownloadStatus {
    Pending,
    Downloading,
    Completed,
    Failed,
    Extracting,
    ExtractCompleted,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadRequest {
    pub id: String,
    pub url: String,
    pub software_name: String,
    pub openname: Option<String>,
    pub file_extension: Option<String>,
    pub download_dir: String,
}

/// 识别三大网盘的分享链接（与前端 `src/utils/netdiskLink.ts` 的关键字保持一致）。
/// 这类链接不是文件直链，GET 只会拿到 HTML 落地页，后端不应把它写成本地文件。
pub fn detect_netdisk_url(url: &str) -> Option<&'static str> {
    let lower = url.to_ascii_lowercase();

    const QUARK: [&str; 4] = ["quark", "夸克网盘", "夸克云盘", "夸克"];
    const PAN123: [&str; 8] = [
        "123pan", "123684", "123865", "123912", "123云盘", "123网盘", "123 云盘", "123 网盘",
    ];
    const BAIDU: [&str; 8] = [
        "pan.baidu",
        "yun.baidu",
        "baidupcs",
        "baidu.com/s/",
        "百度网盘",
        "百度云盘",
        "百度云",
        "百度盘",
    ];

    if QUARK.iter().any(|keyword| lower.contains(keyword)) {
        return Some("夸克网盘");
    }
    if PAN123.iter().any(|keyword| lower.contains(keyword)) {
        return Some("123 云盘");
    }
    if BAIDU.iter().any(|keyword| lower.contains(keyword)) {
        return Some("百度网盘");
    }
    None
}

pub struct DownloadManager;

impl DownloadManager {
    pub fn new() -> Self {
        Self
    }

    /// 获取应用程序下载目录
    fn get_app_downloads_dir() -> Result<PathBuf> {
        // 1. 优先尝试应用程序目录下的 downloads 文件夹 (适合 Windows 便携版或开发模式)
        if let Ok(exe_path) = std::env::current_exe() {
            if let Some(exe_dir) = exe_path.parent() {
                let downloads_dir = exe_dir.join("downloads");

                // 检查目录是否存在或是否可创建/写入
                if let Ok(_) = fs::create_dir_all(&downloads_dir) {
                    // 简单检查是否可写 (创建测试文件)
                    let test_file = downloads_dir.join(".write_test");
                    if fs::File::create(&test_file).is_ok() {
                        let _ = fs::remove_file(test_file);
                        log::info!(" 使用可写的应用目录下载路径: {}", downloads_dir.display());
                        return Ok(downloads_dir);
                    }
                }
            }
        }

        // 2. 如果应用目录不可写 (通常是 Linux 下安装在 /usr/bin)，则使用系统的下载目录
        if let Some(user_download_dir) = dirs::download_dir() {
            let admt_dir = user_download_dir.join("ADMT");
            if let Ok(_) = fs::create_dir_all(&admt_dir) {
                log::info!(
                    " 应用目录不可写，回退到系统下载目录: {}",
                    admt_dir.display()
                );
                return Ok(admt_dir);
            }
        }

        // 3. 最后回退到应用数据目录或临时目录
        let fallback_dir = dirs::data_dir()
            .map(|d| d.join("ADMT").join("downloads"))
            .unwrap_or_else(|| std::env::temp_dir().join("admt_downloads"));

        let _ = fs::create_dir_all(&fallback_dir);
        log::info!(" 使用最终回退下载目录: {}", fallback_dir.display());
        Ok(fallback_dir)
    }

    /// 下载文件并自动解压
    pub async fn download_and_extract<R: tauri::Runtime>(
        &self,
        app_handle: &tauri::AppHandle<R>,
        request: DownloadRequest,
    ) -> Result<PathBuf> {
        // 1. 下载文件
        let downloaded_file = self.download_file(app_handle, &request).await?;

        // 2. 检查是否需要解压
        if self.is_archive_file(&downloaded_file) {
            println!(
                " 检测到压缩文件，开始自动解压: {}",
                downloaded_file.display()
            );
            let extract_dir = self
                .extract_archive(app_handle, &downloaded_file, &request)
                .await?;

            // 3. 生成配置文件
            if let Some(openname) = &request.openname {
                println!(" 生成配置文件: {}", openname);
                self.create_config_file(&extract_dir, openname)?;
            }

            // 4. 保留原压缩文件（根据用户要求）
            println!(" 解压完成，保留原压缩文件: {}", downloaded_file.display());

            Ok(extract_dir)
        } else {
            println!(" 非压缩文件，无需解压: {}", downloaded_file.display());
            Ok(downloaded_file
                .parent()
                .ok_or_else(|| {
                    AdmtError::PathResolution(format!(
                        "无法确定下载文件的父目录: {}",
                        downloaded_file.display()
                    ))
                })?
                .to_path_buf())
        }
    }

    /// 校验远端提供的软件名称，只允许单个普通路径组件，
    /// 从而拒绝 `..`、路径分隔符、绝对路径/盘符前缀等可能引发路径穿越的内容。
    fn sanitize_software_name(name: &str) -> Result<()> {
        let mut components = Path::new(name).components();
        let is_single_normal =
            matches!(components.next(), Some(std::path::Component::Normal(_)))
                && components.next().is_none();
        if !is_single_normal {
            return Err(AdmtError::PathResolution(format!(
                "非法的软件名称，拒绝用于文件路径: {}",
                name
            )));
        }
        Ok(())
    }

    /// 校验远端提供的扩展名：只允许纯字母数字，拒绝路径分隔符 / 点段 / 绝对路径等。
    /// 扩展名会拼在软件名之后形成文件名，若不校验可通过 `../../evil` 逃逸目标目录。
    fn sanitize_file_extension(ext: &str) -> Result<()> {
        if ext.is_empty()
            || !ext
                .chars()
                .all(|c| c.is_ascii_alphanumeric())
        {
            return Err(AdmtError::PathResolution(format!(
                "非法的文件扩展名，拒绝用于文件路径: {}",
                ext
            )));
        }
        Ok(())
    }

    /// 下载文件
    async fn download_file<R: tauri::Runtime>(
        &self,
        app_handle: &tauri::AppHandle<R>,
        request: &DownloadRequest,
    ) -> Result<PathBuf> {
        // 网盘分享页不是直链：交给前端引导用户在浏览器里完成下载
        if let Some(label) = detect_netdisk_url(&request.url) {
            return Err(AdmtError::Network(format!(
                "NETDISK_REDIRECT_REQUIRED: {}分享链接，请在浏览器中完成下载",
                label
            )));
        }

        let client = reqwest::Client::new();
        let response = client
            .get(&request.url)
            .send()
            .await
            .map_err(|e| AdmtError::Network(e.to_string()))?;

        if !response.status().is_success() {
            return Err(AdmtError::Network(format!("HTTP {}", response.status())));
        }

        // 非直链（网盘分享页 / 需要点击确认的落地页）会返回 200 + HTML。
        // 若不拦截，HTML 字节会被直接写成 .zip/.exe，后续解压失败或产出假文件。
        // 这里提前识别，交给前端引导用户在浏览器中完成下载。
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

        // 获取应用程序下载目录
        let app_downloads_dir = Self::get_app_downloads_dir()?;

        // 构建文件名（远端 software_name / file_extension 都参与路径拼接，先净化防止路径穿越）
        Self::sanitize_software_name(&request.software_name)?;
        let file_extension = request.file_extension.as_deref().unwrap_or("bin");
        Self::sanitize_file_extension(file_extension)?;
        let filename = format!("{}.{}", request.software_name, file_extension);

        // 根据文件扩展名确定下载目录
        let target_dir = if file_extension == "apk" {
            // APK文件保存到 downloads/apk/ 目录
            let apk_dir = app_downloads_dir.join("apk");
            // 确保apk目录存在
            fs::create_dir_all(&apk_dir).map_err(|e| AdmtError::Io(e.to_string()))?;
            apk_dir
        } else {
            // 其他文件保存到默认下载目录
            app_downloads_dir.clone()
        };

        let file_path = target_dir.join(&filename);
        // 兜底：确认最终路径仍在目标目录内，杜绝任何形式的路径逃逸
        if file_path.strip_prefix(&target_dir).is_err() {
            return Err(AdmtError::PathResolution(format!(
                "下载路径越界，拒绝写入: {}",
                file_path.display()
            )));
        }

        // 确保下载目录存在
        if let Some(parent) = file_path.parent() {
            println!(" 创建下载目录: {}", parent.display());
            fs::create_dir_all(parent).map_err(|e| AdmtError::Io(e.to_string()))?;
        }

        println!(" 创建下载文件: {}", file_path.display());
        let mut file = fs::File::create(&file_path).map_err(|e| AdmtError::Io(e.to_string()))?;

        let mut downloaded = 0u64;
        let mut stream = response.bytes_stream();
        let start_time = std::time::Instant::now();

        // 发送初始进度
        let progress = DownloadProgress {
            id: request.id.clone(),
            total_size,
            downloaded: 0,
            percentage: 0.0,
            speed: 0.0,
            status: DownloadStatus::Downloading,
            file_path: None,
            extract_path: None,
            error: None,
        };
        let _ = app_handle.emit("download-progress", &progress);

        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| AdmtError::Network(e.to_string()))?;
            file.write_all(&chunk)
                .map_err(|e| AdmtError::Io(e.to_string()))?;

            downloaded += chunk.len() as u64;
            let elapsed = start_time.elapsed().as_secs_f64();
            let speed = if elapsed > 0.0 {
                downloaded as f64 / elapsed
            } else {
                0.0
            };
            let percentage = if total_size > 0 {
                (downloaded as f64 / total_size as f64) * 100.0
            } else {
                0.0
            };

            // 每下载一定量数据发送一次进度更新
            if downloaded % (1024 * 1024) == 0 || downloaded == total_size {
                let progress = DownloadProgress {
                    id: request.id.clone(),
                    total_size,
                    downloaded,
                    percentage,
                    speed,
                    status: DownloadStatus::Downloading,
                    file_path: None,
                    extract_path: None,
                    error: None,
                };
                let _ = app_handle.emit("download-progress", &progress);
            }
        }

        // 下载完成
        let progress = DownloadProgress {
            id: request.id.clone(),
            total_size,
            downloaded,
            percentage: 100.0,
            speed: 0.0,
            status: DownloadStatus::Completed,
            file_path: Some(file_path.to_string_lossy().to_string()),
            extract_path: None,
            error: None,
        };
        let _ = app_handle.emit("download-progress", &progress);

        println!(" 文件下载完成: {}", file_path.display());
        Ok(file_path)
    }

    /// 检查是否为压缩文件
    fn is_archive_file(&self, file_path: &Path) -> bool {
        if let Some(extension) = file_path.extension() {
            let ext = extension.to_string_lossy().to_lowercase();
            matches!(ext.as_str(), "zip" | "7z")
        } else {
            false
        }
    }

    /// 解压文件
    async fn extract_archive<R: tauri::Runtime>(
        &self,
        app_handle: &tauri::AppHandle<R>,
        archive_path: &Path,
        request: &DownloadRequest,
    ) -> Result<PathBuf> {
        // 远端 software_name 直接用于 join 解压目录，先净化防止路径穿越
        Self::sanitize_software_name(&request.software_name)?;
        let extract_dir = archive_path
            .parent()
            .ok_or_else(|| {
                AdmtError::PathResolution(format!(
                    "无法确定压缩文件的父目录: {}",
                    archive_path.display()
                ))
            })?
            .join(&request.software_name);
        fs::create_dir_all(&extract_dir).map_err(|e| AdmtError::Io(e.to_string()))?;

        // 发送解压开始事件
        let progress = DownloadProgress {
            id: request.id.clone(),
            total_size: 0,
            downloaded: 0,
            percentage: 0.0,
            speed: 0.0,
            status: DownloadStatus::Extracting,
            file_path: Some(archive_path.to_string_lossy().to_string()),
            extract_path: None,
            error: None,
        };
        let _ = app_handle.emit("download-progress", &progress);

        let extension = archive_path
            .extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or("")
            .to_lowercase();

        match extension.as_str() {
            "zip" => self.extract_zip(archive_path, &extract_dir).await?,
            "7z" => self.extract_7z(archive_path, &extract_dir).await?,
            _ => {
                return Err(AdmtError::UnsupportedFormat(format!(
                    "不支持的压缩格式: {}",
                    extension
                )))
            }
        }

        // 发送解压完成事件
        let progress = DownloadProgress {
            id: request.id.clone(),
            total_size: 0,
            downloaded: 0,
            percentage: 100.0,
            speed: 0.0,
            status: DownloadStatus::ExtractCompleted,
            file_path: None,
            extract_path: Some(extract_dir.to_string_lossy().to_string()),
            error: None,
        };
        let _ = app_handle.emit("download-progress", &progress);

        Ok(extract_dir)
    }

    /// 解压ZIP文件
    async fn extract_zip(&self, archive_path: &Path, extract_dir: &Path) -> Result<()> {
        let file = fs::File::open(archive_path).map_err(|e| AdmtError::Io(e.to_string()))?;
        let mut archive =
            zip::ZipArchive::new(file).map_err(|e| AdmtError::ExtractionError(e.to_string()))?;

        for i in 0..archive.len() {
            let mut file = archive
                .by_index(i)
                .map_err(|e| AdmtError::ExtractionError(e.to_string()))?;

            let outpath = match file.enclosed_name() {
                Some(path) => extract_dir.join(path),
                None => continue,
            };

            if file.name().ends_with('/') {
                fs::create_dir_all(&outpath).map_err(|e| AdmtError::Io(e.to_string()))?;
            } else {
                if let Some(p) = outpath.parent() {
                    if !p.exists() {
                        fs::create_dir_all(p).map_err(|e| AdmtError::Io(e.to_string()))?;
                    }
                }
                let mut outfile =
                    fs::File::create(&outpath).map_err(|e| AdmtError::Io(e.to_string()))?;
                io::copy(&mut file, &mut outfile).map_err(|e| AdmtError::Io(e.to_string()))?;
            }
        }

        Ok(())
    }

    /// 解压7Z文件
    async fn extract_7z(&self, archive_path: &Path, extract_dir: &Path) -> Result<()> {
        println!(" 开始解压7z文件: {}", archive_path.display());

        // 使用sevenz_rust的decompress_file函数进行解压
        sevenz_rust::decompress_file(archive_path, extract_dir)
            .map_err(|e| AdmtError::ExtractionError(format!("7z文件解压失败: {}", e)))?;

        println!(" 7z文件解压完成");
        Ok(())
    }

    /// 创建配置文件
    fn create_config_file(&self, extract_dir: &Path, openname: &str) -> Result<()> {
        // 只创建一个 lacs_config.json 文件
        let json_config_path = extract_dir.join("lacs_config.json");
        let json_config = serde_json::json!({
            "openname": openname,
            "created_at": chrono::Utc::now().to_rfc3339(),
            "created_by": "ADMT-By LACS"
        });

        fs::write(
            &json_config_path,
            serde_json::to_string_pretty(&json_config).unwrap(),
        )
        .map_err(|e| AdmtError::Io(e.to_string()))?;

        Ok(())
    }
}
