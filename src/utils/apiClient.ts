export interface SafeJsonResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
  isHtml?: boolean;
}

export async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 12000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const externalSignal = options.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function parseJsonSafely<T>(res: Response): Promise<SafeJsonResult<T>> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const raw = await res.text();
  if (!raw.trim()) {
    return {
      ok: res.ok,
      status: res.status,
      data: null,
      error: res.ok ? undefined : `সার্ভার থেকে খালি উত্তর এসেছে (HTTP ${res.status})।`,
    };
  }
  try {
    const parsed = JSON.parse(raw) as T;
    return {
      ok: res.ok,
      status: res.status,
      data: parsed,
    };
  } catch {
    const isHtml = contentType.includes('text/html') || raw.trimStart().startsWith('<');
    return {
      ok: false,
      status: res.status,
      data: null,
      isHtml,
      error: isHtml
        ? 'API রাউটটি পাওয়া যায়নি (HTML উত্তর এসেছে)। Netlify Functions ডিপ্লয় যাচাই করুন।'
        : `সার্ভার থেকে অবৈধ উত্তর এসেছে (HTTP ${res.status})।`,
    };
  }
}
