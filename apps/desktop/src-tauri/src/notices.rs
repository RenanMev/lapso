//! Avisos na hora: lembretes e tarefas no horário, eventos um pouco antes.
//!
//! Fica no Rust porque a janela escondida na bandeja atrasa os timers do JavaScript.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::Serialize;
use sqlx::SqlitePool;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::{Action, ActionType, NotificationExt as _};
use tauri_plugin_sql::{DbInstances, DbPool};

const TICK: Duration = Duration::from_secs(10);

/// Em foco, lembretes e tarefas podem esperar.
#[derive(Default)]
pub struct Focusing(pub AtomicBool);

#[derive(Debug, PartialEq)]
enum Notice {
    Task { id: String, title: String, body: String },
    Event { id: String, title: String, body: String },
    /// Vários de uma vez: o computador estava desligado ou a pessoa estava em foco.
    Missed(Vec<String>),
}

#[derive(Serialize, Clone)]
struct Answer {
    action: String,
    item: Option<String>,
}

struct Config {
    on: bool,
    lead: i64,
    wait: bool,
    show_title: bool,
}

async fn setting(pool: &SqlitePool, key: &str) -> Result<Option<String>, sqlx::Error> {
    sqlx::query_scalar("SELECT value FROM settings WHERE key = ?").bind(key).fetch_optional(pool).await
}

async fn config(pool: &SqlitePool) -> Result<Config, sqlx::Error> {
    let on = |v: Option<String>| v.as_deref() != Some("0");
    Ok(Config {
        on: on(setting(pool, "notices_on").await?),
        lead: setting(pool, "notices_lead").await?.and_then(|v| v.parse().ok()).unwrap_or(10),
        wait: on(setting(pool, "notices_wait").await?),
        show_title: on(setting(pool, "notices_title").await?),
    })
}

/// `(id, título, hora, minutos até começar, se o aviso está atrasado)`
type Due = (String, String, String, i64, bool);

/// O que venceu depois da última vez que algo venceu. Guardar esse momento faz cada horário avisar uma vez só,
/// mesmo fechando o app. Um horário que já tinha passado quando foi escrito não avisa.
async fn take_due(pool: &SqlitePool, events: bool, lead: i64, now: &str) -> Result<Vec<Due>, sqlx::Error> {
    let key = if events { "notices_events_until" } else { "notices_tasks_until" };
    let until = setting(pool, key).await?;
    let due: Vec<Due> = match &until {
        None => vec![],
        Some(until) => {
            sqlx::query_as(
                "SELECT id, title, time,
                        CAST(round((julianday(start) - julianday(?3)) * 1440) AS INTEGER),
                        due < strftime('%Y-%m-%d %H:%M', ?3, '-2 minutes')
                 FROM (
                   SELECT *, CASE WHEN early >= touched THEN early ELSE start END AS due
                   FROM (
                     SELECT id, title, time, date || ' ' || time AS start,
                            strftime('%Y-%m-%d %H:%M', date || ' ' || time,
                                     '-' || COALESCE(lead_min, CASE WHEN ?1 THEN ?4 ELSE 0 END) || ' minutes') AS early,
                            strftime('%Y-%m-%d %H:%M', updated_at, 'localtime') AS touched
                     FROM items
                     WHERE status = 'open' AND in_inbox = 0 AND type NOT IN ('note', 'goal') AND (type = 'event') = ?1
                       AND date IS NOT NULL AND time IS NOT NULL
                   )
                 )
                 WHERE due > ?2 AND due <= ?3 AND due >= touched
                 ORDER BY due",
            )
            .bind(events)
            .bind(until)
            .bind(now)
            .bind(lead)
            .fetch_all(pool)
            .await?
        }
    };
    if until.is_none() || !due.is_empty() {
        sqlx::query("INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
            .bind(key)
            .bind(now)
            .execute(pool)
            .await?;
    }
    Ok(due)
}

/// Quanto falta, do jeito que se fala: "45 min", "2h", "1h30".
fn left_text(min: i64) -> String {
    match (min / 60, min % 60) {
        (0, m) => format!("{m} min"),
        (h, 0) => format!("{h}h"),
        (h, m) => format!("{h}h{m:02}"),
    }
}

async fn round(pool: &SqlitePool, config: &Config, focusing: bool, now: &str) -> Result<Vec<Notice>, sqlx::Error> {
    let mut notices = vec![];
    for (id, title, time, left, _) in take_due(pool, true, config.lead, now).await? {
        if left > 0 {
            notices.push(Notice::Event { id, title, body: format!("Em {}, às {time}", left_text(left)) });
        } else if left > -2 {
            notices.push(Notice::Event { id, title, body: "Começa agora".into() });
        }
    }
    // Enquanto espera, o momento guardado não anda: no fim do foco, tudo aparece.
    if !(focusing && config.wait) {
        let tasks = take_due(pool, false, config.lead, now).await?;
        let together = tasks.iter().filter(|t| t.4).count() > 1;
        let (late, on_time): (Vec<Due>, Vec<Due>) = tasks.into_iter().partition(|t| together && t.4);
        if together {
            notices.push(Notice::Missed(late.into_iter().map(|t| t.1).collect()));
        }
        for (id, title, time, left, late) in on_time {
            let body = if left > 0 {
                format!("Em {}, às {time}", left_text(left))
            } else if late {
                format!("Era às {time}")
            } else {
                "Você pediu pra lembrar agora".into()
            };
            notices.push(Notice::Task { id, title, body });
        }
    }
    if !config.on {
        notices.clear();
    }
    Ok(notices)
}

fn show(app: &AppHandle, notice: Notice, show_title: bool) {
    let (kind, item, title, hidden, body) = match notice {
        Notice::Task { id, title, body } => ("task", Some(id), title, "Um lembrete pra você", Some(body)),
        Notice::Event { id, title, body } => ("event", Some(id), title, "Um compromisso chegando", Some(body)),
        Notice::Missed(titles) => {
            let title = format!("{} itens esperando você", titles.len());
            ("missed", None, title, "Alguns itens esperando você", show_title.then(|| titles.join(", ")))
        }
    };
    let mut builder = app
        .notification()
        .builder()
        .title(if show_title { title } else { hidden.into() })
        .action_type_id(kind);
    if let Some(body) = body {
        builder = builder.body(body);
    }
    if let Some(item) = item {
        builder = builder.extra("item", item);
    }
    if let Err(e) = builder.show() {
        eprintln!("notificação: {e}");
    }
}

async fn tick(app: &AppHandle) -> Result<(), sqlx::Error> {
    let pool = match app.state::<DbInstances>().0.read().await.get(crate::DB_URL) {
        Some(DbPool::Sqlite(pool)) => pool.clone(),
        _ => return Ok(()),
    };
    let now: String = sqlx::query_scalar("SELECT strftime('%Y-%m-%d %H:%M', 'now', 'localtime')").fetch_one(&pool).await?;
    let config = config(&pool).await?;
    let focusing = app.state::<Focusing>().0.load(Ordering::SeqCst);
    for notice in round(&pool, &config, focusing, &now).await? {
        show(app, notice, config.show_title);
    }
    Ok(())
}

pub fn start(app: &AppHandle) {
    let action = |id: &str, title: &str| Action::builder(id, title).build();
    let kind = |id: &str, actions: Vec<Action>| ActionType::builder(id).actions(actions).build();
    let notification = app.notification();
    let _ = notification.register_action_types(vec![
        kind("task", vec![action("done", "Concluir"), action("snooze", "Em 15 min"), action("tomorrow", "Amanhã")]),
        kind("event", vec![action("ok", "Ok"), action("open", "Abrir o Lapso")]),
        kind("missed", vec![action("open", "Ver no Lapso")]),
    ]);
    let handle = app.clone();
    // Quem muda o item é a janela principal, para o Ctrl+Z valer.
    let _ = notification.on_action(move |performed| {
        let Some(notification) = performed.notification() else { return };
        if notification.action_type_id().is_none() {
            return;
        }
        let action = match performed.action_id() {
            "ok" => return,
            "tap" | "open" => "open",
            other => other,
        };
        if action == "open" {
            crate::show_main_window(&handle);
        }
        let item = notification.extra().get("item").and_then(|v| v.as_str()).map(String::from);
        let _ = handle.emit_to("main", "notice", Answer { action: action.into(), item });
    });

    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(TICK);
        if let Err(e) = tauri::async_runtime::block_on(tick(&app)) {
            eprintln!("avisos: {e}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    const DAY: &str = "2026-12-10";

    async fn pool() -> SqlitePool {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        for m in crate::migrations() {
            sqlx::raw_sql(m.sql).execute(&pool).await.unwrap();
        }
        pool
    }

    async fn add(pool: &SqlitePool, kind: &str, title: &str, time: &str) {
        sqlx::query(
            "INSERT INTO items (id, capture_id, raw, type, title, date, time, confidence, ai_status, created_at, updated_at)
             VALUES (?1, ?1, ?1, ?2, ?1, ?3, ?4, 1, 'skipped', '2026-01-01T10:00:00Z', '2026-01-01T10:00:00Z')",
        )
        .bind(title)
        .bind(kind)
        .bind(DAY)
        .bind(time)
        .execute(pool)
        .await
        .unwrap();
    }

    async fn run(pool: &SqlitePool, sql: &str) {
        sqlx::raw_sql(sqlx::AssertSqlSafe(sql.to_string())).execute(pool).await.unwrap();
    }

    async fn at(pool: &SqlitePool, time: &str, focusing: bool) -> Vec<String> {
        let config = config(pool).await.unwrap();
        round(pool, &config, focusing, &format!("{DAY} {time}"))
            .await
            .unwrap()
            .into_iter()
            .map(|n| match n {
                Notice::Task { title, body, .. } | Notice::Event { title, body, .. } => format!("{title}: {body}"),
                Notice::Missed(titles) => titles.join(" + "),
            })
            .collect()
    }

    #[tokio::test]
    async fn avisa_uma_vez_por_horario() {
        let pool = pool().await;
        add(&pool, "reminder", "boleto", "10:00").await;
        assert!(at(&pool, "09:00", false).await.is_empty());
        assert!(at(&pool, "09:59", false).await.is_empty());
        assert_eq!(at(&pool, "10:00", false).await, ["boleto: Você pediu pra lembrar agora"]);
        assert!(at(&pool, "10:00", false).await.is_empty());
        assert!(at(&pool, "10:01", false).await.is_empty());
        run(&pool, "UPDATE items SET time = '11:00'").await;
        assert_eq!(at(&pool, "11:00", false).await.len(), 1);
    }

    #[tokio::test]
    async fn na_primeira_vez_nao_desenterra_o_passado() {
        let pool = pool().await;
        add(&pool, "task", "antigo", "08:00").await;
        assert!(at(&pool, "09:00", false).await.is_empty());
        assert!(at(&pool, "09:01", false).await.is_empty());
    }

    #[tokio::test]
    async fn evento_avisa_antes() {
        let pool = pool().await;
        at(&pool, "09:00", false).await;
        add(&pool, "event", "reunião", "10:00").await;
        assert!(at(&pool, "09:49", false).await.is_empty());
        assert_eq!(at(&pool, "09:50", false).await, ["reunião: Em 10 min, às 10:00"]);
        assert!(at(&pool, "10:00", false).await.is_empty());

        run(&pool, "UPDATE items SET time = '12:00'; INSERT INTO settings VALUES ('notices_lead', '30')").await;
        assert_eq!(at(&pool, "11:30", false).await, ["reunião: Em 30 min, às 12:00"]);
    }

    #[tokio::test]
    async fn evento_anotado_em_cima_da_hora_avisa_quando_comeca() {
        let pool = pool().await;
        at(&pool, "09:00", false).await;
        add(&pool, "event", "ligação", "10:00").await;
        run(&pool, "UPDATE items SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', '2026-12-10 09:55', 'utc')").await;
        assert!(at(&pool, "09:56", false).await.is_empty());
        assert_eq!(at(&pool, "10:00", false).await, ["ligação: Começa agora"]);
    }

    #[tokio::test]
    async fn aviso_pedido_no_item_vale_mais_que_os_ajustes() {
        let pool = pool().await;
        at(&pool, "09:00", false).await;
        add(&pool, "event", "reunião", "10:00").await;
        add(&pool, "task", "boleto", "12:00").await;
        run(&pool, "UPDATE items SET lead_min = 3 WHERE id = 'reunião'; UPDATE items SET lead_min = 90 WHERE id = 'boleto'").await;
        assert!(at(&pool, "09:50", false).await.is_empty());
        assert_eq!(at(&pool, "09:57", false).await, ["reunião: Em 3 min, às 10:00"]);
        assert_eq!(at(&pool, "10:30", false).await, ["boleto: Em 1h30, às 12:00"]);
        assert!(at(&pool, "12:00", false).await.is_empty());

        run(&pool, "UPDATE items SET time = '14:00' WHERE id = 'reunião'").await;
        assert!(at(&pool, "13:50", false).await.is_empty());
        assert_eq!(at(&pool, "13:57", false).await, ["reunião: Em 3 min, às 14:00"]);
    }

    #[tokio::test]
    async fn horario_que_ja_tinha_passado_nao_avisa() {
        let pool = pool().await;
        at(&pool, "09:00", false).await;
        add(&pool, "task", "café", "10:00").await;
        run(&pool, "UPDATE items SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', '2026-12-10 14:00', 'utc')").await;
        assert!(at(&pool, "14:01", false).await.is_empty());
    }

    #[tokio::test]
    async fn so_avisa_o_que_esta_de_pe() {
        for change in ["status = 'done'", "status = 'discarded'", "in_inbox = 1", "type = 'note'", "type = 'goal'", "time = NULL", "date = NULL"] {
            let pool = pool().await;
            at(&pool, "09:00", false).await;
            add(&pool, "task", "boleto", "10:00").await;
            run(&pool, &format!("UPDATE items SET {change}")).await;
            assert!(at(&pool, "10:00", false).await.is_empty(), "{change}");
        }
    }

    #[tokio::test]
    async fn ao_voltar_junta_o_que_passou() {
        let pool = pool().await;
        at(&pool, "09:00", false).await;
        add(&pool, "reminder", "boleto", "10:00").await;
        add(&pool, "event", "reunião", "11:00").await;
        add(&pool, "task", "pão", "12:00").await;
        add(&pool, "task", "agora", "18:00").await;
        add(&pool, "event", "jantar", "18:05").await;
        assert_eq!(
            at(&pool, "18:00", false).await,
            ["jantar: Em 5 min, às 18:05", "boleto + pão", "agora: Você pediu pra lembrar agora"]
        );
        assert!(at(&pool, "18:01", false).await.is_empty());
    }

    #[tokio::test]
    async fn um_so_que_passou_vem_com_o_horario() {
        let pool = pool().await;
        at(&pool, "09:00", false).await;
        add(&pool, "reminder", "boleto", "10:00").await;
        assert_eq!(at(&pool, "12:00", false).await, ["boleto: Era às 10:00"]);
    }

    #[tokio::test]
    async fn em_foco_so_evento_avisa() {
        let pool = pool().await;
        at(&pool, "09:00", false).await;
        add(&pool, "task", "boleto", "10:00").await;
        add(&pool, "event", "reunião", "10:10").await;
        assert_eq!(at(&pool, "10:00", true).await, ["reunião: Em 10 min, às 10:10"]);
        assert_eq!(at(&pool, "10:01", false).await, ["boleto: Você pediu pra lembrar agora"]);

        run(&pool, "UPDATE items SET time = '11:00' WHERE id = 'boleto'; INSERT INTO settings VALUES ('notices_wait', '0')").await;
        assert_eq!(at(&pool, "11:00", true).await.len(), 1);
    }

    #[tokio::test]
    async fn religar_nao_traz_o_que_passou() {
        let pool = pool().await;
        at(&pool, "09:00", false).await;
        add(&pool, "task", "boleto", "10:00").await;
        run(&pool, "INSERT INTO settings VALUES ('notices_on', '0')").await;
        assert!(at(&pool, "10:00", false).await.is_empty());
        run(&pool, "DELETE FROM settings WHERE key = 'notices_on'").await;
        assert!(at(&pool, "10:05", false).await.is_empty());
    }
}
