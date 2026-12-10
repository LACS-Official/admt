/**
 * 清理草稿 Release 中属于当前平台的旧资产，避免重跑时
 * tauri-action 上传同名资产报 already_exists。
 *
 * 用法: node scripts/clean-draft-assets.mjs <tag> <platform> [arch]
 *   platform: windows | linux | macos
 *   arch:     可选。macOS 传 aarch64 | x64，只删该架构的 dmg / app.tar.gz；
 *             不传则删该平台全部（单架构平台保持旧行为）
 *
 * 安全约束：只处理 draft 状态的 Release；只删除本平台（本架构）的资产模式，
 * 多 job 并行重跑时互不干扰。
 */
import process from "node:process";

const [tag, platform, arch] = process.argv.slice(2);
if (!tag || !platform) {
  console.error("usage: node clean-draft-assets.mjs <tag> <windows|linux|macos> [arch]");
  process.exit(1);
}

const repo = process.env.GITHUB_REPOSITORY;
const token = process.env.GITHUB_TOKEN;
if (!repo || !token) {
  console.error("[clean-draft-assets] 需要 GITHUB_REPOSITORY / GITHUB_TOKEN");
  process.exit(1);
}

// 各平台的资产模式（含 updater json 与 .sig 签名文件）。
// 注意 GitHub 上传时会剥掉资产名中的非 ASCII 字符（如 "玩机管家_x.msi" 存为 "_x.msi"），
// 且 tauri-action 用原始名查重会漏掉这些被改名的旧资产——所以模式一律按后缀匹配，
// 不锚定前缀；.sig 紧跟安装包扩展名（.msi.sig / .app.tar.gz.sig），避免跨平台误删。
const PATTERNS = {
  windows: [/\.(exe|msi|zip)(\.sig)?$/i, /^latest\.json(\.sig)?$/i],
  linux: [
    /\.(deb|appimage|rpm)(\.sig)?$/i,
    /\.appimage\.tar\.gz(\.sig)?$/i,
    /^latest-linux\.json(\.sig)?$/i,
  ],
  macos: [/\.(dmg)(\.sig)?$/i, /\.app\.tar\.gz(\.sig)?$/i, /^latest-macos\.json(\.sig)?$/i],
};
const patterns = PATTERNS[platform];
if (!patterns) {
  console.error(`[clean-draft-assets] 未知平台: ${platform}`);
  process.exit(1);
}

const headers = {
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
};

const listReleases = async () => {
  const res = await fetch(
    `https://api.github.com/repos/${repo}/releases?per_page=100`,
    { headers },
  );
  if (!res.ok) throw new Error(`list releases failed: ${res.status}`);
  return res.json();
};

const deleteAsset = async (id, name) => {
  const res = await fetch(
    `https://api.github.com/repos/${repo}/releases/assets/${id}`,
    { method: "DELETE", headers },
  );
  if (!res.ok && res.status !== 204) {
    throw new Error(`delete asset ${name} failed: ${res.status}`);
  }
};

try {
  const releases = await listReleases();
  const draft = releases.find((r) => r.draft && r.tag_name === tag);
  if (!draft) {
    console.log(`[clean-draft-assets] 无 tag=${tag} 的草稿 Release，跳过清理`);
    process.exit(0);
  }

  const label = arch ? `${platform}/${arch}` : platform;
  const assets = (draft.assets || [])
    .filter((a) => patterns.some((p) => p.test(a.name)))
    // macOS 架构细分：只处理名字里带该架构令牌的资产
    // （ADMT_1.5.8_aarch64.dmg / ADMT_1.5.8_x64.dmg、ADMT_aarch64.app.tar.gz / ADMT_x64.app.tar.gz）
    .filter((a) => !arch || a.name.toLowerCase().includes(arch.toLowerCase()));
  if (assets.length === 0) {
    console.log(`[clean-draft-assets] 草稿中无 ${label} 旧资产，跳过`);
    process.exit(0);
  }

  for (const asset of assets) {
    await deleteAsset(asset.id, asset.name);
    console.log(`[clean-draft-assets] 已删除旧资产: ${asset.name}`);
  }
  console.log(`[clean-draft-assets] 清理完成，共 ${assets.length} 个`);
} catch (err) {
  console.error(`[clean-draft-assets] 失败: ${err.message}`);
  // 清理失败不阻断发版：tauri-action 上传时若冲突会给出明确错误
  process.exit(1);
}
