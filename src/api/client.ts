/**
 * Base API client – fetch wrapper with auth and base URL
 */

import { ApiError } from './ApiError';
import { apiUrl, requestApiUrl } from '../lib/runtimeConfig';
import { activeRegion, checkRegion, isRegionGone } from '../lib/regionEndpoint';

export { ApiError } from './ApiError';

function getToken(): string | null {
  return localStorage.getItem('session_token');
}

/**
 * Send a request to the region in use. When the person picked one and it is gone, move back
 * to the instance's own address; a read is then asked again there, a write is left to fail,
 * since the region may have carried it out before it stopped answering.
 */
async function regionFetch(path: string, init: RequestInit): Promise<Response> {
  const base = apiUrl();
  if (!activeRegion(base)) return fetch(`${base}${path}`, init);
  const method = (init.method ?? 'GET').toUpperCase();
  const again = async () => (method === 'GET' || method === 'HEAD') && !init.signal?.aborted && (await checkRegion(base));
  let res: Response;
  try {
    res = await fetch(`${requestApiUrl()}${path}`, init);
  } catch (err) {
    if (init.signal?.aborted) throw err;
    if (await again()) return fetch(`${base}${path}`, init);
    void checkRegion(base);
    throw err;
  }
  if (isRegionGone(res.status)) {
    if (await again()) return fetch(`${base}${path}`, init);
    void checkRegion(base);
  }
  return res;
}

export async function api<T>(
  path: string,
  init?: RequestInit & { json?: unknown }
): Promise<T> {
  const { json, ...reqInit } = init ?? {};
  const headers: HeadersInit = {
    ...(reqInit.headers as Record<string, string>),
  };
  const token = getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  // Read per request, not once at load: in the desktop app the instance can change
  // (choosing one on the sign-in page, switching accounts) without a reload.
  const res = await regionFetch(path, {
    ...reqInit,
    headers,
    body: json !== undefined ? JSON.stringify(json) : reqInit.body,
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string; error_description?: string; code?: string } & Record<string, unknown>;
    const message = err.error ?? `HTTP ${res.status}`;
    throw new ApiError(message, res.status, err.error_description, err.code, err);
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/** For requests made without `api()` (uploads). Never for a link someone will see. */
export function getApiUrl(): string {
  return requestApiUrl();
}
