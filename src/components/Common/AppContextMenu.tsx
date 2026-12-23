import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { makeStyles, tokens } from "@fluentui/react-components";
import {
  ArrowClockwise24Regular,
  ClipboardPaste24Regular,
  Copy24Regular,
  Cut24Regular,
  DocumentBulletList24Regular,
  Image24Regular,
  Link24Regular,
} from "@fluentui/react-icons";
import { logService } from "../../services/logService";

interface MenuItem {
  key: string;
  label: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  onClick: () => void | Promise<void>;
}

interface MenuState {
  x: number;
  y: number;
  items: MenuItem[];
}

const useStyles = makeStyles({
  menu: {
    position: "fixed",
    zIndex: 100000,
    display: "flex",
    flexDirection: "column",
    minWidth: "176px",
    padding: "4px",
    backgroundColor: tokens.colorNeutralBackground1,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: "var(--admt-radius-card)",
    boxShadow: "var(--shadow8)",
    fontFamily: "inherit",
  },
  item: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "7px 10px",
    borderRadius: "var(--admt-radius-control)",
    fontSize: "12px",
    lineHeight: "16px",
    color: tokens.colorNeutralForeground1,
    cursor: "pointer",
    userSelect: "none",
    whiteSpace: "nowrap",
    ":hover": {
      backgroundColor: tokens.colorNeutralBackground3,
    },
  },
  itemDisabled: {
    color: tokens.colorNeutralForeground4,
    cursor: "default",
    ":hover": {
      backgroundColor: "transparent",
    },
  },
  separator: {
    height: "1px",
    margin: "4px 6px",
    backgroundColor: tokens.colorNeutralStroke2,
    flexShrink: 0,
  },
});

const ICON_STYLE: React.CSSProperties = {
  fontSize: "16px",
  flexShrink: 0,
  color: "var(--colorNeutralForeground3)",
};

async function writeClipboard(text: string, action: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch (error) {
    logService.logError(`右键菜单${action}失败`, "ContextMenu", error instanceof Error ? error.message : String(error));
  }
}

function runCommand(command: string, action: string): void {
  try {
    document.execCommand(command);
  } catch (error) {
    logService.logError(`右键菜单${action}失败`, "ContextMenu", error instanceof Error ? error.message : String(error));
  }
}

function buildMenuItems(target: HTMLElement, selectedText: string): MenuItem[] {
  const items: MenuItem[] = [];
  const editable = target.closest("input, textarea, [contenteditable='true']") as HTMLInputElement | HTMLTextAreaElement | HTMLElement | null;
  const link = target.closest("a[href]") as HTMLAnchorElement | null;
  const image = target.closest("img[src]") as HTMLImageElement | null;

  if (editable) {
    items.push({
      key: "cut",
      label: "剪切",
      icon: <Cut24Regular style={ICON_STYLE} />,
      disabled: !selectedText,
      onClick: () => runCommand("cut", "剪切"),
    });
    items.push({
      key: "copy",
      label: "复制",
      icon: <Copy24Regular style={ICON_STYLE} />,
      disabled: !selectedText,
      onClick: () => selectedText && void writeClipboard(selectedText, "复制"),
    });
    items.push({
      key: "paste",
      label: "粘贴",
      icon: <ClipboardPaste24Regular style={ICON_STYLE} />,
      onClick: async () => {
        try {
          const text = await navigator.clipboard.readText();
          if (text) {
            editable.focus();
            document.execCommand("insertText", false, text);
          }
        } catch (error) {
          logService.logError("右键菜单粘贴失败", "ContextMenu", error instanceof Error ? error.message : String(error));
        }
      },
    });
    items.push({
      key: "selectAll",
      label: "全选",
      icon: <DocumentBulletList24Regular style={ICON_STYLE} />,
      onClick: () => {
        editable.focus();
        if (editable instanceof HTMLInputElement || editable instanceof HTMLTextAreaElement) {
          editable.select();
        } else {
          runCommand("selectAll", "全选");
        }
      },
    });
    return items;
  }

  if (selectedText) {
    items.push({
      key: "copy",
      label: "复制",
      icon: <Copy24Regular style={ICON_STYLE} />,
      onClick: () => void writeClipboard(selectedText, "复制"),
    });
  }

  if (link?.href) {
    items.push({
      key: "copyLink",
      label: "复制链接地址",
      icon: <Link24Regular style={ICON_STYLE} />,
      onClick: () => void writeClipboard(link.href, "复制链接地址"),
    });
  }

  if (image?.src) {
    items.push({
      key: "copyImage",
      label: "复制图片地址",
      icon: <Image24Regular style={ICON_STYLE} />,
      onClick: () => void writeClipboard(image.src, "复制图片地址"),
    });
  }

  items.push({
    key: "refresh",
    label: "刷新窗口",
    icon: <ArrowClockwise24Regular style={ICON_STYLE} />,
    onClick: () => {
      window.location.reload();
    },
  });

  return items;
}

/** 全局右键菜单：替换 WebView2 原生菜单，按选中内容与元素类型提供操作。 */
export function AppContextMenu() {
  const styles = useStyles();
  const menuRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);

  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      // 业务面板（应用列表、文件列表等）有自己的右键菜单，交给它们处理
      if (target?.closest("[data-app-context-menu]")) {
        return;
      }
      event.preventDefault();
      const selectedText = window.getSelection()?.toString().trim() ?? "";
      const items = buildMenuItems(target ?? document.body, selectedText);
      setMenu({ x: event.clientX, y: event.clientY, items });
    };

    document.addEventListener("contextmenu", onContextMenu, false);
    return () => document.removeEventListener("contextmenu", onContextMenu, false);
  }, []);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    menuRef.current.style.left = `${Math.max(8, Math.min(menu.x, window.innerWidth - rect.width - 8))}px`;
    menuRef.current.style.top = `${Math.max(8, Math.min(menu.y, window.innerHeight - rect.height - 8))}px`;
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const onMouseDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("blur", close);
    };
  }, [menu]);

  if (!menu) return null;

  return (
    <div ref={menuRef} className={styles.menu} style={{ left: menu.x, top: menu.y }}>
      {menu.items.map((item, index) => (
        <React.Fragment key={item.key}>
          {index > 0 && menu.items[index - 1].key === "copy" && item.key === "copyLink" && (
            <div className={styles.separator} />
          )}
          {index > 0 && menu.items[index - 1].key === "copyLink" && item.key === "copyImage" && (
            <div className={styles.separator} />
          )}
          <div
            className={`${styles.item} ${item.disabled ? styles.itemDisabled : ""} admt-context-menu-item`}
            onClick={() => {
              if (item.disabled) return;
              setMenu(null);
              void item.onClick();
            }}
            role="menuitem"
            aria-disabled={item.disabled}
          >
            {item.icon}
            <span>{item.label}</span>
          </div>
        </React.Fragment>
      ))}
    </div>
  );
}

export default AppContextMenu;
