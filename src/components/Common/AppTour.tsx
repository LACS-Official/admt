import React, { useEffect } from 'react';
import { driver, DriveStep, Driver } from "driver.js";
import "driver.js/dist/driver.css";
import { useTranslation } from "react-i18next";
import { useThemeStore } from "../../stores/themeStore";
import { useAppStore } from "../../stores/appStore";
import { useDeviceStore } from "../../stores/deviceStore";
import { requestHomeTab, type HomeTabId } from "../../utils/tourEvents";
import type { AppView } from "../../types/app";

interface AppTourProps {
    runTour?: boolean;
    mode?: 'concise' | 'detailed';
    onTourEnd?: () => void;
}

/** 引导步骤扩展信息：进入步骤前先切换到目标视图/主页页签，保证目标元素已渲染 */
interface TourStep extends DriveStep {
    view?: AppView;
    homeTab?: HomeTabId;
}

const waitForElement = (selector: string, timeout = 600): Promise<boolean> =>
    new Promise((resolve) => {
        const startedAt = Date.now();
        const check = () => {
            if (document.querySelector(selector)) {
                resolve(true);
                return;
            }
            if (Date.now() - startedAt >= timeout) {
                resolve(false);
                return;
            }
            requestAnimationFrame(check);
        };
        check();
    });

const nextFrame = (): Promise<void> =>
    new Promise((resolve) => requestAnimationFrame(() => resolve()));

const AppTour: React.FC<AppTourProps> = ({ runTour, mode = 'detailed', onTourEnd }) => {
    const { t } = useTranslation();
    const { isDarkMode } = useThemeStore();

    useEffect(() => {
        let startTimer: ReturnType<typeof setTimeout> | null = null;
        let driverObj: ReturnType<typeof driver> | null = null;
        let cleanedUp = false;

        const startDriver = () => {
            const hasHomeDevice = Boolean(
                useDeviceStore.getState().selectedDevice ||
                useAppStore.getState().config.demoModeEnabled
            );

            const allSteps: TourStep[] = [
                {
                    element: '#tour-device-info',
                    popover: {
                        title: t('tour.device_info_title', '设备信息与切换'),
                        description: t('tour.device_info_desc', '侧栏顶部卡片显示当前连接设备的模式与连接方式，点击卡片可快速切换到其他设备。'),
                        side: "right",
                        align: 'start'
                    }
                },
                {
                    element: '#tour-sidebar-collapse',
                    popover: {
                        title: t('tour.sidebar_collapse_title', '侧栏折叠'),
                        description: t('tour.sidebar_collapse_desc', '点击可折叠或展开侧栏，为内容区腾出更多空间；在 设置 → 显示设置 → 侧栏布局 中可设置默认折叠与侧栏宽度。'),
                        side: "right",
                        align: 'start'
                    }
                },
                {
                    element: '#tour-tab-home',
                    popover: {
                        title: t('tour.tab_home_title', '主页'),
                        description: t('tour.tab_home_desc', '常用的设备状态与快捷操作入口，分为连接设备、设备概览、实时监控、重启与辅助四个页签。'),
                        side: "right",
                        align: 'start'
                    },
                    onHighlightStarted: () => {
                        useAppStore.getState().setCurrentView('home');
                    }
                },
                {
                    element: '#tour-home-tabs',
                    view: 'home',
                    popover: {
                        title: t('tour.home_tabs_title', '主页页签'),
                        description: t('tour.home_tabs_desc', '通过顶部页签在「连接设备」「设备概览」「实时监控」「重启与辅助」之间快速切换。'),
                        side: "bottom",
                        align: 'start'
                    }
                },
                ...(hasHomeDevice ? ([
                    {
                        element: '#tour-home-overview',
                        homeTab: 'info',
                        popover: {
                            title: t('tour.home_overview_title', '设备概览'),
                            description: t('tour.home_overview_desc', '在「设备概览」页直观查看机型代号、系统版本、CPU 架构以及内存和存储占用情况。'),
                            side: "bottom",
                            align: 'start'
                        }
                    },
                    {
                        element: '#tour-home-monitor',
                        homeTab: 'monitor',
                        popover: {
                            title: t('tour.home_monitor_title', '实时监控'),
                            description: t('tour.home_monitor_desc', '在「实时监控」页查看 CPU、内存、温度、电量等实时曲线，支持暂停、导出与清空数据。'),
                            side: "bottom",
                            align: 'start'
                        }
                    },
                    {
                        element: '#tour-home-reboot',
                        homeTab: 'actions',
                        popover: {
                            title: t('tour.home_reboot_title', '重启与辅助'),
                            description: t('tour.home_reboot_desc', '在「重启与辅助」页一键重启到系统、Recovery 或 Fastboot，并使用重启 ADB、安装驱动等快捷工具。'),
                            side: "top",
                            align: 'start'
                        }
                    },
                ] as TourStep[]) : []),
                {
                    element: '#tour-tab-adb-zone',
                    popover: {
                        title: t('tour.tab_adb_title', '系统专区 & ADB 工具'),
                        description: t('tour.tab_adb_desc', '系统工具入口，覆盖设备控制、屏幕投屏、应用安装、应用管理与文件管理。'),
                        side: "right",
                        align: 'start'
                    },
                    onHighlightStarted: () => {
                        useAppStore.getState().setCurrentView('adb-zone');
                    }
                },
                {
                    element: '#tour-adb-tabs',
                    view: 'adb-zone',
                    popover: {
                        title: t('tour.adb_tabs_title', 'ADB 工具面板'),
                        description: t('tour.adb_tabs_desc', '设备控制、屏幕投屏、应用安装、应用管理、文件管理五个页签。'),
                        side: "bottom",
                        align: 'start'
                    }
                },
                {
                    element: '#tour-tab-flash-zone',
                    popover: {
                        title: t('tour.tab_flash_title', '刷机专区'),
                        description: t('tour.tab_flash_desc', '集中提供分区管理、镜像/线刷包刷写、解锁工具、深度刷机与救砖向导。'),
                        side: "right",
                        align: 'start'
                    },
                    onHighlightStarted: () => {
                        useAppStore.getState().setCurrentView('flash-zone');
                    }
                },
                {
                    element: '#tour-flash-tabs',
                    view: 'flash-zone',
                    popover: {
                        title: t('tour.flash_tabs_title', '刷机工具面板'),
                        description: t('tour.flash_tabs_desc', '包含分区管理、刷写工具（镜像/线刷包）、解锁工具（含小米解锁）、深度刷机与救砖向导。'),
                        side: "bottom",
                        align: 'start'
                    }
                },
                {
                    element: '#tour-tab-root',
                    popover: {
                        title: t('tour.tab_root_title', 'Root 专区'),
                        description: t('tour.tab_root_desc', '为已获取 Root 权限的设备提供一键 Root、镜像修补、模块管理与授权管理。'),
                        side: "right",
                        align: 'start'
                    },
                    onHighlightStarted: () => {
                        useAppStore.getState().setCurrentView('root');
                    }
                },
                {
                    element: '#tour-root-tabs',
                    view: 'root',
                    popover: {
                        title: t('tour.root_tabs_title', 'Root 功能面板'),
                        description: t('tour.root_tabs_desc', '一键 Root、镜像修补、模块管理、高级设置与授权管理五个页签。'),
                        side: "bottom",
                        align: 'start'
                    }
                },
                {
                    element: '#tour-tab-online-resources',
                    popover: {
                        title: t('tour.tab_online_title', '在线资源'),
                        description: t('tour.tab_online_desc', '获取官方 ROM、玩机工具、Skills 技能库与 MCP 服务等在线资源。'),
                        side: "right",
                        align: 'start'
                    },
                    onHighlightStarted: () => {
                        useAppStore.getState().setCurrentView('online-resources');
                    }
                },
                {
                    element: '#tour-online-tabs',
                    view: 'online-resources',
                    popover: {
                        title: t('tour.online_tabs_title', '资源中心'),
                        description: t('tour.online_tabs_desc', '软件商店、ROM 中心、Skills 技能库、MCP 服务与工具四个页签；ROM 支持在线流式提取，可查看分阶段进度并强制退出。'),
                        side: "bottom",
                        align: 'start'
                    }
                },
                {
                    element: '#tour-companion-button',
                    popover: {
                        title: t('tour.companion_button_title', '设备互联中心'),
                        description: t('tour.companion_button_desc', '以独立悬浮窗打开，用于电脑与手机之间的剪贴板同步、文件快传等互联操作。'),
                        side: "right",
                        align: "start"
                    }
                },
                {
                    element: '#tour-ai-button',
                    popover: {
                        title: t('tour.ai_button_title', 'AI 智能助手'),
                        description: t('tour.ai_button_desc', '以独立窗口打开，支持问答、日志分析、命令执行与 MCP 协同，可切换智能代理模式与自动执行策略。'),
                        side: "right",
                        align: "start"
                    }
                },
                {
                    element: '#tour-command-line',
                    popover: {
                        title: t('tour.command_line_title', '快捷命令行'),
                        description: t('tour.command_line_desc', '以独立窗口打开终端，支持直接执行 ADB 命令和快捷脚本，可同时开启多个窗口。'),
                        side: "right",
                        align: 'start'
                    }
                },
                {
                    element: '#tour-logs',
                    popover: {
                        title: t('tour.logs_title', '运行日志'),
                        description: t('tour.logs_desc', '在内容区打开日志查看器，支持运行日志与设备日志查看；右上角可设置记录级别与保留天数，并载入历史日志。'),
                        side: "right",
                        align: 'start'
                    }
                },
                {
                    element: '#tour-search-button',
                    popover: {
                        title: t('tour.search_button_title', '全局搜索'),
                        description: t('tour.search_button_desc', '通过快捷键 (Ctrl+K) 快速查找功能设置、打开页面或搜索技术文档；标题栏按钮可在 设置 → 显示设置 中开关。'),
                        side: "bottom",
                        align: 'end'
                    }
                },
                {
                    element: '#tour-theme-button',
                    popover: {
                        title: t('tour.theme_button_title', '主题切换'),
                        description: t('tour.theme_button_desc', '快速切换深色/浅色模式；更多配色、圆角、字体与窗口材质可在 设置 → 显示设置 中调整。'),
                        side: "bottom",
                        align: 'end'
                    }
                },
                {
                    element: '#tour-pin-button',
                    popover: {
                        title: t('tour.pin_button_title', '窗口置顶'),
                        description: t('tour.pin_button_desc', '将应用窗口固定在最前端，方便在操作其他软件时参考参数。'),
                        side: "bottom",
                        align: 'end'
                    }
                },
                {
                    element: '#tour-announcement-bar',
                    popover: {
                        title: t('tour.announcement_title', '系统公告'),
                        description: t('tour.announcement_desc', '获取最新的版本动态、功能说明及官方重要通知。'),
                        side: "bottom",
                        align: 'center'
                    }
                },
                {
                    element: '#tour-tab-settings',
                    popover: {
                        title: t('tour.tab_settings_title', '软件设置'),
                        description: t('tour.tab_settings_desc', '以独立窗口打开：左侧按通用、设备与互联、AI 与扩展、数据与安全、关于与帮助分组，支持搜索关键词并跳转高亮对应设置项。'),
                        side: "right",
                        align: 'start'
                    }
                },
                {
                    element: '#tour-status-bar',
                    popover: {
                        title: t('tour.status_bar_title', '状态栏'),
                        description: t('tour.status_bar_desc', '底部显示下载动态、环境检测状态与消息通知；点击右侧问号可随时选择精简或详细模式重新查看本引导。'),
                        side: "top",
                        align: 'end'
                    }
                },
                {
                    element: '#tour-main-content',
                    popover: {
                        title: t('tour.main_content_title', '准备就绪'),
                        description: t('tour.main_content_desc', '您已了解所有核心板块。现在，开始探索吧！'),
                        side: "left",
                        align: 'start'
                    },
                    onHighlightStarted: () => {
                        useAppStore.getState().setCurrentView('home');
                    }
                }
            ];

            // 过滤步骤：先按模式筛选，再剔除当前 DOM 中不存在的 target。
            // 带 view/homeTab 的步骤会在进入前动态切换视图/页签，故保留，
            // 其余元素（如关闭「设备互联中心」后的入口按钮）缺失时 driver.js 会中断，必须过滤。
            const conciseTargets = new Set<string>([
                '#tour-device-info',
                '#tour-sidebar-collapse',
                '#tour-tab-home',
                '#tour-home-tabs',
                '#tour-tab-adb-zone',
                '#tour-tab-flash-zone',
                '#tour-tab-root',
                '#tour-tab-online-resources',
                '#tour-tab-settings',
                '#tour-main-content',
            ]);
            const modeSteps = mode === 'concise'
                ? allSteps.filter(step => typeof step.element === 'string' && conciseTargets.has(step.element))
                : allSteps;

            const steps = modeSteps.filter((step) => {
                if (step.view || step.homeTab) return true;
                const target = step.element;
                if (typeof target !== 'string' || !target.startsWith('#')) return true;
                return !!document.querySelector(target);
            });

            // 进入目标步骤前先切换到对应视图/主页页签，并等待目标元素挂载
            const prepareStep = async (step?: TourStep) => {
                if (!step) return;
                const selector = typeof step.element === 'string' ? step.element : '';
                if (step.view) {
                    useAppStore.getState().setCurrentView(step.view);
                }
                if (step.homeTab) {
                    useAppStore.getState().setCurrentView('home');
                    await nextFrame();
                    requestHomeTab(step.homeTab);
                }
                if (selector && (step.view || step.homeTab)) {
                    await waitForElement(selector);
                }
            };

            let isNavigating = false;
            const navigate = (direction: 1 | -1, drv: Driver) => {
                if (isNavigating) return;
                const activeIndex = drv.getActiveIndex();
                if (activeIndex === undefined) return;
                const target = steps[activeIndex + direction] as TourStep | undefined;
                if (!target) {
                    if (direction === 1) drv.moveNext();
                    return;
                }
                isNavigating = true;
                void prepareStep(target).then(() => {
                    isNavigating = false;
                    if (cleanedUp) return;
                    if (direction === 1) drv.moveNext();
                    else drv.movePrevious();
                });
            };

            driverObj = driver({
                showProgress: true,
                animate: true,
                allowClose: true,
                doneBtnText: t('common.done', '完成'),
                nextBtnText: t('common.next', '下一步'),
                prevBtnText: t('common.prev', '上一步'),
                steps: steps,
                onNextClick: (_element, _step, { driver: drv }) => navigate(1, drv),
                onPrevClick: (_element, _step, { driver: drv }) => navigate(-1, drv),
                onDestroyed: () => {
                    // 组件卸载导致的清理销毁不算用户完成引导，不写"已看过"标记
                    if (cleanedUp) return;
                    localStorage.setItem('admt_tour_seen', 'true');
                    if (onTourEnd) onTourEnd();
                },
                popoverClass: 'driverjs-theme-custom',
            });

            driverObj.drive();
        };

        // Auto start only if not seen before and not explicitly triggered (initial load)
        if (runTour === undefined) {
             const hasSeenTour = localStorage.getItem('admt_tour_seen');
             if (!hasSeenTour) {
                 startTimer = setTimeout(() => {
                     startDriver();
                 }, 1500);
             }
        }
        // Explicit trigger
        else if (runTour) {
             startDriver();
        }

        return () => {
            cleanedUp = true;
            if (startTimer) clearTimeout(startTimer);
            try {
                driverObj?.destroy();
            } catch {
                /* 忽略销毁异常 */
            }
        };

    }, [t, isDarkMode, runTour, mode]); // Added mode dependency

    return (
        <style>
            {`
                .driver_popover_title {
                    font-family: inherit;
                    font-weight: 600;
                }
                .driver_popover_description {
                    font-family: inherit;
                    line-height: 1.5;
                }
            `}
        </style>
    );
};

export default AppTour;
