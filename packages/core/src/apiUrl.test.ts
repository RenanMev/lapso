import { describe, expect, it } from "vitest";
import { validateApiUrl } from "./apiUrl";

describe("validateApiUrl", () => {
  it.each([
    ["https://H/api\\v1/", "https://h/api/v1"],
    ["https://h/a\tb/", "https://h/ab"],
    ["", ""],
    ["   ", ""],
    ["http://example.com", "http://example.com"],
    ["https://example.com", "https://example.com"],
    ["http://localhost:8787", "http://localhost:8787"],
    ["http://127.0.0.1:8787", "http://127.0.0.1:8787"],
    ["  https://example.com/api///  ", "https://example.com/api"],
  ])("valida %j e retorna %j", (raw, value) => {
    expect(validateApiUrl(raw)).toEqual({ ok: true, value });
  });

  it.each([
    "texto inválido",
    "https://",
    "ftp://example.com",
    "file:///tmp/api",
    "javascript:alert(1)",
    "https://h/api?x=1",
    "https://h#a",
    "https://h?",
    "https://h#",
  ])("rejeita URL inválida %j", (raw) => {
    expect(validateApiUrl(raw)).toEqual({ ok: false, error: "Informe uma URL válida com http:// ou https://." });
  });

  it.each([
    "https://:@h",
    "https://@h",
    "https://user:pass@example.com",
    "https://user@example.com",
  ])("rejeita credenciais em %j", (raw) => {
    expect(validateApiUrl(raw)).toEqual({ ok: false, error: "Remova o usuário e a senha da URL." });
  });
});
