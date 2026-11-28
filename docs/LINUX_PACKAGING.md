# Linux 发行包说明（包名合规与工具路径）

适用版本：1.5.8 起。本文记录两个曾经导致 Linux deb「装不上 / ADB 全废」的问题，以及防回归措施。macOS 是否受同类影响见第 7 节。

## 1. 中文包名：dpkg 拒装

**现象**：`dpkg -i` 直接报错，control 里是 `Package: 玩机管家`。用户此前只能手工把该字段改成 `admt` 后重打包安装，因此系统里已登记的包名就是 `admt`。

**根因**：Tauri 的 Debian 打包器用 `heck::AsKebabCase(settings.product_name())` 生成 control 的 `Package` 字段。中文不会被转写，原样保留，而 Debian 包名必须是 `[a-z0-9][a-z0-9+.-]*`。同一个 `productName` 还决定：

- deb 文件名 `玩机管家_1.5.7_amd64.deb`
- 资源安装目录 `usr/lib/玩机管家/`
- `.desktop` 文件名与 `usr/share/doc/` 子目录名
- rpm / AppImage 的名称

**修复**：新增 `src-tauri/tauri.linux.conf.json`：

```json
{
  "productName": "admt"
}
```

Tauri CLI 会**自动按平台查找并深度合并** `tauri.linux.conf.json`（见 `tauri build --help` 的 `--config` 说明），无需改 CI 参数、无需改 npm 脚本。只覆盖这一个字段，把改动面压到最小：二进制名仍由 Cargo 包名决定（与 Windows / macOS 一致），不做重命名。合并后：

| 项 | 结果 |
|---|---|
| `Package` | `admt`（合法，且与 1.3.3 起用户系统里的包名一致，可直接 `dpkg -i` 升级） |
| deb 文件名 | `admt_<version>_amd64.deb` |
| 可执行文件 | `/usr/bin/admt-lacs`（Cargo 包名，`.desktop` 的 Exec / Icon 由 Tauri 自动填） |
| 资源目录 | `/usr/lib/admt/`（含 `tools/adb-bin`、`tools/scrcpy`、`config`、`resource`） |
| `.desktop` | `/usr/share/applications/admt.desktop` |

**不影响 Windows / macOS**：平台专属配置只在 Linux 构建时加载，主配置 `tauri.conf.json` 的中文 `productName` 保持不变，Windows 安装包名、升级路径、exe 名都不变。窗口标题、关于页、托盘与 i18n 仍显示「玩机管家」。

> 已知可见变化：Linux 桌面入口的 `Name` 显示为 `admt`，`Comment` 仍为中文 `shortDescription`。若需要中文 `Name`，可加 `bundle.linux.deb.desktopTemplate` 指向自定义模板（`src-tauri/` 下的相对路径），模板变量有 `name / exec / icon / categories / comment / exec_arg / mime_type`；把 `Name={{name}}` 改成 `Name=玩机管家`、`Name[en]={{name}}` 即可。该项属于可选增强，未纳入默认配置以降低构建风险。

## 2. 打包路径 bug：ADB executable not found

**现象**：deb 把工具装到 `/usr/lib/玩机管家/tools/adb-bin/`，程序启动即报 `ADB executable not found`，设备检测不可用。

**根因**：Tauri Linux 打包器把 `bundle.resources` 复制到 `data/usr/lib/<productName>/`，主程序在 `data/usr/bin/<binary>` —— **两者不同级**。而 `cache.rs` 的 ADB / Fastboot 路径发现只枚举 `current_exe().parent()`（Linux 上即 `/usr/bin`）下的 `tools/adb-bin/adb`、`tools/adb/...`，永远找不到 `/usr/lib/<name>/tools/adb-bin/adb`。`screen_mirror.rs` 的 scrcpy 查找同样只查 exe 同级。

Windows 资源与 exe 同级，所以这个 bug 只在 Linux（以及 macOS 的 `.app/Contents/Resources`）暴露。

**修复**：新增 `src-tauri/src/paths.rs`，集中给出「资源根目录」候选：

- Windows / 便携版：`exe 同级`、`exe 同级/resources`
- Linux deb / rpm：`/usr/lib/admt`、`/usr/lib/玩机管家`（兼容旧包）、`/usr/lib/admt-lacs`
- Linux AppImage：`$APPDIR/usr/lib/<name>`
- Linux 兜底：扫描 `/usr/lib` 一级目录，自动收编任何含 `tools/` 的资源目录（覆盖历史/自定义 `productName`）
- macOS：`Contents/Resources`（由 exe 目录的父目录词法推导，等价于官方 `resource_dir()` 的 `${exe_dir}/../Resources`，但返回路径不带 `..`）
- cargo 输出目录：`exe 同级/../lib/<name>`

`find_in_roots()` 按「根 × 相对路径」顺序查找第一个存在的文件。接入点：

- `cache.rs` 的 `find_adb_path` / `find_fastboot_path`
- `adb/scrcpy/screen_mirror.rs` 的 `find_scrcpy_executable`
- `commands/adb_fastboot.rs` 的 `diagnose_adb_fastboot_paths` 新增 `resource_roots` 诊断字段

同时保留原有开发环境回退与 `INVALID_*_PATH` 兜底，Windows / macOS 行为等价。

> 兼容性说明：1.5.7 及更早版本（中文 `productName`）安装的资源在 `/usr/lib/玩机管家/`，解析器同样覆盖；但升级到 1.5.8 时 dpkg 会按新包记录替换为 `/usr/lib/admt/`。旧目录残留不影响使用。

## 3. 从旧版升级

用户此前手工把 control 改成 `admt` 安装的 1.5.7，包名已是 `admt`。新 deb 同名同版本链，`dpkg -i admt_1.5.8_amd64.deb` 会执行正常升级：移除旧的 `/usr/lib/玩机管家/` 文件、安装 `/usr/lib/admt/`。无需先卸载。

## 4. 本地构建（Linux）

```bash
npm ci
npm run prepare:tools     # 覆盖 linux/ 源目录到 tools/ 生效目录，并补 chmod 755
npm run build
npm run tauri:build        # CLI 自动合并 tauri.linux.conf.json
```

产物在 `src-tauri/target/release/bundle/deb/admt_<version>_amd64.deb`（另有 rpm / AppImage）。
`npm run prepare:tools` 必须执行：git 在 Windows 检出的 Linux 二进制没有执行位，该脚本会给 `adb`、`fastboot`、`scrcpy`、`scrcpy-server` 补 `755`。

## 5. CI 防回归（release.yml Linux job）

- `Rust path resolver tests`（Linux + macOS job）：`cargo test --manifest-path src-tauri/Cargo.toml --lib paths`，验证 deb 布局 `/usr/lib/admt/tools/adb-bin/adb` 与 `.app` 布局 `Contents/Resources/tools/adb-bin/adb` 均可被解析。过滤词不能写成 `paths::`——末尾冒号会被 YAML plain scalar 误判为映射分隔符。
- `validate Linux deb package`：构建后校验
  1. `dpkg-deb -f <deb> Package` 匹配 `^[a-z0-9][a-z0-9+.-]*$` 且等于 `admt`，deb 文件名以 `admt_` 开头；
  2. `dpkg-deb -c` 中存在 `usr/lib/admt/tools/adb-bin/adb` 与 `fastboot`；
  3. `dpkg-deb -x` 解包后两个二进制具备执行位。

任一项失败即让该 job 失败，避免再发出「装不上 / ADB 全废」的包。

## 6. 现场排查命令

```bash
dpkg-deb -f admt_1.5.8_amd64.deb Package        # 应为 admt
dpkg-deb -c admt_1.5.8_amd64.deb | grep tools    # 应看到 usr/lib/admt/tools/adb-bin/adb
ls -l /usr/lib/admt/tools/adb-bin/adb           # 应有 x 位
/usr/lib/admt/tools/adb-bin/adb version         # 应输出 Android Debug Bridge version
```

应用内可调用诊断命令 `diagnose_adb_fastboot_paths`，查看 `resource_roots`、`cached_adb_path`、`adb_exists` 字段。

## 7. macOS 对照

### 7.1 中文包名：不适用

macOS 没有 Debian 包名规范，中文 `productName` 合法，**不需要** `tauri.macos.conf.json` 覆盖（覆盖反而会把中文显示名改成英文）。Tauri macOS 打包器（`tauri-bundler/src/bundle/macos/app.rs`）的字段来源：

| 产物 / Info.plist 字段 | 取值 | 是否中文 | 约束 |
|---|---|---|---|
| `.app` 目录名 | `productName` + `.app` | 是 | 合法，macOS 文件系统 UTF-8（微信、钉钉同理） |
| `CFBundleDisplayName` / `CFBundleName` | `productName` | 是 | 合法 |
| `CFBundleIdentifier` | `identifier` = `com.lacs.admt` | 否 | 必须 ASCII 反向 DNS，当前合规 |
| `CFBundleExecutable` | Cargo 输出二进制名 | 否 | 不是 `productName`，中文不会进可执行文件名 |

结论：Linux 的「`Package: 玩机管家` 被 dpkg 拒装」在 macOS 不存在。

### 7.2 资源路径：同样中招，本轮已一并修复

`.app` 的二进制在 `Contents/MacOS/`，而 `settings.copy_resources(&resources_dir)` 把 `bundle.resources` 复制到 `Contents/Resources/`（保留 `tools/adb-bin`、`tools/scrcpy` 层级）——**与 Linux 的 `/usr/bin` vs `/usr/lib/<name>` 完全同病**。旧代码只枚举 `current_exe().parent()`，因此 1.5.7 及更早的 macOS 版同样会报 `ADB executable not found`、投屏找不到 scrcpy。

本轮 `paths.rs` 的 macOS 分支从 `Contents/MacOS` 的父目录词法推导出 `Contents/Resources`（等价于 Tauri 官方 `resource_dir()` 的 `${exe_dir}/../Resources`，但返回路径不带 `..`，也不做 `canonicalize` 以免引入符号链接 / Windows UNC 前缀），已覆盖；`macos_app_bundle_layout_is_discoverable` 单测固定了这个布局（写测试时正是它抓出「带 `..` 的根返回路径不干净」并顺手修正），`Rust path resolver tests` 现在也在 macOS job 上跑，让该 `#[cfg]` 分支在真实 macOS 上编译验证。

工具二进制本身齐备：`tools/macos/adb-bin/{adb,fastboot}` 是 x86_64 + arm64 universal，`scrcpy` 由 `prepare:tools` 按 `process.arch` 在 `scrcpy-aarch64` / `scrcpy-x86_64` 中选择并补 `755`。路径修好后即可正常运行。

### 7.3 macOS 特有、本轮未覆盖的风险（与 Linux 无关）

1. **未签名 / 未公证**：`release.yml` 未配置 `APPLE_SIGNING_IDENTITY` 与公证凭据；`app.rs` 只在能取得 keychain 时才执行 `sign()` + `notarize()`，否则连 `remove_extra_attr` 都跳过。用户从 dmg 安装后会撞 Gatekeeper「来自身份不明的开发者」，需右键打开或 `xattr -cr /Applications/玩机管家.app`。
2. **嵌套 Mach-O 不会被签名**：bundler 的 `NESTED_CODE_FOLDER` 只有 `MacOS / Frameworks / Plugins / Helpers / XPCServices / Libraries`，`Resources` 不在其中。即使将来启用签名，`Contents/Resources/tools/adb-bin/{adb,fastboot}` 仍是未签名嵌套代码，`codesign --verify --deep --strict` 与 Apple 公证可能报错；届时需用 `bundle.macos.files` 改放位置或打包后单独补签。
3. **单架构产物**：`macos-latest` 只构建一种架构，`.app` 不是 universal（adb/fastboot 已是 universal，主程序不是）。要让 Intel Mac 也能装，需 `--target universal-apple-darwin` 或双架构矩阵后合并。
4. **冗余资源**：`bundle.resources` 里的 `tools/lacs` 是 Windows 的 `.bat` 脚本，`prepare:tools` 在非 Windows 平台跳过它，但目录仍在仓库中，会一并打进 `.app`（无害，仅多占体积）。
