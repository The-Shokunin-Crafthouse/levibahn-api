// Names why a model call failed, for the eval's stderr: the API's error type and
// HTTP status (e.g. "authentication_error 401", "not_found_error 404"). The route
// itself only says "interrupted" in-band; the eval must say why (Levi's run,
// 2026-11-30). Never prints the key: the SDK's error carries none.

export function describeUpstream(e: unknown): string {
  const err = e as { status?: number; name?: string; message?: string; error?: { type?: string; error?: { type?: string } }; requestID?: string };
  const type = err?.error?.error?.type ?? err?.error?.type ?? err?.name ?? 'unknown_error';
  const status = typeof err?.status === 'number' ? String(err.status) : 'no-status';
  const rid = err?.requestID ? ` request ${err.requestID}` : '';
  const msg = (err?.message ?? String(e)).replace(/\s+/g, ' ').slice(0, 160);
  return `${type} ${status}${rid}: ${msg}`;
}
