import { getCurrentWindow } from "@tauri-apps/api/window";

/** Barra de título própria: a janela não usa a do sistema. Fechar só esconde (o Rust cuida disso). */
export function TitleBar() {
  const win = getCurrentWindow();
  return (
    <div className="titlebar" data-tauri-drag-region>
      <div className="lights">
        <button aria-label="Fechar" title="Fechar" tabIndex={-1} onClick={() => win.close()}>×</button>
        <button aria-label="Minimizar" title="Minimizar" tabIndex={-1} onClick={() => win.minimize()}>–</button>
        <button aria-label="Maximizar" title="Maximizar" tabIndex={-1} onClick={() => win.toggleMaximize()}>+</button>
      </div>
    </div>
  );
}
