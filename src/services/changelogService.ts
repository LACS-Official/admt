import {
  CHANGELOG_ENTRIES,
  LATEST_CHANGELOG_VERSION,
  type ChangelogEntry,
  type ChangelogSection,
} from "../generated/changelog";

export type { ChangelogEntry, ChangelogSection } from "../generated/changelog";

/** 去掉版本号前缀，便于与 API 返回值匹配 */
function normalizeVersion(version: string): string {
  return version.trim().replace(/^v/i, "");
}

/** 全部更新日志，按版本号降序 */
export function getAllChangelogs(): ChangelogEntry[] {
  return CHANGELOG_ENTRIES;
}

/** 最新一条更新日志 */
export function getLatestChangelog(): ChangelogEntry | undefined {
  return CHANGELOG_ENTRIES[0];
}

/** 已知的最新版本号 */
export function getLatestChangelogVersion(): string {
  return LATEST_CHANGELOG_VERSION;
}

/**
 * 按版本号精确查找更新日志（兼容 v 前缀）。
 * 找不到时返回 undefined，避免把旧版本的改动当成新版本内容展示。
 */
export function getChangelogByVersion(version: string): ChangelogEntry | undefined {
  const target = normalizeVersion(version);
  if (!target) return undefined;
  return CHANGELOG_ENTRIES.find((entry) => entry.version === target);
}

/** 转为纯文本，供只接受字符串的展示位兜底使用 */
export function changelogToPlainText(entry: ChangelogEntry): string {
  return entry.sections
    .map((section) => `${section.title}\n${section.items.map((item) => `- ${item}`).join("\n")}`)
    .join("\n\n");
}
