import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./styles.css";
import { App } from "./app/App";
import { Capture } from "./capture/Capture";

// As duas janelas carregam o mesmo bundle; o rótulo decide o que mostrar.
const isCapture = getCurrentWindow().label === "capture";
// Fundo transparente antes do primeiro quadro, para a barra não piscar.
if (isCapture) document.body.classList.add("capture-body");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>{isCapture ? <Capture /> : <App />}</React.StrictMode>,
);
