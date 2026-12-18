//! Parte nativa do Lapso: atalho global, bandeja, janelas e banco local.
//! Todo o resto (interface, parser, fila da IA) fica no TypeScript.

mod ai;
mod audio;
mod backup;
mod capture_db;
#[cfg(windows)]
mod nota;
mod notices;
mod panel;

use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt as _;
use tauri_plugin_sql::{DbInstances, DbPool, Migration, MigrationKind};

const DEFAULT_SHORTCUT: &str = "Ctrl+Alt+N";
const DB_URL: &str = "sqlite:lapso.db";
/// A barra fica a cerca de 22% do topo do monitor.
const CAPTURE_TOP_RATIO: f64 = 0.22;

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase", default)]
struct Settings {
    shortcut: String,
    /// O autostart é ligado uma vez na primeira execução; depois respeita a escolha da pessoa.
    autostart_initialized: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self { shortcut: DEFAULT_SHORTCUT.into(), autostart_initialized: false }
    }
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct ShortcutStatus {
    accelerator: String,
    registered: bool,
    error: Option<String>,
    /// No Wayland o atalho registrado pode não disparar com outro app em foco.
    wayland: bool,
}

#[derive(Default)]
struct AppState {
    status: Mutex<ShortcutStatus>,
    voice: Mutex<Option<Shortcut>>,
    alarm: AtomicU64,
}

fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("settings.json"))
}

fn load_settings(app: &AppHandle) -> Settings {
    settings_path(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_settings(app: &AppHandle, settings: &Settings) -> Result<(), String> {
    let path = settings_path(app).ok_or("sem pasta de configuração")?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())
}

fn is_wayland() -> bool {
    cfg!(target_os = "linux") && std::env::var_os("WAYLAND_DISPLAY").is_some()
}

/// Troca o atalho de captura. Em caso de erro, tenta voltar ao anterior.
fn apply_shortcut(app: &AppHandle, accel: &str) -> ShortcutStatus {
    let gs = app.global_shortcut();
    let previous = app.state::<AppState>().status.lock().unwrap().clone();
    if previous.registered {
        let _ = gs.unregister(previous.accelerator.as_str());
    }
    let result = gs.register(accel);
    let status = ShortcutStatus {
        accelerator: accel.to_string(),
        registered: result.is_ok(),
        error: result.err().map(|e| e.to_string()),
        wayland: is_wayland(),
    };
    *app.state::<AppState>().status.lock().unwrap() = status.clone();
    let _ = app.emit("shortcut-status", status.clone());
    status
}


fn show_capture_window(app: &AppHandle, voice: bool) {
    let Some(win) = app.get_webview_window("capture") else { return };
    if let Ok(cursor) = app.cursor_position() {
        if let Ok(Some(monitor)) = app.monitor_from_point(cursor.x, cursor.y) {
            let pos = monitor.position();
            let size = monitor.size();
            let width = win.outer_size().map(|s| s.width as i32).unwrap_or(0);
            let x = pos.x + (size.width as i32 - width) / 2;
            let y = pos.y + (size.height as f64 * CAPTURE_TOP_RATIO) as i32;
            let _ = win.set_position(PhysicalPosition::new(x, y));
        }
    }
    let _ = app.emit_to("capture", "capture:open", ());
    let _ = win.show();
    let _ = win.set_focus();
    if voice {
        let _ = app.emit_to("capture", "capture:voice", ());
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[tauri::command]
fn show_capture(app: AppHandle) {
    show_capture_window(&app, false);
}

#[tauri::command]
fn hide_capture(app: AppHandle) {
    if let Some(win) = app.get_webview_window("capture") {
        let _ = win.hide();
    }
    audio::stop(&app, "hidden");
}

#[tauri::command]
fn show_main(app: AppHandle) {
    show_main_window(&app);
}

#[tauri::command]
fn get_shortcut_status(state: tauri::State<'_, AppState>) -> ShortcutStatus {
    state.status.lock().unwrap().clone()
}

#[tauri::command]
fn set_shortcut(app: AppHandle, accelerator: String) -> Result<ShortcutStatus, String> {
    let accelerator = accelerator.trim().to_string();
    if accelerator.is_empty() {
        return Err("atalho vazio".into());
    }
    let previous = load_settings(&app);
    let status = apply_shortcut(&app, &accelerator);
    if !status.registered {
        let err = status.error.clone().unwrap_or_default();
        apply_shortcut(&app, &previous.shortcut);
        return Err(err);
    }
    save_settings(&app, &Settings { shortcut: accelerator, ..previous })?;
    Ok(status)
}

#[tauri::command]
fn set_voice_shortcut(app: AppHandle, accelerator: Option<String>) -> Result<(), String> {
    let state = app.state::<AppState>();
    let next = accelerator.map(|a| a.parse::<Shortcut>().map_err(|e| e.to_string())).transpose()?;
    let previous = state.voice.lock().unwrap().take();
    if let Some(old) = previous {
        let _ = app.global_shortcut().unregister(old);
    }
    let result = next.map_or(Ok(()), |s| app.global_shortcut().register(s).map_err(|e| e.to_string()));
    let active = if result.is_ok() { next } else { previous.filter(|old| app.global_shortcut().register(*old).is_ok()) };
    *state.voice.lock().unwrap() = active;
    result
}

#[tauri::command]
fn set_focus_alarm(app: AppHandle, ends_at: Option<u64>, warn_at: Option<u64>, title: String) {
    let alarm = app.state::<AppState>().alarm.fetch_add(1, Ordering::SeqCst) + 1;
    let Some(ends_at) = ends_at else { return };
    let time = |ms: u64| UNIX_EPOCH + Duration::from_millis(ms);
    let warning = warn_at.map(time).filter(|at| *at > SystemTime::now());
    let alarms = [
        warning.map(|at| (at, "Faltam 5 minutos de foco")),
        Some((time(ends_at), "Acabou o tempo de foco")),
    ];
    std::thread::spawn(move || {
        for (at, text) in alarms.into_iter().flatten() {
            while let Ok(left) = at.duration_since(SystemTime::now()) {
                std::thread::sleep(left.min(Duration::from_secs(1)));
                if app.state::<AppState>().alarm.load(Ordering::SeqCst) != alarm {
                    return;
                }
            }
            let looking = app.get_webview_window("main").is_some_and(|w| w.is_focused().unwrap_or(false));
            if !looking {
                if let Err(e) = app.notification().builder().title(text).body(&title).show() {
                    eprintln!("notificação: {e}");
                }
            }
        }
    });
}

#[tauri::command]
fn set_focusing(state: tauri::State<'_, notices::Focusing>, active: bool) {
    state.0.store(active, Ordering::SeqCst);
}

/// O pool que o plugin SQL já abriu. Clonar só copia a referência.
async fn pool(dbs: &DbInstances) -> Result<sqlx::SqlitePool, String> {
    match dbs.0.read().await.get(DB_URL) {
        Some(DbPool::Sqlite(pool)) => Ok(pool.clone()),
        _ => Err("banco local ainda não foi aberto".into()),
    }
}

/// Aplica o resultado da IA numa transação, usando o pool que o plugin SQL já abriu.
#[tauri::command]
async fn apply_ai_result(
    dbs: tauri::State<'_, DbInstances>,
    capture_id: String,
    items: Vec<capture_db::AiItem>,
) -> Result<capture_db::ApplyOutcome, String> {
    let pool = pool(&dbs).await?;
    capture_db::apply_ai_result(&pool, &capture_id, &items).await.map_err(|e| e.to_string())
}

fn migrations() -> Vec<Migration> {
    // O banco guarda a soma do texto de cada migração: depois de publicada, ela não muda nem no espaçamento.
    vec![Migration {
        version: 1,
        description: "create_items_and_settings",
        sql: r#"
            CREATE TABLE items (
                id TEXT PRIMARY KEY,
                capture_id TEXT NOT NULL,
                raw TEXT NOT NULL,
                type TEXT NOT NULL,
                title TEXT NOT NULL,
                date TEXT,
                time TEXT,
                duration_min INTEGER,
                area TEXT,
                confidence REAL NOT NULL,
                status TEXT NOT NULL DEFAULT 'open',
                in_inbox INTEGER NOT NULL DEFAULT 0,
                ai_status TEXT NOT NULL,
                ai_attempts INTEGER NOT NULL DEFAULT 0,
                user_edited INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                completed_at TEXT
            );
            CREATE INDEX idx_items_status_date ON items(status, date);
            CREATE INDEX idx_items_capture ON items(capture_id);
            CREATE INDEX idx_items_ai ON items(ai_status);
            CREATE TABLE settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
        "#,
        kind: MigrationKind::Up,
    }, Migration {
        version: 2,
        description: "add_spent_sec",
        sql: r#"ALTER TABLE items ADD COLUMN spent_sec INTEGER NOT NULL DEFAULT 0;"#,
        kind: MigrationKind::Up,
    }, Migration {
        version: 3,
        description: "add_moment_and_after",
        // O que foi encaixado depois de um evento anda junto quando ele muda de horário ou de duração.
        sql: r#"
            ALTER TABLE items ADD COLUMN moment TEXT;
            ALTER TABLE items ADD COLUMN after_id TEXT;
            CREATE INDEX idx_items_after ON items(after_id);
            CREATE TRIGGER items_follow_event
            AFTER UPDATE OF date, time, duration_min ON items
            WHEN NEW.type = 'event' AND OLD.date IS NOT NULL AND OLD.time IS NOT NULL
                 AND NEW.date IS NOT NULL AND NEW.time IS NOT NULL
                 AND (OLD.date <> NEW.date OR OLD.time <> NEW.time OR OLD.duration_min IS NOT NEW.duration_min)
            BEGIN
                UPDATE items SET (date, time) = (
                    SELECT date(moved), strftime('%H:%M', moved) FROM (
                        SELECT datetime(items.date || ' ' || items.time,
                            (strftime('%s', NEW.date || ' ' || NEW.time) - strftime('%s', OLD.date || ' ' || OLD.time)
                             + 60 * (COALESCE(NEW.duration_min, 60) - COALESCE(OLD.duration_min, 60))) || ' seconds') AS moved
                    )
                )
                WHERE after_id = NEW.id AND status = 'open' AND date IS NOT NULL AND time IS NOT NULL;
            END;
        "#,
        kind: MigrationKind::Up,
    }, Migration {
        version: 4,
        description: "add_lead_min",
        sql: r#"ALTER TABLE items ADD COLUMN lead_min INTEGER;"#,
        kind: MigrationKind::Up,
    }, Migration {
        version: 5,
        description: "add_body",
        sql: r#"ALTER TABLE items ADD COLUMN body TEXT;"#,
        kind: MigrationKind::Up,
    }, Migration {
        version: 6,
        description: "add_goals",
        // `goal_period`: 'day' ou 'week' quando o progresso recomeça; `goal_at`: o dia do último progresso.
        sql: r#"
            ALTER TABLE items ADD COLUMN goal_target INTEGER;
            ALTER TABLE items ADD COLUMN goal_period TEXT;
            ALTER TABLE items ADD COLUMN goal_progress INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE items ADD COLUMN goal_at TEXT;
        "#,
        kind: MigrationKind::Up,
    }]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.manage(nota::Nota::default());
    builder
        // Primeiro: uma segunda execução (ex.: `lapso --capture`) só avisa a que já está aberta.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let voice = argv.iter().any(|a| a == "--voice");
            if voice || argv.iter().any(|a| a == "--capture") {
                show_capture_window(app, voice);
            } else {
                show_main_window(app);
            }
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        let voice = *app.state::<AppState>().voice.lock().unwrap() == Some(*shortcut);
                        show_capture_window(app, voice);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::Builder::new().args(["--hidden"]).build())
        .plugin(tauri_plugin_sql::Builder::default().add_migrations(DB_URL, migrations()).build())
        .manage(AppState::default())
        .manage(audio::Recorder::default())
        .manage(panel::Panel::default())
        .manage(notices::Focusing::default())
        .manage(backup::Picked::default())
        .invoke_handler(tauri::generate_handler![
            show_capture,
            hide_capture,
            show_main,
            get_shortcut_status,
            set_shortcut,
            set_voice_shortcut,
            set_focus_alarm,
            set_focusing,
            apply_ai_result,
            backup::export_items,
            backup::read_backup,
            backup::import_backup,
            ai::ai_request,
            ai::cancel_ai_request,
            ai::ai_key_hint,
            ai::set_ai_key,
            audio::test_transcription,
            audio::list_microphones,
            audio::start_recording,
            audio::stop_recording,
            audio::discard_recording,
            audio::transcribe_recording,
            #[cfg(windows)]
            nota::nota_ready,
            #[cfg(windows)]
            nota::nota_shown,
            #[cfg(windows)]
            nota::nota_show,
            #[cfg(windows)]
            nota::nota_pin,
            #[cfg(windows)]
            nota::nota_area,
            #[cfg(windows)]
            nota::nota_drag,
            #[cfg(windows)]
            nota::nota_drop,
            #[cfg(windows)]
            nota::nota_tab,
            #[cfg(windows)]
            nota::nota_arrow,
        ])
        .on_window_event(|window, event| match event {
            // Fechar só esconde: o app continua na bandeja e o atalho segue ativo.
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let _ = window.hide();
                #[cfg(windows)]
                if window.label() == nota::LABEL {
                    nota::show(window.app_handle(), false);
                }
            }
            // Clicar fora da barra de captura fecha a barra.
            WindowEvent::Focused(false) if window.label() == "capture" => {
                let _ = window.hide();
                audio::stop(window.app_handle(), "hidden");
            }
            WindowEvent::Focused(false) if window.label() == panel::LABEL => {
                let _ = window.hide();
                panel::hidden(window.app_handle());
            }
            _ => {}
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let mut settings = load_settings(&handle);

            // Abre junto com o sistema: liga na primeira execução de um build instalado.
            if !settings.autostart_initialized {
                if !cfg!(debug_assertions) {
                    let _ = handle.autolaunch().enable();
                }
                settings.autostart_initialized = true;
                let _ = save_settings(&handle, &settings);
            }

            apply_shortcut(&handle, &settings.shortcut);

            // Só cria as janelas (`create: false` no tauri.conf.json) com o atalho já registrado:
            // criadas antes do setup, elas podiam ler o status do atalho ainda vazio.
            for config in &handle.config().app.windows {
                // No Linux o clique na bandeja não chega: lá vale só o menu.
                if cfg!(target_os = "linux") && config.label == panel::LABEL {
                    continue;
                }
                // A nota do dia ainda só existe no Windows.
                if cfg!(not(windows)) && config.label == "nota" {
                    continue;
                }
                WebviewWindowBuilder::from_config(&handle, config)?.build()?;
            }

            #[cfg(windows)]
            nota::start(&handle);

            // Bandeja (Windows) / área de indicadores (Linux).
            let capture_i = MenuItem::with_id(app, "capture", "Capturar", true, None::<&str>)?;
            let open_i = MenuItem::with_id(app, "open", "Abrir Lapso", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_i = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&capture_i, &open_i, &sep, &quit_i])?;
            #[cfg(windows)]
            menu.insert(&MenuItem::with_id(app, "nota", "Nota do dia", true, None::<&str>)?, 2)?;
            let mut tray = TrayIconBuilder::with_id("lapso-tray")
                .tooltip("Lapso")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "capture" => show_capture_window(app, false),
                    "open" => show_main_window(app),
                    #[cfg(windows)]
                    "nota" => nota::toggle(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state, rect, .. } = event {
                        let app = tray.app_handle();
                        if !panel::click(app, &rect, button_state) && button_state == MouseButtonState::Up {
                            show_main_window(app);
                        }
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            notices::start(&handle);

            let args: Vec<String> = std::env::args().collect();
            if args.iter().any(|a| a == "--capture" || a == "--voice") {
                show_capture_window(&handle, false);
            } else if !args.iter().any(|a| a == "--hidden") {
                show_main_window(&handle);
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Lapso");
}
