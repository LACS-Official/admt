import { useEffect, useState, useCallback, useRef } from "react";
import { useAppStore } from "../stores/appStore";
import { useStartupFlowStore } from "../stores/startupFlowStore";
import { usePrivacyConsentStore } from "../stores/privacyConsentStore";
import { useStartupOptimization } from "./useStartupOptimization";
import { logService } from "../services/logService";
import { adbToolsManager } from "../services/adbToolsManager";
import { preloadService } from "../services/preloadService";
import { SecurityConfigManager } from "../config/securityConfig";
import { unifiedVersionService } from "../services/unifiedVersionService";
import { usageTrackingService } from "../services/usageTrackingService";
import { deviceService } from "../services/deviceService";
import { checkEnvironment } from "../services/envCheckService";
import { useConfigStore } from "../stores/configStore";
import { useDeviceStore } from "../stores/deviceStore";

export const useAppStartup = () => {
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showStartupFlow, setShowStartupFlow] = useState(true);
  const [showErrorNotification, setShowErrorNotification] = useState(false);
  const [countdown, setCountdown] = useState(5);
  const [showTransition, setShowTransition] = useState(false);
  const [transitionStage, setTransitionStage] = useState<'start' | 'progress' | 'complete'>('start');

  const { initialize, config, setStatusBarMessage } = useAppStore();
  const {
    currentPhase,
    setCurrentPhase,
    versionCheckResult,
    setVersionCheckResult,
    setVersionCheckCompleted,
    markPrivacyConsentCompleted
  } = useStartupFlowStore();
  const {
    hasCompletedPrivacySetup,
    shouldExitApp
  } = usePrivacyConsentStore();

  const {
    startPreload,
    completeStartup,
    getPerformanceMetrics
  } = useStartupOptimization();

  const initializationRef = useRef(false);
  const appInitRef = useRef(false); // 应用初始化只跑一次：否则同意隐私后 hasCompletedPrivacySetup 变化会让整个初始化重跑
  const versionCheckRef = useRef(false);
  const preloadRef = useRef(false);
  const securityConfigRef = useRef(false);
  const adbInitRef = useRef(false);
  const completionRef = useRef(false); // 保护完成回调只执行一次
  const countdownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startupCompleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 供过渡动画读取最新值，又不想让这些值成为 effect 依赖（否则过渡计时会被反复重置而卡住）
  const currentPhaseRef = useRef(currentPhase);
  const versionCheckResultRef = useRef(versionCheckResult);
  currentPhaseRef.current = currentPhase;
  versionCheckResultRef.current = versionCheckResult;

  /** 版本检查统一加超时兜底：任何网络异常都不允许把用户扣在启动页 */
  const checkVersionWithTimeout = useCallback(
    async (timeoutMs = 5000) => {
      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      try {
        return await Promise.race([
          unifiedVersionService.checkForUpdates(),
          new Promise<never>((_, reject) => {
            timeoutHandle = setTimeout(() => reject(new Error('版本检查超时')), timeoutMs);
          }),
        ]);
      } finally {
        // 检查快速成功时取消超时定时器，避免短暂累积无效定时器
        if (timeoutHandle) clearTimeout(timeoutHandle);
      }
    },
    [],
  );

  // 组件卸载时清理倒计时定时器，避免定时器继续跑并重复触发 exit()
  useEffect(() => {
    return () => {
      if (countdownIntervalRef.current !== null) {
        clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
      }
      if (startupCompleteTimerRef.current !== null) {
        clearTimeout(startupCompleteTimerRef.current);
        startupCompleteTimerRef.current = null;
      }
    };
  }, []);

  // 禁用 Webview 刷新快捷键（保留桌面体验）
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F5' || (event.ctrlKey && (event.key === 'r' || event.key === 'R'))) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, []);

  // 监听应用退出状态
  useEffect(() => {
    if (shouldExitApp) {
      logService.debug(' 用户拒绝同意必要条款，应用将退出', 'useAppStartup');
      handleStartupFlowError('用户拒绝同意必要条款，应用将退出');
    }
  }, [shouldExitApp]);

  // 监听过渡动画状态（压缩固定等待：原先 100+1000+500ms，启动体感拖沓）
  useEffect(() => {
    if (showTransition) {
      // 登记全部嵌套定时器，卸载/依赖变化时统一清理，避免外层被清内层仍在跑
      const timers: ReturnType<typeof setTimeout>[] = [];
      const pushTimer = (fn: () => void, ms: number) => {
        const t = setTimeout(fn, ms);
        timers.push(t);
      };
      pushTimer(() => {
        setTransitionStage('progress');

        pushTimer(() => {
          setTransitionStage('complete');
          pushTimer(() => {
            setShowTransition(false);
            useDeviceStore.getState().clearDevices();
            deviceService.resetConnectionState();
            const hasUpdate = versionCheckResultRef.current?.hasUpdate;
            const phase = currentPhaseRef.current;
            if (phase !== 'version-check' || !hasUpdate) {
              logService.debug(' 允许进入主页面', 'useAppStartup');
              setShowStartupFlow(false);
              completeStartup();
            } else {
              logService.debug(' 检测到新版本，停留在版本检查阶段，不进入主页面', 'useAppStartup');
            }
          }, 150);
        }, 200);
      }, 50);

      return () => {
        timers.forEach((t) => clearTimeout(t));
        timers.length = 0;
      };
    }
  }, [showTransition, completeStartup]);

  // 启动流程初始化
  const initializeStartupFlow = useCallback(async () => {
    if (initializationRef.current) return;
    initializationRef.current = true;

    try {
      logService.debug(' 初始化启动流程...', 'useAppStartup');
      startPreload();

      // 并行执行初始化任务
      const initTasks = [
        // 预加载资源
        (async () => {
          try {
            logService.debug(' 预加载资源...', 'useAppStartup');
            await preloadService.preloadEssentialResources();
            preloadRef.current = true;
            logService.debug(' 资源预加载完成', 'useAppStartup');
          } catch (error) {
            logService.error(' 资源预加载失败:', 'useAppStartup', error);
          }
        })(),

        // 安全配置初始化
        (async () => {
          try {
            logService.debug(' 初始化安全配置...', 'useAppStartup');
            await SecurityConfigManager.initialize();
            securityConfigRef.current = true;
            logService.debug(' 安全配置初始化完成', 'useAppStartup');
          } catch (error) {
            logService.error(' 安全配置初始化失败:', 'useAppStartup', error);
            throw new Error('安全配置初始化失败，无法继续启动');
          }
        })(),

        // 版本检查
        (async () => {
          try {
            logService.debug(' 检查应用版本...', 'useAppStartup');
            await unifiedVersionService.checkVersionSync();
            versionCheckRef.current = true;
            logService.debug(' 版本检查完成', 'useAppStartup');
          } catch (error) {
            logService.error(' 版本检查失败:', 'useAppStartup', error);
          }
        })(),


        // ADB工具初始化
        (async () => {
          try {
            logService.debug(' 初始化ADB工具...', 'useAppStartup');
            await adbToolsManager.initialize();
            adbInitRef.current = true;
            logService.debug(' ADB工具初始化完成', 'useAppStartup');

            // 加载ADB命令配置
            logService.debug(' 加载ADB命令配置...', 'useAppStartup');
            await useConfigStore.getState().loadAdbCommands();
            logService.debug(' ADB命令配置加载完成', 'useAppStartup');
          } catch (error) {
            logService.error(' ADB工具初始化失败:', 'useAppStartup', error);
          }
        })(),

        // 环境检测（adb/fastboot 工具链可用性）
        (async () => {
          try {
            const status = await checkEnvironment();
            useAppStore.getState().setEnvStatus(status);
            logService.debug(" 环境检测完成:", 'useAppStartup', status);
          } catch (error) {
            logService.error(" 环境检测失败:", 'useAppStartup', error);
          }
        })(),

        // 开启设备扫描的操作将被移到启动完成后执行，减少启动时的负载
      ];

      await Promise.all(initTasks);

      if (!securityConfigRef.current) {
        throw new Error('安全配置初始化失败，无法继续启动');
      }

      logService.debug(' 启动流程初始化完成', 'useAppStartup');

      // 根据当前状态决定进入哪个阶段
      if (!hasCompletedPrivacySetup) {
        logService.debug(' 需要完成隐私政策设置，进入隐私政策同意阶段', 'useAppStartup');
        setCurrentPhase('privacy-consent');
      } else {
        // 检查版本是否最新（限时 5s，避免弱网把启动拖到几十秒）
        logService.debug(' 检查版本是否最新...', 'useAppStartup');
        try {
          const versionCheckResult = await checkVersionWithTimeout(5000);
          setVersionCheckResult(versionCheckResult);
          setVersionCheckCompleted(true);

          if (!versionCheckResult.hasUpdate) {
            logService.debug(' 版本已是最新，所有检查通过，进入主应用', 'useAppStartup');
            handleStartupFlowComplete();
          } else {
            logService.debug(' 检测到新版本，进入版本检查阶段', 'useAppStartup');
            setCurrentPhase('version-check');
            // 弹窗内可「稍后再说」进入主页，不再无限硬阻塞

            return;
          }
        } catch (error) {
          logService.error(' 版本检查失败:', 'useAppStartup', error);
          // 网络失败/超时不得卡死启动：直接进主应用，设置里仍可手动查更新
          logService.warning(' 版本检查失败或超时，跳过更新门禁直接进入主应用', 'useAppStartup');
          setVersionCheckResult({
            hasUpdate: false,
            needsUpdate: false,
            isForceUpdate: false,
            currentVersion: '',
            localVersion: '',
            message: '版本检查失败，已跳过',
          } as any);
          setVersionCheckCompleted(true);
          handleStartupFlowComplete();
          return;
        }
      }
    } catch (error) {
      logService.error(' 启动流程初始化失败:', 'useAppStartup', error);
      handleStartupFlowError(`启动流程初始化失败: ${error}`);
    }
  }, [
    startPreload,
    setCurrentPhase,
    setVersionCheckResult,
    setVersionCheckCompleted,
    hasCompletedPrivacySetup,
    setStatusBarMessage,
    checkVersionWithTimeout
  ]);

  const handleStartupFlowComplete = useCallback(() => {
    if (completionRef.current) return;
    completionRef.current = true;

    logService.info('启动流程完成', 'App');

    const metrics = getPerformanceMetrics();
    logService.info('启动流程性能指标', 'App', metrics);

    // 追踪进入主页面
    startupCompleteTimerRef.current = setTimeout(() => {
      startupCompleteTimerRef.current = null;
      usageTrackingService.trackMainPageEntry().catch(err => {
        logService.error('主页面进入追踪失败', 'App', err);
      });

      // 启动流程彻底完成后，再开启设备扫描，并给予一定的缓冲时间
      if (config.autoDetectDevices) {
        logService.debug(' 启动流程彻底完成，开启设备扫描...', 'useAppStartup');
        deviceService.startScanning(config.scanInterval, 2000);
      } else {
        logService.debug(' 自动检测设备已禁用，跳过开启扫描', 'useAppStartup');
      }
    }, 1000);

    setShowTransition(true);
  }, [getPerformanceMetrics, config.scanInterval, config.autoDetectDevices]);

  const handleStartupFlowError = useCallback(async (error: string) => {
    logService.error('启动流程失败', 'App', error);
    setError(error);

    setIsLoading(false);
    setShowErrorNotification(true);
    setCountdown(5);

    // 避免重复创建定时器导致多次触发 exit()
    if (countdownIntervalRef.current !== null) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }

    countdownIntervalRef.current = setInterval(() => {
      setCountdown(prev => {
        if (prev <= 1) {
          if (countdownIntervalRef.current !== null) {
            clearInterval(countdownIntervalRef.current);
            countdownIntervalRef.current = null;
          }
          setTimeout(async () => {
            try {
              const { exit } = await import('@tauri-apps/plugin-process');
              await exit(1);
            } catch (exitError) {
              logService.error('退出应用失败:', 'useAppStartup', exitError);
              window.close();
            }
          }, 100);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, []);

  // 处理激活验证成功
  const handleActivationSuccess = useCallback((activationStatus: any) => {
    logService.debug('激活验证成功:', 'useAppStartup', activationStatus);

    logService.debug(' 激活成功后检查版本是否最新...', 'useAppStartup');
    checkVersionWithTimeout(5000)
      .then((versionCheckResult) => {
        setVersionCheckResult(versionCheckResult);
        setVersionCheckCompleted(true);

        if (!versionCheckResult.hasUpdate) {
          // 如果用户已经完成了所有设置（在隐私政策页面已经全部同意），则直接进入主应用
          const privacyState = usePrivacyConsentStore.getState();
          if (privacyState.hasAcceptedDataCollection && privacyState.hasCompletedPrivacySetup) {
            logService.debug(' 用户已完成所有隐私和数据设置，直接进入主应用', 'useAppStartup');
            handleStartupFlowComplete();
          } else {
            logService.debug(' 版本已是最新，进入数据收集同意阶段', 'useAppStartup');
            setCurrentPhase('data-collection');
          }
        } else {
          logService.debug(' 检测到新版本，进入版本检查阶段', 'useAppStartup');
          setCurrentPhase('version-check');
        }
      })
      .catch((error) => {
        logService.error(' 版本检查失败:', 'useAppStartup', error);
        // 网络失败不再卡在 version-check
        logService.warning(' 版本检查失败，跳过更新门禁直接进入主应用', 'useAppStartup');
        handleStartupFlowComplete();
      });

    return;
  }, [setCurrentPhase, setVersionCheckResult, setVersionCheckCompleted, handleStartupFlowComplete, checkVersionWithTimeout]);

  // 处理隐私政策同意
  const handlePrivacyConsent = useCallback(() => {
    logService.debug('隐私政策已同意', 'useAppStartup');
    markPrivacyConsentCompleted();

    // 开源纯净版：默认已授权，直接推进后续流程
    handleActivationSuccess({ isActivated: true, isExpired: false, status: 'activated' });
  }, [markPrivacyConsentCompleted, handleActivationSuccess]);

  // 处理数据收集同意
  const handleDataCollectionConsent = useCallback((consent: boolean) => {
    logService.debug(` 用户数据收集同意: ${consent ? '同意' : '拒绝'}`, 'useAppStartup');

    checkVersionWithTimeout(5000)
      .then((versionCheckResult) => {
        setVersionCheckResult(versionCheckResult);
        setVersionCheckCompleted(true);

        if (!versionCheckResult.hasUpdate) {
          logService.debug(' 版本已是最新，所有检查通过，进入主应用', 'useAppStartup');
          handleStartupFlowComplete();
        } else {
          logService.debug(' 检测到新版本，进入版本检查阶段', 'useAppStartup');
          setCurrentPhase('version-check');
          // 更新弹窗内可「稍后再说」进入主页
        }
      })
      .catch((error) => {
        logService.error(' 版本检查失败:', 'useAppStartup', error);
        logService.warning(' 版本检查失败，跳过更新门禁直接进入主应用', 'useAppStartup');
        handleStartupFlowComplete();
      });

    // 重要：在异步操作开始后立即返回，确保不会继续执行后续同步代码
    return;
  }, [setCurrentPhase, setVersionCheckResult, setVersionCheckCompleted, handleStartupFlowComplete, checkVersionWithTimeout]);

  // 初始化应用
  useEffect(() => {
    // 只初始化一次：hasCompletedPrivacySetup 变化会重建 initializeStartupFlow，
    // 进而让本 effect 重跑，导致重复 initialize()（重复读配置/重复日志/重复网络）
    if (appInitRef.current) return;
    appInitRef.current = true;

    const initializeApp = async () => {
      try {
        logService.info('开始初始化ADMT应用...', 'App');

        // 0. 恢复上次窗口位置与尺寸，并开始记忆移动/缩放
        try {
          const { windowStateService } = await import("../services/windowStateService");
          await windowStateService.restoreWindowState();
          windowStateService.startTracking();
        } catch (wsError) {
          logService.warning('窗口状态恢复失败，继续启动', 'App', wsError);
        }

        // 1. 执行React错误检查和修复
        logService.info('执行React错误检查和修复...', 'App');
        try {
          const { ReactErrorFixer } = await import("../utils/reactErrorFix");
          const checkResults = await ReactErrorFixer.performAllChecks();
          if (!checkResults.success) {
            logService.warning('发现React错误问题，尝试自动修复', 'App', { issues: checkResults.issues });
            await ReactErrorFixer.autoFix();
            logService.info('React错误自动修复完成', 'App');
          } else {
            logService.info('React错误检查通过', 'App');
          }
        } catch (fixError) {
          logService.warning('React错误修复失败，继续启动', 'App', fixError);
        }

        // 2. 初始化应用状态
        await initialize();

        // 2.1 启动后按配置清理过期日志（默认保留一周，0 表示永久保留）
        const retentionDays = useAppStore.getState().config.logRetentionDays ?? 7;
        logService.applyLogRetention(retentionDays).catch((err) => {
          logService.warning("启动日志清理失败", "App", err);
        });

        // 3. 记录设备检测配置状态
        logService.info(`设备检测配置 - 自动检测: ${config.autoDetectDevices}, 扫描间隔: ${config.scanInterval}ms`, 'App');

        logService.info('ADMT 应用初始化完成', 'App');
        setIsLoading(false);

        // 5. 初始化启动流程（去掉原先 200ms 人为等待）
        await initializeStartupFlow();
      } catch (err) {
        logService.error('应用初始化失败', 'App', err);
        setError('应用初始化失败，请重试');
        setIsLoading(false);
      }
    };

    initializeApp();
  }, [initialize, initializeStartupFlow, config.autoDetectDevices, config.scanInterval]);

  return {
    isLoading,
    error,
    showStartupFlow,
    showErrorNotification,
    countdown,
    showTransition,
    currentPhase,
    handlePrivacyConsent,
    handleActivationSuccess,
    handleDataCollectionConsent,
    handleStartupFlowError,
    handleStartupFlowComplete
  };
};