# 玩机管家 (ADMT - Android Device Management Tool)

**基于 Tauri v2 + Rust + React 打造的跨平台 Android 设备管理与玩机刷机工具**

**官方网站**: [https://admt.lacs.cc](https://admt.lacs.cc)

[English](./README.en.md) | 简体中文

桌面端、Web 版与共享包的仓库边界见 [项目结构说明](./docs/PROJECT_STRUCTURE.md)。

[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Tauri](https://img.shields.io/badge/Tauri-v2-FFC107.svg?logo=tauri)](https://tauri.app)
[![React](https://img.shields.io/badge/React-18-61DAFB.svg?logo=react)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6.svg?logo=typescript)](https://www.typescriptlang.org/)
[![Rust](https://img.shields.io/badge/Rust-1.75+-000000.svg?logo=rust)](https://www.rust-lang.org/)

<p align="center">
  <img src="./public/github/bg.png" alt="玩机管家 ADMT 界面预览" width="100%" />
</p>

---

## 项目简介

**玩机管家 (ADMT)** 是一款面向 Android 玩机用户、刷机玩家与开发者的桌面端综合工具。底层采用 **Rust + Tauri v2** 原生架构，相比传统 Electron 应用内存占用更低、启动更快；界面基于 **React 18 + Fluent UI v9**，支持 Windows / macOS / Linux 三平台、简体中文 / 繁體中文 / English 三语，以及毛玻璃 / 亚克力窗口材质与圆角联动。

从连接设备、看硬件实时监控，到设备控制、投屏、装应用、传文件；从 Fastboot 刷机、解锁、9008 / BROM 深度刷机、救砖向导，到 Root 修补、多品牌 ROM 中心、设备互联与 AI 助手——ADMT 把 Android 玩机全流程收进一个现代化窗口。

### 核心特性

- **连接与设备概览**：USB 三步连接指引、无线调试（扫码配对 / IP 连接 / 手动配对 / 设备列表 / USB 转无线）；硬件实时状态卡片（电池、温度、存储、内存）与基本信息、硬件、系统、安全、网络五类信息。
- **硬件实时监控**：CPU 多核利用率与频率、内存、实时温度、电量与功率、网络流量、GPU 状态曲线，支持 1 分钟–1 小时时间窗、曲线显隐、截图与数据导出。
- **重启与辅助**：一键重启到系统 / Recovery / Bootloader / Fastboot / 9008 / 关机；重启 / 结束 ADB 服务、安装驱动、USB 3.0 修复、打开设备管理器与任务管理器。
- **系统专区**：设备控制（导航与系统按键、媒体与音量、网络与硬件开关、屏幕 / 动画 / 电池模拟）、Scrcpy 设备投屏与按键映射（Beta）、应用安装与管理、可视化文件管理。
- **刷机专区**：分区管理、单镜像 A/B 四模式刷写、小米 / OPPO / 一加 / 真我完整线刷包、多路径解锁工具、高通 9008 EDL 与 MTK BROM 深度刷机、按症状分诊的救砖向导。
- **Root 专区**：Magisk / KernelSU / SukiSU / APatch 一键 Root、镜像修补、模块与 LSPosed 管理、su 授权管理与高级设置。
- **在线资源**：软件商店、多品牌 ROM 中心（识别当前机型自动拉取、服务商线路一键测速、在线按需提取分区镜像）、Skills 技能库、内置 MCP 服务与统一下载管理。
- **设备互联中心**：同一局域网自动发现与配对，剪贴板双向同步、文件快传、手机通知流转，独立悬浮窗常驻。
- **AI 智能助手**：独立窗口对话，自备模型 API；在智能代理 + MCP 协同开启后可生成并执行 ADB / Fastboot 指令，支持技能注入、对话产物与 Token 统计。
- **命令行工具与软件日志管理**：ADB / Fastboot 终端、快捷命令库、交互式终端；软件运行日志分级筛选、搜索、导出、载入历史与 AI 解释。
- **现代桌面体验**：全局搜索（Ctrl+K）、独立子窗口、毛玻璃 / 亚克力窗口材质、深浅主题与内容密度、圆角风格全局联动、应用内自动更新。

---

## 架构与技术选型

前端采用 **React 18 + Fluent UI v9**，跨进程通信通过 **Tauri v2 IPC** 直接驱动原生二进制（ADB、Fastboot、Scrcpy）及系统底层能力。

```text
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│                                  玩机管家 (ADMT) 前端交互层                                │
├──────────────────────────────────────────────────────────────────────────────────────────┤
│ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ │
│ │ 主页中心      │ │ 系统专区      │ │ 刷机专区      │ │ Root 专区     │ │ 在线资源      │ │
│ └──────────────┘ └──────────────┘ └──────────────┘ └──────────────┘ └──────────────┘ │
│ ┌──────────────────────────────────────────────────────────────────────────────────────┐ │
│ │ 底部工具组：设备互联中心 · AI 智能助手 · 命令行工具 · 软件日志管理（独立窗口）              │ │
│ └──────────────────────────────────────────────────────────────────────────────────────┘ │
├──────────────────────────────────────────────────────────────────────────────────────────┤
│                        Zustand 状态管理 · i18next 多语言 · Fluent 主题                    │
├──────────────────────────────────────────────────────────────────────────────────────────┤
│                             Tauri v2 IPC / Commands (Rust 核心)                            │
├──────────────────────────────────────────────────────────────────────────────────────────┤
│   ADB Platform Tools  │  Fastboot / EDL  │  Scrcpy Engine  │  HTTP / Updater / 本地存储   │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 功能模块详解

### 1. 主页中心

顶部四个页签：**连接设备、设备概览、实时监控、重启与辅助**。

- **连接设备**：三步连接指南（开启开发者选项 → 启用 USB 调试 → 连接并信任授权），官方文档与进阶模式指南（文档中心、视频教程、系统 / 恢复 / 引导 / EDL 模式），无线调试配对弹窗。
- **设备概览**：电池电量、设备温度、内部存储、运行内存状态卡片（支持自动刷新间隔），下方五类信息页签与一键复制。
- **实时监控**：CPU 性能、运行内存、实时温度、电量与功率、网络流量、GPU 状态，1 分钟 / 10 分钟 / 30 分钟 / 1 小时窗口，利用率 / 频率切换、显示全部曲线、截图与导出。
- **重启与辅助**：系统 / 恢复 / 引导 / 快速引导 / 高通深刷 9008 / 关机六种重启，以及重启 ADB 服务、结束 ADB 服务、安装设备驱动、USB 3.0 修复、设备管理器、任务管理器。

| 连接向导 | 无线调试配对 |
| :---: | :---: |
| <img src="./public/github/screens/connect-guide.webp" alt="连接向导" width="100%" /> | <img src="./public/github/screens/wireless-debug.webp" alt="无线调试配对" width="100%" /> |
| **设备概览** | **硬件实时监控** |
| <img src="./public/github/screens/home-overview.webp" alt="设备概览" width="100%" /> | <img src="./public/github/screens/hardware-monitor.webp" alt="硬件实时监控" width="100%" /> |
| **重启与辅助** | |
| <img src="./public/github/screens/reboot-assist.webp" alt="重启与辅助" width="100%" /> | |

### 2. 系统专区

- **设备控制**：按键与开关（基础导航与系统按键、媒体与音量、Wi-Fi / 移动数据 / 飞行模式 / 自动旋转 / 亮度）、屏幕与显示（分辨率、DPI、字体缩放）、动画与电源、电池与模拟。
- **设备投屏**：Scrcpy 画质预设、分辨率、H.264 / H.265 编码、比特率、帧率限制，行为控制选项（触控点、常亮、息屏、音频、置顶、鼠标控制），按键映射（Beta）。
- **应用安装**：单个安装 / 批量安装、替换已存在应用、本地已下载 APK、安装历史与队列。
- **应用管理**：按包名搜索与状态筛选（所有 / 系统 / 当前 / 已冻结），卸载、冻结 / 解冻、强制停止、清除数据、导出 APK、列表导入导出与 AI 审计（Beta）。
- **文件管理**：快速访问常用目录、面包屑路径、排序、上传文件、导出到电脑、批量导出、复制路径与打开导出目录。

| 设备控制 | 设备投屏 |
| :---: | :---: |
| <img src="./public/github/screens/device-control.webp" alt="设备控制" width="100%" /> | <img src="./public/github/screens/screen-mirror.webp" alt="设备投屏" width="100%" /> |
| **应用安装** | **应用管理** |
| <img src="./public/github/screens/app-install.webp" alt="应用安装" width="100%" /> | <img src="./public/github/screens/app-manager.webp" alt="应用管理" width="100%" /> |
| **文件管理** | |
| <img src="./public/github/screens/file-manager.webp" alt="文件管理" width="100%" /> | |

### 3. 刷机专区

- **分区管理**：列出 Fastboot 分区、容量、槽位与用途，支持导出分区镜像备份。
- **刷写工具（镜像/线刷包）**：单镜像 `.img` 四选一模式（A/B 双槽、仅 A、仅 B、直接刷入）；完整线刷包支持小米、OPPO、一加、真我，提供线刷清数据、线刷不清数据、线刷清数据并回锁。
- **解锁工具**：小米 / OPPO / 一加 / 真我，按解锁路径（MIUI 老版、HyperOS 社区资格、MTK 强解、高通特定版本、降级解锁、骁龙 8 系列）展示步骤与风险。
- **深度刷机**：高通 9008 (EDL)、MTK 深刷 (BROM)、9008 线刷、MTK 线刷，内置驱动与工具环境体检、进入模式指引。
- **救砖向导**：环境自检（ADB / Fastboot / 设备状态）+ 症状分诊（黑砖、卡屏 / Logo、无限重启、进不了系统、9008 / BROM、其他）。

| 单镜像刷写 | 完整线刷包 |
| :---: | :---: |
| <img src="./public/github/screens/image-flash.webp" alt="单镜像刷写" width="100%" /> | <img src="./public/github/screens/fastboot-rom.webp" alt="完整线刷包" width="100%" /> |
| **解锁工具** | **深度刷机** |
| <img src="./public/github/screens/unlock-tools.webp" alt="解锁工具" width="100%" /> | <img src="./public/github/screens/deep-flash.webp" alt="深度刷机" width="100%" /> |
| **救砖向导** | |
| <img src="./public/github/screens/rescue-wizard.webp" alt="救砖向导" width="100%" /> | |

### 4. Root 专区

- **一键 Root**：Magisk / KernelSU / SukiSU / APatch，支持分区选择、KMI 检测、SuperKey 设置、修补与刷入。
- **镜像修补**：PC 端脱机修补 boot / recovery 镜像。
- **模块管理**：Magisk / KernelSU / LSPosed 模块查看、启停、删除、在线核心模块库与本地安装。
- **高级设置**：性能模式、强制深色模式、丝滑动画、SELinux 模式切换。
- **授权管理**：Root 状态、su 路径与版本、提权测试与授权日志。

### 5. 在线资源

- **软件商店**：常用驱动、刷机工具与玩机软件检索下载。
- **ROM 中心**：小米 / OPPO / 一加 / 真我固件检索，识别当前机型自动拉取，服务商线路一键测速，在线按需提取分区镜像。
- **Skills 技能库**：技能注入 AI 会话，按机型与场景给出专家级操作建议。
- **MCP 服务与工具**：内置 16 项工具，向外部 AI 客户端暴露设备管理、ADB、Fastboot 与文件能力。
- **下载管理**：统一查看进度、速度、保存位置并启动或打开目录。

| 软件商店 | ROM 中心 |
| :---: | :---: |
| <img src="./public/github/screens/online-store.webp" alt="软件商店" width="100%" /> | <img src="./public/github/screens/rom-center.webp" alt="ROM 中心" width="100%" /> |
| **Skills 技能库** | **MCP 服务与工具** |
| <img src="./public/github/screens/skills-library.webp" alt="Skills 技能库" width="100%" /> | <img src="./public/github/screens/mcp-tools.webp" alt="MCP 服务与工具" width="100%" /> |

### 6. 底部工具与软件设置

- **设备互联中心**：局域网 UDP 发现 + /24 兼容扫描、6 位配对码绑定、剪贴板双向同步、文件快传、通知流转。
- **AI 智能助手**：推荐方案首页、多会话历史、智能代理（自动 / 审核）与 MCP 协同开关、右侧对话产物与 Token 统计。
- **命令行工具**：ADB / Fastboot / Sideload / EDL 自动分派，快捷命令库、交互式终端与 AI 解释。
- **软件日志管理**：级别 / 分类 / 关键字过滤、导出、复制、载入历史、打开日志目录与 AI 解释。
- **软件设置**：通用（基础设置、显示设置含背景与窗口材质）、设备与互联、AI 与扩展、数据与安全（安全屏障、缓存、本地备份、WebDAV）、关于与帮助，支持设置搜索定位。

| AI 智能助手 | 命令行工具 |
| :---: | :---: |
| <img src="./public/github/screens/ai-assistant.webp" alt="AI 智能助手" width="100%" /> | <img src="./public/github/screens/command-line.webp" alt="命令行工具" width="100%" /> |
| **软件日志管理** | **基础设置** |
| <img src="./public/github/screens/logs-manager.webp" alt="软件日志管理" width="100%" /> | <img src="./public/github/screens/settings-general.webp" alt="基础设置" width="100%" /> |
| **显示设置** | **设备设置** |
| <img src="./public/github/screens/settings-display.webp" alt="显示设置" width="100%" /> | <img src="./public/github/screens/settings-device.webp" alt="设备设置" width="100%" /> |
| **AI 设置** | **数据与安全** |
| <img src="./public/github/screens/settings-ai.webp" alt="AI 设置" width="100%" /> | <img src="./public/github/screens/settings-data-security.webp" alt="数据与安全" width="100%" /> |
| **关于页面** | |
| <img src="./public/github/screens/settings-about.webp" alt="关于页面" width="100%" /> | |

> 更详细的逐项说明与截图见官网文档：[https://admt.lacs.cc/docs/features/overview](https://admt.lacs.cc/docs/features/overview)

---

## 深度进阶刷机与救砖指南

### Boot 镜像提取与 Root 修补

1. 从「在线资源 → ROM 中心」获取与机型匹配的官方固件包。
2. 在「刷机专区 → 刷写工具」或固件详情弹窗中提取 `boot.img`（Android 13+ GKI 机型选 `init_boot.img`）。
3. 进入「Root 专区 → 一键 Root」，选择镜像与 Root 方案（Magisk / KernelSU / SukiSU / APatch）完成修补。
4. 刷入修补后的镜像，重启后在 Root 管理器中确认授权。

### 救砖原则

1. 先用「刷机专区 → 救砖向导」做环境自检并选择对应症状，不要多个工具混用。
2. 黑砖 / 无反应优先确认数据线与 USB 2.0 后置口，再按高通 9008（EDL）或 MTK BROM 路径进入深度刷机。
3. 任何刷写前确认：机型与固件匹配、电量 50% 以上、已备份数据、不要中途拔线。

---

## 性能优势与横向对比

| 评估维度 / 指标 | 传统 Electron 刷机软件 | 纯命令行工具 (ADB CLI) | **玩机管家 (ADMT - Tauri v2)** |
| :--- | :--- | :--- | :--- |
| **内存占用 (RAM)** | 约 300MB - 800MB | 约 10MB | **约 40MB - 90MB** |
| **安装包体积** | 约 120MB - 250MB | 约 5MB - 10MB | **约 15MB - 25MB** |
| **冷启动速度** | 3 ~ 8 秒 | 即时 | **< 0.8 秒** |
| **GUI 可视化** | 有 | 无 (纯 CLI) | **现代 Fluent UI + 毛玻璃 / 亚克力材质** |
| **无线 ADB / 投屏** | 复杂配置或收费软件 | 手动敲复杂命令 | **无线配对 / 一键连接，Scrcpy 投屏与按键映射** |
| **刷机与救砖** | 依赖多个独立工具 | 手动查命令 | **镜像 / 线刷包 / 解锁 / 9008 / 救砖向导一站式** |
| **AI 与自动化** | 无 | 无 | **AI 智能助手 + 内置 MCP 服务 + 技能库** |
| **跨平台支持** | Windows / macOS | Windows / Mac / Linux | **Windows / macOS / Linux** |

---

## 技术栈全景

- **前端交互层**：React 18.3、TypeScript 5.9、Microsoft Fluent UI v9、Framer Motion、Zustand 5、i18next 25、Recharts 3、xterm 6、Vite
- **原生后端层**：Rust 1.75+、Tauri v2、Tauri Commands / Events、插件（updater / process / log / http / fs / dialog / shell / notification / autostart / opener）
- **原生工具链**：ADB Platform Tools、Fastboot、Scrcpy、Payload / 固件解包与平台刷机组件
- **构建与质量**：Vite、Vitest、ESLint、`tsc --noEmit`、Cargo check / test、GitHub Actions 三平台矩阵

---

## 开发者编译与运行指南

### 1. 准备开发环境

1. **Node.js**：v18.0.0 或更高版本（推荐 LTS）
2. **Rust 环境**：安装 `rustc` 与 `cargo`（推荐 `rustup`）
3. **C++ 编译工具链**：
   - Windows：Visual Studio 2022「使用 C++ 的桌面开发」
   - macOS：Xcode Command Line Tools（`xcode-select --install`）
   - Linux：`build-essential`、`webkit2gtk` 等 Tauri v2 依赖

### 2. 获取代码与安装依赖

```bash
git clone https://github.com/LACS-Official/admt.git
cd admt
npm install
```

### 3. 启动开发模式

```bash
npm run tauri:dev
```

### 4. 质量检查与构建

```bash
npm run typecheck
npm run test:run
npm run build
npm run tauri:build
```

生产安装包生成在 `src-tauri/target/release/bundle/`。

---

## 项目文件目录结构说明

```text
admt/
├── .github/                    # Actions 工作流、Issue / PR 模板与社区文档
├── docs/                       # 项目结构、更新日志与专题文档
├── public/                     # 静态资源
├── src/                        # React 前端
│   ├── components/
│   │   ├── AdbTools/           # 设备控制、设备投屏、应用安装、应用管理、文件管理
│   │   ├── Bar/                # 标题栏、状态栏
│   │   ├── Common/             # 全局通用组件（版本检查、搜索弹窗等）
│   │   ├── Companion/          # 设备互联中心悬浮窗
│   │   ├── Console/            # AI 智能助手、命令行工具、软件日志管理窗口
│   │   ├── DeviceInfo/         # 设备概览、硬件实时状态、信息项
│   │   ├── FlashZone/          # 分区管理、刷写工具、深度刷机、救砖向导、ROM 中心
│   │   ├── Home/               # 主页中心、连接指南、硬件监控、重启与辅助
│   │   ├── MainContent/        # 侧边栏与页面调度
│   │   ├── Modals/             # 通用弹窗
│   │   ├── OnlineResources/    # 软件商店、Skills、MCP、下载管理
│   │   ├── Others/             # 命令执行与日志面板
│   │   ├── Root/               # 一键 Root、镜像修补、模块、授权与高级设置
│   │   ├── Settings/           # 设置页（分组导航、搜索高亮、材质与圆角）
│   │   ├── StartupFlow/        # 启动流程、隐私合规与新手引导
│   │   └── Tools/              # 小米解锁 / 线刷等专项工具
│   ├── config/                 # 配置
│   ├── i18n/                   # 多语言（zh-CN / zh-TW / en-US）
│   ├── services/               # Tauri Command 封装与业务服务
│   ├── stores/                 # Zustand 状态
│   ├── styles/                 # 全局 CSS、主题令牌与材质样式
│   ├── test/                   # Vitest 单元测试
│   ├── types/                  # TypeScript 类型
│   └── utils/                  # 工具函数
├── src-tauri/                  # Rust / Tauri 原生后端
│   ├── src/                    # ADB、Fastboot、Scrcpy、系统命令、ROM、MCP 等
│   ├── tools/                  # 平台二进制工具链
│   ├── capabilities/           # Tauri 权限
│   ├── Cargo.toml
│   └── tauri.conf.json
├── package.json
├── vite.config.ts
├── tsconfig.json
├── LICENSE                     # Apache License 2.0
├── README.md
└── README.en.md
```

---

## 常见问题与故障排查 (FAQ)

#### Q1: 插入手机后，玩机管家显示「未连接设备」怎么办？

1. 确认手机已开启开发者选项与「USB 调试」。
2. 检查手机屏幕是否弹出「允许这台电脑进行 USB 调试」，勾选「始终允许」并确认。
3. 更换数据线或主板后置 USB 口；Windows 可使用主页「重启与辅助 → USB 3.0 修复」或重装通用 ADB 驱动。

#### Q2: 开启 Scrcpy 屏幕镜像黑屏或连接失败？

1. 部分机型需在开发者选项开启「USB 调试（安全设置）- 允许通过 USB 模拟点击/输入」。
2. 确认没有其他占用 ADB 端口或 5037 端口的软件（模拟器、其他手机助手）。
3. 在投屏设置中切换编码格式为 H.264 并降低比特率 / 帧率。

#### Q3: 如何配置 AI 智能助手？

1. 进入「软件设置 → AI 设置」，选择或自定义模型提供商。
2. 填写模型名称、API 密钥与 Base URL，点击「测试连接」。
3. 在 AI 助手窗口中按需切换「智能代理」与「MCP 协同」；常规问答模式不会执行任何设备命令。

---

## 参与贡献与社区

欢迎提交 Bug 报告、功能提案、文档翻译与 Pull Request。参与前请阅读：

- [贡献指南](./.github/CONTRIBUTING.md)
- [行为准则](./.github/CODE_OF_CONDUCT.md)
- [安全策略](./SECURITY.md)
- [无障碍声明](./ACCESSIBILITY.md)

---

## 开源许可证与声明

本项目基于 [Apache License 2.0](./LICENSE) 协议开源。

- 您可以自由使用、修改、分发本项目代码，但须保留原作者的版权与开源协议声明。
- 版权所有 © 2020-2026 **领创工作室 (LACS Studio)** 及玩机管家项目全体贡献者。

<div align="center">

**如果玩机管家 (ADMT) 对你的刷机、开发或设备管理有所帮助，欢迎在 GitHub 上为我们点一个 Star！**

</div>
