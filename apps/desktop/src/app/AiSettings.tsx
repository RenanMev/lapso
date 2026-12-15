import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AI_PROVIDERS, AUDIO_PROVIDERS, AiHttpError, isBigModel, validateApiUrl, type AiProvider } from "@lapso/core";
import { classifyRemote, explainAi, getAiSettings, listModels, saveAi, type AiConfig } from "../lib/ai";
import { listAudio, testAudio } from "../lib/audio";
import { inOrder } from "../lib/saving";
import { AiLogo } from "./AiLogo";
import { Picker, type PickerGroup } from "./Picker";
import { Row, RowError } from "./Row";

/** Para onde vai o que a pessoa escreve ou fala, e o resumo disso na lateral. */
export interface Route {
  state: "Ligada" | "Desligada" | "Sem chave" | "Sem endereço" | "Sem modelo";
  /** Sai do computador. */
  out: boolean;
  text: string;
}

export interface AiSectionProps {
  /** Muda quando uma chave muda em qualquer seção: ela vale para texto e voz. */
  version: number;
  /** Salva e avisa. Com `null`, salva sem avisar. */
  onSave: (work: () => Promise<void>, message?: string | null) => Promise<void>;
  onKey: (baseUrl: string, saved: boolean) => Promise<void>;
  onRoute: (route: Route) => void;
}

type Field = "key" | "url" | "model";
type TestState = { kind: "running" | "ok" } | { kind: "error"; msg: string };

interface Kind {
  id: "ai" | "audio";
  providers: readonly AiProvider[];
  isBig: (model: string) => boolean;
  off: string;
  /** Completa "Falta a chave. Até lá, …" */
  until: string;
  local: string;
  cloud: (to: string) => string;
  modelHelp: string;
  list: typeof listModels;
  test: (cfg: AiConfig) => Promise<unknown>;
}

export const TEXT_AI: Kind = {
  id: "ai",
  providers: AI_PROVIDERS,
  isBig: isBigModel,
  off: "Escolha um serviço. Até lá, o Lapso entende as frases sozinho.",
  until: "o Lapso entende as frases sozinho.",
  local: "O que você escreve vai só para a IA neste endereço.",
  cloud: (to) => `O que você escreve vai para ${to || "a IA neste endereço"}, inclusive enquanto digita.`,
  modelHelp: "Os menores são mais rápidos e baratos, e bastam para o Lapso.",
  list: listModels,
  test: (cfg) => classifyRemote([cfg], "reunião amanhã às 15h", new Date()),
};

export const AUDIO_AI: Kind = {
  id: "audio",
  providers: AUDIO_PROVIDERS,
  isBig: () => false,
  off: "O Lapso não usa o microfone.",
  until: "o Lapso não usa o microfone.",
  local: "Ao terminar de falar, o áudio vai só para o servidor neste endereço.",
  cloud: (to) => `Ao terminar de falar, o áudio vai para ${to || "o serviço neste endereço"}. Ele nunca é gravado em disco.`,
  modelHelp: "Transforma a sua voz em texto. Qualquer modelo da lista serve.",
  list: listAudio,
  test: testAudio,
};

const groupsOf = ({ id, providers }: Kind): PickerGroup[] => [
  // Na IA de texto, quem desliga é a escolha no topo da seção.
  { options: id === "audio" ? [{ value: "", label: "Desligada" }] : [] },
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
const refused = (e: unknown) => e instanceof AiHttpError && (e.status === 401 || e.status === 403);

function routeOf(kind: Kind, def: AiProvider | undefined, hasKey: boolean, url: string, model: string): Route {
  const missing = (state: Route["state"], what: string): Route => ({ state, out: false, text: `${what} Até lá, ${kind.until}` });
  if (!def) return { state: "Desligada", out: false, text: kind.off };
  if (def.kind === "cloud" && !hasKey) return missing("Sem chave", "Falta a chave.");
  if (def.kind !== "cloud" && !url) return missing("Sem endereço", "Falta um endereço válido.");
  if (!model) return missing("Sem modelo", "Falta escolher o modelo.");
  if (def.kind === "local") return { state: "Ligada", out: false, text: kind.local };
  return { state: "Ligada", out: true, text: kind.cloud(def.kind === "cloud" ? def.label : "") };
}

/** Um serviço de IA: qual é, a chave ou o endereço, o modelo e o teste. */
export function AiSettings({ kind, version, onSave, onKey, onRoute, children }: AiSectionProps & { kind: Kind; children?: ReactNode }) {
  const id = (name: string) => `${kind.id}-${name}`;
  const providerOf = (provider: string) => kind.providers.find((p) => p.id === provider);

  const [provider, setProvider] = useState("");
  const [model, setModel] = useState("");
  /** O endereço no campo, e o último válido, que é o que está salvo. */
  const [typedUrl, setTypedUrl] = useState("");
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  /** `null` enquanto o cofre não responde. */
  const [keyHint, setKeyHint] = useState<string | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [test, setTest] = useState<TestState | null>(null);
  const picked = useRef(false);
  const query = useRef(0);

  const def = providerOf(provider);
  const baseUrl = def?.kind === "cloud" ? def.baseUrl : url;

  /** Sem chave ou endereço, o serviço fica escolhido, mas com o endereço vazio: nada é enviado a ele. */
  const persist = (provider: string, model: string, usableUrl: string, message?: string | null) =>
    onSave(() => saveAi(kind.id, { provider, model, baseUrl: usableUrl }), message);

  /** Confere a chave e os modelos do serviço. `saved` é o endereço já salvo; sem ele, salva a escolha. */
  const refresh = async (id: string, customUrl: string, current: string, saved?: string) => {
    const q = ++query.current;
    const d = providerOf(id);
    const base = d?.kind === "cloud" ? d.baseUrl : customUrl;
    setKeyHint(null);
    let failed = false;
    const hint = base
      ? await invoke<string | null>("ai_key_hint", { url: base }).catch(() => {
          failed = true;
          return null;
        })
      : null;
    if (q !== query.current) return;
    setKeyHint(hint ?? "");
    const usable = d?.kind === "cloud" && !hint ? "" : base;
    if (saved === undefined) void persist(id, current, usable);
    else if (d && !failed && saved !== usable) void persist(id, current, usable, null);
    if (!d || !base || (d.kind === "cloud" && !d.publicModels && !hint)) return setModels([]);
    let list: string[] = [];
    try {
      list = await kind.list({ provider: id, baseUrl: base });
    } catch (e) {
      if (q === query.current && refused(e)) setErrors((x) => ({ ...x, key: explainAi(e, false) }));
    }
    if (q !== query.current) return;
    setModels(list);
    if (!list.length || picked.current || list.includes(current)) return;
    const next = d.recommended.find((x) => list.includes(x)) ?? list.find((x) => !kind.isBig(x)) ?? list[0]!;
    setModel(next);
    void persist(id, next, usable, null);
  };

  useEffect(() => {
    let active = true;
    void inOrder(() => getAiSettings(kind.id)).then((s) => {
      if (!active) return;
      const model = s.model || providerOf(s.provider)?.recommended[0] || "";
      setProvider(s.provider);
      setModel(model);
      picked.current = !!s.model;
      setTypedUrl(s.baseUrl);
      setUrl(s.baseUrl);
      setErrors({});
      void refresh(s.provider, s.baseUrl, model, s.baseUrl);
    });
    return () => {
      active = false;
    };
  }, [version]);

  const route = keyHint === null ? null : routeOf(kind, def, !!keyHint, url, model);
  useEffect(() => {
    if (route) onRoute(route);
  }, [route?.state, route?.text]);

  const changed = (field: Field) => {
    setTest(null);
    setErrors((e) => ({ ...e, [field]: undefined }));
  };

  const choose = (id: string) => {
    if (id === provider) return;
    const d = providerOf(id);
    const next = d?.kind === "cloud" ? "" : (d?.baseUrl ?? "");
    const model = d?.recommended[0] ?? "";
    picked.current = false;
    setProvider(id);
    setModel(model);
    setTypedUrl(next);
    setUrl(next);
    setKey("");
    setModels([]);
    setErrors({});
    setTest(null);
    void refresh(id, next, model);
  };

  const chooseModel = (m: string) => {
    picked.current = true;
    setModel(m);
    changed("model");
    void persist(provider, m, def?.kind === "cloud" && !keyHint ? "" : baseUrl);
  };

  /** Ao sair do campo. Um endereço inválido não fica valendo, nem o de antes. */
  const commitUrl = () => {
    const read = validateApiUrl(typedUrl);
    const next = read.ok ? read.value : "";
    if (!read.ok) setErrors((e) => ({ ...e, url: read.error }));
    if (next === url) return;
    setUrl(next);
    void refresh(provider, next, model);
  };

  const saveKey = async (): Promise<boolean> => {
    const typed = key.trim();
    const fail = (field: Field, message: string) => {
      setErrors((e) => ({ ...e, [field]: message }));
      return false;
    };
    if (!typed) return fail("key", "Cole a sua chave.");
    if (!baseUrl) return fail("url", "Informe o endereço da IA.");
    const q = query.current;
    try {
      await kind.list({ provider, baseUrl }, typed);
    } catch (e) {
      if (q !== query.current) return false;
      if (refused(e)) return fail("key", explainAi(e, false));
    }
    if (q !== query.current) return false;
    try {
      await invoke("set_ai_key", { url: baseUrl, key: typed });
    } catch (e) {
      return fail("key", `Não deu pra guardar a chave no cofre do sistema: ${String(e)}`);
    }
    setKey("");
    await onKey(baseUrl, true);
    return true;
  };

  const removeKey = async () => {
    try {
      await invoke("set_ai_key", { url: baseUrl, key: "" });
    } catch (e) {
      return setErrors((x) => ({ ...x, key: `Não deu pra remover a chave: ${String(e)}` }));
    }
    setKey("");
    setTest(null);
    document.getElementById(id("key"))?.focus();
    await onKey(baseUrl, false);
  };

  const runTest = async () => {
    const found: Partial<Record<Field, string>> = {};
    if (def?.kind === "cloud" && !key.trim() && !keyHint) found.key = "Cole a sua chave.";
    if (!baseUrl) found.url = errors.url ?? "Informe o endereço da IA.";
    if (!model) found.model = "Escolha um modelo.";
    setErrors(found);
    if (Object.keys(found).length) return;
    setTest({ kind: "running" });
    if (key.trim() && !(await saveKey())) return setTest(null);
    const result = await kind.test({ provider, baseUrl, model }).then(
      (): TestState => ({ kind: "ok" }),
      (e): TestState => ({ kind: "error", msg: explainAi(e, def?.kind !== "cloud") }),
    );
    setTest((t) => (t?.kind === "running" ? result : t));
  };

  const available = (list: readonly string[] = []) => list.filter((m) => !models.length || models.includes(m));
  const recommended = available(def?.recommended);
  const others = new Set([...available(def?.models), ...models].filter((m) => !recommended.includes(m)));
  const big = kind.isBig(model);

  const described = (field: Field) => id(errors[field] ? `${field}-error` : `${field}-help`);
  const error = (field: Field) => errors[field] && <RowError id={id(`${field}-error`)}>{errors[field]}</RowError>;

  return (
    <>
      <Row wide label="Serviço" labelId={id("provider-label")} htmlFor={id("provider")}>
        <Picker
          id={id("provider")}
          labelId={id("provider-label")}
          value={provider}
          groups={groupsOf(kind)}
          icon={(p) => <AiLogo provider={p} />}
          placeholder="Escolha"
          empty="Nada com esse nome"
          onChange={choose}
        />
      </Row>

      {def && def.kind !== "cloud" && (
        <Row wide label="Endereço" htmlFor={id("url")} below={error("url")}>
          <input
            id={id("url")}
            className="input"
            type="url"
            placeholder="http://localhost:1234/v1"
            value={typedUrl}
            aria-invalid={!!errors.url}
            aria-describedby={errors.url && described("url")}
            onChange={(e) => {
              setTypedUrl(e.target.value);
              changed("url");
            }}
            onBlur={commitUrl}
            onKeyDown={(e) => e.key === "Enter" && commitUrl()}
          />
        </Row>
      )}

      {def && def.kind !== "local" && (
        <Row
          wide
          label={def.kind === "custom" ? "Chave (se precisar)" : "Chave"}
          htmlFor={id("key")}
          helpId={id("key-help")}
          help={
            keyHint ? (
              "Para trocar, cole outra. Vale para texto e voz."
            ) : def.keyPage ? (
              <>
                Crie a sua em <span className="selectable">{def.keyPage}</span>. Ela fica no cofre de senhas do sistema.
              </>
            ) : (
              "Fica no cofre de senhas do sistema."
            )
          }
          below={error("key")}
        >
          <form
            className="ctl"
            onSubmit={(e) => {
              e.preventDefault();
              void saveKey();
            }}
          >
            <input
              id={id("key")}
              type="password"
              autoComplete="off"
              className={`input${keyHint ? " saved" : ""}`}
              placeholder={keyHint || "Cole a chave aqui"}
              value={key}
              aria-invalid={!!errors.key}
              aria-describedby={described("key")}
              onChange={(e) => {
                setKey(e.target.value);
                changed("key");
              }}
            />
            {keyHint && !key ? (
              <button type="button" className="btn" onClick={removeKey}>
                Remover
              </button>
            ) : (
              <button className="btn">Salvar</button>
            )}
          </form>
        </Row>
      )}

      {def && (
        <Row
          wide
          label="Modelo"
          labelId={id("model-label")}
          htmlFor={id("model")}
          below={
            error("model") || (
              <p id={id("model-help")} className={`full help${big ? " big-model" : ""}`} role="status">
                {big ? "Não precisa de um modelo tão grande. Um menor já basta, é mais rápido e gasta menos." : kind.modelHelp}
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
              </p>
            )
          }
        >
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
            describedBy={described("model")}
            onChange={chooseModel}
          />
        </Row>
      )}

      {def && (
        <Row
          label="Testar a conexão"
          help={
            <span role="status" className={test?.kind === "error" ? "error" : test?.kind === "ok" ? "ok" : undefined}>
              {test ? (test.kind === "error" ? test.msg : test.kind === "ok" ? "Funcionou" : "Testando…") : "Confira se está tudo certo."}
            </span>
          }
        >
          <button className="btn" onClick={runTest} disabled={test?.kind === "running"}>
            Testar
          </button>
        </Row>
      )}

      {def && children}
    </>
  );
}
