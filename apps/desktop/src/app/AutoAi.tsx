import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AI_PROVIDERS, CHEAPEST } from "@lapso/core";
import { explainAi, getAiSettings, getAiUses, listModels, type AiUse } from "../lib/ai";
import { getSetting, setSetting } from "../lib/db";
import { inOrder } from "../lib/saving";
import { AiLogo } from "./AiLogo";
import type { AiSectionProps, Route } from "./AiSettings";
import { Picker } from "./Picker";
import { Row, RowError, SwitchRow } from "./Row";

const labelOf = (provider: string) => AI_PROVIDERS.find((p) => p.id === provider)!.label;

function routeOf(saved: string[], on: string[]): Route {
  const [first, ...others] = CHEAPEST.filter((t) => saved.includes(t.provider) && on.includes(t.provider)).map((t) => labelOf(t.provider));
  if (!saved.length) return { state: "Sem chave", out: false, text: "Falta uma chave. Até lá, o Lapso entende as frases sozinho." };
  if (!first) return { state: "Desligada", out: false, text: "Nenhuma IA ligada: o Lapso entende as frases sozinho." };
  return {
    state: "Ligada",
    out: true,
    text: `O que você escreve vai para ${first}, a mais barata, inclusive enquanto digita.${others.length ? ` Se falhar, vai para ${others.join(", depois ")}.` : ""}`,
  };
}

/** As chaves salvas, para o Lapso usar sempre a mais barata. */
export function AutoAi({ version, onSave, onKey, onRoute }: AiSectionProps) {
  const [saved, setSaved] = useState<string[] | null>(null);
  const [on, setOn] = useState<string[]>([]);
  const [adding, setAdding] = useState("");
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const busy = useRef(false);

  useEffect(() => {
    let active = true;
    (async () => {
      // `null`: não há chave. Se o cofre não respondeu, não dá para saber, e nada é mudado.
      const hints = await Promise.all(CHEAPEST.map((t) => invoke<string | null>("ai_key_hint", { url: t.baseUrl }).catch(() => undefined)));
      const [list, current] = await inOrder(() => Promise.all([getSetting("ai_auto_on"), getAiSettings()]));
      if (!active) return;
      const without = CHEAPEST.filter((_, i) => hints[i] === null).map((t) => t.provider);
      const wanted = (list?.split(",") ?? [current.provider]).filter((p) => p && !without.includes(p));
      if (wanted.length ? wanted.join(",") !== list : list) onSave(() => setSetting("ai_auto_on", wanted.join(",")), null);
      setSaved(CHEAPEST.filter((_, i) => hints[i]).map((t) => t.provider));
      setOn(wanted);
    })();
    return () => {
      active = false;
    };
  }, [version]);

  const route = saved && routeOf(saved, on);
  useEffect(() => {
    if (route) onRoute(route);
  }, [route?.state, route?.text]);

  if (!saved) return null;

  const change = (next: string[]) => {
    setOn(next);
    onSave(() => setSetting("ai_auto_on", next.join(",")));
  };

  const add = async () => {
    if (busy.current) return;
    busy.current = true;
    const target = CHEAPEST.find((t) => t.provider === adding)!;
    try {
      if (!key.trim()) throw "Cole a sua chave.";
      await listModels(target, key.trim()).catch((e) => {
        throw explainAi(e, false);
      });
      await invoke("set_ai_key", { url: target.baseUrl, key: key.trim() }).catch((e) => {
        throw `Não deu pra guardar a chave no cofre do sistema: ${String(e)}`;
      });
      const next = [...on.filter((p) => p !== adding), adding];
      setSaved([...saved, adding]);
      setOn(next);
      setAdding("");
      setKey("");
      await onSave(() => setSetting("ai_auto_on", next.join(",")), null);
      await onKey(target.baseUrl, true);
      document.getElementById(`auto-${adding}`)?.focus();
    } catch (e) {
      setError(String(e));
    } finally {
      busy.current = false;
    }
  };

  const rest = CHEAPEST.filter((t) => !saved.includes(t.provider));

  return (
    <>
      <h3>Suas chaves</h3>
      <p className="help">Da mais barata para a mais cara.</p>
      {CHEAPEST.filter((t) => saved.includes(t.provider)).map((t) => (
        <SwitchRow
          key={t.provider}
          id={`auto-${t.provider}`}
          label={labelOf(t.provider)}
          help={`${t.model}${t.provider === "gemini" ? ". No plano grátis, o Google usa o que você escreve para melhorar os produtos dele." : ""}`}
          checked={on.includes(t.provider)}
          onChange={(checked) => change(checked ? [...on, t.provider] : on.filter((p) => p !== t.provider))}
        />
      ))}
      {rest.length > 0 && (
        <Row
          wide
          label="Adicionar chave"
          labelId="auto-add-label"
          htmlFor="auto-add"
          helpId="auto-help"
          help={
            adding ? (
              <>
                Crie a sua em <span className="selectable">{AI_PROVIDERS.find((p) => p.id === adding)!.keyPage}</span>. Ela fica no cofre de senhas do sistema.
              </>
            ) : (
              "Fica no cofre de senhas do sistema."
            )
          }
          below={
            adding && (
              <form
                className="ctl full"
                onSubmit={(e) => {
                  e.preventDefault();
                  void add();
                }}
              >
                <input
                  className="input"
                  type="password"
                  autoComplete="off"
                  autoFocus
                  aria-label="Chave"
                  placeholder="Cole a chave aqui"
                  value={key}
                  aria-invalid={!!error}
                  aria-describedby={error ? "auto-error" : "auto-help"}
                  onChange={(e) => {
                    setKey(e.target.value);
                    setError("");
                  }}
                />
                <button className="btn primary">Adicionar</button>
                {error && <RowError id="auto-error">{error}</RowError>}
              </form>
            )
          }
        >
          <Picker
            id="auto-add"
            labelId="auto-add-label"
            value={adding}
            groups={[{ options: rest.map((t) => ({ value: t.provider, label: labelOf(t.provider) })) }]}
            icon={(p) => <AiLogo provider={p} />}
            placeholder="Escolha a IA"
            empty="Nada com esse nome"
            onChange={(p) => {
              setAdding(p);
              setError("");
            }}
          />
        </Row>
      )}
    </>
  );
}

export function AiUses() {
  const [uses, setUses] = useState<AiUse[]>([]);
  useEffect(() => {
    getAiUses().then(setUses);
  }, []);
  if (!uses.length) return null;
  return (
    <details className="ai-uses">
      <summary>O que cada frase usou</summary>
      <ul>
        {uses.map((u, i) => (
          <li key={i}>
            <span>
              {u.text}
              {u.failed.length > 0 && <small>{u.failed.join(" e ")} não respondeu</small>}
            </span>
            <b>{u.model || "Sem IA"}</b>
          </li>
        ))}
      </ul>
    </details>
  );
}
