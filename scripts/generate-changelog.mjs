import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const updatesDir = resolve(root, "docs", "updates");
const outputFile = resolve(root, "src", "generated", "changelog.ts");

if (!existsSync(updatesDir)) {
  console.error("[changelog] 找不到 docs/updates 目录");
  process.exit(1);
}

/** 从 Markdown 中解析出版本号、标题与分组条目 */
function parseUpdateMarkdown(content) {
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  let title = "更新日志";
  let version = "";
  const sections = [];
  let current = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const heading = /^#\s+(.+)$/.exec(line);
    if (heading) {
      title = heading[1].trim();
      const versionMatch = /v?(\d+\.\d+\.\d+)/.exec(title);
      if (versionMatch) version = versionMatch[1];
      continue;
    }

    const subHeading = /^##\s+(.+)$/.exec(line);
    if (subHeading) {
      current = { title: subHeading[1].trim(), items: [] };
      sections.push(current);
      continue;
    }

    const item = /^[-*]\s+(.+)$/.exec(line);
    if (item && current) {
      current.items.push(item[1].trim());
    }
  }

  return {
    version,
    title,
    sections: sections.filter((section) => section.items.length > 0),
  };
}

function compareVersionDesc(a, b) {
  const partsA = a.version.split(".").map(Number);
  const partsB = b.version.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    const diff = (partsB[i] || 0) - (partsA[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

const files = readdirSync(updatesDir).filter((name) => /^\d+\.\d+\.\d+\.md$/.test(name));
const entries = files
  .map((file) => parseUpdateMarkdown(readFileSync(resolve(updatesDir, file), "utf8")))
  .filter((entry) => entry.version && entry.sections.length > 0)
  .sort(compareVersionDesc);

if (entries.length === 0) {
  console.error("[changelog] docs/updates 中没有可解析的更新日志");
  process.exit(1);
}

const body = entries
  .map(
    (entry) => `  {
    version: ${JSON.stringify(entry.version)},
    title: ${JSON.stringify(entry.title)},
    sections: [
${entry.sections
  .map(
    (section) =>
      `      { title: ${JSON.stringify(section.title)}, items: ${JSON.stringify(section.items)} },`,
  )
  .join("\n")}
    ],
  },`,
  )
  .join("\n");

const output = `// 自动生成的更新日志数据，请勿手动修改。
// 来源：docs/updates/*.md
// 生成命令：npm run changelog:generate
// 生成时间：${new Date().toISOString()}

export interface ChangelogSection {
  title: string;
  items: string[];
}

export interface ChangelogEntry {
  version: string;
  title: string;
  sections: ChangelogSection[];
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
${body}
];

export const LATEST_CHANGELOG_VERSION = ${JSON.stringify(entries[0].version)};
`;

mkdirSync(dirname(outputFile), { recursive: true });
writeFileSync(outputFile, output, "utf8");
console.log(`[changelog] 已生成 ${entries.length} 个版本 -> src/generated/changelog.ts (最新 ${entries[0].version})`);
