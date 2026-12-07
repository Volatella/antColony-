// Saves kept in the browser are gzipped (a realm of a few towns is 5-6 MB of JSON by day 40, past what most
// browsers let one site keep in localStorage; gzipped and base64'd it is about a fifth of that). Format:
// 'GZ1:' + a small JSON header { colony, day } + '|' + base64(gzip(save)). Plain JSON saves (older ones, files)
// still load. CompressionStream is native and async, so the autosave does not stall a frame.

const canZip = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(b64) {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export async function packSave(text, head) {
  if (!canZip()) return text;
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  return 'GZ1:' + JSON.stringify(head) + '|' + toB64(bytes);
}

export async function unpackSave(s) {
  if (!s || !s.startsWith('GZ1:')) return s;
  const bar = s.indexOf('|');
  const stream = new Blob([fromB64(s.slice(bar + 1))]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).text();
}

// the colony and day a stored save is at, without unpacking it
export function saveHead(s) {
  if (!s) return null;
  try {
    if (s.startsWith('GZ1:')) return JSON.parse(s.slice(4, s.indexOf('|')));
    return JSON.parse(s.slice(0, 400).replace(/,"flow".*$/, '}'));
  } catch (e) { return null; }
}
