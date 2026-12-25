import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import apiHandler from '../api/v2/index.js';
import booksHandler from '../api/books.js';
import { askGeminiJson } from '../api/_lib/geminiJson.js';
import { certificateNumber, isValidCertificateNumber } from '../src/lib/workflow.js';
import { reservationCode } from '../src/lib/loans.js';

function response() {
  const res = { headers: {}, statusCode: 0, body: '' };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  res.status = (code) => { res.statusCode = code; return res; };
  res.end = (body = '') => { res.body = body; return res; };
  res.json = (data) => res.end(JSON.stringify(data));
  return res;
}

describe('API addresses', () => {
  it('answers a malformed escape with 404 instead of crashing', async () => {
    const res = response();
    await apiHandler({ method: 'GET', headers: {}, query: { path: 'hundred/%zz/description' } }, res);
    expect(res.statusCode).toBe(404);
  });

  it('never lists hidden books', () => {
    const res = response();
    booksHandler({ method: 'GET', query: { all: 'true' } }, res);
    expect(JSON.parse(res.body).every((b) => b.visible !== false)).toBe(true);
  });
});

describe('Gemini request', () => {
  const ok = (text) => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) });

  it('sends the key in a header, never in the address', async () => {
    const fetchFn = vi.fn(async () => ok('{"results":[]}'));
    expect((await askGeminiJson({ apiKey: 'test-key', prompt: 'x', fetchFn })).json).toEqual({ results: [] });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).not.toContain('test-key');
    expect(init.headers['x-goog-api-key']).toBe('test-key');
  });

  it('tries the next model when one is retired or answers nonsense', async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce(ok('not json'))
      .mockResolvedValueOnce(ok('```json\n{"results":[1]}\n```'));
    expect((await askGeminiJson({ apiKey: 'k', prompt: 'x', fetchFn })).json).toEqual({ results: [1] });
  });

  it('gives up quietly when nothing answers', async () => {
    const fetchFn = vi.fn(async () => { throw new Error('offline'); });
    expect(await askGeminiJson({ apiKey: 'k', prompt: 'x', fetchFn })).toBeNull();
  });
});

describe('public numbers', () => {
  it('do not come from Math.random', () => {
    const spy = vi.spyOn(Math, 'random');
    expect(isValidCertificateNumber(certificateNumber())).toBe(true);
    expect(reservationCode()).toMatch(/^NK-[A-Z2-9]{6}$/);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('hosting rules', () => {
  const { rewrites } = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
  const page = new RegExp(`^${rewrites.at(-1).source}$`);
  it('answers pages with the app, but not missing files', () => {
    for (const path of ['/', '/catalog', '/book/Абай', '/admin/birge']) expect(page.test(path)).toBe(true);
    for (const path of ['/assets/index-old.js', '/data/none.json']) expect(page.test(path)).toBe(false);
  });
});
