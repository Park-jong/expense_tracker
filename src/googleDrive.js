import { toCSV, parseCSV } from './csv';
import { parseBudgets, BudgetFileCorruptError } from './budget';
import { parseRecurring, toRecurringFile, RecurringFileCorruptError } from './recurring';

const CLIENT_ID =process.env.REACT_APP_GOOGLE_CLIENT_ID;

const SCOPES = 'https://www.googleapis.com/auth/drive.file';
const FILE_NAME = '가계부.csv';
const BUDGET_FILE_NAME = '가계부-예산.json';
const RECURRING_FILE_NAME = '가계부-반복.json';
const STORAGE_KEY = 'gd_token';

let tokenClient = null;
let accessToken = null;
let tokenExpiresAt = 0;
let fileIds = {}; // 이 세션에서 만든 파일 이름별 id (저장이 겹쳐도 같은 파일에 쓰기 위함)
let writeChain = Promise.resolve(); // 모든 쓰기를 차례로 실행하는 체인

// Google Identity Services 스크립트 동적 로드
function loadGIS() {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts) return resolve();
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

// 인증 초기화 + sessionStorage에서 토큰 복원
export async function initAuth() {
  await loadGIS();
  tokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID,
    scope: SCOPES,
    callback: () => { },
  });

  const stored = sessionStorage.getItem(STORAGE_KEY);
  if (stored) {
    const { token, expiresAt } = JSON.parse(stored);
    if (Date.now() < expiresAt) {
      accessToken = token;
      tokenExpiresAt = expiresAt;
      return true;
    }
    sessionStorage.removeItem(STORAGE_KEY);
  }
  return false;
}

// 로그인 - 액세스 토큰 요청 (첫 로그인은 동의 화면, 이후엔 자동)
export function signIn() {
  return new Promise((resolve, reject) => {
    tokenClient.callback = (response) => {
      if (response.error) return reject(response);
      accessToken = response.access_token;
      tokenExpiresAt = Date.now() + (response.expires_in ?? 3600) * 1000;
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ token: accessToken, expiresAt: tokenExpiresAt }));
      resolve(accessToken);
    };
    tokenClient.requestAccessToken({ prompt: accessToken ? '' : 'consent' });
  });
}

// 로그아웃
export function signOut() {
  if (accessToken) {
    window.google.accounts.oauth2.revoke(accessToken);
  }
  accessToken = null;
  tokenExpiresAt = 0;
  fileIds = {}; // 다른 계정의 파일 id 가 섞이지 않게
  sessionStorage.removeItem(STORAGE_KEY);
}

export function isSignedIn() {
  return !!accessToken && Date.now() < tokenExpiresAt;
}

// 토큰이 없거나 만료됨. 팝업은 사용자 클릭에서만 열 수 있어 여기서는 signIn 하지 않는다
export class TokenExpiredError extends Error {
  constructor(message = '로그인이 만료되었습니다') {
    super(message);
    this.name = 'TokenExpiredError';
  }
}

function ensureToken() {
  if (!isSignedIn()) throw new TokenExpiredError();
}

// ── Drive API 호출 ──────────────────────────────────────────

async function driveRequest(url, options = {}) {
  // 한계: 업로드 중 타임아웃이면 서버에는 파일이 이미 생겼을 수 있다. AbortSignal.timeout 은 jsdom 등 일부 환경에 없어 ?. 로 호출
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout?.(30000),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...options.headers,
    },
  });
  if (!res.ok) throw new Error(`Drive API 오류: ${res.status}`);
  return res;
}

// 기존 파일 ID 검색
async function findFileId(name = FILE_NAME) {
  if (fileIds[name]) return fileIds[name];
  const q = encodeURIComponent(`name='${name}' and trashed=false`);
  const res = await driveRequest(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`
  );
  const data = await res.json();
  return data.files?.[0]?.id ?? null;
}

// Drive에서 거래 데이터 불러오기
export async function loadTransactions() {
  await ensureToken();
  const fileId = await findFileId();
  if (!fileId) return null; // 파일 없음 = 첫 실행

  const res = await driveRequest(
    `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`
  );
  const text = await res.text();
  return parseCSV(text);
}

// 이름별 파일 저장 (없으면 생성, 있으면 덮어쓰기). 쓰기는 호출 순서대로 하나씩 실행하고, 앞 저장이 실패해도 다음은 실행한다
function saveFile(name, mimeType, content) {
  const run = async () => {
    ensureToken();
    const fileId = await findFileId(name);

    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify({ name, mimeType })], { type: 'application/json' }));
    form.append('file', new Blob([content], { type: mimeType }));

    if (fileId) {
      await driveRequest(
        `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=multipart`,
        { method: 'PATCH', body: form }
      );
    } else {
      const res = await driveRequest(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
        { method: 'POST', body: form }
      );
      const created = await res.json();
      if (created?.id) fileIds[name] = created.id;
    }
  };
  const result = writeChain.then(run);
  writeChain = result.catch(() => { });
  return result;
}

// JSON 파일 불러오기. 파일이 없으면 null, 본문 손상만 ErrorClass 로 변환하고 다운로드 오류는 그대로 전파
async function loadJsonFile(name, parse, ErrorClass, label) {
  ensureToken();
  const fileId = await findFileId(name);
  if (!fileId) return null;

  const res = await driveRequest(
    `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`
  );
  const text = await res.text();
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ErrorClass(`${label}을 읽을 수 없습니다: JSON 형식이 아닙니다`);
  }
  try {
    return parse(raw);
  } catch (e) {
    throw new ErrorClass(e?.message || undefined);
  }
}

// Drive에 거래 데이터 저장
export function saveTransactions(transactions) {
  return saveFile(FILE_NAME, 'text/csv', toCSV(transactions));
}

// Drive에서 예산 불러오기. 파일이 없으면 null, 손상된 파일이면 BudgetFileCorruptError
export function loadBudgets() {
  return loadJsonFile(BUDGET_FILE_NAME, parseBudgets, BudgetFileCorruptError, '예산 파일');
}

// Drive에 예산 저장
export function saveBudgets(budgets) {
  return saveFile(BUDGET_FILE_NAME, 'application/json', JSON.stringify(budgets));
}

// Drive에서 반복 거래 규칙 불러오기. 파일이 없으면 null, 손상된 파일이면 RecurringFileCorruptError
export function loadRecurring() {
  return loadJsonFile(RECURRING_FILE_NAME, parseRecurring, RecurringFileCorruptError, '반복 거래 파일');
}

// Drive에 반복 거래 규칙 저장. 거래 CSV 와는 별도 파일
export function saveRecurring(rules) {
  return saveFile(RECURRING_FILE_NAME, 'application/json', JSON.stringify(toRecurringFile(rules)));
}
