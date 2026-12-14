// On-device dictation: record the mic, ship 16-bit PCM WAV to the Rust
// whisper.cpp backend, and insert the transcript through the normal input
// path (execCommand fires `input`, so state + debounced save + native undo
// all behave exactly like typing). Desktop only — in browser mode the
// hotkey explains the feature needs the desktop app.
//
// Activation is KEYBOARD-ONLY by design: Cmd/Ctrl+Shift+M toggles
// recording on the last-focused editable (the expanded format bar shows the
// key). Esc cancels; the hotkey again stops. A floating indicator shows
// recording state. The shortcut lives in ui/inputs.js's sibling listener
// here and is advertised in the format bar + shortcut sheet (Cmd+/).

import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { isTauri } from '../io/storage.js';
import { state, changed } from './state.js';
import { $ } from './utils.js';
import { toast } from '../ui/toast.js';

// M for mic: one quick letter key, no macOS system binding, and no clash
// with the app's other Cmd/Ctrl+Shift combos (L, O, H, X, K, A, arrows).
const HOTKEY_KEY = 'm';

let rec = null;          // active recording session (see startRecording)
let lastPath = null;     // path of the last-focused editable (hotkey target)
let pending = false;     // toggle() awaiting the model check — ignore re-entry
let stopping = false;    // stop/transcription in flight — block a second recording
let unlistenProgress = null;

/* ---------- wiring ---------- */

export function wireDictation() {
  // Model-load feedback: the worker emits a 'load' phase before the first
  // (only) context load, which can take a few seconds.
  if (isTauri) {
    listen('dictate-progress', function (e) {
      const d = e.payload || {};
      if (d.phase === 'load' && d.pct === 0) {
        toast('Loading speech model — first transcription takes a few seconds');
      }
    }).catch(function () { /* events unavailable — mic flow still works */ });
  }

  // Track the last editable the user focused — the hotkey's default target.
  // Path only: elements go stale across re-renders, paths don't.
  document.addEventListener('focusin', function (e) {
    const t = e.target;
    if (t && t.dataset && (t.dataset.rich || t.dataset.txt)) {
      lastPath = t.dataset.rich || t.dataset.txt;
    }
  });

  // Mic buttons: mousedown (not click) so the editable keeps its caret.
  document.addEventListener('mousedown', function (e) {
    const b = e.target.closest && e.target.closest('[data-mic]');
    if (!b) return;
    e.preventDefault();
    toggle(b.dataset.mic);
  });

  // Push-to-talk hotkey (the only activation path).
  document.addEventListener('keydown', function (e) {
    if (e.repeat) return;   // auto-repeat would strobe start/stop
    if ((e.key || '').toLowerCase() !== HOTKEY_KEY || !(e.metaKey || e.ctrlKey) || e.shiftKey !== true) return;
    // Rich-text targets only live on the Summary tab; jump there so the
    // hotkey still finds a field when pressed from a table tab.
    if (state.curTab !== 'summary') {
      const sum = document.querySelector('.tab[data-tab="summary"]');
      if (sum) sum.click();
    }
    e.preventDefault();
    const path = bestTargetPath();
    if (!path) { toast('Click into a field first, then dictate'); return; }
    toggle(path);
  });

  // Esc cancels an active recording (audio discarded, nothing inserted).
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && rec) { e.preventDefault(); cancelRecording(); }
  });
}

export function isRecording() { return !!rec; }

/* ---------- session control ---------- */

function resolveEl(path) {
  return document.querySelector('[data-rich="' + path + '"],[data-txt="' + path + '"]');
}

// Best dictation target right now: the last-focused editable if it's still
// on screen, otherwise the first rich field of the current tab.
function bestTargetPath() {
  if (lastPath && resolveEl(lastPath)) return lastPath;
  const el = document.querySelector('[data-rich]');
  return el ? el.dataset.rich : null;
}

function caretToEnd(el) {
  el.focus();
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(false);
  const s = window.getSelection();
  s.removeAllRanges();
  s.addRange(r);
}

async function toggle(path) {
  // stopRecording() clears rec synchronously but awaits the transcript, so a
  // re-press during that window would otherwise start a second recording. The
  // stopping flag holds re-presses out until transcription finishes.
  if (stopping) return;
  if (rec) {
    stopping = true;
    try { await stopRecording(); }
    finally { stopping = false; }
    return;
  }
  if (pending) return;                    // model check in flight — ignore re-entry
  if (!isTauri) { toast('Dictation requires the desktop app'); return; }
  pending = true;
  try {
    if (!(await ensureModel())) return;
    const el = resolveEl(path);
    if (!el) { toast('Target field is not on screen'); return; }

    // Keep the user's caret if the selection is already in the field,
    // otherwise park it at the end (dictation appends).
    const sel = window.getSelection();
    if (!sel.rangeCount || !el.contains(sel.anchorNode)) caretToEnd(el);
    else el.focus();

    await startRecording(path, el);
  } finally {
    pending = false;
  }
}

// Inline AudioWorklet processor source — avoids a separate file.
// Captures PCM frames on the audio thread and posts them to the main thread.
const RECORDER_PROCESSOR_SRC = `
class RecorderProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input[0]) {
      // Transfer the buffer to the main thread (zero-copy).
      const ch = input[0];
      const copy = new Float32Array(ch);
      this.port.postMessage(copy, [copy.buffer]);
    }
    return true;  // keep processing
  }
}
registerProcessor('recorder-processor', RecorderProcessor);
`;

async function startRecording(path, el) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true }
    });
  } catch (e) {
    toast('Microphone unavailable: ' + (e && (e.name || e.message) || e));
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  const actx = new AC();
  if (actx.state === 'suspended') { try { await actx.resume(); } catch (e) { } }
  const src = actx.createMediaStreamSource(stream);
  const chunks = [];

  // Prefer AudioWorklet (runs on a dedicated audio thread, no main-thread
  // glitches); fall back to ScriptProcessor if AudioWorklet is unavailable.
  let node;
  if (actx.audioWorklet) {
    const blob = new Blob([RECORDER_PROCESSOR_SRC], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    await actx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    node = new AudioWorkletNode(actx, 'recorder-processor');
    node.port.onmessage = function (e) { chunks.push(e.data); };
  } else {
    // Fallback: ScriptProcessorNode (deprecated but universally available).
    node = actx.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = function (e) {
      chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    };
    node.connect(actx.destination);  // required for ScriptProcessor
  }
  src.connect(node);

  const session = {
    path: path, el: el,
    btn: null,            // no mic buttons anymore — shortcut-only activation
    ind: null,            // floating indicator carries the recording state
    stream: stream, actx: actx, node: node,
    chunks: chunks, rate: actx.sampleRate, t0: Date.now(), timer: null
  };
  rec = session;
  if (session.btn) {
    session.btn.classList.add('rec');
    session.btn.textContent = '■ 0:00';
  } else {
    session.ind = document.createElement('div');
    session.ind.className = 'recind';
    session.ind.textContent = '● recording 0:00 — Esc cancels';
    document.body.appendChild(session.ind);
  }
  session.timer = setInterval(function () {
    const s = Math.floor((Date.now() - session.t0) / 1000);
    const mm = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    if (session.btn) session.btn.textContent = '■ ' + mm;
    if (session.ind) session.ind.textContent = '● recording ' + mm + ' — Esc cancels';
  }, 500);
  toast('Recording — press ⌘⇧M again to stop, Esc to cancel');
}

function teardown(session) {
  clearInterval(session.timer);
  try { session.node.disconnect(); } catch (e) { }
  try { session.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { }
  try { session.actx.close(); } catch (e) { }
  if (session.btn) { session.btn.classList.remove('rec'); session.btn.textContent = '🎙'; }
  if (session.ind) session.ind.remove();
}

function cancelRecording() {
  const session = rec;
  rec = null;
  teardown(session);
  toast('Dictation cancelled');
}

async function stopRecording() {
  const session = rec;
  rec = null;
  teardown(session);
  if (session.btn) { session.btn.classList.add('busy'); session.btn.textContent = '…'; }

  // Merge captured frames.
  const n = session.chunks.reduce(function (a, c) { return a + c.length; }, 0);
  if (!n) {
    if (session.btn) { session.btn.classList.remove('busy'); session.btn.textContent = '🎙'; }
    toast('Nothing was recorded');
    return;
  }
  const merged = new Float32Array(n);
  let off = 0;
  session.chunks.forEach(function (c) { merged.set(c, off); off += c.length; });

  try {
    const pcm = await to16kMono(merged, session.rate);
    const wav = encodeWav16(pcm, 16000);
    const text = await invoke('dictate_transcribe', { wav: Array.from(new Uint8Array(wav)) });
    if (!text) { toast('No speech detected'); return; }
    insertText(session, text);
  } catch (e) {
    toast('Dictation failed: ' + (e && e.message || e));
  } finally {
    if (session.btn) { session.btn.classList.remove('busy'); session.btn.textContent = '🎙'; }
  }
}

/* ---------- audio helpers ---------- */

// Resample captured float frames to 16 kHz mono with an OfflineAudioContext.
function to16kMono(frames, srcRate) {
  return new Promise(function (resolve, reject) {
    const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OC) { reject(new Error('Web Audio offline rendering unavailable')); return; }
    const dur = frames.length / srcRate;
    const outLen = Math.max(1, Math.ceil(dur * 16000));
    const off = new OC(1, outLen, 16000);
    const buf = off.createBuffer(1, frames.length, srcRate);
    buf.copyToChannel(frames, 0);
    const src = off.createBufferSource();
    src.buffer = buf;
    src.connect(off.destination);
    src.start();
    off.startRendering().then(function (rendered) {
      resolve(rendered.getChannelData(0));
    }).catch(reject);
  });
}

// Minimal RIFF/WAVE encoder: 16-bit PCM mono.
function encodeWav16(samples, rate) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  function ws(o, s) { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
  ws(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  ws(8, 'WAVE');
  ws(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);          // PCM
  v.setUint16(22, 1, true);          // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  ws(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  let o = 44;
  for (let i = 0; i < samples.length; i++, o += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buf;
}

/* ---------- transcript insertion ---------- */

function insertText(session, text) {
  // Re-query: a re-render may have replaced the element while we recorded.
  let el = document.contains(session.el) ? session.el : resolveEl(session.path);
  if (el && (el.dataset.rich != null || el.dataset.txt != null)) {
    // Keep the user's selection if it's inside the field; else append at end.
    const sel = window.getSelection();
    if (!sel.rangeCount || !el.contains(sel.anchorNode)) caretToEnd(el);
    // Space-separate from existing text unless we're at a clean boundary.
    const cur = el.textContent || '';
    if (cur.length && !/\s$/.test(cur) && !/^\s/.test(text)) text = ' ' + text;
    el.focus();
    // Fires `input`, which ui/inputs.js routes into state + save + undo.
    document.execCommand('insertText', false, text);
    lastPath = session.path;
  } else {
    // Field no longer on screen (tab switched mid-dictation): append in state.
    appendToState(session.path, text);
  }
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  toast('Dictated ' + words + ' word' + (words === 1 ? '' : 's'));
}

function appendToState(path, text) {
  const ks = path.split('.');
  let o = state.S;
  for (let i = 0; i < ks.length - 1; i++) { if (o == null) return; o = o[ks[i]]; }
  const key = ks[ks.length - 1];
  const cur = o == null ? '' : String(o[key] == null ? '' : o[key]);
  o[key] = cur ? cur.replace(/\s+$/, '') + ' ' + text : text;
  changed();
}

/* ---------- speech model (one-time download) ---------- */

async function ensureModel() {
  let st;
  try { st = await invoke('dictate_status'); }
  catch (e) { toast('Dictation backend unavailable: ' + (e && e.message || e)); return false; }
  if (st.present) return true;
  return await downloadModel(st);
}

function downloadModel(st) {
  return new Promise(function (resolve) {
    const mb = (st.expected / 1048576).toFixed(0);
    const dlg = document.createElement('dialog');
    dlg.innerHTML =
      '<div class="dlg-h"><span>Speech model needed</span></div>' +
      '<div class="dlg-b"><p>Dictation runs entirely on this device, but it needs a one-time ' +
      'speech-model download (~' + mb + ' MB). After that it works offline, forever. ' +
      'If your network blocks the download, copy ggml-tiny.en.bin into the app\'s data/models folder yourself.</p>' +
      '<div class="pbar"><i></i></div><p class="note" id="dlNote"></p>' +
      '<div class="row"><button class="btn primary" id="dlGo">Download now</button>' +
      '<button class="btn ghost" data-close>Not now</button></div></div>';
    document.body.appendChild(dlg);
    const bar = dlg.querySelector('.pbar > i');
    const note = dlg.querySelector('#dlNote');
    let settled = false;

    function finish(ok) {
      if (settled) return;
      settled = true;
      if (unlistenProgress) { unlistenProgress(); unlistenProgress = null; }
      dlg.remove();
      resolve(ok);
    }

    // Listen as soon as the dialog is up — no missed early progress events.
    // If the dialog closes before listen() resolves, finish() has already run
    // with unlistenProgress still null; the .then below then removes the
    // listener itself instead of leaking it onto a detached dialog.
    listen('dictate-progress', function (e) {
      const d = e.payload || {};
      if (d.phase !== 'download') return;
      bar.style.width = (d.pct || 0) + '%';
      note.textContent = 'Downloading… ' + (d.pct || 0) + '%  (' +
        ((d.received || 0) / 1048576).toFixed(1) + ' / ' + ((d.total || 0) / 1048576).toFixed(1) + ' MB)';
    }).then(function (un) {
      if (settled) { un(); return; }   // dialog already closed — drop it now
      unlistenProgress = un;
    });

    dlg.querySelector('[data-close]').addEventListener('click', function () { finish(false); });
    dlg.addEventListener('cancel', function (e) { e.preventDefault(); finish(false); });
    dlg.querySelector('#dlGo').addEventListener('click', function () {
      dlg.querySelector('#dlGo').disabled = true;
      note.textContent = 'Downloading…';
      invoke('dictate_download')
        .then(function () { toast('Speech model installed — dictation is ready'); finish(true); })
        .catch(function (err) {
          note.textContent = 'Download failed: ' + (err && err.message || err) +
            ' — check the connection and try again.';
          dlg.querySelector('#dlGo').disabled = false;
        });
    });
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  });
}
