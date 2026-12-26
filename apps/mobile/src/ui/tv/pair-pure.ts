/**
 * Setting a TV up from a phone: the TV serves one small form on its own network (modules/tv, PairServer), the phone
 * opens it from a QR code or a typed address, and sends the server's address and login back. The TV takes it only
 * with the code it is showing: good once, for a few minutes, and replaced after a few wrong tries. Nothing secret
 * ever goes into an address; the code rides in the fragment, which a browser never sends.
 */

export const PAIR_TTL_MS = 5 * 60_000;
export const PAIR_MAX_FAILURES = 5;

/** No 0/O, 1/I/L: the code is read across a room and typed on a phone. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 8;

/** A fresh code from random bytes (64 are plenty: bytes that would skew the alphabet are passed over). */
export function pairCode(random: Uint8Array): string {
  const limit = 256 - (256 % ALPHABET.length);
  let code = '';
  for (const byte of random) {
    if (byte < limit) code += ALPHABET[byte % ALPHABET.length];
    if (code.length === CODE_LENGTH) return code;
  }
  throw new Error('Not enough random bytes for a code');
}

export const formatCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;

const cleanCode = (typed: string): string => typed.toUpperCase().replace(/[^A-Z0-9]/g, '');

export type PairKind = 'blednify' | 'subsonic' | 'jellyfin';
export type PairFields = { kind: PairKind; url: string; token: string; user: string; password: string };
export type PairSession = { code: string; expiresAt: number; failures: number };

export type PairVerdict =
  | { ok: true; fields: PairFields }
  | { ok: false; status: number; message: string; failures: number; renew: boolean };

const text = (v: unknown, max: number): string | null => (v === undefined ? '' : typeof v === 'string' && v.length <= max ? v : null);

/** What to do with one POST from the form. */
export function judgePair(session: PairSession, body: string, now: number): PairVerdict {
  const no = (status: number, message: string, failures = session.failures, renew = false): PairVerdict => ({
    ok: false,
    status,
    message,
    failures,
    renew,
  });
  if (now >= session.expiresAt) return no(410, 'This code has expired. Use the new one on the TV.', session.failures, true);
  let sent: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== 'object' || parsed === null) return no(400, 'The TV could not read that.');
    sent = parsed as Record<string, unknown>;
  } catch {
    return no(400, 'The TV could not read that.');
  }
  if (cleanCode(typeof sent.code === 'string' ? sent.code : '') !== session.code) {
    const failures = session.failures + 1;
    return failures >= PAIR_MAX_FAILURES
      ? no(410, 'Too many wrong codes. Use the new one on the TV.', failures, true)
      : no(403, 'That is not the code on the TV.', failures);
  }
  const { kind } = sent;
  const url = text(sent.url, 500);
  const token = text(sent.token, 512);
  const user = text(sent.user, 200);
  const password = text(sent.password, 512);
  if (kind !== 'blednify' && kind !== 'subsonic' && kind !== 'jellyfin') return no(400, 'Pick the kind of server.');
  if (url === null || token === null || user === null || password === null) return no(400, 'One of the fields is too long.');
  if (!url.trim()) return no(400, 'Enter the server address.');
  if (kind !== 'blednify' && (!user.trim() || !password)) return no(400, 'Enter the username and password.');
  return { ok: true, fields: { kind, url: url.trim(), token: token.trim(), user: user.trim(), password } };
}

/** The address the phone opens; with the code for the QR, without for typing. */
export function pairUrl(ip: string, port: number, code?: string): string {
  return `http://${ip}:${port}/${code ? `#${code}` : ''}`;
}

/** An address another device on the network can reach: not loopback, not "none". */
export function reachableIp(ip: string | null | undefined): string | null {
  return ip && /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && ip !== '0.0.0.0' && !ip.startsWith('127.') ? ip : null;
}

/** The whole form: one page, no outside files. */
export const PAIR_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Set up Blednify on the TV</title>
<style>
:root{color-scheme:dark}
body{margin:0;background:#121014;color:#f4efe8;font:16px/1.45 system-ui,sans-serif}
form{max-width:420px;margin:0 auto;padding:24px 20px 40px}
h1{font-size:22px;margin:0 0 4px}
p{margin:0 0 16px;color:#bdb6ae}
label{display:block;margin:14px 0 6px;font-weight:600}
input,select{box-sizing:border-box;width:100%;padding:12px;border-radius:10px;border:1px solid #3a353f;background:#1c1920;color:inherit;font:inherit}
button{width:100%;margin-top:22px;padding:14px;border:0;border-radius:999px;background:#f26d9d;color:#1c0a12;font:700 16px system-ui,sans-serif}
button:disabled{opacity:.5}
#said{margin-top:16px;min-height:24px;font-weight:600}
[hidden]{display:none}
</style>
</head>
<body>
<form id="form" autocomplete="on">
<h1>Set up Blednify on the TV</h1>
<p>What you enter goes straight to the TV over your network.</p>
<label for="code">Code on the TV</label>
<input id="code" name="code" required autocapitalize="characters" autocomplete="off" spellcheck="false">
<label for="kind">Server</label>
<select id="kind" name="kind">
<option value="blednify">Blednify</option>
<option value="subsonic">Navidrome / Subsonic</option>
<option value="jellyfin">Jellyfin</option>
</select>
<label for="url">Server address</label>
<input id="url" name="url" type="url" required placeholder="http://192.168.1.10:8787" autocapitalize="off" spellcheck="false">
<div id="byToken">
<label for="token">Access token (if the server has one)</label>
<input id="token" name="token" type="password" autocomplete="current-password" autocapitalize="off">
</div>
<div id="byLogin" hidden>
<label for="user">Username</label>
<input id="user" name="username" autocomplete="username" autocapitalize="off">
<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password">
</div>
<button id="send">Send to the TV</button>
<div id="said" role="status"></div>
</form>
<script>
var $=function(id){return document.getElementById(id)};
$('code').value=decodeURIComponent(location.hash.slice(1));
if(location.hash)history.replaceState(null,'',location.pathname);
$('kind').onchange=function(){var login=this.value!=='blednify';$('byToken').hidden=login;$('byLogin').hidden=!login};
$('form').onsubmit=function(e){
e.preventDefault();
var kind=$('kind').value,login=kind!=='blednify',url=$('url').value.trim();
var body={code:$('code').value,kind:kind,url:url,token:login?'':$('token').value,user:login?$('user').value:'',password:login?$('password').value:''};
$('send').disabled=true;$('said').textContent='The TV is connecting\\u2026';
fetch('/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
.then(function(r){return r.json().then(function(j){return{ok:r.ok,message:j.message}})})
.then(function(r){$('said').textContent=r.message;$('send').disabled=r.ok})
.catch(function(){$('said').textContent='The TV did not answer. Check that its setup screen is still open.';$('send').disabled=false});
};
</script>
</body>
</html>
`;
