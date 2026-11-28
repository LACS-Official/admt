/**
 * 公告弹窗组件（列表 + 详情）
 * 标题栏公告入口（AnnouncementBar）与首页未读公告提示（UnreadAnnouncementPrompt）共用同一弹窗实现；
 * 列表中展示本地已读状态（未读圆点标记），查看详情即标记已读。
 */

import React, { useState, useEffect } from 'react';
import {
  makeStyles,
  Text,
  Button,
  Dialog,
  DialogSurface,
  DialogTitle,
  DialogContent,
  DialogActions,
  DialogBody,
  Card,
  Badge,
  Spinner,
  MessageBar,
} from '@fluentui/react-components';
import {
  Megaphone24Regular,
  Info24Regular,
  Shield24Regular,
  Wrench24Regular,
  Warning24Filled,
} from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { announcementService } from '../../services/announcementService';
import { Announcement } from '../../types/app';

const useStyles = makeStyles({
  dialogSurface: {
    minWidth: 'min(600px, 92vw)',
    maxWidth: '92vw',
    maxHeight: '80vh',
    display: 'flex',
    flexDirection: 'column',
  },
  dialogSubtitle: {
    display: 'block',
    fontSize: '12px',
    fontWeight: 'normal',
    color: 'var(--colorNeutralForeground3)',
    marginTop: '2px',
  },
  announcementList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    padding: '4px',
  },
  announcementCard: {
    padding: '16px',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
    ':hover': {
      backgroundColor: 'var(--colorNeutralBackground2)',
    },
    border: '1px solid var(--colorNeutralStroke2)',
    borderRadius: 'var(--admt-radius-control)',
  },
  announcementHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginBottom: '8px',
  },
  unreadDot: {
    width: '8px',
    height: '8px',
    borderRadius: 'var(--admt-radius-pill)',
    backgroundColor: 'var(--colorBrandForeground1)',
    flexShrink: 0,
  },
  readTitle: {
    color: 'var(--colorNeutralForeground3)',
  },
  announcementTitle: {
    fontWeight: '600',
    fontSize: '14px',
    flex: 1,
  },
  announcementContent: {
    fontSize: '13px',
    color: 'var(--colorNeutralForeground2)',
    marginBottom: '12px',
    lineHeight: '1.4',
  },
  announcementMeta: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    justifyContent: 'space-between',
  },
  metaLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  metaRight: {
    fontSize: '12px',
    color: 'var(--colorNeutralForeground3)',
  },
  loadingContainer: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '40px',
  },
  emptyState: {
    textAlign: 'center',
    padding: '40px',
    color: 'var(--colorNeutralForeground3)',
  },
  detailContent: {
    lineHeight: '1.6',
    fontSize: '14px',
  },
  detailMeta: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    flexWrap: 'wrap',
    marginTop: '16px',
    padding: '12px',
    backgroundColor: 'var(--colorNeutralBackground2)',
    borderRadius: 'var(--admt-radius-control)',
  },
});

export interface AnnouncementDialogProps {
  /** 展示的公告列表 */
  announcements: Announcement[];
  isLoading?: boolean;
  error?: string | null;
  /** 列表弹窗是否打开（受控） */
  isListOpen: boolean;
  /** 列表弹窗开合回调：返回列表时传 true，关闭/全部标为已读时传 false */
  onListOpenChange: (open: boolean) => void;
}

const AnnouncementDialog: React.FC<AnnouncementDialogProps> = ({
  announcements,
  isLoading = false,
  error = null,
  isListOpen,
  onListOpenChange,
}) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const [selected, setSelected] = useState<Announcement | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [readIds, setReadIds] = useState<number[]>([]);

  // 每次打开列表时同步本地已读状态
  useEffect(() => {
    if (isListOpen) {
      setReadIds(announcementService.getReadAnnouncementIds());
    }
  }, [isListOpen]);

  const isRead = (id: number) => readIds.includes(id);

  const handleCardClick = (announcement: Announcement) => {
    // 查看详情即标记已读（本地持久化）
    announcementService.markAnnouncementsAsRead([announcement.id]);
    setReadIds((prev) => (prev.includes(announcement.id) ? prev : [...prev, announcement.id]));
    setSelected(announcement);
    onListOpenChange(false);
    setIsDetailOpen(true);
  };

  const handleMarkAllRead = () => {
    announcementService.markAnnouncementsAsRead(announcements.map((a) => a.id));
    onListOpenChange(false);
  };

  const getAnnouncementIcon = (type: string, priority: string) => {
    if (priority === 'urgent') {
      return <Warning24Filled style={{ color: 'var(--colorPaletteRedForeground1)' }} />;
    }

    switch (type) {
      case 'update':
        return <Info24Regular style={{ color: 'var(--colorBrandForeground1)' }} />;
      case 'security':
        return <Shield24Regular style={{ color: 'var(--colorPaletteRedForeground1)' }} />;
      case 'maintenance':
        return <Wrench24Regular style={{ color: 'var(--colorPaletteOrangeForeground1)' }} />;
      default:
        return <Megaphone24Regular style={{ color: 'var(--colorBrandForeground1)' }} />;
    }
  };

  const getPriorityBadgeColor = (priority: string) => {
    switch (priority) {
      case 'urgent':
        return 'danger';
      case 'high':
        return 'severe';
      case 'normal':
        return 'informative';
      case 'low':
        return 'subtle';
      default:
        return 'informative';
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const unreadCount = announcements.filter((a) => !isRead(a.id)).length;

  return (
    <>
      {/* 公告列表弹窗 */}
      <Dialog open={isListOpen} onOpenChange={(_, data) => onListOpenChange(data.open)}>
        <DialogSurface className={styles.dialogSurface}>
          <DialogBody style={{ overflow: 'hidden' }}>
            <DialogTitle>
              {t('announcement.unread_dialog_title', '系统公告')}
              <Text className={styles.dialogSubtitle}>
                {unreadCount > 0
                  ? t('announcement.unread_dialog_subtitle', {
                      count: unreadCount,
                      defaultValue: '您有 {{count}} 条未读公告，点击卡片查看详情',
                    })
                  : t('announcement.all_read_subtitle', '公告均已读')}
              </Text>
            </DialogTitle>
            <DialogContent style={{ overflowY: 'auto' }}>
              {isLoading ? (
                <div className={styles.loadingContainer}>
                  <Spinner size="medium" />
                  <Text style={{ marginLeft: '12px' }}>
                    {t('announcement.loading', '加载中...')}
                  </Text>
                </div>
              ) : error ? (
                <MessageBar intent="error">{error}</MessageBar>
              ) : announcements.length === 0 ? (
                <div className={styles.emptyState}>
                  <Megaphone24Regular style={{ fontSize: '48px', marginBottom: '16px' }} />
                  <Text>{t('announcement.empty', '暂无公告')}</Text>
                </div>
              ) : (
                <div className={styles.announcementList}>
                  {announcements.map((announcement) => {
                    const formatted = announcementService.formatAnnouncement(announcement);
                    const read = isRead(announcement.id);

                    return (
                      <Card
                        key={announcement.id}
                        className={styles.announcementCard}
                        onClick={() => handleCardClick(announcement)}
                      >
                        <div className={styles.announcementHeader}>
                          {!read && <span className={styles.unreadDot} />}
                          {getAnnouncementIcon(announcement.type, announcement.priority)}
                          <Text
                            className={`${styles.announcementTitle} ${read ? styles.readTitle : ''}`}
                          >
                            {formatted.title}
                          </Text>
                        </div>

                        <Text className={styles.announcementContent}>
                          {formatted.content.length > 150
                            ? `${formatted.content.substring(0, 150)}...`
                            : formatted.content}
                        </Text>

                        <div className={styles.announcementMeta}>
                          <div className={styles.metaLeft}>
                            <Badge
                              appearance="filled"
                              color={getPriorityBadgeColor(announcement.priority)}
                              size="small"
                            >
                              {announcementService.getPriorityText(announcement.priority)}
                            </Badge>
                            <Text size={200}>
                              {announcementService.getTypeText(announcement.type)}
                            </Text>
                          </div>
                          <Text className={styles.metaRight}>
                            {formatDate(announcement.publishedAt)}
                          </Text>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </DialogContent>
            <DialogActions>
              <Button
                appearance="primary"
                onClick={handleMarkAllRead}
                disabled={unreadCount === 0}
              >
                {t('announcement.mark_all_read', '全部标为已读')}
              </Button>
              <Button appearance="secondary" onClick={() => onListOpenChange(false)}>
                {t('announcement.close', '关闭')}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* 公告详情弹窗 */}
      {selected && (
        <Dialog
          open={isDetailOpen}
          onOpenChange={(_, data) => {
            if (!data.open) {
              setIsDetailOpen(false);
            }
          }}
        >
          <DialogSurface className={styles.dialogSurface}>
            <DialogBody style={{ overflow: 'hidden' }}>
              <DialogTitle>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {getAnnouncementIcon(selected.type, selected.priority)}
                  {announcementService.formatAnnouncement(selected).title}
                </div>
              </DialogTitle>
              <DialogContent style={{ overflowY: 'auto' }}>
                <div className={styles.detailContent}>
                  {announcementService.formatAnnouncement(selected).content}
                </div>

                <div className={styles.detailMeta}>
                  <Badge
                    appearance="filled"
                    color={getPriorityBadgeColor(selected.priority)}
                    size="medium"
                  >
                    {announcementService.getPriorityText(selected.priority)}
                  </Badge>
                  <Text size={200}>
                    {t('announcement.type_label', '类型')}
                    {': '}
                    {announcementService.getTypeText(selected.type)}
                  </Text>
                  <Text size={200}>
                    {t('announcement.published_at', '发布时间')}
                    {': '}
                    {formatDate(selected.publishedAt)}
                  </Text>
                  {selected.expiresAt && (
                    <Text size={200}>
                      {t('announcement.expires_at', '过期时间')}
                      {': '}
                      {formatDate(selected.expiresAt)}
                    </Text>
                  )}
                </div>
              </DialogContent>
              <DialogActions>
                <Button
                  appearance="primary"
                  onClick={() => {
                    setIsDetailOpen(false);
                    onListOpenChange(true);
                  }}
                >
                  {t('announcement.back_to_list', '返回列表')}
                </Button>
                <Button
                  appearance="secondary"
                  onClick={() => setIsDetailOpen(false)}
                >
                  {t('announcement.close', '关闭')}
                </Button>
              </DialogActions>
            </DialogBody>
          </DialogSurface>
        </Dialog>
      )}
    </>
  );
};

export default AnnouncementDialog;
