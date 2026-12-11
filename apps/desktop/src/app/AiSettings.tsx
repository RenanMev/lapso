import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AI_PROVIDERS, AUDIO_PROVIDERS, AiHttpError, ClassifyError, isBigModel, validateApiUrl, type AiProvider } from "@lapso/core";
import { AiOffline, classifyRemote, getAiSettings, listModels, type AiConfig } from "../lib/ai";
import { listAudio, testAudio } from "../lib/audio";
import { setSetting } from "../lib/db";
import { AiLogo } from "./AiLogo";
import { Picker, type PickerGroup } from "./Picker";

export interface AiSettingsHandle {
  save: () => Promise<boolean>;
}

type Field = "key" | "url" | "model";
type TestState = { kind: "running" | "ok" } | { kind: "error"; msg: string };

function explain(e: unknown, local: boolean): string {
  if (e instanceof AiOffline) {
    return local ? "Não achei a IA neste endereço. Ela está aberta?" : "Não deu pra falar com a IA. Confira a internet.";
  }
  if (e instanceof ClassifyError) return "Este modelo não respondeu como o Lapso precisa. Tente outro.";
  if (e instanceof AiHttpError) {
    if (e.status === 401 || e.status === 403) return "A chave não foi aceita.";
    if (e.status === 402) return "A conta nessa IA está sem crédito.";
    if (e.status === 404) return "Modelo ou endereço não encontrado.";
    if (e.status === 429) return "Essa IA recusou por limite de uso ou falta de crédito.";
    if (e.status < 500) return "A IA recusou o pedido. Confira a chave e o modelo.";
  }
  return "A IA respondeu com erro. Tente de novo daqui a pouco.";
}

interface Kind {
  id: "ai" | "audio";
  label: string;
  providers: readonly AiProvider[];
  isBig: (model: string) => boolean;
  help: (kind?: AiProvider["kind"]) => string;
  modelHelp: string;
  keyHelp?: string;
  list: typeof listModels;
  test: (cfg: AiConfig) => Promise<unknown>;
}

export const TEXT_AI: Kind = {
  id: "ai",
  label: "Inteligência artificial",
  providers: AI_PROVIDERS,
  isBig: isBigModel,
  help: (kind) =>
    !kind
      ? "O Lapso entende as frases sozinho, e nada sai do computador."
      : kind === "local"
        ? "O que você escreve vai só para a IA neste endereço."
        : "O que você escreve é enviado para esta IA, inclusive enquanto digita.",
  modelHelp: "Os menores são mais rápidos e baratos, e bastam para o Lapso.",
  list: listModels,
  test: (cfg) => classifyRemote(cfg, "reunião amanhã às 15h", new Date()),
};

export const AUDIO_AI: Kind = {
  id: "audio",
  label: "Transcrição de voz",
  providers: AUDIO_PROVIDERS,
  isBig: () => false,
  help: (kind) =>
    !kind
      ? "O Lapso não usa o microfone."
      : kind === "local"
        ? "O que você fala vai só para o servidor neste endereço."
        : "O que você fala é enviado para este serviço, só enquanto você grava.",
  modelHelp: "Transforma a sua voz em texto. Qualquer modelo da lista serve.",
  keyHelp: "A chave deste serviço é a mesma para texto e voz.",
  list: listAudio,
  test: testAudio,
};

const groupsOf = (providers: readonly AiProvider[]): PickerGroup[] => [
  { options: [{ value: "", label: "Desligada" }] },
  ...(
    [
      ["Na nuvem", "cloud"],
      ["No seu computador", "local"],
      ["Outras", "custom"],
    ] as const
  ).map(([heading, kind]) => ({
    heading,
    options: providers.filter((p) => p.kind === kind).map((p) => ({ value: p.id, label: p.label })),
  })),
];

const asOptions = (models: readonly string[]) => models.map((m) => ({ value: m, label: m }));

const BLUR_MS = 250;

export function AiSettings({ ref, kind }: { ref: Ref<AiSettingsHandle>; kind: Kind }) {
  const id = (name: string) => `${kind.id}-${name}`;
  const providerOf = (provider: string) => kind.providers.find((p) => p.id === provider);

  const [provider, setProvider] = useState("");
  const [model, setModel] = useState("");
  const [customUrl, setCustomUrl] = useState("");
  const [key, setKey] = useState("");
  const [keyHint, setKeyHint] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [test, setTest] = useState<TestState | null>(null);
  const picked = useRef(false);
  const query = useRef(0);

  const def = providerOf(provider);

  const baseOf = (provider: string, typedUrl: string): string => {
    const d = providerOf(provider);
    if (!d || d.kind === "cloud") return d?.baseUrl ?? "";
    const url = validateApiUrl(typedUrl);
    return url.ok ? url.value : "";
  };

  const refresh = async (id: string, typedUrl: string, typedKey: string) => {
    const q = ++query.current;
    const d = providerOf(id);
    const baseUrl = baseOf(id, typedUrl);
    if (!d || !baseUrl) {
      setKeyHint("");
      setModels([]);
      return;
    }
    const saved = await invoke<string | null>("ai_key_hint", { url: baseUrl }).catch(() => null);
    if (q !== query.current) return;
    setKeyHint(saved ?? "");
    if (d.kind === "cloud" && !d.publicModels && !saved && !typedKey.trim()) return setModels([]);
    let list: string[] = [];
    try {
      list = await kind.list({ provider: id, baseUrl }, typedKey.trim() || undefined);
    } catch (e) {
      const refused = e instanceof AiHttpError && (e.status === 401 || e.status === 403);
      if (q === query.current && refused) setErrors((x) => ({ ...x, key: explain(e, false) }));
    }
    if (q !== query.current) return;
    setModels(list);
    if (list.length && !picked.current) {
      setModel((m) => (list.includes(m) ? m : (d.recommended.find((x) => list.includes(x)) ?? list.find((x) => !kind.isBig(x)) ?? list[0]!)));
    }
  };

  const onBlur = () => {
    const q = query.current;
    setTimeout(() => q === query.current && refresh(provider, customUrl, key), BLUR_MS);
  };

  useEffect(() => {
    getAiSettings(kind.id).then((s) => {
      setProvider(s.provider);
      setModel(s.model || providerOf(s.provider)?.recommended[0] || "");
      picked.current = !!s.model;
      setCustomUrl(s.baseUrl);
      refresh(s.provider, s.baseUrl, "");
    });
  }, []);

  const changed = (field?: Field) => {
    setTest(null);
    if (field) setErrors((e) => ({ ...e, [field]: undefined }));
  };

  const choose = (id: string) => {
    const url = providerOf(id)?.baseUrl ?? "";
    setProvider(id);
    setModel(providerOf(id)?.recommended[0] ?? "");
    picked.current = false;
    setKey("");
    setKeyHint("");
    setModels([]);
    setErrors({});
    setTest(null);
    setCustomUrl(url);
    refresh(id, url, "");
  };

  const read = (keySaved = !!keyHint): AiConfig | null => {
    if (!def) return null;
    const found: Partial<Record<Field, string>> = {};
    const url = validateApiUrl(customUrl);
    if (def.kind === "cloud") {
      if (!key.trim() && !keySaved) found.key = "Cole a sua chave.";
    } else if (!url.ok || !url.value) {
      found.url = url.ok ? "Informe o endereço da IA." : url.error;
    }
    if (!model) found.model = "Escolha um modelo.";
    setErrors(found);
    if (Object.keys(found).length) return null;
    return {
      provider,
      baseUrl: baseOf(provider, customUrl),
      model,
      key: key.trim() || undefined,
    };
  };

  const runTest = async () => {
    const cfg = read();
    if (!cfg) return;
    setTest({ kind: "running" });
    const result = await kind.test(cfg).then(
      (): TestState => ({ kind: "ok" }),
      (e): TestState => ({ kind: "error", msg: explain(e, def?.kind !== "cloud") }),
    );
    setTest((t) => (t?.kind === "running" ? result : t));
  };

  const removeKey = async () => {
    try {
      await invoke("set_ai_key", { url: baseOf(provider, customUrl), key: "" });
      setKey("");
      setTest(null);
      refresh(provider, customUrl, "");
    } catch (e) {
      setErrors((x) => ({ ...x, key: `Não deu pra remover a chave: ${String(e)}` }));
    }
  };

  useImperativeHandle(ref, () => ({
    save: async () => {
      if (!provider) {
        await setSetting(`${kind.id}_provider`, "");
        return true;
      }
      const saved = await invoke<string | null>("ai_key_hint", { url: baseOf(provider, customUrl) }).catch(() => keyHint);
      setKeyHint(saved ?? "");
      const cfg = read(!!saved);
      if (!cfg) return false;
      if (cfg.key) {
        try {
          await invoke("set_ai_key", { url: cfg.baseUrl, key: cfg.key });
        } catch (e) {
          setErrors({ key: `Não deu pra guardar a chave no cofre do sistema: ${String(e)}` });
          return false;
        }
      }
      await setSetting(`${kind.id}_url`, cfg.baseUrl);
      await setSetting(`${kind.id}_model`, cfg.model);
      await setSetting(`${kind.id}_provider`, provider);
      return true;
    },
  }));

  const chooseModel = (m: string) => {
    picked.current = true;
    setModel(m);
    changed("model");
  };

  const available = (list: readonly string[] = []) => list.filter((m) => !models.length || models.includes(m));
  const recommended = available(def?.recommended);
  const others = new Set([...available(def?.models), ...models].filter((m) => !recommended.includes(m)));

  const big = kind.isBig(model);

  const errorProps = (field: Field) => ({
    "aria-invalid": !!errors[field],
    "aria-describedby": errors[field] ? id(`${field}-error`) : undefined,
  });
  const error = (field: Field) =>
    errors[field] && (
      <span className="error" id={id(`${field}-error`)} role="alert">
        {errors[field]}
      </span>
    );

  return (
    <>
      <div className="field">
        <label id={id("provider-label")} htmlFor={id("provider")}>
          {kind.label}
        </label>
        <Picker
          id={id("provider")}
          labelId={id("provider-label")}
          value={provider}
          groups={groupsOf(kind.providers)}
          icon={(p) => <AiLogo provider={p} />}
          placeholder="Escolha"
          empty="Nada com esse nome"
          onChange={choose}
        />
        <span className="help">{kind.help(def?.kind)}</span>
      </div>

      {def && def.kind !== "cloud" && (
        <div className="field">
          <label htmlFor={id("url")}>Endereço</label>
          <input
            id={id("url")}
            type="url"
            placeholder="http://localhost:1234/v1"
            value={customUrl}
            {...errorProps("url")}
            onChange={(e) => {
              setCustomUrl(e.target.value);
              changed("url");
            }}
            onBlur={onBlur}
          />
          {error("url")}
        </div>
      )}

      {def && def.kind !== "local" && (
        <div className="field">
          <label htmlFor={id("key")}>{def.kind === "custom" ? "Chave (se precisar)" : "Chave"}</label>
          <div className="field-inline">
            <input
              id={id("key")}
              type="password"
              autoComplete="off"
              className={keyHint && "saved"}
              placeholder={keyHint || "Cole a chave aqui"}
              value={key}
              {...errorProps("key")}
              aria-describedby={id(errors.key ? "key-error" : "key-help")}
              onChange={(e) => {
                setKey(e.target.value);
                changed("key");
              }}
              onBlur={onBlur}
            />
            {keyHint && (
              <button className="btn" onClick={removeKey}>
                Remover
              </button>
            )}
          </div>
          {error("key")}
          {keyHint && (
            <span className="help" id={id("key-help")}>
              Para trocar, cole outra. {kind.keyHelp}
            </span>
          )}
          {def.keyPage && !keyHint && (
            <span className="help" id={id("key-help")}>
              Crie a sua em <span className="selectable">{def.keyPage}</span>. Ela fica no cofre de senhas do sistema.
            </span>
          )}
        </div>
      )}

      {def && (
        <div className="field">
          <label id={id("model-label")} htmlFor={id("model")}>
            Modelo
          </label>
          <Picker
            id={id("model")}
            labelId={id("model-label")}
            value={model}
            groups={[
              { options: asOptions(recommended).map((o) => ({ ...o, recommended: true })) },
              { heading: recommended.length ? "Outros" : undefined, options: asOptions([...others]) },
            ]}
            icon={(m) => <AiLogo provider={provider} model={m} />}
            placeholder="Escolha o modelo"
            empty={def.kind === "local" ? "Nenhum modelo. O servidor está aberto?" : "Nenhum modelo encontrado"}
            allowCustom
            invalid={!!errors.model}
            describedBy={id(errors.model ? "model-error" : "model-help")}
            onChange={chooseModel}
          />
          {error("model")}
          {!errors.model && (
            <span id={id("model-help")} className={big ? "help big-model" : "help"} role="status">
              {big
                ? "Não precisa de um modelo tão grande. Um menor já basta, é mais rápido e gasta menos."
                : kind.modelHelp}
              {big && recommended[0] && (
                <button
                  type="button"
                  onClick={() => {
                    chooseModel(recommended[0]!);
                    document.getElementById(id("model"))?.focus();
                  }}
                >
                  Usar {recommended[0]}
                </button>
              )}
            </span>
          )}
        </div>
      )}

      {provider && (
        <div className="ai-test">
          <button className="btn" onClick={runTest} disabled={test?.kind === "running"}>
            Testar
          </button>
          <span role="status" className={test?.kind === "error" ? "error" : test?.kind === "ok" ? "ok" : undefined}>
            {test && (test.kind === "error" ? test.msg : test.kind === "ok" ? "Funcionou" : "Testando…")}
          </span>
        </div>
      )}
    </>
  );
}
