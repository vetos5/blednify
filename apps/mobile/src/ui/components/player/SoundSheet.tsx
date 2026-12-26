import { useState } from 'react';
import { View } from 'react-native';

import {
  EQ_PRESETS,
  isPresetId,
  formatPitch,
  formatSpeed,
  MAX_PITCH_ST,
  MAX_SPEED,
  MIN_SPEED,
  selectEq,
  setEqOn,
  setPitch,
  setSpatial,
  setSpeed,
  SPATIAL_OPTIONS,
  SPEED_STEP,
  useSound,
  useSoundSupport,
} from '@/core';
import { RangeSlider } from '@/ui/settings/RangeSlider';
import { nav } from '@/ui/nav';
import { showSheet, type SheetAnchor } from '@/ui/overlay';
import { makeStyles, space } from '@/ui/theme';

import { SheetAction, SheetHeader, SheetScrollView } from '../ActionSheet';
import { Chip } from '../Chip';
import { Segmented } from '../Segmented';
import { Text } from '../Text';
import { t, tn } from '@/i18n';

/** The player's quick sound controls: speed, pitch, equalizer preset, spatial, and the way to the whole page. */
export function openSoundSheet(opts: { anchor?: SheetAnchor } = {}) {
  showSheet(<SoundSheet />, opts);
}

export function SoundSheet() {
  const styles = useStyles();
  const support = useSoundSupport();
  const speed = useSound((s) => s.speed);
  const pitch = useSound((s) => s.pitch);
  const eqOn = useSound((s) => s.eqOn);
  const eqId = useSound((s) => s.eqId);
  const saved = useSound((s) => s.saved);
  const spatial = useSound((s) => s.spatial);
  const [dragSpeed, setDragSpeed] = useState<number | null>(null);
  const [dragPitch, setDragPitch] = useState<number | null>(null);

  return (
    <View>
      <SheetHeader title={t('Sound')} />
      <SheetScrollView style={styles.scroll} contentContainerStyle={styles.body}>
        {support.speed ? null : (
          <View style={styles.block}>
            <View style={styles.valueHead}>
              <Text variant="bodyStrong">{t('Speed')}</Text>
              <Text variant="mono">{formatSpeed(dragSpeed ?? speed)}</Text>
            </View>
            <RangeSlider label={t('Speed')} value={speed} min={MIN_SPEED} max={MAX_SPEED} step={SPEED_STEP} from={1} format={formatSpeed} onDrag={setDragSpeed} onCommit={setSpeed} />
          </View>
        )}
        {support.androidOnly ? null : (
          <View style={styles.block}>
            <View style={styles.valueHead}>
              <Text variant="bodyStrong">{t('Pitch')}</Text>
              <Text variant="mono">{tn('{pitch} semitone', '{pitch} semitones', Math.abs(dragPitch ?? pitch), { pitch: formatPitch(dragPitch ?? pitch) })}</Text>
            </View>
            <RangeSlider label={t('Pitch in semitones')} value={pitch} min={-MAX_PITCH_ST} max={MAX_PITCH_ST} step={1} from={0} format={formatPitch} onDrag={setDragPitch} onCommit={setPitch} />
          </View>
        )}
        <View style={styles.block}>
          <Text variant="bodyStrong">{t('Equalizer')}</Text>
          {support.eq ? (
            <Text variant="caption">{t(support.eq)}</Text>
          ) : (
            <View style={styles.chips}>
              <Chip label={t('Off')} selected={!eqOn} onPress={() => setEqOn(false)} />
              {[...EQ_PRESETS, ...saved].map((p) => (
                <Chip key={p.id} label={isPresetId(p.id) ? t(p.name) : p.name} selected={eqOn && p.id === eqId} onPress={() => selectEq(p.id)} />
              ))}
              {eqId === 'manual' ? <Chip label={t('Custom')} selected={eqOn} onPress={() => setEqOn(true)} /> : null}
            </View>
          )}
        </View>
        <View style={styles.block}>
          <Text variant="bodyStrong">{t('Spatial sound')}</Text>
          {support.spatial ? (
            <Text variant="caption">{t(support.spatial)}</Text>
          ) : (
            <Segmented label={t('Spatial sound')} options={SPATIAL_OPTIONS} value={spatial} onChange={setSpatial} />
          )}
        </View>
      </SheetScrollView>
      <SheetAction
        icon="options-outline"
        label={t('All sound settings')}
        onPress={() => nav.settingsPage('sound')}
      />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  scroll: { maxHeight: 420 },
  body: { paddingHorizontal: space.lg, paddingVertical: space.sm, gap: space.lg },
  block: { gap: space.sm },
  valueHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
}));
