// Read-only HTTP access to an allowlist of public data APIs.
export type Fetch = typeof fetch;

export const ALLOWED_HOSTS = ['dadosabertos.camara.leg.br', 'servicodados.ibge.gov.br', 'brasilapi.com.br'];
const TIMEOUT_MS = 20_000;
const USER_AGENT = 'agente-cidadao/0.1 (+https://github.com/folfer/agente-cidadao)';

/** GET a JSON document. Retries once on network errors and 5xx (the Câmara API often answers 502/504). */
export async function getJson<T>(fetchImpl: Fetch, url: string): Promise<T> {
  const host = new URL(url).hostname;
  if (!ALLOWED_HOSTS.includes(host)) throw new Error(`Host not allowed: ${host}`);
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchImpl(url, {
        method: 'GET',
        headers: { accept: 'application/json', 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) return (await res.json()) as T;
      const body = (await res.json().catch(() => null)) as { message?: string; title?: string } | null;
      lastError = `HTTP ${res.status}${body?.message ? `: ${body.message}` : ''}`;
      if (res.status < 500) break;
    } catch (err) {
      lastError = (err as Error).message;
    }
  }
  throw new Error(`Falha ao consultar ${url} (${lastError})`);
}
