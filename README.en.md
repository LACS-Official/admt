<div align="center">

# Android Device Management Tool (ADMT / 玩机管家)

**A Cross-Platform Android Device Management & Flashing Desktop Toolkit Built with Tauri v2 + Rust + React**

**Official Website**: [https://admt.lacs.cc](https://admt.lacs.cc)

English | [简体中文](./README.md)

[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Tauri](https://img.shields.io/badge/Tauri-v2-FFC107.svg?logo=tauri)](https://tauri.app)
[![React](https://img.shields.io/badge/React-18-61DAFB.svg?logo=react)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6.svg?logo=typescript)](https://www.typescriptlang.org/)
[![Rust](https://img.shields.io/badge/Rust-1.75+-000000.svg?logo=rust)](https://www.rust-lang.org/)

</div>

<p align="center">
  <img src="./public/github/bg.png" alt="ADMT Interface Preview" width="100%" />
</p>

---

## About ADMT

**ADMT (Android Device Management Tool / 玩机管家)** is an open-source desktop toolkit for Android power users, ROM flashers and developers. It is built on **Rust + Tauri v2** for low memory usage and fast startup, with a **React 18 + Fluent UI v9** frontend. It runs on Windows / macOS / Linux, ships in Simplified Chinese / Traditional Chinese / English, and supports glass / acrylic window materials with linked corner radii.

From connecting a device, live hardware monitoring, key control, screen mirroring, app and file management, to Fastboot flashing, unlocking, Qualcomm 9008 / MTK BROM deep flash, a symptom-based rescue wizard, Root patching, a multi-brand ROM center, LAN device companion and an AI assistant — ADMT covers the whole Android customization workflow in one modern window.

### Core Features

- **Connection & Device Overview**: 3-step USB connection guide, wireless debugging (QR pairing / IP connect / manual pairing / device list / USB-to-wireless); live status cards for battery, temperature, storage and RAM; five info tabs (basic, hardware, system, security, network).
- **Live Hardware Monitoring**: per-core CPU usage and frequency, RAM, temperature, battery and power, network traffic, GPU curves; 1 min–1 h time windows, curve toggles, screenshots and data export.
- **Reboot & Helper Tools**: reboot to system / recovery / bootloader / fastboot / 9008 / power off; restart or stop ADB service, install driver, USB 3.0 repair, Device Manager and Task Manager shortcuts.
- **System Zone**: device control (navigation/system keys, media/volume, network/hardware switches, display/animation/battery simulation), scrcpy screen mirroring with Key Mapping Beta, app installation & management, visual file manager.
- **Flash Zone**: partition manager, single-image flashing with four A/B modes, full fastboot ROM flashing for Xiaomi / OPPO / OnePlus / realme, unlock tools for multiple brands, Qualcomm 9008 EDL & MTK BROM deep flash, and a symptom-based Rescue Wizard.
- **Root Zone**: one-click Root for Magisk / KernelSU / SukiSU / APatch, image patching, Magisk / KernelSU / LSPosed module management, su authorization and advanced settings.
- **Online Resources**: software store, multi-brand ROM center (auto-fetch by detected model, one-click mirror latency test, on-demand partition image extraction), Skills library, built-in MCP server and unified download manager.
- **Device Companion**: LAN auto-discovery and pairing, two-way clipboard sync, fast file transfer and phone notification relay in a floating window.
- **AI Assistant**: standalone chat window with your own model API; generates and executes ADB / Fastboot commands when Agent mode + MCP Collaboration are enabled, with skill injection, chat artifacts and token usage.
- **Command Line Tool & Software Log Manager**: ADB / Fastboot terminal, quick command library, interactive terminal; log filtering, search, export, history loading and AI explanation.
- **Modern Desktop UX**: global search (Ctrl+K), standalone child windows, glass / acrylic window materials, light/dark theme, density, globally linked corner radii and in-app auto update.

---

## Architecture & Tech Stack

```text
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│                                   ADMT Frontend Layer                                      │
├──────────────────────────────────────────────────────────────────────────────────────────┤
│ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ │
│ │ Home Center  │ │ System Zone  │ │ Flash Zone   │ │ Root Zone    │ │ Online Hub   │ │
│ └──────────────┘ └──────────────┘ └──────────────┘ └──────────────┘ └──────────────┘ │
│ ┌──────────────────────────────────────────────────────────────────────────────────────┐ │
│ │ Bottom tools: Device Companion · AI Assistant · Command Line Tool · Log Manager        │ │
│ └──────────────────────────────────────────────────────────────────────────────────────┘ │
├──────────────────────────────────────────────────────────────────────────────────────────┤
│                    Zustand State · i18next Localization · Fluent UI Theme                   │
├──────────────────────────────────────────────────────────────────────────────────────────┤
│                             Tauri v2 IPC / Commands (Rust Core)                            │
├──────────────────────────────────────────────────────────────────────────────────────────┤
│   ADB Platform Tools  │  Fastboot / EDL  │  Scrcpy Engine  │  HTTP / Updater / Storage    │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Frontend**: React 18.3, TypeScript 5.9, Microsoft Fluent UI v9, Framer Motion, Zustand 5, i18next 25, Recharts 3, xterm 6, Vite
- **Native Backend**: Rust 1.75+, Tauri v2, Tauri Commands / Events, plugins (updater / process / log / http / fs / dialog / shell / notification / autostart / opener)
- **Native Toolchain**: ADB Platform Tools, Fastboot, Scrcpy, payload / firmware extraction and platform flashing components
- **Quality & Release**: Vitest, ESLint, `tsc --noEmit`, Cargo check / test, GitHub Actions matrix for Windows / macOS / Linux

---

## Feature Modules

### 1. Home Center

Four tabs: **Connect Device, Device Overview, Live Monitor, Reboot & Helpers**.

- **Connect Device**: 3-step connection guide (Developer Options → USB debugging → authorize), official docs & advanced mode guide (docs, video tutorials, system / recovery / bootloader / EDL modes), wireless debugging modal.
- **Device Overview**: live cards for battery, temperature, internal storage and RAM (configurable auto refresh), plus five info tabs and one-click copy.
- **Live Monitor**: CPU performance, RAM, temperature, battery & power, network traffic, GPU status; 1 / 10 / 30 / 60 minute ranges; usage / frequency toggle; show-all-curves; screenshots and export.
- **Reboot & Helpers**: system / recovery / bootloader / fastboot / Qualcomm 9008 / power off; restart or stop ADB service, install driver, USB 3.0 repair, open Device Manager / Task Manager.

| Connection Guide | Wireless Debug Pairing |
| :---: | :---: |
| <img src="./public/github/screens/connect-guide.webp" alt="Connection Guide" width="100%" /> | <img src="./public/github/screens/wireless-debug.webp" alt="Wireless Debug Pairing" width="100%" /> |
| **Device Overview** | **Live Hardware Monitor** |
| <img src="./public/github/screens/home-overview.webp" alt="Device Overview" width="100%" /> | <img src="./public/github/screens/hardware-monitor.webp" alt="Live Hardware Monitor" width="100%" /> |
| **Reboot & Helpers** | |
| <img src="./public/github/screens/reboot-assist.webp" alt="Reboot & Helpers" width="100%" /> | |

### 2. System Zone

- **Device Control**: keys & switches (navigation/system keys, media & volume, Wi-Fi / mobile data / airplane mode / auto-rotate / brightness), display (resolution, DPI, font scale), animation & power, battery simulation.
- **Screen Mirroring**: scrcpy quality presets, resolution, H.264 / H.265 codec, bitrate, FPS limit; behavior options (touch points, keep awake, screen off, audio, always on top, mouse control); Key Mapping Beta.
- **App Install**: single / batch install, replace existing app, local downloaded APKs, history and queue.
- **App Manager**: search by package name, status filters (all / system / current / frozen), uninstall, freeze / unfreeze, force stop, clear data, export APK, list import/export and AI Audit Beta.
- **File Manager**: quick access folders, breadcrumb path, sorting, upload, export to PC, batch export, copy path and open export folder.

| Device Control | Screen Mirroring |
| :---: | :---: |
| <img src="./public/github/screens/device-control.webp" alt="Device Control" width="100%" /> | <img src="./public/github/screens/screen-mirror.webp" alt="Screen Mirroring" width="100%" /> |
| **App Install** | **App Manager** |
| <img src="./public/github/screens/app-install.webp" alt="App Install" width="100%" /> | <img src="./public/github/screens/app-manager.webp" alt="App Manager" width="100%" /> |
| **File Manager** | |
| <img src="./public/github/screens/file-manager.webp" alt="File Manager" width="100%" /> | |

### 3. Flash Zone

- **Partition Manager**: list Fastboot partitions, sizes, slots and purposes; export partition images for backup.
- **Flash Tools (Image / Fastboot ROM)**: single `.img` with four modes (A/B, A only, B only, direct); full fastboot ROM for Xiaomi, OPPO, OnePlus, realme with wipe, keep-data and wipe-and-relock.
- **Unlock Tools**: unlock paths per brand and chipset with step-by-step guidance and risk notices.
- **Deep Flash**: Qualcomm 9008 (EDL), MTK BROM, 9008 fastboot, MTK fastboot with environment checks and mode-entry guidance.
- **Rescue Wizard**: environment self-check plus symptom triage (black screen, stuck at logo, boot loop, cannot boot, 9008 / BROM, other).

| Image Flash | Full Fastboot ROM |
| :---: | :---: |
| <img src="./public/github/screens/image-flash.webp" alt="Image Flash" width="100%" /> | <img src="./public/github/screens/fastboot-rom.webp" alt="Full Fastboot ROM" width="100%" /> |
| **Unlock Tools** | **Deep Flash** |
| <img src="./public/github/screens/unlock-tools.webp" alt="Unlock Tools" width="100%" /> | <img src="./public/github/screens/deep-flash.webp" alt="Deep Flash" width="100%" /> |
| **Rescue Wizard** | |
| <img src="./public/github/screens/rescue-wizard.webp" alt="Rescue Wizard" width="100%" /> | |

### 4. Root Zone

- **One-Click Root**: Magisk / KernelSU / SukiSU / APatch with partition selection, KMI detection, SuperKey, patch and flash.
- **Image Patching**: offline PC patching of boot / recovery images.
- **Module Manager**: Magisk / KernelSU / LSPosed modules, enable/disable, delete, online core module library and local install.
- **Advanced Settings**: performance mode, force dark mode, smooth animations, SELinux mode.
- **Authorization Manager**: Root status, su path/version, privilege test and authorization logs.

### 5. Online Resources

- **Software Store**: search and download drivers, flashing tools and utilities.
- **ROM Center**: Xiaomi / OPPO / OnePlus / realme firmware search, auto-fetch for the detected device, one-click mirror latency test, on-demand partition image extraction.
- **Skills Library**: inject expert skills into AI chat.
- **MCP Service & Tools**: 16 built-in tools exposed to external AI clients.
- **Download Manager**: progress, speed, save location, launch or open folder.

| Software Store | ROM Center |
| :---: | :---: |
| <img src="./public/github/screens/online-store.webp" alt="Software Store" width="100%" /> | <img src="./public/github/screens/rom-center.webp" alt="ROM Center" width="100%" /> |
| **Skills Library** | **MCP Service & Tools** |
| <img src="./public/github/screens/skills-library.webp" alt="Skills Library" width="100%" /> | <img src="./public/github/screens/mcp-tools.webp" alt="MCP Service & Tools" width="100%" /> |

### 6. Bottom Tools & Settings

- **Device Companion**: LAN UDP discovery + /24 fallback scan, 6-digit pairing code binding, two-way clipboard sync, fast file transfer, notification relay.
- **AI Assistant**: recommended plan home, multi-session history, Agent mode (auto / review) + MCP Collaboration switch, artifacts and token stats sidebar.
- **Command Line Tool**: ADB / Fastboot / Sideload / EDL auto dispatch, quick commands, interactive terminal and AI explanation.
- **Software Log Manager**: level / category / keyword filters, export, copy, load history, open log folder and AI explanation.
- **Settings**: General (basic & display settings including background / window material), Device & Companion, AI & Extensions, Data & Security (security lock, cache, local backup, WebDAV), About & Help — with search and highlight.

| AI Assistant | Command Line Tool |
| :---: | :---: |
| <img src="./public/github/screens/ai-assistant.webp" alt="AI Assistant" width="100%" /> | <img src="./public/github/screens/command-line.webp" alt="Command Line Tool" width="100%" /> |
| **Software Log Manager** | **General Settings** |
| <img src="./public/github/screens/logs-manager.webp" alt="Software Log Manager" width="100%" /> | <img src="./public/github/screens/settings-general.webp" alt="General Settings" width="100%" /> |
| **Display Settings** | **Device Settings** |
| <img src="./public/github/screens/settings-display.webp" alt="Display Settings" width="100%" /> | <img src="./public/github/screens/settings-device.webp" alt="Device Settings" width="100%" /> |
| **AI Settings** | **Data & Security** |
| <img src="./public/github/screens/settings-ai.webp" alt="AI Settings" width="100%" /> | <img src="./public/github/screens/settings-data-security.webp" alt="Data & Security" width="100%" /> |
| **About Page** | |
| <img src="./public/github/screens/settings-about.webp" alt="About Page" width="100%" /> | |

> Detailed per-feature documentation and screenshots: [https://admt.lacs.cc/docs/features/overview](https://admt.lacs.cc/docs/features/overview)

---

## Advanced Flashing & Rescue Guide

### Boot Image Extraction & Root Patching

1. Download matching original firmware from **Online Resources → ROM Center**.
2. Extract `boot.img` (or `init_boot.img` on Android 13+ GKI devices) from **Flash Zone → Flash Tools** or the ROM detail modal.
3. Open **Root Zone → One-Click Root**, choose the image and Root solution (Magisk / KernelSU / SukiSU / APatch) to patch it.
4. Flash the patched image, reboot and confirm authorization in the Root manager.

### Rescue Principles

1. Run **Flash Zone → Rescue Wizard** environment checks and pick the matching symptom first; never mix multiple tools mid-way.
2. For a black-screen device, verify cable and rear USB 2.0 port first, then follow the Qualcomm 9008 (EDL) or MTK BROM deep flash path.
3. Before any flash: confirm model/firmware match, battery above 50%, data backed up, and do not unplug.

---

## Performance Comparison

| Metric / Feature | Traditional Electron Apps | ADB CLI | **ADMT (Tauri v2 + Rust)** |
| :--- | :--- | :--- | :--- |
| **RAM Usage** | ~300MB - 800MB | ~10MB | **~40MB - 90MB** |
| **Installer Size** | ~120MB - 250MB | ~5MB - 10MB | **~15MB - 25MB** |
| **Cold Launch** | 3 - 8 Seconds | Instant | **< 0.8 Seconds** |
| **GUI** | Yes | No (CLI only) | **Modern Fluent UI + glass / acrylic materials** |
| **Wireless ADB / Mirroring** | Paid or complex setup | Manual commands | **Wireless pairing / one-click connect, scrcpy + key mapping** |
| **Flashing & Rescue** | Multiple separate tools | Manual commands | **Image / ROM / unlock / 9008 / Rescue Wizard in one place** |
| **AI & Automation** | No | No | **AI Assistant + built-in MCP server + Skills library** |
| **Cross-Platform** | Windows / macOS | Windows / Mac / Linux | **Windows / macOS / Linux** |

---

## Developer Guide

### Prerequisites

1. **Node.js**: v18.0.0+ (LTS recommended)
2. **Rust**: `rustc` and `cargo` via `rustup`
3. **C++ Toolchain**:
   - Windows: Visual Studio 2022 with "Desktop development with C++"
   - macOS: Xcode Command Line Tools (`xcode-select --install`)
   - Linux: `build-essential`, `webkit2gtk` and other Tauri v2 dependencies

### Clone & Install

```bash
git clone https://github.com/LACS-Official/admt.git
cd admt
npm install
```

### Development & Build

```bash
npm run tauri:dev     # development with HMR
npm run typecheck     # TypeScript check
npm run test:run      # unit tests
npm run build         # frontend production build
npm run tauri:build   # platform installer -> src-tauri/target/release/bundle/
```

---

## Directory Overview

```text
admt/
├── .github/                    # Workflows, issue/PR templates and community docs
├── docs/                       # Project structure, release notes and topic docs
├── public/                     # Static assets
├── src/                        # React frontend
│   ├── components/
│   │   ├── AdbTools/           # Device control, screen mirror, app install/manage, files
│   │   ├── Bar/                # Title bar and status bar
│   │   ├── Common/             # Shared components (version check, search modal)
│   │   ├── Companion/          # Device Companion floating window
│   │   ├── Console/            # AI Assistant, Command Line Tool, Log Manager windows
│   │   ├── DeviceInfo/         # Overview, live status and info items
│   │   ├── FlashZone/          # Partition manager, flash tools, deep flash, rescue, ROM center
│   │   ├── Home/               # Home center, connect guide, live monitor, reboot & helpers
│   │   ├── MainContent/        # Sidebar and page router
│   │   ├── Modals/             # Shared modals
│   │   ├── OnlineResources/    # Software store, Skills, MCP, download manager
│   │   ├── Others/             # Command and log panels
│   │   ├── Root/               # One-click Root, patch, modules, su and advanced settings
│   │   ├── Settings/           # Settings with grouped nav, search highlight, materials
│   │   ├── StartupFlow/        # Startup flow, privacy consent and onboarding tour
│   │   └── Tools/              # Xiaomi unlock / flashing tools
│   ├── config/ · i18n/ · services/ · stores/ · styles/ · test/ · types/ · utils/
├── src-tauri/                  # Rust / Tauri native backend
│   ├── src/                    # ADB, Fastboot, scrcpy, system, ROM, MCP commands
│   ├── tools/                  # Platform binary toolchain
│   ├── capabilities/           # Tauri permissions
│   ├── Cargo.toml
│   └── tauri.conf.json
├── package.json
├── LICENSE                     # Apache License 2.0
└── README.md / README.en.md
```

---

## FAQ

#### Q1: ADMT shows "No device connected" after plugging in the phone?
1. Make sure Developer Options and USB debugging are enabled.
2. Check the "Allow USB debugging?" prompt on the phone and choose "Always allow".
3. Try another cable or a rear USB port; on Windows use **Reboot & Helpers → USB 3.0 Repair** or reinstall ADB drivers.

#### Q2: Scrcpy mirroring shows a black screen or connection error?
1. Some devices require enabling "USB debugging (Security settings) - Allow simulating input via USB".
2. Close other tools that occupy port 5037 or ADB (emulators, other phone managers).
3. Switch codec to H.264 and lower bitrate / FPS in mirror settings.

#### Q3: How to configure the AI Assistant?
1. Go to **Settings → AI Settings**, choose or customize a provider.
2. Enter model name, API key and Base URL, then click "Test Connection".
3. In the AI Assistant window switch "Agent" and "MCP Collaboration" as needed; General Q&A mode never runs device commands.

---

## Community & Contributing

Bug reports, feature proposals, doc translations and Pull Requests are welcome. Before contributing, please read:

- [Contributing Guide](./.github/CONTRIBUTING.md)
- [Code of Conduct](./.github/CODE_OF_CONDUCT.md)
- [Security Policy](./SECURITY.md)
- [Accessibility](./ACCESSIBILITY.md)

---

## License & Attribution

Licensed under the [Apache License 2.0](./LICENSE).

- Free to use, modify and distribute with original copyright and license notices retained.
- Copyright © 2020-2026 **LACS Studio** and ADMT Project Contributors.

<div align="center">

**If ADMT helps with your Android management, flashing or development, please consider giving us a Star on GitHub!**

</div>
