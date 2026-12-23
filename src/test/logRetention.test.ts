import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();

function readSrc(rel: string): string {
  return readFileSync(resolve(ROOT, rel), 'utf-8');
}

describe('日志保留时长契约', () => {
  const logService = readSrc('src/services/logService.ts');
  const logRs = readSrc('src-tauri/src/core/log.rs');
  const libRs = readSrc('src-tauri/src/lib.rs');

  it('前端 applyLogRetention 始终调用后端（含 days=0 永久保留）', () => {
    const method = logService.match(/async applyLogRetention\(days: number\)[\s\S]*?\n {2}\}/)?.[0];
    expect(method).toBeTruthy();
    // 不能再出现 days<=0 直接 return 而跳过 invoke 的逻辑
    expect(method).not.toMatch(/if\s*\(!days\s*\|\|\s*days\s*<=\s*0\)\s*return/);
    expect(method).toMatch(/invoke<number>\("cleanup_logs_by_retention"/);
  });

  it('后端维护全局保留天数并在清理命令中同步', () => {
    expect(logRs).toMatch(/static\s+LOG_RETENTION_DAYS:\s*AtomicU32/);
    expect(logRs).toMatch(/pub fn set_log_retention_days\(days: u32\)/);
    expect(logRs).toMatch(/pub fn get_log_retention_days\(\)/);
    const cmd = logRs.match(/pub fn cleanup_logs_by_retention\([\s\S]*?\n\}/)?.[0];
    expect(cmd).toMatch(/set_log_retention_days\(days\)/);
  });

  it('后端存在后台定时清理任务且 days=0 时跳过', () => {
    const task = logRs.match(/pub async fn log_retention_cleanup_task\([\s\S]*?\n\}/)?.[0];
    expect(task).toBeTruthy();
    expect(task).toMatch(/get_log_retention_days\(\)/);
    expect(task).toMatch(/days\s*==\s*0/);
    expect(task).toMatch(/cleanup_dir_by_age/);
    expect(task).toMatch(/Duration::from_secs/);
  });

  it('应用在 setup 中启动日志保留定时清理任务', () => {
    expect(libRs).toMatch(/log_retention_cleanup_task\(/);
    expect(libRs).toMatch(/tauri::async_runtime::spawn/);
  });
});
