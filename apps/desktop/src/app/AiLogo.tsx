import { Icon } from "./Icon";

const LOGOS = import.meta.glob<string>("../assets/ai/*.svg", { eager: true, query: "?url", import: "default" });
const MAKERS: Record<string, string> = { google: "gemini", "x-ai": "xai", mistralai: "mistral", minimaxai: "minimax", "meta-models": "meta" };

const logo = (name: string) => LOGOS[`../assets/ai/${MAKERS[name] ?? name}.svg`];

export function AiLogo({ provider, model = "" }: { provider: string; model?: string }) {
  const src = logo(model.split("/")[0]!) ?? logo(provider);
  if (!src) return <Icon name={provider ? "ai" : "off"} />;
  return <span className="ai-logo" style={{ maskImage: `url("${src}")` }} aria-hidden />;
}
