import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./styles.css";
import { App } from "./app/App";
import { Capture } from "./capture/Capture";
import { Nota } from "./nota/Nota";
import { Tray } from "./tray/Tray";

// Todas as janelas carregam o mesmo bundle; o rótulo decide o que mostrar.
const { label } = getCurrentWindow();
const isCapture = label === "capture";
// Fundo transparente antes do primeiro quadro, para a janela não piscar.
if (isCapture || label === "nota") document.body.classList.add("capture-body");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>{isCapture ? <Capture /> : label === "tray" ? <Tray /> : label === "nota" ? <Nota /> : <App />}</React.StrictMode>,
);
