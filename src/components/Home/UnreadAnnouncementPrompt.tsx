/**
 * 首页未读公告提示
 * 进入首页时检测未读公告（本地 localStorage 已读状态），有未读则自动弹出公告弹窗；
 * 弹窗与标题栏公告入口共用 AnnouncementDialog，已读状态两端一致可见。
 * 公告数据复用 announcementService 现有接口，不新增 API。
 */

import React, { useState, useEffect } from 'react';
import { announcementService } from '../../services/announcementService';
import { logService } from '../../services/logService';
import { Announcement } from '../../types/app';
import AnnouncementDialog from '../Bar/AnnouncementDialog';

/** 本次应用运行期间仅自动弹出一次 */
let hasPromptedInSession = false;

/** 进入首页后延迟检测，避免抢占启动阶段的首屏渲染 */
const AUTO_CHECK_DELAY_MS = 1500;

const UnreadAnnouncementPrompt: React.FC = () => {
  const [unread, setUnread] = useState<Announcement[]>([]);
  const [isListOpen, setIsListOpen] = useState(false);

  // 进入首页后检测未读公告，有未读则自动弹出（本次运行仅一次）
  useEffect(() => {
    if (hasPromptedInSession) return;

    const timer = window.setTimeout(async () => {
      try {
        const unreadList = await announcementService.getUnreadAnnouncements();

        if (unreadList.length === 0) {
          logService.logDebug('无未读公告，跳过弹出', 'Home/Announcement');
          return;
        }

        hasPromptedInSession = true;
        setUnread(unreadList);
        setIsListOpen(true);
        logService.logInfo(
          `检测到 ${unreadList.length} 条未读公告，已弹出阅读提示`,
          'Home/Announcement'
        );
      } catch (error) {
        logService.logError(
          '未读公告检查失败',
          'Home/Announcement',
          error instanceof Error ? error.message : String(error)
        );
      }
    }, AUTO_CHECK_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, []);

  // 无未读公告时不渲染任何内容
  if (unread.length === 0) {
    return null;
  }

  return (
    <AnnouncementDialog
      announcements={unread}
      isListOpen={isListOpen}
      onListOpenChange={setIsListOpen}
    />
  );
};

export default UnreadAnnouncementPrompt;
