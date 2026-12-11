import { useEffect, useImperativeHandle, useState, type Ref } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AI_PROVIDERS, CHEAPEST } from "@lapso/core";
import { explainAi, getAiSettings, getAiUses, listModels, type AiUse } from "../lib/ai";
import { getSetting, setSetting } from "../lib/db";
import { AiLogo } from "./AiLogo";
import type { AiSettingsHandle } from "./AiSettings";
import { Picker } from "./Picker";

const labelOf = (provider: string) => AI_PROVIDERS.find((p) => p.id === provider)!.label;

/** As chaves salvas, para o Lapso usar sempre a mais barata. */
export function AutoAi({ ref }: { ref: Ref<AiSettingsHandle> }) {
  const [saved, setSaved] = useState<string[]>([]);
  const [on, setOn] = useState<string[]>([]);
  const [adding, setAdding] = useState("");
  const [key, setKey] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const hasKey = (url: string) => invoke<string | null>("ai_key_hint", { url }).catch(() => null);
      const hints = await Promise.all(CHEAPEST.map((t) => hasKey(t.baseUrl)));
      const [list, current] = await Promise.all([getSetting("ai_auto_on"), getAiSettings()]);
      const providers = CHEAPEST.map((t) => t.provider).filter((_, i) => hints[i]);
      setSaved(providers);
      setOn(list?.split(",") ?? [current.provider]);
    })();
  }, []);

  const inUse = CHEAPEST.filter((t) => saved.includes(t.provider) && on.includes(t.provider));

  /** Devolve as IAs ligadas, ou `null` se a chave não serve. */
  const add = async (): Promise<string[] | null> => {
    const target = CHEAPEST.find((t) => t.provider === adding)!;
    try {
      if (!key.trim()) throw "Cole a sua chave.";
      await listModels(target, key.trim()).catch((e) => {
        throw explainAi(e, false);
      });
      await invoke("set_ai_key", { url: target.baseUrl, key: key.trim() }).catch((e) => {
        throw `Não deu pra guardar a chave no cofre do sistema: ${String(e)}`;
      });
    } catch (e) {
      setError(String(e));
      return null;
    }
    const next = [...on.filter((p) => p !== adding), adding];
    setSaved((s) => [...s, adding]);
    setOn(next);
    setAdding("");
    setKey("");
    return next;
  };

  useImperativeHandle(ref, () => ({
    save: async () => {
      const providers = adding ? await add() : on;
      if (!providers) return false;
      await setSetting("ai_auto_on", providers.join(","));
      return true;
    },
  }));

  return (
    <>
      <div className="field" role="group" aria-labelledby="auto-label">
        <span className="label" id="auto-label">
          Inteligência artificial
        </span>
        {CHEAPEST.filter((t) => saved.includes(t.provider)).map((t) => (
          <label key={t.provider} className="check-field">
            <input
              type="checkbox"
              checked={on.includes(t.provider)}
              onChange={(e) => setOn(e.target.checked ? [...on, t.provider] : on.filter((p) => p !== t.provider))}
            />
            {labelOf(t.provider)}
          </label>
        ))}
        <span className="help" role="status">
          {inUse[0]
            ? `O que você escreve vai para o ${inUse[0].model}, o mais barato, inclusive enquanto digita.${inUse[1] ? ` Se ele falhar, vai para o ${inUse[1].model}.` : ""}`
            : saved.length
              ? "Nenhuma ligada: o Lapso entende as frases sozinho."
              : "Adicione uma ou mais chaves."}
        </span>
        {inUse.some((t) => t.provider === "gemini") && (
          <span className="help">No plano grátis do Gemini, o Google usa o que você escreve para melhorar os produtos dele.</span>
        )}
      </div>

      <div className="field">
        <label id="auto-add-label" htmlFor="auto-add">
          Adicionar chave
        </label>
        <Picker
          id="auto-add"
          labelId="auto-add-label"
          value={adding}
          groups={[{ options: CHEAPEST.filter((t) => !saved.includes(t.provider)).map((t) => ({ value: t.provider, label: labelOf(t.provider) })) }]}
          icon={(p) => <AiLogo provider={p} />}
          placeholder="Escolha a IA"
          empty="Nada com esse nome"
          onChange={(p) => {
            setAdding(p);
            setError("");
          }}
        />
        {adding && (
          <>
            <div className="field-inline">
              <input
                type="password"
                autoComplete="off"
                aria-label="Chave"
                placeholder="Cole a chave aqui"
                value={key}
                aria-invalid={!!error}
                aria-describedby="auto-help"
                onChange={(e) => {
                  setKey(e.target.value);
                  setError("");
                }}
              />
              <button className="btn" onClick={add}>
                Adicionar
              </button>
            </div>
            <span className={error ? "error" : "help"} id="auto-help" role={error ? "alert" : undefined}>
              {error || `Crie a sua em ${AI_PROVIDERS.find((p) => p.id === adding)!.keyPage}. Ela fica no cofre de senhas do sistema.`}
            </span>
          </>
        )}
      </div>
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
