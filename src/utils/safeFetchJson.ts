/**
 * Safely parses a Fetch Response as JSON so HTML error pages (e.g. <!DOCTYPE html>
 * from proxies, sleeping servers, or SPA fallbacks) never surface raw
 * "Unexpected token '<'" syntax errors to the user.
 */
export async function safeFetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit,
  fallbackError = 'Request failed. Please try again.',
): Promise<T> {
  const response = await fetch(input, init);
  const rawText = await response.text();
  const trimmed = rawText.trimStart();

  const looksLikeHtml =
    trimmed.startsWith('<!') ||
    trimmed.toLowerCase().startsWith('<html') ||
    (response.headers.get('content-type') || '').toLowerCase().includes('text/html');

  if (looksLikeHtml) {
    throw new Error(
      response.status === 404
        ? 'This server route is not available on the current deployment yet. Redeploy the server update and try again.'
        : 'Server returned an HTML page instead of JSON data. Please retry in a moment.',
    );
  }

  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error('Server returned an invalid response format. Please retry in a moment.');
    }
  }

  if (!response.ok) {
    const errMsg =
      parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `${fallbackError} (HTTP ${response.status})`;
    throw new Error(errMsg);
  }

  return parsed as T;
}
