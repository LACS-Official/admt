/**
 * 清理草稿 Release 中属于当前平台的旧资产，避免重跑时
 * tauri-action 上传同名资产报 already_exists。
 *
 * 用法: node scripts/clean-draft-assets.mjs <tag> <platform>
 *   platform: windows | linux | macos
 *
 * 安全约束：只处理 draft 状态的 Release；只删除本平台的资产模式，
 * 三平台并行重跑时互不干扰。
 */
import process from "node:process";

const [tag, platform] = process.argv.slice(2);
if (!tag || !platform) {
  console.error("usage: node clean-draft-assets.mjs <tag> <windows|linux|macos>");
  process.exit(1);
}

const repo = process.env.GITHUB_REPOSITORY;
const token = process.env.GITHUB_TOKEN;
if (!repo || !token) {
  console.error("[clean-draft-assets] 需要 GITHUB_REPOSITORY / GITHUB_TOKEN");
  process.exit(1);
}

// 各平台的资产模式（含 updater json 与 .sig 签名文件）
const PATTERNS = {
  windows: [/\.(exe|msi|zip)$/i, /^latest\.json(\.sig)?$/i],
  linux: [/\.(deb|appimage)$/i, /\.appimage\.tar\.gz$/i, /^latest-linux\.json(\.sig)?$/i],
  macos: [/\.(dmg)$/i, /\.app\.tar\.gz$/i, /^latest-macos\.json(\.sig)?$/i],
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

  const assets = (draft.assets || []).filter((a) =>
    patterns.some((p) => p.test(a.name)),
  );
  if (assets.length === 0) {
    console.log(`[clean-draft-assets] 草稿中无 ${platform} 旧资产，跳过`);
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
