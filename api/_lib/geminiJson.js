// One JSON answer from Gemini within a fixed time budget. The key goes in a header,
// never in the URL, so it cannot end up in request logs.
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
// The fast model first: a reader is waiting. Google retires models with a 404, so the
// next one is tried then (the same models as in quizGrader.js).
export const SEARCH_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-flash-latest'];

export async function askGeminiJson({ apiKey, prompt, models = SEARCH_MODELS, budgetMs = 15000, fetchFn = fetch }) {
  const deadline = Date.now() + budgetMs;
  for (const model of models) {
    const left = deadline - Date.now();
    if (left < 1000) break;
    try {
      const res = await fetchFn(`${ENDPOINT}/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 4096, responseMimeType: 'application/json' },
        }),
        signal: AbortSignal.timeout(Math.min(left, 8000)),
      });
      if (!res.ok) {
        console.warn('[gemini]', model, res.status);
        continue;
      }
      const data = await res.json();
      const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
      return { model, json: JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '')) };
    } catch (err) {
      console.warn('[gemini]', model, err?.name || 'error');
    }
  }
  return null;
}
