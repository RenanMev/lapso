export function validateApiUrl(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const value = raw.trim();
  if (!value) return { ok: true, value: "" };

  const invalidUrl = { ok: false, error: "Informe uma URL válida com http:// ou https://." } as const;
  if (!/^https?:\/\/[^/\\?#]/i.test(value)) return invalidUrl;

  try {
    const url = new URL(value);
    if (!url.hostname || url.search || url.hash || /[?#]/.test(value)) return invalidUrl;
    if (url.username || url.password || /^https?:\/\/[^/\\?#]*@/i.test(value)) {
      return { ok: false, error: "Remova o usuário e a senha da URL." };
    }
    return { ok: true, value: (url.origin + url.pathname).replace(/\/+$/, "") };
  } catch {
    return invalidUrl;
  }
}
