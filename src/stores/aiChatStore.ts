import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { useAppStore } from "./appStore";
import { logService } from '../services/logService';
import type { TokenUsage } from "../utils/tokenUsage";


export interface Message {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  /** 推理模型输出的思考过程（可折叠展示） */
  reasoning?: string;
  timestamp: string;
  tool_calls?: any[];
  tool_call_id?: string;
  toolName?: string;
  toolResult?: any;
  /** 工具执行是否成功（用于区分失败与空输出） */
  toolSuccess?: boolean;
  /** 工具执行失败原因 */
  toolError?: string;
  /** 本轮 AI 响应消耗的 Tokens（服务商返回的 usage，或本地估算） */
  usage?: TokenUsage;
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  createdAt: string;
  updatedAt: string;
}

export interface AIPreset {
  id: string;
  name: string;
  provider: "openai" | "anthropic" | "google" | "local" | "zhipu" | "deepseek" | "groq" | "qwen" | "siliconflow" | "nvidia";
  model: string;
  apiKey: string;
  endpoint: string;
  temperature: number;
}

interface AIChatState {
  conversations: Conversation[];
  currentConversationId: string | null;
  isAgentMode: boolean;
  isAutoExecute: boolean;
  /** MCP 协同开关：关闭时 AI 助手（即使处于智能代理模式）也不得调用任何本地工具 */
  isMcpCollaborationEnabled: boolean;
  /** 用户点击推荐对话方案的主题偏好统计，用于生成/自动切换推荐文案 */
  recommendationStats: Record<string, number>;
  aiPresets: AIPreset[];
  activePresetId: string | null;
  
  // Actions
  createNewConversation: () => string;
  addMessage: (conversationId: string, message: Omit<Message, "id" | "timestamp">) => string;
  updateMessage: (conversationId: string, messageId: string, updates: Partial<Message>) => void;
  deleteConversation: (id: string) => void;
  setCurrentConversation: (id: string | null) => void;
  updateConversationTitle: (id: string, title: string) => void;
  clearConversationMessages: (id: string) => void;
  clearHistory: () => void;
  subscribeToStorageChanges: () => () => void;
  setAgentMode: (mode: boolean) => void;
  setAutoExecute: (auto: boolean) => void;
  setMcpCollaborationEnabled: (enabled: boolean) => void;
  recordRecommendationClick: (topic: string) => void;

  // Preset Actions
  savePreset: (preset: Omit<AIPreset, "id"> & { id?: string }) => string;
  deletePreset: (id: string) => void;
  applyPreset: (id: string) => void;
  importPresets: (presets: AIPreset[]) => void;
}

let isSyncingFromStorage = false;

export const useAIChatStore = create<AIChatState>()(
  persist(
    (set, get) => ({
      conversations: [],
      currentConversationId: null,
      isAgentMode: false,
      isAutoExecute: false,
      isMcpCollaborationEnabled: true,
      recommendationStats: {},
      aiPresets: [],
      activePresetId: null,

      setAgentMode: (mode: boolean) => set({ isAgentMode: mode }),
      setAutoExecute: (auto: boolean) => set({ isAutoExecute: auto }),
      setMcpCollaborationEnabled: (enabled: boolean) => set({ isMcpCollaborationEnabled: enabled }),
      recordRecommendationClick: (topic: string) => {
        if (!topic) return;
        set((state) => ({
          recommendationStats: {
            ...state.recommendationStats,
            [topic]: (state.recommendationStats?.[topic] || 0) + 1,
          },
        }));
      },

      createNewConversation: () => {
        const id = `conv_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        const newConv: Conversation = {
          id,
          title: "新对话",
          messages: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        
        set((state) => ({
          conversations: [newConv, ...state.conversations],
          currentConversationId: id,
        }));
        
        return id;
      },

      addMessage: (conversationId, message) => {
        const newMessage: Message = {
          ...message,
          id: `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          timestamp: new Date().toISOString(),
        };

        set((state) => {
          const conversations = state.conversations.map((conv) => {
            if (conv.id === conversationId) {
              const updatedMessages = [...conv.messages, newMessage];
              // If it's the first message from the user, try to generate a title
              let title = conv.title;
              if (conv.title === "新对话" && message.role === "user") {
                title = message.content.slice(0, 20) + (message.content.length > 20 ? "..." : "");
              }
              
              return {
                ...conv,
                messages: updatedMessages,
                title,
                updatedAt: new Date().toISOString(),
              };
            }
            return conv;
          });

          return { conversations };
        });

        return newMessage.id;
      },

      updateMessage: (conversationId, messageId, updates) => {
        set((state) => ({
          conversations: state.conversations.map((conv) => {
            if (conv.id === conversationId) {
              return {
                ...conv,
                messages: conv.messages.map((m) =>
                  m.id === messageId ? { ...m, ...updates } : m
                ),
                updatedAt: new Date().toISOString(),
              };
            }
            return conv;
          }),
        }));
      },

      deleteConversation: (id) => {
        set((state) => ({
          conversations: state.conversations.filter((c) => c.id !== id),
          currentConversationId: state.currentConversationId === id ? null : state.currentConversationId,
        }));
      },

      setCurrentConversation: (id) => set({ currentConversationId: id }),

      updateConversationTitle: (id, title) => {
        set((state) => ({
          conversations: state.conversations.map((c) => 
             c.id === id ? { ...c, title, updatedAt: new Date().toISOString() } : c
          ),
        }));
      },

      clearConversationMessages: (id) => {
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c.id === id ? { ...c, messages: [], updatedAt: new Date().toISOString() } : c
          ),
        }));
      },

      clearHistory: () => set({ conversations: [], currentConversationId: null }),

      savePreset: (presetData) => {
        const id = presetData.id || `preset_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        const newPreset: AIPreset = {
          ...presetData,
          id,
        };
        set((state) => {
          const exists = state.aiPresets.some(p => p.id === id);
          const aiPresets = exists
            ? state.aiPresets.map(p => p.id === id ? newPreset : p)
            : [...state.aiPresets, newPreset];
          
          // 如果当前保存的方案正好是正在使用的方案，则直接应用它（更新 appStore）
          if (state.activePresetId === id) {
            setTimeout(() => get().applyPreset(id), 0);
          }

          return { aiPresets };
        });
        return id;
      },

      deletePreset: (id) => {
        set((state) => ({
          aiPresets: state.aiPresets.filter(p => p.id !== id),
          activePresetId: state.activePresetId === id ? null : state.activePresetId
        }));
      },

      applyPreset: (id) => {
        if (!id) {
          set({ activePresetId: null });
          return;
        }
        const state = get();
        const preset = state.aiPresets.find(p => p.id === id);
        if (preset) {
          set({ activePresetId: id });
          
          // 同步到 useAppStore
          const appStore = useAppStore.getState();
          appStore.updateConfig({
            ai: {
              ...appStore.config.ai,
              provider: preset.provider,
              model: preset.model,
              apiKey: preset.apiKey,
              endpoint: preset.endpoint,
              temperature: preset.temperature,
            }
          });
          appStore.saveToDisk().catch(err => logService.error("保存方案配置至磁盘失败:", 'aiChatStore', err));
        }
      },

      importPresets: (presets) => {
        set((state) => {
          const merged = [...state.aiPresets];
          presets.forEach(p => {
            const idx = merged.findIndex(item => item.id === p.id);
            if (idx > -1) {
              merged[idx] = p;
            } else {
              merged.push(p);
            }
          });
          return { aiPresets: merged };
        });
      },

      subscribeToStorageChanges: () => {
        const handleStorageChange = (event: StorageEvent) => {
          if (event.key === "admt-ai-chat-storage" && event.newValue) {
            try {
              const newState = JSON.parse(event.newValue);
              const currentState = get();
              const updates: Partial<AIChatState> = {};
              
              if (JSON.stringify(newState.state.conversations) !== JSON.stringify(currentState.conversations)) {
                updates.conversations = newState.state.conversations;
              }
              if (newState.state.currentConversationId !== currentState.currentConversationId) {
                updates.currentConversationId = newState.state.currentConversationId;
              }
              if (newState.state.isAgentMode !== currentState.isAgentMode) {
                updates.isAgentMode = newState.state.isAgentMode;
              }
              if (newState.state.isAutoExecute !== currentState.isAutoExecute) {
                updates.isAutoExecute = newState.state.isAutoExecute;
              }
              if (newState.state.isMcpCollaborationEnabled !== currentState.isMcpCollaborationEnabled) {
                updates.isMcpCollaborationEnabled = newState.state.isMcpCollaborationEnabled;
              }
              if (JSON.stringify(newState.state.recommendationStats ?? {}) !== JSON.stringify(currentState.recommendationStats ?? {})) {
                updates.recommendationStats = newState.state.recommendationStats ?? {};
              }
              if (JSON.stringify(newState.state.aiPresets) !== JSON.stringify(currentState.aiPresets)) {
                updates.aiPresets = newState.state.aiPresets;
              }
              if (newState.state.activePresetId !== currentState.activePresetId) {
                updates.activePresetId = newState.state.activePresetId;
              }

              if (Object.keys(updates).length > 0) {
                isSyncingFromStorage = true;
                set(updates);
                setTimeout(() => {
                  isSyncingFromStorage = false;
                }, 50);
                // eslint-disable-next-line no-console
                logService.debug('AI对话记录和配置方案已从其他页面同步', 'aiChatStore');
              }
            } catch (error) {
              // eslint-disable-next-line no-console
              logService.error('解析AI存储数据失败:', 'aiChatStore', error);
            }
          }
        };
        window.addEventListener('storage', handleStorageChange);
        return () => window.removeEventListener('storage', handleStorageChange);
      }
    }),
    {
      name: "admt-ai-chat-storage",
      // v1：旧版本可能持久化了未经免责协议确认的 isAutoExecute=true，统一重置为默认关闭（需用户确认）
      version: 1,
      migrate: (persistedState: any, version: number) => {
        if (!persistedState) return persistedState;
        if (version < 1) {
          return { ...persistedState, isAutoExecute: false };
        }
        return persistedState;
      },
      storage: createJSONStorage(() => ({
        getItem: (name) => localStorage.getItem(name),
        setItem: (name, value) => {
          if (isSyncingFromStorage) {
            return;
          }
          localStorage.setItem(name, value);
        },
        removeItem: (name) => localStorage.removeItem(name),
      })),
    }
  )
);
