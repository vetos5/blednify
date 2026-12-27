import { SearchTarget } from './SearchTarget';
import { setting } from './registry-pure';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'expo-router';
import { useStore } from 'zustand';
import { TextInput, View } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';

import {
  BAND_LABELS,
  currentCurve,
  curveResponse,
  deleteEq,
  EQ_PRESETS,
  eqName,
  formatDb,
  formatPitch,
  formatSpeed,
  frequencyGrid,
  graphicFrom,
  headroomPreampDb,
  importEq,
  isPresetId,
  MAX_CROSSFADE_S,
  MAX_GAIN_DB,
  MAX_PITCH_ST,
  MAX_SPEED,
  MIN_SPEED,
  parseParametricEq,
  resetSound,
  saveEq,
  selectEq,
  setAlbumGapless,
  setBand,
  setCrossfade,
  setEqOn,
  setKeepPitch,
  setPitch,
  setPreamp,
  setSkipSilence,
  setSpatial,
  setSpeed,
  SPATIAL_OPTIONS,
  SPEED_STEP,
  toSliders,
  useSound,
  useSoundSupport,
  type EqCurve,
} from '@/core';
import { hasBitPerfectUsb } from '@/core/audio-caps';
import { castStore } from '@/core/player/cast';
import { roomStore } from '@/core/rooms/client';
import { settingsStore } from '@/core/settings';
import { setSound } from '@/core/sound';
import { currentStreamKbps, onNetKindChange } from '@/core/stream-quality';
import { hasUsbSound, useUsbReport } from '@/core/usb-sound';
import { usbCaption, usbSuspends } from '@/core/usb-sound-pure';
import { Chip } from '@/ui/components/Chip';
import { confirm } from '@/ui/components/ConfirmSheet';
import { PrimaryButton } from '@/ui/components/PrimaryButton';
import { PromptSheet } from '@/ui/components/PromptSheet';
import { Text } from '@/ui/components/Text';
import { closeSheet, showSheet, showToast } from '@/ui/overlay';
import { makeStyles, radius, space, useColors } from '@/ui/theme';
import { noWidow } from '@/ui/text';
import { isTv } from '@/ui/tv/tv';

import { ChoiceRow, NoteRow, Section, ToggleRow } from './parts';
import { RangeSlider } from './RangeSlider';

/** Settings → Sound. Everything is off until it is turned on here (or in the player's Sound sheet). */
export function SoundSection() {
  const support = useSoundSupport();
  const casting = useStore(castStore, (s) => !!s.name);
  return (
    <>
      {hasUsbSound ? <UsbSoundCard casting={casting} /> : null}
      {casting ? <NoteRow title="Sound while casting" caption="Equalizer, speed, crossfade, spatial audio and loudness normalization apply only to playback on this phone." /> : null}
      <EqualizerCard />
      <SpatialCard />
      <SpeedCard />
      {support.androidOnly ? (
        <Section setting="between-songs" icon="play-skip-forward">
          <NoteRow title="Crossfade and skip silence" caption={support.androidOnly} />
        </Section>
      ) : (
        <TransitionsCard />
      )}
      <SearchTarget id="reset-sound"><PrimaryButton label={setting('reset-sound').title} variant="surface" onPress={resetSound} /></SearchTarget>
    </>
  );
}

function UsbSoundCard({ casting }: { casting: boolean }) {
  const router = useRouter();
  const enabled = useSound((s) => s.bitPerfectUsb);
  const report = useUsbReport();
  const inRoom = useStore(roomStore, (s) => !!s.id);
  const [capable, setCapable] = useState(hasBitPerfectUsb);
  useStore(settingsStore, (s) => s.streamQualityWifi);
  useStore(settingsStore, (s) => s.streamQualityMobile);
  const kbps = useSyncExternalStore(onNetKindChange, currentStreamKbps, currentStreamKbps);
  useEffect(() => {
    const timer = setInterval(() => setCapable(hasBitPerfectUsb()), 1000);
    return () => clearInterval(timer);
  }, []);
  const caption = enabled && casting
    ? 'Paused while casting.'
    : !capable ? usbCaption({ reason: 'no-usb' })
    : enabled && inRoom ? 'Paused while listening together.'
      : enabled && report ? usbCaption(report) : 'Play original PCM directly to a compatible USB DAC.';
  return (
    <Section>
      <ToggleRow setting="bit-perfect-usb" caption={caption} value={enabled} onChange={(bitPerfectUsb) => setSound({ bitPerfectUsb })} />
      {!casting && usbSuspends(report) ? (
        <NoteRow title="Sound processing paused" caption="Equalizer, spatial sound, speed, pitch, skip silence, volume normalisation, crossfade and sleep fades resume with regular output." />
      ) : null}
      {enabled && kbps !== null ? (
        <>
          <NoteRow title="Server streams need Original quality" caption="Your current streaming setting can convert songs." />
          <PrimaryButton label="Streaming quality" variant="surface" onPress={() => router.push({ pathname: '/settings/[page]', params: { page: 'playback', setting: 'streaming-quality' } })} />
        </>
      ) : null}
    </Section>
  );
}

function EqualizerCard() {
  const styles = useStyles();
  const support = useSoundSupport();
  const on = useSound((s) => s.eqOn);
  const eqId = useSound((s) => s.eqId);
  const manual = useSound((s) => s.manual);
  const saved = useSound((s) => s.saved);

  if (support.eq) {
    return (
      <Section setting="equalizer" icon="options-outline">
        <NoteRow title="Equalizer" caption={support.eq} />
      </Section>
    );
  }

  const curve = currentCurve({ eqId, manual, saved });
  const name = eqName({ eqId, saved });
  const custom = !isPresetId(eqId);
  const isSaved = saved.some((s) => s.id === eqId);

  const save = () =>
    showSheet(
      <PromptSheet
        title="Save equalizer"
        placeholder="Name"
        onSubmit={(value) => {
          if (saveEq(value) === null) showToast('Too many saved equalizers. Delete one first.', 'error');
        }}
      />,
    );
  const remove = () =>
    confirm({ title: `Delete “${name}”?`, confirmLabel: 'Delete', destructive: true, onConfirm: () => deleteEq(eqId) });

  return (
    <Section setting="equalizer" anchor={false} icon="options-outline">
      <ToggleRow setting="equalizer" value={on} onChange={setEqOn} />
      {on ? (
        <>
          <View style={styles.chips}>
            {[...EQ_PRESETS, ...saved].map((p) => (
              <Chip key={p.id} label={p.name} selected={p.id === eqId} onPress={() => selectEq(p.id)} />
            ))}
            {eqId === 'manual' ? <Chip label="Custom" selected onPress={() => {}} /> : null}
          </View>
          <CurveGraph curve={curve} />
          {curve.kind === 'graphic' ? <Faders curve={curve} /> : <Parametric curve={curve} />}
          <Preamp curve={curve} />
          <View style={styles.buttons}>
            {custom ? <PrimaryButton label={isSaved ? 'Save a copy' : 'Save'} variant="surface" onPress={save} style={styles.button} /> : null}
            {isSaved ? <PrimaryButton label="Delete" variant="outline" onPress={remove} style={styles.button} /> : null}
          </View>
        </>
      ) : null}
      <SearchTarget id="import-autoeq"><PrimaryButton label={setting('import-autoeq').title} icon="clipboard-paste" variant="surface" onPress={() => showSheet(<ImportSheet />)} /></SearchTarget>
    </Section>
  );
}

const GRAPH_H = 72;
const GRAPH_W = 300;
const GRAPH_FREQS = frequencyGrid(48_000, 96);

/** What the curve does, low frequencies on the left. */
function CurveGraph({ curve }: { curve: EqCurve }) {
  const colors = useColors();
  const db = curveResponse(curve, GRAPH_FREQS);
  const y = (v: number) => GRAPH_H / 2 - (Math.max(-15, Math.min(15, v)) / 15) * (GRAPH_H / 2 - 2);
  const path = db.map((v, i) => `${i ? 'L' : 'M'}${((i / (db.length - 1)) * GRAPH_W).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  return (
    <Svg width="100%" height={GRAPH_H} viewBox={`0 0 ${GRAPH_W} ${GRAPH_H}`} preserveAspectRatio="none" accessibilityLabel="Equalizer curve">
      <Line x1={0} x2={GRAPH_W} y1={GRAPH_H / 2} y2={GRAPH_H / 2} stroke={colors.border} strokeWidth={1} />
      <Path d={path} stroke={colors.accent} strokeWidth={2} fill="none" />
    </Svg>
  );
}

function Faders({ curve }: { curve: Extract<EqCurve, { kind: 'graphic' }> }) {
  const styles = useStyles();
  const [drag, setDrag] = useState<{ band: number; db: number } | null>(null);
  return (
    <>
      {isTv ? <Text variant="caption">Press OK on a band to change it with up and down, and OK again when done.</Text> : null}
      <View style={styles.faders}>
        {curve.bands.map((gain, i) => {
          const db = drag?.band === i ? drag.db : gain;
          return (
            <View key={BAND_LABELS[i]} style={styles.band}>
              <Text variant="mono" style={styles.small}>
                {db > 0 ? `+${db}` : db}
              </Text>
              <RangeSlider
                vertical
                length={150}
                label={`${BAND_LABELS[i]} hertz`}
                value={gain}
                min={-MAX_GAIN_DB}
                max={MAX_GAIN_DB}
                step={1}
                from={0}
                format={formatDb}
                onDrag={(v) => setDrag(v === null ? null : { band: i, db: v })}
                onCommit={(v) => setBand(i, v)}
              />
              <Text variant="caption" style={styles.small}>
                {BAND_LABELS[i]}
              </Text>
            </View>
          );
        })}
      </View>
    </>
  );
}

function Parametric({ curve }: { curve: Extract<EqCurve, { kind: 'parametric' }> }) {
  const styles = useStyles();
  const count = curve.filters.length;
  return (
    <View style={styles.block}>
      <Text variant="caption">{noWidow(`A parametric curve with ${count} ${count === 1 ? 'filter' : 'filters'}, used exactly as imported.`)}</Text>
      <PrimaryButton
        label="Edit as 10 bands"
        variant="outline"
        onPress={() =>
          confirm({
            title: 'Edit as 10 bands?',
            message: `The ten sliders can only come close to this curve (${graphicFrom(curve).filter((b) => b !== 0).length} of them move). A saved copy stays as it is.`,
            confirmLabel: 'Edit',
            onConfirm: toSliders,
          })
        }
      />
    </View>
  );
}

function Preamp({ curve }: { curve: EqCurve }) {
  const styles = useStyles();
  const [drag, setDrag] = useState<number | null>(null);
  const chosen = Math.max(-MAX_GAIN_DB, Math.min(0, curve.preamp));
  const applied = headroomPreampDb(curve, 48_000);
  return (
    <SearchTarget id="preamp">
      <View style={styles.block}>
        <View style={styles.valueHead}>
          <Text variant="bodyStrong">{setting('preamp').title}</Text>
          <Text variant="mono">{formatDb(drag ?? curve.preamp)}</Text>
        </View>
        <RangeSlider label="Preamp" value={chosen} min={-MAX_GAIN_DB} max={0} step={0.5} from={0} format={formatDb} onDrag={setDrag} onCommit={setPreamp} />
        <Text variant="caption">
          {noWidow(applied < curve.preamp - 0.05 ? `Lowered to ${formatDb(Math.round(applied * 10) / 10)} so the boosts don’t clip.` : 'Lowered by itself when a boost would clip.')}
        </Text>
      </View>
    </SearchTarget>
  );
}

/** Paste a ParametricEQ.txt (AutoEq, Equalizer APO). */
function ImportSheet() {
  const styles = useStyles();
  const colors = useColors();
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    const parsed = parseParametricEq(text);
    if (!parsed) {
      setError('No filters found. Paste the Preamp and Filter lines of a ParametricEQ.txt.');
      return;
    }
    if (importEq(name.trim() || 'AutoEq', parsed) === null) {
      setError('Too many saved equalizers. Delete one first.');
      return;
    }
    closeSheet();
    const n = parsed.curve.kind === 'parametric' ? parsed.curve.filters.length : 0;
    showToast({ title: `Imported ${n} ${n === 1 ? 'filter' : 'filters'}`, detail: parsed.skipped ? `${parsed.skipped} unsupported skipped` : undefined }, 'success');
  };
  const input = { placeholderTextColor: colors.textTertiary, selectionColor: colors.accent, cursorColor: colors.accent };
  return (
    <View style={styles.sheet}>
      <Text variant="heading">Import AutoEq</Text>
      <Text variant="caption">{noWidow('Find your headphones on autoeq.app, choose Equalizer APO parametric, and paste the text here.')}</Text>
      <TextInput disableFullscreenUI value={name} onChangeText={setName} placeholder="Name, e.g. your headphones" maxLength={40} accessibilityLabel="Name" style={styles.input} {...input} />
      <TextInput
        disableFullscreenUI
        value={text}
        onChangeText={(v) => {
          setText(v);
          setError(null);
        }}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={'Preamp: -6.2 dB\nFilter 1: ON LSC Fc 105 Hz Gain 6.5 dB Q 0.70'}
        accessibilityLabel="Equalizer text"
        style={[styles.input, styles.textArea]}
        {...input}
      />
      {error ? (
        <Text variant="caption" color={colors.danger} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <View style={styles.buttons}>
        <PrimaryButton label="Cancel" variant="surface" onPress={closeSheet} style={styles.button} />
        <PrimaryButton label="Import" onPress={submit} disabled={!text.trim()} style={styles.button} />
      </View>
    </View>
  );
}

function SpatialCard() {
  const support = useSoundSupport();
  const spatial = useSound((s) => s.spatial);
  return (
    <Section setting="spatial-sound" anchor={false} icon="disc-outline">
      {support.spatial ? (
        <NoteRow title="Spatial sound" caption={support.spatial} />
      ) : (
        <ChoiceRow
          setting="spatial-sound"
          options={SPATIAL_OPTIONS}
          value={spatial}
          onChange={setSpatial}
        />
      )}
    </Section>
  );
}

function SpeedCard() {
  const styles = useStyles();
  const support = useSoundSupport();
  const speed = useSound((s) => s.speed);
  const pitch = useSound((s) => s.pitch);
  const keepPitch = useSound((s) => s.keepPitch);
  const [dragSpeed, setDragSpeed] = useState<number | null>(null);
  const [dragPitch, setDragPitch] = useState<number | null>(null);
  if (support.speed) {
    return (
      <Section setting="speed-and-pitch" icon="play-forward-outline">
        <NoteRow title="Speed and pitch" caption={support.speed} />
      </Section>
    );
  }
  return (
    <Section setting="speed-and-pitch" icon="play-forward-outline">
      <SearchTarget id="speed">
        <View style={styles.block}>
          <View style={styles.valueHead}>
            <Text variant="bodyStrong">{setting('speed').title}</Text>
            <Text variant="mono">{formatSpeed(dragSpeed ?? speed)}</Text>
          </View>
          <RangeSlider label="Speed" value={speed} min={MIN_SPEED} max={MAX_SPEED} step={SPEED_STEP} from={1} format={formatSpeed} onDrag={setDragSpeed} onCommit={setSpeed} />
        </View>
      </SearchTarget>
      {support.androidOnly ? (
        <NoteRow title="Pitch" caption={support.androidOnly} />
      ) : (
        <SearchTarget id="pitch">
          <View style={styles.block}>
            <View style={styles.valueHead}>
              <Text variant="bodyStrong">{setting('pitch').title}</Text>
              <Text variant="mono">{`${formatPitch(dragPitch ?? pitch)} semitones`}</Text>
            </View>
            <RangeSlider label="Pitch in semitones" value={pitch} min={-MAX_PITCH_ST} max={MAX_PITCH_ST} step={1} from={0} format={formatPitch} onDrag={setDragPitch} onCommit={setPitch} />
          </View>
        </SearchTarget>
      )}
      <ToggleRow setting="keep-pitch" value={keepPitch} onChange={setKeepPitch} />
    </Section>
  );
}

function TransitionsCard() {
  const styles = useStyles();
  const crossfade = useSound((s) => s.crossfadeSec);
  const albumGapless = useSound((s) => s.albumGapless);
  const skipSilence = useSound((s) => s.skipSilence);
  const [drag, setDrag] = useState<number | null>(null);
  const label = (s: number) => (s ? `${s} s` : 'Off');
  return (
    <Section setting="between-songs" icon="play-skip-forward">
      <SearchTarget id="crossfade">
        <View style={styles.block}>
          <View style={styles.valueHead}>
            <Text variant="bodyStrong">{setting('crossfade').title}</Text>
            <Text variant="mono">{label(drag ?? crossfade)}</Text>
          </View>
          <RangeSlider label="Crossfade" value={crossfade} min={0} max={MAX_CROSSFADE_S} step={1} format={label} onDrag={setDrag} onCommit={setCrossfade} />
          <Text variant="caption">{noWidow('The end of a song fades into the start of the next.')}</Text>
        </View>
      </SearchTarget>
      {crossfade ? (
        <ToggleRow setting="keep-albums-gapless" value={albumGapless} onChange={setAlbumGapless} />
      ) : null}
      <ToggleRow setting="skip-silence" value={skipSilence} onChange={setSkipSilence} />
    </Section>
  );
}

const useStyles = makeStyles((colors) => ({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  faders: { flexDirection: 'row', marginHorizontal: -space.xs },
  band: { flex: 1, alignItems: 'center', gap: space.xs },
  small: { fontSize: 11 },
  block: { gap: space.xs },
  valueHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.md },
  buttons: { flexDirection: 'row', gap: space.md },
  button: { flex: 1 },
  sheet: { paddingHorizontal: space.xl, paddingTop: space.sm, paddingBottom: space.md, gap: space.md },
  input: { minHeight: 48, paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: colors.surface2, color: colors.text, fontSize: 16 },
  textArea: { height: 160, textAlignVertical: 'top' },
}));
