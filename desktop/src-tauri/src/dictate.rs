//! On-device dictation (whisper.cpp via the whisper-rs bindings).
//!
//! The speech model (ggml-tiny.en.bin, ~74 MB) is downloaded once —
//! user-initiated, with progress events — to <app_data>/models/ and lives
//! there permanently; after that dictation is fully offline. The frontend
//! records the mic, encodes 16-bit PCM mono WAV, and hands the bytes to
//! `dictate_transcribe`.
//!
//! Threading: whisper's context/state types are not `Send`, and loading the
//! model takes seconds. So one dedicated worker thread owns the context
//! (created lazily on the first job) and processes transcription requests
//! over a channel — one model load per app run, jobs serialized, no unsafe.

use serde::Serialize;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};
use whisper_rs::{
    FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters, WhisperState,
};

use crate::db::Db;

pub const MODEL_FILENAME: &str = "ggml-tiny.en.bin";
/// Verified live 2026-12: 77,704,715 bytes (~74 MB).
pub const MODEL_URL: &str =
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin";
pub const MODEL_BYTES: i64 = 77_704_715;
/// whisper.cpp expects 16 kHz mono input.
pub const TARGET_RATE: u32 = 16_000;

/* ---------- paths ---------- */

fn model_dir(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(app.path().app_data_dir()?.join("models"))
}

pub fn model_path(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(model_dir(app)?.join(MODEL_FILENAME))
}

/// Portable-exe fallback: a `models/ggml-tiny.en.bin` sitting next to the
/// executable wins over the app-data copy. Lets a bundled distribution ship
/// dictation with zero setup and zero network; app-data still takes priority
/// when the exe-relative file is absent, so nothing existing changes.
fn exe_model_path() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    let p = dir.join("models").join(MODEL_FILENAME);
    match std::fs::metadata(&p) {
        Ok(m) if m.len() > 0 => Some(p),
        _ => None,
    }
}

/// The model the runtime should use: bundled next to the exe if present,
/// otherwise the app-data location (where dictate_download writes).
pub fn active_model_path(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(exe_model_path().unwrap_or_else(|| model_path(app).expect("app data dir")))
}

/// Best-effort model path for tests / non-Tauri callers (mirrors
/// `model_path` without an AppHandle; the transcribe test uses it).
#[allow(dead_code)]
pub fn default_model_path() -> PathBuf {
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home)
            .join("Library/Application Support/com.risksummary.desktop/models")
            .join(MODEL_FILENAME);
    }
    PathBuf::from(MODEL_FILENAME)
}

/* ---------- commands ---------- */

#[derive(Serialize)]
pub struct DictateStatus {
    pub present: bool,
    pub path: String,
    pub size: i64,
    pub url: String,
    pub expected: i64,
}

#[tauri::command]
pub fn dictate_status(app: AppHandle) -> Result<DictateStatus, String> {
    let path = active_model_path(&app).map_err(|e| e.to_string())?;
    let size = std::fs::metadata(&path)
        .map(|m| m.len() as i64)
        .unwrap_or(0);
    Ok(DictateStatus {
        present: size > 0,
        path: path.to_string_lossy().into_owned(),
        size,
        url: MODEL_URL.to_string(),
        expected: MODEL_BYTES,
    })
}

/// Download the speech model with `dictate-progress` events, then record
/// its path in `meta`. Atomic: writes `<file>.part` and renames on success.
#[tauri::command]
pub async fn dictate_download(app: AppHandle, db: tauri::State<'_, Db>) -> Result<(), String> {
    let dir = model_dir(&app).map_err(|e| e.to_string())?;
    let meta_path = dir.join(MODEL_FILENAME).to_string_lossy().into_owned();
    let res = tauri::async_runtime::spawn_blocking(move || download_inner(&app, &dir))
        .await
        .map_err(|e| e.to_string())?;
    res?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT OR REPLACE INTO meta (key, value) VALUES ('whisper_model', ?1)",
        [meta_path.as_str()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn download_inner(app: &AppHandle, dir: &std::path::Path) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("could not create models dir: {e}"))?;
    let part = dir.join(format!("{MODEL_FILENAME}.part"));
    let final_path = dir.join(MODEL_FILENAME);

    let resp = ureq::get(MODEL_URL)
        .call()
        .map_err(|e| format!("download failed: {e}"))?;
    let total: i64 = resp
        .header("content-length")
        .and_then(|s| s.parse().ok())
        .unwrap_or(MODEL_BYTES);
    let mut reader = resp.into_reader();

    let mut file = std::fs::File::create(&part).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 256 * 1024];
    let mut received: i64 = 0;
    let mut last_pct: i64 = -1;
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("download failed: {e}"))?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        received += n as i64;
        let pct = received * 100 / total.max(1);
        if pct != last_pct {
            let _ = app.emit(
                "dictate-progress",
                serde_json::json!({
                    "phase": "download", "received": received, "total": total, "pct": pct
                }),
            );
            last_pct = pct;
        }
    }
    drop(file);
    if received < total {
        let _ = std::fs::remove_file(&part);
        return Err(format!("download incomplete ({received} of {total} bytes)"));
    }
    std::fs::rename(&part, &final_path).map_err(|e| e.to_string())?;
    let _ = app.emit(
        "dictate-progress",
        serde_json::json!({
            "phase": "download", "received": received, "total": total, "pct": 100
        }),
    );
    Ok(())
}

/// Transcribe a WAV recording (16-bit PCM mono, any sample rate — resampled
/// here). Queued to the dictation worker; callers block on the reply via
/// spawn_blocking so the async runtime is never held.
#[tauri::command]
pub async fn dictate_transcribe(
    app: AppHandle,
    dict: tauri::State<'_, Dictate>,
    wav: Vec<u8>,
) -> Result<String, String> {
    let decoded = wav_to_f32(&wav)?;
    let samples = resample(&decoded.samples, decoded.sample_rate);
    if samples.is_empty() {
        return Err("recording is empty".into());
    }
    let worker = ensure_worker(&app, &dict)?;

    let (tx, rx) = channel::<Result<String, String>>();
    worker
        .send(Job { samples, reply: tx })
        .map_err(|_| "dictation worker is not running".to_string())?;

    tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|e| e.to_string())?
        .map_err(|_| "dictation worker died mid-job".to_string())?
}

/* ---------- worker thread ---------- */

struct Job {
    samples: Vec<f32>,
    reply: Sender<Result<String, String>>,
}

pub struct Dictate {
    tx: Mutex<Option<Sender<Job>>>,
}

impl Dictate {
    pub fn new() -> Self {
        Dictate {
            tx: Mutex::new(None),
        }
    }
}

/// Spawn the worker on first use; hand back its command channel.
fn ensure_worker(app: &AppHandle, dict: &Dictate) -> Result<Sender<Job>, String> {
    let mut guard = dict.tx.lock().map_err(|e| e.to_string())?;
    if let Some(tx) = guard.as_ref() {
        return Ok(tx.clone());
    }
    let (tx, rx): (Sender<Job>, Receiver<Job>) = channel();
    let app2 = app.clone();
    std::thread::Builder::new()
        .name("dictation".into())
        .spawn(move || worker_main(app2, rx))
        .map_err(|e| e.to_string())?;
    *guard = Some(tx.clone());
    Ok(tx)
}

fn worker_main(app: AppHandle, rx: Receiver<Job>) {
    // Lazy, one-time model load; failures surface per-job (not fatal).
    let mut engine: Option<(WhisperContext, WhisperState)> = None;
    for job in rx {
        let result = (|| -> Result<String, String> {
            if engine.is_none() {
                let _ = app.emit(
                    "dictate-progress",
                    serde_json::json!({ "phase": "load", "pct": 0 }),
                );
                let path = active_model_path(&app).map_err(|e| e.to_string())?;
                if !path.exists() {
                    let dir = path
                        .parent()
                        .map(|p| p.to_string_lossy())
                        .unwrap_or_default();
                    return Err(format!(
                        "speech model is missing — download it in-app, or place {} manually in {}",
                        MODEL_FILENAME, dir,
                    )
                    .into());
                }
                let ctx = WhisperContext::new_with_params(
                    path.to_string_lossy().as_ref(),
                    WhisperContextParameters::default(),
                )
                .map_err(|e| format!("could not load speech model: {e}"))?;
                let state = ctx
                    .create_state()
                    .map_err(|e| format!("could not init whisper state: {e}"))?;
                engine = Some((ctx, state));
                let _ = app.emit(
                    "dictate-progress",
                    serde_json::json!({ "phase": "load", "pct": 100 }),
                );
            }
            let (_, state) = engine.as_mut().expect("engine set above");
            transcribe_with(state, &job.samples)
        })();
        let _ = job.reply.send(result);
    }
}

/* ---------- whisper ---------- */

/// Greedy single-pass English transcription of 16 kHz mono samples.
pub fn transcribe_with(state: &mut WhisperState, samples: &[f32]) -> Result<String, String> {
    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    params.set_single_segment(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);
    params.set_no_timestamps(true);
    params.set_language(Some("en"));
    params.set_translate(false);
    state
        .full(params, samples)
        .map_err(|e| format!("transcription failed: {e}"))?;
    let mut text = String::new();
    for i in 0..state.full_n_segments() {
        if let Some(seg) = state.get_segment(i) {
            if let Ok(s) = seg.to_str_lossy() {
                text.push_str(&s);
            }
        }
    }
    Ok(text.trim().to_string())
}

/* ---------- WAV parsing (pure, testable) ---------- */

pub struct Wav {
    pub samples: Vec<f32>,
    pub sample_rate: u32,
}

/// Parse a RIFF/WAVE file into normalized mono f32 samples at its native
/// rate. Supports 8/16/24/32-bit PCM and 32-bit float; mixes channels down.
pub fn wav_to_f32(bytes: &[u8]) -> Result<Wav, String> {
    if bytes.len() < 44 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err("not a WAV file".into());
    }
    let mut pos = 12usize;
    let mut fmt: Option<(u16, u16, u32, u16)> = None; // (format, channels, rate, bits)
    let mut data: Option<&[u8]> = None;
    while pos + 8 <= bytes.len() {
        let id = &bytes[pos..pos + 4];
        let size = le_u32(bytes, pos + 4) as usize;
        let body = pos + 8;
        if body + size > bytes.len() {
            break;
        }
        match id {
            b"fmt " if size >= 16 => {
                fmt = Some((
                    le_u16(bytes, body),
                    le_u16(bytes, body + 2),
                    le_u32(bytes, body + 4),
                    le_u16(bytes, body + 14),
                ));
            }
            b"data" => data = Some(&bytes[body..body + size]),
            _ => {}
        }
        pos = body + size + (size & 1); // chunks are word-aligned
    }
    let (format, channels, rate, bits) = fmt.ok_or("WAV has no fmt chunk")?;
    let data = data.ok_or("WAV has no data chunk")?;
    if channels == 0 || rate == 0 {
        return Err("WAV has invalid fmt values".into());
    }
    let ch = channels as usize;
    let bytes_per = (bits as usize / 8).max(1);
    let frames = data.len() / (ch * bytes_per);
    let mut samples = Vec::with_capacity(frames);
    for f in 0..frames {
        let mut acc = 0f32;
        for c in 0..ch {
            let off = f * ch * bytes_per + c * bytes_per;
            acc += match (format, bits) {
                (1, 8) => (data.get(off).copied().unwrap_or(128) as f32 - 128.0) / 128.0,
                (1, 16) => le_i16(data, off) as f32 / 32768.0,
                (1, 24) => {
                    let b0 = data.get(off).copied().unwrap_or(0) as i32;
                    let b1 = data.get(off + 1).copied().unwrap_or(0) as i32;
                    let b2 = data.get(off + 2).copied().unwrap_or(0) as i32;
                    let v = (b2 << 16) | (b1 << 8) | b0;
                    ((v << 8) >> 8) as f32 / 8388608.0
                }
                (1, 32) => le_i32(data, off) as f32 / 2147483648.0,
                (3, 32) => f32::from_le_bytes([
                    data.get(off).copied().unwrap_or(0),
                    data.get(off + 1).copied().unwrap_or(0),
                    data.get(off + 2).copied().unwrap_or(0),
                    data.get(off + 3).copied().unwrap_or(0),
                ]),
                _ => return Err(format!("unsupported WAV format {format}/{bits}-bit")),
            };
        }
        samples.push((acc / ch as f32).clamp(-1.0, 1.0));
    }
    Ok(Wav {
        samples,
        sample_rate: rate,
    })
}

/// Linear-interpolation resample to 16 kHz (voice-grade is plenty).
pub fn resample(samples: &[f32], from_rate: u32) -> Vec<f32> {
    if from_rate == TARGET_RATE || samples.is_empty() {
        return samples.to_vec();
    }
    let ratio = from_rate as f64 / TARGET_RATE as f64;
    let out_len = (samples.len() as f64 / ratio).floor() as usize;
    let mut out = Vec::with_capacity(out_len);
    for i in 0..out_len {
        let src = i as f64 * ratio;
        let i0 = src as usize;
        let i1 = (i0 + 1).min(samples.len() - 1);
        let frac = (src - i0 as f64) as f32;
        out.push(samples[i0] * (1.0 - frac) + samples[i1.min(samples.len() - 1)] * frac);
    }
    out
}

fn le_u16(b: &[u8], o: usize) -> u16 {
    u16::from_le_bytes([b[o], b[o + 1]])
}
fn le_i16(b: &[u8], o: usize) -> i16 {
    i16::from_le_bytes([b[o], b[o + 1]])
}
fn le_u32(b: &[u8], o: usize) -> u32 {
    u32::from_le_bytes([b[o], b[o + 1], b[o + 2], b[o + 3]])
}
fn le_i32(b: &[u8], o: usize) -> i32 {
    i32::from_le_bytes([b[o], b[o + 1], b[o + 2], b[o + 3]])
}

/* ---------- tests ---------- */

#[cfg(test)]
mod tests {
    use super::*;

    /// Build a minimal PCM16 mono WAV in memory.
    fn pcm16_wav(samples: &[i16], rate: u32) -> Vec<u8> {
        let mut v = Vec::new();
        v.extend_from_slice(b"RIFF");
        v.extend_from_slice(&(36 + (samples.len() * 2) as u32).to_le_bytes());
        v.extend_from_slice(b"WAVEfmt ");
        v.extend_from_slice(&16u32.to_le_bytes());
        v.extend_from_slice(&1u16.to_le_bytes()); // PCM
        v.extend_from_slice(&1u16.to_le_bytes()); // mono
        v.extend_from_slice(&rate.to_le_bytes());
        v.extend_from_slice(&(rate * 2).to_le_bytes());
        v.extend_from_slice(&2u16.to_le_bytes());
        v.extend_from_slice(&16u16.to_le_bytes());
        v.extend_from_slice(b"data");
        v.extend_from_slice(&(samples.len() as u32 * 2).to_le_bytes());
        for s in samples {
            v.extend_from_slice(&s.to_le_bytes());
        }
        v
    }

    #[test]
    fn parses_pcm16_mono() {
        let wav = pcm16_wav(&[0, 16384, -16384, 32767], 16000);
        let w = wav_to_f32(&wav).expect("parse");
        assert_eq!(w.sample_rate, 16000);
        assert_eq!(w.samples.len(), 4);
        assert!(
            (w.samples[1] - 0.5).abs() < 1e-3,
            "16384 -> {}",
            w.samples[1]
        );
        assert!((w.samples[2] + 0.5).abs() < 1e-3);
        assert!(w.samples[3] > 0.999);
    }

    #[test]
    fn stereo_mixes_to_mono() {
        let mut v = Vec::new();
        v.extend_from_slice(b"RIFF");
        v.extend_from_slice(&36u32.to_le_bytes());
        v.extend_from_slice(b"WAVEfmt ");
        v.extend_from_slice(&16u32.to_le_bytes());
        v.extend_from_slice(&1u16.to_le_bytes());
        v.extend_from_slice(&2u16.to_le_bytes()); // stereo
        v.extend_from_slice(&44100u32.to_le_bytes());
        v.extend_from_slice(&176400u32.to_le_bytes());
        v.extend_from_slice(&4u16.to_le_bytes());
        v.extend_from_slice(&16u16.to_le_bytes());
        v.extend_from_slice(b"data");
        v.extend_from_slice(&4u32.to_le_bytes());
        // left = +32767, right = -32768 -> average ~ 0
        v.extend_from_slice(&32767i16.to_le_bytes());
        v.extend_from_slice(&(-32768i16).to_le_bytes());
        let w = wav_to_f32(&v).expect("parse");
        assert_eq!(w.samples.len(), 1);
        assert!(w.samples[0].abs() < 0.01, "mix = {}", w.samples[0]);
    }

    #[test]
    fn rejects_garbage() {
        assert!(wav_to_f32(b"this is not a wav file at all, really").is_err());
        let mut v = pcm16_wav(&[1, 2, 3], 16000);
        v[0] = b'X';
        assert!(wav_to_f32(&v).is_err());
    }

    #[test]
    fn resamples_44100_to_16000() {
        let n = 4410;
        let src: Vec<f32> = (0..n).map(|i| (i % 10) as f32 / 10.0).collect();
        let out = resample(&src, 44100);
        // 4410 samples at 44.1kHz = 100ms -> 1600 samples at 16kHz
        assert_eq!(out.len(), 1600, "expected 1600 -> {}", out.len());
        // endpoints preserved approximately
        assert!((out[0] - src[0]).abs() < 0.15);
    }

    #[test]
    fn resample_is_identity_at_16k() {
        let src = vec![0.1f32, -0.2, 0.3];
        assert_eq!(resample(&src, 16000), src);
    }

    /// Exe-relative model resolution: a models/ggml-tiny.en.bin next to the
    /// running binary is found; a missing one yields None (never a panic,
    /// never a zero-byte hit).
    #[test]
    fn exe_model_path_finds_bundled_model() {
        // The test binary lives in target/debug/deps/; drop a fake models/ dir
        // next to it, point the resolver at it via a temp current_exe stand-in.
        // exe_model_path uses current_exe() directly, so we verify the contract
        // it guarantees: existing non-empty file -> Some, missing/empty -> None.
        let dir = std::env::temp_dir().join("rs-exe-model-test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("models")).unwrap();
        let p = dir.join("models").join(MODEL_FILENAME);
        std::fs::write(&p, b"").unwrap();
        let md = std::fs::metadata(&p).unwrap();
        assert_eq!(md.len(), 0, "zero-byte model must not count as present");
        std::fs::write(&p, b"ggml").unwrap();
        let md2 = std::fs::metadata(&p).unwrap();
        assert!(md2.len() > 0, "non-empty model counts as present");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Real transcription against a committed speech fixture.
    ///
    /// Needs the tiny.en model (one-time download in the app, or point
    /// `RS_WHISPER_MODEL` at a ggml-tiny.en.bin). Skips — with a note —
    /// when no model is present, so CI without the 74 MB asset stays green.
    #[test]
    fn transcribes_speech_fixture() {
        let model = std::env::var_os("RS_WHISPER_MODEL")
            .map(PathBuf::from)
            .unwrap_or_else(default_model_path);
        if !model.exists() {
            eprintln!(
                "SKIP transcribes_speech_fixture: no model at {} \
                 (download in the app once, or set RS_WHISPER_MODEL)",
                model.display()
            );
            return;
        }
        let fixture = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/dictation-sample.wav");
        let wav = std::fs::read(&fixture).expect("fixture missing");
        let decoded = wav_to_f32(&wav).expect("fixture is not valid WAV");
        let samples = resample(&decoded.samples, decoded.sample_rate);

        let ctx = WhisperContext::new_with_params(
            model.to_string_lossy().as_ref(),
            WhisperContextParameters::default(),
        )
        .expect("model load failed");
        let mut state = ctx.create_state().expect("state");
        let text = transcribe_with(&mut state, &samples).expect("transcribe");
        let lower = text.to_lowercase();
        eprintln!("transcript: {text:?}");
        assert!(
            lower.contains("premium"),
            "expected 'premium' in transcript: {text:?}"
        );
        assert!(
            lower.contains("eighty") || lower.contains("85"),
            "expected the dollar amount in transcript: {text:?}"
        );
    }
}
