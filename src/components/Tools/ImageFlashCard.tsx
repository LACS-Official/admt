import React, {useState, useEffect}  from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {makeStyles, Card, Text, Button, Field, Combobox, Option, ProgressBar, Dialog, DialogSurface, DialogTitle, DialogContent, DialogBody, DialogActions, RadioGroup, Radio, Checkbox} from "@fluentui/react-components";
import {Document24Regular, Play24Regular, ShieldTask24Regular, Info24Regular} from "@fluentui/react-icons";
import { DeviceInfo } from "../../types/device";
import { useDeviceService } from "../../services/deviceService";
import { useDeviceStore } from "../../stores/deviceStore";
import { useAppStore } from "../../stores/appStore";
import { useTranslation } from "react-i18next";
import { verifySecurityAction } from "../Common/SecurityVerificationDialog";
import { logService } from '../../services/logService';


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
    padding: "16px 18px",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-card)",
    backgroundColor: "var(--colorNeutralBackground1)",
  },
  inputRow: {
    display: "flex",
    gap: "16px",
    alignItems: "stretch",
    width: "100%",
    "& > div": {
       flex: 1,
       display: "flex",
       flexDirection: "column",
       gap: "8px",
    }
  },
  fileSection: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  fileInput: {
    display: "flex",
    gap: "8px",
    alignItems: "flex-end",
  },
  fileInfo: {
    padding: "12px",
    backgroundColor: "var(--colorNeutralBackground2)",
    borderRadius: "var(--admt-radius-panel)",
    fontSize: "12px",
    fontFamily: "monospace",
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  },
  progressSection: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  statusBadge: {
    alignSelf: "flex-start",
  },
  logOutput: {
    fontFamily: "Consolas, 'Courier New', monospace",
    fontSize: "12px",
    backgroundColor: "var(--colorNeutralBackground2)",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-panel)",
    padding: "8px",
    maxHeight: "200px",
    overflow: "auto",
    whiteSpace: "pre-wrap",
  },
  warningSection: {
    backgroundColor: "var(--colorPaletteRedBackground1)",
    border: "1px solid var(--colorPaletteRedBorder1)",
    padding: "12px",
    borderRadius: "var(--admt-radius-panel)",
  },
  actions: {
    display: "flex",
    gap: "8px",
    justifyContent: "flex-end",
  },
  warningText: {
    color: "var(--colorPaletteRedForeground1)",
    fontSize: "13px",
  },
  bottomActions: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "16px",
    borderTop: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground2)",
    marginTop: "auto",
    borderRadius: "0 0 var(--admt-radius-card) var(--admt-radius-card)",
  },
});

interface ImageFlashCardProps {
  device: DeviceInfo | null;
  onFastbootRequired: () => void;
}

type FlashStatus = "idle" | "preparing" | "flashing" | "success" | "error";

const ImageFlashCard: React.FC<ImageFlashCardProps> = ({ device, onFastbootRequired }) => {
  const styles = useStyles();
  const { deviceService } = useDeviceService();
  const { setFlashing, updateDevice } = useDeviceStore();
  const { config, updateConfig, setStatusBarMessage, clearStatusBarMessage, setCurrentView } = useAppStore();
  const { t } = useTranslation();

  // 页面高危提示移至状态栏显示，退出该页面时自动清理
  useEffect(() => {
    setStatusBarMessage({
      type: "warning",
      source: "tools:image-flash",
      message: `${t('flash.risk_warning_title')}: ${t('flash.risk_warning_desc')}`,
      duration: 0,
    });

    return () => {
      clearStatusBarMessage("tools:image-flash");
    };
  }, [setStatusBarMessage, clearStatusBarMessage, t]);

  // 选择的镜像文件（使用 Tauri 原生文件选择，保留真实路径）
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string>("");
  const [selectedFileSize, setSelectedFileSize] = useState<number | null>(null);
  const [selectedPartition, setSelectedPartition] = useState<string>("");
  const [flashStatus, setFlashStatus] = useState<FlashStatus>("idle");
  const [progress, setProgress] = useState(0);
  const [flashLog, setFlashLog] = useState("");
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [isFlashing, setIsFlashing] = useState(false);
  const [flashMode, setFlashMode] = useState<'ab' | 'a' | 'b' | 'direct'>("direct");
  const [originalAutoDetect, setOriginalAutoDetect] = useState<boolean>(config.autoDetectDevices);
  const [fileHash, setFileHash] = useState<string>("");
  const [isConfirmed, setIsConfirmed] = useState(false); // 确认对话框中的复选框状态

  // 监听设备连接状态，检查 A/B 分区支持
  useEffect(() => {
    if (device && (device.mode === 'fastboot' || device.mode === 'fastbootd')) {
      // 如果有 fastboot 变量信息，尝试检测 A/B 分区
      if (device.fastbootVariables) {
        const slotCount = device.fastbootVariables['slot-count'] || device.fastbootVariables['(bootloader) slot-count'];
        if (slotCount && slotCount === '2') {
          // A/B 分区设备，默认推荐当前 Slot 或 Direct
          // 这里保持默认 Direct，但在 UI 上可以展示提示
        } else if (slotCount && slotCount !== '2') {
          // 非 A/B 分区设备，禁用 A/B 选项
          if (flashMode === 'ab' || flashMode === 'a' || flashMode === 'b') {
            setFlashMode('direct');
          }
        }
      } else {
         // 获取变量以便下次检测
         deviceService.getFastbootVariables(device.serial)
            .then(result => {
                if (result.success) {
                    const variables: Record<string, string> = {};
                    const lines = result.output.split('\n');
                    lines.forEach(line => {
                        // 处理可能的输出格式:
                        // (bootloader) slot-count: 2
                        // slot-count: 2
                        let key = "";
                        let value = "";
                        
                        // 移除 (bootloader) 前缀
                        const cleanLine = line.replace(/^\(bootloader\)\s*/, '').trim();
                        
                        const parts = cleanLine.split(':');
                        if (parts.length >= 2) {
                            key = parts[0].trim();
                            value = parts.slice(1).join(':').trim();
                        }
                        
                        if (key && value) {
                            variables[key] = value;
                        }
                    });
                    
                    // 特别检查 slot-count
                    if (!variables['slot-count'] && result.output.includes('slot-count:')) {
                         // Fallback regex
                         const match = result.output.match(/slot-count:\s*(\d+)/);
                         if (match) variables['slot-count'] = match[1];
                    }

                    logService.debug('Parsed Fastboot Variables:', 'ImageFlashCard', variables);
                    updateDevice(device.serial, { fastbootVariables: variables });
                }
            })
            .catch((err) => logService.error('读取 Fastboot 变量失败', 'ImageFlashCard', String(err)));
      }
    }
  }, [device?.serial, device?.mode, device?.fastbootVariables, updateDevice]);

  const checkMode = () => {
    if (!device) {
       setStatusBarMessage({ type: "warning", message: t('unlock.select_device_first') });
       return false;
    }
    // 检查设备是否处于 Fastboot 或 Fastbootd 模式
    const isFastbootMode = device.mode === 'fastboot' || device.mode === 'fastbootd';
    if (!isFastbootMode) {
      onFastbootRequired();
      return false;
    }
    return true;
  };

  // 智能分区匹配
  const autoSelectPartition = (filename: string) => {
    const lowerName = filename.toLowerCase();
    let matchedPartition = "";

    if (lowerName.includes("boot")) matchedPartition = "boot";
    else if (lowerName.includes("recovery")) matchedPartition = "recovery";
    else if (lowerName.includes("system")) matchedPartition = "system";
    else if (lowerName.includes("vendor")) matchedPartition = "vendor";
    else if (lowerName.includes("userdata")) matchedPartition = "userdata";
    else if (lowerName.includes("cache")) matchedPartition = "cache";
    else if (lowerName.includes("persist")) matchedPartition = "persist";
    else if (lowerName.includes("modem") || lowerName.includes("radio")) matchedPartition = "modem";
    else if (lowerName.includes("aboot") || lowerName.includes("uboot")) matchedPartition = "aboot";
    else if (lowerName.includes("splash") || lowerName.includes("logo")) matchedPartition = "splash";
    
    if (matchedPartition) {
      setSelectedPartition(matchedPartition);
    }
  };

  // 常见分区列表
  const partitions = [
    { value: "boot", label: "Boot" },
    { value: "recovery", label: "Recovery" },
    { value: "system", label: "System" },
    { value: "vendor", label: "Vendor" },
    { value: "userdata", label: "Userdata" },
    { value: "cache", label: "Cache" },
    { value: "persist", label: "Persist" },
    { value: "modem", label: "Modem" },
    { value: "aboot", label: "Aboot" },
    { value: "splash", label: "Splash" },
  ];

  const handleFileSelect = async () => {
    const result = await open({
      multiple: false,
      filters: [
        { name: "Images", extensions: ["img", "bin", "raw", "sparse"] },
        { name: "All Files", extensions: ["*"] },
      ],
    });
    if (typeof result === "string") {
      const path = result;
      const lower = path.toLowerCase();
      const valid = [".img", ".bin", ".raw", ".sparse"].some(ext => lower.endsWith(ext));
      if (!valid) {
        setStatusBarMessage({
          type: "warning",
          message: t('flash.unsupported_format'),
        });
        return;
      }
      const name = path.split(/[/\\]/).pop() || path;
      setSelectedFilePath(path);
      setSelectedFileName(name);
      setSelectedFileSize(null);
      setFlashLog("");
      setFlashStatus("idle");
      setFileHash(""); // 重置哈希

      // 智能分区选择
      autoSelectPartition(name);

      // 获取文件大小 (如果支持的话，Tauri open 对话框不直接返回大小，需另行获取)
      // 计算文件哈希
      setFileHash(t('flash.calculating_hash'));
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const hash = await invoke<string>('get_file_hash', { path });
        setFileHash(hash);
      } catch (error) {
        logService.error("Failed to calculate hash:", 'ImageFlashCard', error);
        setFileHash(t('flash.hash_error'));
      }
    }
  };

  const handleFlashStart = () => {
    if (!selectedFilePath || !selectedPartition) return;
    if (!checkMode()) return;
    setIsConfirmed(false); // 重置确认状态
    setShowConfirmDialog(true);
  };

  const handleFlashConfirm = async () => {
    if (!device || !selectedFilePath || !selectedPartition) return;

    const passed = await verifySecurityAction("fastbootFlash", `Fastboot 分区刷入 (${selectedPartition})`);
    if (!passed) {
      return;
    }
    
    setShowConfirmDialog(false);
    setIsFlashing(true);
    setFlashing(true); // 设置全局刷写状态
    setFlashStatus("preparing");
    setProgress(0);
    setFlashLog(t('flash.log_preparing'));
    
    // 保存原始的自动检测状态，并关闭自动检测
    setOriginalAutoDetect(config.autoDetectDevices);
    if (config.autoDetectDevices) {
      updateConfig({ autoDetectDevices: false });
    }

    try {
      // 实际刷入逻辑（fastboot）
      setFlashStatus("flashing");
      setProgress(10);
      setFlashLog(prev => prev + t('flash.log_start', { 
        file: selectedFileName, 
        partition: selectedPartition, 
        mode: flashMode === 'ab' ? t('flash.mode_ab') : flashMode === 'a' ? t('flash.mode_a') : flashMode === 'b' ? t('flash.mode_b') : t('flash.mode_direct') 
      }));

      // 可选：检查 fastboot 可用
      try {
        const chk = await deviceService.checkFastbootAvailability();
        if (!chk.success) {
          setFlashLog(prev => prev + `${t('flash.log_fastboot_unavailable')}: ${chk.error || chk.output}\n`);
        }
      } catch (_) {
        // ignore fastboot availability check error
      }

      // 计算目标分区列表
      const targets: string[] = (() => {
        if (flashMode === 'ab') return [`${selectedPartition}_a`, `${selectedPartition}_b`];
        if (flashMode === 'a') return [`${selectedPartition}_a`];
        if (flashMode === 'b') return [`${selectedPartition}_b`];
        return [selectedPartition]; // direct
      })();

      let overallSuccess = true;
      for (let i = 0; i < targets.length; i++) {
        const target = targets[i];
        setFlashLog(prev => prev + t('flash.log_flashing_target', { target }));
        const stepStart = 10 + Math.floor((80 / targets.length) * i);
        setProgress(stepStart);

        const result = await deviceService.fastbootFlashImage(
          device.serial,
          selectedFilePath,
          target
        );

        setFlashLog(prev => prev + (result.output || "") + "\n");
        if (!result.success) {
          overallSuccess = false;
          setFlashLog(prev => prev + t('flash.log_flash_failed', { target, error: result.error || t('unlock.unknown_error') }));
          // A/B 同时模式下，若一个失败，继续尝试后续目标，但最终判定失败
        }
      }

      setProgress(100);
      if (overallSuccess) {
        setFlashStatus("success");
        setFlashLog(prev => prev + t('flash.log_all_success'));
      } else {
        setFlashStatus("error");
        setFlashLog(prev => prev + t('flash.log_error_check'));
      }
      
    } catch (error) {
      setFlashStatus("error");
      setFlashLog(prev => prev + t('flash.log_failed', { error }));
    } finally {
      setIsFlashing(false);
      setFlashing(false); // 清除全局刷写状态
      // 恢复原始的自动检测状态
      if (originalAutoDetect) {
        updateConfig({ autoDetectDevices: true });
      }
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  // 检查是否非 A/B 设备
  const isNonAbDevice = device?.fastbootVariables && 
    (device.fastbootVariables['slot-count'] !== '2' && device.fastbootVariables['(bootloader) slot-count'] !== '2');

  return (
    <>
      <Card className={styles.card}>
        
        <div className={styles.content}>
          {/* 文件选择与分区选择合并 */}
          <div className={styles.section}>
            <div className={styles.inputRow}>
              {/* Step 1: 文件选择 */}
              <div>
                <Text weight="semibold">{t('flash.step1_title')}</Text>
                <div className={styles.fileSection}>
                  <div className={styles.fileInput}>
                    <Button
                      appearance="outline"
                      icon={<Document24Regular />}
                      onClick={handleFileSelect}
                      disabled={isFlashing}
                      style={{ width: '100%' }}
                    >
                      {selectedFileName || t('flash.select_file_btn')}
                    </Button>
                  </div>
                </div>
              </div>

              {/* Step 2: 分区选择 */}
              <div>
                <Text weight="semibold">{t('flash.step2_title')}</Text>
                <Field style={{ margin: 0 }}>
                  <Combobox
                    freeform
                    placeholder={t('flash.select_partition_placeholder')}
                    value={selectedPartition}
                    onOptionSelect={(_, data) => setSelectedPartition(data.optionValue || "")}
                    onChange={(e) => setSelectedPartition(e.target.value)}
                    disabled={isFlashing}
                    style={{ minWidth: 'auto' }}
                  >
                    {partitions.map((partition) => (
                      <Option key={partition.value} value={partition.value}>
                        {partition.label}
                      </Option>
                    ))}
                  </Combobox>
                </Field>
              </div>
            </div>

            {selectedFilePath && (
              <div className={styles.fileInfo}>
                <div><strong>{t('flash.file_path')}</strong> {selectedFilePath}</div>
                <div style={{ color: "var(--colorNeutralForeground3)" }}>
                  <strong>{t('flash.hash_label')}</strong> {fileHash || "未计算"}
                </div>
              </div>
            )}
          </div>

          {/* 刷入模式 */}
          <div className={styles.section}>
            <Text weight="semibold">{t('flash.step3_title')}</Text>
            <RadioGroup
              value={flashMode}
              onChange={(_, data) => setFlashMode((data.value as 'ab' | 'a' | 'b' | 'direct'))}
            >
              <Radio value="ab" label={t('flash.mode_ab')} disabled={isFlashing || !!isNonAbDevice} />
              <Radio value="a" label={t('flash.mode_a')} disabled={isFlashing || !!isNonAbDevice} />
              <Radio value="b" label={t('flash.mode_b')} disabled={isFlashing || !!isNonAbDevice} />
              <Radio value="direct" label={t('flash.mode_direct')} disabled={isFlashing} />
            </RadioGroup>
            {isNonAbDevice && (
              <Text size={200} style={{ color: "var(--colorNeutralForeground3)", marginTop: "4px" }}>
                {t('flash.ab_not_supported_hint')}
              </Text>
            )}
          </div>

          {/* 刷入进度 */}
          {flashStatus !== "idle" && (
            <div className={styles.section}>
              <Text weight="semibold">{t('flash.progress_title')}</Text>
              <div className={styles.progressSection}>
                <ProgressBar value={progress / 100} />
                <Text size={300}>{progress}%</Text>
              </div>
            </div>
          )}

          {/* 日志输出 */}
          {flashLog && (
            <div className={styles.section}>
              <Text weight="semibold">{t('flash.log_title')}</Text>
              <div className={styles.logOutput}>
                {flashLog}
              </div>
            </div>
          )}

        </div>

        {/* 底部操作行 */}
        <div className={styles.bottomActions}>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <Button
              appearance="subtle"
              icon={<Info24Regular />}
              onClick={() => {
                import('@tauri-apps/plugin-shell').then(({ open: openShell }) => {
                  openShell('https://admt.lacs.cc/guide/flash-image').catch(() => {
                    window.open('https://admt.lacs.cc/guide/flash-image', '_blank');
                  });
                }).catch(() => {
                  window.open('https://admt.lacs.cc/guide/flash-image', '_blank');
                });
              }}
            >
              刷机教程
            </Button>
          </div>

          <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
            {(!selectedFilePath || !selectedPartition) && (
              <Text size={200} style={{ color: "var(--colorNeutralForegroundDisabled)" }}>
                请先选择文件和分区
              </Text>
            )}
            <Button
              appearance="primary"
              style={(!selectedFilePath || !selectedPartition || isFlashing) ? {} : { 
                  backgroundColor: "var(--colorPaletteRedBackground3)",
                  color: "white",
                  borderColor: "var(--colorPaletteRedBorderActive)"
              }}
              icon={<Play24Regular />}
              onClick={handleFlashStart}
              disabled={!selectedFilePath || !selectedPartition || isFlashing}
              size="large"
            >
              {isFlashing ? t('flash.flashing_btn') : t('flash.start_flash_btn')}
            </Button>
          </div>
        </div>
      </Card>

      {/* 确认对话框 */}
      <Dialog open={showConfirmDialog} onOpenChange={(_, data) => setShowConfirmDialog(data.open)}>
        <DialogSurface>
          <DialogTitle>{t('flash.confirm_dialog_title')}</DialogTitle>
          <DialogContent>
            <DialogBody>
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <ShieldTask24Regular style={{ color: "var(--colorPaletteRedForeground1)", fontSize: "24px" }} />
                  <Text weight="semibold" size={400}>{t('flash.confirm_dialog_desc')}</Text>
                </div>
                
                <div style={{ padding: "12px 14px", backgroundColor: "var(--colorNeutralBackground2)", borderRadius: "var(--admt-radius-panel)", border: "1px solid var(--colorNeutralStroke2)", display: "flex", flexDirection: "column", gap: "6px", fontSize: "13px" }}>
                  <div><strong>{t('flash.device_label')}</strong> {device?.properties?.model || t('mirror.unknown_device')} ({device?.serial || t('mirror.unknown_device')})</div>
                  <div><strong>{t('flash.file_label')}</strong> {selectedFileName || '未选择'}</div>
                  <div><strong>{t('flash.partition_label')}</strong> {partitions.find(p => p.value === selectedPartition)?.label}</div>
                  <div><strong>{t('flash.mode_label')}</strong> {flashMode === 'ab' ? t('flash.mode_ab') : flashMode === 'a' ? t('flash.mode_a') : flashMode === 'b' ? t('flash.mode_b') : t('flash.mode_direct')}</div>
                </div>

                <Checkbox 
                  checked={isConfirmed}
                  onChange={(_, data) => setIsConfirmed(data.checked === true)}
                  label={t('flash.confirm_backup_checkbox')}
                  style={{ marginTop: "4px" }}
                />
              </div>
            </DialogBody>
          </DialogContent>
          <DialogActions>
            <Button appearance="secondary" onClick={() => setShowConfirmDialog(false)}>
              {t('common.cancel')}
            </Button>
            <Button 
              appearance="primary" 
              onClick={handleFlashConfirm}
              disabled={!isConfirmed} // 必须勾选才能点击
              style={isConfirmed ? { backgroundColor: "var(--colorPaletteRedBackground3)" } : {}}
            >
              {t('flash.confirm_btn')}
            </Button>
          </DialogActions>
        </DialogSurface>
      </Dialog>
    </>
  );
};

export default ImageFlashCard;
