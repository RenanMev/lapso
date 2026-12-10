use std::collections::HashMap;

use reqwest::multipart::{Form, Part};
use serde::Deserialize;

use crate::ai::{client, origin_of, send, AiResponse};

const SAMPLE_RATE: u32 = 16_000;

#[derive(Deserialize)]
pub struct TranscriptionRequest {
    url: String,
    fields: HashMap<String, String>,
    key: Option<String>,
}

fn wav(samples: &[i16]) -> Vec<u8> {
    let data = samples.len() as u32 * 2;
    let mut out = Vec::with_capacity(44 + data as usize);
    out.extend(b"RIFF");
    out.extend((36 + data).to_le_bytes());
    out.extend(b"WAVEfmt ");
    out.extend(16u32.to_le_bytes());
    out.extend(1u16.to_le_bytes());
    out.extend(1u16.to_le_bytes());
    out.extend(SAMPLE_RATE.to_le_bytes());
    out.extend((SAMPLE_RATE * 2).to_le_bytes());
    out.extend(2u16.to_le_bytes());
    out.extend(16u16.to_le_bytes());
    out.extend(b"data");
    out.extend(data.to_le_bytes());
    out.extend(samples.iter().flat_map(|s| s.to_le_bytes()));
    out
}

async fn transcribe(req: TranscriptionRequest, samples: &[i16]) -> Result<AiResponse, String> {
    origin_of(&req.url)?;
    let file = Part::bytes(wav(samples)).file_name("audio.wav").mime_str("audio/wav").map_err(|e| e.to_string())?;
    let form = req.fields.into_iter().fold(Form::new(), |form, (name, value)| form.text(name, value));
    send(client().post(&req.url).multipart(form.part("file", file)), &req.url, req.key, "bearer").await
}

#[tauri::command]
pub async fn test_transcription(req: TranscriptionRequest) -> Result<AiResponse, String> {
    transcribe(req, &[0; SAMPLE_RATE as usize]).await
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;

    use super::*;

    #[test]
    fn wav_tem_cabecalho_e_amostras() {
        let out = wav(&[1, -1]);
        assert_eq!(out.len(), 48);
        assert_eq!(&out[..4], b"RIFF");
        assert_eq!(out[4..8], 40u32.to_le_bytes());
        assert_eq!(out[24..28], 16_000u32.to_le_bytes());
        assert_eq!(out[40..44], 4u32.to_le_bytes());
        assert_eq!(out[44..], [1, 0, 255, 255]);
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
        let res = transcribe(TranscriptionRequest { url, fields, key: Some("k".into()) }, &[0; 4]).await.unwrap();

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
