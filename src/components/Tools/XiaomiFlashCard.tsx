import React, { useState, useEffect, useCallback } from 'react';
import {makeStyles, Card, Text, Button, ProgressBar, Badge, Tooltip, Spinner} from "@fluentui/react-components";
import {Folder24Regular, Play24Regular, CheckmarkCircle24Regular, ErrorCircle24Regular, LockClosed24Regular, ShieldCheckmark24Regular, ShieldError24Regular, Edit24Regular, Wrench24Regular} from "@fluentui/react-icons";
import { DeviceInfo } from "../../types/device";
import { useDeviceService } from "../../services/deviceService";

import { useAppStore } from "../../stores/appStore";
import BatchExecutorDialog from "../Common/BatchExecutorDialog";
import FlashScriptEditorDialog from "./FlashScriptEditorDialog";
import { useTranslation } from "react-i18next";

import { readDir } from "@tauri-apps/plugin-fs";
import { invoke } from "@tauri-apps/api/core";
import { logService } from '../../services/logService';
import { confirm } from '../../services/confirmService';
import { FlashScriptInfo, patchFlashPackageArb, readFlashScript } from '../../services/flashPackageService';

function joinDir(dir: string, name: string): string {
  const sep = dir.includes('\\') ? '\\' : '/';
  return `${dir.replace(/[\\/]+$/, '')}${sep}${name}`;
}


const useStyles = makeStyles({
  card: {
    height: "100%",
    display: "flex",
    flexDirection: "column",
  },
  content: {
    flex: 1,
    padding: "16px",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    overflow: "auto",
  },
  section: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    padding: "16px",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-card)",
    backgroundColor: "var(--colorNeutralBackground1)",
  },
  packageSection: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  packageInput: {
    display: "flex",
    gap: "12px",
    alignItems: "flex-end",
  },
  packageInfo: {
    padding: "16px",
    backgroundColor: "var(--colorNeutralBackground2)",
    borderRadius: "var(--admt-radius-panel)",
    fontSize: "13px",
    lineHeight: 1.5,
  },
  deviceInfo: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "12px",
    padding: "16px",
    backgroundColor: "var(--colorNeutralBackground2)",
    borderRadius: "var(--admt-radius-panel)",
    fontSize: "13px",
  },
  progressSection: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  statusBadge: {
    alignSelf: "flex-start",
  },
  logOutput: {
    fontFamily: "'JetBrains Mono', monospace",
    fontSize: "14px",
    backgroundColor: "var(--colorNeutralBackground2)",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-panel)",
    padding: "12px",
    maxHeight: "300px",
    overflow: "auto",
    whiteSpace: "pre-wrap",
    lineHeight: 1.5,
  },
  warningSection: {
    backgroundColor: "var(--colorPaletteRedBackground1)",
    border: "1px solid var(--colorPaletteRedBorder1)",
    padding: "16px",
    borderRadius: "var(--admt-radius-panel)",
  },
  infoSection: {
    backgroundColor: "var(--colorPaletteBlueBackground1)",
    border: "1px solid var(--colorPaletteBlueBorder1)",
    padding: "16px",
    borderRadius: "var(--admt-radius-panel)",
  },
  arbDangerAlert: {
    padding: "12px 16px",
    borderRadius: "var(--admt-radius-panel)",
    backgroundColor: "rgba(235, 87, 87, 0.12)",
    border: "1px solid rgba(235, 87, 87, 0.4)",
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  },
  arbSafeAlert: {
    padding: "10px 14px",
    borderRadius: "var(--admt-radius-panel)",
    backgroundColor: "rgba(39, 174, 96, 0.12)",
    border: "1px solid rgba(39, 174, 96, 0.35)",
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
  arbPatchedAlert: {
    padding: "12px 16px",
    borderRadius: "var(--admt-radius-panel)",
    backgroundColor: "rgba(247, 99, 12, 0.12)",
    border: "1px solid rgba(247, 99, 12, 0.4)",
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  },
  actions: {
    display: "flex",
    gap: "12px",
    justifyContent: "flex-end",
  },
  stepList: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    paddingLeft: "16px",
  },
  stepItem: {
    display: "flex",
    alignItems: "flex-start",
    gap: "12px",
  },
  actionButtonContainer: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "4px",
    flex: 1,
  },
  actionButton: {
    minHeight: "36px",
    width: "100%",
    borderRadius: "var(--admt-radius-pill)",
  },
});

interface XiaomiFlashCardProps {
  device: DeviceInfo | null;
  onFastbootRequired: () => void;
}

type FlashStatus = "idle" | "checking" | "flashing" | "success" | "error";

const XiaomiFlashCard: React.FC<XiaomiFlashCardProps> = ({ device, onFastbootRequired }) => {
  const styles = useStyles();
  useDeviceService();
  const { config, updateConfig, setStatusBarMessage, clearStatusBarMessage } = useAppStore();
  const { t } = useTranslation();

  // 页面高危提示移至状态栏显示，退出该页面时自动清理
  useEffect(() => {
    setStatusBarMessage({
      type: "warning",
      source: "tools:xiaomi-flash",
      message: `${t('flash.xiaomi_risk_title')}: ${t('flash.xiaomi_risk_desc1')} ${t('flash.xiaomi_risk_desc2')}`,
      duration: 0,
    });
    return () => {
      clearStatusBarMessage("tools:xiaomi-flash");
    };
  }, [setStatusBarMessage, clearStatusBarMessage, t]);

  const [selectedPackage, setSelectedPackage] = useState<string>("");
  const [packageInfo, setPackageInfo] = useState<Record<string, unknown> | null>(null);
  const [flashStatus, setFlashStatus] = useState<FlashStatus>("idle");
  const [progress, setProgress] = useState(0);
  const [flashLog, setFlashLog] = useState("");
  const [isFlashing, setIsFlashing] = useState(false);
  const [deviceCompatible, setDeviceCompatible] = useState<boolean | null>(null);
  const [mode, setMode] = useState<string>("miui");
  const [selectedFolderPath, setSelectedFolderPath] = useState<string>("");
  const [missingFiles, setMissingFiles] = useState<string[]>([]);
  const [batchDialogOpen, setBatchDialogOpen] = useState(false);
  const [batchDialogTitle, setBatchDialogTitle] = useState<string>("");
  const [batchFileName, setBatchFileName] = useState<string>("");
  const [batchWorkingDirectory, setBatchWorkingDirectory] = useState<string>("");
  const [originalAutoDetect, setOriginalAutoDetect] = useState<boolean>(config.autoDetectDevices);

  const [deviceAnti, setDeviceAnti] = useState<string | null>(null);
  const [romAnti, setRomAnti] = useState<string | null>(null);
  const [originalRomAnti, setOriginalRomAnti] = useState<string | null>(null);
  const [romProduct, setRomProduct] = useState<string | null>(null);
  const [arbStatus, setArbStatus] = useState<"safe" | "danger" | "unknown">("unknown");
  const [arbPatched, setArbPatched] = useState<boolean>(false);
  const [patchingArb, setPatchingArb] = useState<boolean>(false);
  const [scriptEditorOpen, setScriptEditorOpen] = useState<boolean>(false);

  // 读取 flash_all.bat 的 ARB / 机型信息（含是否已改写绕过防回滚）
  const refreshScriptMeta = useCallback(async (dir: string): Promise<FlashScriptInfo | null> => {
    try {
      const info = await readFlashScript(joinDir(dir, 'flash_all.bat'));
      setRomAnti(info.antiVersion ?? null);
      setOriginalRomAnti(info.originalAnti ?? null);
      setRomProduct(info.product ?? null);
      setArbPatched(info.arbPatched);
      return info;
    } catch {
      setRomAnti(null);
      setOriginalRomAnti(null);
      setRomProduct(null);
      setArbPatched(false);
      return null;
    }
  }, []);

  // 降级触发防回滚时：一键自动改写脚本（CURRENT_ANTI_VER 提升到设备等级 / 注释拦截块），原脚本备份 .admt.bak
  const handleAutoPatchArb = useCallback(async () => {
    if (!selectedFolderPath || !deviceAnti || patchingArb) return;
    const approved = await confirm({
      title: t('flash.arb_patch_title'),
      message: t('flash.arb_patch_confirm', { device: deviceAnti, rom: romAnti ?? '?' }),
      confirmLabel: t('flash.arb_patch_confirm_label'),
      cancelLabel: t('common.cancel'),
      danger: true,
    });
    if (!approved) return;
    setPatchingArb(true);
    try {
      const res = await patchFlashPackageArb(selectedFolderPath, deviceAnti);
      if (res.changedCount > 0) {
        const info = await refreshScriptMeta(selectedFolderPath);
        setArbPatched(true);
        const detail = info?.antiVersion ? `ARB=${info.antiVersion}` : '';
        setStatusBarMessage({
          type: 'success',
          message: `${t('flash.arb_patch_success', { count: res.changedCount })}${detail ? ` (${detail})` : ''}`,
        });
      } else {
        await refreshScriptMeta(selectedFolderPath);
        setStatusBarMessage({ type: 'warning', message: t('flash.arb_patch_none') });
      }
    } catch (e) {
      logService.error(t('flash.arb_patch_fail', { error: String(e) }), 'XiaomiFlashCard', e);
      setStatusBarMessage({ type: 'error', message: t('flash.arb_patch_fail', { error: String(e) }) });
    } finally {
      setPatchingArb(false);
    }
  }, [selectedFolderPath, deviceAnti, patchingArb, romAnti, t, refreshScriptMeta, setStatusBarMessage]);

  const handleScriptSaved = useCallback(async () => {
    if (selectedFolderPath) {
      await refreshScriptMeta(selectedFolderPath);
    }
  }, [selectedFolderPath, refreshScriptMeta]);

  // 监听设备变化，在 Fastboot 模式下自动读取设备 ARB 硬件等级
  useEffect(() => {
    let isCancelled = false;
    const fetchDeviceArb = async () => {
      if (!device || (device.mode !== "fastboot" && device.mode !== "fastbootd")) {
        setDeviceAnti(null);
        return;
      }
      try {
        const res = await invoke<{ success: boolean; anti: string | null }>("fastboot_get_anti_rollback", {
          serial: device.serial,
        });
        if (!isCancelled && res && res.anti) {
          setDeviceAnti(res.anti);
        } else if (!isCancelled) {
          setDeviceAnti(null);
        }
      } catch {
        if (!isCancelled) setDeviceAnti(null);
      }
    };
    fetchDeviceArb();
    return () => {
      isCancelled = true;
    };
  }, [device]);

  // ARB 防回滚比对
  useEffect(() => {
    if (deviceAnti && romAnti) {
      const devNum = parseInt(deviceAnti, 10);
      const romNum = parseInt(romAnti, 10);
      if (!isNaN(devNum) && !isNaN(romNum)) {
        if (devNum > romNum) {
          setArbStatus("danger");
          return;
        } else {
          setArbStatus("safe");
          return;
        }
      }
    }
    setArbStatus("unknown");
  }, [deviceAnti, romAnti]);

  // 检查设备是否处于 Fastboot 或 Fastbootd 模式
  const checkMode = () => {
    if (!device) {
       setStatusBarMessage({ type: "warning", message: t('unlock.select_device_first') });
       return false;
    }

    // 检查模式：只能在 fastboot 或 fastbootd 模式下刷入
    if (device.mode !== "fastboot" && device.mode !== "fastbootd") {
      onFastbootRequired();
      return false;
    }

    return true;
  };

  const handleBatchDialogClose = () => {
    setBatchDialogOpen(false);
    // 恢复原始的自动检测状态
    if (originalAutoDetect) {
      updateConfig({ autoDetectDevices: true });
    }
  };

  const handlePackageSelect = async () => {
    try {
      // 使用 Tauri v2 的对话框API打开目录选择器
      const { open } = await import('@tauri-apps/plugin-dialog');
      
      const selected = await open({
        directory: true,
        multiple: false,
        title: t('flash.xiaomi_step1')
      }) as string | string[] | null;
      
      if (!selected) return;
      
      // 确保路径是字符串类型
      const dir = Array.isArray(selected) ? selected[0] : selected;
      setSelectedFolderPath(dir);

      // 读取目录下文件，校验必要脚本是否存在
      const entries = await readDir(dir);
      const names = entries.map(e => e.name || "");
      const required = [
        "flash_all.bat",
        "flash_all_lock.bat",
        "flash_all_except_storage.bat",
      ];
      const missing = required.filter(r => !names.includes(r));
      setMissingFiles(missing);
      setSelectedPackage(dir.split(/[/\\]/).pop() || dir);

      // 读取 flash_all.bat 解析 ARB、机型与是否已绕过防回滚
      setScriptEditorOpen(false);
      await refreshScriptMeta(dir);

      setFlashLog("");
      setFlashStatus("idle");
    } catch (e) {
      logService.error(t('flash.read_dir_fail'), 'XiaomiFlashCard', e);
      setMissingFiles([t('flash.read_dir_fail')]);
    }
  };

  return (
    <>
      <Card className={styles.card}>
        
        <div className={styles.content}>
          {/* 线刷包选择 */}
          <div className={styles.section}>
            <Text weight="semibold">{t('flash.xiaomi_step1')}</Text>
            <div className={styles.packageSection}>
              <div className={styles.packageInput}>
                <Button
                  appearance="outline"
                  icon={<Folder24Regular />}
                  onClick={handlePackageSelect}
                  disabled={isFlashing}
                >
                  {t('flash.select_folder')}
                </Button>
                {!selectedFolderPath ? (
                  <Text size={300}>{t('flash.xiaomi_select_hint')}</Text>
                ) : (
                  <>
                    <Button appearance="secondary" onClick={() => {
                          setSelectedFolderPath("");
                          setMissingFiles([]);
                          setSelectedPackage("");
                          setRomAnti(null);
                          setOriginalRomAnti(null);
                          setRomProduct(null);
                          setArbPatched(false);
                          setArbStatus("unknown");
                        }}>{t('common.clear')}</Button>
                  </>
                )}
              </div>
              {selectedFolderPath && (
                <div className={styles.packageInfo}>
                   <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                    <Text weight="semibold">{t('flash.directory')}</Text>
                    <Tooltip content={selectedFolderPath} relationship="label">
                      <Text style={{ 
                        flex: 1, 
                        whiteSpace: 'nowrap', 
                        overflow: 'hidden', 
                        textOverflow: 'ellipsis',
                        fontFamily: 'monospace',
                        color: 'var(--colorNeutralForeground2)'
                      }}>
                        {selectedFolderPath}
                      </Text>
                    </Tooltip>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <Badge 
                      appearance={missingFiles.includes('flash_all.bat') ? "ghost" : "filled"}
                      color={missingFiles.includes('flash_all.bat') ? "danger" : "brand"}
                      icon={missingFiles.includes('flash_all.bat') ? <ErrorCircle24Regular /> : <CheckmarkCircle24Regular />}
                    >
                      flash_all.bat ({t('common.clear')})
                    </Badge>
                    <Badge 
                      appearance={missingFiles.includes('flash_all_except_storage.bat') ? "ghost" : "filled"}
                      color={missingFiles.includes('flash_all_except_storage.bat') ? "danger" : "success"}
                      icon={missingFiles.includes('flash_all_except_storage.bat') ? <ErrorCircle24Regular /> : <CheckmarkCircle24Regular />}
                    >
                      flash_all_except_storage.bat ({t('common.keep')})
                    </Badge>
                    <Badge 
                      appearance={missingFiles.includes('flash_all_lock.bat') ? "ghost" : "filled"}
                      color={missingFiles.includes('flash_all_lock.bat') ? "danger" : "danger"}
                      icon={missingFiles.includes('flash_all_lock.bat') ? <ErrorCircle24Regular /> : <LockClosed24Regular />}
                    >
                      flash_all_lock.bat ({t('common.lock')})
                    </Badge>
                  </div>

                  {/* 脚本编辑：查看 / 修改 flash_all*.bat 等文本脚本 */}
                  <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginTop: '12px' }}>
                    <Button
                      appearance="outline"
                      size="small"
                      icon={<Edit24Regular />}
                      onClick={() => setScriptEditorOpen(true)}
                      disabled={isFlashing || patchingArb}
                    >
                      {t('flash.arb_edit_btn')}
                    </Button>
                    <Text size={200} style={{ color: 'var(--colorNeutralForeground3)' }}>
                      {t('flash.arb_edit_hint')}
                    </Text>
                  </div>

                  {/* ARB 防回滚安全告警与状态展示 */}
                  {arbStatus === "danger" && (
                    <div className={styles.arbDangerAlert} style={{ marginTop: '12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <ShieldError24Regular style={{ color: 'var(--colorPaletteRedForeground1)', flexShrink: 0 }} />
                        <Text weight="semibold" style={{ color: 'var(--colorPaletteRedForeground1)' }}>
                          {t('flash.arb_danger_desc')}
                        </Text>
                      </div>
                      <Text size={200} style={{ color: 'var(--colorNeutralForeground2)' }}>
                        {t('flash.arb_device_level')}: {deviceAnti} | {t('flash.arb_rom_level')}: {romAnti}
                      </Text>
                      <Text size={200} style={{ color: 'var(--colorNeutralForeground2)', whiteSpace: 'pre-wrap' }}>
                        {t('flash.arb_patch_hint')}
                      </Text>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                        <Button
                          appearance="primary"
                          size="small"
                          style={{ backgroundColor: 'var(--colorPaletteRedBackground3)', borderColor: 'var(--colorPaletteRedBorderActive)' }}
                          icon={patchingArb ? <Spinner size="tiny" /> : <Wrench24Regular />}
                          onClick={handleAutoPatchArb}
                          disabled={patchingArb || !deviceAnti || !romAnti}
                        >
                          {t('flash.arb_patch_btn')}
                        </Button>
                        <Button
                          appearance="outline"
                          size="small"
                          icon={<Edit24Regular />}
                          onClick={() => setScriptEditorOpen(true)}
                          disabled={patchingArb}
                        >
                          {t('flash.arb_edit_btn')}
                        </Button>
                      </div>
                    </div>
                  )}

                  {arbPatched && arbStatus !== "danger" && (
                    <div className={styles.arbPatchedAlert} style={{ marginTop: '12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <ShieldError24Regular style={{ color: 'var(--colorPaletteDarkOrangeForeground1)', flexShrink: 0 }} />
                        <Text weight="semibold" style={{ color: 'var(--colorPaletteDarkOrangeForeground1)' }}>
                          {t('flash.arb_patched_title')}
                        </Text>
                      </div>
                      <Text size={200} style={{ color: 'var(--colorNeutralForeground2)' }}>
                        {originalRomAnti
                          ? t('flash.arb_patched_desc', { original: originalRomAnti, device: deviceAnti ?? romAnti ?? '?' })
                          : t('flash.arb_patched_manual_desc')}
                      </Text>
                    </div>
                  )}

                  {arbStatus === "safe" && !arbPatched && (
                    <div className={styles.arbSafeAlert} style={{ marginTop: '12px' }}>
                      <ShieldCheckmark24Regular style={{ color: 'var(--colorPaletteGreenForeground1)', flexShrink: 0 }} />
                      <Text size={200} style={{ color: 'var(--colorPaletteGreenForeground1)' }}>
                        {t('flash.arb_safe_desc')} ({t('flash.arb_device_level')}: {deviceAnti}, {t('flash.arb_rom_level')}: {romAnti})
                      </Text>
                    </div>
                  )}

                  {romAnti && arbStatus === "unknown" && (
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '10px' }}>
                      <Badge appearance="outline" color="informative">
                        {t('flash.arb_rom_level')}: {romAnti}
                      </Badge>
                      {romProduct && (
                        <Badge appearance="outline" color="informative">
                          {t('flash.arb_product_label')}: {romProduct}
                        </Badge>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 刷入进度 */}
              {flashStatus !== "idle" && (
                <div className={styles.section}>
                  <Text weight="semibold">{t('flash.xiaomi_progress')}</Text>
                  <div className={styles.progressSection}>
                    <ProgressBar value={progress / 100} />
                    <Text size={300}>{progress.toFixed(1)}%</Text>
                  </div>
                </div>
              )}

              {/* 日志输出 */}
              {flashLog && (
                <div className={styles.section}>
                  <Text weight="semibold">{t('flash.xiaomi_log')}</Text>
                  <div className={styles.logOutput}>
                    {flashLog}
                  </div>
                </div>
              )}

              {/* 操作按钮 */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '16px', marginTop: 'auto' }}>
                  {/* Clean Data */}
                  <div className={styles.actionButtonContainer}>
                    <Button 
                      className={styles.actionButton}
                      appearance="primary" 
                      icon={<Play24Regular />} 
                      disabled={!selectedFolderPath || missingFiles.includes('flash_all.bat') || isFlashing || arbStatus === "danger"}
                      onClick={() => {
                        if (!checkMode()) return;
                        setBatchDialogTitle(`${t('flash.flash_clean')} (flash_all.bat)`);
                        setBatchFileName("flash_all.bat");
                        setBatchWorkingDirectory(selectedFolderPath);
                        setBatchDialogOpen(true);
                      }}
                    >
                      {t('flash.flash_clean')}
                    </Button>
                    <Text size={200} align="center" style={{ color: "var(--colorNeutralForeground3)" }}>
                      {t('flash.flash_clean_sub')}
                    </Text>
                  </div>

                  {/* Keep Data */}
                  <div className={styles.actionButtonContainer}>
                    <Button 
                      className={styles.actionButton}
                      appearance="outline"
                      style={{ color: "var(--colorPaletteGreenForeground1)", borderColor: "var(--colorPaletteGreenBorder1)" }}
                      icon={<Play24Regular />} 
                      disabled={!selectedFolderPath || missingFiles.includes('flash_all_except_storage.bat') || isFlashing || arbStatus === "danger"}
                      onClick={() => {
                        if (!checkMode()) return;
                        setBatchDialogTitle(`${t('flash.flash_keep')} (flash_all_except_storage.bat)`);
                        setBatchFileName("flash_all_except_storage.bat");
                        setBatchWorkingDirectory(selectedFolderPath);
                        setBatchDialogOpen(true);
                      }}
                    >
                      {t('flash.flash_keep')}
                    </Button>
                    <Text size={200} align="center" style={{ color: "var(--colorNeutralForeground3)" }}>
                      {t('flash.flash_keep_sub')}
                    </Text>
                  </div>

                  {/* Lock */}
                  <div className={styles.actionButtonContainer}>
                    <Button 
                      className={styles.actionButton}
                      appearance="primary" 
                      style={{ backgroundColor: "var(--colorPaletteRedBackground3)", borderColor: "var(--colorPaletteRedBorderActive)" }}
                      icon={<LockClosed24Regular />} 
                      disabled={!selectedFolderPath || missingFiles.includes('flash_all_lock.bat') || isFlashing || arbStatus === "danger"}
                      onClick={() => {
                        if (!checkMode()) return;
                        setBatchDialogTitle(`${t('flash.flash_lock')} (flash_all_lock.bat)`);
                        setBatchFileName("flash_all_lock.bat");
                        setBatchWorkingDirectory(selectedFolderPath);
                        setBatchDialogOpen(true);
                      }}
                    >
                      {t('flash.flash_lock')}
                    </Button>
                    <Text size={200} align="center" style={{ color: "var(--colorPaletteRedForeground2)" }}>
                      {t('flash.flash_lock_sub')}
                    </Text>
                  </div>
              </div>
          </div>
      </Card>

      {/* 批处理文件执行弹窗 */}
      <BatchExecutorDialog
        open={batchDialogOpen}
        title={batchDialogTitle}
        batchFileName={batchFileName}
        workingDirectory={batchWorkingDirectory}
        onClose={handleBatchDialogClose}
      />

      {/* 刷机脚本编辑器 */}
      <FlashScriptEditorDialog
        open={scriptEditorOpen}
        directory={selectedFolderPath}
        initialScript={selectedFolderPath ? joinDir(selectedFolderPath, "flash_all.bat") : ""}
        onClose={() => setScriptEditorOpen(false)}
        onSaved={handleScriptSaved}
      />
    </>
  );
};

export default XiaomiFlashCard;
