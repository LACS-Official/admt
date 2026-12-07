/**
 * 隐私政策同意状态管理
 * 管理用户对隐私政策、用户协议和数据收集的同意状态
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { logService } from '../services/logService';


// 隐私政策版本
export const PRIVACY_POLICY_VERSION = '1.0.0';
export const USER_AGREEMENT_VERSION = '1.0.0';

// 数据收集类型定义
export interface DataCollectionTypes {
  deviceData: boolean;        // 设备信息数据
  userBehavior: boolean;      // 用户行为数据
  analytics: boolean;         // 匿名分析数据
  crashReporting: boolean;    // 崩溃报告
  performanceMetrics: boolean; // 性能指标
}

// 隐私政策同意状态
export interface PrivacyConsentState {
  // 基本同意状态
  hasAcceptedPrivacyPolicy: boolean;
  hasAcceptedUserAgreement: boolean;
  hasAcceptedDataCollection: boolean;
  
  // 详细数据收集权限
  dataCollectionTypes: DataCollectionTypes;
  
  // 同意时间戳
  privacyPolicyAcceptedAt?: string;
  userAgreementAcceptedAt?: string;
  dataCollectionAcceptedAt?: string;
  
  // 撤销时间戳
  privacyPolicyRevokedAt?: string;
  userAgreementRevokedAt?: string;
  dataCollectionRevokedAt?: string;
  
  // 版本信息
  privacyPolicyVersion: string;
  userAgreementVersion: string;
  
  // 首次启动和设置完成标识
  isFirstLaunch: boolean;
  hasCompletedPrivacySetup: boolean;
  
  // 强制退出标识
  shouldExitApp: boolean;
}

// 隐私政策操作
export interface PrivacyConsentActions {
  // 基本同意操作
  acceptPrivacyPolicy: () => void;
  acceptUserAgreement: () => void;
  acceptDataCollection: () => void;
  
  // 撤销操作
  revokePrivacyPolicy: () => void;
  revokeUserAgreement: () => void;
  revokeDataCollection: () => void;
  
  // 数据收集类型控制
  updateDataCollectionTypes: (types: Partial<DataCollectionTypes>) => void;
  
  // 批量操作
  acceptAll: () => void;
  revokeAll: () => void;
  
  // 状态检查
  canCollectData: () => boolean;
  canCollectDeviceData: () => boolean;
  canCollectUserBehavior: () => boolean;
  canCollectAnalytics: () => boolean;
  
  // 设置操作
  completePrivacySetup: () => void;
  setFirstLaunch: (isFirst: boolean) => void;
  setShouldExitApp: (shouldExit: boolean) => void;
  
  // 重置操作
  resetPrivacyConsent: () => void;
  
  // 版本更新检查
  checkVersionUpdates: () => boolean;
  updateToLatestVersions: () => void;
}

// 默认数据收集类型设置（默认开启匿名诊断与改进数据）
const defaultDataCollectionTypes: DataCollectionTypes = {
  deviceData: true,
  userBehavior: true,
  analytics: true,
  crashReporting: true,
  performanceMetrics: true,
};

// 初始状态
const initialState: PrivacyConsentState = {
  hasAcceptedPrivacyPolicy: false,
  hasAcceptedUserAgreement: false,
  hasAcceptedDataCollection: false,
  
  dataCollectionTypes: { ...defaultDataCollectionTypes },
  
  privacyPolicyVersion: PRIVACY_POLICY_VERSION,
  userAgreementVersion: USER_AGREEMENT_VERSION,
  
  isFirstLaunch: true,
  hasCompletedPrivacySetup: false,
  shouldExitApp: false,
};

export const usePrivacyConsentStore = create<PrivacyConsentState & PrivacyConsentActions>()(
  persist(
    (set, get) => ({
      ...initialState,

      // 基本同意操作
      acceptPrivacyPolicy: () => {
        const now = new Date().toISOString();
        set({
          hasAcceptedPrivacyPolicy: true,
          privacyPolicyAcceptedAt: now,
          privacyPolicyRevokedAt: undefined,
          privacyPolicyVersion: PRIVACY_POLICY_VERSION,
        });
        logService.debug(' 用户已同意隐私政策', 'privacyConsentStore');
      },

      acceptUserAgreement: () => {
        const now = new Date().toISOString();
        set({
          hasAcceptedUserAgreement: true,
          userAgreementAcceptedAt: now,
          userAgreementRevokedAt: undefined,
          userAgreementVersion: USER_AGREEMENT_VERSION,
        });
        logService.debug(' 用户已同意用户协议', 'privacyConsentStore');
      },

      acceptDataCollection: () => {
        const now = new Date().toISOString();
        set({
          hasAcceptedDataCollection: true,
          dataCollectionAcceptedAt: now,
          dataCollectionRevokedAt: undefined,
          // 默认启用基本的数据收集
          dataCollectionTypes: {
            deviceData: true,
            userBehavior: true,
            analytics: true,
            crashReporting: true,
            performanceMetrics: true,
          },
        });
        logService.debug(' 用户已同意数据收集', 'privacyConsentStore');
      },

      // 撤销操作
      revokePrivacyPolicy: () => {
        const now = new Date().toISOString();
        set({
          hasAcceptedPrivacyPolicy: false,
          privacyPolicyRevokedAt: now,
          shouldExitApp: true,
        });
        logService.debug(' 用户已撤销隐私政策同意', 'privacyConsentStore');
      },

      revokeUserAgreement: () => {
        const now = new Date().toISOString();
        set({
          hasAcceptedUserAgreement: false,
          userAgreementRevokedAt: now,
          shouldExitApp: true,
        });
        logService.debug(' 用户已撤销用户协议同意', 'privacyConsentStore');
      },

      revokeDataCollection: () => {
        const now = new Date().toISOString();
        set({
          hasAcceptedDataCollection: false,
          dataCollectionRevokedAt: now,
          dataCollectionTypes: { ...defaultDataCollectionTypes },
          shouldExitApp: true,
        });
        logService.debug(' 用户已撤销数据收集同意', 'privacyConsentStore');
      },

      // 数据收集类型控制
      updateDataCollectionTypes: (types: Partial<DataCollectionTypes>) => {
        const currentState = get();
        if (!currentState.hasAcceptedDataCollection) {
          logService.warn(' 用户未同意数据收集，无法更新数据收集类型', 'privacyConsentStore');
          return;
        }
        
        set((state) => ({
          dataCollectionTypes: { ...state.dataCollectionTypes, ...types }
        }));
        logService.debug(' 数据收集类型已更新:', 'privacyConsentStore', types);
      },

      // 批量操作
      acceptAll: () => {
        const now = new Date().toISOString();
        set({
          hasAcceptedPrivacyPolicy: true,
          hasAcceptedUserAgreement: true,
          hasAcceptedDataCollection: true,
          privacyPolicyAcceptedAt: now,
          userAgreementAcceptedAt: now,
          dataCollectionAcceptedAt: now,
          privacyPolicyRevokedAt: undefined,
          userAgreementRevokedAt: undefined,
          dataCollectionRevokedAt: undefined,
          privacyPolicyVersion: PRIVACY_POLICY_VERSION,
          userAgreementVersion: USER_AGREEMENT_VERSION,
          dataCollectionTypes: {
            deviceData: true,
            userBehavior: true,
            analytics: true,
            crashReporting: true,
            performanceMetrics: true,
          },
          shouldExitApp: false,
        });
        logService.debug(' 用户已同意所有条款', 'privacyConsentStore');
      },

      revokeAll: () => {
        const now = new Date().toISOString();
        set({
          hasAcceptedPrivacyPolicy: false,
          hasAcceptedUserAgreement: false,
          hasAcceptedDataCollection: false,
          privacyPolicyRevokedAt: now,
          userAgreementRevokedAt: now,
          dataCollectionRevokedAt: now,
          dataCollectionTypes: { ...defaultDataCollectionTypes },
          shouldExitApp: true,
        });
        logService.debug(' 用户已撤销所有同意', 'privacyConsentStore');
      },

      // 状态检查
      canCollectData: () => {
        const state = get();
        return state.hasAcceptedPrivacyPolicy && 
               state.hasAcceptedUserAgreement && 
               state.hasAcceptedDataCollection;
      },

      canCollectDeviceData: () => {
        const state = get();
        return state.canCollectData() && state.dataCollectionTypes.deviceData;
      },

      canCollectUserBehavior: () => {
        const state = get();
        return state.canCollectData() && state.dataCollectionTypes.userBehavior;
      },

      canCollectAnalytics: () => {
        const state = get();
        return state.canCollectData() && state.dataCollectionTypes.analytics;
      },

      // 设置操作
      completePrivacySetup: () => {
        set({
          hasCompletedPrivacySetup: true,
          isFirstLaunch: false,
        });
        logService.debug(' 隐私设置已完成', 'privacyConsentStore');
      },

      setFirstLaunch: (isFirst: boolean) => {
        set({ isFirstLaunch: isFirst });
      },

      setShouldExitApp: (shouldExit: boolean) => {
        set({ shouldExitApp: shouldExit });
      },

      // 重置操作
      resetPrivacyConsent: () => {
        set({ ...initialState });
        logService.debug(' 隐私同意状态已重置', 'privacyConsentStore');
      },

      // 版本更新检查
      checkVersionUpdates: () => {
        const state = get();
        return state.privacyPolicyVersion !== PRIVACY_POLICY_VERSION ||
               state.userAgreementVersion !== USER_AGREEMENT_VERSION;
      },

      updateToLatestVersions: () => {
        set({
          privacyPolicyVersion: PRIVACY_POLICY_VERSION,
          userAgreementVersion: USER_AGREEMENT_VERSION,
          // 版本更新时需要重新同意
          hasAcceptedPrivacyPolicy: false,
          hasAcceptedUserAgreement: false,
          hasCompletedPrivacySetup: false,
        });
        logService.debug(' 隐私政策版本已更新，需要重新同意', 'privacyConsentStore');
      },
    }),
    {
      name: 'hout-privacy-consent-storage',
      storage: createJSONStorage(() => localStorage),
      // 持久化所有状态
      partialize: (state) => ({
        hasAcceptedPrivacyPolicy: state.hasAcceptedPrivacyPolicy,
        hasAcceptedUserAgreement: state.hasAcceptedUserAgreement,
        hasAcceptedDataCollection: state.hasAcceptedDataCollection,
        dataCollectionTypes: state.dataCollectionTypes,
        privacyPolicyAcceptedAt: state.privacyPolicyAcceptedAt,
        userAgreementAcceptedAt: state.userAgreementAcceptedAt,
        dataCollectionAcceptedAt: state.dataCollectionAcceptedAt,
        privacyPolicyRevokedAt: state.privacyPolicyRevokedAt,
        userAgreementRevokedAt: state.userAgreementRevokedAt,
        dataCollectionRevokedAt: state.dataCollectionRevokedAt,
        privacyPolicyVersion: state.privacyPolicyVersion,
        userAgreementVersion: state.userAgreementVersion,
        isFirstLaunch: state.isFirstLaunch,
        hasCompletedPrivacySetup: state.hasCompletedPrivacySetup,
      }),
    }
  )
);

// 辅助函数：检查是否需要显示隐私政策同意界面
export const shouldShowPrivacyConsent = (): boolean => {
  const state = usePrivacyConsentStore.getState();

  logService.debug(' 检查是否需要显示隐私政策同意界面:', 'privacyConsentStore', {
    isFirstLaunch: state.isFirstLaunch,
    hasCompletedPrivacySetup: state.hasCompletedPrivacySetup,
    hasAcceptedPrivacyPolicy: state.hasAcceptedPrivacyPolicy,
    hasAcceptedUserAgreement: state.hasAcceptedUserAgreement,
    hasAcceptedDataCollection: state.hasAcceptedDataCollection,
    privacyPolicyVersion: state.privacyPolicyVersion,
    userAgreementVersion: state.userAgreementVersion,
  });

  // 检查是否需要显示隐私政策界面
  const needsShow = !state.hasCompletedPrivacySetup ||
                   !state.hasAcceptedPrivacyPolicy ||
                   !state.hasAcceptedUserAgreement ||
                   state.checkVersionUpdates();

  logService.debug(' 隐私政策显示检查结果:', 'privacyConsentStore', { needsShow });
  return needsShow;
};

// 辅助函数：检查是否应该退出应用
export const shouldExitApplication = (): boolean => {
  const state = usePrivacyConsentStore.getState();
  return state.shouldExitApp;
};
