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
