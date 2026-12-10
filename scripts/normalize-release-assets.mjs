/**
 * Release asset post-processing.
 *
 * 1. Prefix every installer bundle with ADMT (version / arch / extension untouched).
 * 2. Repair latest.json so updater URLs point at the renamed assets.
 * 3. Compute MD5 of every installer and publish checksums.json for the website.
 *
 * Usage:
 *   GITHUB_TOKEN=xxx node scripts/normalize-release-assets.mjs v1.5.7
 *
 * Flags:
 *   --no-rename   only recompute and publish checksums.json
 *   --dry-run     print planned changes without touching the release
 */

import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

const token = process.env.GITHUB_TOKEN;
if (!token) {
  throw new Error("GITHUB_TOKEN is required");
}

const repo = process.env.GITHUB_REPOSITORY || "LACS-Official/admt";
const api = "https://api.github.com";
const noRename = process.argv.includes("--no-rename");
const dryRun = process.argv.includes("--dry-run");
const tag = process.argv.slice(2).find((a) => !a.startsWith("--")) || process.env.RELEASE_TAG || process.env.GITHUB_REF_NAME;

if (!tag) {
  throw new Error("Release tag is required (argument or RELEASE_TAG/GITHUB_REF_NAME)");
}

const KEEP_NAMES = new Set(["latest.json", "checksums.json"]);
const INSTALLER_EXT = [".exe", ".msi", ".dmg", ".deb", ".rpm", ".appimage"];

function headers(extra = {}) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "admt-release-normalizer",
    ...extra,
  };
}

async function request(url, options = {}) {
  const res = await fetch(url, { ...options, headers: { ...headers(options.headers || {}) } });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`${options.method || "GET"} ${url} failed: ${res.status} ${body.slice(0, 500)}`);
  }
  return res;
}

async function jsonRequest(url, options = {}) {
  const res = await request(url, options);
  return res.json();
}

/**
 * 按 tag 找 Release。
 * 注意：GET /releases/tags/{tag} 对 draft 状态的 Release 一律 404（GitHub API 已知行为），
 * 发版流程中 publish job 在草稿上执行，所以 404 时回退到列表接口按 tag_name 匹配。
 */
async function findReleaseByTag(tag) {
  try {
    return await jsonRequest(`${api}/repos/${repo}/releases/tags/${tag}`);
  } catch (err) {
    const releases = await jsonRequest(`${api}/repos/${repo}/releases?per_page=100`);
    const match = releases.find((r) => r.tag_name === tag);
    if (!match) throw err;
    console.log(`[normalize] /releases/tags/${tag} 404（草稿 Release），已通过列表接口定位`);
    return match;
  }
}

/** Desired asset name: only the leading product token changes. */
function targetName(name) {
  if (KEEP_NAMES.has(name)) return name;
  if (/^ADMT[-_]/i.test(name)) return name.replace(/^admt/i, "ADMT");
  if (name.startsWith("-") || name.startsWith("_")) return `ADMT${name}`;
  if (/^admt[-_]/i.test(name)) return `ADMT${name.slice(4)}`;
  return `ADMT_${name}`;
}

function isInstaller(name) {
  const lower = name.toLowerCase();
  return INSTALLER_EXT.some((ext) => lower.endsWith(ext));
}

async function downloadAsset(asset) {
  // Auth on api.github.com; the redirect to the CDN drops the header automatically.
  const res = await request(`${api}/repos/${repo}/releases/assets/${asset.id}`, {
    headers: { Accept: "application/octet-stream" },
  });
  return res;
}

async function md5OfAsset(asset) {
  const res = await downloadAsset(asset);
  const hash = createHash("md5");
  for await (const chunk of res.body) hash.update(chunk);
  return hash.digest("hex");
}

async function readAssetText(asset) {
  const res = await downloadAsset(asset);
  return res.text();
}

async function deleteAsset(asset) {
  await request(`${api}/repos/${repo}/releases/assets/${asset.id}`, { method: "DELETE" });
}

async function uploadAsset(uploadUrl, name, content, contentType) {
  const base = uploadUrl.replace(/\{.*$/, "");
  const res = await request(`${base}?name=${encodeURIComponent(name)}`, {
    method: "POST",
    headers: { "Content-Type": contentType, Accept: "application/vnd.github+json" },
    body: content,
  });
  return res.json();
}

/** Some releases never got a latest.json because tauri-action could not match CJK signature names. */
async function generateVersionJson(assets) {
  const rules = [
    { key: "windows-x86_64-nsis", primary: "windows-x86_64", re: /^ADMT_.*_x64-setup\.exe$/i },
    { key: "windows-x86_64-msi", re: /^ADMT_.*_x64_.*\.msi$/i },
    { key: "darwin-aarch64-app", primary: "darwin-aarch64", re: /^ADMT_.*aarch64.*\.app\.tar\.gz$/i },
    // Intel Mac（x86_64）更新包：ADMT_x64.app.tar.gz
    { key: "darwin-x86_64-app", primary: "darwin-x86_64", re: /^ADMT_.*x64\.app\.tar\.gz$/i },
    { key: "linux-x86_64-appimage", primary: "linux-x86_64", re: /^ADMT_.*_amd64\.AppImage$/i },
  ];
  const platforms = {};
  for (const rule of rules) {
    const asset = assets.find((a) => rule.re.test(a.name));
    const sig = asset && assets.find((a) => a.name === `${asset.name}.sig`);
    if (!sig) continue;
    const entry = { signature: await readAssetText(sig), url: asset.browser_download_url };
    platforms[rule.key] = entry;
    if (rule.primary && !platforms[rule.primary]) platforms[rule.primary] = entry;
  }
  return {
    version: tag.replace(/^v/, ""),
    notes: `ADMT ${tag}`,
    pub_date: new Date().toISOString(),
    platforms,
  };
}

async function main() {
  console.log(`[normalize] release ${repo} ${tag}`);
  let release = await findReleaseByTag(tag);
  let assets = [...release.assets];
  const renameMap = new Map();

  for (const asset of assets) {
    const next = targetName(asset.name);
    if (next !== asset.name) renameMap.set(asset.name, next);
  }

  if (renameMap.size > 0 && !noRename) {
    console.log(`[rename] ${renameMap.size} asset(s):`);
    for (const [from, to] of renameMap) {
      console.log(`  ${from} -> ${to}`);
      if (!dryRun) {
        await request(`${api}/repos/${repo}/releases/assets/${assets.find((a) => a.name === from).id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: to }),
        });
      }
    }
  } else {
    console.log("[rename] nothing to do");
  }

  // Recompute from the current release state so checksum names are final.
  if (!dryRun && !noRename) {
    release = await findReleaseByTag(tag);
    assets = [...release.assets];
  }

  // latest.json: signatures are embedded strings, only URLs need rewriting.
  // If the release never had one (CJK signature matching can fail in tauri-action), generate it.
  // macOS 拆成 arm64 / x64 两个 job 后，tauri-action 的「读-合并-写」可能丢条目，
  // 所以这里每次都按资产现状补齐缺失的平台键（只增不减，不覆盖已有签名）。
  const versionAsset = assets.find((a) => a.name === "latest.json");
  if (!dryRun && !noRename) {
    if (versionAsset) {
      const version = JSON.parse(await readAssetText(versionAsset));
      version.platforms = version.platforms || {};
      let patched = 0;
      for (const platform of Object.values(version.platforms)) {
        if (typeof platform.url !== "string") continue;
        const idx = platform.url.lastIndexOf("/");
        if (idx < 0) continue;
        let oldName;
        try {
          oldName = decodeURIComponent(platform.url.slice(idx + 1));
        } catch {
          oldName = platform.url.slice(idx + 1);
        }
        const next = renameMap.get(oldName);
        if (next) {
          platform.url = `${platform.url.slice(0, idx + 1)}${encodeURIComponent(next)}`;
          patched += 1;
        }
      }

      const fresh = await generateVersionJson(assets);
      let added = 0;
      for (const [key, entry] of Object.entries(fresh.platforms)) {
        if (!version.platforms[key]) {
          version.platforms[key] = entry;
          added += 1;
        }
      }
      const total = Object.keys(version.platforms).length;
      console.log(
        `[latest.json] rewrote ${patched} updater URL(s), added ${added} missing entry/entries (total ${total})`,
      );

      if (patched > 0 || added > 0) {
        await deleteAsset(versionAsset);
        await uploadAsset(release.upload_url, "latest.json", JSON.stringify(version, null, 2), "application/json");
      } else {
        console.log("[latest.json] unchanged");
      }
    } else {
      const version = await generateVersionJson(assets);
      console.log(`[latest.json] generated ${Object.keys(version.platforms).length} platform entry/entries`);
      await uploadAsset(release.upload_url, "latest.json", JSON.stringify(version, null, 2), "application/json");
    }
  }

  const files = {};
  for (const asset of assets) {
    if (!isInstaller(asset.name)) continue;
    console.log(`[md5] ${asset.name} (${(asset.size / 1048576).toFixed(1)} MB)`);
    const md5 = dryRun ? "dry-run" : await md5OfAsset(asset);
    files[asset.name] = { md5, size: asset.size };
  }

  const manifest = {
    version: tag.replace(/^v/, ""),
    tag,
    generatedAt: new Date().toISOString(),
    files,
  };

  writeFileSync("checksums.json", `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`[checksums] wrote ${Object.keys(files).length} installer checksum(s)`);

  if (!dryRun) {
    const old = assets.find((a) => a.name === "checksums.json");
    if (old) await deleteAsset(old);
    await uploadAsset(
      release.upload_url,
      "checksums.json",
      JSON.stringify(manifest, null, 2),
      "application/json",
    );
    console.log("[checksums] uploaded to release");
  }

  // Regression guard: names + updater URLs must stay valid.
  if (!dryRun) {
    release = await findReleaseByTag(tag);
    const finalAssets = release.assets;
    const bad = finalAssets.filter((a) => !KEEP_NAMES.has(a.name) && !/^ADMT[-_]/.test(a.name));
    if (bad.length > 0) {
      throw new Error(`assets without ADMT prefix: ${bad.map((a) => a.name).join(", ")}`);
    }
    const versionAssetFinal = finalAssets.find((a) => a.name === "latest.json");
    if (versionAssetFinal) {
      const finalVersion = JSON.parse(await readAssetText(versionAssetFinal));
      const names = new Set(finalAssets.map((a) => a.name));
      for (const [key, platform] of Object.entries(finalVersion.platforms || {})) {
        const urlName = decodeURIComponent(platform.url.slice(platform.url.lastIndexOf("/") + 1));
        if (!names.has(urlName)) {
          throw new Error(`latest.json ${key} points to missing asset ${urlName}`);
        }
      }
      console.log("[verify] all assets prefixed and all updater URLs resolve");
    }
  }
}

main().catch((error) => {
  console.error(`[normalize] failed: ${error.message}`);
  process.exit(1);
});
