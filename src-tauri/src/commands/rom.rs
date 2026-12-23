use std::io::{BufReader, Read, Seek, SeekFrom, Cursor, Write, Result as IoResult};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use flate2::read::MultiGzDecoder;
use reqwest::blocking::Client;
use reqwest::header::{ACCEPT_ENCODING, RANGE};
use serde::Serialize;
use tauri::{WebviewWindow, Emitter};

// --- Partition Info Struct ---
#[derive(Serialize, Clone, Debug)]
pub struct PayloadPartitionInfo {
    pub name: String,
    pub size: u64,
}

// --- Extract Progress Struct ---
#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct ExtractProgress {
    pub progress: u32,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub downloaded_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub processed_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_bytes: Option<u64>,
}

impl ExtractProgress {
    pub fn basic(progress: u32, status: impl Into<String>) -> Self {
        Self {
            progress,
            status: status.into(),
            ..Default::default()
        }
    }
}

// 详细的在线提取进度事件（前端据此展示阶段、百分比、已下载/已写出与速度）
#[derive(Debug, Clone)]
pub struct ExtractEvent {
    pub progress: u32,
    pub status: String,
    pub stage: &'static str,
    pub downloaded_bytes: u64,
    pub processed_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
}

const EXTRACT_CANCELLED_MESSAGE: &str = "已取消提取";

// 当前在线提取任务登记的取消标志；由 cancel_online_extraction 置位，读取线程在分块/循环处检查
static ACTIVE_EXTRACT_CANCEL: Mutex<Option<Arc<AtomicBool>>> = Mutex::new(None);

fn cancel_requested(cancel: Option<&Arc<AtomicBool>>) -> bool {
    cancel
        .map(|flag| flag.load(Ordering::Relaxed))
        .unwrap_or(false)
}

fn ensure_not_cancelled(cancel: Option<&Arc<AtomicBool>>) -> Result<(), String> {
    if cancel_requested(cancel) {
        Err(EXTRACT_CANCELLED_MESSAGE.to_string())
    } else {
        Ok(())
    }
}

fn cancelled_io_error() -> std::io::Error {
    std::io::Error::new(std::io::ErrorKind::Other, EXTRACT_CANCELLED_MESSAGE)
}

fn format_extract_mb(bytes: u64) -> String {
    format!("{:.1} MB", bytes as f64 / 1_048_576.0)
}

fn push_extract_event<F: FnMut(ExtractEvent)>(
    on_event: &mut F,
    progress: u32,
    stage: &'static str,
    status: String,
    downloaded_bytes: u64,
    processed_bytes: Option<u64>,
    total_bytes: Option<u64>,
) {
    on_event(ExtractEvent {
        progress: progress.min(100),
        status,
        stage,
        downloaded_bytes,
        processed_bytes,
        total_bytes,
    });
}

// --- HTTP Range Reader with caching ---
// 共享同一个连接池 Client，复用 TCP/TLS 连接（避免每次分片/目录读取都重新握手）
fn shared_http_client() -> Result<Client, String> {
    static SHARED_CLIENT: OnceLock<Client> = OnceLock::new();
    if let Some(client) = SHARED_CLIENT.get() {
        return Ok(client.clone());
    }
    let built = Client::builder()
        .connect_timeout(std::time::Duration::from_secs(15))
        .timeout(std::time::Duration::from_secs(120))
        .user_agent("ADMT-ROM-Center/1.6 (+https://github.com/LACS-Official/admt)")
        .pool_max_idle_per_host(4)
        .tcp_keepalive(Some(std::time::Duration::from_secs(30)))
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {}", e))?;
    let _ = SHARED_CLIENT.set(built);
    Ok(SHARED_CLIENT
        .get()
        .expect("HTTP client initialized")
        .clone())
}

pub struct HttpRangeReader {
    client: Client,
    url: String,
    pos: u64,
    size: u64,
    buffer: Vec<u8>,
    buffer_start: u64,
    cancel: Option<Arc<AtomicBool>>,
    /// 实际从网络拉取的字节数（含预读分片），用于准确展示下载量与速度
    network_bytes: Option<Arc<AtomicU64>>,
}

impl HttpRangeReader {
    pub fn new(url: &str) -> Result<Self, String> {
        Self::new_with_cancel(url, None)
    }

    pub fn new_with_cancel(url: &str, cancel: Option<Arc<AtomicBool>>) -> Result<Self, String> {
        if cancel_requested(cancel.as_ref()) {
            return Err(EXTRACT_CANCELLED_MESSAGE.to_string());
        }
        let client = shared_http_client()?;

        // Use a GET request with Range 0-0 to test connection and fetch content length
        let resp = client.get(url)
            .header(RANGE, "bytes=0-0")
            .header(ACCEPT_ENCODING, "identity")
            .send()
            .map_err(|e| format!("连接下载服务器失败: {}", e))?;

        let size = if let Some(content_range) = resp.headers().get(reqwest::header::CONTENT_RANGE) {
            let cr_str = content_range.to_str().unwrap_or("");
            if let Some(pos) = cr_str.rfind('/') {
                cr_str[pos + 1..].parse::<u64>().ok()
            } else {
                None
            }
        } else {
            resp.headers()
                .get(reqwest::header::CONTENT_LENGTH)
                .and_then(|val| val.to_str().ok())
                .and_then(|s| s.parse::<u64>().ok())
        }.ok_or_else(|| "无法获取固件包的大小 (Content-Length 缺失)，服务器可能不支持断点续传。".to_string())?;

        // 读取掉探测响应体，让连接回到连接池，后续 Range 请求可复用 keep-alive
        let _ = resp.bytes();

        Ok(HttpRangeReader {
            client,
            url: url.to_string(),
            pos: 0,
            size,
            buffer: Vec::new(),
            buffer_start: 0,
            cancel,
            network_bytes: None,
        })
    }

    fn new_counting(
        url: &str,
        cancel: Option<Arc<AtomicBool>>,
        network_bytes: Arc<AtomicU64>,
    ) -> Result<Self, String> {
        let mut reader = Self::new_with_cancel(url, cancel)?;
        reader.network_bytes = Some(network_bytes);
        Ok(reader)
    }

    #[allow(dead_code)]
    pub fn size(&self) -> u64 {
        self.size
    }
}

impl Read for HttpRangeReader {
    fn read(&mut self, buf: &mut [u8]) -> IoResult<usize> {
        if cancel_requested(self.cancel.as_ref()) {
            return Err(cancelled_io_error());
        }
        if self.pos >= self.size {
            return Ok(0);
        }

        let buffer_len = self.buffer.len() as u64;
        let in_buffer = self.pos >= self.buffer_start && self.pos < self.buffer_start + buffer_len;

        if in_buffer {
            let offset_in_buf = (self.pos - self.buffer_start) as usize;
            let available = (buffer_len - offset_in_buf as u64) as usize;
            let copy_len = std::cmp::min(buf.len(), available);
            buf[..copy_len].copy_from_slice(&self.buffer[offset_in_buf..offset_in_buf + copy_len]);
            self.pos += copy_len as u64;
            return Ok(copy_len);
        }

        // 自适应 Range 分片：
        // - 元数据/小读（<64KB）只拉 64KB，避免目录/本地头解析时浪费带宽；
        // - 顺序提取的大读按请求块放大（最高 2MB），显著减少高延迟 CDN 的往返次数。
        const MIN_FETCH_LEN: u64 = 64 * 1024;
        const MAX_FETCH_LEN: u64 = 2 * 1024 * 1024;
        let want = buf.len() as u64;
        let fetch_len = if want >= 512 * 1024 {
            MAX_FETCH_LEN
        } else if want >= MIN_FETCH_LEN {
            (want * 2).clamp(MIN_FETCH_LEN, MAX_FETCH_LEN)
        } else {
            MIN_FETCH_LEN
        };
        let fetch_end = std::cmp::min(self.pos + fetch_len - 1, self.size - 1);
        if self.pos > fetch_end {
            return Ok(0);
        }

        let range_header = format!("bytes={}-{}", self.pos, fetch_end);
        // 网络抖动时对单个 Range 分片重试，失败则中止，绝不退化为整包下载
        let mut last_err: Option<std::io::Error> = None;
        let mut fetched: Option<Vec<u8>> = None;
        for attempt in 0..3u32 {
            if cancel_requested(self.cancel.as_ref()) {
                return Err(cancelled_io_error());
            }
            if attempt > 0 {
                std::thread::sleep(std::time::Duration::from_millis(300 * attempt as u64));
                if cancel_requested(self.cancel.as_ref()) {
                    return Err(cancelled_io_error());
                }
            }
            match self
                .client
                .get(&self.url)
                .header(RANGE, &range_header)
                .header(ACCEPT_ENCODING, "identity")
                .send()
            {
                Ok(resp) => {
                    let status = resp.status();
                    let is_partial = status == reqwest::StatusCode::PARTIAL_CONTENT;
                    let whole_small_file = status == reqwest::StatusCode::OK
                        && self.pos == 0
                        && fetch_end + 1 == self.size;
                    if !is_partial && !whole_small_file {
                        last_err = Some(std::io::Error::new(
                            std::io::ErrorKind::Other,
                            format!(
                                "服务器未按 Range 返回分片（HTTP {}，bytes={}）；已中止以避免下载整个固件包",
                                status,
                                range_header
                            ),
                        ));
                        // 服务器不支持 Range 时重试没有意义，但小的瞬时状态码（5xx/429）可重试
                        if status.is_client_error() && status != reqwest::StatusCode::TOO_MANY_REQUESTS {
                            break;
                        }
                        continue;
                    }
                    match resp.bytes() {
                        Ok(bytes) => {
                            if cancel_requested(self.cancel.as_ref()) {
                                return Err(cancelled_io_error());
                            }
                            if let Some(counter) = self.network_bytes.as_ref() {
                                counter.fetch_add(bytes.len() as u64, Ordering::Relaxed);
                            }
                            fetched = Some(bytes.to_vec());
                            break;
                        }
                        Err(e) => last_err = Some(std::io::Error::new(std::io::ErrorKind::Other, e)),
                    }
                }
                Err(e) => last_err = Some(std::io::Error::new(std::io::ErrorKind::Other, e)),
            }
        }
        let bytes = fetched.ok_or_else(|| {
            last_err.unwrap_or_else(|| {
                std::io::Error::new(std::io::ErrorKind::Other, "Range 请求失败")
            })
        })?;
        self.buffer = bytes;
        self.buffer_start = self.pos;

        let copy_len = std::cmp::min(buf.len(), self.buffer.len());
        buf[..copy_len].copy_from_slice(&self.buffer[..copy_len]);
        self.pos += copy_len as u64;
        Ok(copy_len)
    }
}

impl Seek for HttpRangeReader {
    fn seek(&mut self, pos: SeekFrom) -> IoResult<u64> {
        match pos {
            SeekFrom::Start(offset) => {
                self.pos = std::cmp::min(offset, self.size);
            }
            SeekFrom::End(offset) => {
                if offset < 0 {
                    let abs_offset = (-offset) as u64;
                    self.pos = if abs_offset > self.size {
                        0
                    } else {
                        self.size - abs_offset
                    };
                } else {
                    self.pos = self.size;
                }
            }
            SeekFrom::Current(offset) => {
                if offset < 0 {
                    let abs_offset = (-offset) as u64;
                    self.pos = if abs_offset > self.pos {
                        0
                    } else {
                        self.pos - abs_offset
                    };
                } else {
                    self.pos = std::cmp::min(self.pos + offset as u64, self.size);
                }
            }
        }
        Ok(self.pos)
    }
}

// --- SubReader for slicing uncompressed files inside zip ---
pub struct SubReader<R> {
    inner: R,
    start: u64,
    size: u64,
    pos: u64,
}

impl<R: Read + Seek> SubReader<R> {
    pub fn new(mut inner: R, start: u64, size: u64) -> std::io::Result<Self> {
        inner.seek(SeekFrom::Start(start))?;
        Ok(SubReader {
            inner,
            start,
            size,
            pos: 0,
        })
    }
}

impl<R: Read + Seek> Read for SubReader<R> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        if self.pos >= self.size {
            return Ok(0);
        }
        let max_read = std::cmp::min(buf.len() as u64, self.size - self.pos) as usize;
        let read_bytes = self.inner.read(&mut buf[..max_read])?;
        self.pos += read_bytes as u64;
        Ok(read_bytes)
    }
}

impl<R: Read + Seek> Seek for SubReader<R> {
    fn seek(&mut self, pos: SeekFrom) -> std::io::Result<u64> {
        let new_pos = match pos {
            SeekFrom::Start(offset) => offset,
            SeekFrom::End(offset) => {
                if offset < 0 {
                    self.size.saturating_sub((-offset) as u64)
                } else {
                    self.size
                }
            }
            SeekFrom::Current(offset) => {
                if offset < 0 {
                    self.pos.saturating_sub((-offset) as u64)
                } else {
                    std::cmp::min(self.pos + offset as u64, self.size)
                }
            }
        };
        self.inner.seek(SeekFrom::Start(self.start + new_pos))?;
        self.pos = new_pos;
        Ok(self.pos)
    }
}

// --- 不可信长度分配的安全上限 ---
// payload.bin 来自用户选择的本地 ROM 或网络下载，清单/字段/块长度均不可信。
// 直接 vec![0u8; len] 可能因超大 len 触发 OOM（Rust 分配失败默认 abort，无法被 Result 捕获）。
const MAX_PROTOBUF_FIELD: u64 = 64 * 1024 * 1024; // 单个 protobuf 字段 ≤ 64MB
const MAX_MANIFEST_SIZE: u64 = 64 * 1024 * 1024; // 清单 ≤ 64MB
const MAX_OP_DATA_SIZE: u64 = 512 * 1024 * 1024; // 单个操作数据 ≤ 512MB
const MAX_WRITE_CHUNK: u64 = 512 * 1024 * 1024; // 单次 extent 写入 ≤ 512MB
const MAX_DECOMPRESSED_SIZE: u64 = 1024 * 1024 * 1024; // 解压输出 ≤ 1GB

/// 把不可信的 u64 长度安全转换为 usize，并限制在 max 内。
fn checked_alloc_len(len: u64, max: u64, what: &str) -> std::io::Result<usize> {
    if len > max {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            format!("{} 长度异常（{} 字节，超过上限 {}）", what, len, max),
        ));
    }
    usize::try_from(len).map_err(|_| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            format!("{} 长度超出平台寻址范围", what),
        )
    })
}

// --- Protobuf decoding helpers ---
#[allow(dead_code)]
enum WireValue {
    Varint(u64),
    LengthDelimited(Vec<u8>),
    Fixed64(u64),
    Fixed32(u32),
}

fn read_varint<R: Read>(reader: &mut R) -> std::io::Result<u64> {
    let mut value = 0u64;
    let mut shift = 0;
    loop {
        let mut byte = [0u8; 1];
        reader.read_exact(&mut byte)?;
        let b = byte[0];
        value |= ((b & 0x7F) as u64) << shift;
        if (b & 0x80) == 0 {
            break;
        }
        shift += 7;
        if shift >= 64 {
            return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "Varint overflow"));
        }
    }
    Ok(value)
}

fn read_field<R: Read>(reader: &mut R) -> std::io::Result<Option<(u32, WireValue)>> {
    let tag = match read_varint(reader) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(e) => return Err(e),
    };
    let field_number = (tag >> 3) as u32;
    let wire_type = (tag & 0x07) as u8;

    let value = match wire_type {
        0 => WireValue::Varint(read_varint(reader)?),
        1 => {
            let mut buf = [0u8; 8];
            reader.read_exact(&mut buf)?;
            WireValue::Fixed64(u64::from_le_bytes(buf))
        }
        2 => {
            let len = checked_alloc_len(read_varint(reader)?, MAX_PROTOBUF_FIELD, "Protobuf 字段")?;
            let mut buf = vec![0u8; len];
            reader.read_exact(&mut buf)?;
            WireValue::LengthDelimited(buf)
        }
        5 => {
            let mut buf = [0u8; 4];
            reader.read_exact(&mut buf)?;
            WireValue::Fixed32(u32::from_le_bytes(buf))
        }
        _ => return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, format!("Unsupported wire type: {}", wire_type))),
    };
    Ok(Some((field_number, value)))
}

// --- Protobuf structures ---
struct Partition {
    name: String,
    size: u64,
    operations: Vec<Op>,
}

struct Op {
    op_type: u32,
    data_offset: u64,
    data_length: u64,
    dst_extents: Vec<Extent>,
}

struct Extent {
    start_block: u64,
    num_blocks: u64,
}

fn parse_manifest(manifest_bytes: &[u8]) -> std::io::Result<Vec<Partition>> {
    let mut cursor = Cursor::new(manifest_bytes);
    let mut partitions = Vec::new();

    while let Some((field, value)) = read_field(&mut cursor)? {
        if field == 13 { // partitions
            if let WireValue::LengthDelimited(part_bytes) = value {
                if let Ok(part) = parse_partition_update(&part_bytes) {
                    partitions.push(part);
                }
            }
        }
    }
    Ok(partitions)
}

fn parse_partition_update(bytes: &[u8]) -> std::io::Result<Partition> {
    let mut cursor = Cursor::new(bytes);
    let mut name = String::new();
    let mut size = 0;
    let mut operations = Vec::new();

    while let Some((field, value)) = read_field(&mut cursor)? {
        match field {
            1 => { // partition_name
                if let WireValue::LengthDelimited(name_bytes) = value {
                    name = String::from_utf8_lossy(&name_bytes).into_owned();
                }
            }
            7 => { // new_partition_info (AOSP field 7)
                if let WireValue::LengthDelimited(info_bytes) = value {
                    let mut info_cursor = Cursor::new(info_bytes);
                    while let Some((info_field, info_value)) = read_field(&mut info_cursor)? {
                        if info_field == 1 { // size (AOSP field 1)
                            if let WireValue::Varint(s) = info_value {
                                size = s;
                            }
                        }
                    }
                }
            }
            8 => { // operations (AOSP field 8)
                if let WireValue::LengthDelimited(op_bytes) = value {
                    if let Ok(op) = parse_operation(&op_bytes) {
                        operations.push(op);
                    }
                }
            }
            _ => {}
        }
    }
    Ok(Partition { name, size, operations })
}

fn parse_operation(bytes: &[u8]) -> std::io::Result<Op> {
    let mut cursor = Cursor::new(bytes);
    let mut op_type = 0;
    let mut data_offset = 0;
    let mut data_length = 0;
    let mut dst_extents = Vec::new();

    while let Some((field, value)) = read_field(&mut cursor)? {
        match field {
            1 => { // type
                if let WireValue::Varint(t) = value {
                    op_type = t as u32;
                }
            }
            2 => { // data_offset
                if let WireValue::Varint(offset) = value {
                    data_offset = offset;
                }
            }
            3 => { // data_length
                if let WireValue::Varint(len) = value {
                    data_length = len;
                }
            }
            6 => { // dst_extents (AOSP field 6)
                if let WireValue::LengthDelimited(extent_bytes) = value {
                    if let Ok(extent) = parse_extent(&extent_bytes) {
                        dst_extents.push(extent);
                    }
                }
            }
            _ => {}
        }
    }
    Ok(Op { op_type, data_offset, data_length, dst_extents })
}

fn parse_extent(bytes: &[u8]) -> std::io::Result<Extent> {
    let mut cursor = Cursor::new(bytes);
    let mut start_block = 0;
    let mut num_blocks = 0;

    while let Some((field, value)) = read_field(&mut cursor)? {
        match field {
            1 => { // start_block
                if let WireValue::Varint(start) = value {
                    start_block = start;
                }
            }
            2 => { // num_blocks
                if let WireValue::Varint(num) = value {
                    num_blocks = num;
                }
            }
            _ => {}
        }
    }
    Ok(Extent { start_block, num_blocks })
}

// --- Universal Payload Extractor logic ---
fn parse_payload_reader<R: Read + Seek>(
    mut reader: R,
) -> Result<Vec<PayloadPartitionInfo>, String> {
    let mut magic = [0u8; 4];
    reader.read_exact(&mut magic).map_err(|e| format!("读取Magic魔数失败: {}", e))?;
    if &magic != b"CrAU" {
        return Err("ROM文件不是有效的 payload.bin，Magic校验失败。".to_string());
    }

    let mut buf8 = [0u8; 8];
    reader.read_exact(&mut buf8).map_err(|e| e.to_string())?;
    let version = u64::from_be_bytes(buf8);

    reader.read_exact(&mut buf8).map_err(|e| e.to_string())?;
    let manifest_len = u64::from_be_bytes(buf8);

    let header_size = if version >= 2 { 24 } else { 20 };
    reader.seek(SeekFrom::Start(header_size)).map_err(|e| e.to_string())?;

    let manifest_len = checked_alloc_len(manifest_len, MAX_MANIFEST_SIZE, "payload 清单")
        .map_err(|e| e.to_string())?;
    let mut manifest_bytes = vec![0u8; manifest_len];
    reader.read_exact(&mut manifest_bytes).map_err(|e| format!("读取清单失败: {}", e))?;

    let partitions = parse_manifest(&manifest_bytes)
        .map_err(|e| format!("Protobuf 清单解析失败: {}", e))?;

    Ok(partitions.into_iter().map(|p| PayloadPartitionInfo {
        name: p.name,
        size: p.size,
    }).collect())
}

fn extract_partition_from_payload_reader<R: Read + Seek>(
    mut payload_reader: R,
    partition_name: &str,
    output_path: &Path,
    cancel: Option<&Arc<AtomicBool>>,
    mut on_progress: impl FnMut(u32, &str, Option<u64>, Option<u64>),
) -> Result<(), String> {
    // AOSP update_metadata.proto InstallOperation.Type 枚举值
    const OP_REPLACE: u32 = 0;
    const OP_REPLACE_XZ: u32 = 8;
    const OP_ZERO: u32 = 6;
    const OP_DISCARD: u32 = 7;
    const BLOCK_SIZE: u64 = 4096;

    // 主体逻辑包在闭包中，便于任何失败时统一删除半成品输出文件
    let result = (|| -> Result<(), String> {
        ensure_not_cancelled(cancel)?;
        payload_reader.seek(SeekFrom::Start(0)).map_err(|e| e.to_string())?;
        let mut magic = [0u8; 4];
        payload_reader.read_exact(&mut magic).map_err(|e| e.to_string())?;
        if &magic != b"CrAU" {
            return Err("ROM文件不是有效的 payload.bin，Magic校验失败。".to_string());
        }

        let mut buf8 = [0u8; 8];
        payload_reader.read_exact(&mut buf8).map_err(|e| e.to_string())?;
        let version = u64::from_be_bytes(buf8);

        payload_reader.read_exact(&mut buf8).map_err(|e| e.to_string())?;
        let manifest_len = u64::from_be_bytes(buf8);

        let metadata_signature_len = if version >= 2 {
            let mut buf4 = [0u8; 4];
            payload_reader.read_exact(&mut buf4).map_err(|e| e.to_string())?;
            u32::from_be_bytes(buf4) as u64
        } else {
            0
        };

        let header_size: u64 = if version >= 2 { 24 } else { 20 };
        let manifest_start = header_size;
        let data_start = header_size
            .checked_add(manifest_len)
            .and_then(|v| v.checked_add(metadata_signature_len))
            .ok_or_else(|| "payload 头部长度溢出".to_string())?;

        let manifest_alloc = checked_alloc_len(manifest_len, MAX_MANIFEST_SIZE, "payload 清单")
            .map_err(|e| e.to_string())?;
        payload_reader.seek(SeekFrom::Start(manifest_start)).map_err(|e| e.to_string())?;
        let mut manifest_bytes = vec![0u8; manifest_alloc];
        payload_reader.read_exact(&mut manifest_bytes).map_err(|e| e.to_string())?;

        let partitions = parse_manifest(&manifest_bytes)
            .map_err(|e| format!("解析清单失败: {}", e))?;

        let part = partitions.iter()
            .find(|p| p.name == partition_name)
            .ok_or_else(|| format!("在 payload.bin 中找不到名为 {} 的分区", partition_name))?;

        // 禁止产出假文件：分区声明大小与操作列表必须有效
        if part.size == 0 {
            return Err(format!("分区 {} 的声明大小为 0，拒绝生成空文件", partition_name));
        }
        if part.operations.is_empty() {
            return Err(format!("分区 {} 没有任何写入操作，拒绝生成空文件", partition_name));
        }

        let total_size = part.size;
        let percent_of = |processed: u64| -> u32 {
            if total_size == 0 {
                0
            } else {
                ((processed.min(total_size) as f64 / total_size as f64) * 100.0).min(100.0) as u32
            }
        };

        let mut out_file = std::fs::File::create(output_path)
            .map_err(|e| format!("创建输出文件失败: {}", e))?;

        let total_ops = part.operations.len();
        on_progress(
            0,
            &format!("开始提取 {} 分区（{}）...", partition_name, format_extract_mb(total_size)),
            Some(0),
            Some(total_size),
        );

        let mut total_written: u64 = 0;
        for (i, op) in part.operations.iter().enumerate() {
            ensure_not_cancelled(cancel)?;

            // DISCARD：整段跳过，不写入任何数据
            if op.op_type == OP_DISCARD {
                continue;
            }

            // ZERO：按目标 extent 写入零块
            if op.op_type == OP_ZERO {
                for extent in &op.dst_extents {
                    ensure_not_cancelled(cancel)?;
                    let write_offset = extent.start_block.checked_mul(BLOCK_SIZE)
                        .ok_or_else(|| "ZERO 写入偏移溢出".to_string())?;
                    let write_len = checked_alloc_len(
                        extent.num_blocks.checked_mul(BLOCK_SIZE)
                            .ok_or_else(|| "ZERO 写入长度溢出".to_string())?,
                        MAX_WRITE_CHUNK, "ZERO 写入块",
                    ).map_err(|e| e.to_string())?;
                    let zero_buf = vec![0u8; write_len];
                    out_file.seek(SeekFrom::Start(write_offset)).map_err(|e| e.to_string())?;
                    out_file.write_all(&zero_buf).map_err(|e| e.to_string())?;
                    total_written += write_len as u64;
                }
                let processed = total_written.min(total_size);
                on_progress(
                    percent_of(processed),
                    &format!(
                        "正在还原镜像块 {} / {}（已写入 {} / {}）...",
                        i + 1,
                        total_ops,
                        format_extract_mb(processed),
                        format_extract_mb(total_size)
                    ),
                    Some(processed),
                    Some(total_size),
                );
                continue;
            }

            let op_data_offset = data_start.checked_add(op.data_offset)
                .ok_or_else(|| "操作数据偏移溢出".to_string())?;
            payload_reader.seek(SeekFrom::Start(op_data_offset)).map_err(|e| e.to_string())?;

            let op_data_alloc = checked_alloc_len(op.data_length, MAX_OP_DATA_SIZE, "操作数据")
                .map_err(|e| e.to_string())?;
            let mut op_data = vec![0u8; op_data_alloc];
            // 分块读取操作数据并持续上报进度，避免大块操作期间进度条长时间不动
            let chunk_size = 1024 * 1024usize;
            let mut filled = 0usize;
            let mut last_emit = Instant::now();
            while filled < op_data_alloc {
                ensure_not_cancelled(cancel)?;
                let want = (op_data_alloc - filled).min(chunk_size);
                payload_reader
                    .read_exact(&mut op_data[filled..filled + want])
                    .map_err(|e| e.to_string())?;
                filled += want;
                if filled == op_data_alloc || last_emit.elapsed() >= Duration::from_millis(150) {
                    last_emit = Instant::now();
                    let estimated = total_written.saturating_add(filled as u64).min(total_size);
                    on_progress(
                        percent_of(estimated),
                        &format!(
                            "正在读取镜像块 {} / {}（已处理 {} / {}）...",
                            i + 1,
                            total_ops,
                            format_extract_mb(estimated),
                            format_extract_mb(total_size)
                        ),
                        Some(estimated),
                        Some(total_size),
                    );
                }
            }

            let decompressed_data = match op.op_type {
                OP_REPLACE => op_data, // REPLACE：原样写入
                OP_REPLACE_XZ => { // REPLACE_XZ：xz 解压
                    ensure_not_cancelled(cancel)?;
                    let mut decompressed = Vec::new();
                    lzma_rs::xz_decompress(&mut Cursor::new(op_data), &mut decompressed)
                        .map_err(|e| format!("XZ 压缩块解压失败: {:?}", e))?;
                    // 压缩炸弹防御：解压输出不得超过上限
                    if decompressed.len() as u64 > MAX_DECOMPRESSED_SIZE {
                        return Err(format!("XZ 解压输出过大（{} 字节），拒绝处理", decompressed.len()));
                    }
                    decompressed
                }
                // SOURCE_COPY / SOURCE_BSDIFF / REPLACE_BZ / PUFFDIFF / BROTLI_BSDIFF 等
                // 均为增量 OTA 操作，需要源分区数据，全量提取无法处理
                _ => return Err("增量 OTA 不支持，请使用全量包".to_string()),
            };

            let mut data_cursor = Cursor::new(decompressed_data);
            for extent in &op.dst_extents {
                ensure_not_cancelled(cancel)?;
                let write_offset = extent.start_block.checked_mul(BLOCK_SIZE)
                    .ok_or_else(|| "写入偏移溢出".to_string())?;
                let write_len = checked_alloc_len(
                    extent.num_blocks.checked_mul(BLOCK_SIZE)
                        .ok_or_else(|| "写入长度溢出".to_string())?,
                    MAX_WRITE_CHUNK, "写入块",
                ).map_err(|e| e.to_string())?;

                let mut block_buf = vec![0u8; write_len];
                let read_len = data_cursor.read(&mut block_buf).map_err(|e| e.to_string())?;

                out_file.seek(SeekFrom::Start(write_offset)).map_err(|e| e.to_string())?;
                out_file.write_all(&block_buf[..read_len]).map_err(|e| e.to_string())?;
                total_written += read_len as u64;
            }
            let processed = total_written.min(total_size);
            on_progress(
                percent_of(processed),
                &format!(
                    "正在还原镜像块 {} / {}（已写入 {} / {}）...",
                    i + 1,
                    total_ops,
                    format_extract_mb(processed),
                    format_extract_mb(total_size)
                ),
                Some(processed),
                Some(total_size),
            );
        }

        out_file.flush().map_err(|e| e.to_string())?;

        // 禁止产出假文件：必须实际写出非空数据
        if total_written == 0 {
            return Err("提取过程未写入任何数据，拒绝生成空文件".to_string());
        }

        let actual_size = out_file.metadata().map_err(|e| e.to_string())?.len();
        if actual_size == 0 {
            return Err("输出文件为空，拒绝生成空文件".to_string());
        }

        // 按 partition.size 校验输出文件大小（允许不超过 block_size 的舍入差异）
        let diff = if actual_size > part.size {
            actual_size - part.size
        } else {
            part.size - actual_size
        };
        if diff > BLOCK_SIZE {
            return Err(format!(
                "输出文件大小 {} 字节与分区声明大小 {} 字节不符，提取结果可能不完整",
                actual_size, part.size
            ));
        }

        on_progress(100, "分区镜像还原完成", Some(part.size), Some(part.size));
        Ok(())
    })();

    // 任何失败都删除已创建的半成品文件，避免留下假文件
    if result.is_err() {
        let _ = std::fs::remove_file(output_path);
    }
    result
}

fn open_local_payload_reader(
    rom_path: &str,
    part_name: Option<&str>,
) -> Result<(SubReader<std::fs::File>, u64), String> {
    let file = std::fs::File::open(rom_path).map_err(|e| format!("无法打开本地文件: {}", e))?;
    let path_buf = Path::new(rom_path);

    if path_buf.extension().and_then(|s| s.to_str()) == Some("zip") {
        let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("无法解压ZIP文件目录: {}", e))?;

        // 优先查找 payload.bin：按文件名匹配以兼容其位于子目录的情况；
        // 使用未压缩大小 size() 作为可读数据范围（OTA 包内 payload.bin 为 stored 存储）
        let payload = (0..archive.len()).find_map(|i| {
            let entry = archive.by_index(i).ok()?;
            let basename = entry.name().rsplit('/').next().unwrap_or(entry.name());
            if basename.ends_with("payload.bin") {
                Some((entry.data_start(), entry.size()))
            } else {
                None
            }
        });

        let (data_start, size) = if let Some(p) = payload {
            p
        } else {
            // 没有 payload.bin：尝试直接在 images/<name>.img 中找对应分区镜像
            let name = part_name.ok_or_else(|| {
                "在固件 ZIP 包内未找到 payload.bin，且未指定要提取的分区名".to_string()
            })?;
            let img_name = format!("{}.img", name);
            (0..archive.len())
                .find_map(|i| {
                    let entry = archive.by_index(i).ok()?;
                    let basename = entry.name().rsplit('/').next().unwrap_or(entry.name());
                    if basename == img_name.as_str() {
                        Some((entry.data_start(), entry.size()))
                    } else {
                        None
                    }
                })
                .ok_or_else(|| format!(
                    "在固件 ZIP 包内未找到 payload.bin，也未找到分区 {} 的镜像文件 {}",
                    name, img_name
                ))?
        };

        let file_reopened = std::fs::File::open(rom_path).map_err(|e| e.to_string())?;
        let sub = SubReader::new(file_reopened, data_start, size).map_err(|e| e.to_string())?;
        Ok((sub, size))
    } else {
        let file_len = file.metadata().map(|m| m.len()).unwrap_or(0);
        let sub = SubReader::new(file, 0, file_len).map_err(|e| e.to_string())?;
        Ok((sub, file_len))
    }
}

// --- fastboot 风格 zip（无 payload.bin，直接含 images/<part>.img）分流 ---
/// 返回值语义：
/// - Ok(false)：不是需要分流的场景（非 zip，或 zip 内含 payload.bin），继续走 payload 解析链路；
/// - Ok(true)：已按分区镜像解压并通过校验，调用方直接返回结果；
/// - Err：明确错误（找不到条目 / 解压失败 / 产物校验失败），半成品文件会被删除。
fn try_extract_fastboot_image(
    rom_path: &str,
    part_name: &str,
    output_path: &Path,
) -> Result<bool, String> {
    if Path::new(rom_path).extension().and_then(|s| s.to_str()) != Some("zip") {
        return Ok(false);
    }

    let file = std::fs::File::open(rom_path).map_err(|e| format!("无法打开本地文件: {}", e))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("无法解压ZIP文件目录: {}", e))?;

    let img_name = format!("{}.img", part_name);
    let mut has_payload = false;
    let mut img_index = None;
    for i in 0..archive.len() {
        if let Ok(entry) = archive.by_index(i) {
            let basename = entry.name().rsplit('/').next().unwrap_or(entry.name());
            if basename.ends_with("payload.bin") {
                has_payload = true;
                break;
            }
            if basename == img_name.as_str() {
                img_index = Some(i);
            }
        }
    }

    // 存在 payload.bin 时一律走原有 payload 解析链路
    if has_payload {
        return Ok(false);
    }

    let idx = img_index.ok_or_else(|| {
        format!("本地固件包内既没有 payload.bin，也没有 {}", img_name)
    })?;

    // 解压 + 校验包在闭包里，任何失败统一删除半成品文件
    let result = (|| -> Result<(), String> {
        let mut entry = archive.by_index(idx)
            .map_err(|e| format!("读取分区镜像条目失败: {}", e))?;
        let mut out_file = std::fs::File::create(output_path)
            .map_err(|e| format!("创建输出文件失败: {}", e))?;
        // std::io::copy 内部按 8KB 缓冲逐块读写，不会把整包读进内存
        std::io::copy(&mut entry, &mut out_file)
            .map_err(|e| format!("解压分区镜像失败: {}", e))?;
        out_file.flush().map_err(|e| e.to_string())?;
        drop(out_file);

        let size = std::fs::metadata(output_path).map_err(|e| e.to_string())?.len();
        if size <= 1024 {
            return Err(format!("分区镜像 {} 解压后仅 {} 字节，疑似无效", img_name, size));
        }

        let mut head_file = std::fs::File::open(output_path).map_err(|e| e.to_string())?;
        let mut head = [0u8; 8];
        head_file.read_exact(&mut head).map_err(|e| format!("读取镜像头失败: {}", e))?;
        let is_android = head == *b"ANDROID!";
        let is_sparse = u32::from_le_bytes([head[0], head[1], head[2], head[3]]) == 0xed26ff3a;
        if !is_android && !is_sparse {
            return Err(format!(
                "分区镜像 {} 头部魔数不匹配（既不是 ANDROID! 也不是 sparse 镜像），拒绝输出",
                img_name
            ));
        }
        Ok(())
    })();

    if result.is_err() {
        let _ = std::fs::remove_file(output_path);
    }
    result?;
    Ok(true)
}


// --- 在线按需提取分区镜像（不下载完整固件包） ---
//
// 支持格式（按文件头魔数自动识别，不依赖扩展名）：
// - gzip/tar(.tgz/.tar.gz)：小米官方线刷包，顺序流式解压 tar，找到目标分区镜像即停止，
//   只下载到目标镜像为止的前缀数据；
// - zip：Recovery/OTA 卡刷包（内含 payload.bin，按 Range 分片只读取目标分区的压缩块）
//   或 fastboot 线刷 zip（直接解压 images/<part>.img）；
// - payload.bin：按 Range 读取清单与目标分区的压缩块；
// - 单分区镜像（ANDROID! / sparse）：直接流式下载。

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OnlineImageExtractResult {
    pub image_path: String,
    pub partition: String,
    pub format: String,
    pub downloaded_bytes: u64,
    pub size: u64,
    pub note: String,
}

fn counting_range_reader(
    url: &str,
    cancel: Option<Arc<AtomicBool>>,
) -> Result<(HttpRangeReader, Arc<AtomicU64>), String> {
    let bytes = Arc::new(AtomicU64::new(0));
    let reader = HttpRangeReader::new_counting(url, cancel, bytes.clone())?;
    Ok((reader, bytes))
}

fn tar_cstr(bytes: &[u8]) -> String {
    let end = bytes.iter().position(|&b| b == 0).unwrap_or(bytes.len());
    String::from_utf8_lossy(&bytes[..end]).trim().to_string()
}

fn parse_tar_size(field: &[u8]) -> Result<u64, String> {
    if field.is_empty() {
        return Ok(0);
    }
    // GNU base-256（最高位为 1）
    if field[0] & 0x80 != 0 {
        let mut value: u64 = 0;
        for &b in &field[1..] {
            value = value
                .checked_mul(256)
                .and_then(|v| v.checked_add(b as u64))
                .ok_or_else(|| "tar 条目大小溢出".to_string())?;
        }
        return Ok(value);
    }
    let raw = String::from_utf8_lossy(field);
    let text = raw.trim_matches(|c: char| c == '\0' || c == ' ');
    if text.is_empty() {
        return Ok(0);
    }
    u64::from_str_radix(text, 8).map_err(|_| format!("无法解析 tar 条目大小: {}", text))
}

fn tar_padding(size: u64) -> u64 {
    (512 - (size % 512)) % 512
}

fn skip_tar_bytes<R: Read>(
    reader: &mut R,
    mut n: u64,
    cancel: Option<&Arc<AtomicBool>>,
) -> Result<(), String> {
    let mut buf = [0u8; 65536];
    while n > 0 {
        ensure_not_cancelled(cancel)?;
        let want = n.min(buf.len() as u64) as usize;
        let got = reader
            .read(&mut buf[..want])
            .map_err(|e| format!("读取 tar 数据失败: {e}"))?;
        if got == 0 {
            return Err("tar 数据意外结束".to_string());
        }
        n -= got as u64;
    }
    Ok(())
}

fn read_tar_header<R: Read>(reader: &mut R) -> Result<Option<[u8; 512]>, String> {
    let mut header = [0u8; 512];
    let mut filled = 0usize;
    while filled < header.len() {
        match reader.read(&mut header[filled..]) {
            Ok(0) => {
                if filled == 0 {
                    return Ok(None);
                }
                return Err("tar 头部被截断".to_string());
            }
            Ok(n) => filled += n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(format!("读取 tar 头部失败: {e}")),
        }
    }
    if header.iter().all(|&b| b == 0) {
        return Ok(None);
    }
    Ok(Some(header))
}

#[allow(dead_code)]
pub enum TarExtractEvent<'a> {
    Entry { name: &'a str },
    TargetFound { size: u64 },
    Written { written: u64, total: u64 },
}

/// 从 tar 流中按文件名提取 `images/<part>.img`，找到目标并写完即返回，不再读取后续条目。
#[cfg(test)]
fn extract_image_from_tar_stream<R: Read>(
    reader: R,
    part_name: &str,
    output_path: &Path,
    mut on_entry: impl FnMut(&str),
) -> Result<u64, String> {
    extract_image_from_tar_stream_detailed(reader, part_name, output_path, None, |event| {
        if let TarExtractEvent::Entry { name } = event {
            on_entry(name);
        }
    })
}

fn extract_image_from_tar_stream_detailed<R: Read>(
    mut reader: R,
    part_name: &str,
    output_path: &Path,
    cancel: Option<&Arc<AtomicBool>>,
    mut on_event: impl FnMut(TarExtractEvent<'_>),
) -> Result<u64, String> {
    let target = format!("{}.img", part_name);
    let mut pending_long_name: Option<String> = None;
    loop {
        ensure_not_cancelled(cancel)?;
        let Some(header) = read_tar_header(&mut reader)? else {
            break;
        };
        let name = tar_cstr(&header[0..100]);
        let prefix = tar_cstr(&header[345..500]);
        let size = parse_tar_size(&header[124..136])?;
        let typeflag = header[156];
        match typeflag {
            b'L' => {
                // GNU longname：数据区记录下一个条目的完整路径
                if size > 16384 {
                    return Err("tar 长文件名条目异常".to_string());
                }
                let mut data = vec![0u8; size as usize];
                reader
                    .read_exact(&mut data)
                    .map_err(|e| format!("读取 tar 长文件名失败: {e}"))?;
                skip_tar_bytes(&mut reader, tar_padding(size), cancel)?;
                pending_long_name = Some(tar_cstr(&data));
                continue;
            }
            b'K' | b'x' | b'g' => {
                // 长链接名 / PAX 扩展头：跳过内容，不影响常规镜像条目解析
                skip_tar_bytes(&mut reader, size + tar_padding(size), cancel)?;
                continue;
            }
            b'1' | b'2' | b'3' | b'4' | b'5' | b'6' => {
                // 链接或目录条目
                skip_tar_bytes(&mut reader, size + tar_padding(size), cancel)?;
                pending_long_name = None;
                continue;
            }
            _ => {}
        }

        let full_name = if let Some(long) = pending_long_name.take() {
            long
        } else if !prefix.is_empty() && !name.starts_with('/') {
            format!("{}/{}", prefix, name)
        } else {
            name
        };
        let base = full_name
            .rsplit('/')
            .next()
            .unwrap_or(full_name.as_str())
            .to_string();
        let is_regular = typeflag == 0 || typeflag == b'0' || typeflag == b'7';
        if is_regular {
            on_event(TarExtractEvent::Entry {
                name: base.as_str(),
            });
        }
        if is_regular && base == target {
            on_event(TarExtractEvent::TargetFound { size });
            let mut out = std::fs::File::create(output_path)
                .map_err(|e| format!("创建输出文件失败: {e}"))?;
            let mut remaining = size;
            let mut written: u64 = 0;
            let mut buf = vec![0u8; 262144];
            while remaining > 0 {
                ensure_not_cancelled(cancel)?;
                let want = remaining.min(buf.len() as u64) as usize;
                let got = reader
                    .read(&mut buf[..want])
                    .map_err(|e| format!("读取 tar 内 {} 失败: {e}", target))?;
                if got == 0 {
                    return Err(format!("tar 内 {} 数据被截断", target));
                }
                out.write_all(&buf[..got])
                    .map_err(|e| format!("写入镜像文件失败: {e}"))?;
                remaining -= got as u64;
                written += got as u64;
                on_event(TarExtractEvent::Written {
                    written,
                    total: size,
                });
            }
            out.flush()
                .map_err(|e| format!("刷新镜像文件失败: {e}"))?;
            return Ok(size);
        }
        skip_tar_bytes(&mut reader, size + tar_padding(size), cancel)?;
    }
    Err(format!(
        "固件包内未找到 {}（该包可能不含此分区镜像，或分区名有误）",
        target
    ))
}

fn validate_extracted_image(output_path: &Path, part_name: &str) -> Result<u64, String> {
    let meta = std::fs::metadata(output_path).map_err(|e| format!("读取提取结果失败: {e}"))?;
    let size = meta.len();
    if size <= 1024 {
        return Err(format!(
            "提取结果仅 {} 字节，疑似无效镜像，已拒绝输出",
            size
        ));
    }
    let mut file = std::fs::File::open(output_path).map_err(|e| format!("打开提取结果失败: {e}"))?;
    let mut head = [0u8; 8];
    let mut filled = 0usize;
    while filled < head.len() {
        let n = file
            .read(&mut head[filled..])
            .map_err(|e| format!("读取镜像头失败: {e}"))?;
        if n == 0 {
            break;
        }
        filled += n;
    }
    let is_android = filled >= 8 && &head == b"ANDROID!";
    let is_sparse =
        filled >= 4 && u32::from_le_bytes([head[0], head[1], head[2], head[3]]) == 0xed26ff3a;
    let is_vendor_boot = filled >= 8 && &head == b"VNDRBOOT";
    if matches!(
        part_name,
        "boot" | "init_boot" | "recovery" | "vendor_boot"
    ) && !(is_android || is_sparse || (part_name == "vendor_boot" && is_vendor_boot))
    {
        return Err(format!(
            "提取到的 {}.img 头部魔数不匹配（既不是 ANDROID! 也不是 sparse），拒绝输出",
            part_name
        ));
    }
    Ok(size)
}

fn is_image_magic(magic: &[u8; 8]) -> bool {
    if &magic[0..8] == b"ANDROID!" || &magic[0..8] == b"VNDRBOOT" {
        return true;
    }
    u32::from_le_bytes([magic[0], magic[1], magic[2], magic[3]]) == 0xed26ff3a
}

fn copy_reader_to_image<F: FnMut(u64)>(
    mut reader: impl Read,
    output_path: &Path,
    cancel: Option<&Arc<AtomicBool>>,
    mut on_bytes: F,
) -> Result<u64, String> {
    let mut out =
        std::fs::File::create(output_path).map_err(|e| format!("创建输出文件失败: {e}"))?;
    let mut buf = vec![0u8; 1024 * 1024];
    let mut written: u64 = 0;
    loop {
        ensure_not_cancelled(cancel)?;
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("读取镜像数据失败: {e}"))?;
        if n == 0 {
            break;
        }
        out.write_all(&buf[..n])
            .map_err(|e| format!("写入镜像文件失败: {e}"))?;
        written += n as u64;
        on_bytes(written);
    }
    out.flush()
        .map_err(|e| format!("刷新镜像文件失败: {e}"))?;
    Ok(written)
}

// --- 在线 ZIP 目录快速解析 ---
// 仅用 1 次尾部 Range 读取 + 中央目录即可定位目标条目，
// 避免 zip crate 的 by_index 对每个条目分别请求本地文件头（N 个 Range 往返）。
const ZIP_EOCD_SIGNATURE: u32 = 0x0605_4b50;
const ZIP_CENTRAL_SIGNATURE: u32 = 0x0201_4b50;
const ZIP_LOCAL_SIGNATURE: u32 = 0x0403_4b50;
const ZIP64_EOCD_SIGNATURE: u32 = 0x0606_4b50;
const ZIP64_LOCATOR_SIGNATURE: u32 = 0x0706_4b50;
const ZIP_TAIL_SCAN_BYTES: u64 = 128 * 1024;
const MAX_ZIP_CENTRAL_DIRECTORY: u64 = 64 * 1024 * 1024;

#[derive(Debug, Clone)]
struct OnlineZipEntry {
    name: String,
    encrypted: bool,
    compression_method: u16,
    crc32: u32,
    compressed_size: u64,
    uncompressed_size: u64,
    local_header_offset: u64,
}

impl OnlineZipEntry {
    fn base_name(&self) -> &str {
        self.name.rsplit('/').next().unwrap_or(self.name.as_str())
    }
}

fn zip_u16(buf: &[u8], offset: usize) -> Option<u16> {
    buf.get(offset..offset + 2)
        .map(|b| u16::from_le_bytes([b[0], b[1]]))
}

fn zip_u32(buf: &[u8], offset: usize) -> Option<u32> {
    buf.get(offset..offset + 4)
        .map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
}

fn zip_u64(buf: &[u8], offset: usize) -> Option<u64> {
    buf.get(offset..offset + 8).map(|b| {
        u64::from_le_bytes([b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]])
    })
}

fn parse_online_zip_directory<R: Read + Seek>(
    reader: &mut R,
    source_size: u64,
    cancel: Option<&Arc<AtomicBool>>,
) -> Result<Vec<OnlineZipEntry>, String> {
    ensure_not_cancelled(cancel)?;
    if source_size < 22 {
        return Err("ZIP 固件包过小，无法解析目录".to_string());
    }

    let tail_len = source_size.min(ZIP_TAIL_SCAN_BYTES) as usize;
    let tail_start = source_size - tail_len as u64;
    let mut tail = vec![0u8; tail_len];
    reader
        .seek(SeekFrom::Start(tail_start))
        .map_err(|e| format!("定位 ZIP 尾部目录失败: {e}"))?;
    reader
        .read_exact(&mut tail)
        .map_err(|e| format!("读取 ZIP 尾部目录失败: {e}"))?;

    // 在尾部窗口中倒序定位 EOCD（兼容带注释的 ZIP，只处理内存数据，不产生网络请求）
    let search_floor = tail.len().saturating_sub(22 + 65_535);
    let mut cursor = tail.len() - 22;
    let mut eocd_pos: Option<usize> = None;
    loop {
        if zip_u32(&tail, cursor) == Some(ZIP_EOCD_SIGNATURE) {
            let comment_len = zip_u16(&tail, cursor + 20).unwrap_or(0) as usize;
            if cursor + 22 + comment_len <= tail.len() {
                eocd_pos = Some(cursor);
                break;
            }
        }
        if cursor == search_floor {
            break;
        }
        cursor -= 1;
    }
    let eocd_pos = eocd_pos.ok_or_else(|| {
        "ZIP 固件包缺少中央目录结束标记（可能不是标准 ZIP 或服务器返回数据不完整）"
            .to_string()
    })?;

    let eocd_abs = tail_start + eocd_pos as u64;
    let disk_number = zip_u16(&tail, eocd_pos + 4).unwrap_or(0);
    let cd_disk = zip_u16(&tail, eocd_pos + 6).unwrap_or(0);
    let mut total_entries = zip_u16(&tail, eocd_pos + 10).unwrap_or(0) as u64;
    let mut cd_size = zip_u32(&tail, eocd_pos + 12).unwrap_or(0) as u64;
    let mut cd_offset = zip_u32(&tail, eocd_pos + 16).unwrap_or(0) as u64;

    let needs_zip64 = total_entries == 0xFFFF
        || cd_size == 0xFFFF_FFFF
        || cd_offset == 0xFFFF_FFFF;

    let mut cd_end_abs = eocd_abs;
    if needs_zip64 {
        // ZIP64：EOCD 前 20 字节为 ZIP64 EOCD Locator，再按偏移读取 ZIP64 EOCD 记录
        let locator_pos = if eocd_pos >= 20 {
            let start = eocd_pos.saturating_sub(64);
            let end = eocd_pos - 20;
            (start..=end)
                .rev()
                .find(|&pos| zip_u32(&tail, pos) == Some(ZIP64_LOCATOR_SIGNATURE))
        } else {
            None
        }
        .ok_or_else(|| "ZIP64 固件包缺少 EOCD 定位记录".to_string())?;
        let zip64_eocd_offset = zip_u64(&tail, locator_pos + 8)
            .ok_or_else(|| "ZIP64 定位记录数据不完整".to_string())?;
        if zip64_eocd_offset
            .checked_add(56)
            .map(|end| end > source_size)
            .unwrap_or(true)
        {
            return Err("ZIP64 目录偏移超出固件包大小".to_string());
        }
        let mut zip64 = [0u8; 56];
        if zip64_eocd_offset >= tail_start && zip64_eocd_offset + 56 <= source_size {
            let rel = (zip64_eocd_offset - tail_start) as usize;
            zip64.copy_from_slice(&tail[rel..rel + 56]);
        } else {
            reader
                .seek(SeekFrom::Start(zip64_eocd_offset))
                .map_err(|e| format!("定位 ZIP64 目录记录失败: {e}"))?;
            reader
                .read_exact(&mut zip64)
                .map_err(|e| format!("读取 ZIP64 目录记录失败: {e}"))?;
        }
        if zip_u32(&zip64, 0) != Some(ZIP64_EOCD_SIGNATURE) {
            return Err("ZIP64 目录记录签名异常".to_string());
        }
        total_entries = zip_u64(&zip64, 32)
            .ok_or_else(|| "ZIP64 目录条目数缺失".to_string())?;
        cd_size = zip_u64(&zip64, 40)
            .ok_or_else(|| "ZIP64 中央目录大小缺失".to_string())?;
        cd_offset = zip_u64(&zip64, 48)
            .ok_or_else(|| "ZIP64 中央目录偏移缺失".to_string())?;
        cd_end_abs = zip64_eocd_offset;
    } else if disk_number != 0 || cd_disk != 0 {
        return Err("不支持分卷 ZIP 固件包".to_string());
    }

    if cd_size == 0 || cd_size > MAX_ZIP_CENTRAL_DIRECTORY {
        return Err(format!("ZIP 中央目录大小异常（{} 字节）", cd_size));
    }
    let archive_offset = cd_end_abs
        .checked_sub(
            cd_size
                .checked_add(cd_offset)
                .ok_or_else(|| "ZIP 中央目录偏移溢出".to_string())?,
        )
        .ok_or_else(|| "ZIP 中央目录偏移与目录结束位置不一致".to_string())?;
    let cd_start_abs = cd_offset
        .checked_add(archive_offset)
        .ok_or_else(|| "ZIP 中央目录起始偏移溢出".to_string())?;
    if cd_start_abs
        .checked_add(cd_size)
        .map(|end| end > source_size)
        .unwrap_or(true)
    {
        return Err("ZIP 中央目录超出固件包大小".to_string());
    }

    // 中央目录通常与 EOCD 一起位于尾部 128KB 缓存窗口内，命中缓存时不再发起网络请求
    let owned_cd: Vec<u8>;
    let cd_data: &[u8] = if cd_start_abs >= tail_start && cd_end_abs <= source_size {
        let rel_start = (cd_start_abs - tail_start) as usize;
        let rel_end = (cd_end_abs - tail_start) as usize;
        &tail[rel_start..rel_end]
    } else {
        let alloc = usize::try_from(cd_size)
            .map_err(|_| "ZIP 中央目录大小超出平台寻址范围".to_string())?;
        let mut buf = vec![0u8; alloc];
        reader
            .seek(SeekFrom::Start(cd_start_abs))
            .map_err(|e| format!("定位 ZIP 中央目录失败: {e}"))?;
        reader
            .read_exact(&mut buf)
            .map_err(|e| format!("读取 ZIP 中央目录失败: {e}"))?;
        owned_cd = buf;
        &owned_cd
    };

    let mut entries = Vec::with_capacity((total_entries as usize).min(4096));
    let mut pos = 0usize;
    for idx in 0..total_entries {
        if idx % 64 == 0 {
            ensure_not_cancelled(cancel)?;
        }
        if pos + 46 > cd_data.len() {
            return Err("ZIP 中央目录数据不完整".to_string());
        }
        if zip_u32(cd_data, pos) != Some(ZIP_CENTRAL_SIGNATURE) {
            return Err(format!("ZIP 中央目录条目签名异常（第 {} 项）", idx));
        }
        let flags = zip_u16(cd_data, pos + 8).unwrap_or(0);
        let compression_method = zip_u16(cd_data, pos + 10).unwrap_or(0);
        let crc32 = zip_u32(cd_data, pos + 16).unwrap_or(0);
        let mut compressed_size = zip_u32(cd_data, pos + 20).unwrap_or(0) as u64;
        let mut uncompressed_size = zip_u32(cd_data, pos + 24).unwrap_or(0) as u64;
        let name_len = zip_u16(cd_data, pos + 28).unwrap_or(0) as usize;
        let extra_len = zip_u16(cd_data, pos + 30).unwrap_or(0) as usize;
        let comment_len = zip_u16(cd_data, pos + 32).unwrap_or(0) as usize;
        let mut local_header_offset = zip_u32(cd_data, pos + 42).unwrap_or(0) as u64;

        let name_start = pos + 46;
        let extra_start = name_start
            .checked_add(name_len)
            .ok_or_else(|| "ZIP 中央目录文件名长度溢出".to_string())?;
        let next = extra_start
            .checked_add(extra_len)
            .and_then(|v| v.checked_add(comment_len))
            .ok_or_else(|| "ZIP 中央目录条目长度溢出".to_string())?;
        if next > cd_data.len() {
            return Err("ZIP 中央目录条目数据越界".to_string());
        }

        if uncompressed_size == 0xFFFF_FFFF
            || compressed_size == 0xFFFF_FFFF
            || local_header_offset == 0xFFFF_FFFF
        {
            let extra = &cd_data[extra_start..extra_start + extra_len];
            let mut ep = 0usize;
            let mut resolved = false;
            while ep + 4 <= extra.len() {
                let id = zip_u16(extra, ep).unwrap_or(0);
                let size = zip_u16(extra, ep + 2).unwrap_or(0) as usize;
                let data_start = ep + 4;
                let data_end = data_start
                    .checked_add(size)
                    .ok_or_else(|| "ZIP 扩展字段长度溢出".to_string())?;
                if data_end > extra.len() {
                    break;
                }
                if id == 0x0001 {
                    let mut dp = data_start;
                    if uncompressed_size == 0xFFFF_FFFF {
                        uncompressed_size = zip_u64(extra, dp)
                            .ok_or_else(|| "ZIP64 条目缺少未压缩大小".to_string())?;
                        dp += 8;
                    }
                    if compressed_size == 0xFFFF_FFFF {
                        compressed_size = zip_u64(extra, dp)
                            .ok_or_else(|| "ZIP64 条目缺少压缩大小".to_string())?;
                        dp += 8;
                    }
                    if local_header_offset == 0xFFFF_FFFF {
                        local_header_offset = zip_u64(extra, dp)
                            .ok_or_else(|| "ZIP64 条目缺少本地头偏移".to_string())?;
                        dp += 8;
                    }
                    if dp > data_end {
                        return Err("ZIP64 条目扩展字段长度不足".to_string());
                    }
                    resolved = true;
                    break;
                }
                ep = data_end;
            }
            if !resolved {
                return Err("ZIP64 条目缺少扩展尺寸字段".to_string());
            }
        }

        let name = String::from_utf8_lossy(&cd_data[name_start..extra_start]).into_owned();
        entries.push(OnlineZipEntry {
            name,
            encrypted: flags & 0x1 != 0,
            compression_method,
            crc32,
            compressed_size,
            uncompressed_size,
            local_header_offset,
        });
        pos = next;
    }
    Ok(entries)
}

fn zip_local_data_start<R: Read + Seek>(
    reader: &mut R,
    entry: &OnlineZipEntry,
) -> Result<u64, String> {
    reader
        .seek(SeekFrom::Start(entry.local_header_offset))
        .map_err(|e| format!("定位 ZIP 条目 {} 失败: {e}", entry.name))?;
    let mut header = [0u8; 30];
    reader
        .read_exact(&mut header)
        .map_err(|e| format!("读取 ZIP 条目 {} 本地头失败: {e}", entry.name))?;
    if zip_u32(&header, 0) != Some(ZIP_LOCAL_SIGNATURE) {
        return Err(format!("ZIP 条目 {} 本地文件头签名异常", entry.name));
    }
    let name_len = zip_u16(&header, 26).unwrap_or(0) as u64;
    let extra_len = zip_u16(&header, 28).unwrap_or(0) as u64;
    entry
        .local_header_offset
        .checked_add(30)
        .and_then(|v| v.checked_add(name_len))
        .and_then(|v| v.checked_add(extra_len))
        .ok_or_else(|| "ZIP 条目数据偏移溢出".to_string())
}

fn validate_zip_entry_range(
    entry: &OnlineZipEntry,
    data_start: u64,
    source_size: u64,
) -> Result<(), String> {
    if entry.compressed_size == 0 {
        return Err(format!("ZIP 条目 {} 数据大小为 0", entry.name));
    }
    let end = data_start
        .checked_add(entry.compressed_size)
        .ok_or_else(|| "ZIP 条目数据范围溢出".to_string())?;
    if end > source_size {
        return Err(format!(
            "ZIP 条目 {} 数据范围超出固件包大小",
            entry.name
        ));
    }
    Ok(())
}

struct Crc32CheckReader<R> {
    inner: R,
    crc: Arc<Mutex<flate2::Crc>>,
}

impl<R: Read> Read for Crc32CheckReader<R> {
    fn read(&mut self, buf: &mut [u8]) -> IoResult<usize> {
        let n = self.inner.read(buf)?;
        if n > 0 {
            if let Ok(mut crc) = self.crc.lock() {
                crc.update(&buf[..n]);
            }
        }
        Ok(n)
    }
}

/// 同步执行在线按需提取（兼容旧调用方：MCP 与测试）：只读取定位并还原目标镜像所需的数据。
pub fn extract_online_image_sync<F: Fn(u32, &str)>(
    url: &str,
    part_name: &str,
    out_dir: &str,
    on_progress: F,
) -> Result<OnlineImageExtractResult, String> {
    extract_online_image_streaming(url, part_name, out_dir, None, |event| {
        on_progress(event.progress, &event.status);
    })
}

/// 同步执行在线按需提取，输出更细的阶段/字节进度，并支持取消标志（强制退出）。
pub fn extract_online_image_streaming<F: FnMut(ExtractEvent)>(
    url: &str,
    part_name: &str,
    out_dir: &str,
    cancel: Option<Arc<AtomicBool>>,
    mut on_event: F,
) -> Result<OnlineImageExtractResult, String> {
    let url = url.trim();
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("ROM 下载直链需以 http:// 或 https:// 开头".to_string());
    }
    let part = part_name.trim();
    if part.is_empty()
        || part.len() > 32
        || !part
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(format!("分区名不合法: {}", part_name));
    }

    let dir = Path::new(out_dir);
    std::fs::create_dir_all(dir)
        .map_err(|e| format!("创建输出目录失败 ({}): {e}", dir.display()))?;
    let uuid = uuid::Uuid::new_v4().to_string();
    let short = uuid.split('-').next().unwrap_or("img");
    let output_path = dir.join(format!("online_{}_{}.img", part, short));
    let target_name = format!("{}.img", part);
    let cancel_ref = cancel.as_ref();

    push_extract_event(
        &mut on_event,
        2,
        "connect",
        "正在连接固件服务器并探测文件格式...".to_string(),
        0,
        None,
        None,
    );

    let result = (|| -> Result<OnlineImageExtractResult, String> {
        ensure_not_cancelled(cancel_ref)?;
        let (mut reader, downloaded) = counting_range_reader(url, cancel.clone())?;
        let source_size = reader.size();
        let mut magic = [0u8; 8];
        let mut filled = 0usize;
        while filled < magic.len() {
            ensure_not_cancelled(cancel_ref)?;
            let n = reader
                .read(&mut magic[filled..])
                .map_err(|e| format!("读取固件头部失败: {e}"))?;
            if n == 0 {
                break;
            }
            filled += n;
        }
        if filled < 4 {
            return Err("服务器返回内容为空或不足 4 字节".to_string());
        }
        reader
            .seek(SeekFrom::Start(0))
            .map_err(|e| format!("重置读取位置失败: {e}"))?;

        let format: String;
        let size: u64;

        if magic[0] == 0x1f && magic[1] == 0x8b {
            // gzip 压缩的 tar（小米线刷包 .tgz）：顺序流式读取，找到目标镜像即停止
            push_extract_event(
                &mut on_event,
                8,
                "scan",
                format!(
                    "已识别线刷包（.tgz，整包 {}），正在流式查找 {}（只拉取所需前缀，不会下载完整 ROM）...",
                    format_extract_mb(source_size),
                    target_name
                ),
                downloaded.load(Ordering::Relaxed),
                None,
                None,
            );
            let buffered = BufReader::with_capacity(4 * 1024 * 1024, reader);
            let gz = MultiGzDecoder::new(buffered);
            let mut scan_count: u64 = 0;
            let mut last_scan_at = Instant::now();
            let mut last_scan_bytes: u64 = 0;
            let mut last_extract_pct: i32 = -1;
            let mut last_extract_at = Instant::now();
            let extracted = extract_image_from_tar_stream_detailed(
                gz,
                part,
                &output_path,
                cancel_ref,
                |event| match event {
                    TarExtractEvent::Entry { name: _ } => {
                        scan_count += 1;
                        let dl = downloaded.load(Ordering::Relaxed);
                        if scan_count <= 2
                            || dl >= last_scan_bytes + 512 * 1024
                            || last_scan_at.elapsed() >= Duration::from_millis(150)
                        {
                            last_scan_bytes = dl;
                            last_scan_at = Instant::now();
                            push_extract_event(
                                &mut on_event,
                                10,
                                "scan",
                                format!(
                                    "正在流式扫描线刷包：已检查 {} 个条目，已拉取 {}，查找 {}...",
                                    scan_count,
                                    format_extract_mb(dl),
                                    target_name
                                ),
                                dl,
                                None,
                                None,
                            );
                        }
                    }
                    TarExtractEvent::TargetFound { size } => {
                        push_extract_event(
                            &mut on_event,
                            20,
                            "extract",
                            format!(
                                "已定位 {}（{}），开始流式提取...",
                                target_name,
                                format_extract_mb(size)
                            ),
                            downloaded.load(Ordering::Relaxed),
                            Some(0),
                            Some(size),
                        );
                        last_extract_pct = 20;
                        last_extract_at = Instant::now();
                    }
                    TarExtractEvent::Written { written, total } => {
                        let ratio = if total > 0 {
                            written as f64 / total as f64
                        } else {
                            0.0
                        };
                        let overall = (20.0 + ratio * 70.0).min(90.0) as u32;
                        let inner = (ratio * 100.0).min(100.0) as u32;
                        if overall as i32 != last_extract_pct
                            || written >= total
                            || last_extract_at.elapsed() >= Duration::from_millis(200)
                        {
                            last_extract_pct = overall as i32;
                            last_extract_at = Instant::now();
                            push_extract_event(
                                &mut on_event,
                                overall,
                                "extract",
                                format!(
                                    "正在提取 {}：{} / {}（{}%）...",
                                    target_name,
                                    format_extract_mb(written),
                                    format_extract_mb(total),
                                    inner
                                ),
                                downloaded.load(Ordering::Relaxed),
                                Some(written),
                                Some(total),
                            );
                        }
                    }
                },
            )?;
            let dl = downloaded.load(Ordering::Relaxed);
            push_extract_event(
                &mut on_event,
                93,
                "verify",
                format!("已提取 {}，正在校验镜像完整性...", target_name),
                dl,
                Some(extracted),
                Some(extracted),
            );
            size = validate_extracted_image(&output_path, part)?;
            format = "tgz_tar_stream".to_string();
        } else if magic[0] == b'P'
            && magic[1] == b'K'
            && (magic[2] == 3 || magic[2] == 5 || magic[2] == 7)
        {
            // ZIP：卡刷包（含 payload.bin）或线刷 zip（images/*.img）
            // 直接读取尾部中央目录定位目标条目，避免按条目逐个发起 HTTP Range 请求
            push_extract_event(
                &mut on_event,
                8,
                "scan",
                format!(
                    "已识别 ZIP 固件包（整包 {}），正在读取压缩包目录...",
                    format_extract_mb(source_size)
                ),
                downloaded.load(Ordering::Relaxed),
                None,
                None,
            );
            let entries = parse_online_zip_directory(&mut reader, source_size, cancel_ref)?;
            let dir_entries = entries.len();
            let mut payload_entry: Option<OnlineZipEntry> = None;
            let mut target_entry: Option<OnlineZipEntry> = None;
            for entry in entries {
                let is_payload = entry.base_name() == "payload.bin";
                let is_target = !is_payload && entry.base_name() == target_name;
                if is_payload {
                    if payload_entry.is_none() {
                        payload_entry = Some(entry);
                    }
                } else if is_target && target_entry.is_none() {
                    target_entry = Some(entry);
                }
            }

            if let Some(payload) = payload_entry {
                let payload_size = if payload.uncompressed_size > 0 {
                    payload.uncompressed_size
                } else {
                    payload.compressed_size
                };
                ensure_not_cancelled(cancel_ref)?;
                push_extract_event(
                    &mut on_event,
                    12,
                    "scan",
                    format!(
                        "目录解析完成（{} 个条目）：找到 payload.bin（{}），正在读取分区清单...",
                        dir_entries,
                        format_extract_mb(payload_size)
                    ),
                    downloaded.load(Ordering::Relaxed),
                    None,
                    None,
                );
                if payload.encrypted {
                    return Err("ZIP 内 payload.bin 已加密，暂不支持在线提取".to_string());
                }
                if payload.compression_method != 0 {
                    return Err(format!(
                        "ZIP 内 payload.bin 使用了压缩方式 {}，仅支持 stored 存储的 OTA 包在线提取",
                        payload.compression_method
                    ));
                }
                let data_start = zip_local_data_start(&mut reader, &payload)?;
                validate_zip_entry_range(&payload, data_start, source_size)?;
                // 复用已建立的长连接与缓存，自 payload.bin 数据区按需读取目标分区
                let sub = SubReader::new(&mut reader, data_start, payload.compressed_size)
                    .map_err(|e| format!("定位 payload.bin 数据区失败: {e}"))?;
                let mut last_processed: Option<u64> = None;
                let mut last_total: Option<u64> = None;
                extract_partition_from_payload_reader(
                    sub,
                    part,
                    &output_path,
                    cancel_ref,
                    |prog, status, processed, total| {
                        last_processed = processed;
                        last_total = total;
                        let mapped = (12 + (prog * 80) / 100).min(92);
                        push_extract_event(
                            &mut on_event,
                            mapped,
                            "extract",
                            status.to_string(),
                            downloaded.load(Ordering::Relaxed),
                            processed,
                            total,
                        );
                    },
                )?;
                let dl = downloaded.load(Ordering::Relaxed);
                push_extract_event(
                    &mut on_event,
                    95,
                    "verify",
                    format!("正在校验 {} 镜像完整性...", target_name),
                    dl,
                    last_processed,
                    last_total,
                );
                size = validate_extracted_image(&output_path, part)?;
                return Ok(OnlineImageExtractResult {
                    image_path: output_path.to_string_lossy().into_owned(),
                    partition: part.to_string(),
                    format: "ota_zip_payload_range".to_string(),
                    downloaded_bytes: dl,
                    size,
                    note: format!(
                        "按 Range 分片仅读取 {} 分区相关数据（约 {:.1} MB），未下载完整 ROM 包",
                        part,
                        dl as f64 / 1_048_576.0
                    ),
                });
            }

            let entry = target_entry.ok_or_else(|| {
                format!(
                    "ZIP 固件包内既未找到 payload.bin，也未找到分区镜像 {}",
                    target_name
                )
            })?;
            if entry.encrypted {
                return Err(format!("ZIP 内 {} 已加密，暂不支持在线提取", target_name));
            }
            if entry.compression_method != 0 && entry.compression_method != 8 {
                return Err(format!(
                    "ZIP 内 {} 使用了不支持的压缩方式 {}（仅支持存储或 deflate）",
                    target_name, entry.compression_method
                ));
            }
            let image_size = if entry.uncompressed_size > 0 {
                entry.uncompressed_size
            } else {
                entry.compressed_size
            };
            let data_start = zip_local_data_start(&mut reader, &entry)?;
            validate_zip_entry_range(&entry, data_start, source_size)?;
            push_extract_event(
                &mut on_event,
                15,
                "extract",
                format!(
                    "正在从 ZIP 中提取 {}（{}）...",
                    target_name,
                    format_extract_mb(image_size)
                ),
                downloaded.load(Ordering::Relaxed),
                Some(0),
                Some(image_size),
            );
            let mut last_pct: i32 = -1;
            let mut last_emit = Instant::now();
            let crc_state = Arc::new(Mutex::new(flate2::Crc::new()));
            let written = match entry.compression_method {
                0 => {
                    reader
                        .seek(SeekFrom::Start(data_start))
                        .map_err(|e| format!("定位 {} 数据区失败: {e}", target_name))?;
                    let limited = Read::take(&mut reader, entry.compressed_size);
                    let checked = Crc32CheckReader {
                        inner: limited,
                        crc: crc_state.clone(),
                    };
                    copy_reader_to_image(checked, &output_path, cancel_ref, |written| {
                        let ratio = if image_size > 0 {
                            written as f64 / image_size as f64
                        } else {
                            0.0
                        };
                        let inner = (ratio * 100.0).min(100.0) as u32;
                        let overall = (15.0 + ratio * 77.0).min(92.0) as u32;
                        if overall as i32 != last_pct
                            || written >= image_size
                            || last_emit.elapsed() >= Duration::from_millis(200)
                        {
                            last_pct = overall as i32;
                            last_emit = Instant::now();
                            push_extract_event(
                                &mut on_event,
                                overall,
                                "extract",
                                format!(
                                    "正在提取 {}：{} / {}（{}%）...",
                                    target_name,
                                    format_extract_mb(written),
                                    format_extract_mb(image_size),
                                    inner
                                ),
                                downloaded.load(Ordering::Relaxed),
                                Some(written),
                                Some(image_size),
                            );
                        }
                    })?
                }
                8 => {
                    reader
                        .seek(SeekFrom::Start(data_start))
                        .map_err(|e| format!("定位 {} 数据区失败: {e}", target_name))?;
                    let limited = Read::take(&mut reader, entry.compressed_size);
                    let buffered = BufReader::with_capacity(1024 * 1024, limited);
                    let decoder = flate2::read::DeflateDecoder::new(buffered);
                    let checked = Crc32CheckReader {
                        inner: decoder,
                        crc: crc_state.clone(),
                    };
                    copy_reader_to_image(checked, &output_path, cancel_ref, |written| {
                        let ratio = if image_size > 0 {
                            written as f64 / image_size as f64
                        } else {
                            0.0
                        };
                        let inner = (ratio * 100.0).min(100.0) as u32;
                        let overall = (15.0 + ratio * 77.0).min(92.0) as u32;
                        if overall as i32 != last_pct
                            || written >= image_size
                            || last_emit.elapsed() >= Duration::from_millis(200)
                        {
                            last_pct = overall as i32;
                            last_emit = Instant::now();
                            push_extract_event(
                                &mut on_event,
                                overall,
                                "extract",
                                format!(
                                    "正在提取 {}：{} / {}（{}%）...",
                                    target_name,
                                    format_extract_mb(written),
                                    format_extract_mb(image_size),
                                    inner
                                ),
                                downloaded.load(Ordering::Relaxed),
                                Some(written),
                                Some(image_size),
                            );
                        }
                    })?
                }
                _ => {
                    return Err(format!(
                        "ZIP 内 {} 使用了不支持的压缩方式 {}",
                        target_name, entry.compression_method
                    ));
                }
            };
            if image_size > 0 && written != image_size {
                return Err(format!(
                    "ZIP 条目 {} 解出大小不符（期望 {} 字节，实际 {} 字节）",
                    target_name, image_size, written
                ));
            }
            let actual_crc = crc_state.lock().map(|c| c.sum()).unwrap_or(0);
            if actual_crc != entry.crc32 {
                return Err(format!(
                    "ZIP 条目 {} CRC32 校验失败（期望 {:08x}，实际 {:08x}）",
                    target_name, entry.crc32, actual_crc
                ));
            }
            let dl = downloaded.load(Ordering::Relaxed);
            push_extract_event(
                &mut on_event,
                93,
                "verify",
                format!("已提取 {}，正在校验镜像完整性...", target_name),
                dl,
                Some(written),
                Some(image_size),
            );
            size = validate_extracted_image(&output_path, part)?;
            format = "zip_partition_image".to_string();
        } else if &magic[0..4] == b"CrAU" {
            push_extract_event(
                &mut on_event,
                10,
                "scan",
                format!(
                    "已识别 payload.bin（{}），正在读取分区清单...",
                    format_extract_mb(source_size)
                ),
                downloaded.load(Ordering::Relaxed),
                None,
                None,
            );
            let mut last_processed: Option<u64> = None;
            let mut last_total: Option<u64> = None;
            extract_partition_from_payload_reader(
                reader,
                part,
                &output_path,
                cancel_ref,
                |prog, status, processed, total| {
                    last_processed = processed;
                    last_total = total;
                    let mapped = (10 + (prog * 82) / 100).min(92);
                    push_extract_event(
                        &mut on_event,
                        mapped,
                        "extract",
                        status.to_string(),
                        downloaded.load(Ordering::Relaxed),
                        processed,
                        total,
                    );
                },
            )?;
            let dl = downloaded.load(Ordering::Relaxed);
            push_extract_event(
                &mut on_event,
                95,
                "verify",
                format!("正在校验 {} 镜像完整性...", target_name),
                dl,
                last_processed,
                last_total,
            );
            size = validate_extracted_image(&output_path, part)?;
            format = "payload_bin".to_string();
        } else if is_image_magic(&magic) {
            let total = source_size;
            push_extract_event(
                &mut on_event,
                8,
                "extract",
                format!(
                    "直链为目标分区镜像 {}（{}），正在下载...",
                    target_name,
                    format_extract_mb(total)
                ),
                downloaded.load(Ordering::Relaxed),
                Some(0),
                Some(total),
            );
            let buffered = BufReader::with_capacity(4 * 1024 * 1024, reader);
            let mut last_pct: i32 = -1;
            let mut last_emit = Instant::now();
            copy_reader_to_image(buffered, &output_path, cancel_ref, |written| {
                let ratio = if total > 0 {
                    written as f64 / total as f64
                } else {
                    0.0
                };
                let inner = (ratio * 100.0).min(100.0) as u32;
                let overall = (8.0 + ratio * 85.0).min(93.0) as u32;
                if overall as i32 != last_pct
                    || written >= total
                    || last_emit.elapsed() >= Duration::from_millis(200)
                {
                    last_pct = overall as i32;
                    last_emit = Instant::now();
                    push_extract_event(
                        &mut on_event,
                        overall,
                        "extract",
                        format!(
                            "正在下载 {}：{} / {}（{}%）...",
                            target_name,
                            format_extract_mb(written),
                            format_extract_mb(total),
                            inner
                        ),
                        downloaded.load(Ordering::Relaxed),
                        Some(written),
                        Some(total),
                    );
                }
            })?;
            let dl = downloaded.load(Ordering::Relaxed);
            push_extract_event(
                &mut on_event,
                95,
                "verify",
                format!("下载完成，正在校验 {}...", target_name),
                dl,
                Some(total),
                Some(total),
            );
            size = validate_extracted_image(&output_path, part)?;
            format = "direct_image".to_string();
        } else {
            return Err(format!(
                "无法识别的固件或镜像格式（头部 {:02x?}）；支持 .tgz/.tar.gz 小米线刷包、含 payload.bin 的卡刷 zip、线刷 zip、payload.bin 直链或单镜像直链",
                &magic[..4]
            ));
        }

        let bytes = downloaded.load(Ordering::Relaxed);
        Ok(OnlineImageExtractResult {
            image_path: output_path.to_string_lossy().into_owned(),
            partition: part.to_string(),
            format,
            downloaded_bytes: bytes,
            size,
            note: format!(
                "仅按需读取固件包所需部分（约 {:.1} MB），未下载完整 ROM 包",
                bytes as f64 / 1_048_576.0
            ),
        })
    })();

    match result {
        Ok(value) => {
            push_extract_event(
                &mut on_event,
                100,
                "done",
                "提取成功".to_string(),
                value.downloaded_bytes,
                Some(value.size),
                Some(value.size),
            );
            Ok(value)
        }
        Err(err) => {
            let _ = std::fs::remove_file(&output_path);
            Err(err)
        }
    }
}

// --- Tauri Commands ---

#[tauri::command]
pub async fn parse_local_rom(path: String) -> Result<Vec<PayloadPartitionInfo>, String> {
    tokio::task::spawn_blocking(move || {
        let (reader, _) = open_local_payload_reader(&path, None)?;
        parse_payload_reader(reader)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn extract_local_partition(
    rom_path: String,
    part_name: String,
    out_dir: String,
    window: WebviewWindow,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let rom_name = Path::new(&rom_path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("extracted");

        let out_name = format!("{}_{}.img", rom_name, part_name);
        let output_path = Path::new(&out_dir).join(out_name);

        let win = window.clone();

        // fastboot 风格 zip（无 payload.bin，直接含 images/<part>.img）：命令层分流
        if try_extract_fastboot_image(&rom_path, &part_name, &output_path)? {
            let _ = win.emit("rom-extract-progress", ExtractProgress::basic(100, "提取成功"));
            return Ok(output_path.to_string_lossy().into_owned());
        }

        // 含 payload.bin 或非 zip 文件：走原有 payload 解析链路
        let (reader, _) = open_local_payload_reader(&rom_path, Some(part_name.as_str()))?;
        extract_partition_from_payload_reader(reader, &part_name, &output_path, None, move |prog, status, processed, total| {
            let _ = win.emit("rom-extract-progress", ExtractProgress {
                progress: prog,
                status: status.to_string(),
                stage: Some(if prog >= 100 { "done".to_string() } else { "extract".to_string() }),
                downloaded_bytes: None,
                processed_bytes: processed,
                total_bytes: total,
            });
        })?;

        Ok(output_path.to_string_lossy().into_owned())
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn parse_online_rom(url: String) -> Result<Vec<PayloadPartitionInfo>, String> {
    tokio::task::spawn_blocking(move || {
        let mut range_reader = HttpRangeReader::new(&url)?;
        let source_size = range_reader.size();
        let mut magic = [0u8; 4];
        range_reader.read_exact(&mut magic).map_err(|e| format!("读取在线Magic魔数失败: {}", e))?;
        range_reader.seek(SeekFrom::Start(0)).map_err(|e| e.to_string())?;

        if &magic == b"PK\x03\x04" {
            // 直接读取 ZIP 中央目录定位 payload.bin，避免逐条目本地头请求
            let entries = parse_online_zip_directory(&mut range_reader, source_size, None)?;
            let payload = entries
                .into_iter()
                .find(|entry| entry.base_name() == "payload.bin")
                .ok_or_else(|| "在在线固件 ZIP 包内未找到 payload.bin".to_string())?;
            if payload.encrypted {
                return Err("在线固件 ZIP 内 payload.bin 已加密，无法解析分区清单".to_string());
            }
            if payload.compression_method != 0 {
                return Err(format!(
                    "在线固件 ZIP 内 payload.bin 使用了压缩方式 {}，仅支持 stored 存储",
                    payload.compression_method
                ));
            }
            let data_start = zip_local_data_start(&mut range_reader, &payload)?;
            validate_zip_entry_range(&payload, data_start, source_size)?;
            let sub = SubReader::new(range_reader, data_start, payload.compressed_size)
                .map_err(|e| e.to_string())?;
            parse_payload_reader(sub)
        } else {
            range_reader.seek(SeekFrom::Start(0)).map_err(|e| e.to_string())?;
            parse_payload_reader(range_reader)
        }
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn extract_online_partition(
    url: String,
    part_name: String,
    out_dir: String,
    window: WebviewWindow,
) -> Result<String, String> {
    // 登记本次提取的取消标志，供前端「强制退出」调用 cancel_online_extraction 触发
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut guard = ACTIVE_EXTRACT_CANCEL
            .lock()
            .map_err(|_| "提取状态锁异常".to_string())?;
        // 若存在旧任务，先通知其取消，避免新旧任务同时写入
        if let Some(prev) = guard.as_ref() {
            prev.store(true, Ordering::SeqCst);
        }
        *guard = Some(cancel.clone());
    }
    let win = window.clone();
    let cancel_for_task = cancel.clone();
    let task = tokio::task::spawn_blocking(move || {
        extract_online_image_streaming(&url, &part_name, &out_dir, Some(cancel_for_task), |event| {
            let _ = win.emit(
                "rom-extract-progress",
                ExtractProgress {
                    progress: event.progress,
                    status: event.status,
                    stage: Some(event.stage.to_string()),
                    downloaded_bytes: Some(event.downloaded_bytes),
                    processed_bytes: event.processed_bytes,
                    total_bytes: event.total_bytes,
                },
            );
        })
    })
    .await;

    // 任务结束后清理登记（仅清理自己的标志）
    if let Ok(mut guard) = ACTIVE_EXTRACT_CANCEL.lock() {
        let is_current = guard
            .as_ref()
            .map(|flag| Arc::ptr_eq(flag, &cancel))
            .unwrap_or(false);
        if is_current {
            *guard = None;
        }
    }

    let result = task.map_err(|e| format!("在线提取任务执行失败: {e}"))??;
    Ok(result.image_path)
}

/// 强制退出当前在线提取：置位取消标志，后台线程在分块/循环处检测后中止并清理半成品文件。
#[tauri::command]
pub fn cancel_online_extraction() -> Result<bool, String> {
    let guard = ACTIVE_EXTRACT_CANCEL
        .lock()
        .map_err(|_| "提取状态锁异常".to_string())?;
    if let Some(flag) = guard.as_ref() {
        flag.store(true, Ordering::SeqCst);
        Ok(true)
    } else {
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::GzEncoder;
    use flate2::Compression;

    fn make_tar(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut out = Vec::new();
        for (name, data) in entries {
            let mut header = [0u8; 512];
            let name_bytes = name.as_bytes();
            header[..name_bytes.len()].copy_from_slice(name_bytes);
            header[100..108].copy_from_slice(b"0000644\0");
            header[108..116].copy_from_slice(b"0000000\0");
            header[116..124].copy_from_slice(b"0000000\0");
            let size_field = format!("{:011o}\0", data.len());
            header[124..136].copy_from_slice(size_field.as_bytes());
            header[136..148].copy_from_slice(b"00000000000\0");
            header[148..156].copy_from_slice(b"        ");
            header[156] = b'0';
            header[257..263].copy_from_slice(b"ustar\0");
            header[263..265].copy_from_slice(b"00");
            let sum: u32 = header.iter().map(|&b| b as u32).sum();
            let chk = format!("{:06o}\0 ", sum);
            header[148..156].copy_from_slice(chk.as_bytes());
            out.extend_from_slice(&header);
            out.extend_from_slice(data);
            let pad = (512 - (data.len() % 512)) % 512;
            out.extend(std::iter::repeat(0u8).take(pad));
        }
        out.extend_from_slice(&[0u8; 1024]);
        out
    }

    fn fake_boot_image(marker: &str) -> Vec<u8> {
        let mut data = vec![0x5au8; 8192];
        data[..8].copy_from_slice(b"ANDROID!");
        let tag = marker.as_bytes();
        data[8..8 + tag.len()].copy_from_slice(tag);
        data
    }

    fn temp_out(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "admt-rom-extract-test-{}-{}",
            std::process::id(),
            name
        ));
        let _ = std::fs::create_dir_all(&dir);
        dir.join("out.img")
    }

    #[test]
    fn parses_tar_octal_and_base256_sizes() {
        assert_eq!(parse_tar_size(b"00000001234\0").unwrap(), 0o1234);
        assert_eq!(parse_tar_size(b"  42   \0").unwrap(), 0o42);
        assert_eq!(parse_tar_size(b"\0\0\0\0").unwrap(), 0);
        let mut base256 = [0u8; 12];
        base256[0] = 0x80;
        base256[11] = 7;
        assert_eq!(parse_tar_size(&base256).unwrap(), 7);
    }

    #[test]
    fn extracts_target_image_from_tar_and_stops_before_later_entries() {
        let boot = fake_boot_image("boot");
        let trailing = vec![b'Z'; 512 * 1024];
        let tar = make_tar(&[
            ("alioth_images_OS1.0.10.0/images/flash_all.bat", b"echo hi"),
            ("alioth_images_OS1.0.10.0/images/dtbo.img", b"dtbo-data"),
            ("alioth_images_OS1.0.10.0/images/boot.img", &boot),
            ("alioth_images_OS1.0.10.0/images/super.img", &trailing),
        ]);
        let total = tar.len();
        let mut cursor = Cursor::new(tar);
        let out = temp_out("tar_early_stop");
        let size = extract_image_from_tar_stream(&mut cursor, "boot", &out, |_| {}).unwrap();
        assert_eq!(size as usize, boot.len());
        assert_eq!(std::fs::read(&out).unwrap(), boot);
        let consumed = cursor.position() as usize;
        assert!(
            consumed < total - trailing.len() - 1024,
            "应在 boot.img 结束后立即停止，实际读取 {consumed}/{total} 字节"
        );
        let _ = std::fs::remove_file(&out);
    }

    #[test]
    fn extracts_target_from_gzip_compressed_tar() {
        let init_boot = fake_boot_image("init_boot");
        let tar = make_tar(&[
            ("pkg/images/vbmeta.img", b"vbmeta"),
            ("pkg/images/init_boot.img", &init_boot),
        ]);
        let mut enc = GzEncoder::new(Vec::new(), Compression::fast());
        enc.write_all(&tar).unwrap();
        let gz = enc.finish().unwrap();
        let decoder = MultiGzDecoder::new(Cursor::new(gz));
        let out = temp_out("tgz_target");
        let size = extract_image_from_tar_stream(decoder, "init_boot", &out, |_| {}).unwrap();
        assert_eq!(size as usize, init_boot.len());
        assert_eq!(std::fs::read(&out).unwrap(), init_boot);
        let _ = std::fs::remove_file(&out);
    }

    #[test]
    fn missing_partition_returns_clear_error() {
        let tar = make_tar(&[("pkg/images/dtbo.img", b"dtbo")]);
        let out = temp_out("missing_part");
        let err = extract_image_from_tar_stream(Cursor::new(tar), "boot", &out, |_| {})
            .expect_err("缺少 boot.img 应报错");
        assert!(err.contains("未找到 boot.img"), "{err}");
        assert!(!out.exists());
    }

    #[test]
    fn validates_boot_image_magic_and_rejects_garbage() {
        let out = temp_out("magic_check");
        std::fs::write(&out, vec![b'x'; 8192]).unwrap();
        let err = validate_extracted_image(&out, "boot").expect_err("错误魔数应被拒绝");
        assert!(err.contains("魔数"), "{err}");

        std::fs::write(&out, fake_boot_image("boot")).unwrap();
        assert_eq!(validate_extracted_image(&out, "boot").unwrap(), 8192);
        let _ = std::fs::remove_file(&out);
    }

    fn spawn_range_server_counted(
        payload: Arc<Vec<u8>>,
    ) -> (
        String,
        Arc<AtomicU64>,
        Arc<AtomicU64>,
        Arc<AtomicBool>,
        std::thread::JoinHandle<()>,
    ) {
        use std::net::TcpListener;
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        listener.set_nonblocking(true).unwrap();
        let served = Arc::new(AtomicU64::new(0));
        let requests = Arc::new(AtomicU64::new(0));
        let stop = Arc::new(AtomicBool::new(false));
        let served_clone = served.clone();
        let requests_clone = requests.clone();
        let stop_clone = stop.clone();
        let handle = std::thread::spawn(move || {
            while !stop_clone.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        requests_clone.fetch_add(1, Ordering::Relaxed);
                        let _ = handle_range_conn(stream, &payload, &served_clone);
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(std::time::Duration::from_millis(5));
                    }
                    Err(_) => break,
                }
            }
        });
        (
            format!("http://{}/firmware.tgz", addr),
            served,
            requests,
            stop,
            handle,
        )
    }

    fn spawn_range_server(
        payload: Arc<Vec<u8>>,
    ) -> (
        String,
        Arc<AtomicU64>,
        Arc<AtomicBool>,
        std::thread::JoinHandle<()>,
    ) {
        let (url, served, _requests, stop, handle) = spawn_range_server_counted(payload);
        (url, served, stop, handle)
    }

    fn handle_range_conn(
        mut stream: std::net::TcpStream,
        payload: &[u8],
        served: &Arc<AtomicU64>,
    ) -> std::io::Result<()> {
        use std::io::{BufRead, BufReader as StdBufReader, Write};
        let mut reader = StdBufReader::new(stream.try_clone()?);
        let mut request_line = String::new();
        reader.read_line(&mut request_line)?;
        let mut range: Option<(usize, usize)> = None;
        loop {
            let mut line = String::new();
            if reader.read_line(&mut line)? == 0 {
                break;
            }
            let trimmed = line.trim();
            if trimmed.is_empty() {
                break;
            }
            let lower = trimmed.to_ascii_lowercase();
            if let Some(rest) = lower.strip_prefix("range: bytes=") {
                if let Some((a, b)) = rest.split_once('-') {
                    let start: usize = a.trim().parse().unwrap_or(0);
                    let end: usize = b.trim().parse().unwrap_or(payload.len().saturating_sub(1));
                    range = Some((start, end.min(payload.len().saturating_sub(1))));
                }
            }
        }
        let total = payload.len();
        let (start, end) = range.unwrap_or((0, total.saturating_sub(1)));
        if start > end || start >= total {
            stream.write_all(b"HTTP/1.1 416 Range Not Satisfiable\r\nConnection: close\r\n\r\n")?;
            return Ok(());
        }
        let body = &payload[start..=end];
        served.fetch_add(body.len() as u64, Ordering::Relaxed);
        let header = format!(
            "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {}-{}/{}\r\nContent-Length: {}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n",
            start,
            end,
            total,
            body.len()
        );
        stream.write_all(header.as_bytes())?;
        stream.write_all(body)?;
        stream.flush()?;
        Ok(())
    }

    #[test]
    fn online_extract_tgz_stops_before_downloading_whole_package() {
        let mut boot = vec![0u8; 8192];
        boot[..8].copy_from_slice(b"ANDROID!");
        // 末尾放入 16MB 不可压缩数据，确保整包压缩后远大于前 1MB
        let mut trailing = vec![0u8; 16 * 1024 * 1024];
        let mut x: u32 = 0x1234_5678;
        for chunk in trailing.chunks_mut(4) {
            x ^= x << 13;
            x ^= x >> 17;
            x ^= x << 5;
            chunk.copy_from_slice(&x.to_le_bytes());
        }
        let tar = make_tar(&[
            ("alioth/images/dtbo.img", b"dtbo-skip"),
            ("alioth/images/boot.img", &boot),
            ("alioth/images/super.img", &trailing),
        ]);
        let mut enc = GzEncoder::new(Vec::new(), Compression::fast());
        enc.write_all(&tar).unwrap();
        let gz = Arc::new(enc.finish().unwrap());
        let gz_len = gz.len() as u64;

        let (url, served, stop, handle) = spawn_range_server(gz.clone());
        let dir = std::env::temp_dir().join(format!("admt-online-extract-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let res = extract_online_image_sync(&url, "boot", &dir.to_string_lossy(), |_, _| {});
        stop.store(true, Ordering::Relaxed);
        let _ = handle.join();

        let result = res.expect("本地 Range 服务上的在线提取应成功");
        assert_eq!(result.format, "tgz_tar_stream");
        assert_eq!(result.size as usize, boot.len());
        assert_eq!(std::fs::read(&result.image_path).unwrap(), boot);
        let downloaded = result.downloaded_bytes;
        // 只读取到 boot.img 为止的前缀（1MB 首块缓存 + 少量预读），远小于整包压缩大小
        assert!(
            downloaded < gz_len / 2,
            "downloaded={} should be far smaller than gz_len={}",
            downloaded,
            gz_len
        );
        let served_bytes = served.load(Ordering::Relaxed);
        // 探测头部时缓存的字节会在回读时再次计入统计，允许极小误差，但总量仍约等于实际拉取量
        assert!(
            downloaded.abs_diff(served_bytes) <= 64,
            "downloaded={} served={}",
            downloaded,
            served_bytes
        );
        let _ = std::fs::remove_file(&result.image_path);
    }

    #[test]
    fn online_extract_zip_reads_central_directory_without_per_entry_requests() {
        let mut boot = fake_boot_image("zip-boot");
        boot.extend(std::iter::repeat(0x5au8).take(256 * 1024));
        let mut zip_cursor = Cursor::new(Vec::new());
        {
            let mut writer = zip::ZipWriter::new(&mut zip_cursor);
            let opts = || {
                zip::write::FileOptions::default()
                    .compression_method(zip::CompressionMethod::Stored)
            };
            for i in 0..40 {
                writer
                    .start_file(format!("images/filler_{i}.img"), opts())
                    .unwrap();
                writer.write_all(&vec![b'a'; 8 * 1024]).unwrap();
            }
            writer.start_file("images/boot.img", opts()).unwrap();
            writer.write_all(&boot).unwrap();
            for i in 0..40 {
                writer
                    .start_file(format!("META-INF/extra_{i}.txt"), opts())
                    .unwrap();
                writer.write_all(&vec![b'b'; 4 * 1024]).unwrap();
            }
            writer.finish().unwrap();
        }
        let zip_bytes = Arc::new(zip_cursor.into_inner());
        let zip_len = zip_bytes.len() as u64;

        let (url, _served, requests, stop, handle) = spawn_range_server_counted(zip_bytes);
        let dir = std::env::temp_dir().join(format!("admt-online-zip-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::create_dir_all(&dir);

        let res = extract_online_image_sync(&url, "boot", &dir.to_string_lossy(), |_, _| {});
        stop.store(true, Ordering::Relaxed);
        let _ = handle.join();

        let result = res.expect("本地 Range 服务上的 ZIP 在线提取应成功");
        assert_eq!(result.format, "zip_partition_image");
        assert_eq!(result.size as usize, boot.len());
        assert_eq!(std::fs::read(&result.image_path).unwrap(), boot);
        let req_count = requests.load(Ordering::Relaxed);
        assert!(
            req_count <= 15,
            "应只通过尾部中央目录与目标数据分块读取，实际请求 {req_count} 次"
        );
        assert!(
            result.downloaded_bytes < zip_len,
            "不应下载完整 ZIP 包：downloaded={} zip_len={zip_len}",
            result.downloaded_bytes
        );
        let _ = std::fs::remove_file(&result.image_path);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn streaming_extract_reports_details_and_cleans_partial_file_on_cancel() {
        let mut boot = vec![0u8; 512 * 1024];
        boot[..8].copy_from_slice(b"ANDROID!");
        let tar = make_tar(&[("alioth/images/boot.img", &boot)]);
        let mut enc = GzEncoder::new(Vec::new(), Compression::fast());
        enc.write_all(&tar).unwrap();
        let gz = Arc::new(enc.finish().unwrap());

        let (url, _served, stop, handle) = spawn_range_server(gz);
        let dir = std::env::temp_dir().join(format!("admt-online-cancel-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::create_dir_all(&dir);

        let cancel = Arc::new(AtomicBool::new(false));
        let cancel_in_cb = cancel.clone();
        let mut saw_extract_total = false;
        let res = extract_online_image_streaming(
            &url,
            "boot",
            &dir.to_string_lossy(),
            Some(cancel),
            |event| {
                if event.stage == "extract" {
                    if event.total_bytes == Some(boot.len() as u64) {
                        saw_extract_total = true;
                    }
                    if event.processed_bytes.unwrap_or(0) > 0 {
                        cancel_in_cb.store(true, Ordering::SeqCst);
                    }
                }
            },
        );
        stop.store(true, Ordering::Relaxed);
        let _ = handle.join();

        let err = res.expect_err("取消后应返回取消错误");
        assert!(err.contains(EXTRACT_CANCELLED_MESSAGE), "{err}");
        assert!(saw_extract_total, "应上报目标镜像总大小");
        let leftovers: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .filter_map(|entry| entry.ok())
            .filter(|entry| entry.file_name().to_string_lossy().starts_with("online_boot_"))
            .collect();
        assert!(leftovers.is_empty(), "取消后应清理未完成输出文件");
        let _ = std::fs::remove_dir_all(&dir);
    }

}
