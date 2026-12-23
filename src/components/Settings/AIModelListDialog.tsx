import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  makeStyles,
  mergeClasses,
  Text,
  Input,
  Button,
  Badge,
  Spinner,
  Dialog,
  DialogSurface,
  DialogBody,
  DialogTitle,
  DialogContent,
} from "@fluentui/react-components";
import {
  Dismiss24Regular,
  Search24Regular,
  ArrowSync24Regular,
  Eye24Regular,
  EyeOff24Regular,
  Add24Regular,
  Checkmark24Regular,
  Delete24Regular,
  ChevronDown24Regular,
  ChevronRight24Regular,
  TextT24Regular,
  Image24Regular,
  Cube24Regular,
  Mic24Regular,
  Video24Regular,
  ArrowSort24Regular,
} from "@fluentui/react-icons";
import type { AIConfig } from "../../types/app";
import {
  AIModelCapability,
  AIModelInfo,
  AIModelStatus,
  MODEL_CAPABILITY_LABELS,
  MODEL_CAPABILITY_ORDER,
  getModelVisibilityScope,
  getProviderLabel,
} from "../../utils/aiModelUtils";
import {
  fetchProviderModels,
  loadHiddenModelIds,
  probeModel,
  saveHiddenModelIds,
} from "../../services/aiModelCatalogService";
import logService from "../../services/logService";

type ModelFilter = "all" | "invalid" | AIModelCapability;
type NotifyType = "info" | "success" | "warning" | "error";

interface AIModelListDialogProps {
  open: boolean;
  provider: AIConfig["provider"];
  endpoint: string;
  apiKey: string;
  currentModel: string;
  onClose: () => void;
  onSelectModel: (modelId: string) => void;
  onModelsLoaded?: (count: number) => void;
  onNotify?: (type: NotifyType, message: string) => void;
}

const PROBE_CONCURRENCY = 4;

const useStyles = makeStyles({
  surface: {
    maxWidth: "760px",
    width: "92vw",
    maxHeight: "86vh",
    borderRadius: "var(--admt-radius-card)",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  body: {
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
    overflow: "hidden",
    gap: "10px",
  },
  title: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    minWidth: 0,
  },
  titleText: {
    fontWeight: 600,
    fontSize: "16px",
    color: "var(--colorNeutralForeground1)",
    whiteSpace: "nowrap",
  },
  headerActions: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: "2px",
    flexWrap: "wrap",
  },
  content: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    minHeight: 0,
    overflow: "hidden",
  },
  searchInput: {
    width: "100%",
  },
  filterRow: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    flexWrap: "wrap",
  },
  filterChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    padding: "4px 10px",
    border: "1px solid transparent",
    borderRadius: "var(--admt-radius-pill)",
    backgroundColor: "transparent",
    color: "var(--colorNeutralForeground2)",
    fontSize: "12px",
    lineHeight: "18px",
    fontWeight: 500,
    cursor: "pointer",
    whiteSpace: "nowrap",
    ":hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
    },
    ":focus-visible": {
      outline: "2px solid var(--colorBrandStroke1)",
      outlineOffset: "1px",
    },
  },
  filterChipActive: {
    backgroundColor: "var(--colorBrandBackground2)",
    color: "var(--colorBrandForeground1)",
    fontWeight: 600,
    ":hover": {
      backgroundColor: "var(--colorBrandBackground2Hover)",
    },
  },
  filterChipDanger: {
    color: "var(--colorPaletteRedForeground1)",
  },
  filterIcon: {
    display: "inline-flex",
    alignItems: "center",
    fontSize: "16px",
  },
  filterCount: {
    fontSize: "11px",
    opacity: 0.75,
  },
  noticeBanner: {
    padding: "8px 12px",
    borderRadius: "var(--admt-radius-control)",
    backgroundColor: "var(--colorPaletteRedBackground1)",
    border: "1px solid var(--colorPaletteRedBorder1)",
  },
  listArea: {
    maxHeight: "50vh",
    overflowY: "auto",
    overflowX: "hidden",
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    paddingRight: "4px",
  },
  stateBox: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "10px",
    minHeight: "200px",
    padding: "24px 16px",
    textAlign: "center",
  },
  group: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
  },
  groupHeader: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    width: "100%",
    padding: "6px 4px",
    border: "none",
    background: "transparent",
    cursor: "pointer",
    color: "var(--colorNeutralForeground1)",
    textAlign: "left",
    borderRadius: "var(--admt-radius-control)",
    ":hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
    },
    ":focus-visible": {
      outline: "2px solid var(--colorBrandStroke1)",
      outlineOffset: "1px",
    },
  },
  groupChevron: {
    fontSize: "16px",
    color: "var(--colorNeutralForeground3)",
    flexShrink: 0,
  },
  groupTitle: {
    fontSize: "13px",
    fontWeight: 600,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  modelRow: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    padding: "6px 6px 6px 8px",
    borderRadius: "var(--admt-radius-control)",
    border: "1px solid transparent",
    backgroundColor: "transparent",
    ":hover": {
      backgroundColor: "var(--colorNeutralBackground1Hover)",
    },
  },
  modelRowSelected: {
    backgroundColor: "var(--colorBrandBackground2)",
    border: "1px solid var(--colorBrandStroke2)",
    ":hover": {
      backgroundColor: "var(--colorBrandBackground2Hover)",
    },
  },
  modelRowHidden: {
    opacity: 0.55,
  },
  modelSelectArea: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flex: 1,
    minWidth: 0,
    padding: 0,
    border: "none",
    background: "transparent",
    cursor: "pointer",
    textAlign: "left",
    color: "inherit",
    font: "inherit",
    ":focus-visible": {
      outline: "2px solid var(--colorBrandStroke1)",
      outlineOffset: "2px",
      borderRadius: "var(--admt-radius-fine)",
    },
  },
  modelIcon: {
    width: "28px",
    height: "28px",
    borderRadius: "var(--admt-radius-control)",
    backgroundColor: "var(--colorNeutralBackground3)",
    color: "var(--colorNeutralForeground2)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "16px",
    flexShrink: 0,
  },
  modelMain: {
    display: "flex",
    flexDirection: "column",
    gap: "3px",
    flex: 1,
    minWidth: 0,
  },
  modelNameLine: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    flexWrap: "wrap",
    minWidth: 0,
  },
  modelName: {
    fontSize: "13px",
    fontWeight: 500,
    color: "var(--colorNeutralForeground1)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    maxWidth: "100%",
  },
  modelSubLine: {
    display: "flex",
    alignItems: "center",
    gap: "5px",
    flexWrap: "wrap",
    minWidth: 0,
  },
  modelId: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground3)",
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    maxWidth: "100%",
  },
  capBadge: {
    display: "inline-flex",
    alignItems: "center",
    padding: "0 6px",
    borderRadius: "var(--admt-radius-pill)",
    fontSize: "11px",
    lineHeight: "16px",
    color: "var(--colorNeutralForeground2)",
    backgroundColor: "var(--colorNeutralBackground3)",
    border: "1px solid var(--colorNeutralStroke2)",
    whiteSpace: "nowrap",
  },
  modelMeta: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground4)",
    whiteSpace: "nowrap",
  },
  modelActions: {
    display: "flex",
    alignItems: "center",
    gap: "2px",
    flexShrink: 0,
  },
  footerHint: {
    fontSize: "11px",
    color: "var(--colorNeutralForeground4)",
    lineHeight: "16px",
  },
});

function CapabilityIcon({ cap }: { cap: AIModelCapability }) {
  switch (cap) {
    case "image":
      return <Image24Regular />;
    case "embedding":
      return <Cube24Regular />;
    case "audio":
      return <Mic24Regular />;
    case "video":
      return <Video24Regular />;
    case "rerank":
      return <ArrowSort24Regular />;
    case "text":
    default:
      return <TextT24Regular />;
  }
}

function formatContextWindow(tokens: number): string {
  if (tokens >= 1000000) {
    const value = tokens / 1048576;
    return `${Number.isInteger(value) ? value : value.toFixed(1)}M`;
  }
  if (tokens >= 1000) {
    return `${Math.round(tokens / 1024)}K`;
  }
  return `${tokens}`;
}

const AIModelListDialog: React.FC<AIModelListDialogProps> = ({
  open,
  provider,
  endpoint,
  apiKey,
  currentModel,
  onClose,
  onSelectModel,
  onModelsLoaded,
  onNotify,
}) => {
  const styles = useStyles();
  const [models, setModels] = useState<AIModelInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ModelFilter>("all");
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [showHidden, setShowHidden] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [probing, setProbing] = useState(false);
  const [probeDone, setProbeDone] = useState(0);
  const [probeTotal, setProbeTotal] = useState(0);
  const [probeError, setProbeError] = useState<string | null>(null);

  const fetchSeqRef = useRef(0);
  const probeRunRef = useRef<{ cancelled: boolean } | null>(null);
  const callbacksRef = useRef({ onClose, onSelectModel, onModelsLoaded, onNotify });
  callbacksRef.current = { onClose, onSelectModel, onModelsLoaded, onNotify };

  const scope = useMemo(() => getModelVisibilityScope(provider, endpoint), [provider, endpoint]);
  const providerLabel = getProviderLabel(provider);

  const cancelProbe = useCallback(() => {
    if (probeRunRef.current) probeRunRef.current.cancelled = true;
    probeRunRef.current = null;
    setProbing(false);
  }, []);

  const loadModels = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    cancelProbe();
    setProbeError(null);
    setLoading(true);
    setError(null);
    setModels([]);
    setFilter("all");
    setSearch("");
    setShowHidden(false);
    setCollapsedGroups(new Set());
    setHiddenIds(new Set(loadHiddenModelIds(scope)));

    try {
      const list = await fetchProviderModels({ provider, endpoint, apiKey });
      if (seq !== fetchSeqRef.current) return;
      setModels(list);
      callbacksRef.current.onModelsLoaded?.(list.length);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      setModels([]);
      callbacksRef.current.onModelsLoaded?.(0);
      callbacksRef.current.onNotify?.("error", `获取模型列表失败: ${message}`);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [provider, endpoint, apiKey, scope, cancelProbe]);

  useEffect(() => {
    if (!open) return;
    void loadModels();
    return () => {
      fetchSeqRef.current += 1;
      if (probeRunRef.current) probeRunRef.current.cancelled = true;
      probeRunRef.current = null;
    };
  }, [open, loadModels]);

  const handleClose = useCallback(() => {
    fetchSeqRef.current += 1;
    if (probeRunRef.current) probeRunRef.current.cancelled = true;
    probeRunRef.current = null;
    callbacksRef.current.onClose();
  }, []);

  useEffect(() => {
    return () => {
      if (probeRunRef.current) probeRunRef.current.cancelled = true;
      probeRunRef.current = null;
    };
  }, []);

  const visibleModels = useMemo(
    () => models.filter((model) => showHidden || !hiddenIds.has(model.id)),
    [models, hiddenIds, showHidden],
  );

  const hiddenCount = useMemo(
    () => models.reduce((count, model) => count + (hiddenIds.has(model.id) ? 1 : 0), 0),
    [models, hiddenIds],
  );

  const capabilityCounts = useMemo(() => {
    const counts: Record<AIModelCapability, number> = {
      text: 0,
      image: 0,
      embedding: 0,
      audio: 0,
      video: 0,
      rerank: 0,
    };
    let invalid = 0;
    for (const model of visibleModels) {
      if (model.status === "invalid") invalid += 1;
      for (const cap of model.capabilities) {
        counts[cap] += 1;
      }
    }
    return { ...counts, invalid, total: visibleModels.length };
  }, [visibleModels]);

  const filteredModels = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return visibleModels.filter((model) => {
      if (filter === "invalid") {
        if (model.status !== "invalid") return false;
      } else if (filter !== "all") {
        if (!model.capabilities.includes(filter)) return false;
      }
      if (!keyword) return true;
      return (
        model.id.toLowerCase().includes(keyword) ||
        model.name.toLowerCase().includes(keyword) ||
        model.publisher.toLowerCase().includes(keyword)
      );
    });
  }, [visibleModels, filter, search]);

  const groups = useMemo(() => {
    const map = new Map<string, AIModelInfo[]>();
    for (const model of filteredModels) {
      const key = model.publisher || "其他";
      const list = map.get(key);
      if (list) list.push(model);
      else map.set(key, [model]);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([publisher, items]) => ({
        publisher,
        items: items.slice().sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
      }));
  }, [filteredModels]);

  const filterCapabilities = useMemo(
    () => MODEL_CAPABILITY_ORDER.filter((cap) => cap !== "rerank" || capabilityCounts.rerank > 0),
    [capabilityCounts.rerank],
  );

  const handleToggleHidden = (modelId: string) => {
    const next = new Set(hiddenIds);
    if (next.has(modelId)) next.delete(modelId);
    else next.add(modelId);
    setHiddenIds(next);
    saveHiddenModelIds(scope, Array.from(next));
  };

  const handleSelect = (model: AIModelInfo) => {
    if (hiddenIds.has(model.id)) {
      const next = new Set(hiddenIds);
      next.delete(model.id);
      setHiddenIds(next);
      saveHiddenModelIds(scope, Array.from(next));
    }
    callbacksRef.current.onSelectModel(model.id);
    handleClose();
  };

  const handleHideInvalid = () => {
    const invalidIds = models.filter((model) => model.status === "invalid").map((model) => model.id);
    if (invalidIds.length === 0) return;
    const next = new Set(hiddenIds);
    invalidIds.forEach((id) => next.add(id));
    setHiddenIds(next);
    saveHiddenModelIds(scope, Array.from(next));
    callbacksRef.current.onNotify?.("info", `已隐藏 ${invalidIds.length} 个失效模型`);
  };

  const handleProbeAll = async () => {
    if (probing || loading || error || visibleModels.length === 0) return;
    const targets = visibleModels.slice();
    const run = { cancelled: false };
    if (probeRunRef.current) probeRunRef.current.cancelled = true;
    probeRunRef.current = run;
    setProbing(true);
    setProbeDone(0);
    setProbeTotal(targets.length);
    setProbeError(null);

    const creds = { provider, endpoint, apiKey };
    logService.info(`开始检测模型状态: ${provider}`, "AIModelList", {
      total: targets.length,
      endpoint: endpoint ? endpoint.replace(/\?.*$/, "") : "",
      category: "network",
    });

    const queue = targets.slice();
    const results: Record<string, { status: AIModelStatus; detail?: string }> = {};
    let done = 0;
    let authStopped = false;
    let rateStopped = false;

    const worker = async () => {
      while (!run.cancelled && !authStopped && !rateStopped) {
        const model = queue.shift();
        if (!model) return;
        const result = await probeModel(creds, model);
        if (run.cancelled) return;
        results[model.id] = { status: result.status, detail: result.detail };
        if (result.authFailed) authStopped = true;
        if (result.rateLimited) rateStopped = true;
        setModels((prev) =>
          prev.map((item) =>
            item.id === model.id
              ? { ...item, status: result.status, statusDetail: result.detail }
              : item,
          ),
        );
        done += 1;
        setProbeDone(done);
      }
    };

    const concurrency = Math.min(PROBE_CONCURRENCY, targets.length);
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    if (run.cancelled) return;
    probeRunRef.current = null;
    setProbing(false);

    const finished = Object.entries(results);
    const availableCount = finished.filter(([, item]) => item.status === "available").length;
    const invalidIds = finished.filter(([, item]) => item.status === "invalid").map(([id]) => id);
    const unknownIds = finished.filter(([, item]) => item.status === "unknown").map(([id]) => id);
    const unprobed = targets.length - finished.length;

    if (authStopped) {
      const message = `检测已中止：鉴权失败或权限不足，请检查 API Key（已完成 ${finished.length}/${targets.length}）`;
      setProbeError(message);
      callbacksRef.current.onNotify?.("error", message);
      logService.error("模型状态检测中止: 鉴权失败", "AIModelList", {
        provider,
        finished: finished.length,
        total: targets.length,
        category: "network",
      });
      return;
    }
    if (rateStopped) {
      const message = `检测已中止：请求过于频繁（已完成 ${finished.length}/${targets.length}）`;
      setProbeError(message);
      callbacksRef.current.onNotify?.("warning", message);
      logService.warn("模型状态检测中止: 触发限流", "AIModelList", {
        provider,
        finished: finished.length,
        total: targets.length,
        category: "network",
      });
      return;
    }

    const summary = `检测完成：可用 ${availableCount}，失效 ${invalidIds.length}，未确定 ${unknownIds.length}${
      unprobed > 0 ? `，未检测 ${unprobed}` : ""
    }`;
    if (invalidIds.length > 0) {
      logService.warn(`模型状态检测完成: 失效 ${invalidIds.length} 个`, "AIModelList", {
        provider,
        available: availableCount,
        invalid: invalidIds.slice(0, 20),
        unknown: unknownIds.length,
        category: "network",
      });
    } else {
      logService.info(`模型状态检测完成: 可用 ${availableCount} 个`, "AIModelList", {
        provider,
        available: availableCount,
        unknown: unknownIds.length,
        category: "network",
      });
    }
    callbacksRef.current.onNotify?.(invalidIds.length > 0 ? "warning" : "success", summary);
  };

  const toggleGroup = (publisher: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(publisher)) next.delete(publisher);
      else next.add(publisher);
      return next;
    });
  };

  const showGroupHeaders = groups.length > 1;
  const emptyMessage =
    models.length === 0
      ? "暂无可用模型"
      : hiddenCount > 0 && !showHidden && visibleModels.length === 0
        ? "当前模型已全部隐藏，点击「显示已隐藏」可恢复"
        : "没有匹配的模型";

  const renderModelRow = (model: AIModelInfo) => {
    const isHidden = hiddenIds.has(model.id);
    const isCurrent = currentModel.trim() === model.id;
    const primaryCap = model.capabilities[0] || "text";

    return (
      <div
        key={model.id}
        className={mergeClasses(
          styles.modelRow,
          isCurrent && styles.modelRowSelected,
          isHidden && styles.modelRowHidden,
        )}
      >
        <button
          type="button"
          className={styles.modelSelectArea}
          onClick={() => handleSelect(model)}
          title={model.statusDetail ? `${model.id}\n${model.statusDetail}` : model.id}
        >
          <span className={styles.modelIcon}>
            <CapabilityIcon cap={primaryCap} />
          </span>
          <span className={styles.modelMain}>
            <span className={styles.modelNameLine}>
              <span className={styles.modelName}>{model.name}</span>
              {isCurrent && (
                <Badge size="small" appearance="tint" color="brand">
                  当前
                </Badge>
              )}
              {model.status === "invalid" && (
                <Badge size="small" appearance="tint" color="danger">
                  失效
                </Badge>
              )}
              {model.status === "available" && (
                <Badge size="small" appearance="tint" color="success">
                  可用
                </Badge>
              )}
            </span>
            <span className={styles.modelSubLine}>
              {model.name !== model.id && <span className={styles.modelId}>{model.id}</span>}
              {model.capabilities.map((cap) => (
                <span key={cap} className={styles.capBadge}>
                  {MODEL_CAPABILITY_LABELS[cap]}
                </span>
              ))}
              {model.contextWindow ? (
                <span className={styles.modelMeta}>上下文 {formatContextWindow(model.contextWindow)}</span>
              ) : null}
            </span>
          </span>
        </button>
        <div className={styles.modelActions}>
          <Button
            size="small"
            appearance="subtle"
            icon={isHidden ? <EyeOff24Regular /> : <Eye24Regular />}
            title={isHidden ? "显示模型" : "隐藏模型"}
            aria-label={isHidden ? "显示模型" : "隐藏模型"}
            onClick={() => handleToggleHidden(model.id)}
          />
          <Button
            size="small"
            appearance={isCurrent ? "subtle" : "secondary"}
            icon={isCurrent ? <Checkmark24Regular /> : <Add24Regular />}
            disabled={isCurrent}
            title={isCurrent ? "当前使用" : "使用此模型"}
            aria-label={isCurrent ? "当前使用" : "使用此模型"}
            onClick={() => handleSelect(model)}
          />
        </div>
      </div>
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(_, data) => {
        if (!data.open) handleClose();
      }}
    >
      <DialogSurface className={styles.surface}>
        <DialogBody className={styles.body}>
          <DialogTitle
            action={
              <div className={styles.headerActions}>
                <Button
                  size="small"
                  appearance="subtle"
                  icon={probing ? <Spinner size="tiny" /> : <ArrowSync24Regular />}
                  disabled={loading || !!error || probing || visibleModels.length === 0}
                  onClick={() => void handleProbeAll()}
                  title="对文本/嵌入/重排模型发起最小请求检测状态"
                >
                  {probing ? `检测中 ${probeDone}/${probeTotal}` : "检测状态"}
                </Button>
                <Button
                  size="small"
                  appearance="subtle"
                  icon={<Delete24Regular />}
                  disabled={capabilityCounts.invalid === 0}
                  onClick={handleHideInvalid}
                  title="将失效模型加入隐藏列表"
                >
                  清理失效模型
                </Button>
                <Button
                  size="small"
                  appearance={showHidden ? "primary" : "subtle"}
                  icon={showHidden ? <Eye24Regular /> : <EyeOff24Regular />}
                  disabled={hiddenCount === 0}
                  onClick={() => setShowHidden((prev) => !prev)}
                  title={showHidden ? "收起已隐藏的模型" : "显示已隐藏的模型"}
                >
                  {`显示已隐藏 (${hiddenCount})`}
                </Button>
                <Button
                  size="small"
                  appearance="subtle"
                  icon={<Dismiss24Regular />}
                  onClick={handleClose}
                  aria-label="关闭"
                  title="关闭"
                />
              </div>
            }
          >
            <div className={styles.title}>
              <span className={styles.titleText}>{`${providerLabel} 模型`}</span>
              {!loading && models.length > 0 && (
                <Badge size="small" appearance="tint" color="subtle">
                  {models.length}
                </Badge>
              )}
            </div>
          </DialogTitle>

          <DialogContent className={styles.content}>
            <Input
              className={styles.searchInput}
              value={search}
              onChange={(_, data) => setSearch(data.value)}
              placeholder="搜索模型名称、ID 或发布方..."
              contentBefore={<Search24Regular />}
              disabled={loading}
            />

            <div className={styles.filterRow}>
              <button
                type="button"
                className={mergeClasses(styles.filterChip, filter === "all" && styles.filterChipActive)}
                onClick={() => setFilter("all")}
              >
                全部
                <span className={styles.filterCount}>{capabilityCounts.total}</span>
              </button>
              <button
                type="button"
                className={mergeClasses(
                  styles.filterChip,
                  filter === "invalid" ? styles.filterChipActive : capabilityCounts.invalid > 0 && styles.filterChipDanger,
                )}
                onClick={() => setFilter("invalid")}
              >
                失效
                <span className={styles.filterCount}>{capabilityCounts.invalid}</span>
              </button>
              {filterCapabilities.map((cap) => (
                <button
                  key={cap}
                  type="button"
                  className={mergeClasses(styles.filterChip, filter === cap && styles.filterChipActive)}
                  onClick={() => setFilter(cap)}
                >
                  <span className={styles.filterIcon}>
                    <CapabilityIcon cap={cap} />
                  </span>
                  {MODEL_CAPABILITY_LABELS[cap]}
                  <span className={styles.filterCount}>{capabilityCounts[cap]}</span>
                </button>
              ))}
            </div>

            {probeError && (
              <div className={styles.noticeBanner}>
                <Text size={200} style={{ color: "var(--colorPaletteRedForeground1)" }}>
                  {probeError}
                </Text>
              </div>
            )}

            {loading ? (
              <div className={styles.stateBox}>
                <Spinner size="small" />
                <Text size={200} style={{ color: "var(--colorNeutralForeground3)" }}>
                  正在获取模型列表...
                </Text>
              </div>
            ) : error ? (
              <div className={styles.stateBox}>
                <Text size={300} style={{ color: "var(--colorPaletteRedForeground1)" }}>
                  获取模型列表失败
                </Text>
                <Text size={200} style={{ color: "var(--colorNeutralForeground3)" }}>
                  {error}
                </Text>
                <Button size="small" appearance="primary" onClick={() => void loadModels()}>
                  重试
                </Button>
              </div>
            ) : filteredModels.length === 0 ? (
              <div className={styles.stateBox}>
                <Text size={200} style={{ color: "var(--colorNeutralForeground3)" }}>
                  {emptyMessage}
                </Text>
                {models.length > 0 && hiddenCount > 0 && !showHidden && visibleModels.length === 0 && (
                  <Button size="small" appearance="secondary" icon={<Eye24Regular />} onClick={() => setShowHidden(true)}>
                    显示已隐藏
                  </Button>
                )}
              </div>
            ) : (
              <div className={styles.listArea}>
                {groups.map((group) => {
                  const collapsed = collapsedGroups.has(group.publisher);
                  return (
                    <div key={group.publisher} className={styles.group}>
                      {showGroupHeaders && (
                        <button
                          type="button"
                          className={styles.groupHeader}
                          onClick={() => toggleGroup(group.publisher)}
                          aria-expanded={!collapsed}
                        >
                          {collapsed ? (
                            <ChevronRight24Regular className={styles.groupChevron} />
                          ) : (
                            <ChevronDown24Regular className={styles.groupChevron} />
                          )}
                          <span className={styles.groupTitle}>{group.publisher}</span>
                          <Badge size="small" appearance="tint" color="subtle">
                            {group.items.length}
                          </Badge>
                        </button>
                      )}
                      {(!collapsed || !showGroupHeaders) && group.items.map(renderModelRow)}
                    </div>
                  );
                })}
              </div>
            )}

            <Text className={styles.footerHint}>
              能力由接口元数据与模型名称推断；状态检测对文本/嵌入/重排模型发起最小请求，生成类模型仅查询可用性。
            </Text>
          </DialogContent>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
};

export default AIModelListDialog;
