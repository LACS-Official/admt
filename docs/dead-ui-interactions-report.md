# ADMT 「界面声称有功能但实际无效」排查清单

范围：src/components、src/hooks（只读排查，未修改任何文件）
方法：rg 检索空回调 / TODO·占位·敬请期待 / mock / console.log，再逐个读上下文确认是否真实渲染给用户。
日期：2026-11-26

---

## P1（确凿）插件系统面板整体被「开发中」覆盖层挡住，面板内 UI 全部不可交互

- 位置：src/components/PluginSystem/PluginSystemPanel.tsx:165-173
- 声称：面板含插件/脚本 Tab 列表与「前往插件商店」按钮（157-164 行）。
- 实际：整个内容区被 UnderDevelopmentOverlay 覆盖，`featureKey="plugin_system"`，文案「插件与脚本功能暂未开放。」；Tab 切换、商店入口全部无法真正使用。
- 证据：
  ```tsx
  <Button ... onClick={() => setCurrentView("online-resources")}>前往插件商店</Button>
  <UnderDevelopmentOverlay featureKey="plugin_system" title={...} description="插件与脚本功能暂未开放。" />
  ```

## P2（确凿）UnderDevelopmentOverlay 内部伪造票数当真实数据展示 + 死代码

- 位置：src/components/Common/UnderDevelopmentOverlay.tsx:128-133、143-159、171-181
- 声称：支持「催一催」投票计数。
- 实际：
  1. 基础票数按 featureKey 字符串哈希伪造（注释自述「计算一个看起来真实的基础数字」），写入 localStorage 后当作真实票数展示；
  2. `handleVote`、`voteCount`、`isAnimating` 定义后，返回的 JSX 只渲染标题与描述，投票 UI 根本未渲染——纯死代码，且 localStorage 遗留 `admt_votes_*` / `admt_has_voted_*` 残留。
- 证据：
  ```ts
  // 根据 featureKey 哈希计算一个看起来真实的基础数字
  const base = 260 + (hash % 180);
  setVoteCount(base);
  ```

## P3（确凿）HomePage 传入 DeviceOverviewCard 的三个回调全部无效

- 位置：src/components/Home/HomePage.tsx:273、280；src/components/DeviceInfo/DeviceOverviewCard.tsx:439-444、559
- 声称：DeviceOverviewCard 接口声明 `onShowDetails` / `onCopyInfo` / `onCustomize` 三个能力。
- 实际：HomePage 两处传空回调 `() => {}`；且 DeviceOverviewCard 解构时只取 `{ device, onCustomize }`，三个回调在卡片内部均未使用、无对应按钮渲染（卡片用自有 `handleCopyValue`）。属无效的接口声称 + 空回调；无可见死按钮（置信度：回调确凿，是否曾有可见按钮未知）。
- 证据：
  ```tsx
  onShowDetails={() => {}}
  onCustomize={() => {}}
  // DeviceOverviewCard.tsx:559
  const DeviceOverviewCard: React.FC<DeviceOverviewCardProps> = ({ device, onCustomize }) => {
  ```

## P4（确凿，有意设计但违反规范第 2/3 条）HomePage 用 mockDevice 假设备数据渲染

- 位置：src/components/Home/HomePage.tsx:158-177、262、290、303
- 声称：设备概览 / 实时监控 / 重启控制三个 Tab 展示设备信息。
- 实际：未连接设备时以 `selectedDevice || mockDevice` 渲染 "Xiaomi 14 Ultra (Demo)"、"DEMO-ADB-001" 等假数据；DeviceMonitorCard、DeviceRebootCard、MiscellaneousCard 均拿到 mock 对象。缓解项：演示模式会经状态栏提示 `home.demo_mode_title`（HomePage.tsx:224-238）。属已知演示设计，但按规范属「写死的 mock 数据被展示」，需产品确认是否保留。
- 证据：
  ```ts
  const mockDevice: any = { serial: "DEMO-ADB-001", ..., marketName: "Xiaomi 14 Ultra (Demo)" };
  const displayDevice = selectedDevice || mockDevice;
  ```

## P5（确凿，违反日志规范 §6）大量组件用 console.log 取代 logService，空 catch 吞异常

- 位置（部分，全量约 100+ 处）：
  - src/components/FlashZone/FastbootCommandCard.tsx:331-358（命令执行前后仅 console.log）
  - src/components/DeviceInfo/FastbootStorageInfoPanel.tsx:172-338（解析与获取全链路仅 console.log）
  - src/hooks/useAppStartup.ts:82-377（整个启动流程仅 console.log）
  - src/components/AdbTools/FileManagerPanel.tsx:388-791（文件浏览/传出仅 console.log）
  - src/components/MainContent/MainContent.tsx:952-1511（挂载与版本检查仅 console.log）
- 空 catch（违反 §6.2「禁止空 catch 吞异常」）：
  - src/components/AdbTools/WirelessDebuggingPanel.tsx:151、153、163 `.catch(() => {})`
  - src/components/StartupFlow/PrivacyConsentDialog.tsx:327
  - src/components/Settings/OtherSettingsPanel.tsx:315
- 实际：失败仅进入控制台，日志页与 LogDir 文件无记录，无法按规范「仅凭日志定位根因」。
- 证据：
  ```ts
  wirelessService.stopPairingServer().catch(() => {});
  console.log(`[FastbootCommandCard] 命令执行结果:`, result);
  ```

---

## 排除项（检索命中但不构成发现）

- StatusBar.tsx:607「弹性占位」为布局注释，非占位功能。
- AppManagerPanel.tsx:965「占位对象」是解析兜底逻辑，有实际功能。
- FlashZone/RomDownloadCenterCard.tsx:903 命中仅为函数名 `handleAddToDownloadManager`，实现完整。
- DisplaySettingsPanel.tsx:190 densityPreviewMock 为密度预览示意，属 UI 预览用途。
- Tools/XiaomiUnlock/utils.ts:125 `dummyAddOutput = () => {}` 为「检测不需要输出记录」的空参回调，属有意设计。
- src/hooks 中未发现空回调、TODO/FIXME 假实现或 mock 数据（仅 useAppStartup 的 console.log 问题，已归入 P5）。

## 建议后续（超出本次只读范围）

1. DeviceOverviewCard 删除三个死 prop 或补齐实现；
2. UnderDevelopmentOverlay 清理伪造票数与死投票逻辑，或补上真实催更入口；
3. P5 按 §6 统一迁移到 logService / log::* 门面。
