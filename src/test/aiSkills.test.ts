import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ADMT_BUILTIN_MCP_TOOLS,
  PRESET_AI_SKILLS,
  getToolsForSkill,
} from "../stores/mcpStore";

const ROOT = process.cwd();

function quotedTools(block: string): string[] {
  return Array.from(block.matchAll(/"(admt_[a-z0-9_]+)"/g))
    .map((m) => m[1])
    .sort();
}

describe("可执行 AI Skills 契约", () => {
  const toolNames = new Set(ADMT_BUILTIN_MCP_TOOLS.map((tool) => tool.name));

  it("每个可执行技能都绑定存在且非空的工具白名单与步骤", () => {
    const executable = PRESET_AI_SKILLS.filter((skill) => skill.executable);
    expect(executable.length).toBeGreaterThanOrEqual(4);
    for (const skill of executable) {
      expect(skill.allowedTools?.length ?? 0).toBeGreaterThan(0);
      expect(skill.steps?.length ?? 0).toBeGreaterThan(0);
      for (const tool of skill.allowedTools ?? []) {
        expect(toolNames.has(tool), `${skill.id} 绑定了不存在的工具 ${tool}`).toBe(true);
      }
    }
  });

  it("关键业务流程技能均已内置", () => {
    const ids = new Set(PRESET_AI_SKILLS.filter((s) => s.executable).map((s) => s.id));
    expect(ids.has("skill.flow.rom_flash")).toBe(true);
    expect(ids.has("skill.flow.root_patch")).toBe(true);
    expect(ids.has("skill.flow.app_manage")).toBe(true);
    expect(ids.has("skill.flow.rescue_diag")).toBe(true);
  });

  it("扩展能力技能已内置且覆盖全部技能分类", () => {
    const byId = new Map(PRESET_AI_SKILLS.map((s) => [s.id, s]));
    for (const id of [
      "skill.flow.device_files",
      "skill.flow.screen_control",
      "skill.flow.host_diag",
      "skill.flow.wifi_pair",
      "skill.flow.perf_diag",
      "skill.kernel.tuning",
    ]) {
      expect(byId.has(id), `缺少技能 ${id}`).toBe(true);
    }
    // 设备文件 / 屏幕交互 / 宿主诊断 / 无线配对 / 性能诊断均为可执行流程技能
    for (const id of [
      "skill.flow.device_files",
      "skill.flow.screen_control",
      "skill.flow.host_diag",
      "skill.flow.wifi_pair",
      "skill.flow.perf_diag",
    ]) {
      expect(byId.get(id)!.executable, `${id} 应为可执行技能`).toBe(true);
      expect((byId.get(id)!.allowedTools ?? []).length).toBeGreaterThan(0);
      expect((byId.get(id)!.steps ?? []).length).toBeGreaterThan(0);
    }
    // kernel 分类此前为空，现已有内核调优与性能诊断技能
    const categories = new Set(PRESET_AI_SKILLS.map((s) => s.category));
    for (const cat of ["flash", "magisk", "reverse", "rom", "kernel", "tuning"]) {
      expect(categories.has(cat as never), `分类 ${cat} 无技能`).toBe(true);
    }
  });

  it("新增可执行技能绑定工具的真实名称", () => {
    const byId = new Map(PRESET_AI_SKILLS.map((s) => [s.id, s]));
    const expectations: Record<string, string[]> = {
      "skill.flow.device_files": ["admt_list_device_dir", "admt_read_device_file", "admt_pull_device_file", "admt_push_file_to_device"],
      "skill.flow.screen_control": ["admt_take_screenshot", "admt_tap", "admt_swipe", "admt_input_text"],
      "skill.flow.host_diag": ["admt_get_host_info", "admt_execute_host_command"],
      "skill.flow.wifi_pair": ["admt_pair_wifi_device", "admt_discover_companion_devices"],
      "skill.flow.perf_diag": ["admt_get_device_metrics", "admt_get_logcat"],
    };
    for (const [id, tools] of Object.entries(expectations)) {
      const allowed = new Set(byId.get(id)!.allowedTools ?? []);
      for (const tool of tools) {
        expect(allowed.has(tool), `${id} 缺少工具 ${tool}`).toBe(true);
      }
    }
  });

  it("getToolsForSkill 按白名单裁剪，纯提示词技能不限制", () => {
    const promptOnly = PRESET_AI_SKILLS.find((s) => s.id === "skill.fastboot.rescue");
    expect(promptOnly).toBeTruthy();
    expect(getToolsForSkill(promptOnly)).toHaveLength(ADMT_BUILTIN_MCP_TOOLS.length);

    const romSkill = PRESET_AI_SKILLS.find((s) => s.id === "skill.flow.rom_flash");
    expect(romSkill).toBeTruthy();
    const tools = getToolsForSkill(romSkill);
    expect(tools.map((t) => t.name).sort()).toEqual([...(romSkill!.allowedTools ?? [])].sort());
    expect(tools.some((t) => t.name === "admt_search_roms")).toBe(true);
    expect(tools.some((t) => t.name === "admt_flash_image")).toBe(false);
  });

  it("ROM 技能支持小米降级 ARB 自动改写与脚本编辑", () => {
    const romSkill = PRESET_AI_SKILLS.find((s) => s.id === "skill.flow.rom_flash");
    const allowed = new Set(getToolsForSkill(romSkill).map((t) => t.name));
    for (const tool of [
      "admt_get_device_anti_rollback",
      "admt_read_flash_script",
      "admt_write_flash_script",
      "admt_patch_flash_script_arb",
      "admt_patch_flash_package_arb",
      "admt_parse_flash_package",
      "admt_extract_flash_package",
      "admt_extract_rom_image_from_url",
    ]) {
      expect(allowed.has(tool), `ROM 技能缺少工具 ${tool}`).toBe(true);
    }
    const romSteps = (romSkill?.steps ?? []).join("\n");
    expect(romSteps).toContain("admt_patch_flash_package_arb");
    expect(romSteps).toContain("admt_write_flash_script");
    // 单个分区镜像走在线按需提取，禁止为提取镜像下载整包
    expect(romSteps).toContain("admt_extract_rom_image_from_url");
    expect(romSteps).toContain("禁止为了拿单个镜像");
  });

  it("内置 AI 技能绑定工具最少覆盖 Root 修补闭环", () => {
    const rootSkill = PRESET_AI_SKILLS.find((s) => s.id === "skill.flow.root_patch");
    const allowed = new Set(getToolsForSkill(rootSkill).map((t) => t.name));
    for (const tool of [
      "admt_get_root_patch_capabilities",
      "admt_root_preflight",
      "admt_root_check_image_version",
      "admt_root_patch_boot_image",
      "admt_root_backup_image",
      "admt_root_flash_patched_image",
      "admt_root_verify_root",
      "admt_root_restore_backup",
      "admt_extract_rom_image_from_url",
    ]) {
      expect(allowed.has(tool), `Root 技能缺少工具 ${tool}`).toBe(true);
    }
    const skillText = [
      ...(rootSkill?.steps ?? []),
      rootSkill?.systemPrompt ?? "",
    ].join("\n");
    // 真实分区表优先（alioth 没有 init_boot）、版本不匹配停止、等待授权不算失败
    expect(skillText).toContain("availablePartitions");
    expect(skillText).toContain("admt_root_check_image_version");
    expect(skillText).toContain("authorizationPending");
    expect(skillText).toContain("不要回滚");
    // 优先在线按需提取单分区镜像，禁止下载整个 ROM 包
    expect(skillText).toContain("admt_extract_rom_image_from_url");
    expect(skillText).toContain("下载整");
    expect(skillText).toContain("downloadedBytes");
  });
});

describe("内置工具与 Rust 分发契约", () => {
  it("前后端内置工具名称一致", () => {
    const rust = readFileSync(resolve(ROOT, "src-tauri/src/mcp/mod.rs"), "utf-8");
    const rustTools = Array.from(rust.matchAll(/"name":\s*"(admt_[a-z0-9_]+)"/g))
      .map((m) => m[1])
      .sort();
    const tsTools = ADMT_BUILTIN_MCP_TOOLS.map((t) => t.name)
      .filter((n) => n.startsWith("admt_"))
      .sort();
    expect(tsTools).toEqual(rustTools);
  });

  it("高危工具清单前后端保持一致", () => {
    const rust = readFileSync(resolve(ROOT, "src-tauri/src/mcp/mod.rs"), "utf-8");
    const rustBlock = rust.match(/const HIGH_RISK_TOOLS: \[&str; \d+\] = \[([\s\S]*?)\];/);
    expect(rustBlock).toBeTruthy();
    const ts = readFileSync(resolve(ROOT, "src/services/mcpExecutor.ts"), "utf-8");
    const tsBlock = ts.match(/const HIGH_RISK_TOOLS = \[([\s\S]*?)\];/);
    expect(tsBlock).toBeTruthy();
    expect(quotedTools(tsBlock![1])).toEqual(quotedTools(rustBlock![1]));
    expect(quotedTools(rustBlock![1])).toEqual(
      expect.arrayContaining([
        "admt_root_flash_patched_image",
        "admt_root_restore_backup",
        "admt_write_flash_script",
        "admt_patch_flash_script_arb",
        "admt_patch_flash_package_arb",
      ]),
    );
  });
});
