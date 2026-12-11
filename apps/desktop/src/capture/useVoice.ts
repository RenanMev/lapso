import { useCallback, useEffect, useRef, useState } from "react";
import { Channel } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { explainAi } from "../lib/ai";
import { DEFAULT_VOICE_SHORTCUT, NothingHeard, getVoiceSettings, recorder, type VoiceSettings } from "../lib/audio";

type Phase = "idle" | "recording" | "transcribing";

const STOPPED: Record<string, string> = {
  limit: "Parei em 2 minutos. Fale de novo para continuar.",
  device: "O microfone foi desconectado. Este é o texto até ali.",
};

export function useVoice(onText: (text: string) => void) {
  const [settings, setSettings] = useState<VoiceSettings>({ config: null, mic: "", shortcut: DEFAULT_VOICE_SHORTCUT });
  const [phase, setPhase] = useState<Phase>("idle");
  const [live, setLive] = useState(false);
  const levels = useRef<number[]>([]);
  const [notice, setNotice] = useState<{ text: string; retry?: boolean } | null>(null);
  const phaseRef = useRef<Phase>("idle");
  const run = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const request = useRef(new AbortController());

  const go = (next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  };

  const inOrder = (f: () => Promise<unknown>) => (queue.current = queue.current.catch(() => {}).then(f));

  const load = async () => {
    const loaded = await getVoiceSettings();
    setSettings(loaded);
    return loaded;
  };

  const start = async () => {
    const id = ++run.current;
    setNotice(null);
    setLive(false);
    levels.current = [];
    go("recording");
    const { config, mic } = await load().catch(() => settings);
    if (id !== run.current) return;
    if (!config) {
      go("idle");
      return setNotice({ text: "Para falar, escolha a transcrição de voz em Ajustes." });
    }
    const onLevel = new Channel<number>();
    onLevel.onmessage = (level) => {
      if (id !== run.current) return;
      levels.current.push(level);
      setLive(true);
    };
    try {
      await inOrder(() => recorder.start(mic, onLevel));
    } catch {
      if (id !== run.current) return;
      go("idle");
      setNotice({ text: "Não consegui abrir o microfone. Veja se ele está conectado e liberado no sistema." });
    }
  };

  const transcribe = async (reason?: string) => {
    const id = ++run.current;
    setNotice(null);
    go("transcribing");
    request.current = new AbortController();
    let after: typeof notice = null;
    try {
      await inOrder(recorder.stop);
      const text = await recorder.transcribe(settings.config!, request.current.signal);
      if (id !== run.current) return;
      onText(text);
      void inOrder(recorder.discard);
      if (reason && STOPPED[reason]) after = { text: STOPPED[reason] };
    } catch (e) {
      if (id !== run.current) return;
      after =
        e instanceof NothingHeard
          ? { text: "Não ouvi nada. Confira o microfone e fale de novo." }
          : { text: explainAi(e, settings.config?.provider === "local"), retry: true };
    }
    go("idle");
    setNotice(after);
  };

  const toggle = () => {
    if (phaseRef.current === "idle") void start();
    else if (phaseRef.current === "recording") void transcribe();
  };

  const cancel = useCallback(() => {
    run.current++;
    request.current.abort();
    phaseRef.current = "idle";
    setPhase("idle");
    setNotice(null);
    queue.current = queue.current.catch(() => {}).then(recorder.discard).catch(() => {});
  }, []);

  const onStopped = useRef((_: string) => {});
  onStopped.current = (reason) => phaseRef.current === "recording" && void transcribe(reason);

  useEffect(() => {
    load().catch(console.warn);
    const reopen = () => {
      setNotice((n) => (n?.retry ? n : null));
      load().catch(console.warn);
    };
    const events = [listen("capture:open", reopen), listen<string>("voice:stopped", (e) => onStopped.current(e.payload))];
    return () => {
      events.forEach((un) => un.then((f) => f()));
    };
  }, []);

  return { phase, live, levels, notice, enabled: !!settings.config, shortcut: settings.shortcut, toggle, retry: () => transcribe(), cancel };
}
