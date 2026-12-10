use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Device, ErrorKind, FromSample, SampleFormat, SizedSample, Stream};
use reqwest::multipart::{Form, Part};
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, Manager};

use crate::ai::{client, origin_of, send, AiResponse};

const SAMPLE_RATE: u32 = 16_000;
const MAX_SECONDS: usize = 120;
const LEVEL_EVERY: Duration = Duration::from_millis(80);
const SILENCE: i16 = 64;

#[derive(Default)]
pub struct Recorder(Mutex<Slot>);

#[derive(Default)]
enum Slot {
    #[default]
    Empty,
    Live {
        stream: Stream,
        rate: u32,
        heard: Arc<Mutex<Heard>>,
    },
    Done(Arc<Audio>),
}

#[derive(Default)]
struct Heard {
    samples: Vec<f32>,
    peak: f32,
    lost: bool,
}

struct Audio {
    samples: Vec<i16>,
    rate: u32,
}

impl Audio {
    fn new(samples: &[f32], rate: u32) -> Self {
        let out_rate = rate.min(SAMPLE_RATE);
        let step = rate as f64 / out_rate as f64;
        let len = (samples.len() as f64 / step) as usize;
        let at = |i: usize| (i as f64 * step) as usize;
        let samples = (0..len)
            .map(|i| {
                let part = &samples[at(i)..at(i + 1).clamp(at(i) + 1, samples.len())];
                (part.iter().sum::<f32>() / part.len() as f32 * i16::MAX as f32) as i16
            })
            .collect();
        Self { samples, rate: out_rate }
    }

    fn is_silent(&self) -> bool {
        self.samples.len() < self.rate as usize * 3 / 10 || self.samples.iter().all(|s| s.saturating_abs() < SILENCE)
    }
}

#[derive(Serialize)]
pub struct Microphone {
    id: String,
    name: String,
}

#[derive(Deserialize)]
pub struct TranscriptionRequest {
    id: String,
    url: String,
    fields: HashMap<String, String>,
    key: Option<String>,
}

fn listen<T: SizedSample>(device: &Device, rate: cpal::StreamConfig, heard: &Arc<Mutex<Heard>>) -> Result<Stream, cpal::Error>
where
    f32: FromSample<T>,
{
    let channels = rate.channels.max(1) as usize;
    let max = rate.sample_rate as usize * MAX_SECONDS;
    let (input, failed) = (heard.clone(), heard.clone());
    let stream = device.build_input_stream(
        rate,
        move |data: &[T], _: &cpal::InputCallbackInfo| {
            let mut heard = input.lock().unwrap();
            for frame in data.chunks(channels) {
                if heard.samples.len() >= max {
                    break;
                }
                let mono = frame.iter().map(|s| f32::from_sample_(*s)).sum::<f32>() / frame.len() as f32;
                heard.samples.push(mono);
                heard.peak = heard.peak.max(mono.abs());
            }
        },
        move |e| {
            eprintln!("microfone: {e}");
            if matches!(e.kind(), ErrorKind::DeviceNotAvailable | ErrorKind::StreamInvalidated) {
                failed.lock().unwrap().lost = true;
            }
        },
        None,
    )?;
    stream.play()?;
    Ok(stream)
}

fn open(device: &Device) -> Result<Slot, String> {
    let config = device.default_input_config().map_err(|e| e.to_string())?;
    let samples = Vec::with_capacity(config.sample_rate() as usize * MAX_SECONDS);
    let heard = Arc::new(Mutex::new(Heard { samples, ..Default::default() }));
    let run = match config.sample_format() {
        SampleFormat::F32 => listen::<f32>,
        SampleFormat::I16 => listen::<i16>,
        SampleFormat::I32 => listen::<i32>,
        SampleFormat::U8 => listen::<u8>,
        other => return Err(format!("formato {other} não suportado")),
    };
    let mut input = config.config();
    if cfg!(windows) {
        input.buffer_size = cpal::BufferSize::Fixed(input.sample_rate / 5);
    }
    let stream = run(device, input, &heard).map_err(|e| e.to_string())?;
    Ok(Slot::Live { stream, rate: config.sample_rate(), heard })
}

pub fn stop(app: &AppHandle, reason: &str) {
    let recorder = app.state::<Recorder>();
    let mut slot = recorder.0.lock().unwrap();
    match std::mem::take(&mut *slot) {
        Slot::Live { stream, rate, heard } => {
            drop(stream);
            *slot = Slot::Done(Arc::new(Audio::new(&heard.lock().unwrap().samples, rate)));
            let _ = app.emit_to("capture", "voice:stopped", reason);
        }
        other => *slot = other,
    }
}

#[tauri::command(async)]
pub fn list_microphones() -> Vec<Microphone> {
    let Ok(devices) = cpal::default_host().input_devices() else { return Vec::new() };
    devices
        .filter_map(|d| Some(Microphone { id: d.id().ok()?.to_string(), name: d.description().ok()?.name().to_string() }))
        .collect()
}

#[tauri::command(async)]
pub fn start_recording(app: AppHandle, mic: Option<String>, on_level: Channel<f32>) -> Result<(), String> {
    let recorder = app.state::<Recorder>();
    *recorder.0.lock().unwrap() = Slot::Empty;

    let host = cpal::default_host();
    let chosen = mic.and_then(|id| host.device_by_id(&id.parse().ok()?));
    let live = chosen
        .ok_or_else(|| "microfone não encontrado".to_string())
        .and_then(|d| open(&d))
        .or_else(|_| open(&host.default_input_device().ok_or("nenhum microfone")?))
        .inspect_err(|e| eprintln!("microfone: {e}"))?;
    let Slot::Live { rate, heard, .. } = &live else { return Ok(()) };
    let (max, heard) = (*rate as usize * MAX_SECONDS, heard.clone());
    *recorder.0.lock().unwrap() = live;

    let visible = app.get_webview_window("capture").is_some_and(|w| w.is_visible().unwrap_or(false));
    if !visible {
        stop(&app, "hidden");
        return Ok(());
    }
    std::thread::spawn(move || {
        while Arc::strong_count(&heard) > 1 {
            std::thread::sleep(LEVEL_EVERY);
            let (level, lost, full) = {
                let mut h = heard.lock().unwrap();
                (std::mem::take(&mut h.peak), h.lost, h.samples.len() >= max)
            };
            if lost || full {
                return stop(&app, if lost { "device" } else { "limit" });
            }
            let _ = on_level.send(level);
        }
    });
    Ok(())
}

#[tauri::command(async)]
pub fn stop_recording(app: AppHandle) {
    stop(&app, "asked");
}

#[tauri::command(async)]
pub fn discard_recording(recorder: tauri::State<'_, Recorder>) {
    *recorder.0.lock().unwrap() = Slot::Empty;
}

#[tauri::command]
pub async fn transcribe_recording(recorder: tauri::State<'_, Recorder>, req: TranscriptionRequest) -> Result<AiResponse, String> {
    let audio = match &*recorder.0.lock().unwrap() {
        Slot::Done(audio) if !audio.is_silent() => audio.clone(),
        _ => return Err("silent".into()),
    };
    transcribe(req, &audio).await
}

fn wav(Audio { samples, rate }: &Audio) -> Vec<u8> {
    let data = samples.len() as u32 * 2;
    let mut out = Vec::with_capacity(44 + data as usize);
    out.extend(b"RIFF");
    out.extend((36 + data).to_le_bytes());
    out.extend(b"WAVEfmt ");
    out.extend(16u32.to_le_bytes());
    out.extend(1u16.to_le_bytes());
    out.extend(1u16.to_le_bytes());
    out.extend(rate.to_le_bytes());
    out.extend((rate * 2).to_le_bytes());
    out.extend(2u16.to_le_bytes());
    out.extend(16u16.to_le_bytes());
    out.extend(b"data");
    out.extend(data.to_le_bytes());
    out.extend(samples.iter().flat_map(|s| s.to_le_bytes()));
    out
}

async fn transcribe(req: TranscriptionRequest, audio: &Audio) -> Result<AiResponse, String> {
    origin_of(&req.url)?;
    let file = Part::bytes(wav(audio)).file_name("audio.wav").mime_str("audio/wav").map_err(|e| e.to_string())?;
    let form = req.fields.into_iter().fold(Form::new(), |form, (name, value)| form.text(name, value));
    let post = client().post(&req.url).multipart(form.part("file", file));
    send(&req.id, post, &req.url, req.key, "bearer").await
}

#[tauri::command]
pub async fn test_transcription(req: TranscriptionRequest) -> Result<AiResponse, String> {
    transcribe(req, &Audio { samples: vec![0; SAMPLE_RATE as usize], rate: SAMPLE_RATE }).await
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;

    use super::*;

    #[test]
    fn wav_tem_cabecalho_e_amostras() {
        let out = wav(&Audio { samples: vec![1, -1], rate: 16_000 });
        assert_eq!(out.len(), 48);
        assert_eq!(&out[..4], b"RIFF");
        assert_eq!(out[4..8], 40u32.to_le_bytes());
        assert_eq!(out[24..28], 16_000u32.to_le_bytes());
        assert_eq!(out[40..44], 4u32.to_le_bytes());
        assert_eq!(out[44..], [1, 0, 255, 255]);
    }

    #[test]
    fn reduz_o_audio_para_16_khz() {
        let loud = Audio::new(&[0.5; 48_000], 48_000);
        assert_eq!((loud.samples.len(), loud.rate), (16_000, 16_000));
        assert!(loud.samples.iter().all(|s| *s == (0.5 * i16::MAX as f32) as i16));
        assert_eq!(Audio::new(&[0.5; 44_100], 44_100).samples.len(), 16_000);
        assert_eq!(Audio::new(&[0.5; 8_000], 8_000).rate, 8_000);
        assert!(Audio::new(&[], 48_000).samples.is_empty());
    }

    #[test]
    fn nao_envia_silencio_nem_toque_sem_querer() {
        assert!(Audio::new(&[0.0; 48_000], 48_000).is_silent());
        assert!(Audio::new(&[0.5; 4_800], 48_000).is_silent());
        assert!(!Audio::new(&[0.05; 48_000], 48_000).is_silent());
    }

    #[tokio::test]
    async fn envia_o_audio_os_campos_e_a_chave() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/v1/audio/transcriptions", server.local_addr().unwrap());
        let received = std::thread::spawn(move || {
            let (mut socket, _) = server.accept().unwrap();
            let mut all = Vec::new();
            let mut buf = [0; 4096];
            loop {
                let n = socket.read(&mut buf).unwrap();
                all.extend(&buf[..n]);
                if n == 0 || all.ends_with(b"--\r\n") {
                    break;
                }
            }
            socket.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 13\r\n\r\n{\"text\":\"oi\"}").unwrap();
            String::from_utf8_lossy(&all).into_owned()
        });
        let fields = HashMap::from([("model".into(), "m1".into()), ("language".into(), "pt".into())]);
        let res = transcribe(TranscriptionRequest { id: "audio".into(), url, fields, key: Some("k".into()) }, &Audio { samples: vec![0; 4], rate: 16_000 }).await.unwrap();

        let sent = received.join().unwrap();
        assert_eq!(res.status, 200);
        assert_eq!(res.body, r#"{"text":"oi"}"#);
        assert!(sent.starts_with("POST /v1/audio/transcriptions"));
        assert!(sent.to_lowercase().contains("authorization: bearer k"));
        for part in ["name=\"model\"\r\n\r\nm1", "name=\"language\"\r\n\r\npt", "filename=\"audio.wav\"", "audio/wav", "RIFF"] {
            assert!(sent.contains(part), "{part}");
        }
    }
}
