/**
 * 公告展示条组件
 * 在标题栏中显示简洁的公告内容，点击展开公告弹窗（与首页未读提示共用 AnnouncementDialog）
 */

import React, { useState, useEffect } from 'react';
import { makeStyles, Text } from '@fluentui/react-components';
import { Megaphone24Regular, ChevronRight16Regular } from '@fluentui/react-icons';
import { announcementService } from '../../services/announcementService';
import { Announcement } from '../../types/app';
import AnnouncementDialog from './AnnouncementDialog';
import { logService } from '../../services/logService';


const useStyles = makeStyles({
  announcementBar: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '4px 12px',
    backgroundColor: 'var(--colorNeutralBackground2)',
    borderRadius: 'var(--admt-radius-control)',
    border: '1px solid var(--colorNeutralStroke2)',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
    maxWidth: '400px',
    minWidth: '120px',
    // 防止干扰窗口拖拽，但允许点击交互
    position: 'relative',
    zIndex: 10,
    ':hover': {
      backgroundColor: 'var(--colorNeutralBackground3)',
    },
  },
  announcementText: {
    fontSize: '12px',
    color: 'var(--colorNeutralForeground2)',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    flex: 1,
  },
  announcementIcon: {
    fontSize: '16px',
    color: 'var(--colorBrandForeground1)',
  },
  chevronIcon: {
    fontSize: '12px',
    color: 'var(--colorNeutralForeground3)',
  },
});

interface AnnouncementBarProps {
  className?: string;
}

const AnnouncementBar: React.FC<AnnouncementBarProps> = ({ className }) => {
  const styles = useStyles();
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isListDialogOpen, setIsListDialogOpen] = useState(false);

  // 加载公告数据
  useEffect(() => {
    loadAnnouncements();
  }, []);

  const loadAnnouncements = async () => {
    try {
      setIsLoading(true);
      setError(null);

      const response = await announcementService.getAnnouncements({
        limit: 10,
        isPublished: true,
        sortBy: 'publishedAt',
        sortOrder: 'desc'
      });

      if (response.success) {
        setAnnouncements(response.data.announcements);
      } else {
        throw new Error(response.error || '获取公告失败');
      }
    } catch (err) {
      logService.error('加载公告失败:', 'AnnouncementBar', err);
      setError(err instanceof Error ? err.message : '加载公告失败');
    } finally {
      setIsLoading(false);
    }
  };

  const getLatestAnnouncementText = () => {
    if (announcements.length === 0) return '暂无公告';

    const latest = announcements[0];
    const formatted = announcementService.formatAnnouncement(latest);
    return formatted.title.length > 20
      ? `${formatted.title.substring(0, 20)}...`
      : formatted.title;
  };

  // 如果正在加载或出错，不显示公告条
  if (isLoading || error || announcements.length === 0) {
    return null;
  }

  return (
    <>
      {/* 公告展示条：点击打开公告弹窗 */}
      <div
        className={`${styles.announcementBar} ${className || ''}`}
        data-tauri-drag-region="false"
        onClick={() => setIsListDialogOpen(true)}
      >
        <Megaphone24Regular className={styles.announcementIcon} />
        <Text className={styles.announcementText}>
          {getLatestAnnouncementText()}
        </Text>
        <ChevronRight16Regular className={styles.chevronIcon} />
      </div>

      {/* 公告弹窗（列表 + 详情，与首页未读提示共用同一实现） */}
      <AnnouncementDialog
        announcements={announcements}
        isLoading={isLoading}
        error={error}
        isListOpen={isListDialogOpen}
        onListOpenChange={setIsListDialogOpen}
      />
    </>
  );
};

export default AnnouncementBar;
