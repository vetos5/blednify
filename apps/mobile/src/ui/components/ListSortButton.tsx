import { create, useStore } from 'zustand';

import { kv } from '@/core/settings';

import { closeSheet, showSheet } from '../overlay';
import { useColors } from '../theme';
import { SheetAction, SheetHeader } from './ActionSheet';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { t } from '@/i18n';

/** Each list's chosen order, kept across launches (`list.sort.<list>`). */
const prefs = create<Record<string, string>>(() => ({}));

export function useListSort<T extends string>(list: string, options: readonly { key: T; label: string }[], fallback: T): [T, (v: T) => void] {
  const kvKey = `list.sort.${list}`;
  const stored = useStore(prefs, (s) => s[kvKey]) ?? kv.getString(kvKey);
  const value = options.some((o) => o.key === stored) ? (stored as T) : fallback;
  const set = (v: T) => {
    kv.set(kvKey, v);
    prefs.setState({ [kvKey]: v });
  };
  return [value, set];
}

/** "Sort by" button: opens a sheet (or a menu in the wide layout) with the options, the current one checked. */
export function ListSortButton<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { key: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const current = options.find((o) => o.key === value)?.label ?? '';
  return (
    <IconButton
      icon="arrow-down-up"
      label={t('Sort by: {option}', { option: t(current) })}
      variant="filled"
      onPress={() => showSheet(<SortSheet options={options} value={value} onChange={onChange} />)}
    />
  );
}

function SortSheet<T extends string>({ options, value, onChange }: { options: readonly { key: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const colors = useColors();
  return (
    <>
      <SheetHeader title={t('Sort by')} />
      {options.map((o) => (
        <SheetAction
          key={o.key}
          icon="arrow-down-up"
          iconColor={o.key === value ? colors.accentText : colors.textTertiary}
          label={t(o.label)}
          trailing={o.key === value ? <Icon name="checkmark" size={18} color={colors.accentText} /> : undefined}
          onPress={() => {
            onChange(o.key);
            closeSheet();
          }}
        />
      ))}
    </>
  );
}
