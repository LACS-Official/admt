import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(__dirname, "../..");

describe("在线流式提取：详细进度与强制退出契约", () => {
  const rom = readFileSync(resolve(ROOT, "src-tauri/src/commands/rom.rs"), "utf-8");
  const lib = readFileSync(resolve(ROOT, "src-tauri/src/lib.rs"), "utf-8");
  const card = readFileSync(
    resolve(ROOT, "src/components/FlashZone/RomDownloadCenterCard.tsx"),
    "utf-8",
  );

  it("Rust 提供取消标志与 cancel_online_extraction 命令并注册到 Tauri", () => {
    expect(rom).toContain("static ACTIVE_EXTRACT_CANCEL: Mutex<Option<Arc<AtomicBool>>>");
    expect(rom).toContain("pub fn cancel_online_extraction()");
    expect(rom).toContain("EXTRACT_CANCELLED_MESSAGE");
    expect(rom).toContain("ensure_not_cancelled(cancel");
    expect(rom).toContain("cancel_online_extraction");
    expect(rom).toContain("pub fn extract_online_image_streaming");
    expect(lib.split("cancel_online_extraction").length - 1).toBeGreaterThanOrEqual(2);
  });

  it("取消检查贯穿 HTTP Range 读取、tar 流、payload 还原与镜像拷贝", () => {
    expect(rom).toContain("cancel_requested(self.cancel.as_ref())");
    expect(rom).toContain("extract_image_from_tar_stream_detailed");
    expect(rom).toContain("TarExtractEvent::TargetFound");
    expect(rom).toContain("TarExtractEvent::Written");
    expect(rom).toContain("copy_reader_to_image(checked, &output_path, cancel_ref");
    expect(rom).toContain("copy_reader_to_image(buffered, &output_path, cancel_ref");
    // 取消后移除未完成输出
    expect(rom).toContain("let _ = std::fs::remove_file(&output_path);");
  });

  it("进度事件包含阶段、已下载/已写出与目标总大小", () => {
    expect(rom).toContain("pub struct ExtractEvent");
    expect(rom).toContain("pub stage: Option<String>");
    expect(rom).toContain("pub downloaded_bytes: Option<u64>");
    expect(rom).toContain("pub processed_bytes: Option<u64>");
    expect(rom).toContain("pub total_bytes: Option<u64>");
    expect(rom).toContain('"connect"');
    expect(rom).toContain('"scan"');
    expect(rom).toContain('"extract"');
    expect(rom).toContain('"verify"');
    expect(rom).toContain('"done"');
    // 分块读取大块操作数据时持续上报
    expect(rom).toContain("正在读取镜像块 {} / {}（已处理 {} / {}）");
  });

  it("在线 ZIP 提取通过尾部中央目录直接定位条目，并用大 Range 分块与连接复用提速", () => {
    // 不再使用 zip crate 逐条目 by_index 读取远端本地头
    expect(rom).toContain("fn parse_online_zip_directory");
    expect(rom).toContain("ZIP_TAIL_SCAN_BYTES: u64 = 128 * 1024");
    expect(rom).toContain("parse_online_zip_directory(&mut reader, source_size, cancel_ref)");
    expect(rom).not.toContain("ZipArchive::new(reader)");
    expect(rom).not.toContain("ZipArchive::new(range_reader)");
    // 共享连接池 + 更大 Range 分块
    expect(rom).toContain("fn shared_http_client()");
    expect(rom).toContain("OnceLock<Client>");
    expect(rom).toContain("MAX_FETCH_LEN: u64 = 2 * 1024 * 1024");
    expect(rom).toContain("ACCEPT_ENCODING");
    // 下载量按真实网络拉取字节统计
    expect(rom).toContain("network_bytes: Option<Arc<AtomicU64>>");
});

  it("前端提取弹窗支持强制退出并展示分阶段清晰进度", () => {
    expect(card).toContain('invoke<boolean>("cancel_online_extraction")');
    expect(card).toContain("强制退出");
    expect(card).toContain("已取消提取");
    expect(card).toContain("EXTRACT_STAGE_STEPS");
    expect(card).toContain("extractDownloaded");
    expect(card).toContain("extractProcessed");
    expect(card).toContain("extractTotal");
    expect(card).toContain("extractSpeed");
    expect(card).toContain("formatExtractSpeed");
    expect(card).toContain("定位到目标镜像后显示百分比");
    expect(card).toContain("已写出");
    expect(card).toContain("正在定位目标镜像");
    // 定位到目标前使用不确定进度条，避免显示没有意义的百分比
    expect(card).toContain("extractHasTotal ? Math.max(0, Math.min(1, extractProgress / 100)) : undefined");
  });
});
