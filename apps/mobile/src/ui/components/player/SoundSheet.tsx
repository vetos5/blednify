import { useState } from 'react';
import { View } from 'react-native';

import {
  EQ_PRESETS,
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

import { SheetAction, SheetHeader, SheetScrollView, useSheetListHeight } from '../ActionSheet';
import { Chip } from '../Chip';
import { Segmented } from '../Segmented';
import { Text } from '../Text';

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
  const listHeight = useSheetListHeight(420);

  return (
    <View>
      <SheetHeader title="Sound" />
      <SheetScrollView style={{ maxHeight: listHeight }} contentContainerStyle={styles.body}>
        {support.speed ? null : (
          <View style={styles.block}>
            <View style={styles.valueHead}>
              <Text variant="bodyStrong">Speed</Text>
              <Text variant="mono">{formatSpeed(dragSpeed ?? speed)}</Text>
            </View>
            <RangeSlider label="Speed" value={speed} min={MIN_SPEED} max={MAX_SPEED} step={SPEED_STEP} from={1} format={formatSpeed} onDrag={setDragSpeed} onCommit={setSpeed} />
          </View>
        )}
        {support.androidOnly ? null : (
          <View style={styles.block}>
            <View style={styles.valueHead}>
              <Text variant="bodyStrong">Pitch</Text>
              <Text variant="mono">{`${formatPitch(dragPitch ?? pitch)} semitones`}</Text>
            </View>
            <RangeSlider label="Pitch in semitones" value={pitch} min={-MAX_PITCH_ST} max={MAX_PITCH_ST} step={1} from={0} format={formatPitch} onDrag={setDragPitch} onCommit={setPitch} />
          </View>
        )}
        <View style={styles.block}>
          <Text variant="bodyStrong">Equalizer</Text>
          {support.eq ? (
            <Text variant="caption">{support.eq}</Text>
          ) : (
            <View style={styles.chips}>
              <Chip label="Off" selected={!eqOn} onPress={() => setEqOn(false)} />
              {/* Flat sounds like Off: only the settings page needs it, to level the bands. */}
              {[...EQ_PRESETS.filter((p) => p.id !== 'flat' || (eqOn && eqId === 'flat')), ...saved].map((p) => (
                <Chip key={p.id} label={p.name} selected={eqOn && p.id === eqId} onPress={() => selectEq(p.id)} />
              ))}
              {eqId === 'manual' ? <Chip label="Custom" selected={eqOn} onPress={() => setEqOn(true)} /> : null}
            </View>
          )}
        </View>
        <View style={styles.block}>
          <Text variant="bodyStrong">Spatial sound</Text>
          {support.spatial ? (
            <Text variant="caption">{support.spatial}</Text>
          ) : (
            <Segmented label="Spatial sound" options={SPATIAL_OPTIONS} value={spatial} onChange={setSpatial} />
          )}
        </View>
      </SheetScrollView>
      <SheetAction
        icon="options-outline"
        label="All sound settings"
        onPress={() => nav.settingsPage('sound')}
      />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  body: { paddingHorizontal: space.lg, paddingVertical: space.sm, gap: space.lg },
  block: { gap: space.sm },
  valueHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
}));
