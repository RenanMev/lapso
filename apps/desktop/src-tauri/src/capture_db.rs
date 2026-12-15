//! Troca atômica do resultado do parser local pelo da IA.
//!
//! Tudo roda numa transação `BEGIN IMMEDIATE`: a checagem de que a captura
//! ainda existe e segue intocada acontece com o lock de escrita já tomado, e a
//! remoção + inserção valem juntas ou não valem.

use serde::{Deserialize, Serialize};
use sqlx::{Sqlite, SqlitePool, Transaction};

/// Item sugerido pela IA. `id` e `inInbox` vêm prontos do TypeScript
/// (`crypto.randomUUID` e `needsInbox` de `@lapso/core`).
#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AiItem {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub title: String,
    pub date: Option<String>,
    pub time: Option<String>,
    pub duration_min: Option<i64>,
    pub moment: Option<String>,
    pub lead_min: Option<i64>,
    pub area: Option<String>,
    pub confidence: f64,
    pub in_inbox: bool,
    /// Os links da captura que a IA deixou de fora do título de uma nota.
    pub body: Option<String>,
}

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ApplyOutcome {
    /// Lote trocado pelo resultado da IA.
    Replaced,
    /// A pessoa já mexeu (ou a IA não trouxe nada): fica o que está, marcado como `done`.
    Kept,
    /// A captura sumiu enquanto a IA respondia: nada é recriado.
    Missing,
}

pub async fn apply_ai_result(
    pool: &SqlitePool,
    capture_id: &str,
    items: &[AiItem],
) -> Result<ApplyOutcome, sqlx::Error> {
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;
    match apply_in_tx(&mut tx, capture_id, items).await {
        Ok(outcome) => {
            tx.commit().await?;
            Ok(outcome)
        }
        Err(e) => {
            // Falhou no meio (ex.: INSERT): desfaz a remoção e mantém a captura pendente.
            let _ = tx.rollback().await;
            Err(e)
        }
    }
}

async fn apply_in_tx(
    tx: &mut Transaction<'static, Sqlite>,
    capture_id: &str,
    items: &[AiItem],
) -> Result<ApplyOutcome, sqlx::Error> {
    // Mesma regra do TypeScript: editado, concluído/descartado ou fora de `pending` conta como tocado.
    let (count, touched): (i64, i64) = sqlx::query_as(
        "SELECT COUNT(*), COALESCE(SUM(user_edited <> 0 OR status <> 'open' OR ai_status <> 'pending'), 0)
         FROM items WHERE capture_id = ?",
    )
    .bind(capture_id)
    .fetch_one(&mut **tx)
    .await?;

    if count == 0 {
        return Ok(ApplyOutcome::Missing);
    }
    if touched > 0 || items.is_empty() {
        sqlx::query("UPDATE items SET ai_status = 'done' WHERE capture_id = ? AND ai_status = 'pending'")
            .bind(capture_id)
            .execute(&mut **tx)
            .await?;
        return Ok(ApplyOutcome::Kept);
    }

    // Preserva o texto original e a data de criação da captura.
    let (raw, created_at): (String, String) = sqlx::query_as(
        "SELECT raw, created_at FROM items WHERE capture_id = ? ORDER BY created_at, rowid LIMIT 1",
    )
    .bind(capture_id)
    .fetch_one(&mut **tx)
    .await?;

    sqlx::query("DELETE FROM items WHERE capture_id = ?")
        .bind(capture_id)
        .execute(&mut **tx)
        .await?;

    let json = serde_json::to_string(items).map_err(|e| sqlx::Error::Protocol(e.to_string()))?;
    sqlx::query(
        "INSERT INTO items
           (id, capture_id, raw, type, title, date, time, duration_min, area, confidence,
            status, in_inbox, ai_status, ai_attempts, user_edited, created_at, updated_at, completed_at, moment, lead_min, body)
         SELECT value ->> 'id', ?1, ?2, value ->> 'type', value ->> 'title', value ->> 'date',
                value ->> 'time', value ->> 'durationMin', value ->> 'area', value ->> 'confidence',
                'open', value ->> 'inInbox', 'done', 0, 0, ?3, ?3, NULL, value ->> 'moment', value ->> 'leadMin', value ->> 'body'
         FROM json_each(?4)",
    )
    .bind(capture_id)
    .bind(&raw)
    .bind(&created_at)
    .bind(&json)
    .execute(&mut **tx)
    .await?;

    Ok(ApplyOutcome::Replaced)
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
        pool
    }

    /// Captura com dois itens do parser local, pendentes de IA.
    async fn seed(pool: &SqlitePool, capture: &str) {
        for (id, title) in [("a", "comprar pão"), ("b", "ligar pro dentista")] {
            sqlx::query(
                "INSERT INTO items (id, capture_id, raw, type, title, confidence, ai_status, created_at, updated_at)
                 VALUES (?, ?, 'comprar pão e ligar pro dentista', 'task', ?, 0.6, 'pending',
                         '2026-01-01T10:00:00Z', '2026-01-01T10:00:00Z')",
            )
            .bind(format!("{capture}-{id}"))
            .bind(capture)
            .bind(title)
            .execute(pool)
            .await
            .unwrap();
        }
    }

    fn ai(id: &str, title: &str) -> AiItem {
        AiItem {
            id: id.into(),
            kind: "task".into(),
            title: title.into(),
            date: Some("2026-01-02".into()),
            time: None,
            duration_min: None,
            moment: None,
            lead_min: None,
            area: None,
            confidence: 0.95,
            in_inbox: false,
            body: None,
        }
    }

    async fn rows(pool: &SqlitePool, capture: &str) -> Vec<(String, String, String, String, String, i64)> {
        sqlx::query_as(
            "SELECT id, title, raw, created_at, ai_status, in_inbox FROM items WHERE capture_id = ? ORDER BY id",
        )
        .bind(capture)
        .fetch_all(pool)
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn substitui_preservando_captura_raw_e_criacao() {
        let pool = pool().await;
        seed(&pool, "c1").await;
        let out = apply_ai_result(&pool, "c1", &[ai("n1", "Comprar pão"), ai("n2", "Ligar pro dentista"), ai("n3", "Extra")])
            .await
            .unwrap();
        assert_eq!(out, ApplyOutcome::Replaced);
        let r = rows(&pool, "c1").await;
        assert_eq!(r.iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), ["n1", "n2", "n3"]);
        assert!(r.iter().all(|x| x.2 == "comprar pão e ligar pro dentista"
            && x.3 == "2026-01-01T10:00:00Z"
            && x.4 == "done"
            && x.5 == 0));
    }

    #[tokio::test]
    async fn guarda_o_texto_da_nota() {
        let pool = pool().await;
        seed(&pool, "c1").await;
        let link = "https://exemplo.com/p/43?v=81&x=1";
        let note = AiItem { kind: "note".into(), body: Some(link.into()), ..ai("n1", "Link do projeto") };
        apply_ai_result(&pool, "c1", &[note, ai("n2", "Comprar pão")]).await.unwrap();
        let bodies: Vec<Option<String>> = sqlx::query_scalar("SELECT body FROM items ORDER BY id").fetch_all(&pool).await.unwrap();
        assert_eq!(bodies, [Some(link.to_string()), None]);
    }

    #[tokio::test]
    async fn repetir_nao_duplica() {
        let pool = pool().await;
        seed(&pool, "c1").await;
        apply_ai_result(&pool, "c1", &[ai("n1", "Comprar pão")]).await.unwrap();
        let again = apply_ai_result(&pool, "c1", &[ai("n9", "Comprar pão")]).await.unwrap();
        assert_eq!(again, ApplyOutcome::Kept);
        let r = rows(&pool, "c1").await;
        assert_eq!(r.len(), 1);
        assert_eq!(r[0].0, "n1");
    }

    #[tokio::test]
    async fn falha_no_insert_desfaz_a_remocao() {
        let pool = pool().await;
        seed(&pool, "c1").await;
        let before = rows(&pool, "c1").await;
        // Id repetido: o INSERT falha depois do DELETE já ter rodado na transação.
        let err = apply_ai_result(&pool, "c1", &[ai("dup", "x"), ai("dup", "y")]).await;
        assert!(err.is_err());
        assert_eq!(rows(&pool, "c1").await, before);
        // Continua pendente, pronta pra nova tentativa, e a conexão segue usável.
        let out = apply_ai_result(&pool, "c1", &[ai("n1", "Comprar pão")]).await.unwrap();
        assert_eq!(out, ApplyOutcome::Replaced);
    }

    #[tokio::test]
    async fn edicao_anterior_vence_a_ia() {
        for touch in [
            "UPDATE items SET title = 'pão integral', user_edited = 1 WHERE id = 'c1-a'",
            "UPDATE items SET status = 'done' WHERE id = 'c1-a'",
            "UPDATE items SET in_inbox = 0, user_edited = 1 WHERE id = 'c1-b'",
        ] {
            let pool = pool().await;
            seed(&pool, "c1").await;
            sqlx::query(touch).execute(&pool).await.unwrap();
            let before = rows(&pool, "c1").await;
            let out = apply_ai_result(&pool, "c1", &[ai("n1", "Comprar pão")]).await.unwrap();
            assert_eq!(out, ApplyOutcome::Kept, "{touch}");
            let after = rows(&pool, "c1").await;
            assert_eq!(after.len(), 2);
            for (b, a) in before.iter().zip(&after) {
                assert_eq!((&b.0, &b.1), (&a.0, &a.1), "{touch}");
                assert_eq!(a.4, "done");
            }
        }
    }

    #[tokio::test]
    async fn captura_removida_nao_reaparece() {
        let pool = pool().await;
        seed(&pool, "c1").await;
        sqlx::query("DELETE FROM items WHERE capture_id = 'c1'").execute(&pool).await.unwrap();
        let out = apply_ai_result(&pool, "c1", &[ai("n1", "Comprar pão")]).await.unwrap();
        assert_eq!(out, ApplyOutcome::Missing);
        assert!(rows(&pool, "c1").await.is_empty());
    }

    #[tokio::test]
    async fn resposta_vazia_so_marca_done() {
        let pool = pool().await;
        seed(&pool, "c1").await;
        assert_eq!(apply_ai_result(&pool, "c1", &[]).await.unwrap(), ApplyOutcome::Kept);
        let r = rows(&pool, "c1").await;
        assert_eq!(r.len(), 2);
        assert!(r.iter().all(|x| x.4 == "done"));
    }

    #[tokio::test]
    async fn o_que_vem_depois_de_um_evento_anda_junto() {
        let pool = pool().await;
        seed(&pool, "c1").await;
        let set = |sql: &'static str| sqlx::query(sql).execute(&pool);
        set("UPDATE items SET type = 'event', date = '2026-12-10', time = '14:00', duration_min = 60 WHERE id = 'c1-a'").await.unwrap();
        set("UPDATE items SET date = '2026-12-10', time = '15:15', after_id = 'c1-a' WHERE id = 'c1-b'").await.unwrap();
        let after = || async {
            let (date, time): (String, String) =
                sqlx::query_as("SELECT date, time FROM items WHERE id = 'c1-b'").fetch_one(&pool).await.unwrap();
            format!("{date} {time}")
        };

        set("UPDATE items SET time = '16:30' WHERE id = 'c1-a'").await.unwrap();
        assert_eq!(after().await, "2026-12-10 17:45");
        set("UPDATE items SET duration_min = 30 WHERE id = 'c1-a'").await.unwrap();
        assert_eq!(after().await, "2026-12-10 17:15");
        set("UPDATE items SET time = '23:30' WHERE id = 'c1-a'").await.unwrap();
        assert_eq!(after().await, "2026-12-11 00:15");
        set("UPDATE items SET time = '16:30' WHERE id = 'c1-a'").await.unwrap();
        assert_eq!(after().await, "2026-12-10 17:15");
        set("UPDATE items SET time = NULL WHERE id = 'c1-a'").await.unwrap();
        set("UPDATE items SET title = 'outro', time = '16:30' WHERE id = 'c1-a'").await.unwrap();
        assert_eq!(after().await, "2026-12-10 17:15");
    }
}
