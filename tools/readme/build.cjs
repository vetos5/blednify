// Renders tools/readme/art.html into docs/readme/ (run it through build.sh). Needs Playwright with Chrome.
// Stills are WebP; the hero and the footer are SVGs that hold a few WebP frames and switch them with CSS,
// because GitHub plays CSS animation inside an <img> SVG and it stays sharp and small next to a GIF.
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'docs/readme');
const TMP = path.join(ROOT, 'site/.readme-art.html'); // inside site/, so its relative urls (fonts, img) resolve

const HERO = [
  { ms: 5200, set: { bled: 'img/bled/deadpan.webp' }, say: { bubble: '...it plays your music. what did you expect.' } },
  { ms: 3600, set: { bled: 'img/bled/music.webp' }, say: { bubble: '♪ no ads. no accounts. no tracking.' } },
  { ms: 3600, set: { bled: 'img/bled/wink.webp' }, say: { bubble: 'my server has better uptime than i do.' } },
];
const FOOT = [
  { ms: 5200, set: { nap: 'img/chibi/sleep.webp' }, say: { zzz: 'zzz... five more minutes.' } },
  { ms: 2800, set: { nap: 'img/chibi/drowsy.webp' }, say: { zzz: '...is the power back.' } },
];

(async () => {
  const style = fs.readFileSync(path.join(ROOT, 'site/index.html'), 'utf8').match(/<style>[\s\S]*?<\/style>/)[0];
  // --grain: the page's own paper background, before art.html clears it
  const grain = style.match(/\nbody\{background:([^}]*?\))[;}]/)?.[1];
  if (!grain) throw new Error('paper background not found in site/index.html');
  const html = fs.readFileSync(path.join(__dirname, 'art.html'), 'utf8')
    .replace('<!--SITE-STYLE-->', () => `${style}<style>:root{--grain:${grain}}</style>`);
  fs.writeFileSync(TMP, html);
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1000 }, deviceScaleFactor: 2 });
    const enc = await browser.newPage();
    await page.goto(`file://${TMP}`);
    await page.evaluate(() => document.fonts.ready);

    const shot = async (id, quality) => {
      await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
      const png = await page.locator(`#${id}`).screenshot({ omitBackground: true });
      const url = await enc.evaluate(async ([b64, q]) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        c.getContext('2d').drawImage(img, 0, 0);
        return c.toDataURL('image/webp', q);
      }, [png.toString('base64'), quality]);
      return { url, w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
    };
    const save = async (id, suffix) => {
      const { url } = await shot(id, 0.86);
      fs.writeFileSync(path.join(OUT, `${id}${suffix}.webp`), Buffer.from(url.split(',')[1], 'base64'));
    };
    const film = async (id, frames, suffix) => {
      const shots = [];
      for (const f of frames) {
        await page.evaluate(({ set, say }) => {
          for (const [k, v] of Object.entries(set)) document.getElementById(k).src = v;
          for (const [k, v] of Object.entries(say)) document.getElementById(k).textContent = v;
        }, f);
        shots.push(await shot(id, 0.8));
      }
      const total = frames.reduce((n, f) => n + f.ms, 0);
      const { w, h } = shots[0];
      let at = frames[0].ms;
      let css = '';
      // frame 0 is always there; the others cover it in turn, so a still renderer shows frame 0
      frames.slice(1).forEach((f, n) => {
        const a = ((at / total) * 100).toFixed(3);
        at += f.ms;
        const b = ((at / total) * 100).toFixed(3);
        css += `@keyframes k${n + 1}{0%{opacity:0}${a}%{opacity:1}${b === '100.000' ? '' : `${b}%{opacity:0}`}100%{opacity:${b === '100.000' ? 1 : 0}}}`
          + `.f${n + 1}{animation:k${n + 1} ${total}ms step-end infinite}`;
      });
      const imgs = shots.map((s, n) => `<image class="f f${n}" width="${w}" height="${h}" href="${s.url}"/>`).join('');
      fs.writeFileSync(path.join(OUT, `${id}${suffix}.svg`),
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w / 2}" height="${h / 2}">`
        + `<style>.f{opacity:0}.f0{opacity:1}${css}@media (prefers-reduced-motion:reduce){.f{animation:none}}</style>${imgs}</svg>\n`);
    };

    for (const id of await page.$$eval('.piece.one', (els) => els.map((e) => e.id))) await save(id, '');
    for (const [cls, suffix] of [['', ''], ['m', '-m']]) {
      await page.evaluate((c) => { document.body.className = c; }, cls);
      for (const id of ['s1', 's2', 's3', 's4', 's5', 's6']) await save(id, suffix);
      if (!cls) await save('screens', '');
      await film('hero', HERO, suffix);
      await film('foot', FOOT, suffix);
    }
  } finally {
    await browser.close();
    fs.unlinkSync(TMP);
  }
})().catch((e) => { console.error(e); process.exit(1); });
