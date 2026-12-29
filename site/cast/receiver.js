'use strict';

// CAF owns playback, queue transitions and the sender's customData. This view
// follows the active media, never an incoming LOAD or a preloaded queue item.
const byId = id => document.getElementById(id);
const body = document.body;
const states = {
  IDLE: 'Ready to cast',
  BUFFERING: 'Loading',
  LOADING: 'Loading',
  PLAYING: 'Now playing',
  PAUSED: 'Paused',
  ERROR: 'Playback failed',
};

function clock(seconds) {
  const time = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(time / 3600);
  const minutes = String(Math.floor(time / 60) % 60);
  return (hours ? hours + ':' + minutes.padStart(2, '0') : minutes) + ':' + String(time % 60).padStart(2, '0');
}

function fitTitle() {
  const title = byId('title');
  title.style.webkitLineClamp = 'unset';
  title.style.overflowWrap = 'normal';
  // Keep short titles bold and long ones within two lines, even after fonts swap.
  for (let size = 7; size >= 3.5; size -= .5) {
    title.style.fontSize = size + 'vw';
    const line = parseFloat(getComputedStyle(title).lineHeight);
    if (title.clientHeight < line * 2.5 && title.scrollWidth <= title.clientWidth + 1) break;
  }
  title.style.overflowWrap = '';
  title.style.webkitLineClamp = '';
}
document.fonts.addEventListener('loadingdone', fitTitle);
window.addEventListener('resize', fitTitle);

let artwork;
function showArtwork(url) {
  if (url === artwork) return;
  artwork = url;
  body.classList.remove('has-cover');
  const cover = byId('cover');
  const wash = byId('wash');
  cover.removeAttribute('src');
  wash.removeAttribute('src');
  if (!url || !/^https?:\/\//i.test(url)) return;
  cover.onload = () => {
    if (url !== artwork || !cover.naturalWidth) return;
    wash.src = url;
    body.classList.add('has-cover');
  };
  cover.src = url;
}

let track;
function render(state, media, position, duration) {
  if (body.dataset.state !== state || byId('status').textContent !== states[state]) {
    body.dataset.state = state;
    byId('status').textContent = states[state] || 'Loading';
  }
  const meta = media && media.metadata || {};
  const url = meta.images && meta.images[0] && meta.images[0].url;
  const key = JSON.stringify([media && media.contentId, meta.title, meta.artist, meta.albumName, url]);
  const changed = track !== key;
  if (changed) {
    track = key;
    byId('title').textContent = meta.title || (media ? 'Untitled' : 'Ready to play');
    byId('artist').textContent = meta.artist || (media ? '' : 'Choose a song on your phone');
    byId('album').textContent = meta.albumName || '';
    body.classList.toggle('has-album', Boolean(meta.albumName));
    showArtwork(url);
    fitTitle();
  }

  const timed = !!media && Number.isFinite(duration) && duration > 0;
  body.classList.toggle('timed', timed);
  if (!timed) return;
  const time = Number.isFinite(position) ? Math.max(0, Math.min(duration, position)) : 0;
  const ratio = time / duration;
  byId('elapsed').textContent = clock(time);
  byId('duration').textContent = clock(duration);
  const progress = byId('progress');
  const needle = byId('needle');
  // A new song should start at its own position without sliding backwards.
  progress.style.transitionDuration = needle.style.transitionDuration = changed ? '0s' : '';
  progress.style.transform = 'scaleX(' + ratio + ')';
  needle.style.transform = 'translateX(' + ratio * 100 + '%)';
}

function start() {
  if (!window.cast || !cast.framework) {
    byId('status').textContent = 'Cast unavailable';
    return;
  }
  const context = cast.framework.CastReceiverContext.getInstance();
  const player = context.getPlayerManager();
  const options = new cast.framework.CastReceiverOptions();
  options.mediaElement = byId('media');
  let failed = false;
  player.addEventListener(cast.framework.events.EventType.ERROR, () => { failed = true; });
  context.start(options);

  // Sample the receiver clock so seeks, remote controls and queue changes work
  // even when the phone sleeps. Never advance time locally during buffering.
  setInterval(() => {
    const state = player.getPlayerState();
    if (state !== 'IDLE') failed = false;
    const media = state === 'IDLE' ? null : player.getMediaInformation();
    render(failed ? 'ERROR' : state, media, player.getCurrentTimeSec(),
      player.getDurationSec() || (media && media.duration));
  }, 500);
}
start();
