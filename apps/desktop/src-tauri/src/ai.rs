use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use reqwest::{redirect::Policy, Client, RequestBuilder, Url};
use serde::{Deserialize, Serialize};
use tokio::sync::Notify;

const SERVICE: &str = "app.lapso.desktop.ai";
static RUNNING: Mutex<BTreeMap<String, Arc<Notify>>> = Mutex::new(BTreeMap::new());

#[derive(Deserialize)]
pub struct AiRequest {
    id: String,
    url: String,
    headers: HashMap<String, String>,
    auth: String,
    body: Option<String>,
    key: Option<String>,
}

#[derive(Serialize)]
pub struct AiResponse {
    pub status: u16,
    pub body: String,
}

pub fn origin_of(url: &str) -> Result<String, String> {
    let url = Url::parse(url).map_err(|_| "endereço inválido".to_string())?;
    match url.scheme() {
        "http" | "https" if url.has_host() => Ok(url.origin().ascii_serialization()),
        _ => Err("endereço inválido".into()),
    }
}

async fn with_entry<T: Send + 'static>(
    url: &str,
    f: impl FnOnce(keyring::Entry) -> keyring::Result<T> + Send + 'static,
) -> Result<Option<T>, String> {
    let origin = origin_of(url)?;
    let result = tauri::async_runtime::spawn_blocking(move || f(keyring::Entry::new(SERVICE, &origin)?))
        .await
        .map_err(|e| e.to_string())?;
    match result {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

async fn load_key(url: &str) -> Result<Option<String>, String> {
    with_entry(url, |e| e.get_password()).await
}

fn mask(key: &str) -> String {
    let visible = (key.chars().count() / 4).min(6);
    key.chars().take(visible).chain("*".repeat(16).chars()).collect()
}

#[tauri::command]
pub async fn ai_key_hint(url: String) -> Result<Option<String>, String> {
    Ok(load_key(&url).await?.as_deref().map(mask))
}

#[tauri::command]
pub async fn set_ai_key(url: String, key: String) -> Result<(), String> {
    if key.is_empty() {
        with_entry(&url, |e| e.delete_credential()).await?;
    } else {
        with_entry(&url, move |e| e.set_password(&key)).await?;
    }
    Ok(())
}

pub fn client() -> &'static Client {
    static CLIENT: OnceLock<Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        Client::builder()
            .redirect(Policy::none())
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(60))
            .build()
            .expect("cliente HTTP")
    })
}

pub async fn send(id: &str, r: RequestBuilder, url: &str, key: Option<String>, auth: &str) -> Result<AiResponse, String> {
    let cancelled = Arc::new(Notify::new());
    RUNNING.lock().unwrap().insert(id.into(), cancelled.clone());
    let result = tokio::select! {
        result = receive(r, url, key, auth) => result,
        _ = cancelled.notified() => Err("cancelled".into()),
    };
    RUNNING.lock().unwrap().remove(id);
    result
}

#[tauri::command]
pub fn cancel_ai_request(id: String) {
    if let Some(request) = RUNNING.lock().unwrap().get(&id) {
        request.notify_one();
    }
}

fn describe(e: reqwest::Error) -> String {
    if e.is_timeout() && !e.is_connect() {
        return "timeout".into();
    }
    e.without_url().to_string()
}

async fn receive(r: RequestBuilder, url: &str, key: Option<String>, auth: &str) -> Result<AiResponse, String> {
    let key = match key.filter(|k| !k.is_empty()) {
        Some(k) => Some(k),
        None => load_key(url).await.unwrap_or_else(|e| {
            eprintln!("cofre de chaves indisponível: {e}");
            None
        }),
    };
    let r = match key {
        Some(key) if auth == "x-api-key" => r.header("x-api-key", key),
        Some(key) => r.bearer_auth(key),
        None => r,
    };

    let res = r.send().await.map_err(describe)?;
    let status = res.status().as_u16();
    let body = res.text().await.map_err(describe)?;
    Ok(AiResponse { status, body })
}

#[tauri::command]
pub async fn ai_request(req: AiRequest) -> Result<AiResponse, String> {
    origin_of(&req.url)?;
    let mut r = match req.body {
        Some(body) => client().post(&req.url).body(body),
        None => client().get(&req.url),
    };
    for (name, value) in &req.headers {
        r = r.header(name, value);
    }
    send(&req.id, r, &req.url, req.key, &req.auth).await
}

#[cfg(test)]
mod tests {
    use std::io::Read;
    use std::net::TcpListener;
    use std::time::Duration;

    use super::{cancel_ai_request, client, mask, origin_of, send};

    #[tokio::test]
    async fn cancelar_fecha_a_conexao() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", server.local_addr().unwrap());
        let last_read = tokio::task::spawn_blocking(move || {
            let (mut socket, _) = server.accept().unwrap();
            let mut buf = [0; 4096];
            assert!(socket.read(&mut buf).unwrap() > 0);
            cancel_ai_request("a".into());
            socket.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            socket.read(&mut buf).unwrap()
        });
        let result = send("a", client().get(&url), &url, Some("k".into()), "bearer").await;
        assert_eq!(result.err().as_deref(), Some("cancelled"));
        assert_eq!(last_read.await.unwrap(), 0);
    }

    #[tokio::test]
    async fn demora_nao_parece_falta_de_internet() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", server.local_addr().unwrap());
        let slow = client().get(&url).timeout(Duration::from_millis(100));
        let result = send("b", slow, &url, Some("k".into()), "bearer").await;
        assert_eq!(result.err().as_deref(), Some("timeout"));
    }

    #[test]
    fn chave_vale_para_o_endereco_e_nao_para_o_caminho() {
        let a = origin_of("https://api.openai.com/v1/models").unwrap();
        assert_eq!(a, origin_of("https://api.openai.com/v1/chat/completions").unwrap());
        assert_ne!(a, origin_of("https://api.openai.com.exemplo.net/v1").unwrap());
        assert_ne!(a, origin_of("http://api.openai.com/v1").unwrap());
        assert_ne!(origin_of("http://localhost:1234").unwrap(), origin_of("http://localhost:11434").unwrap());
    }

    #[test]
    fn mostra_so_o_comeco_da_chave() {
        assert_eq!(mask("sk-proj-abcdefghijklmnopqrstuvwxyz"), "sk-pro****************");
        assert_eq!(mask("12345678"), "12****************");
        assert_eq!(mask("abc"), "****************");
        assert_eq!(mask("çãéíõúâê"), "çã****************");
    }

    #[test]
    fn so_aceita_http() {
        for url in ["file:///etc/passwd", "ftp://x", "nada", ""] {
            assert!(origin_of(url).is_err(), "{url}");
        }
    }
}
