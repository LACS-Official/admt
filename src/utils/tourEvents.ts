/** 新手引导与主页之间的事件通道：由引导请求切换主页页签 */
export const HOME_TAB_EVENT = "admt-home-tab";

export type HomeTabId = "connect" | "info" | "monitor" | "actions";

export const requestHomeTab = (tab: HomeTabId) => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<HomeTabId>(HOME_TAB_EVENT, { detail: tab }));
};
