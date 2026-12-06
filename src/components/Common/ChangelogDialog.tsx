import React from 'react';
import {
  Dialog,
  DialogSurface,
  DialogTitle,
  DialogBody,
  DialogContent,
  DialogActions,
  Button,
  Text,
  Badge,
  makeStyles,
} from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import {
  getAllChangelogs,
  getChangelogByVersion,
  type ChangelogEntry,
} from '../../services/changelogService';

const useStyles = makeStyles({
  surface: {
    width: '720px',
    maxWidth: '92vw',
    maxHeight: '82vh',
    borderRadius: 'var(--admt-radius-card)',
    border: '1px solid var(--colorNeutralStroke2)',
    boxShadow: '0 20px 48px -8px rgba(0, 0, 0, 0.24)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    boxSizing: 'border-box',
  },
  body: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    overflow: 'hidden',
  },
  content: {
    flex: 1,
    minHeight: 0,
    overflowY: 'auto',
    paddingRight: '6px',
    '&::-webkit-scrollbar': {
      width: '5px',
    },
    '&::-webkit-scrollbar-thumb': {
      backgroundColor: 'var(--colorNeutralStroke1)',
      borderRadius: 'var(--admt-radius-control)',
    },
  },
  entry: {
    padding: '14px 0',
    borderBottom: '1px solid var(--colorNeutralStroke2)',
  },
  entryHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    marginBottom: '10px',
    flexWrap: 'wrap',
  },
  versionBadge: {
    borderRadius: 'var(--admt-radius-pill)',
    fontWeight: 600,
  },
  section: {
    marginTop: '10px',
  },
  sectionTitle: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    fontSize: '13px',
    fontWeight: 600,
    marginBottom: '5px',
  },
  dot: {
    width: '6px',
    height: '6px',
    borderRadius: '50%',
    flexShrink: 0,
  },
  item: {
    display: 'flex',
    gap: '8px',
    fontSize: '13px',
    lineHeight: '1.6',
    color: 'var(--colorNeutralForeground2)',
    marginBottom: '3px',
  },
  bullet: {
    color: 'var(--colorNeutralForeground4)',
    flexShrink: 0,
    lineHeight: '1.6',
  },
  inlineCode: {
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    fontSize: '0.92em',
    backgroundColor: 'var(--colorNeutralBackground3)',
    borderRadius: 'var(--admt-radius-control)',
    padding: '0 4px',
  },
  empty: {
    padding: '24px 0',
    textAlign: 'center',
  },
});

function sectionColor(title: string): string {
  if (title.includes('新增') || /added/i.test(title)) {
    return 'var(--colorStatusSuccessForeground1)';
  }
  if (title.includes('修复') || /fix/i.test(title)) {
    return 'var(--colorStatusWarningForeground1)';
  }
  return 'var(--colorBrandForeground1)';
}

function renderInline(text: string, styles: ReturnType<typeof useStyles>) {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, index) =>
    part.startsWith('`') && part.endsWith('`') && part.length > 2 ? (
      <code key={index} className={styles.inlineCode}>{part.slice(1, -1)}</code>
    ) : (
      <React.Fragment key={index}>{part}</React.Fragment>
    ),
  );
}

interface ChangelogSectionsProps {
  entry: ChangelogEntry;
  compact?: boolean;
}

/** 按「新增 / 优化 / 修复」分组渲染，供关于页弹窗与更新弹窗复用 */
export const ChangelogSections: React.FC<ChangelogSectionsProps> = ({ entry, compact = false }) => {
  const styles = useStyles();
  return (
    <div>
      {entry.sections.map((section) => (
        <div key={section.title} className={styles.section}>
          <div className={styles.sectionTitle} style={{ color: sectionColor(section.title) }}>
            <span className={styles.dot} style={{ backgroundColor: sectionColor(section.title) }} />
            {section.title}
          </div>
          {section.items.map((item, index) => (
            <div
              key={index}
              className={styles.item}
              style={compact ? { fontSize: '12px', marginBottom: '2px' } : undefined}
            >
              <span className={styles.bullet}>•</span>
              <span>{renderInline(item, styles)}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};

interface ChangelogDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 指定版本号时只展示该版本，否则展示全部历史 */
  version?: string;
}

const ChangelogDialog: React.FC<ChangelogDialogProps> = ({ open, onOpenChange, version }) => {
  const styles = useStyles();
  const { t } = useTranslation();

  const entries = React.useMemo(() => {
    if (!version) return getAllChangelogs();
    const entry = getChangelogByVersion(version);
    return entry ? [entry] : [];
  }, [version]);

  return (
    <Dialog open={open} onOpenChange={(_, data) => onOpenChange(data.open)}>
      <DialogSurface className={styles.surface}>
        <DialogBody className={styles.body}>
          <DialogTitle>
            {version
              ? `${t('settings.changelog', '更新日志')} v${version}`
              : t('settings.changelog', '更新日志')}
          </DialogTitle>
          <DialogContent className={styles.content}>
            {entries.length === 0 ? (
              <div className={styles.empty}>
                <Text size={200} style={{ color: 'var(--colorNeutralForeground3)' }}>
                  {t('settings.changelog_empty', '暂无该版本的更新日志')}
                </Text>
              </div>
            ) : (
              entries.map((entry) => (
                <div key={entry.version} className={styles.entry}>
                  <div className={styles.entryHeader}>
                    <Text weight="semibold" size={400}>玩机管家</Text>
                    <Badge className={styles.versionBadge} appearance="tint" color="brand">
                      v{entry.version}
                    </Badge>
                  </div>
                  <ChangelogSections entry={entry} />
                </div>
              ))
            )}
          </DialogContent>
          <DialogActions>
            <Button appearance="primary" onClick={() => onOpenChange(false)}>
              {t('settings.close', '关闭')}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
};

export default ChangelogDialog;
