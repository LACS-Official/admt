import { invoke } from '@tauri-apps/api/core';
import { logService } from './logService';

/** 完整线刷包解析结果 */
export interface FlashPackageParseResult {
  /** tar-archive | zip-archive | oppo-ofp | oneplus-ops | unknown */
  packageType: string;
  /** 加密容器（.ofp/.ops），需先解密解包 */
  needsDecrypt: boolean;
  entries: string[];
}

/** 完整线刷包解包结果 */
export interface FlashPackageExtractResult {
  outputDir: string;
  files: string[];
  /** 小米包内的 flash_all*.bat */
  scriptPath?: string | null;
  images: string[];
}

/** 刷写脚本步骤（flash = 刷写；other = 其它 fastboot 指令） */
export interface FlashScriptStep {
  index: number;
  kind: string;
  partition?: string | null;
  image?: string | null;
  command: string;
}

/** OPPO/一加/realme .ofp/.ops 解密解包结果 */
export interface OppoDecryptResult {
  outputDir: string;
  files: string[];
  programmers: string[];
  rawprogramXmls: string[];
  images: string[];
}

/** 刷机脚本信息（编辑 / ARB 解析） */
export interface FlashScriptInfo {
  scriptPath: string;
  content: string;
  bytes: number;
  /** 脚本当前要求的 ARB 等级（CURRENT_ANTI_VER） */
  antiVersion?: string | null;
  /** 修改前 .admt.bak 备份中的原始 ARB 等级 */
  originalAnti?: string | null;
  product?: string | null;
  /** 是否已被 ADMT 改写以绕过防回滚校验 */
  arbPatched: boolean;
  hasBackup: boolean;
}

/** 单个脚本防回滚自动改写结果 */
export interface FlashScriptPatchResult {
  scriptPath: string;
  changed: boolean;
  /** anti_variable | disabled_abort_block | none */
  strategy: string;
  oldAnti?: string | null;
  newAnti?: string | null;
  backupPath?: string | null;
  message: string;
  script: FlashScriptInfo;
}

/** 批量脚本防回滚改写结果 */
export interface FlashPackageArbPatchResult {
  scriptDir: string;
  targetAnti: string;
  changedCount: number;
  results: FlashScriptPatchResult[];
}

/** 识别完整线刷包类型并列出条目（只读） */
export async function parseFlashPackage(packagePath: string): Promise<FlashPackageParseResult> {
  try {
    const result = await invoke<FlashPackageParseResult>('parse_flash_package', { packagePath });
    logService.info(
      `线刷包解析完成: ${result.packageType}${result.needsDecrypt ? '（需解密）' : `，${result.entries.length} 个条目`}`,
      'FlashPackage',
    );
    return result;
  } catch (e) {
    logService.error(`线刷包解析失败: ${e}`, 'FlashPackage');
    throw e;
  }
}

/** 解包完整线刷包到指定目录 */
export async function extractFlashPackage(
  packagePath: string,
  outDir: string,
): Promise<FlashPackageExtractResult> {
  try {
    const result = await invoke<FlashPackageExtractResult>('extract_flash_package', {
      packagePath,
      outDir,
    });
    logService.info(
      `线刷包解包完成: ${result.files.length} 个文件 -> ${result.outputDir}`,
      'FlashPackage',
    );
    return result;
  } catch (e) {
    logService.error(`线刷包解包失败: ${e}`, 'FlashPackage');
    throw e;
  }
}

/** 解析小米 flash_all*.bat 的官方刷写顺序 */
export async function parseFlashScript(scriptPath: string): Promise<FlashScriptStep[]> {
  try {
    const result = await invoke<FlashScriptStep[]>('parse_flash_script', { scriptPath });
    logService.info(`刷写脚本解析完成: ${result.length} 个步骤`, 'FlashPackage');
    return result;
  } catch (e) {
    logService.error(`刷写脚本解析失败: ${e}`, 'FlashPackage');
    throw e;
  }
}

/** 读取刷机脚本文本与 ARB / 机型解析信息 */
export async function readFlashScript(scriptPath: string): Promise<FlashScriptInfo> {
  try {
    return await invoke<FlashScriptInfo>('read_flash_script', { scriptPath });
  } catch (e) {
    logService.error(`读取刷机脚本失败: ${e}`, 'FlashPackage');
    throw e;
  }
}

/** 保存编辑后的刷机脚本（首次修改自动备份 .admt.bak） */
export async function writeFlashScript(scriptPath: string, content: string): Promise<FlashScriptInfo> {
  try {
    const result = await invoke<FlashScriptInfo>('write_flash_script', { scriptPath, content });
    logService.info(`刷机脚本已保存: ${scriptPath}（${result.bytes} 字节）`, 'FlashPackage');
    return result;
  } catch (e) {
    logService.error(`保存刷机脚本失败: ${e}`, 'FlashPackage');
    throw e;
  }
}

/** 自动改写单个脚本的防回滚检查（CURRENT_ANTI_VER 或拦截块） */
export async function patchFlashScriptArb(
  scriptPath: string,
  targetAnti: string,
): Promise<FlashScriptPatchResult> {
  try {
    const result = await invoke<FlashScriptPatchResult>('patch_flash_script_arb', {
      scriptPath,
      targetAnti,
    });
    logService.warn(
      `刷机脚本防回滚改写: ${scriptPath} changed=${result.changed} strategy=${result.strategy} ${result.message}`,
      'FlashPackage',
    );
    return result;
  } catch (e) {
    logService.error(`改写刷机脚本失败: ${e}`, 'FlashPackage');
    throw e;
  }
}

/** 批量自动改写目录内 flash_all*.bat / .sh 的防回滚检查 */
export async function patchFlashPackageArb(
  scriptDir: string,
  targetAnti: string,
): Promise<FlashPackageArbPatchResult> {
  try {
    const result = await invoke<FlashPackageArbPatchResult>('patch_flash_package_arb', {
      scriptDir,
      targetAnti,
    });
    logService.warn(
      `线刷包防回滚批量改写: ${scriptDir} 修改 ${result.changedCount}/${result.results.length} 个脚本，目标 ARB ${targetAnti}`,
      'FlashPackage',
    );
    return result;
  } catch (e) {
    logService.error(`批量改写刷机脚本失败: ${e}`, 'FlashPackage');
    throw e;
  }
}

/** 调用 bkerler/oppo_decrypt 解密解包 .ofp/.ops */
export async function decryptOppoPackage(
  packagePath: string,
  outDir: string,
  scriptPath?: string | null,
  timeoutSecs?: number,
): Promise<OppoDecryptResult> {
  try {
    const result = await invoke<OppoDecryptResult>('decrypt_oppo_package', {
      packagePath,
      outDir,
      scriptPath: scriptPath || null,
      timeoutSecs: timeoutSecs ?? null,
    });
    logService.info(
      `加密包解包完成: ${result.files.length} 个文件（programmer ${result.programmers.length}，rawprogram ${result.rawprogramXmls.length}）`,
      'FlashPackage',
    );
    return result;
  } catch (e) {
    logService.error(`加密包解包失败: ${e}`, 'FlashPackage');
    throw e;
  }
}
