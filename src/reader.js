// Worker: reads camera frames straight from the camera track, as brightness only.
// Doing it here avoids both the page's screen refresh rate and copying through a canvas.
// In:  { track } or { frames: ReadableStream }, then { turn }, { done, spare }
// Out: { gray, w, h, t } for each frame, or { failed }
let turn = 0, waiting = 0, yuv = null;
const spare = [], WAIT_MAX = 4; // drop frames rather than fall behind

onmessage = ({ data: d }) => {
  if (d.stop) { source?.stop?.(); reader?.cancel().catch(() => {}); return; }
  if (d.turn !== undefined) turn = d.turn;
  if (d.done) waiting--;
  if (d.spare) spare.push(...d.spare);
  if (d.track || d.frames) read(d).catch((e) => postMessage({ failed: String(e) }));
};

let source = null, reader = null;
async function read({ track, frames }) {
  source = track;
  reader = (frames || new MediaStreamTrackProcessor({ track, maxBufferSize: 3 }).readable).getReader();
  for (;;) {
    const { value: f, done } = await reader.read();
    if (done) return;
    if (waiting >= WAIT_MAX) { f.close(); continue; }
    try {
      const out = await luma(f);
      waiting++;
      postMessage({ ...out, t: f.timestamp / 1e6 }, [out.gray.buffer]);
    } finally { f.close(); }
  }
}

async function luma(f) {
  const { width: w, height: h } = f.visibleRect, kind = f.format || '';
  const planar = /^(NV12|I420|I422|I444)/.test(kind), packed = /^(RGB|BGR)/.test(kind);
  if ((!planar && !packed) || /P1/.test(kind)) throw new Error(`frame format ${kind}`);
  const size = f.allocationSize();
  if (yuv?.length !== size) yuv = new Uint8Array(size);
  const [{ offset, stride }] = await f.copyTo(yuv);
  let gray = spare.pop();
  while (gray && gray.length !== w * h) gray = spare.pop();
  gray ||= new Uint8Array(w * h);
  // Where pixel (0, 0) lands after turning, and how far each step right or down moves.
  const [at, right, down] = { 0: [0, 1, w], 90: [h - 1, h, -1], 180: [w * h - 1, -1, -w], 270: [(w - 1) * h, -h, 1] }[turn];
  const full = f.colorSpace?.fullRange !== false; // video often uses only 16 to 235
  const wide = new Uint8Array(256).map((_, v) => (full ? v : Math.max(0, Math.min(255, ((v - 16) * 255) / 219))));
  const red = kind.startsWith('RGB') ? 0 : 2;
  // In blocks, because turned rows are far apart in memory.
  const B = turn % 180 ? 32 : w;
  for (let x0 = 0; x0 < w; x0 += B) {
    const x1 = Math.min(w, x0 + B);
    for (let y = 0; y < h; y++) {
      let k = at + y * down + x0 * right;
      if (planar) for (let i = offset + y * stride + x0, e = offset + y * stride + x1; i < e; i++, k += right) gray[k] = wide[yuv[i]];
      else for (let x = x0, i = offset + y * stride + x0 * 4; x < x1; x++, i += 4, k += right) gray[k] = (yuv[i + red] * 77 + yuv[i + 1] * 150 + yuv[i + 2 - red] * 29) >> 8;
    }
  }
  return turn % 180 ? { gray, w: h, h: w } : { gray, w, h };
}
