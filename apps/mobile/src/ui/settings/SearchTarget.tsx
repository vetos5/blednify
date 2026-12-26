import { useLocalSearchParams } from 'expo-router';
import { createContext, isValidElement, useContext, useEffect, useRef, useState, type ComponentProps, type ComponentRef, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { ListRow } from '@/ui/components/ListRow';
import { makeStyles, radius } from '@/ui/theme';
import type { SettingId } from './registry-pure';

const TargetContext = createContext<{ id?: string; reveal: (row: ComponentRef<typeof View>) => void } | null>(null);

export function SettingsTargetScroll({ children, contentContainerStyle, ...props }: ComponentProps<typeof ScrollView>) {
  const { setting, visit } = useLocalSearchParams<{ setting?: string; visit?: string }>();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const content = useRef<ComponentRef<typeof View>>(null);
  return (
    <TargetContext.Provider key={visit} value={{
      id: setting,
      reveal: (row) => {
        if (!content.current) return;
        row.measureLayout(content.current, (_, y) => scroll.current?.scrollTo({ y: Math.max(0, y - 12), animated: false }), () => {});
      },
    }}>
      <ScrollView {...props} ref={scroll}>
        <View collapsable={false} ref={content} style={contentContainerStyle}>
          {children}
        </View>
      </ScrollView>
    </TargetContext.Provider>
  );
}

// The content view is also the common measurement origin, including for rows nested in cards.
export function SearchTarget({ id, children }: { id: SettingId | undefined; children: ReactNode }) {
  const target = useContext(TargetContext);
  const row = useRef<ComponentRef<typeof View>>(null);
  const [highlight, setHighlight] = useState(true);
  const styles = useStyles();
  const selected = !!id && target?.id === id;
  useEffect(() => {
    if (!selected) return;
    const timer = setTimeout(() => setHighlight(false), 3500);
    return () => clearTimeout(timer);
  }, [selected]);
  if (!selected) return children;
  return (
    <View
      ref={row}
      collapsable={false}
      // Only while marked: a later layout change must not pull the page back.
      onLayout={() => { if (highlight && row.current) target?.reveal(row.current); }}
      // A list row fills its card, which would clip a mark drawn outside it.
      style={highlight && [styles.highlight, isValidElement(children) && children.type === ListRow && styles.inside]}
      testID="settings-search-highlight"
    >
      {children}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  highlight: { borderRadius: radius.sm, outlineColor: colors.accent, outlineWidth: 2, outlineOffset: 4, outlineStyle: 'solid' },
  inside: { outlineOffset: -4, borderRadius: radius.md },
}));
