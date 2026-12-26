/** Poster style: the cover edge to edge, under the status bar, melting into the page's color. */
import { LinearGradient } from 'expo-linear-gradient';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useColors, withAlpha } from '../../theme';
import { Artwork } from '../Artwork';

/**
 * `solidAt` is where the art must have all but turned into the page color (the top of the text laid over it), as a
 * distance from the top; `height` is where it ends.
 */
export function PosterArt({
  uri,
  label,
  width,
  height,
  solidAt,
  recyclingKey,
}: {
  uri: string | null;
  label: string;
  width: number;
  height: number;
  solidAt: number;
  recyclingKey?: string;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const solid = Math.min(0.97, Math.max(0.55, solidAt / Math.max(1, height)));
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height, overflow: 'hidden' }}>
      <Artwork uri={uri} label={label} size={width} radius={0} recyclingKey={recyclingKey} priority="high" style={{ width: '100%', height }} />
      <LinearGradient
        colors={[withAlpha(colors.bg, 0), withAlpha(colors.bg, 0.5), withAlpha(colors.bg, 0.9), colors.bg]}
        locations={[solid - 0.34, solid - 0.14, solid, 1]}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: -1 }}
      />
      {/* The clock and the top buttons read over any cover. */}
      <LinearGradient
        // Eased out over several stops: a straight fade to nothing ends in a visible edge on bright art.
        colors={[0.62, 0.48, 0.28, 0.12, 0.03, 0].map((a) => withAlpha(colors.black, a)) as [string, string, ...string[]]}
        locations={[0, 0.3, 0.52, 0.72, 0.88, 1]}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, height: insets.top + 132 }}
      />
    </View>
  );
}
