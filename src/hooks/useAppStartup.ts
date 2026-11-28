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
  const versionCheckRef = useRef(false);
  const preloadRef = useRef(false);
  const securityConfigRef = useRef(false);
  const adbInitRef = useRef(false);
  const completionRef = useRef(false); // 保护完成回调只执行一次
  const countdownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // 组件卸载时清理倒计时定时器，避免定时器继续跑并重复触发 exit()
  useEffect(() => {
    return () => {
      if (countdownIntervalRef.current !== null) {
        clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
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
      console.log(' 用户拒绝同意必要条款，应用将退出');
      handleStartupFlowError('用户拒绝同意必要条款，应用将退出');
    }
  }, [shouldExitApp]);

  // 监听过渡动画状态
  useEffect(() => {
    if (showTransition) {
      const timer = setTimeout(() => {
        setTransitionStage('progress');

        setTimeout(() => {
          setTransitionStage('complete');
          setTimeout(() => {
            setShowTransition(false);
            useDeviceStore.getState().clearDevices();
            deviceService.resetConnectionState();
            const hasUpdate = versionCheckResult?.hasUpdate;
            if (currentPhase !== 'version-check' || !hasUpdate) {
              console.log(' 允许进入主页面');
              setShowStartupFlow(false);
              completeStartup();
            } else {
              console.log(' 检测到新版本，停留在版本检查阶段，不进入主页面');
            }
          }, 500);
        }, 1000);
      }, 100);

      return () => clearTimeout(timer);
    }
  }, [showTransition, completeStartup, currentPhase, versionCheckResult]);

  // 启动流程初始化
  const initializeStartupFlow = useCallback(async () => {
    if (initializationRef.current) return;
    initializationRef.current = true;

    try {
      console.log(' 初始化启动流程...');
      startPreload();

      // 并行执行初始化任务
      const initTasks = [
        // 预加载资源
        (async () => {
          try {
            console.log(' 预加载资源...');
            await preloadService.preloadEssentialResources();
            preloadRef.current = true;
            console.log(' 资源预加载完成');
          } catch (error) {
            console.error(' 资源预加载失败:', error);
          }
        })(),

        // 安全配置初始化
        (async () => {
          try {
            console.log(' 初始化安全配置...');
            await SecurityConfigManager.initialize();
            securityConfigRef.current = true;
            console.log(' 安全配置初始化完成');
          } catch (error) {
            console.error(' 安全配置初始化失败:', error);
            throw new Error('安全配置初始化失败，无法继续启动');
          }
        })(),

        // 版本检查
        (async () => {
          try {
            console.log(' 检查应用版本...');
            await unifiedVersionService.checkVersionSync();
            versionCheckRef.current = true;
            console.log(' 版本检查完成');
          } catch (error) {
            console.error(' 版本检查失败:', error);
          }
        })(),


        // ADB工具初始化
        (async () => {
          try {
            console.log(' 初始化ADB工具...');
            await adbToolsManager.initialize();
            adbInitRef.current = true;
            console.log(' ADB工具初始化完成');

            // 加载ADB命令配置
            console.log(' 加载ADB命令配置...');
            await useConfigStore.getState().loadAdbCommands();
            console.log(' ADB命令配置加载完成');
          } catch (error) {
            console.error(' ADB工具初始化失败:', error);
          }
        })(),

        // 环境检测（adb/fastboot 工具链可用性）
        (async () => {
          try {
            const status = await checkEnvironment();
            useAppStore.getState().setEnvStatus(status);
            console.log(" 环境检测完成:", status);
          } catch (error) {
            console.error(" 环境检测失败:", error);
          }
        })(),

        // 开启设备扫描的操作将被移到启动完成后执行，减少启动时的负载
      ];

      await Promise.all(initTasks);

      if (!securityConfigRef.current) {
        throw new Error('安全配置初始化失败，无法继续启动');
      }

      console.log(' 启动流程初始化完成');

      // 根据当前状态决定进入哪个阶段
      if (!hasCompletedPrivacySetup) {
        console.log(' 需要完成隐私政策设置，进入隐私政策同意阶段');
        setCurrentPhase('privacy-consent');
      } else {
        // 检查版本是否最新
        console.log(' 检查版本是否最新...');
        try {
          const versionCheckResult = await unifiedVersionService.checkForUpdates();
          setVersionCheckResult(versionCheckResult);
          setVersionCheckCompleted(true);

          if (!versionCheckResult.hasUpdate) {
            console.log(' 版本已是最新，所有检查通过，进入主应用');
            handleStartupFlowComplete();
          } else {
            console.log(' 检测到新版本，进入版本检查阶段');
            setCurrentPhase('version-check');
            // 不再继续执行后续流程，用户必须处理更新
            // 确保不会调用 handleStartupFlowComplete
            //不允许进入主页面‘’

            return;
          }
        } catch (error) {
          console.error(' 版本检查失败:', error);
          console.log(' 版本检查失败，进入版本检查阶段');
          setCurrentPhase('version-check');
          // 不再继续执行后续流程，用户必须处理版本检查问题
          // 确保不会调用 handleStartupFlowComplete
          return;
        }
      }
    } catch (error) {
      console.error(' 启动流程初始化失败:', error);
      handleStartupFlowError(`启动流程初始化失败: ${error}`);
    }
  }, [
    startPreload,
    setCurrentPhase,
    setVersionCheckResult,
    setVersionCheckCompleted,
    hasCompletedPrivacySetup,
    setStatusBarMessage
  ]);

  const handleStartupFlowComplete = useCallback(() => {
    if (completionRef.current) return;
    completionRef.current = true;

    logService.info('启动流程完成', 'App');

    const metrics = getPerformanceMetrics();
    logService.info('启动流程性能指标', 'App', metrics);

    // 追踪进入主页面
    setTimeout(() => {
      usageTrackingService.trackMainPageEntry().catch(err => {
        logService.error('主页面进入追踪失败', 'App', err);
      });

      // 启动流程彻底完成后，再开启设备扫描，并给予一定的缓冲时间
      if (config.autoDetectDevices) {
        console.log(' 启动流程彻底完成，开启设备扫描...');
        deviceService.startScanning(config.scanInterval, 2000);
      } else {
        console.log(' 自动检测设备已禁用，跳过开启扫描');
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
              console.error('退出应用失败:', exitError);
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
    console.log('激活验证成功:', activationStatus);

    console.log(' 激活成功后检查版本是否最新...');
    unifiedVersionService.checkForUpdates()
      .then((versionCheckResult) => {
        setVersionCheckResult(versionCheckResult);
        setVersionCheckCompleted(true);

        if (!versionCheckResult.hasUpdate) {
          // 如果用户已经完成了所有设置（在隐私政策页面已经全部同意），则直接进入主应用
          const privacyState = usePrivacyConsentStore.getState();
          if (privacyState.hasAcceptedDataCollection && privacyState.hasCompletedPrivacySetup) {
            console.log(' 用户已完成所有隐私和数据设置，直接进入主应用');
            handleStartupFlowComplete();
          } else {
            console.log(' 版本已是最新，进入数据收集同意阶段');
            setCurrentPhase('data-collection');
          }
        } else {
          console.log(' 检测到新版本，进入版本检查阶段');
          setCurrentPhase('version-check');
        }
      })
      .catch((error) => {
        console.error(' 版本检查失败:', error);
        console.log(' 版本检查失败，进入版本检查阶段');
        setCurrentPhase('version-check');
      });

    return;
  }, [setCurrentPhase, setVersionCheckResult, setVersionCheckCompleted, handleStartupFlowComplete]);

  // 处理隐私政策同意
  const handlePrivacyConsent = useCallback(() => {
    console.log('隐私政策已同意');
    markPrivacyConsentCompleted();

    // 开源纯净版：默认已授权，直接推进后续流程
    handleActivationSuccess({ isActivated: true, isExpired: false, status: 'activated' });
  }, [markPrivacyConsentCompleted, handleActivationSuccess]);

  // 处理数据收集同意
  const handleDataCollectionConsent = useCallback((consent: boolean) => {
    console.log(` 用户数据收集同意: ${consent ? '同意' : '拒绝'}`);

    unifiedVersionService.checkForUpdates()
      .then((versionCheckResult) => {
        setVersionCheckResult(versionCheckResult);
        setVersionCheckCompleted(true);

        if (!versionCheckResult.hasUpdate) {
          console.log(' 版本已是最新，所有检查通过，进入主应用');
          handleStartupFlowComplete();
        } else {
          console.log(' 检测到新版本，进入版本检查阶段');
          setCurrentPhase('version-check');
          // 不再继续执行后续流程，用户必须处理更新
          // 这里不需要return，因为已经设置了phase，后续流程会被阻止
        }
      })
      .catch((error) => {
        console.error(' 版本检查失败:', error);
        console.log(' 版本检查失败，进入版本检查阶段');
        setCurrentPhase('version-check');
        // 不再继续执行后续流程，用户必须处理版本检查问题
        // 这里不需要return，因为已经设置了phase，后续流程会被阻止
      });

    // 重要：在异步操作开始后立即返回，确保不会继续执行后续同步代码
    return;
  }, [setCurrentPhase, setVersionCheckResult, setVersionCheckCompleted, handleStartupFlowComplete]);

  // 初始化应用
  useEffect(() => {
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

        // 4. 快速初始化过程
        await new Promise(resolve => setTimeout(resolve, 200));

        logService.info('ADMT 应用初始化完成', 'App');
        setIsLoading(false);

        // 5. 初始化启动流程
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