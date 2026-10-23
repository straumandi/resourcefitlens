/** An API, file or bundled example did not match the boundary contract. */
export class ContractError extends Error {
  name = 'ContractError';
}

/** Bound decoded response bytes before buffering text or parsing JSON. */
export async function readJson(response, limit = 16 * 1024 * 1024) {
  const reader = response.body?.getReader();
  if (!reader) throw new ContractError('The local service returned an empty response.');
  const decoder = new TextDecoder();
  let size = 0;
  const parts = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        // Cancel immediately, including chunked responses with no Content-Length.
        await reader.cancel();
        throw new ContractError('The local service response exceeded its size limit.');
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(parts.join(''));
  } catch {
    throw new ContractError(
      'The local service returned a response that is not JSON. Restart the session.',
    );
  }
}
