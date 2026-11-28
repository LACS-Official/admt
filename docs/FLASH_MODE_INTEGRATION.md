# 高通 9008 刷机模式与 MTK 深度刷机集成方案

> 版本：v1.0（2026-11-26）· 状态：方案评审稿
> 范围：为 ADMT 玩机管家新增「深度刷机」能力——高通 EDL（9008）刷机模式与联发科 BROM 深刷模式，覆盖技术原理、适用场景、工具依赖、操作流程、注意事项与分阶段集成路线。
> 关联：`docs/PROJECT_STRUCTURE.md`（仓库结构）、`src-tauri/src/fastboot/`（原生协议模块范式）、`src-tauri/src/root/`（安全闭环范式）、`src-tauri/config/FastbootCommands.json`（配置驱动命令目录范式）。

---

## 1. 背景与目标

ADMT 当前刷机/救援能力停留在 **Fastboot / ADB 通道**（原生 Rust `fastboot` 模块 + `fastbootPartitionService` + 品牌线刷包索引）。当设备满足以下任一条件时，现有链路失效：

- 无法进入 Fastboot / Bootloader 已损坏（黑砖、字库半砖）；
- Bootloader 锁死且无法解锁；
- 分区表（GPT）损坏、preloader/XBL 损坏；
- 需要整片字库读写（全量备份、底层修复、IMEI/NV 区域维护等授权场景）。

此时只能走两条硬件级通道：

| 通道 | 芯片厂 | 进入条件 | 协议 | 典型用途 |
|---|---|---|---|---|
| **EDL 9008（紧急下载模式）** | 高通骁龙 | 黑砖自动进入 / `adb reboot edl` / 深刷线 / 测试点 | Sahara + Firehose | 救砖、线刷、分区修复 |
| **BROM 深刷（BootROM）** | 联发科 Helio/天玑 | 关机+音量键 / 测试点 / preloader 损坏后自动进入 | MTK BootROM + DA | 救砖、免解锁刷写、字库读写 |

本方案目标：

1. ADMT 内检测并识别两类深刷设备，给出进入模式引导；
2. 提供分区级读/写/擦、整包线刷、备份恢复的闭环操作；
3. 全部危险操作纳入 Root 工作流同款安全闭环（前置检查 → 强制备份 → 二次确认 → 执行 → 校验 → 日志落盘）；
4. 分三阶段落地，Phase 1 可随最近一个小版本发布。

---

## 2. 术语表

| 术语 | 含义 |
|---|---|
| EDL / 9008 | Emergency Download Mode，高通 PBL（Primary Boot Loader，掩膜 ROM）暴露的紧急下载模式，USB PID `05c6:9008` |
| Sahara | EDL 第一阶段协议：握手、芯片信息读取、把 Firehose programmer 下载进设备内存 |
| Firehose | EDL 第二阶段协议：XML 语句驱动的字库读写（program/erase/read/patch） |
| Loader / Programmer | `prog_emmc_firehose_<soc>.mbn` / `prog_ufs_firehose_<soc>.elf`，SoC 级签名可执行体，跑在设备 RAM 里执行 Firehose |
| rawprogram.xml / patch.xml | 线刷包里的写分区描述与补丁描述，Firehose 按此逐分区写入 |
| BROM | MTK BootROM，芯片掩膜 ROM 中的下载模式，USB PID `0e8d:0003` |
| Preloader 模式 | BROM 之上的一级引导下载模式，PID `0e8d:2000`，权限低于 BROM |
| DA（Download Agent） | MTK 下载代理，加载进设备后执行字库读写；通用 DA 为 `MTK_AllInOne_DA.bin` |
| Scatter | `MT6xxx_Android_scatter.txt`，MTK 线刷包的分区布局描述文件 |
| SLA / DAA | Secure Level Auth / Download Agent Auth，MTK 安全启动对 DA 的签名鉴权 |
| 900E | 高通半砖模式（Sahara 不完整），需特殊手段拉回 9008 |
| QFIL / QPST | 高通官方 GUI 线刷工具（闭源，仅 Windows） |
| SP Flash Tool | 联发科官方 GUI 线刷工具（免费闭源，仅 Windows） |
| edl.py / mtkclient | bkerler 开源协议实现（Python，GPLv3），社区事实标准 |

---

## 3. 技术原理

### 3.1 高通 EDL 9008：Sahara → Firehose 两段式

```
┌──────────┐   USB 05c6:9008    ┌─────────────────┐
│  ADMT    │◄──────────────────►│ 设备 PBL(掩膜ROM) │
│  (Host)  │  ①Sahara 握手/芯片信息 │                 │
│          │  ②Sahara 传输 loader ──►│ 加载 loader 到RAM │
│          │  ③Firehose XML 读写字库 │ 执行 Firehose    │
└──────────┘                    └─────────────────┘
```

**Sahara 协议（阶段一）**——PBL 先与主机通信，核心报文（32 位命令字）：

| cmd | 名称 | 作用 |
|---|---|---|
| 0x01 / 0x02 | hello / hello_resp | 版本协商，回传 Sahara 版本、支持的模式 |
| 0x03 / 0x04 | cmd / data | 六种信息读取（MSM_HW_ID、OEM_PK_HASH、SBL_SW 等）与数据返回 |
| 0x05 / 0x06 | done / done_resp | loader 传输完成，设备跳转执行 |
| 0x07 / 0x08 | read_data / read_data_64 | 按 offset/size 回读 loader 分片（64 位变体 0x12/0x13） |
| 0x09 / 0x0B | memory_debug / memory_read | 崩溃转储模式（crashdump）读内存 |
| 0x0A | CHIP_ID_V3_READ | **Sahara V3 新增**：SM8350 及以后不再响应 0x03，用 0x0A 读扩展芯片标识（Chip ID V3 / MSM_ID / OEM_ID / MODEL_ID） |
| 0x0C | ready | 就绪 |
| 0x0D | switch_mode | 切换模式（如进 EDL） |
| 0x0E / 0x0F | execute / execute_resp | 执行命令（含 0x0A 芯片信息） |

**关键点**：loader 自动识别依赖「MSM_ID + OEM_ID + MODEL_ID + PK_HASH」匹配 loader 库；Sahara V3 设备 PK_HASH 读不到，必须走 0x0A，或由用户显式指定 `--loader`。

**Firehose 协议（阶段二）**——loader 驻留 RAM 后，用 XML 语句操作字库：

```xml
<configure StorageType="ufs" MemoryName="ufs"
           MaxPayloadSizeFromTargetInBytes="1048576"
           MaxPayloadSizeToTargetInBytes="1048576" />
<program SECTOR_SIZE_IN_BYTES="4096" start_sector="NUM_PARTITION_SECTORS"
         num_partition_sectors="1" label="xbl" filename="xbl.elf" />
<erase SECTOR_SIZE_IN_BYTES="4096" start_sector="..." num_partition_sectors="..." />
<read SECTOR_SIZE_IN_BYTES="4096" start_sector="..." num_partition_sectors="..."
      filename="dump.bin" />
<patch SECTOR_SIZE_IN_BYTES="4096" byte_offset="..." filename="DISK" ... />
```

每条 XML 后设备回 `<response ACK="TRUE|FALSE" ...>`。整包线刷时按 `rawprogram0.xml`（program 序列）→ `patch0.xml`（补丁序列）顺序执行。

**存储介质差异**：eMMC（`prog_emmc_firehose_*`）与 UFS（`prog_ufs_firehose_*`）loader 不可混用；`<configure StorageType>` 必须与字库一致，否则写入偏移全错。

### 3.2 MTK 深刷：BROM 握手 → DA 加载 → 字库读写

```
┌──────────┐  USB 0e8d:0003   ┌──────────────┐    ┌──────────────────┐
│  ADMT    │◄────────────────►│  BROM(掩膜ROM) │───►│  DA (下载代理)     │
│  (Host)  │ ①握手 0xA0/0xA1   │              │    │ eMMC/UFS 直读写    │
│          │ ②SLA/DAA 绕过(可选)│ 加载 DA(0xD7) │───►│ GPT/分区/解锁      │
│          │ ③下发读写指令      └──────────────┘    └──────────────────┘
└──────────┘
```

**两层模式**：

- **Preloader 模式**（PID `0e8d:2000`）：preloader 还活着时进入，权限受限，仅支持官方流程；
- **BROM 深刷**（PID `0e8d:0003`）：preloader 损坏或强制进入（关机 → 按住音量+ → 插 USB2.0；或短接测试点）。掩膜 ROM 不可变，**BROM 本身救不坏**，风险全部落在 DA 与写入操作上。

**DA 加载与安全**：
1. Host 发握手（`0xA0`），返回硬件代号/版本；
2. Host 发送 DA 文件（通用 `MTK_AllInOne_DA.bin` 或机型定制 DA），BROM 校验签名（**DAA**）；
3. 新机型启用 **SLA**（Secure Level Auth）后，还需对下载链路二次鉴权。2020 年后多数机型开启，厂商售后授权 DA 是官方路径；
4. 社区方案 mtkclient 利用 BROM 漏洞（kamakiri、hashimoto、amonet 等，依芯片而异）绕过 SLA/DAA，加载自制 DA —— **属漏洞利用，见 §7 合规声明**。

**DA 就绪后的操作面**（SP Flash Tool / mtkclient 共用语义）：

- 读写任意分区（按 scatter 或 GPT 寻址）；
- 全片 readback（整字库 dump / restore）；
- GPT 备份与恢复（`mtk.py gpt backup/restore`）；
- 擦除/格式化分区、解锁 Bootloader（清用户数据）、seccfg 安全配置读写。

---

## 4. 适用场景

| 场景 | Fastboot（已有） | 高通 9008 | MTK BROM 深刷 |
|---|---|---|---|
| 系统卡死但 Bootloader 正常 | ✅ 线刷 | 可用但杀鸡用牛刀 | 可用但非必要 |
| 黑砖 / 无任何显示无 ADB | ❌ | ✅ 首选 | ✅ 首选 |
| Bootloader 锁死无法解锁 | ❌ | 部分（需授权 loader） | ✅ 可免官方解锁 |
| 分区表 GPT 损坏 | ❌ | ✅ 重写分区表 | ✅ GPT 恢复 |
| preloader / XBL 损坏 | ❌ | ✅ 单分区重写 | ✅ 单分区重写 |
| 整片字库备份/还原 | ❌ | ✅ Firehose read | ✅ readback |
| IMEI/NV 维修 | ❌ | 需授权工具 | 需授权 DA |
| 解锁 Bootloader（清数据） | ✅（fastboot oem unlock） | 少见 | ✅ mtkclient 免等待 |
| 日常刷 Magisk/模块 | ✅ | ❌ 不该用 | ❌ 不该用 |

**产品定位**：深度刷机是「救援与底层修复」入口，不与现有 Fastboot 刷机、Root 专区抢场景；UI 上须默认折叠并加危险标识。

---

## 5. 工具依赖

### 5.1 系统驱动（必须先装好）

| 平台 | 高通 9008 | MTK BROM/Preloader |
|---|---|---|
| Windows 10/11 | Qualcomm HS-USB QDLoader 9008 驱动（qcser）+ **UsbDk**（libusb 通道用） | MediaTek DA USB VCOM / Preloader USB VCOM 驱动；未签名驱动需「禁用驱动程序强制签名」后安装 |
| Linux | libusb + `Drivers/51-edl.rules` udev 规则；**必须停用 ModemManager**（抢占串口） | udev 规则（0e8d），libusb |
| macOS | libusb（brew） | 支持差，优先引导 Windows |

额外共识：**优先主板后置 USB 2.0 直连**，禁用 USB3 口与 Hub（EDL/BROM 对信号质量敏感，`port disconnected` 类报错多半是口的问题）。

### 5.2 既有工具链与许可证（★ 集成红线）

| 工具 | 性质 | 许可证 | 对 ADMT 的含义 |
|---|---|---|---|
| QFIL / QPST | 高通官方 GUI | 闭源免费 | **不可再分发**；只能「检测到已安装 → 启动」 |
| SP Flash Tool | MTK 官方 GUI | 闭源免费 | 同上，不可捆绑 |
| **bkerler/edl**（edl.py） | 协议实现 CLI | **GPLv3** | **源码/二进制并入 ADMT 仓库即触发传染**，闭源分发前只能作独立进程编排或用户自装 |
| **bkerler/mtkclient** | BROM 绕过 + 读写 CLI | **GPLv3** | 同上 |
| MTK_AllInOne_DA.bin / 各 SoC firehose loader | 厂商签名资产 | 各 OEM 版权 | **不随 ADMT 分发**；由用户从线刷包导入，或按 MSM_ID/PKHash 数据库本地匹配 |

> **许可证结论**：ADMT 主程序保持闭源可分发形态下，Phase 2 对 edl/mtkclient 只能做「外部工具编排」（subprocess 调用用户自装的可执行文件 = 聚合而非衍生）；若未来 ADMT 开源，可直接 vendored 并回传上游。Phase 3 的原生 Rust 实现（干净室、按公开协议资料重写）不受 GPL 约束，是长期正解。

### 5.3 固件资产（用户侧准备）

- **高通**：机型线刷包中的 `prog_*_firehose_*.mbn/.elf` + `rawprogram*.xml` + `patch*.xml` + `partition.xml`（或 `contents.xml` 解析）；
- **MTK**：线刷包中的 `MT6xxx_Android_scatter.txt` + `MTK_AllInOne_DA.bin`（或定制 DA）+ 各分区镜像；另建议备份 `preloader / nvram / nvdata / boot` 四件套作为救砖「后悔药」。

---

## 6. 操作流程

### 6.1 高通 EDL 9008 标准流程

```
[进入 EDL] ──► [驱动/枚举确认] ──► [Sahara 读芯片信息] ──► [选/配 loader]
     │                                                            │
     │                                                            ▼
[重启收尾] ◄── [patch0.xml 补丁] ◄── [rawprogram0.xml 写入] ◄── [Firehose configure]
```

1. **进入 EDL**（按优先级）：
   - `adb reboot edl`（系统还活着时）；
   - fastboot 下 `fastboot oem edl` / `fastboot reboot emergency`（机型相关）；
   - **深刷线**（D+ 短接 GND 的专用线）+ 强制重启；
   - **测试点**（拆机短接主板 EDL 测试点到地）；
   - 黑砖自动进入（部分机型）。
2. **确认枚举**：设备管理器出现 `Qualcomm HS-USB QDLoader 9008 (COMx)`；`UsbDkController -n` 能看到 pid 0x9008。出现 **900E** 见 §7.4。
3. **Sahara 读芯片信息**（只读、零风险，作为一切操作的门槛）：
   - 输出 Sahara 版本、Chip Serial、MSM HWID、OEM ID（如 `0051 OPPO`）、PKHASH、MODEL_ID；
   - 读不到 → 说明链路/驱动/loader 有问题，**禁止继续**。
4. **匹配 loader**：MSM_ID+OEM+MODEL+PKHASH → loader 库；匹配失败改用户手动指定。
5. **Firehose configure**：`StorageType=emmc|ufs`（与字库一致！）、`MaxPayloadSizeToTargetInBytes`（建议 1MB 起，失败降级 512KB）。
6. **写入**：解析 `rawprogram0.xml` 逐条 `<program>`；完成后执行 `patch0.xml`；
7. **收尾**：`<power>` 复位或长按电源；首次开机慢属正常。
8. **单分区救援**：直接 `<program label="xbl" filename="xbl.elf">` / `<erase>`，跳过整包。

### 6.2 MTK BROM 深刷标准流程

```
[进入 BROM] ──► [VCOM 枚举确认] ──► [握手 0xA0] ──► [SLA/DAA 处理] ──► [加载 DA]
     │                                                                  │
     │                                                                  ▼
[重启收尾] ◄── [校验/备份恢复] ◄── [scatter 或 GPT 寻址读写] ◄── [DA 就绪]
```

1. **进入 BROM**：关机 → 按住音量+（或音量± 同按）→ USB2.0 连接；preloader 已损坏的设备插线即进 BROM；顽固机型用**测试点**短接。
2. **确认枚举**：`MediaTek DA USB VCOM Port (COMx)` 或 `Preloader USB VCOM Port`；驱动未装好会显示「未知设备」——这是第一个拦路虎。
3. **握手**：工具发 `0xA0`，读回芯片代号（如 MT6785）；芯片代号决定 exploit 与 DA 策略。
4. **SLA/DAA**：
   - 未锁机型：直接过；
   - 已锁机型：走 mtkclient 对应芯片 exploit（kamakiri/hashimoto/amonet…）；exploit 不支持的芯片**只能用官方授权 DA/售后工具**，不要硬试。
5. **加载 DA**：默认 `MTK_AllInOne_DA.bin`；卡在 `Download DA` 阶段通常是 DA 版本旧，换新 DA。
6. **操作**（示例语义，mtkclient CLI）：
   - 读 GPT：`python mtk.py printgpt`
   - 备份分区：`python mtk.py rl preloader --preloader=MTK_AllInOne_DA.bin -o preloader.bin`
   - 整包刷写：SP Flash Tool 加载 scatter → Download Only → 点 Download → 插线
   - 解锁 BL：`python mtk.py da seccfg unlock`（**清用户数据**）
7. **收尾**：长按电源 10s 退出下载态；首启可能进 recovery 自动格式化。

### 6.3 失败对照速查

| 现象 | 多半原因 | 处置 |
|---|---|---|
| 设备管理器无 9008 | 驱动/线/USB 口 | 换 USB2.0 后置口、换线、装 UsbDk/QDLoader 驱动 |
| Sahara hello 无响应 | 900E 半砖 / 不是 EDL | §7.4 拉回 9008 |
| loader 自动识别失败（V3） | 新平台 PKHASH 读不到 | 手动 `--loader` 指定 |
| Firehose ACK=FALSE | StorageType 不符 / loader 不匹配 | 重配 emmc|ufs、换 loader |
| 刷写中断 `port disconnected` | 供电/信号 | 换口换线、关 USB 节能、笔记本插电源 |
| BROM 端口一闪一闪 | 进了 preloader 又掉 | 重按音量键时机、测试点强制 |
| `status_sec_boot` / `S_DA_EXT_ROM_ERROR` | 安全启动校验 / DA 旧 | 换支持安全启动的 DA、新 SP Flash Tool |
| `Searching for device` 不动 | 没进 BROM | 长按电源 10s 重启重插 |

---

## 7. 注意事项（风险与合规）

### 7.1 数据与硬件安全

1. **所有写操作前强制备份**：高通至少备份 `xbl/sbl/boot/vbmeta/modem` 关键链；MTK 至少备份 `preloader/boot/nvram/nvdata`。ADMT 沿用 Root 工作流的「前置检查 + 原镜像备份 + 备份清单」机制（`src-tauri/src/root/workflow.rs` 范式）。
2. **loader / DA / scatter 三者必须与机型严格匹配**。错误 loader 一般只导致握手失败（可救）；**错误分区写入（尤其 preloader/XBL）会真正变砖**，二次确认弹窗必须展示「将写入的分区清单」而不是笼统的"确定刷机吗"。
3. **写入过程中严禁断电断线**；笔记本必须接电源；电量 < 50% 的手机先充（EDL 阶段不充电的机型尤其）。
4. **解锁 Bootloader / seccfg unlock 一律清用户数据**，UI 须红字标注。
5. eMMC/UFS 不可混刷：`StorageType` 与 loader 后缀（`_emmc_`/`_ufs_`）必须一致。

### 7.2 合规与产品边界

1. **不提供、不捆绑任何付费授权绕过**（如小米 EDL 账号授权、售后加密 DA）。设备需要官方授权时，UI 引导至厂商售后，而不是"找破解"。
2. **MTK SLA/DAA 绕过（exploit）单独开关 + 风险自担提示**，默认关闭；帮助文档明确"利用 BootROM 漏洞，可能随厂商硬件改版失效，且在部分地区可能违反设备使用条款"。
3. IMEI/基带维修功能**不在本方案范围**（涉及无线电法规），仅保留分区备份能力。
4. edl/mtkclient 的 GPLv3 传染问题见 §5.2：Phase 2 编排外部安装的独立程序；Phase 3 原生实现。

### 7.3 协议细节坑位

- Sahara 32/64 位报文混存（0x07 与 0x12 一族），实现时按 hello_resp 的版本位分支；
- Firehose 的 `MaxPayloadSizeToTargetInBytes` 过大会被设备拒收，需从 configure 应答中自适应；
- MTK DA 发送前 BROM 有窗口期（握手后几百 ms 内必须开始传 DA），Python 实现常见"传输前设备已退出"；
- Windows 下 EDL 多表现为 COM 串口而非 WinUSB，edl.py 走 UsbDk、QFIL 走驱动串口，两套通道并存。

### 7.4 900E 半砖专项

设备若枚举为 **05c6:900E**（Sahara 半砖）：
1. 深刷线短接 D+ 与 GND 后强制重启（vol+power 20s 或断电池）→ 重新枚举 9008；
2. eMMC 机型：断电 → 短接 DAT0 到地 → 接电 → 松开；
3. UFS 机型：需测试点短接 CLK，难度高，建议转售后；
4. 注意：XBL/SBL 已损坏时以上均无效，需拆字库或售后。

---

## 8. ADMT 集成方案（可执行）

### 8.1 总体架构

沿用现有分层：**协议模块（Rust）→ Tauri 命令层 → 前端 Service → UI 面板**，安全闭环直接复用 Root 工作流范式。

```
src/components/FlashZone/DeepFlashPanel.tsx      UI：高通/MTK 双 Tab + 设备状态横幅
src/services/edlFlashService.ts                  invoke() 封装 + flash-progress 事件订阅
src/services/mtkFlashService.ts
────────────────── Tauri IPC（commandRegistry 契约收录） ──────────────────
src-tauri/src/commands/flash.rs                  命令层（薄壳 + 权限/确认前置）
src-tauri/src/flash/
  ├── mod.rs
  ├── safety.rs            强制备份/二次确认/写前日志（复用 root::workflow 思路）
  ├── qcom/
  │   ├── sahara.rs        hello/chipinfo(V3)/loader 传输
  │   ├── firehose.rs      configure/program/erase/read/patch + rawprogram 解析
  │   ├── loader_db.rs     MSM_ID+PKHASH → 本地 loader 索引（用户导入，不内置）
  │   └── detect.rs        VID/PID 05c6:9008|900E 枚举
  └── mtk/
      ├── brom.rs          握手 0xA0/0xA1、DA 传输 0xD7
      ├── da_ops.rs        GPT/分区读写、readback、seccfg
      ├── scatter.rs       scatter 文件解析 → 写入计划
      └── detect.rs        VID/PID 0e8d:0003|2000|2001 枚举
```

Phase 2 的外部工具编排层放 `src-tauri/src/flash/external.rs`（探测 QFIL/SPFT/edl/mtkclient 安装 → 生成参数 → spawn → 解析 stdout 进度）。

### 8.2 分阶段实施

#### Phase 1 —— 环境检测与模式引导（建议随 1.5.8 发布）

**做什么**：不写一个字节，只做"看见 + 引导 + 检查"。

- [ ] `detect_flash_device`：USB 枚举扫描 5 组 PID（`05c6:9008`、`05c6:900E`、`0e8d:0003`、`0e8d:2000`、`0e8d:2001`），返回 `{ kind: "qcom-edl"|"qcom-900E"|"mtk-brom"|"mtk-preloader"|"none", port, vid, pid }`；
- [ ] `check_flash_env`：驱动状态（Windows 检查注册表驱动服务/设备管理器枚举）、UsbDk、Python/edl/mtkclient/QFIL/SPFT 是否已安装；
- [ ] `DeepFlashPanel` UI：设备状态横幅 + 「进入模式图文引导」（`adb reboot edl` / 音量键法 / 深刷线 / 测试点说明）+ 外部工具一键启动；
- [ ] 900E 专项指引卡（§7.4 流程图）；
- [ ] i18n 三语键 + commandRegistry 契约收录。

**验收**：插上 9008 设备 3 秒内状态横幅点亮；驱动缺失时给出可执行的修复路径而非报错。

#### Phase 2 —— 外部工具编排（1.5.x 后续版本）

**做什么**：以子进程方式编排用户自装工具，ADMT 负责资产库、进度、日志、安全确认。

- [ ] **资产库**（App 数据目录 `flash-assets/`）：用户导入 loader / DA / 线刷包；解析 `rawprogram*.xml`、`patch*.xml`、scatter 生成**写入计划 JSON**（label/offset/size/文件），UI 先展示计划再确认；
- [ ] `external.rs`：`qcom_program_rawprogram`、`mtk_flash_scatter` 等命令 → 组装 edl.py / mtkclient / SPFT 静默参数并 spawn，stdout 流式解析为 `flash-progress` 事件（`{ stage, partition, percent }`）；
- [ ] **强制备份**：写入前对 `xbl/preloader/boot/nvram` 等关键分区执行读出（Phase 2 先用工具自身的 readback 能力），落盘 + sha256 清单；
- [ ] 操作日志按 Root 工作流格式落 `logs/flash-YYYYMMDD.log`。

**验收**：完成一次完整"备份 → 单分区写回 → 校验"的演练（工程机）；进度条与工具真实进度误差 < 5%。

#### Phase 3 —— 原生协议核心（1.6+，独立里程碑）

**做什么**：干净室重写协议，摆脱 GPL 与外部安装依赖。

- [ ] `sahara.rs`：hello/chipinfo(含 V3 0x0A)/read_data 传输；`firehose.rs`：XML 会话与 rawprogram/patch 执行器；
- [ ] `brom.rs`/`da_ops.rs`：握手、DA 加载、GPT 读写（**先只做未锁 SLA 机型**；exploit 路径单列实验开关）；
- [ ] USB 通道复用 fastboot 模块的设备打开/端点读写经验（Windows 串口 vs libusb 双通道）；
- [ ] loader/DA 匹配从「用户手动指定」升级为本地索引自动匹配（fhloaderparse 同款重命名入库）。

**验收**：不依赖 Python/QFIL/SPFT 的纯净环境完成高通整包线刷与 MTK GPT 备份恢复。

### 8.3 命令清单（commandRegistry 契约预登记）

| 命令 | Phase | 说明 |
|---|---|---|
| `detect_flash_device` | 1 | 深刷设备枚举 |
| `check_flash_env` | 1 | 驱动/工具环境体检 |
| `launch_flash_tool` | 1 | 启动外部工具（QFIL/SPFT/edl/mtkclient） |
| `import_flash_asset` | 2 | 导入 loader/DA/线刷包到资产库 |
| `parse_flash_plan` | 2 | 解析 rawprogram/scatter → 写入计划 |
| `flash_backup_partitions` | 2 | 关键分区强制备份 |
| `qcom_program_rawprogram` | 2/3 | 按 rawprogram 写入 |
| `qcom_firehose_single` | 2/3 | 单分区 read/write/erase |
| `mtk_flash_scatter` | 2/3 | 按 scatter 写入 |
| `mtk_gpt_backup` / `mtk_gpt_restore` | 2/3 | GPT 备份恢复 |
| `mtk_readback` | 2/3 | 整片/分区读出 |
| `flash_session_abort` | 2 | 安全中止（写完当前扇区后停） |

事件：`flash-progress`（仿 `wireless-pairing-progress`），字段 `{ stage: "detect"|"backup"|"erase"|"write"|"verify", target, percent, message }`。

### 8.4 UI 要点

- 入口：主页「救援 / 深度刷机」卡片（默认折叠，与 Fastboot 刷机、Root 专区并列）；
- 面板双 Tab：**高通 9008** / **MTK 深刷**；顶部常驻设备状态横幅（未连接 / 9008 已连接 / BROM 已连接 / 900E 需处理）；
- 危险操作（erase、写 preloader/XBL、解锁 BL）走 `confirmService` 全局确认框，正文列出**具体分区清单 + 后果**；
- 写入计划展示为表格：`分区 | 起始扇区 | 大小 | 源文件 | 风险等级`，支持逐行勾选。

### 8.5 测试与验收

1. **契约**：命令全部进 commandRegistry 测试（前端 invoke ↔ Rust 注册一致）；i18n 三语键一致测试；
2. **单元**：scatter/rawprogram 解析器纯函数测试（错误 XML、缺文件、越界扇区）；sahara 报文编解码测试（V1/V2/V3 三组样本）；
3. **集成（工程机）**：
   - 高通：9008 枚举 → chipinfo → 备份 xbl → 写回 → 校验 sha256 → 重启；
   - MTK：BROM 枚举 → printgpt → 备份 preloader → GPT restore 演练；
   - 断线注入：写到 50% 拔线，验证日志完整、再次连接可续（Phase 2 至少能报告"未完成写入的分区清单"）；
4. **回归**：Fastboot/ADB 既有链路不受影响（fastboot 模块单测全绿）。

---

## 9. 风险登记

| 风险 | 等级 | 缓解 |
|---|---|---|
| loader/DA 匹配错误导致写坏字库 | 高 | 强制备份 + 写入计划确认 + 风险分级标红 |
| GPLv3 工具被误打包进闭源产物 | 高 | Phase 2 只 spawn 外部安装程序；CI 加许可证扫描 |
| SLA/DAA exploit 涉合规争议 | 中 | 默认关闭、实验开关、文档免责；不做付费授权绕过 |
| 厂商硬件改版致 exploit/协议失效 | 中 | 协议层版本协商（Sahara V3 分支已预留）；失败降级外部工具 |
| 900E/特殊半砖无法程序化处理 | 中 | 文档化硬件手法（§7.4），UI 引导售后 |
| Windows 驱动签名/ModemManager 抢占 | 低 | 环境体检（Phase 1）提前暴露，给出修复指引 |

---

## 10. 参考资料

- bkerler/edl（Sahara/Firehose 实现，含 Sahara V3 修复）：https://github.com/bkerler/edl
- bkerler/Loaders（firehose loader 库）：https://github.com/bkerler/Loaders
- bkerler/mtkclient（BROM/SLA/DAA/DA）：https://github.com/bkerler/mtkclient
- 高通 QFIL/QPST（官方，闭源）：QPST 安装包随厂商工具链分发
- SP Flash Tool（MTK 官方）：MediaTek 官方发布渠道
- ADMT 内部：`docs/PROJECT_STRUCTURE.md`、`src-tauri/src/fastboot/`、`src-tauri/src/root/workflow.rs`、`src-tauri/config/FastbootCommands.json`
