import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { makeStyles, Input, mergeClasses } from "@fluentui/react-components";
import {
  Info20Regular,
  Options20Regular,
  Shield20Regular,
  DeviceEq20Regular,
  Desktop20Regular,
  Bot20Regular,
  Search20Regular,
} from "@fluentui/react-icons";
import { SettingsView } from "../../types/app";
import AboutPanel from "./AboutPanel";
import DeviceSettingsPanel from "./DeviceSettingsPanel";
import DisplaySettingsPanel from "./DisplaySettingsPanel";
import OtherSettingsPanel from "./OtherSettingsPanel";
import AISettingsPanel from "./AISettingsPanel";
import DataSecurityPanel from "./DataSecurityPanel";
import { useAppStore } from "../../stores/appStore";
import {
  SETTINGS_NAV_GROUPS,
  SETTINGS_PAGES,
  SETTINGS_SEARCH_ENTRIES,
  SettingsPageDef,
  SettingsSearchEntryDef,
  getSettingsPage,
  matchesSettingsQuery,
  normalizeSettingsView,
} from "./settingsNavigation";

const useStyles = makeStyles({
  container: {
    height: "100%",
    display: "flex",
    backgroundColor: "var(--colorNeutralBackground3)",
    boxSizing: "border-box",
    overflow: "hidden",
  },
  sidebar: {
    width: "236px",
    minWidth: "216px",
    maxWidth: "252px",
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    padding: "14px 12px 16px",
    boxSizing: "border-box",
    overflow: "hidden",
    "@media (max-width: 760px)": {
      width: "196px",
      minWidth: "184px",
    },
  },
  searchBox: {
    width: "100%",
    marginBottom: "8px",
    backgroundColor: "var(--colorNeutralBackground1)",
    borderRadius: "calc(var(--admt-radius-control) + 4px)",
    "&::after": {
      display: "none !important",
    },
    "& input": {
      fontSize: "13px",
    },
    "&:focus-within": {
      boxShadow: "0 0 0 1px var(--colorBrandStroke1)",
    },
  },
  navScroll: {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    overflowX: "hidden",
    display: "flex",
    flexDirection: "column",
    gap: "14px",
    paddingTop: "4px",
    "&::-webkit-scrollbar": {
      width: "4px",
    },
    "&::-webkit-scrollbar-thumb": {
      backgroundColor: "var(--colorNeutralStroke2)",
      borderRadius: "99px",
    },
  },
  group: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
  },
  groupTitle: {
    padding: "4px 10px 4px",
    fontSize: "11px",
    fontWeight: 600,
    letterSpacing: "0.02em",
    color: "var(--colorNeutralForeground3)",
    userSelect: "none",
  },
  pageBlock: {
    display: "flex",
    flexDirection: "column",
  },
  navItem: {
    appearance: "none",
    border: "none",
    width: "100%",
    height: "36px",
    padding: "0 10px",
    display: "flex",
    alignItems: "center",
    gap: "10px",
    borderRadius: "calc(var(--admt-radius-control) + 4px)",
    backgroundColor: "transparent",
    color: "var(--colorNeutralForeground1)",
    fontSize: "13.5px",
    fontWeight: 400,
    lineHeight: "1.2",
    textAlign: "left",
    cursor: "pointer",
    boxSizing: "border-box",
    transition: "background-color 0.15s ease, color 0.15s ease",
    "& svg": {
      width: "18px",
      height: "18px",
      flexShrink: 0,
      color: "var(--colorNeutralForeground2)",
    },
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
    },
    "&:focus-visible": {
      outline: "2px solid var(--colorBrandForeground1)",
      outlineOffset: "1px",
    },
  },
  navItemActive: {
    backgroundColor: "var(--colorNeutralBackground1Selected)",
    fontWeight: 600,
    "& svg": {
      color: "var(--colorNeutralForeground1)",
    },
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Selected)",
    },
  },
  subNav: {
    display: "flex",
    flexDirection: "column",
    gap: "1px",
    margin: "2px 0 6px 16px",
    paddingLeft: "9px",
    borderLeft: "1px solid var(--colorNeutralStroke2)",
  },
  subNavItem: {
    appearance: "none",
    border: "none",
    width: "100%",
    minHeight: "28px",
    padding: "3px 8px",
    display: "flex",
    alignItems: "center",
    gap: "8px",
    borderRadius: "calc(var(--admt-radius-control) + 2px)",
    backgroundColor: "transparent",
    color: "var(--colorNeutralForeground2)",
    fontSize: "12.5px",
    lineHeight: "1.3",
    textAlign: "left",
    cursor: "pointer",
    boxSizing: "border-box",
    transition: "background-color 0.15s ease, color 0.15s ease",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
      color: "var(--colorNeutralForeground1)",
    },
    "&:focus-visible": {
      outline: "2px solid var(--colorBrandForeground1)",
      outlineOffset: "1px",
    },
  },
  subNavItemActive: {
    backgroundColor: "var(--colorNeutralBackground1Selected)",
    color: "var(--colorNeutralForeground1)",
    fontWeight: 600,
  },
  subNavDot: {
    width: "4px",
    height: "4px",
    flexShrink: 0,
    borderRadius: "99px",
    backgroundColor: "currentColor",
    opacity: 0.5,
  },
  subNavDotActive: {
    backgroundColor: "var(--colorBrandForeground1)",
    opacity: 1,
  },
  searchSummary: {
    padding: "4px 10px 2px",
    fontSize: "11px",
    lineHeight: "1.4",
    color: "var(--colorNeutralForeground3)",
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    userSelect: "none",
  },
  searchItem: {
    appearance: "none",
    border: "none",
    width: "100%",
    padding: "7px 10px",
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: "2px",
    borderRadius: "calc(var(--admt-radius-control) + 2px)",
    backgroundColor: "transparent",
    textAlign: "left",
    cursor: "pointer",
    boxSizing: "border-box",
    transition: "background-color 0.15s ease",
    "&:hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
    },
    "&:focus-visible": {
      outline: "2px solid var(--colorBrandForeground1)",
      outlineOffset: "1px",
    },
  },
  searchItemTitle: {
    fontSize: "13px",
    fontWeight: 500,
    color: "var(--colorNeutralForeground1)",
    lineHeight: "1.35",
    width: "100%",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  searchItemPath: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground3)",
    lineHeight: "1.3",
    width: "100%",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  navEmpty: {
    padding: "20px 10px",
    fontSize: "12px",
    lineHeight: "1.5",
    color: "var(--colorNeutralForeground3)",
    textAlign: "center",
  },
  main: {
    flex: "1 1 0",
    minWidth: 0,
    overflowY: "auto",
    overflowX: "hidden",
    padding: "18px 28px 36px 20px",
    boxSizing: "border-box",
    "&::-webkit-scrollbar": {
      width: "6px",
    },
    "&::-webkit-scrollbar-thumb": {
      backgroundColor: "var(--colorNeutralStroke2)",
      borderRadius: "99px",
    },
  },
  mainInner: {
    width: "100%",
    maxWidth: "880px",
    margin: "0 auto",
    display: "flex",
    flexDirection: "column",
    gap: "20px",
  },
  sectionCaption: {
    fontSize: "12px",
    fontWeight: 500,
    color: "var(--colorNeutralForeground3)",
    padding: "2px 2px 0",
    userSelect: "none",
    display: "flex",
    alignItems: "center",
    gap: "6px",
  },
  captionSep: {
    color: "var(--colorNeutralStrokeAccessible)",
  },
  captionCurrent: {
    color: "var(--colorNeutralForeground2)",
    fontWeight: 600,
  },
});

const PAGE_ICONS: Record<SettingsView, React.ReactNode> = {
  "other-settings": <Options20Regular />,
  "display-settings": <Desktop20Regular />,
  "devices-settings": <DeviceEq20Regular />,
  "ai-settings": <Bot20Regular />,
  "data-security": <Shield20Regular />,
  about: <Info20Regular />,
  "tool-settings": <Options20Regular />,
  "usage-tracking": <Options20Regular />,
  logs: <Options20Regular />,
};

const HIGHLIGHT_CLASS = "admt-setting-highlight";
const HIGHLIGHT_DURATION = 2600;

interface PendingTarget {
  kind: "section" | "item";
  id: string;
  sectionId: string;
  page: SettingsView;
}

const prefersReducedMotion = (): boolean => {
  if (typeof document !== "undefined" && document.documentElement.dataset.admtReduceMotion === "true") {
    return true;
  }
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;
};

interface SettingsPanelProps {
  /** 独立窗口启动时指定的初始页签 */
  initialTab?: string | null;
}

const SettingsPanel: React.FC<SettingsPanelProps> = ({ initialTab }) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { navigationParams } = useAppStore();
  const legacyView = initialTab || (navigationParams?.tab as string) || (navigationParams?.subView as string) || "about";
  const [currentView, setCurrentView] = useState<SettingsView>(() => normalizeSettingsView(legacyView));
  const [keyword, setKeyword] = useState("");
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const [pendingTarget, setPendingTarget] = useState<PendingTarget | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const highlightedRef = useRef<Element | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const spyLockUntilRef = useRef(0);

  const clearHighlight = useCallback(() => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
    if (highlightedRef.current) {
      highlightedRef.current.classList.remove(HIGHLIGHT_CLASS);
      highlightedRef.current = null;
    }
  }, []);

  useEffect(() => () => clearHighlight(), [clearHighlight]);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [currentView]);

  // 已打开的设置窗口收到外部定位请求时切换页签
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<{ tab?: string }>("settings-navigate", (event) => {
          if (event.payload?.tab) {
            setCurrentView(normalizeSettingsView(event.payload.tab));
            setActiveSection(null);
          }
        })
      )
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {
        // 非 Tauri 环境（测试/浏览器）忽略事件监听
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const flashElement = useCallback(
    (target: Element) => {
      clearHighlight();
      target.classList.add(HIGHLIGHT_CLASS);
      highlightedRef.current = target;
      highlightTimerRef.current = window.setTimeout(() => {
        target.classList.remove(HIGHLIGHT_CLASS);
        if (highlightedRef.current === target) highlightedRef.current = null;
        highlightTimerRef.current = null;
      }, HIGHLIGHT_DURATION);
    },
    [clearHighlight]
  );

  // 跳转到目标分区/设置项：切换页签后滚动并高亮
  useEffect(() => {
    if (!pendingTarget) return;
    if (pendingTarget.page !== currentView) return;
    const root = mainRef.current;
    if (!root) {
      setPendingTarget(null);
      return;
    }

    let cancelled = false;
    let scrollTimer: number | null = null;
    const frame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (cancelled) return;
        scrollTimer = window.setTimeout(() => {
          if (cancelled) return;
          const sectionSelector = `[data-settings-section="${pendingTarget.sectionId}"]`;
          const itemSelector = `[data-setting-id="${pendingTarget.id}"]`;
          const sectionEl = root.querySelector(sectionSelector);
          let target: Element | null = null;
          if (pendingTarget.kind === "item") {
            target = root.querySelector(itemSelector) || sectionEl;
          } else {
            target = sectionEl || root.querySelector(itemSelector);
          }
          if (target) {
            const reduced = prefersReducedMotion();
            const scrollMode = pendingTarget.kind === "section" ? "start" : "center";
            spyLockUntilRef.current = Date.now() + (reduced ? 120 : 700);
            target.scrollIntoView({
              behavior: reduced ? "auto" : "smooth",
              block: scrollMode,
              inline: "nearest",
            });
            flashElement(target);
            const owningSection = target.closest("[data-settings-section]");
            const sectionId = owningSection?.getAttribute("data-settings-section") ?? pendingTarget.sectionId;
            setActiveSection(sectionId);
          }
          setPendingTarget(null);
        }, 60);
      });
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
      if (scrollTimer !== null) window.clearTimeout(scrollTimer);
    };
  }, [currentView, pendingTarget, flashElement]);

  // 滚动时同步侧栏二级分区高亮
  useEffect(() => {
    const root = mainRef.current;
    if (!root) return;
    const sections = Array.from(root.querySelectorAll<HTMLElement>("[data-settings-section]"));
    if (sections.length === 0) return;

    let raf = 0;
    const update = () => {
      raf = 0;
      if (Date.now() < spyLockUntilRef.current) return;
      if (root.scrollTop <= 4) {
        setActiveSection(sections[0].getAttribute("data-settings-section"));
        return;
      }
      const nearBottom = root.scrollTop + root.clientHeight >= root.scrollHeight - 8;
      if (nearBottom) {
        setActiveSection(sections[sections.length - 1].getAttribute("data-settings-section"));
        return;
      }
      const threshold = root.getBoundingClientRect().top + Math.min(140, root.clientHeight * 0.28);
      let current = sections[0];
      for (const section of sections) {
        if (section.getBoundingClientRect().top <= threshold) current = section;
        else break;
      }
      setActiveSection(current.getAttribute("data-settings-section"));
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    const initTimer = window.setTimeout(update, 160);
    return () => {
      root.removeEventListener("scroll", onScroll);
      if (raf) window.cancelAnimationFrame(raf);
      window.clearTimeout(initTimer);
    };
  }, [currentView]);

  const handleTabSelect = useCallback(
    (value: string) => {
      const next = normalizeSettingsView(value);
      setKeyword("");
      clearHighlight();
      setActiveSection(null);
      setPendingTarget(null);
      setCurrentView(next);
    },
    [clearHighlight]
  );

  const handleSelectSection = useCallback(
    (page: SettingsPageDef, sectionId: string) => {
      clearHighlight();
      setKeyword("");
      setActiveSection(sectionId);
      if (page.id !== currentView) setCurrentView(page.id);
      setPendingTarget({ kind: "section", id: sectionId, sectionId, page: page.id });
    },
    [clearHighlight, currentView]
  );

  const handleSelectSearchEntry = useCallback(
    (entry: SettingsSearchEntryDef) => {
      clearHighlight();
      setKeyword("");
      setActiveSection(entry.sectionId);
      if (entry.page !== currentView) setCurrentView(entry.page);
      setPendingTarget({ kind: "item", id: entry.id, sectionId: entry.sectionId, page: entry.page });
    },
    [clearHighlight, currentView]
  );

  const normalizedKeyword = keyword.trim().toLowerCase();

  const searchResults = useMemo(() => {
    if (!normalizedKeyword) return [];
    return SETTINGS_SEARCH_ENTRIES.filter((entry) => {
      const page = getSettingsPage(entry.page);
      const group = SETTINGS_NAV_GROUPS.find((g) => g.id === page.group);
      const section = page.sections.find((s) => s.id === entry.sectionId);
      return matchesSettingsQuery(
        [
          t(entry.labelKey, entry.fallback),
          entry.fallback,
          t(page.labelKey, page.fallback),
          page.fallback,
          section ? t(section.labelKey, section.fallback) : "",
          section?.fallback ?? "",
          group ? t(group.labelKey, group.fallback) : "",
          page.id,
          ...entry.keywords,
          ...page.keywords,
        ],
        normalizedKeyword
      );
    }).sort((a, b) => {
      const aLabel = t(a.labelKey, a.fallback).toLowerCase();
      const bLabel = t(b.labelKey, b.fallback).toLowerCase();
      const aStart = aLabel.startsWith(normalizedKeyword) ? 0 : aLabel.includes(normalizedKeyword) ? 1 : 2;
      const bStart = bLabel.startsWith(normalizedKeyword) ? 0 : bLabel.includes(normalizedKeyword) ? 1 : 2;
      return aStart - bStart;
    });
  }, [normalizedKeyword, t]);

  const renderContent = () => {
    switch (currentView) {
      case "about":
        return <AboutPanel />;
      case "devices-settings":
        return <DeviceSettingsPanel />;
      case "display-settings":
        return <DisplaySettingsPanel />;
      case "other-settings":
        return <OtherSettingsPanel />;
      case "data-security":
        return <DataSecurityPanel />;
      case "ai-settings":
        return <AISettingsPanel />;
      default:
        return <AboutPanel />;
    }
  };

  return (
    <div className={mergeClasses(styles.container, "admt-settings-page", "admt-window-flat")}>
      <aside className={styles.sidebar} aria-label={t("settings.title", "设置")}>
        <Input
          className={mergeClasses(styles.searchBox, "admt-settings-search")}
          contentBefore={<Search20Regular />}
          placeholder={t("settings.search_placeholder", "搜索设置项")}
          value={keyword}
          onChange={(_, data) => setKeyword(data.value)}
          aria-label={t("settings.search_placeholder", "搜索设置项")}
        />

        <nav id="tour-settings-tabs" className={styles.navScroll} aria-label={t("settings.title", "设置")}>
          {normalizedKeyword ? (
            searchResults.length === 0 ? (
              <div className={styles.navEmpty}>
                {t("settings.search_empty", "未找到匹配的设置项")}
                <br />
                {t("settings.search_hint", "支持名称、功能描述与英文关键词")}
              </div>
            ) : (
              <>
                <div className={styles.searchSummary}>
                  <span>{t("settings.search_results", "搜索结果")}</span>
                  <span>{t("settings.search_result_count", { count: searchResults.length, defaultValue: "找到 {{count}} 项设置" })}</span>
                </div>
                {searchResults.map((entry) => {
                  const page = getSettingsPage(entry.page);
                  const group = SETTINGS_NAV_GROUPS.find((g) => g.id === page.group) ?? SETTINGS_NAV_GROUPS[0];
                  const section = page.sections.find((s) => s.id === entry.sectionId);
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      className={styles.searchItem}
                      onClick={() => handleSelectSearchEntry(entry)}
                      title={`${t(entry.labelKey, entry.fallback)} · ${t(group.labelKey, group.fallback)} / ${t(page.labelKey, page.fallback)}`}
                    >
                      <span className={styles.searchItemTitle}>{t(entry.labelKey, entry.fallback)}</span>
                      <span className={styles.searchItemPath}>
                        {t(group.labelKey, group.fallback)} / {t(page.labelKey, page.fallback)}
                        {section ? ` / ${t(section.labelKey, section.fallback)}` : ""}
                      </span>
                    </button>
                  );
                })}
              </>
            )
          ) : (
            SETTINGS_NAV_GROUPS.map((group) => {
              const pages = SETTINGS_PAGES.filter((page) => page.group === group.id);
              if (pages.length === 0) return null;
              return (
                <div key={group.id} className={styles.group}>
                  <div className={styles.groupTitle}>{t(group.labelKey, group.fallback)}</div>
                  {pages.map((page) => {
                    const selected = page.id === currentView;
                    return (
                      <div key={page.id} className={styles.pageBlock}>
                        <button
                          type="button"
                          aria-current={selected ? "page" : undefined}
                          aria-expanded={selected && page.sections.length > 0 ? true : undefined}
                          className={mergeClasses(styles.navItem, selected && styles.navItemActive)}
                          onClick={() => handleTabSelect(page.id)}
                        >
                          {PAGE_ICONS[page.id]}
                          <span>{t(page.labelKey, page.fallback)}</span>
                        </button>
                        {selected && page.sections.length > 0 && (
                          <div className={styles.subNav} role="group" aria-label={`${t(page.labelKey, page.fallback)}分类`}>
                            {page.sections.map((section) => {
                              const sectionActive = activeSection === section.id;
                              return (
                                <button
                                  key={section.id}
                                  type="button"
                                  aria-current={sectionActive ? "true" : undefined}
                                  className={mergeClasses(styles.subNavItem, sectionActive && styles.subNavItemActive)}
                                  onClick={() => handleSelectSection(page, section.id)}
                                >
                                  <span
                                    className={mergeClasses(
                                      styles.subNavDot,
                                      sectionActive && styles.subNavDotActive
                                    )}
                                  />
                                  <span>{t(section.labelKey, section.fallback)}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })
          )}
        </nav>
      </aside>

      <main className={styles.main} ref={mainRef}>
        <div className={styles.mainInner}>
          <div className="admt-settings-content">{renderContent()}</div>
        </div>
      </main>
    </div>
  );
};

export default SettingsPanel;
