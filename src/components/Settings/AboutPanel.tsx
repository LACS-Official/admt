import React, { useState, useEffect } from 'react';
import { versionManager, useVersionInfo } from '../../utils/versionManager';
import { admtLogo128 } from "../../assets/icons";
import { lacsbgIcon } from "../../assets/icons";
import VersionChecker from "../Common/VersionChecker";
import ChangelogDialog from "../Common/ChangelogDialog";
import { invoke } from "@tauri-apps/api/core";
import { getVersion as getTauriAppVersion } from "@tauri-apps/api/app";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { useThemeStore } from "../../stores/themeStore";
import { useAppStore } from "../../stores/appStore";
import { runEnvironmentDoctor, type DoctorReport } from "../../services/environmentDoctorService";

import {makeStyles, Text, Card, Button, Dialog, DialogSurface, DialogTitle, DialogBody, DialogContent, DialogActions, Spinner, shorthands, Badge} from "@fluentui/react-components";
import {Heart24Regular, Code24Regular, Globe24Regular, Person24Regular, ArrowUpload24Regular, BookOpen24Regular, Chat24Regular, Map24Regular, Open20Regular, CheckmarkCircle20Regular, Desktop24Regular, Shield24Regular, People24Regular, Warning24Regular, Copy20Regular, CheckmarkCircle24Regular} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import DonationPanel from "./DonationPanel";
import { logService } from '../../services/logService';


const useStyles = makeStyles({
  container: {
    padding: "4px 8px 24px 8px",
    height: "100%",
    overflow: "auto",
    backgroundColor: "transparent",
  },
  content: {
    display: "flex",
    flexDirection: "column",
    gap: "18px",
    maxWidth: "1000px",
    margin: "0 auto",
  },
  topGrid: {
    display: "grid",
    gridTemplateColumns: "1.3fr 0.9fr",
    gap: "16px",
    "@media (max-width: 860px)": {
      gridTemplateColumns: "1fr",
    },
  },
  // Hero section (About App)
  heroCard: {
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    boxShadow: "0 4px 20px -2px rgba(0, 0, 0, 0.03), 0 2px 6px -1px rgba(0, 0, 0, 0.02)",
    backgroundColor: "var(--colorNeutralBackground1)",
    padding: "20px 22px",
  },
  heroContent: {
    display: "flex",
    flexDirection: "row",
    gap: "20px",
    alignItems: "center",
    "@media (max-width: 600px)": {
      flexDirection: "column",
      textAlign: "center",
    },
  },
  appLogo: {
    width: "72px",
    height: "72px",
    borderRadius: "var(--admt-radius-card)",
    boxShadow: "0 6px 20px -4px rgba(0, 0, 0, 0.12)",
    flexShrink: 0,
  },
  heroInfo: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    flex: 1,
  },
  titleRow: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexWrap: "wrap",
  },
  versionPill: {
    borderRadius: "var(--admt-radius-pill)",
    fontWeight: 600,
    fontSize: "12px",
    padding: "2px 10px",
  },
  heroButtonGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
    gap: "8px",
    marginTop: "12px",
  },
  pillButton: {
    borderRadius: "var(--admt-radius-pill)",
    height: "34px",
    fontWeight: 500,
    fontSize: "13px",
    transition: "all 0.15s ease",
    ":hover": {
      transform: "translateY(-1px)",
    },
  },

  // Team side card
  teamCard: {
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    boxShadow: "0 4px 20px -2px rgba(0, 0, 0, 0.03), 0 2px 6px -1px rgba(0, 0, 0, 0.02)",
    backgroundColor: "var(--colorNeutralBackground1)",
    padding: "18px 20px",
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    gap: "12px",
    position: "relative",
    overflow: "hidden",
  },
  // 领创工作室 logo 作为整卡背景水印：低透明度 + 置底右侧，避让文字内容
  teamWatermark: {
    position: "absolute",
    inset: 0,
    backgroundImage: `url(${lacsbgIcon})`,
    backgroundRepeat: "no-repeat",
    // 100% 是「图右缘贴卡片右缘」的极限位置，再叠加 40px 让水印整体继续右移
    // （图宽 120% 时左侧仍有约 20% 溢出，即使右移 40px 也不会露出卡片底色）
    backgroundPosition: "calc(100% + 40px) 55%",
    backgroundSize: "120%",
    opacity: 0.14,
    filter: "saturate(0.85)",
    pointerEvents: "none",
    userSelect: "none",
    zIndex: 0,
  },
  teamWatermarkDark: {
    opacity: 0.18,
  },
  teamBody: {
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    gap: "12px",
    flex: 1,
    position: "relative",
    zIndex: 1,
  },
  teamHeader: {
    display: "flex",
    alignItems: "center",
    gap: "14px",
  },
  teamButtons: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "8px",
    marginTop: "auto",
  },

  // Specs & Environment Bento Card (High information density)
  specsCard: {
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    boxShadow: "0 4px 20px -2px rgba(0, 0, 0, 0.03), 0 2px 6px -1px rgba(0, 0, 0, 0.02)",
    backgroundColor: "var(--colorNeutralBackground1)",
    padding: "18px 20px",
  },
  specsHeader: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    marginBottom: "14px",
  },
  specsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
    gap: "12px",
  },
  specItem: {
    padding: "10px 14px",
    backgroundColor: "var(--colorNeutralBackground2)",
    borderRadius: "var(--admt-radius-panel)",
    border: "1px solid var(--colorNeutralStroke2)",
    display: "flex",
    flexDirection: "column",
    gap: "3px",
  },
  specLabel: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground3)",
    textTransform: "uppercase",
    letterSpacing: "0.03em",
    fontWeight: 600,
  },
  specValue: {
    fontSize: "13px",
    fontWeight: 600,
    color: "var(--colorNeutralForeground1)",
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  specsActions: {
    marginLeft: "auto",
  },
  duoGrid: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "16px",
    "@media (max-width: 860px)": {
      gridTemplateColumns: "1fr",
    },
  },
  // 中卡片区：运行环境 / 环境体检 / 贡献者墙 一排摘要卡
  miniGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
    gap: "16px",
  },
  miniCard: {
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    boxShadow: "0 4px 20px -2px rgba(0, 0, 0, 0.03), 0 2px 6px -1px rgba(0, 0, 0, 0.02)",
    backgroundColor: "var(--colorNeutralBackground1)",
    padding: "16px 18px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    minHeight: "128px",
  },
  miniCardClickable: {
    cursor: "pointer",
    transition: "transform 0.18s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.18s ease, border-color 0.18s ease",
    "&:hover": {
      transform: "translateY(-2px)",
      ...shorthands.borderColor("var(--colorBrandStroke1)"),
      boxShadow: "0 8px 20px -6px rgba(0, 0, 0, 0.12)",
    },
  },
  miniHead: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
  miniOpenIcon: {
    marginLeft: "auto",
    color: "var(--colorNeutralForeground3)",
  },
  miniLine: {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: "10px",
    fontSize: "12px",
  },
  miniLineLabel: {
    color: "var(--colorNeutralForeground3)",
    flexShrink: 0,
  },
  miniLineValue: {
    color: "var(--colorNeutralForeground1)",
    fontWeight: 600,
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    textAlign: "right",
  },
  doctorDialogList: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  doctorRow: {
    display: "flex",
    gap: "10px",
    alignItems: "flex-start",
    padding: "10px 12px",
    backgroundColor: "var(--colorNeutralBackground2)",
    borderRadius: "var(--admt-radius-panel)",
    border: "1px solid var(--colorNeutralStroke2)",
  },
  doctorRowBody: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    flex: 1,
    minWidth: 0,
  },
  doctorSummary: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexWrap: "wrap",
    marginTop: "4px",
  },
  statusChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "3px 10px",
    borderRadius: "var(--admt-radius-pill)",
    fontSize: "12px",
    fontWeight: 600,
    backgroundColor: "var(--colorNeutralBackground2)",
    border: "1px solid var(--colorNeutralStroke2)",
  },
  contributorRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "8px",
    marginTop: "2px",
  },
  contributorAvatar: {
    width: "34px",
    height: "34px",
    borderRadius: "50%",
    border: "1px solid var(--colorNeutralStroke2)",
    cursor: "pointer",
    objectFit: "cover",
    backgroundColor: "var(--colorNeutralBackground2)",
    transition: "transform 0.15s ease, box-shadow 0.15s ease",
    selectors: {
      "&:hover": {
        transform: "translateY(-2px)",
        boxShadow: "0 4px 10px -2px rgba(0, 0, 0, 0.18)",
      },
    },
  },

  // Social/Community section
  communitySection: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  sectionHeader: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "0 4px",
  },
  headerLine: {
    height: "1px",
    flex: 1,
    backgroundColor: "var(--colorNeutralStroke2)",
  },
  socialGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
    gap: "10px",
  },
  socialTile: {
    height: "44px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "0 14px",
    borderRadius: "var(--admt-radius-panel)",
    border: "1px solid var(--colorNeutralStroke2)",
    backgroundColor: "var(--colorNeutralBackground1)",
    cursor: "pointer",
    transition: "all 0.18s cubic-bezier(0.16, 1, 0.3, 1)",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
      ...shorthands.borderColor("var(--colorBrandStroke1)"),
      transform: "translateY(-2px)",
      boxShadow: "0 6px 16px -4px rgba(0, 0, 0, 0.10)",
    },
  },
  socialTileLeft: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },

  // Dialog styles
  donationDialog: {
    width: "660px",
    maxWidth: "92vw",
    maxHeight: "85vh",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    boxShadow: "0 20px 48px -8px rgba(0, 0, 0, 0.24)",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    boxSizing: "border-box",
  },
  donationDialogBody: {
    display: "flex",
    flexDirection: "column",
    height: "100%",
    minHeight: 0,
    overflow: "hidden",
  },
  donationDialogContent: {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    paddingRight: "6px",
    "&::-webkit-scrollbar": {
      width: "5px",
    },
    "&::-webkit-scrollbar-thumb": {
      backgroundColor: "var(--colorNeutralStroke1)",
      borderRadius: "var(--admt-radius-control)",
    },
  },
  openSourceDialog: {
    maxWidth: "800px",
    maxHeight: "80vh",
    borderRadius: "var(--admt-radius-card)",
    border: "1px solid var(--colorNeutralStroke2)",
    boxShadow: "0 20px 48px -8px rgba(0, 0, 0, 0.24)",
  },
  openSourceGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
    gap: "10px",
    marginTop: "14px",
    overflow: "auto",
    maxHeight: "420px",
    paddingRight: "6px",
  },
  openSourceItem: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "12px 14px",
    borderRadius: "var(--admt-radius-panel)",
    backgroundColor: "var(--colorNeutralBackground2)",
    border: "1px solid var(--colorNeutralStroke2)",
  },
  openSourceName: {
    fontWeight: "600",
    marginBottom: "2px",
  },
  openSourceDesc: {
    fontSize: "12px",
    color: "var(--colorNeutralForeground2)",
  },
  openSourceLicense: {
    fontSize: "11px",
    color: "var(--colorBrandForeground1)",
    backgroundColor: "var(--colorBrandBackground2)",
    padding: "2px 8px",
    borderRadius: "var(--admt-radius-pill)",
    fontWeight: "600",
  },
});

const OPEN_SOURCE_PROJECTS = [
  { name: "Tauri", description: "Multi-platform desktop framework using Rust and Web", license: "MIT" },
  { name: "React", description: "用于构建用户界面的 JavaScript 库", license: "MIT" },
  { name: "Fluent UI v9", description: "Microsoft 现代化设计规范 React 组件库", license: "MIT" },
  { name: "Vite", description: "下一代极速前端工程构建工具", license: "MIT" },
  { name: "TypeScript", description: "具备静态类型系统的现代编程语言", license: "Apache-2.0" },
  { name: "ADB (Android Debug Bridge)", description: "Android 设备通信与调试核心组件", license: "Apache-2.0" },
  { name: "Fastboot", description: "Android 引导分区通信与刷写工具", license: "Apache-2.0" },
  { name: "Scrcpy", description: "Android 高性能低延迟屏幕镜像与控制工具", license: "Apache-2.0" },
  { name: "FFmpeg", description: "音视频流媒体编码解码工具集", license: "LGPL/GPL" },
  { name: "SDL2", description: "跨平台多媒体与底层输入控制库", license: "Zlib" },
];

const THANKS_PROJECTS = [
  {
    name: "Xiaomi HyperOS BootLoader Bypass",
    description: "Xiaomi HyperOS 社区解锁思路与工具参考",
    url: "https://github.com/MlgmXyysd/Xiaomi-HyperOS-BootLoader-Bypass",
    category: "Android Tools",
  },
  {
    name: "雪糕小豪, 酷安@24524599",
    description: "感谢社区大佬在工具设计与玩机思路上给予的灵感与支持",
    url: "https://b23.tv/ka645O6",
    category: "Community",
  },
];

const openUrl = (url: string) => {
  import('@tauri-apps/plugin-shell').then(({ open }) => {
    open(url).catch((error) => {
      logService.error('Failed to open URL:', 'AboutPanel', error);
      window.open(url, '_blank');
    });
  }).catch(() => {
    window.open(url, '_blank');
  });
};

interface ContributorInfo {
  login: string;
  avatarUrl: string;
  htmlUrl: string;
  contributions: number;
}

const GITHUB_CONTRIBUTORS_API = "https://api.github.com/repos/LACS-Official/admt/contributors?per_page=24";

const AboutPanel: React.FC = () => {
  const styles = useStyles();
  const { t } = useTranslation();
  const isDarkMode = useThemeStore((s) => s.isDarkMode);
  const setStatusBarMessage = useAppStore((s) => s.setStatusBarMessage);
  const [isOpenSourceDialogOpen, setIsOpenSourceDialogOpen] = useState(false);
  const [isThanksDialogOpen, setIsThanksDialogOpen] = useState(false);
  const [isDonationDialogOpen, setIsDonationDialogOpen] = useState(false);
  const [isChangelogOpen, setIsChangelogOpen] = useState(false);
  const [isEnvDialogOpen, setIsEnvDialogOpen] = useState(false);
  const { versionInfo, loading: versionLoading } = useVersionInfo();
  const [fullVersionString, setFullVersionString] = useState('');
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [triggerVersionCheck, setTriggerVersionCheck] = useState(false);
  const [diag, setDiag] = useState<Record<string, string> | null>(null);
  const [doctor, setDoctor] = useState<DoctorReport | null>(null);
  const [contributors, setContributors] = useState<ContributorInfo[]>([]);

  useEffect(() => {
    const loadVersionString = async () => {
      try {
        const fullVersion = await versionManager.getFullVersionString();
        setFullVersionString(`${fullVersion}`);
      } catch {
        try {
          setFullVersionString(`v${await getTauriAppVersion()}`);
        } catch {
          setFullVersionString('');
        }
      }
    };
    loadVersionString();
  }, [versionInfo]);

  // 运行环境诊断快照
  useEffect(() => {
    let cancelled = false;
    invoke<Record<string, string>>("get_diagnostic_info")
      .then((info) => { if (!cancelled) setDiag(info); })
      .catch((error) => logService.debug("读取诊断信息失败", "AboutPanel", error));
    return () => { cancelled = true; };
  }, []);

  // 环境体检后台静默运行（结果用于小卡摘要，详情在体检页）
  useEffect(() => {
    let cancelled = false;
    runEnvironmentDoctor()
      .then((report) => { if (!cancelled) setDoctor(report); })
      .catch((error) => logService.debug("环境体检失败", "AboutPanel", error));
    return () => { cancelled = true; };
  }, []);

  // GitHub 贡献者墙（失败则隐藏卡片，不打扰）
  useEffect(() => {
    let cancelled = false;
    tauriFetch(GITHUB_CONTRIBUTORS_API, { headers: { Accept: "application/vnd.github+json" } })
      .then(async (res) => {
        if (!res.ok) return [];
        const arr = await res.json();
        return Array.isArray(arr) ? arr : [];
      })
      .then((list) => {
        if (cancelled) return;
        setContributors(
          (list as Array<Record<string, unknown>>).map((c) => ({
            login: String(c.login ?? ""),
            avatarUrl: String(c.avatar_url ?? ""),
            htmlUrl: String(c.html_url ?? ""),
            contributions: Number(c.contributions ?? 0),
          })).filter((c) => c.login)
        );
      })
      .catch((error) => logService.debug("加载贡献者失败", "AboutPanel", error));
    return () => { cancelled = true; };
  }, []);

  const copyDiagnostics = async () => {
    if (!diag) return;
    const text = Object.entries(diag).map(([k, v]) => `${k}: ${v}`).join("\n");
    try {
      await navigator.clipboard.writeText(`${text}\nua: ${navigator.userAgent}`);
      setStatusBarMessage({ type: "success", message: t("settings.diag_copied") });
    } catch {
      setStatusBarMessage({ type: "error", message: t("companion.err_clipboard_write") });
    }
  };

  const copyVersion = async () => {
    const v = fullVersionString || (versionInfo?.version ?? "");
    if (!v) return;
    try {
      await navigator.clipboard.writeText(v);
      setStatusBarMessage({ type: "success", message: t("settings.version_copied") });
    } catch {
      /* 忽略 */
    }
  };

  const handleCheckUpdate = () => {
    setIsCheckingUpdate(true);
    setTriggerVersionCheck(prev => !prev);
  };

  const handleUpdateCheckComplete = () => {
    setIsCheckingUpdate(false);
  };

  const links = {
    userManual: "https://admt.lacs.cc/docs",
    feedback: "https://github.com/LACS-Official/admt/issues",
    otherapps: "https://www.lacs.cc/#projects",
    officialWebsite: "https://www.lacs.cc",
    officialADMTWeb: "https://admt.lacs.cc",
    officialGroup: "https://www.lacs.cc/contact#qun-group",
    contact: "https://www.lacs.cc/contact",
    githubRepo: "https://github.com/LACS-Official/admt",
    privacyPolicy: "https://admt.lacs.cc/agreement#privacy",
    userAgreement: "https://admt.lacs.cc/agreement#user",
    dataCollection: "https://admt.lacs.cc/agreement#collection",
  };

  return (
    <div className={styles.container}>
      <div className={styles.content}>
        {/* --- Top Row: App Hero + Team Info --- */}
        <div className={styles.topGrid}>
          {/* Hero Card */}
          <Card className={styles.heroCard}>
            <div className={styles.heroContent}>
              <img src={admtLogo128} alt="appIcon" className={styles.appLogo} />

              <div className={styles.heroInfo}>
                <div className={styles.titleRow}>
                  <Text size={500} weight="bold">
                    {t('settings.app_name', '玩机管家')}
                  </Text>
                  <Badge
                    className={styles.versionPill}
                    appearance="tint"
                    color="brand"
                    onClick={copyVersion}
                    style={{ cursor: "pointer" }}
                    title={t("settings.version_copied")}
                  >
                    {versionLoading && !fullVersionString ? '…' : fullVersionString || '…'}
                  </Badge>
                </div>

                <Text size={200} style={{ color: "var(--colorNeutralForeground2)", marginTop: '4px' }}>
                  {t('settings.app_desc', '专为 Android 搞机打造的跨平台图形化全能管家')}
                </Text>

                <div className={styles.heroButtonGrid}>
                  <Button
                    appearance="primary"
                    size="small"
                    className={styles.pillButton}
                    icon={isCheckingUpdate ? <Spinner size="tiny" /> : <ArrowUpload24Regular />}
                    onClick={handleCheckUpdate}
                    disabled={isCheckingUpdate}
                  >
                    {isCheckingUpdate ? t('settings.checking_update') : t('settings.check_update')}
                  </Button>
                  <Button
                    appearance="subtle"
                    size="small"
                    className={styles.pillButton}
                    icon={<BookOpen24Regular />}
                    onClick={() => setIsChangelogOpen(true)}
                  >
                    {t('settings.view_changelog', '查看更新日志')}
                  </Button>
                  <Button
                    appearance="subtle"
                    size="small"
                    className={styles.pillButton}
                    icon={<Code24Regular />}
                    onClick={() => setIsOpenSourceDialogOpen(true)}
                  >
                    {t('settings.opensource_projects')}
                  </Button>
                  <Button
                    appearance="subtle"
                    size="small"
                    className={styles.pillButton}
                    icon={<CheckmarkCircle20Regular />}
                    onClick={() => setIsThanksDialogOpen(true)}
                  >
                    {t('settings.thanks_list')}
                  </Button>
                </div>
              </div>
            </div>

            <VersionChecker
              triggerCheck={triggerVersionCheck}
              onCheckUpdate={handleUpdateCheckComplete}
              onNoUpdate={handleUpdateCheckComplete}
              onError={handleUpdateCheckComplete}
            />
          </Card>

          {/* Team Side Card —— 领创工作室 logo 铺为卡片背景水印 */}
          <Card className={styles.teamCard}>
            <div
              className={`${styles.teamWatermark}${isDarkMode ? ` ${styles.teamWatermarkDark}` : ""}`}
              aria-hidden="true"
            />
            <div className={styles.teamBody}>
              <div className={styles.teamHeader}>
                <div>
                  <Text size={400} weight="bold">{t('settings.team_name')}</Text>
                </div>
              </div>

              <Text size={200} style={{ color: "var(--colorNeutralForeground2)" }}>
                {t('settings.team_desc')}
              </Text>

              <div className={styles.teamButtons}>
                <Button
                  appearance="outline"
                  size="small"
                  className={styles.pillButton}
                  icon={<Globe24Regular />}
                  onClick={() => openUrl(links.officialWebsite)}
                >
                  {t('settings.official_website')}
                </Button>
                <Button
                  appearance="subtle"
                  size="small"
                  className={styles.pillButton}
                  icon={<Map24Regular />}
                  onClick={() => openUrl(links.otherapps)}
                >
                  {t('settings.our_products')}
                </Button>
                <Button
                  appearance="outline"
                  size="small"
                  className={styles.pillButton}
                  icon={<Heart24Regular style={{ color: "var(--colorPaletteRedForeground1)" }} />}
                  onClick={() => setIsDonationDialogOpen(true)}
                >
                  {t('settings.donate_us')}
                </Button>
                <Button
                  appearance="subtle"
                  size="small"
                  className={styles.pillButton}
                  icon={<Person24Regular />}
                  onClick={() => openUrl(links.contact)}
                >
                  {t('settings.contact_us')}
                </Button>
              </div>
            </div>
          </Card>
        </div>

        {/* --- 中卡片一行：运行环境(含体检) + 政策与隐私 --- */}
        <div className={styles.duoGrid}>
          <Card
            className={`${styles.miniCard} ${styles.miniCardClickable}`}
            onClick={() => setIsEnvDialogOpen(true)}
            title={t('settings.card_click_hint')}
          >
            <div className={styles.miniHead}>
              <Desktop24Regular style={{ color: "var(--colorBrandForeground1)" }} />
              <Text size={300} weight="bold">{t('settings.env_card_title')}</Text>
              <Open20Regular className={styles.miniOpenIcon} />
            </div>
            {diag ? (
              <>
                <div className={styles.miniLine}>
                  <span className={styles.miniLineLabel}>{t('settings.spec_app_version')}</span>
                  <span className={styles.miniLineValue}>{diag.version}</span>
                </div>
                <div className={styles.miniLine}>
                  <span className={styles.miniLineLabel}>{t('settings.spec_system')}</span>
                  <span className={styles.miniLineValue} title={diag.osVersion}>{diag.osVersion || `${diag.platform} ${diag.arch}`}</span>
                </div>
                <div className={styles.miniLine}>
                  <span className={styles.miniLineLabel}>{t('settings.spec_webview')}</span>
                  <span className={styles.miniLineValue}>{diag.webview || '-'}</span>
                </div>
              </>
            ) : (
              <Spinner size="tiny" />
            )}
            <div className={styles.doctorSummary}>
              {!doctor ? (
                <Spinner size="tiny" label={t('settings.doctor_running')} />
              ) : doctor.healthy ? (
                <span className={styles.statusChip} style={{ color: "var(--colorPaletteLightGreenForeground1)" }}>
                  <CheckmarkCircle24Regular />
                  {t('settings.doctor_all_good')}
                </span>
              ) : (
                <>
                  {doctor.failCount > 0 && (
                    <span className={styles.statusChip} style={{ color: "var(--colorStatusDangerForeground1)" }}>
                      <Warning24Regular />
                      {t('settings.doctor_fail_count')} × {doctor.failCount}
                    </span>
                  )}
                  {doctor.warnCount > 0 && (
                    <span className={styles.statusChip} style={{ color: "var(--colorStatusWarningForeground1)" }}>
                      <Warning24Regular />
                      {t('settings.doctor_warn_count')} × {doctor.warnCount}
                    </span>
                  )}
                  <span className={styles.statusChip} style={{ color: "var(--colorPaletteLightGreenForeground1)" }}>
                    <CheckmarkCircle24Regular />
                    {t('settings.doctor_pass_count')} × {doctor.passCount}
                  </span>
                </>
              )}
            </div>
          </Card>

          <Card className={styles.miniCard}>
            <div className={styles.miniHead}>
              <Shield24Regular style={{ color: "var(--colorBrandForeground1)" }} />
              <Text size={300} weight="bold">{t('settings.policy_card_title')}</Text>
            </div>
            {[
              { label: t('legal.privacy_policy'), url: links.privacyPolicy },
              { label: t('legal.user_agreement'), url: links.userAgreement },
              { label: t('legal.data_collection'), url: links.dataCollection },
            ].map((item) => (
              <div
                key={item.url}
                className={styles.miniLine}
                style={{ cursor: "pointer", padding: "4px 2px" }}
                onClick={() => openUrl(item.url)}
                title={item.label}
              >
                <span className={styles.miniLineValue} style={{ textAlign: "left", fontFamily: "inherit" }}>
                  {item.label}
                </span>
                <Open20Regular style={{ color: "var(--colorNeutralForeground3)", flexShrink: 0 }} />
              </div>
            ))}
          </Card>
        </div>

        {contributors.length > 0 && (
          <Card className={styles.miniCard}>
            <div className={styles.miniHead}>
              <People24Regular style={{ color: "var(--colorBrandForeground1)" }} />
              <Text size={300} weight="bold">{t('settings.contributors_title')}</Text>
              <Text size={200} style={{ color: "var(--colorNeutralForeground3)", marginLeft: "4px" }}>
                {contributors.length}+
              </Text>
            </div>
            <div className={styles.contributorRow}>
              {contributors.map((c) => (
                <img
                  key={c.login}
                  className={styles.contributorAvatar}
                  src={c.avatarUrl}
                  alt={c.login}
                  title={`${c.login} · ${c.contributions} commits`}
                  onClick={() => openUrl(c.htmlUrl)}
                  loading="lazy"
                />
              ))}
            </div>
          </Card>
        )}

        {/* --- Community & Social Bento Chips --- */}
        <div className={styles.communitySection}>
          <div className={styles.sectionHeader}>
            <Text size={300} weight="semibold" style={{ color: "var(--colorNeutralForeground3)" }}>
              社区交流与支持
            </Text>
            <div className={styles.headerLine} />
          </div>

          <div className={styles.socialGrid}>
            <div className={styles.socialTile} onClick={() => openUrl(links.githubRepo)}>
              <div className={styles.socialTileLeft}>
                <Code24Regular style={{ color: "var(--colorNeutralForeground1)" }} />
                <Text size={200} weight="semibold">{t('settings.github_repo', 'GitHub 仓库')}</Text>
              </div>
              <Open20Regular style={{ color: "var(--colorNeutralForeground3)" }} />
            </div>

            <div className={styles.socialTile} onClick={() => openUrl(links.userManual)}>
              <div className={styles.socialTileLeft}>
                <BookOpen24Regular style={{ color: "var(--colorNeutralForeground1)" }} />
                <Text size={200} weight="semibold">{t('settings.user_manual')}</Text>
              </div>
              <Open20Regular style={{ color: "var(--colorNeutralForeground3)" }} />
            </div>

            <div className={styles.socialTile} onClick={() => openUrl(links.officialGroup)}>
              <div className={styles.socialTileLeft}>
                <Chat24Regular style={{ color: "var(--colorNeutralForeground1)" }} />
                <Text size={200} weight="semibold">{t('settings.official_group')}</Text>
              </div>
              <Open20Regular style={{ color: "var(--colorNeutralForeground3)" }} />
            </div>

            <div className={styles.socialTile} onClick={() => openUrl(links.feedback)}>
              <div className={styles.socialTileLeft}>
                <Heart24Regular style={{ color: "var(--colorPaletteRedForeground1)" }} />
                <Text size={200} weight="semibold">{t('settings.feedback')}</Text>
              </div>
              <Open20Regular style={{ color: "var(--colorNeutralForeground3)" }} />
            </div>
          </div>
        </div>
      </div>

      {/* 开源许可弹窗 */}
      <Dialog open={isOpenSourceDialogOpen} onOpenChange={(_, d) => setIsOpenSourceDialogOpen(d.open)}>
        <DialogSurface className={styles.openSourceDialog}>
          <DialogBody>
            <DialogTitle>{t('settings.opensource_projects')}</DialogTitle>
            <DialogContent>
              <Text size={200} style={{ color: "var(--colorNeutralForeground3)" }}>
                玩机管家由以下优秀的开源项目驱动，感谢开源社区的卓越贡献：
              </Text>
              <div className={styles.openSourceGrid}>
                {OPEN_SOURCE_PROJECTS.map((project) => (
                  <div key={project.name} className={styles.openSourceItem}>
                    <div>
                      <div className={styles.openSourceName}>{project.name}</div>
                      <div className={styles.openSourceDesc}>{project.description}</div>
                    </div>
                    <span className={styles.openSourceLicense}>{project.license}</span>
                  </div>
                ))}
              </div>
            </DialogContent>
            <DialogActions>
              <Button appearance="primary" className={styles.pillButton} onClick={() => setIsOpenSourceDialogOpen(false)}>
                {t('common.close', '关闭')}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* 鸣谢列表弹窗 */}
      <Dialog open={isThanksDialogOpen} onOpenChange={(_, d) => setIsThanksDialogOpen(d.open)}>
        <DialogSurface className={styles.openSourceDialog}>
          <DialogBody>
            <DialogTitle>{t('settings.thanks_list')}</DialogTitle>
            <DialogContent>
              <Text size={200} style={{ color: "var(--colorNeutralForeground3)" }}>
                致敬在 Android 工具、解包技术与开源生态中做出贡献的开发者与团队：
              </Text>
              <div className={styles.openSourceGrid}>
                {THANKS_PROJECTS.map((item) => (
                  <div key={item.name} className={styles.openSourceItem} style={{ cursor: "pointer" }} onClick={() => openUrl(item.url)}>
                    <div>
                      <div className={styles.openSourceName}>{item.name}</div>
                      <div className={styles.openSourceDesc}>{item.description}</div>
                    </div>
                    <Open20Regular style={{ color: "var(--colorNeutralForeground3)", flexShrink: 0 }} />
                  </div>
                ))}
              </div>
            </DialogContent>
            <DialogActions>
              <Button appearance="primary" className={styles.pillButton} onClick={() => setIsThanksDialogOpen(false)}>
                {t('common.close', '关闭')}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* 赞助支持弹窗 */}
      <Dialog open={isDonationDialogOpen} onOpenChange={(_, d) => setIsDonationDialogOpen(d.open)}>
        <DialogSurface className={styles.donationDialog}>
          <DialogBody className={styles.donationDialogBody}>
            <DialogTitle>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Heart24Regular style={{ color: "var(--colorPaletteRedForeground1)" }} />
                <span>{t('settings.donate_us')}</span>
              </div>
            </DialogTitle>
            <DialogContent className={styles.donationDialogContent}>
              <DonationPanel />
            </DialogContent>
            <DialogActions>
              <Button appearance="primary" className={styles.pillButton} onClick={() => setIsDonationDialogOpen(false)}>
                {t('common.close', '关闭')}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* 运行环境详情弹窗 */}
      <Dialog open={isEnvDialogOpen} onOpenChange={(_, d) => setIsEnvDialogOpen(d.open)}>
        <DialogSurface className={styles.openSourceDialog}>
          <DialogBody>
            <DialogTitle>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Desktop24Regular style={{ color: "var(--colorBrandForeground1)" }} />
                <span>{t('settings.env_card_title')}</span>
              </div>
            </DialogTitle>
            <DialogContent>
              {diag ? (
                <div className={styles.specsGrid}>
                  <div className={styles.specItem}>
                    <span className={styles.specLabel}>{t('settings.spec_app_version')}</span>
                    <span className={styles.specValue}>{diag.version}{diag.commit ? ` (${diag.commit})` : ''}</span>
                  </div>
                  <div className={styles.specItem}>
                    <span className={styles.specLabel}>{t('settings.spec_build_date')}</span>
                    <span className={styles.specValue}>{diag.buildDate || '-'}</span>
                  </div>
                  <div className={styles.specItem}>
                    <span className={styles.specLabel}>{t('settings.spec_toolchain')}</span>
                    <span className={styles.specValue}>
                      Tauri {diag.tauriVersion || '2'} · Rust {String(diag.rustVersion || '').replace(/^rustc\s+/, '')}
                    </span>
                  </div>
                  <div className={styles.specItem}>
                    <span className={styles.specLabel}>{t('settings.spec_system')}</span>
                    <span className={styles.specValue} title={diag.osVersion}>{diag.osVersion || `${diag.platform} ${diag.arch}`}</span>
                  </div>
                  <div className={styles.specItem}>
                    <span className={styles.specLabel}>{t('settings.spec_webview')}</span>
                    <span className={styles.specValue}>{diag.webview || '-'}</span>
                  </div>
                  <div className={styles.specItem}>
                    <span className={styles.specLabel}>{t('settings.spec_data_dir')}</span>
                    <span className={styles.specValue} title={diag.dataDir}>{diag.dataDir || '-'}</span>
                  </div>
                  <div className={styles.specItem}>
                    <span className={styles.specLabel}>{t('settings.spec_config_dir')}</span>
                    <span className={styles.specValue} title={diag.configDir}>{diag.configDir || '-'}</span>
                  </div>
                  <div className={styles.specItem}>
                    <span className={styles.specLabel}>{t('settings.spec_exe')}</span>
                    <span className={styles.specValue} title={diag.exePath}>{diag.exePath || '-'}</span>
                  </div>
                </div>
              ) : (
                <Spinner size="small" />
              )}

              {/* 环境体检区（集成于运行环境详情内） */}
              <div style={{ marginTop: "16px" }}>
                <div className={styles.specsHeader} style={{ marginBottom: "10px" }}>
                  <Warning24Regular style={{ color: doctor && (doctor.failCount + doctor.warnCount) > 0 ? "var(--colorStatusWarningForeground1)" : "var(--colorPaletteLightGreenForeground1)" }} />
                  <Text size={300} weight="bold">{t('settings.doctor_card_title')}</Text>
                </div>
                {!doctor ? (
                  <Spinner size="tiny" label={t('settings.doctor_running')} />
                ) : doctor.healthy ? (
                  <span className={styles.statusChip} style={{ color: "var(--colorPaletteLightGreenForeground1)" }}>
                    <CheckmarkCircle24Regular />
                    {t('settings.doctor_all_good')}
                  </span>
                ) : (
                  <div className={styles.doctorDialogList}>
                    {doctor.findings
                      .filter((f) => f.status !== "pass")
                      .map((f) => (
                        <div key={f.id} className={styles.doctorRow}>
                          <Badge
                            appearance="tint"
                            color={f.status === "warn" ? "warning" : f.status === "fail" ? "danger" : "informative"}
                          >
                            {t(`settings.environment.status.${f.status}`)}
                          </Badge>
                          <div className={styles.doctorRowBody}>
                            <Text size={200} weight="semibold">{f.title}</Text>
                            <Text size={200} style={{ color: "var(--colorNeutralForeground3)" }}>{f.detail}</Text>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </DialogContent>
            <DialogActions>
              <Button appearance="subtle" className={styles.pillButton} icon={<Copy20Regular />} disabled={!diag} onClick={copyDiagnostics}>
                {t('settings.copy_diagnostics')}
              </Button>
              <Button appearance="primary" className={styles.pillButton} onClick={() => setIsEnvDialogOpen(false)}>
                {t('common.close', '关闭')}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* 更新日志弹窗 */}
      <ChangelogDialog open={isChangelogOpen} onOpenChange={setIsChangelogOpen} />
    </div>
  );
};

export default AboutPanel;
