/*
FastbootCommandCard.tsx
这是 Fastboot 命令面板组件
*/
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  makeStyles,
  Text,
  Card,
  Field,
  Input,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogBody,
  DialogSurface,
  DialogActions,
} from "@fluentui/react-components";
import {
  Play24Regular,
  Delete24Regular,
  Copy24Regular,
  Search24Regular,
  ChevronDown24Regular,
} from "@fluentui/react-icons";
import { useDeviceStore } from "../../stores/deviceStore";
import { useDeviceService } from "../../services/deviceService";
import { useTranslation } from "react-i18next";
import { logService } from "../../services/logService";
import { verifySecurityAction } from "../Common/SecurityVerificationDialog";

const useStyles = makeStyles({
  container: {
    height: "100%",
    overflow: "auto",
  },
  mainCard: {
    height: "100%",
    display: "flex",
    flexDirection: "column",
    overflow: 'hidden',
  },
  cardContent: {
    display: "flex",
    flexDirection: "column",
    height: "100%",
    gap: "16px",
  },
  controlsSection: {
    height: "20%",
    minHeight: "100px",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    overflow: "hidden",
  },
  topControlsRow: {
    display: "flex",
    gap: "12px",
    alignItems: "flex-end",
    flexShrink: 0,
  },
  commandInputContainer: {
    flex: 1,
    display: "flex",
    gap: "8px",
  },
  commandInputField: {
    flex: 1,
  },
  quickCommandButton: {
    whiteSpace: "nowrap",
  },
  searchAndActionsRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexShrink: 0,
  },
  searchContainer: {
    flex: 1,
    maxWidth: "400px",
  },
  actionButtons: {
    display: "flex",
    gap: "8px",
  },
  outputSection: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    minHeight: "300px",
  },
  outputContainer: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    border: "1px solid var(--colorNeutralStroke2)", 
    borderRadius: "var(--admt-radius-fine)",
    overflow: "hidden",
  },
  outputContent: {
    flex: 1,
    overflow: "auto",
    padding: "8px",
    backgroundColor: "var(--colorNeutralBackground1)",
    '& pre': {
      margin: 0,
      fontFamily: '"Cascadia Code", Consolas, monospace',
      fontSize: '13px',
      lineHeight: '1.5',
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-word',
    }
  },
  dialogBody: {
    maxHeight: "60vh",
    overflowY: "auto",
  },
  categoryHeader: {
    padding: "8px 12px",
    backgroundColor: "var(--colorNeutralBackground2)",
    fontWeight: "600",
    fontSize: "14px",
    marginBottom: "8px",
    borderRadius: "var(--admt-radius-fine)",
  },
  commandGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
    gap: "8px",
    padding: "8px 0",
  },
  commandItem: {
    padding: "10px 12px",
    border: "1px solid var(--colorNeutralStroke2)",
    borderRadius: "var(--admt-radius-fine)",
    cursor: "pointer",
    '&:hover': {
      backgroundColor: "var(--colorNeutralBackground2)",
    },
  },
  searchMatchesInfo: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
});

// 添加全局样式来支持高亮显示
const globalStyles = `
  .highlighted-text {
    background-color: #ffff00;
    color: #000000;
    font-weight: bold;
  }
  .current-match {
    background-color: #ff6b35;
    color: #ffffff;
    font-weight: bold;
    box-shadow: 0 0 4px rgba(255, 107, 53, 0.5);
  }
`;

// 注入全局样式
if (typeof document !== 'undefined') {
  const styleElement = document.createElement('style');
  styleElement.textContent = globalStyles;
  if (!document.head.querySelector('style[data-highlight-styles]')) {
    styleElement.setAttribute('data-highlight-styles', 'true');
    document.head.appendChild(styleElement);
  }
}

// Get quick commands helper
const getCategorizedQuickCommands = (t: any) => [
  {
    category: t("fastboot.cat_device_info"),
    commands: [
      { label: t("fastboot.cmd_list_devices"), command: "devices" },
      { label: t("fastboot.cmd_getvar_all"), command: "getvar all" },
      { label: t("fastboot.cmd_oem_device_info"), command: "oem device-info" },
      { label: t("fastboot.cmd_version_baseband"), command: "getvar version-baseband" },
    ]
  },
  {
    category: t("fastboot.cat_flash_ops"),
    commands: [
      { label: t("fastboot.cmd_erase_userdata"), command: "erase userdata" },
      { label: t("fastboot.cmd_erase_cache"), command: "erase cache" },
      { label: t("fastboot.cmd_format_userdata"), command: "format userdata" },
    ]
  },
  {
    category: t("fastboot.cat_unlock_boot"),
    commands: [
      { label: t("fastboot.cmd_oem_unlock"), command: "oem unlock" },
      { label: t("fastboot.cmd_oem_lock"), command: "oem lock" },
    ]
  }
];

// 扁平化所有命令以便搜索
const getAllCommands = (t: any) => {
  return getCategorizedQuickCommands(t).flatMap(category => 
    category.commands.map(cmd => ({ ...cmd, category: category.category }))
  );
};

/** HTML 实体转义，用于把不可信的命令输出安全地放进 dangerouslySetInnerHTML */
const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      default: return '&#39;';
    }
  });

const FastbootCommandCard: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { selectedDevice } = useDeviceStore();
  const { deviceService } = useDeviceService();
  
  const categorizedQuickCommands = useMemo(() => getCategorizedQuickCommands(t), [t]);
  
  const [command, setCommand] = useState("");
  const [output, setOutput] = useState("");
  const [isExecuting, setIsExecuting] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [currentMatchIndex, setCurrentMatchIndex] = useState(0);
  const [isQuickCommandDialogOpen, setIsQuickCommandDialogOpen] = useState(false);
  const [dialogSearchTerm, setDialogSearchTerm] = useState("");

  const outputRef = useRef<HTMLPreElement>(null);

  // 处理对话框打开状态变化的函数
  const handleDialogOpenChange = (isOpen: boolean) => {
    setIsQuickCommandDialogOpen(isOpen);
  };

  // 计算匹配项数量和位置
  const searchMatches = useMemo<Array<{index: number, text: string, length: number}>>(() => {
    if (!searchTerm.trim() || !output) {
      return [];
    }
    const regex = new RegExp(searchTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const matches = [];
    let match;
    while ((match = regex.exec(output)) !== null) {
      matches.push({
        index: match.index,
        text: match[0],
        length: match[0].length
      });
    }
    return matches;
  }, [output, searchTerm]);

  // 处理搜索高亮显示
  // output 由用户输入的命令 + 设备回显拼接而成，属于不可信内容。
  // 按原始 output 分段切片、每段单独 HTML 转义后再拼接 <mark>，
  // 既避免转义后 match.index 错位，也保证设备回显无法注入 HTML。
  const highlightedOutput = useMemo(() => {
    if (!output) return '';
    if (!searchTerm.trim() || searchMatches.length === 0) {
      return escapeHtml(output);
    }

    let html = '';
    let cursor = 0;
    searchMatches.forEach((match, index) => {
      const start = match.index;
      const end = start + match.length;
      if (start < cursor || end > output.length) return;

      html += escapeHtml(output.slice(cursor, start));
      const className = index === currentMatchIndex ? 'current-match' : 'highlighted-text';
      const id = index === currentMatchIndex ? 'current-search-match' : `search-match-${index}`;
      html += `<mark class="${className}" id="${id}">${escapeHtml(output.slice(start, end))}</mark>`;
      cursor = end;
    });
    html += escapeHtml(output.slice(cursor));
    return html;
  }, [output, searchTerm, searchMatches, currentMatchIndex]);

  // 搜索导航功能
  const navigateToMatch = useCallback(() => {
    if (searchMatches.length === 0) return;

    // 循环导航到下一个匹配项
    const nextIndex = (currentMatchIndex + 1) % searchMatches.length;
    setCurrentMatchIndex(nextIndex);

    // 滚动到当前匹配项
    setTimeout(() => {
      const currentElement = document.getElementById('current-search-match');
      if (currentElement && outputRef.current) {
        currentElement.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
          inline: 'nearest'
        });
      }
    }, 100);
  }, [searchMatches.length, currentMatchIndex]);

  // 重置搜索状态
  const resetSearch = useCallback(() => {
    setCurrentMatchIndex(0);
  }, []);

  // 当搜索词改变时重置索引
  useEffect(() => {
    resetSearch();
  }, [searchTerm, resetSearch]);

  // 执行命令的通用函数
  const executeCommand = async (cmd: string) => {
    // Clear output immediately when starting new command
    setOutput("");
    setCommand(cmd);
    
    if (!cmd.trim() || !selectedDevice) return;

    // 擦除/格式化属于 ProtectedActions.wipeDevice，必须走用户配置的二次验证
    if (/^(erase|format)\b/i.test(cmd.trim())) {
      const passed = await verifySecurityAction("wipeDevice", `fastboot ${cmd.trim()}`);
      if (!passed) {
        setOutput(`已取消：安全验证未通过，未执行 fastboot ${cmd.trim()}`);
        return;
      }
    }

    setIsExecuting(true);

    try {
      logService.info(`执行命令: ${cmd}`, "FastbootCommandCard", { serial: selectedDevice.serial });

      const parts = cmd.trim().split(" ");
      const commandName = parts[0];
      const args = parts.slice(1);

      const result = await deviceService.executeFastbootCommand(
        selectedDevice.serial,
        commandName,
        args,
        30
      );

      const timestamp = new Date().toLocaleTimeString();
      const newOutput = `[${timestamp}] $ fastboot -s ${selectedDevice.serial} ${cmd}\n`;

      if (result.success) {
        setOutput(newOutput + result.output + "\n\n");
      } else {
        setOutput(newOutput + t('fastboot.exec_error', { error: result.error || t('command_panel.exec_failed') }) + "\n\n");
      }
    } catch (error) {
      const timestamp = new Date().toLocaleTimeString();
      const errorText = `[${timestamp}] ` + t('fastboot.exec_error', { error }) + "\n\n";
      logService.error(`命令执行异常: ${cmd}`, "FastbootCommandCard", { error: String(error) });
      setOutput(errorText);
    } finally {
      setIsExecuting(false);
    }
  };

  // 处理快捷命令选择
  const handleQuickCommandSelect = (cmd: string) => {
    setIsQuickCommandDialogOpen(false);
    executeCommand(cmd);
  };

  const clearOutput = () => {
    setOutput("");
  };

  const copyOutput = () => {
    navigator.clipboard.writeText(output);
  };

  // 根据搜索词过滤快捷命令
  const getFilteredCommands = () => {
    if (!dialogSearchTerm.trim()) {
      return categorizedQuickCommands;
    }
    
    const lowerSearch = dialogSearchTerm.toLowerCase();
    const filteredCategories = [];
    
    for (const category of categorizedQuickCommands) {
      const filteredCommands = category.commands.filter(cmd => 
        cmd.label.toLowerCase().includes(lowerSearch) || 
        cmd.command.toLowerCase().includes(lowerSearch)
      );
      
      if (filteredCommands.length > 0) {
        filteredCategories.push({
          ...category,
          commands: filteredCommands
        });
      }
    }
    
    return filteredCategories;
  };

  return (
    <div className={styles.container}>
      <Card className={styles.mainCard}>
        <div className={styles.cardContent}>
          {/* 上部分：控制区域 */}
          <div className={styles.controlsSection}>
            {/* 命令输入和快捷命令按钮 */}
            <div className={styles.topControlsRow}>
              <div className={styles.commandInputContainer}>
                <div className={styles.commandInputField}>
                  <Field  style={{ marginBottom: 0 }}>
                    <Input
                      value={command}
                      onChange={(_, data) => setCommand(data.value)}
                      placeholder={t('fastboot.command_placeholder')}
                      disabled={!selectedDevice || isExecuting}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          executeCommand(command);
                        }
                      }}
                    />
                  </Field>
                </div>
                <Button
                  appearance="primary"
                  icon={<Play24Regular />}
                  onClick={() => executeCommand(command)}
                  disabled={!selectedDevice || isExecuting || !command.trim()}
                  style={{ alignSelf: "flex-end", marginBottom: "8px" }}
                >
                  {isExecuting ? t('fastboot.executing') : t('command_panel.execute')}
                </Button>
              </div>
              <Button
                className={styles.quickCommandButton}
                icon={<ChevronDown24Regular />}
                onClick={() => setIsQuickCommandDialogOpen(true)}
                disabled={!selectedDevice || isExecuting}
                style={{ alignSelf: "flex-end", marginBottom: "8px" }}
              >
                {t('fastboot.quick_commands')}
              </Button>
            </div>

            {/* 搜索框和操作按钮 */}
            <div className={styles.searchAndActionsRow}>
              <div className={styles.searchContainer}>
                <Input
                  placeholder={t('fastboot.search_output')}
                  value={searchTerm}
                  onChange={(_, data) => setSearchTerm(data.value)}
                  contentBefore={<Search24Regular />}
                  disabled={!output}
                />
              </div>
              <div className={styles.actionButtons}>
                {searchTerm && searchMatches.length > 0 && (
                  <div className={styles.searchMatchesInfo}>
                    <Text size={200}>
                      {t('command_panel.matches_found', { count: searchMatches.length })}
                    </Text>
                    <Button
                      appearance="subtle"
                      size="small"
                      onClick={navigateToMatch}
                      disabled={!searchTerm || searchMatches.length === 0}
                    >
                      {t('command_panel.next_match')}
                    </Button>
                  </div>
                )}
                <Button
                  appearance="subtle"
                  icon={<Copy24Regular />}
                  onClick={copyOutput}
                  disabled={!output}
                  title={t('command_panel.copy_output')}
                />
                <Button
                  appearance="subtle"
                  icon={<Delete24Regular />}
                  onClick={clearOutput}
                  disabled={!output}
                  title={t('command_panel.clear_output')}
                />
              </div>
            </div>
          </div>

          {/* 下部分：输出区域 */}
          <div className={styles.outputSection}>
            <div className={styles.outputContainer}>
              <div className={styles.outputContent}>
                <pre
                  ref={outputRef}
                  dangerouslySetInnerHTML={{
                    __html: highlightedOutput || `<span style="color: #888">${escapeHtml(String(t('fastboot.output_placeholder')))}</span>`
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* 快捷命令选择对话框 */}
      <Dialog
        open={isQuickCommandDialogOpen}
        onOpenChange={(event, data) => handleDialogOpenChange(data.open)}
        modalType="modal"
      >
        <DialogSurface>
          <DialogBody>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <DialogTitle>{t('fastboot.select_quick_command')}</DialogTitle>
              <Button 
                appearance="subtle" 
                size="small" 
                onClick={(e) => {
                  e.stopPropagation();
                  setIsQuickCommandDialogOpen(false);
                }}
              >
                ×
              </Button>
            </div>
            
            <DialogContent className={styles.dialogBody}>
              <Input
                placeholder={t('command_panel.search_commands')}
                value={dialogSearchTerm}
                onChange={(_, data) => setDialogSearchTerm(data.value)}
                contentBefore={<Search24Regular />}
                style={{ marginBottom: "16px" }}
              />
              {getFilteredCommands().map((category, categoryIndex) => (
                <div key={categoryIndex} style={{ marginBottom: "20px" }}>
                  <div className={styles.categoryHeader}>{category.category}</div>
                  <div className={styles.commandGrid}>
                    {category.commands.map((cmd, cmdIndex) => (
                      <div
                        key={cmdIndex}
                        className={styles.commandItem}
                        onClick={() => handleQuickCommandSelect(cmd.command)}
                      >
                        <Text weight="medium" style={{ marginBottom: "4px" }}>{cmd.label}</Text>
                        <Text size={200} style={{ color: "var(--colorNeutralForeground3)" }}>
                          {cmd.command}
                        </Text>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </DialogContent>
            
            <DialogActions>
              <Button onClick={() => setIsQuickCommandDialogOpen(false)}>{t('common.close')}</Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
};

export default FastbootCommandCard;
