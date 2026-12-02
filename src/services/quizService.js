// Client of the «Әдеби квиз» API. Students take the quiz as guests: an attempt is
// opened by the random token the server returned at start (sent in X-Quiz-Token).
// The token stays in this browser only; the server keeps just its hash.
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/firebaseDb';
import { ApiError, errorMessage } from '@/services/api';
import { currentLocale, t } from '@/i18n';

// Readable text for an error of the quiz API.
export function quizError(err) {
  const key = `quiz.errors.${err?.code}`;
  const text = t(key);
  return text !== key ? text : errorMessage(err, currentLocale.value);
}

const STORE_KEY = 'nis_quiz_attempts';

function readStore() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function writeStore(store) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    // storage unavailable (private mode): the attempt still works in this tab
  }
}

const memory = {};

export function rememberAttempt({ attemptId, token, runId, workId }) {
  memory[attemptId] = { token, runId, workId };
  const store = readStore();
  store[attemptId] = { token, runId, workId, savedAt: new Date().toISOString() };
  writeStore(store);
}

export function attemptToken(attemptId) {
  return memory[attemptId]?.token || readStore()[attemptId]?.token || '';
}

// The latest attempt of this browser for a run (restores the quiz after a reload).
export function storedAttemptForRun(runId) {
  const list = Object.entries(readStore())
    .filter(([, v]) => v.runId === runId)
    .sort((a, b) => String(b[1].savedAt).localeCompare(String(a[1].savedAt)));
  return list.length ? { attemptId: list[0][0], ...list[0][1] } : null;
}

export function forgetAttempt(attemptId) {
  delete memory[attemptId];
  const store = readStore();
  delete store[attemptId];
  writeStore(store);
}

async function quizCall(path, { method = 'GET', body, query, attemptId } = {}) {
  const qs = query ? `?${new URLSearchParams(query).toString()}` : '';
  const headers = { Accept: 'application/json' };
  const payload = body !== undefined ? JSON.stringify(body) : undefined;
  if (payload !== undefined) headers['Content-Type'] = 'application/json';
  if (attemptId) headers['X-Quiz-Token'] = attemptToken(attemptId);
  let res;
  try {
    // keepalive lets the last autosave finish when the tab is being closed.
    res = await fetch(`/api/v2/${path}${qs}`, { method, headers, body: payload, keepalive: Boolean(payload) && payload.length < 60000 });
  } catch {
    throw new ApiError(0, 'network_error');
  }
  let json = {};
  try {
    json = await res.json();
  } catch {
    json = {};
  }
  if (!res.ok || json.ok === false) {
    const { error, ok: _ok, ...rest } = json || {}; // eslint-disable-line no-unused-vars
    throw new ApiError(res.status, error || `http_${res.status}`, rest);
  }
  return json.data;
}

export const listWorks = () => quizCall('quiz/works');

export async function startAttempt(payload) {
  const data = await quizCall('quiz/start', { method: 'POST', body: payload });
  rememberAttempt({ attemptId: data.attemptId, token: data.token, runId: data.runId, workId: data.workId });
  const { token: _t, ...view } = data; // eslint-disable-line no-unused-vars
  return view;
}

export const loadAttempt = (attemptId) => quizCall('quiz/attempt', { query: { attemptId }, attemptId });
export const saveAnswers = (attemptId, answers, clientSeq) => quizCall('quiz/attempt/save', { method: 'POST', body: { attemptId, answers, clientSeq }, attemptId });
export const submitAttempt = (attemptId, answers, clientSeq) => quizCall('quiz/attempt/submit', { method: 'POST', body: { attemptId, answers, clientSeq }, attemptId });
export const requestGrading = (attemptId) => quizCall('quiz/attempt/grade', { method: 'POST', body: { attemptId }, attemptId });

// Local draft: a backup of the answers in case the network drops before autosave.
const draftKey = (attemptId) => `nis_quiz_draft_${attemptId}`;
export function readDraft(attemptId) {
  try {
    return JSON.parse(localStorage.getItem(draftKey(attemptId)) || 'null');
  } catch {
    return null;
  }
}
export function writeDraft(attemptId, draft) {
  try {
    localStorage.setItem(draftKey(attemptId), JSON.stringify(draft));
  } catch {
    // ignore
  }
}
export function clearDraft(attemptId) {
  try {
    localStorage.removeItem(draftKey(attemptId));
  } catch {
    // ignore
  }
}

// The public ranking of a run: one document computed by the server.
export function watchBoard(runId, onData, onError) {
  return onSnapshot(doc(db, 'quiz_boards', runId), (snap) => onData(snap.exists() ? snap.data() : null), onError);
}
