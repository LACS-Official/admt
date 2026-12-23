import React from 'react';
import { Text, Tooltip, mergeClasses } from "@fluentui/react-components";
import { Copy16Regular } from "@fluentui/react-icons";

interface DeviceInfoItemProps {
  label: string;
  value: string;
  copyLabel: string;
  onCopyValue: (value: string, label: string) => void;
  styles: any;
}

export const DeviceInfoItem: React.FC<DeviceInfoItemProps> = ({ label, value, copyLabel, onCopyValue, styles }) => (
  <div className={mergeClasses(styles.infoItem, "admt-info-item")}>
    <Text className={styles.infoLabel}>{label}</Text>
    <div
      className={styles.infoValue}
      onClick={() => onCopyValue(value, copyLabel)}
      title={`点击复制${label}`}
    >
      <Tooltip content={value} relationship="description" positioning="above" withArrow>
        <Text className={styles.infoValueText}>{value}</Text>
      </Tooltip>
      <Copy16Regular className={`admt-copy-icon ${styles.copyIcon}`} aria-hidden="true" />
    </div>
  </div>
);
