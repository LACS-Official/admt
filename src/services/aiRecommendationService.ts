/**
 * AI 对话首页「推荐对话方案」生成器。
 *
 * 纯本地启发式计算，不发起任何网络请求：
 * - 扫描最近对话记录中的主题关键词（按会话/消息新旧加权）
 * - 结合用户点击偏好的主题统计
 * - 结合当前选中设备的型号与系统版本生成个性化提示词文案
 * 输出固定 4 个方案；当对话记录或偏好变化时结果会自动切换。
 */

export type RecommendationTopic =
  | "logcat"
  | "anr"
  | "admt"
  | "flash"
  | "perf"
  | "root"
  | "rom"
  | "app"
  | "file"
  | "screen"
  | "host"
  | "device";

export interface RecommendationMessage {
  role: string;
  content: string;
}

export interface RecommendationConversation {
  title?: string;
  updatedAt?: string;
  messages?: RecommendationMessage[];
}

export interface RecommendationDevice {
  brand?: string;
  model?: string;
  androidVersion?: string;
  connected?: boolean;
  mode?: string;
}

export interface RecommendationPreferences {
  /** 用户点击推荐方案的主题统计（持久化于 aiChatStore） */
  topicStats?: Record<string, number>;
}

export interface RecommendedPlan {
  id: string;
  topic: RecommendationTopic;
  title: string;
  description: string;
  prompt: string;
  /** 生成依据，展示在卡片底部 */
  reason: string;
}

interface TopicDefinition {
  topic: RecommendationTopic;
  title: string;
  description: string;
  prompt: string;
  /** 是否适合把当前设备信息注入提示词 */
  useDeviceContext: boolean;
  keywords: string[];
}

const TOPIC_DEFINITIONS: TopicDefinition[] = [
  {
    topic: "logcat",
    title: "Logcat 崩溃诊断",
    description: "自动抓取连接手机的最新 FATAL/Crash 错误日志并进行根因排查。",
    prompt:
      "请帮我诊断手机应用闪退或系统崩溃故障：抓取最近 Logcat 的 FATAL EXCEPTION / Crash 堆栈，定位根因并给出排查与修复建议。",
    useDeviceContext: true,
    keywords: ["logcat", "crash", "fatal", "exception", "闪退", "崩溃", "强行停止", "force close", "报错"],
  },
  {
    topic: "anr",
    title: "ANR 无响应分析",
    description: "排查界面冻结、无响应故障，定位主线程卡死堆栈与解决思路。",
    prompt:
      "请帮我分析手机出现 ANR（程序无响应）的排查思路：如何获取 /data/anr/ 下的 traces.txt，定位主线程阻塞点并给出解决方案。",
    useDeviceContext: true,
    keywords: ["anr", "无响应", "未响应", "卡死", "冻结", "freeze", "frozen", "traces.txt", "主线程"],
  },
  {
    topic: "admt",
    title: "管家运行诊断",
    description: "排查 ADB/Fastboot 驱动初始化失败、设备离线或激活连通性问题。",
    prompt:
      "我遇到了玩机管家 (ADMT) 的报错或异常。请帮我分析该如何排查：\n1. ADB/Fastboot 驱动或可执行文件初始化失败；\n2. 设备连接不稳定或无法识别；\n3. 本地环境与权限连通性。",
    useDeviceContext: false,
    keywords: ["玩机管家", "adbt", "驱动", "设备离线", "设备识别", "无法识别", "初始化失败"],
  },
  {
    topic: "flash",
    title: "刷机日志排查",
    description: "针对 Fastboot 分区写入失败、Magisk/KernelSU 补丁报错等排障。",
    prompt:
      "请帮我分析刷机/Root/刷写分区时遇到的失败日志。例如 Fastboot 报错、Magisk/KernelSU 补丁刷入失败、AB 分区切换后无法开机等情况，应该如何排障与急救？",
    useDeviceContext: true,
    keywords: ["fastboot", "刷机", "线刷", "卡刷", "变砖", "救砖", "无法开机", "开不了机", "bootloop", "防回滚", "arb", "分区写入失败"],
  },
  {
    topic: "perf",
    title: "性能与发热耗电诊断",
    description: "采集 CPU/内存/温度/电池与高占用进程，定位卡顿发热并给出优化建议。",
    prompt:
      "请对当前设备做性能与发热耗电诊断：采集 CPU、内存、温度、电池与高占用进程，分析卡顿/发热/耗电原因并给出优化建议。",
    useDeviceContext: true,
    keywords: ["发热", "发烫", "耗电", "掉电", "续航", "卡顿", "掉帧", "电池", "温度", "cpu", "内存", "后台"],
  },
  {
    topic: "root",
    title: "一键 Root 修补与验证",
    description: "检查解锁与分区表，按引擎修补 boot/init_boot，备份、刷入并验证 Root。",
    prompt:
      "请帮我完成 Root 修补流程：先检查 Bootloader 解锁状态、AVB 与设备分区表，确认可用引擎（Magisk / KernelSU / APatch），再按流程备份原镜像并修补 boot/init_boot。",
    useDeviceContext: true,
    keywords: ["root", "rooted", "magisk", "kernelsu", "sukisu", "apatch", "面具", "修补", "init_boot", "解锁bl", "解锁 bl"],
  },
  {
    topic: "rom",
    title: "ROM 检索与镜像提取",
    description: "按机型代号检索可用 ROM，按需在线提取 boot/init_boot/recovery 镜像。",
    prompt:
      "请帮我检索当前机型的可用 ROM / Recovery 固件，列出候选版本与包类型，并说明如何按需提取 boot 或 recovery 镜像。",
    useDeviceContext: true,
    keywords: ["rom", "固件", "刷机包", "线刷包", "twrp", "orangefox", "recovery", "镜像下载", "下载包"],
  },
  {
    topic: "app",
    title: "应用管理与批量精简",
    description: "列出已安装应用，安全卸载/禁用与本地 APK 安装。",
    prompt:
      "请帮我管理当前设备上的应用：先列出已安装应用，分析可安全精简或禁用的组件，并给出卸载/安装 APK 的操作建议。",
    useDeviceContext: true,
    keywords: ["卸载", "安装apk", "安装 apk", "apk", "精简", "禁用应用", "预装", "包名", "冻结应用", "应用管理"],
  },
  {
    topic: "file",
    title: "设备文件浏览与传输",
    description: "浏览手机目录，读写文本文件，拉取或推送文件到电脑。",
    prompt:
      "请帮我浏览设备上的文件目录，读取指定文件内容，并说明如何将文件从手机拉取到电脑或从电脑推送到手机。",
    useDeviceContext: true,
    keywords: ["文件", "目录", "推送", "拉取", "传输", "sdcard", "push", "pull", "路径", "复制文件"],
  },
  {
    topic: "screen",
    title: "屏幕交互与自动化操作",
    description: "截屏识别界面元素，按归一化坐标点击/滑动/输入完成自动化。",
    prompt:
      "请帮我通过截屏与坐标点击/滑动完成设备屏幕上的自动化操作：先分析当前界面，再按步骤操作并验证结果。",
    useDeviceContext: true,
    keywords: ["截屏", "截图", "点击", "滑动", "自动化", "操作界面", "坐标", "输入文本"],
  },
  {
    topic: "host",
    title: "电脑网络与端口诊断",
    description: "查询本机 IP、端口占用、网络连通性与系统环境状态。",
    prompt:
      "请帮我诊断当前电脑的网络与端口状态：查询本机局域网 IP、5037 端口占用、网络连通性与常见连接问题。",
    useDeviceContext: false,
    keywords: ["电脑", "本机", "ip地址", "ip 地址", "端口", "5037", "netstat", "ping", "环境变量", "powershell", "cmd", "宿主机"],
  },
  {
    topic: "device",
    title: "设备连接与基础信息体检",
    description: "检查 USB/无线连接状态、硬件指纹、系统版本、电量与存储占用。",
    prompt:
      "请帮我检查当前设备的连接状态与基础信息：型号、代号、Android 版本、Bootloader 状态、Root 环境、电量与存储空间。",
    useDeviceContext: true,
    keywords: ["连接不上", "无法连接", "adb 设备", "adb devices", "无线调试", "配对", "设备信息", "型号", "序列号", "电量"],
  },
];

export const DEFAULT_RECOMMENDED_TOPICS: RecommendationTopic[] = ["logcat", "anr", "admt", "flash"];

const RECOMMENDATION_COUNT = 4;
const MAX_CONVERSATIONS = 8;
const MAX_MESSAGES_PER_CONVERSATION = 30;
const MAX_MESSAGE_CHARS = 2400;

function isAsciiKeyword(keyword: string): boolean {
  for (let i = 0; i < keyword.length; i += 1) {
    if (keyword.charCodeAt(i) > 127) return false;
  }
  return keyword.length > 0;
}

/** 统计关键词出现次数；纯 ASCII 关键词按词边界匹配，避免 rom 命中 from 之类误判 */
function countKeywordHits(text: string, keyword: string): number {
  if (!text || !keyword) return 0;
  const lowerText = text.toLowerCase();
  const kw = keyword.toLowerCase();
  if (!isAsciiKeyword(kw)) {
    let count = 0;
    let idx = 0;
    while ((idx = lowerText.indexOf(kw, idx)) !== -1) {
      count += 1;
      idx += kw.length;
      if (count >= 4) break;
    }
    return count;
  }
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|[^a-z0-9])${escaped}(?![a-z0-9])`, "gi");
  let count = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(lowerText)) !== null) {
    count += 1;
    if (count >= 4) break;
    if (match.index === re.lastIndex) re.lastIndex += 1;
  }
  return count;
}

function buildDeviceLabel(device?: RecommendationDevice): string {
  if (!device) return "";
  const brand = (device.brand || "").trim();
  const model = (device.model || "").trim();
  if (!brand && !model) return "";
  if (brand && model && !model.toLowerCase().includes(brand.toLowerCase())) {
    return `${brand} ${model}`;
  }
  return model || brand;
}

function buildPersonalizedPrompt(basePrompt: string, def: TopicDefinition, device: RecommendationDevice | undefined, matchedKeyword: string | undefined): string {
  let prompt = basePrompt;
  if (def.useDeviceContext) {
    const deviceLabel = buildDeviceLabel(device);
    const version = device?.androidVersion ? `Android ${device.androidVersion}` : "";
    if (deviceLabel) {
      prompt = `针对当前设备「${deviceLabel}」${version ? `（${version}）` : ""}：${prompt}`;
    }
  }
  if (matchedKeyword) {
    prompt += `\n\n（补充：我最近比较关注「${matchedKeyword}」相关内容，请重点结合说明。）`;
  }
  return prompt;
}

/**
 * 生成 4 个推荐对话方案。
 * 相同输入返回相同结果；对话记录 / 偏好统计 / 设备变化时会自动切换方案。
 */
export function generateRecommendedPlans(params: {
  conversations?: RecommendationConversation[];
  preferences?: RecommendationPreferences;
  device?: RecommendationDevice;
}): RecommendedPlan[] {
  const conversations = params.conversations || [];
  const topicStats = params.preferences?.topicStats || {};
  const device = params.device;

  const scores = new Map<RecommendationTopic, number>();
  const matchedKeywords = new Map<RecommendationTopic, Map<string, number>>();
  const defaultIndex = new Map<RecommendationTopic, number>();

  TOPIC_DEFINITIONS.forEach((def, idx) => {
    defaultIndex.set(def.topic, idx);
    // 基础分用于无任何记录时保持默认 4 项顺序
    scores.set(def.topic, 0.5 - idx * 0.02);
    matchedKeywords.set(def.topic, new Map());
  });

  // 1) 对话记录主题匹配（越新的会话/消息权重越高）
  const orderedConversations = conversations
    .map((conv, idx) => {
      const parsed = conv?.updatedAt ? Date.parse(conv.updatedAt) : NaN;
      return { conv, ts: Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER - idx };
    })
    .filter(({ conv }) => conv && (conv.title || (conv.messages && conv.messages.length > 0)))
    .sort((a, b) => b.ts - a.ts)
    .slice(0, MAX_CONVERSATIONS);

  orderedConversations.forEach(({ conv }, convIdx) => {
    const convWeight = Math.max(0.25, 1 - convIdx * 0.15);
    const title = (conv.title || "").slice(0, 200);
    if (title) {
      for (const def of TOPIC_DEFINITIONS) {
        let titleHits = 0;
        for (const kw of def.keywords) {
          titleHits += countKeywordHits(title, kw);
        }
        if (titleHits > 0) {
          scores.set(def.topic, (scores.get(def.topic) || 0) + Math.min(titleHits, 2) * 2.4 * convWeight);
        }
      }
    }

    const messages = (conv.messages || []).slice(-MAX_MESSAGES_PER_CONVERSATION);
    messages.forEach((msg, msgIdx) => {
      if (!msg || typeof msg.content !== "string") return;
      if (msg.role !== "user" && msg.role !== "assistant") return;
      const text = msg.content.slice(0, MAX_MESSAGE_CHARS);
      if (!text.trim()) return;
      const messageWeight = 1 + (msgIdx / Math.max(1, messages.length - 1)) * 1.5;
      const roleWeight = msg.role === "user" ? 2.2 : 0.9;

      for (const def of TOPIC_DEFINITIONS) {
        let messageHits = 0;
        const keywordCounts = matchedKeywords.get(def.topic)!;
        for (const kw of def.keywords) {
          const hits = countKeywordHits(text, kw);
          if (hits > 0) {
            messageHits += Math.min(hits, 3);
            keywordCounts.set(kw, (keywordCounts.get(kw) || 0) + hits * convWeight * roleWeight);
          }
        }
        if (messageHits > 0) {
          scores.set(
            def.topic,
            (scores.get(def.topic) || 0) + Math.min(messageHits, 6) * 3 * convWeight * messageWeight * roleWeight
          );
        }
      }
    });
  });

  // 2) 用户点击偏好加权
  const prefCounts = new Map<RecommendationTopic, number>();
  for (const def of TOPIC_DEFINITIONS) {
    const count = Number(topicStats[def.topic] || 0);
    if (count > 0) {
      prefCounts.set(def.topic, count);
      scores.set(def.topic, (scores.get(def.topic) || 0) + Math.log2(1 + count) * 1.2);
    }
  }

  // 3) 挑选前 4 个主题
  const ranked = [...TOPIC_DEFINITIONS].sort((a, b) => {
    const diff = (scores.get(b.topic) || 0) - (scores.get(a.topic) || 0);
    if (Math.abs(diff) > 1e-9) return diff;
    return (defaultIndex.get(a.topic) || 0) - (defaultIndex.get(b.topic) || 0);
  });

  const selected = ranked.slice(0, RECOMMENDATION_COUNT);

  return selected.map((def) => {
    const keywordCounts = matchedKeywords.get(def.topic) || new Map<string, number>();
    let matchedKeyword: string | undefined;
    let bestCount = 0;
    for (const [kw, count] of keywordCounts.entries()) {
      if (count > bestCount) {
        bestCount = count;
        matchedKeyword = kw;
      }
    }
    const prefCount = prefCounts.get(def.topic) || 0;
    const hasHistorySignal = bestCount > 0;

    let reason = "常用方案";
    if (hasHistorySignal && prefCount > 0) {
      reason = `对话提到「${matchedKeyword}」· 偏好已选 ${prefCount} 次`;
    } else if (hasHistorySignal) {
      reason = `根据最近对话中的「${matchedKeyword}」自动生成`;
    } else if (prefCount > 0) {
      reason = `根据使用偏好（已选 ${prefCount} 次）自动生成`;
    }

    const description = hasHistorySignal
      ? `${def.description.replace(/[。.]$/, "")}（聚焦「${matchedKeyword}」）`
      : def.description;

    return {
      id: `rec_${def.topic}`,
      topic: def.topic,
      title: def.title,
      description,
      prompt: buildPersonalizedPrompt(def.prompt, def, device, matchedKeyword),
      reason,
    };
  });
}
