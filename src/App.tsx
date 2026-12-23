//**  
// 这是应用的主组件，负责渲染应用的主要内容和启动流程。
// 主要流程
// 1. 应用初始化
//    - 加载配置
//    - 初始化日志服务
//    - 初始化 ADB 工具
//    - 检查应用是否已激活
// 2. 启动流程
//    - 显示隐私政策对话框
//    - 显示激活验证页面
//    - 显示应用加载动画
//    - 显示启动过渡效果
// 3. 主内容渲染
//    - 显示主内容区域
//    - 显示状态条
// 
//  */

import TitleBar from "./components/Bar/TitleBar";
import MainContent from "./components/MainContent/MainContent";
import StatusBar from "./components/Bar/StatusBar";
import { ErrorNotification } from "./components/Common/ErrorNotification";
import { StartupFlow } from "./components/StartupFlow/StartupFlow";
import { useAppStyles } from "./styles/appStyles";
import { useAppStartup } from "./hooks/useAppStartup";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { startAutoBackupScheduler } from "./services/settingsBackupService";
import { useThemeStore } from "./stores/themeStore";

import { SecurityVerificationDialog } from "./components/Common/SecurityVerificationDialog";
import ConfirmDialogHost from "./components/Common/ConfirmDialogHost";
import CloseConfirmDialog from "./components/Common/CloseConfirmDialog";

function App() {
  const styles = useAppStyles();
  const {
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
  } = useAppStartup();
  
  const { eyeCare, lowSaturation } = useThemeStore();
  const overlays = typeof document !== "undefined"
    ? createPortal(
        <>
          {eyeCare && <div className="admt-eyecare-overlay" aria-hidden="true" />}
          {lowSaturation && <div className="admt-saturation-overlay" aria-hidden="true" />}
        </>,
        document.body,
      )
    : null;

  // WebDAV 自动备份：等启动流程跑完再挂上，避免和版本检查抢网络
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void startAutoBackupScheduler();
    }, 8000);
    return () => window.clearTimeout(timer);
  }, []);

  // 加载中状态
  if (isLoading) {
    return null;
  }

  // 显示错误通知
  if (showErrorNotification && error) {
    return <ErrorNotification error={error} countdown={countdown} />;
  }

  // 显示启动流程
  if (showStartupFlow) {
    return (
      <StartupFlow
        currentPhase={currentPhase}
        showTransition={showTransition}
        onPrivacyConsent={handlePrivacyConsent}
        onActivationSuccess={handleActivationSuccess}
        onDataCollectionConsent={handleDataCollectionConsent}
        onStartupFlowError={handleStartupFlowError}
        onStartupFlowComplete={handleStartupFlowComplete}
        onTransitionComplete={() => {
          // 过渡完成后的处理逻辑在 useAppStartup Hook 中已经处理
        }}
      />
    );
  }

  // 显示主应用界面
  return (
    <div 
      className={`${styles.app} admt-app-shell`}
    >
      <TitleBar />
      <MainContent />
      <StatusBar />
      <SecurityVerificationDialog />
      <ConfirmDialogHost />
      <CloseConfirmDialog />
      {overlays}
    </div>
  );
}

export default App;