/** OpenAI 형식 SSE(data: {...choices[0].delta.content}) 조각을 글자로 바꾼다. 줄이 중간에 잘려 와도 이어 붙인다. */
export function createSseParser(onDelta: (text: string) => void) {
  let buf = "";
  const line = (raw: string) => {
    const l = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (!l.startsWith("data:")) return;
    const data = l.slice(5).trim();
    if (!data || data === "[DONE]") return;
    try {
      const t = JSON.parse(data)?.choices?.[0]?.delta?.content;
      if (typeof t === "string" && t) onDelta(t);
    } catch { /* 반쪽 줄은 무시 (다음 조각과 이어지지 않는 경우) */ }
  };
  return {
    push(chunk: string) {
      buf += chunk;
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1); }
    },
    end() { if (buf.trim()) line(buf); buf = ""; },
  };
}

export async function readSse(resp: Response, onDelta: (text: string) => void, signal?: AbortSignal) {
  if (!resp.body) throw new Error("응답을 받을 수 없어요");
  const reader = resp.body.getReader();
  const dec = new TextDecoder();
  const p = createSseParser(onDelta);
  for (;;) {
    if (signal?.aborted) { await reader.cancel().catch(() => {}); break; }
    const { done, value } = await reader.read();
    if (done) break;
    p.push(dec.decode(value, { stream: true }));
  }
  p.end();
}
