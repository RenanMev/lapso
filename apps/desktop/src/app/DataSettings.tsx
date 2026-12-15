import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { toISODate } from "@lapso/core";
import { notifyChanged } from "../lib/db";

interface Summary {
  added: number;
  updated: number;
  same: number;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const describe = ({ added, updated, same }: Summary) =>
  [
    count(added, "item novo", "itens novos"),
    count(updated, "atualizado", "atualizados"),
    `${same} sem mudança`,
  ].join(", ");

/** Guardar uma cópia dos itens em um arquivo e trazê-la de volta. Vale na hora, sem esperar o Salvar. */
export function DataSettings() {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState<Summary | null>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const busy = useRef(false);
  const box = useRef<HTMLDivElement>(null);

  // A resposta aparece no fim dos Ajustes, onde a barra de Salvar a cobriria.
  useEffect(() => {
    if (message || error) box.current?.scrollIntoView({ block: "nearest" });
  }, [message, error, pending]);

  /** Uma janela do sistema por vez, e o erro já vem pronto para mostrar. */
  const run = async (fn: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await fn();
    } catch (e) {
      setMessage("");
      setPending(null);
      setError(String(e));
    } finally {
      busy.current = false;
    }
  };

  const show = (text: string, summary: Summary | null = null) => {
    setError("");
    setMessage(text);
    setPending(summary);
  };

  const exportItems = () =>
    run(async () => {
      const saved = await invoke<number | null>("export_items", { name: `lapso-backup-${toISODate(new Date())}.json` });
      if (saved !== null) show(count(saved, "item salvo.", "itens salvos."));
    });

  const pick = () =>
    run(async () => {
      const summary = await invoke<Summary | null>("read_backup");
      if (!summary) return;
      if (summary.added + summary.updated) show(`${describe(summary)}.`, summary);
      else show("Tudo o que está nesse arquivo já está aqui.");
    });

  const confirm = () =>
    run(async () => {
      importButton.current?.focus();
      const summary = await invoke<Summary>("import_backup");
      show(`Importado: ${describe(summary)}.`);
      await notifyChanged().catch((e) => console.warn("Falha ao avisar as janelas", e));
    });

  const cancel = () => {
    importButton.current?.focus();
    show("");
  };

  return (
    <div ref={box} className="field data" role="group" aria-labelledby="data-label" aria-describedby="data-help">
      <span className="label" id="data-label">
        Seus dados
      </span>
      <div className="choices">
        <button className="btn" onClick={exportItems}>
          Exportar
        </button>
        <button className="btn" ref={importButton} onClick={pick}>
          Importar
        </button>
      </div>
      <span className="help" id="data-help">
        A cópia não é protegida por senha. Guarde em um lugar seguro.
      </span>
      <div role="status">{message}</div>
      {error && (
        <span className="error" role="alert">
          {error}
        </span>
      )}
      {pending && (
        <>
          <span className="help">Nada daqui é apagado. Depois de importar, o Ctrl+Z não volta ao que veio antes.</span>
          <div className="choices">
            <button className="btn primary" autoFocus onClick={confirm}>
              Juntar aos meus itens
            </button>
            <button className="btn" onClick={cancel}>
              Agora não
            </button>
          </div>
        </>
      )}
    </div>
  );
}
