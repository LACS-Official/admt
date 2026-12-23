import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();

describe('AI 对话产物按会话目录隔离', () => {
  it('前端在发送消息时激活当前会话产物目录并注入系统提示词', () => {
    const panel = readFileSync(resolve(ROOT, 'src/components/Console/AIChatPanel.tsx'), 'utf-8');
    // 提供激活助手并调用 set_active_conversation
    expect(panel).toMatch(/activateConversationWorkspace/);
    expect(panel).toMatch(/invoke<string>\("set_active_conversation",\s*\{\s*conversationId:/);
    // 四处置信流均注入目录说明
    expect(panel).toMatch(/systemMessage \+= await activateConversationWorkspace\(convId\)/);
    // 切换会话时同步后端目录
    expect(panel).toMatch(/invoke\("set_active_conversation",\s*\{\s*conversationId: currentConversationId\s*\}/);
    // 产物列表按会话 id 读取
    expect(panel).toMatch(/list_ai_artifacts/);
    expect(panel).toMatch(/conversationId: currentConversationId/);
  });

  it('后端产物工具统一经会话目录解析落盘路径', () => {
    const mcp = readFileSync(resolve(ROOT, 'src-tauri/src/mcp/mod.rs'), 'utf-8');
    const count = (mcp.match(/conversation_workspace::resolve_artifact_/g) || []).length;
    expect(count).toBeGreaterThanOrEqual(5);
    const browser = readFileSync(resolve(ROOT, 'src-tauri/src/browser.rs'), 'utf-8');
    expect(browser).toMatch(/conversation_workspace::resolve_artifact_dir/);
  });

  it('后端 list_ai_artifacts 接收 conversation_id 并据此扫描会话目录', () => {
    const fs = readFileSync(resolve(ROOT, 'src-tauri/src/commands/fs.rs'), 'utf-8');
    expect(fs).toMatch(/pub async fn list_ai_artifacts\([\s\S]*?conversation_id: Option<String>/);
    expect(fs).toMatch(/ensure_conversation_dir\(id\)/);
  });

  it('会话目录模块提供激活 / 查询命令与去重收集逻辑', () => {
    const ws = readFileSync(resolve(ROOT, 'src-tauri/src/conversation_workspace.rs'), 'utf-8');
    expect(ws).toMatch(/admt-conversations/);
    expect(ws).toMatch(/pub async fn set_active_conversation/);
    expect(ws).toMatch(/pub async fn get_conversation_workspace/);
    expect(ws).toMatch(/pub async fn resolve_artifact_dir/);
    expect(ws).toMatch(/pub async fn resolve_artifact_path/);
  });
});
