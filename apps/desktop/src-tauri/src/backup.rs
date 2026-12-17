//! Cópia dos itens em um arquivo JSON, para guardar ou levar a outro computador.
//!
//! A interface nunca vê o caminho nem o conteúdo: quem abre a janela do sistema,
//! confere o arquivo e grava é este módulo.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use sqlx::{Sqlite, SqlitePool, Transaction};
use tauri::WebviewWindow;
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder, FilePath};
use tauri_plugin_sql::DbInstances;

/// Muda quando um arquivo novo não puder mais ser lido por um app antigo, inclusive ao ganhar um campo.
/// 2: metas. Um arquivo da versão 1 é lido sem os campos delas.
const VERSION: u64 = 2;

const NEWER: &str = "Esta cópia é de uma versão mais nova do Lapso. Atualize o app para importar.";
const INVALID: &str = "Este arquivo não é uma cópia válida do Lapso.";

/// Um item com todos os campos da tabela, com os mesmos nomes.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Item {
    id: String,
    capture_id: String,
    raw: String,
    r#type: String,
    title: String,
    date: Option<String>,
    time: Option<String>,
    duration_min: Option<i64>,
    area: Option<String>,
    confidence: f64,
    status: String,
    in_inbox: bool,
    ai_status: String,
    ai_attempts: i64,
    user_edited: bool,
    created_at: String,
    updated_at: String,
    completed_at: Option<String>,
    spent_sec: i64,
    moment: Option<String>,
    after_id: Option<String>,
    lead_min: Option<i64>,
    body: Option<String>,
    #[serde(default)]
    goal_target: Option<i64>,
    #[serde(default)]
    goal_period: Option<String>,
    #[serde(default)]
    goal_progress: i64,
    #[serde(default)]
    goal_at: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Backup {
    app: String,
    version: u64,
    exported_at: String,
    items: Vec<Item>,
}

#[derive(Serialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Summary {
    added: usize,
    updated: usize,
    same: usize,
}

/// O arquivo já conferido, à espera da confirmação.
#[derive(Default)]
pub struct Picked(Mutex<Option<Vec<Item>>>);

/// `pattern`: `0` vale por um algarismo; o resto é literal.
fn looks_like(text: &str, pattern: &str) -> bool {
    text.len() == pattern.len()
        && text.bytes().zip(pattern.bytes()).all(|(t, p)| if p == b'0' { t.is_ascii_digit() } else { t == p })
}

fn is_stamp(text: &str) -> bool {
    looks_like(text, "0000-00-00T00:00:00.000Z") || looks_like(text, "0000-00-00T00:00:00Z")
}

impl Item {
    fn is_valid(&self) -> bool {
        let area = self.area.as_deref();
        !self.id.is_empty()
            && !self.capture_id.is_empty()
            && ["task", "event", "reminder", "note", "goal"].contains(&self.r#type.as_str())
            && ["open", "done", "discarded"].contains(&self.status.as_str())
            && ["pending", "done", "skipped", "failed"].contains(&self.ai_status.as_str())
            && area.is_none_or(|a| ["trabalho", "pessoal", "casa"].contains(&a))
            && self.date.as_deref().is_none_or(|d| looks_like(d, "0000-00-00"))
            && self.time.as_deref().is_none_or(|t| looks_like(t, "00:00"))
            && self.goal_target.is_none_or(|t| t > 0)
            && self.goal_period.as_deref().is_none_or(|p| ["day", "week"].contains(&p))
            && self.goal_progress >= 0
            && self.goal_at.as_deref().is_none_or(|d| looks_like(d, "0000-00-00"))
            && is_stamp(&self.created_at)
            && is_stamp(&self.updated_at)
            && self.completed_at.as_deref().is_none_or(is_stamp)
    }
}

/// Confere o arquivo inteiro. A versão vem antes do resto: um arquivo mais novo pode ter outro formato.
fn parse(text: &str) -> Result<Vec<Item>, &'static str> {
    let value: serde_json::Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|_| INVALID)?;
    if value["app"] != "lapso" {
        return Err(INVALID);
    }
    match value["version"].as_u64() {
        Some(v) if v > VERSION => return Err(NEWER),
        Some(1..=VERSION) => {}
        _ => return Err(INVALID),
    }
    let backup: Backup = serde_json::from_value(value).map_err(|_| INVALID)?;
    let mut ids = HashSet::new();
    if backup.items.iter().all(|i| i.is_valid() && ids.insert(i.id.as_str())) {
        Ok(backup.items)
    } else {
        Err(INVALID)
    }
}

/// O texto do arquivo e quantos itens ele tem.
async fn dump(pool: &SqlitePool) -> Result<(String, usize), String> {
    let error = |e: String| {
        eprintln!("exportar: {e}");
        "Não foi possível ler os itens.".to_string()
    };
    let rows: Vec<String> = sqlx::query_scalar(
        "SELECT json_object(
           'id', id, 'capture_id', capture_id, 'raw', raw, 'type', type, 'title', title, 'date', date, 'time', time,
           'duration_min', duration_min, 'area', area, 'confidence', confidence, 'status', status,
           'in_inbox', json(iif(in_inbox, 'true', 'false')), 'ai_status', ai_status, 'ai_attempts', ai_attempts,
           'user_edited', json(iif(user_edited, 'true', 'false')), 'created_at', created_at, 'updated_at', updated_at,
           'completed_at', completed_at, 'spent_sec', spent_sec, 'moment', moment, 'after_id', after_id,
           'lead_min', lead_min, 'body', body, 'goal_target', goal_target, 'goal_period', goal_period,
           'goal_progress', goal_progress, 'goal_at', goal_at)
         FROM items ORDER BY created_at, id",
    )
    .fetch_all(pool)
    .await
    .map_err(|e| error(e.to_string()))?;
    let items = rows.iter().map(|r| serde_json::from_str(r)).collect::<Result<Vec<Item>, _>>().map_err(|e| error(e.to_string()))?;
    let exported_at: String = sqlx::query_scalar("SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now')")
        .fetch_one(pool)
        .await
        .map_err(|e| error(e.to_string()))?;
    let count = items.len();
    let backup = Backup { app: "lapso".into(), version: VERSION, exported_at, items };
    let text = serde_json::to_string_pretty(&backup).map_err(|e| error(e.to_string()))?;
    // Uma cópia que não dá para importar de volta é pior do que um erro agora.
    parse(&text).map_err(|e| error(e.into()))?;
    Ok((text, count))
}

/// Grava ao lado e só então troca: se o disco encher, a cópia anterior continua inteira.
fn write_file(path: &Path, text: &str) -> std::io::Result<()> {
    let mut name = path.as_os_str().to_owned();
    name.push(".tmp");
    let temp = PathBuf::from(name);
    let result = std::fs::write(&temp, text).and_then(|()| std::fs::rename(&temp, path));
    if result.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    result
}

/// Junta os itens do arquivo aos daqui. Com `save` falso, só conta o que mudaria.
async fn merge(pool: &SqlitePool, items: &[Item], save: bool) -> Result<Summary, sqlx::Error> {
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;
    match merge_in_tx(&mut tx, items, save).await {
        Ok(summary) => {
            tx.commit().await?;
            Ok(summary)
        }
        Err(e) => {
            let _ = tx.rollback().await;
            Err(e)
        }
    }
}

async fn merge_in_tx(tx: &mut Transaction<'static, Sqlite>, items: &[Item], save: bool) -> Result<Summary, sqlx::Error> {
    let here: HashMap<String, String> =
        sqlx::query_as::<_, (String, String)>("SELECT id, updated_at FROM items").fetch_all(&mut **tx).await?.into_iter().collect();
    let mut summary = Summary::default();
    let mut changed = vec![];
    for item in items {
        match here.get(&item.id) {
            None => summary.added += 1,
            // Sem o Z, a ordem do texto é a ordem do tempo, com ou sem milésimos.
            Some(ours) if item.updated_at.trim_end_matches('Z') > ours.trim_end_matches('Z') => summary.updated += 1,
            Some(_) => {
                summary.same += 1;
                continue;
            }
        }
        let mut item = item.clone();
        // Fora da fila: o texto não pode ir sozinho para a IA deste computador.
        if item.ai_status == "pending" {
            item.ai_status = "skipped".into();
        }
        changed.push(item);
    }
    if !save || changed.is_empty() {
        return Ok(summary);
    }

    let json = serde_json::to_string(&changed).map_err(|e| sqlx::Error::Protocol(e.to_string()))?;
    // REPLACE em vez de UPDATE: o gatilho `items_follow_event` só vê UPDATE, e aqui cada horário já é o final.
    sqlx::query(
        "INSERT OR REPLACE INTO items
           (id, capture_id, raw, type, title, date, time, duration_min, area, confidence, status, in_inbox,
            ai_status, ai_attempts, user_edited, created_at, updated_at, completed_at, spent_sec, moment,
            after_id, lead_min, body, goal_target, goal_period, goal_progress, goal_at)
         SELECT value ->> 'id', value ->> 'capture_id', value ->> 'raw', value ->> 'type', value ->> 'title',
                value ->> 'date', value ->> 'time', value ->> 'duration_min', value ->> 'area', value ->> 'confidence',
                value ->> 'status', value ->> 'in_inbox', value ->> 'ai_status', value ->> 'ai_attempts',
                value ->> 'user_edited', value ->> 'created_at', value ->> 'updated_at', value ->> 'completed_at',
                value ->> 'spent_sec', value ->> 'moment', value ->> 'after_id', value ->> 'lead_min', value ->> 'body',
                value ->> 'goal_target', value ->> 'goal_period', value ->> 'goal_progress', value ->> 'goal_at'
         FROM json_each(?)",
    )
    .bind(&json)
    .execute(&mut **tx)
    .await?;
    // O histórico guarda itens inteiros, de antes da importação: um Ctrl+Z traria uma versão antiga de volta.
    sqlx::query("DELETE FROM settings WHERE key = 'history'").execute(&mut **tx).await?;
    Ok(summary)
}

fn dialog(window: &WebviewWindow) -> FileDialogBuilder<tauri::Wry> {
    window.dialog().file().set_parent(window).add_filter("Cópia do Lapso", &["json"])
}

/// Espera a escolha sem travar o app. `None`: a pessoa cancelou.
async fn chosen(show: impl FnOnce(Box<dyn FnOnce(Option<FilePath>) + Send>)) -> Option<PathBuf> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    show(Box::new(move |file| {
        let _ = tx.send(file);
    }));
    rx.await.ok().flatten()?.into_path().ok()
}

/// Devolve quantos itens foram salvos, ou `None` se a pessoa cancelou.
#[tauri::command]
pub async fn export_items(window: WebviewWindow, dbs: tauri::State<'_, DbInstances>, name: String) -> Result<Option<usize>, String> {
    let pool = crate::pool(&dbs).await?;
    let Some(path) = chosen(|done| dialog(&window).set_file_name(name).save_file(done)).await else { return Ok(None) };
    let (text, count) = dump(&pool).await?;
    write_file(&path, &text).map_err(|e| {
        eprintln!("exportar: {e}");
        "Não foi possível salvar nesse lugar. Tente outro.".to_string()
    })?;
    Ok(Some(count))
}

/// Escolhe e confere o arquivo, sem gravar nada. Devolve o que vai mudar, ou `None` se a pessoa cancelou.
#[tauri::command]
pub async fn read_backup(
    window: WebviewWindow,
    dbs: tauri::State<'_, DbInstances>,
    picked: tauri::State<'_, Picked>,
) -> Result<Option<Summary>, String> {
    let pool = crate::pool(&dbs).await?;
    let Some(path) = chosen(|done| dialog(&window).pick_file(done)).await else { return Ok(None) };
    *picked.0.lock().unwrap() = None;
    let bytes = std::fs::read(path).map_err(|_| "Não foi possível abrir o arquivo.")?;
    let items = parse(std::str::from_utf8(&bytes).map_err(|_| INVALID)?)?;
    let summary = merge(&pool, &items, false).await.map_err(|_| "Não foi possível ler os itens.")?;
    *picked.0.lock().unwrap() = Some(items);
    Ok(Some(summary))
}

/// Grava o arquivo já conferido. Conta de novo: os itens daqui podem ter mudado depois do resumo.
#[tauri::command]
pub async fn import_backup(dbs: tauri::State<'_, DbInstances>, picked: tauri::State<'_, Picked>) -> Result<Summary, String> {
    let pool = crate::pool(&dbs).await?;
    let items = picked.0.lock().unwrap().clone().ok_or("Escolha o arquivo de novo.")?;
    let summary = merge(&pool, &items, true).await.map_err(|e| {
        eprintln!("importar: {e}");
        "Não foi possível importar. Nada mudou.".to_string()
    })?;
    *picked.0.lock().unwrap() = None;
    Ok(summary)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn pool() -> SqlitePool {
        // Uma conexão só: cada conexão `:memory:` seria um banco diferente.
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        for m in crate::migrations() {
            sqlx::raw_sql(m.sql).execute(&pool).await.unwrap();
        }
        sqlx::query("INSERT INTO settings VALUES ('history', '{}'), ('ai_url', 'https://ia.exemplo')").execute(&pool).await.unwrap();
        pool
    }

    /// `day`: o dia de dezembro em que o item mudou pela última vez.
    fn item(id: &str, day: u8) -> Item {
        Item {
            id: id.into(),
            capture_id: format!("captura-{id}"),
            raw: "regar as \"plantas\"\namanhã".into(),
            r#type: "task".into(),
            title: format!("{id} do dia {day}"),
            date: Some("2026-12-10".into()),
            time: Some("15:15".into()),
            duration_min: Some(45),
            area: Some("casa".into()),
            confidence: 0.85,
            status: "open".into(),
            in_inbox: false,
            ai_status: "done".into(),
            ai_attempts: 2,
            user_edited: true,
            created_at: "2026-12-01T10:00:00.000Z".into(),
            updated_at: format!("2026-12-{day:02}T10:00:00.000Z"),
            completed_at: None,
            spent_sec: 90,
            moment: Some("depois do almoço".into()),
            after_id: None,
            lead_min: Some(5),
            body: Some("- lavanda\n- alecrim".into()),
            goal_target: None,
            goal_period: None,
            goal_progress: 0,
            goal_at: None,
        }
    }

    async fn items(pool: &SqlitePool) -> Vec<Item> {
        let mut items = parse(&dump(pool).await.unwrap().0).unwrap();
        items.sort_by(|a, b| a.id.cmp(&b.id));
        items
    }

    async fn history(pool: &SqlitePool) -> i64 {
        sqlx::query_scalar("SELECT COUNT(*) FROM settings WHERE key = 'history'").fetch_one(pool).await.unwrap()
    }

    fn counts(added: usize, updated: usize, same: usize) -> Summary {
        Summary { added, updated, same }
    }

    #[tokio::test]
    async fn leva_tudo_para_um_lapso_vazio_e_repetir_nao_duplica() {
        let mut inbox = Item { in_inbox: true, date: None, time: None, user_edited: false, ai_status: "pending".into(), ..item("b", 3) };
        let note = Item { r#type: "note".into(), after_id: Some("a".into()), area: None, duration_min: None, ..item("c", 4) };
        let done = Item { status: "done".into(), completed_at: Some("2026-12-05T10:00:00.000Z".into()), ..item("d", 5) };
        let discarded = Item { status: "discarded".into(), moment: None, lead_min: None, body: None, ..item("e", 6) };
        let goal = Item {
            r#type: "goal".into(),
            goal_target: Some(3),
            goal_period: Some("week".into()),
            goal_progress: 2,
            goal_at: Some("2026-12-07".into()),
            ..item("f", 7)
        };
        let all = [item("a", 2), inbox.clone(), note.clone(), done.clone(), discarded.clone(), goal.clone()];
        let from = pool().await;
        merge(&from, &all, true).await.unwrap();
        // Aqui o item ainda espera a IA; no arquivo, também.
        sqlx::query("UPDATE items SET ai_status = 'pending' WHERE id = 'b'").execute(&from).await.unwrap();
        let (text, count) = dump(&from).await.unwrap();
        assert_eq!(count, 6);
        assert!(!text.contains("ia.exemplo") && !text.contains("history"));

        let to = pool().await;
        let file = parse(&text).unwrap();
        assert_eq!(file[1], inbox);
        assert_eq!(merge(&to, &file, true).await.unwrap(), counts(6, 0, 0));
        inbox.ai_status = "skipped".into();
        assert_eq!(items(&to).await, [item("a", 2), inbox, note, done, discarded, goal]);
        assert_eq!(merge(&to, &file, true).await.unwrap(), counts(0, 0, 6));
        assert_eq!(items(&to).await.len(), 6);
    }

    #[tokio::test]
    async fn vale_a_versao_mais_recente_e_nada_e_apagado() {
        let pool = pool().await;
        merge(&pool, &[item("antigo", 2), item("editado", 8), item("igual", 3), item("so-aqui", 1)], true).await.unwrap();
        sqlx::query("INSERT INTO settings VALUES ('history', '{}')").execute(&pool).await.unwrap();
        let file = [item("antigo", 5), item("editado", 5), item("igual", 3), item("novo", 4)];
        let before = items(&pool).await;

        assert_eq!(merge(&pool, &file, false).await.unwrap(), counts(1, 1, 2));
        assert_eq!(items(&pool).await, before);
        assert_eq!(history(&pool).await, 1);

        assert_eq!(merge(&pool, &file, true).await.unwrap(), counts(1, 1, 2));
        assert_eq!(items(&pool).await, [item("antigo", 5), item("editado", 8), item("igual", 3), item("novo", 4), item("so-aqui", 1)]);
        assert_eq!(history(&pool).await, 0);
    }

    #[tokio::test]
    async fn sem_mudanca_o_desfazer_continua() {
        let pool = pool().await;
        merge(&pool, &[item("a", 2)], true).await.unwrap();
        sqlx::query("INSERT INTO settings VALUES ('history', '{}')").execute(&pool).await.unwrap();
        merge(&pool, &[item("a", 2)], true).await.unwrap();
        assert_eq!(history(&pool).await, 1);
    }

    #[tokio::test]
    async fn o_evento_atualizado_nao_desloca_os_itens_ligados() {
        let event = |day, time: &str| Item { r#type: "event".into(), time: Some(time.into()), ..item("evento", day) };
        let after = |id: &str, day, time: &str| Item { after_id: Some("evento".into()), time: Some(time.into()), ..item(id, day) };
        let pool = pool().await;
        merge(&pool, &[after("daqui", 7, "15:15"), event(2, "14:00"), after("ligado", 2, "15:15")], true).await.unwrap();
        merge(&pool, &[after("daqui", 5, "18:00"), event(5, "16:00"), after("ligado", 5, "17:15")], true).await.unwrap();
        let times: Vec<_> = items(&pool).await.into_iter().map(|i| (i.id, i.time.unwrap())).collect();
        assert_eq!(times, [("daqui", "15:15"), ("evento", "16:00"), ("ligado", "17:15")].map(|(i, t)| (i.to_string(), t.to_string())));
        // O gatilho continua valendo para quem muda o evento depois.
        sqlx::query("UPDATE items SET time = '17:00' WHERE id = 'evento'").execute(&pool).await.unwrap();
        assert_eq!(items(&pool).await[2].time.as_deref(), Some("18:15"));
    }

    #[tokio::test]
    async fn uma_falha_no_meio_nao_muda_nada() {
        let pool = pool().await;
        merge(&pool, &[item("a", 2)], true).await.unwrap();
        sqlx::query("INSERT INTO settings VALUES ('history', '{}')").execute(&pool).await.unwrap();
        sqlx::raw_sql("CREATE TRIGGER falha BEFORE INSERT ON items WHEN NEW.id = 'c' BEGIN SELECT RAISE(FAIL, 'disco cheio'); END;")
            .execute(&pool)
            .await
            .unwrap();
        assert!(merge(&pool, &[item("a", 5), item("b", 5), item("c", 5)], true).await.is_err());
        assert_eq!(items(&pool).await, [item("a", 2)]);
        assert_eq!(history(&pool).await, 1);
        // A conexão segue usável.
        assert_eq!(merge(&pool, &[item("b", 5)], true).await.unwrap(), counts(1, 0, 0));
    }

    #[test]
    fn recusa_o_que_nao_e_uma_copia() {
        let file = |version: u64, items: Vec<Item>| {
            serde_json::to_string(&Backup { app: "lapso".into(), version, exported_at: "2026-12-15T12:00:00.000Z".into(), items }).unwrap()
        };
        let good = file(1, vec![item("a", 2)]);
        assert_eq!(parse(&good).unwrap(), [item("a", 2)]);
        assert!(parse(&format!("\u{feff}{good}")).is_ok());
        assert_eq!(parse(r#"{"app":"lapso","version":3,"coisas":{}}"#), Err(NEWER));

        // Uma cópia de antes das metas continua valendo.
        let mut old: serde_json::Value = serde_json::from_str(&good).unwrap();
        for field in ["goal_target", "goal_period", "goal_progress", "goal_at"] {
            old["items"][0].as_object_mut().unwrap().remove(field);
        }
        assert_eq!(parse(&old.to_string()).unwrap(), [item("a", 2)]);

        let broken = |change: fn(&mut Item)| {
            let mut i = item("b", 2);
            change(&mut i);
            file(1, vec![item("a", 2), i])
        };
        for text in [
            String::new(),
            "[]".into(),
            good[..good.len() - 5].into(),
            good.replace("lapso", "outro"),
            file(0, vec![]),
            file(1, vec![item("a", 2), item("a", 3)]),
            good.replace("\"title\"", "\"titulo\""),
            broken(|i| i.id.clear()),
            broken(|i| i.r#type = "tarefa".into()),
            broken(|i| i.status = "aberto".into()),
            broken(|i| i.area = Some("rua".into())),
            broken(|i| i.date = Some("10/12/2026".into())),
            broken(|i| i.time = Some("9h".into())),
            broken(|i| i.updated_at = "ontem".into()),
            broken(|i| i.goal_period = Some("mes".into())),
            broken(|i| i.goal_target = Some(0)),
            broken(|i| i.goal_progress = -1),
        ] {
            assert_eq!(parse(&text), Err(INVALID), "{text}");
        }
    }

    #[test]
    fn salvar_por_cima_troca_o_arquivo_inteiro() {
        let dir = std::env::temp_dir().join(format!("lapso-teste-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("copia.json");
        write_file(&path, "primeira, mais comprida").unwrap();
        write_file(&path, "segunda").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "segunda");
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
