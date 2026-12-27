// The Android TV launcher banner (320x180 at xhdpi): the default icon's art (the B mark with Bled peeking round it,
// assets/images/android-icon-foreground.png) on the cream halftone paper, with the name beside it.
// Needs @resvg/resvg-js, which is not a repo dependency. Run from the repo root:
//   T=$(mktemp -d) && (cd $T && bun add @resvg/resvg-js) && cp tools/brand/build-tv-banner.ts $T && bun $T/build-tv-banner.ts
import { Resvg } from '@resvg/resvg-js';

const OUT = 'apps/mobile/assets/brand/tv-banner.png';
// resvg draws a variable font at its regular weight; the outline below makes it heavy.
const FONT = process.env.BANNER_FONT ?? '/usr/share/fonts/google-noto-vf/NotoSans[wght].ttf';
const art = Buffer.from(await Bun.file('apps/mobile/assets/images/android-icon-foreground.png').arrayBuffer()).toString('base64');

// Pink riso halftone growing towards the bottom left, as on the launcher icon.
const dots = Array.from({ length: 18 }, (_, row) =>
  Array.from({ length: 30 }, (_, col) => {
    const x = col * 24 + (row % 2) * 12;
    const y = row * 22;
    const r = 8 * Math.max(0, 1 - Math.hypot((x - 150) * 0.8, y - 380) / 380) ** 0.9;
    return r > 0.8 ? `<circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" fill="#FFB3CC"/>` : '';
  }).join(''),
).join('');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360">
  <rect width="640" height="360" fill="#EFE6DA"/>${dots}
  <image href="data:image/png;base64,${art}" x="-38" y="-6" width="372" height="372"/>
  <text x="276" y="207" fill="#1B1B1F" stroke="#1B1B1F" stroke-width="3.2" stroke-linejoin="round" font-family="Noto Sans" font-size="80" letter-spacing="-1.5">Blednify</text>
</svg>`;

await Bun.write(OUT, new Resvg(svg, { fitTo: { mode: 'width', value: 320 }, font: { loadSystemFonts: false, fontFiles: [FONT], defaultFontFamily: 'Noto Sans' } }).render().asPng());
