// 모듈 내부 토큰 상태는 initAuth 의 sessionStorage 복원 경로로 채운다
const loadFresh = async () => {
  let mod;
  jest.isolateModules(() => {
    mod = require('./googleDrive');
  });
  await mod.initAuth();
  return mod;
};

const res = ({ json } = {}) => ({ ok: true, status: 200, json: async () => json ?? {}, text: async () => '' });
const tx = (id, description) => ({ id, date: '2026-01-01', type: 'expense', category: '식비', description, amount: 1000 });

let requestAccessToken;

beforeEach(() => {
  requestAccessToken = jest.fn();
  window.google = { accounts: { oauth2: { initTokenClient: jest.fn(() => ({ requestAccessToken })) } } };
  sessionStorage.setItem('gd_token', JSON.stringify({ token: 't', expiresAt: Date.now() + 3600 * 1000 }));
  global.fetch = jest.fn();
});

afterEach(() => {
  delete window.google;
  delete global.fetch;
  sessionStorage.clear();
});

describe('saveTransactions (googleDrive 비모킹)', () => {
  it('파일이 없을 때 동시에 두 번 저장해도 POST 는 한 번, 두 번째는 PATCH 이고 마지막 본문이 두 번째 내용', async () => {
    fetch.mockImplementation(async (url, options = {}) => {
      if (options.method === 'POST') return res({ json: { id: 'new1' } });
      if (options.method === 'PATCH') return res();
      return res({ json: { files: [] } }); // 검색: 항상 파일 없음
    });
    const { saveTransactions } = await loadFresh();

    await Promise.all([saveTransactions([tx(1, '첫째')]), saveTransactions([tx(1, '첫째'), tx(2, '둘째')])]);

    const writes = fetch.mock.calls.filter(([, o]) => o?.method);
    expect(writes.map(([, o]) => o.method)).toEqual(['POST', 'PATCH']);
    expect(writes[1][0]).toContain('/files/new1?');
    const lastFile = writes[1][1].body.get('file');
    const text = await new Promise((resolve) => {
      const fr = new FileReader(); // jsdom Blob 에는 text() 가 없음
      fr.onload = () => resolve(fr.result);
      fr.readAsText(lastFile);
    });
    expect(text).toContain('둘째');
  });

  it('토큰이 만료되면 TokenExpiredError 로 끝나고 로그인 팝업을 열지 않는다', async () => {
    sessionStorage.setItem('gd_token', JSON.stringify({ token: 't', expiresAt: Date.now() - 1000 }));
    const { saveTransactions, TokenExpiredError } = await loadFresh();

    await expect(saveTransactions([tx(1, 'a')])).rejects.toBeInstanceOf(TokenExpiredError);
    expect(requestAccessToken).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fetch 에 타임아웃 signal 을 넘긴다', async () => {
    const original = AbortSignal.timeout; // jsdom 에는 없을 수 있어 임시로 stub
    const fakeSignal = { fake: true };
    AbortSignal.timeout = jest.fn(() => fakeSignal);
    try {
      fetch.mockResolvedValue(res({ json: { files: [] } }));
      const { loadTransactions } = await loadFresh();
      await loadTransactions();
      expect(AbortSignal.timeout).toHaveBeenCalledWith(30000);
      expect(fetch.mock.calls[0][1].signal).toBe(fakeSignal);
    } finally {
      if (original) AbortSignal.timeout = original;
      else delete AbortSignal.timeout;
    }
  });

  it('signOut 후 다시 로그인해 저장하면 캐시된 id 로 PATCH 하지 않고 먼저 검색한다', async () => {
    fetch.mockImplementation(async (url, options = {}) => {
      if (options.method === 'POST') return res({ json: { id: 'new1' } });
      return res({ json: { files: [] } });
    });
    const mod = await loadFresh();
    window.google.accounts.oauth2.revoke = jest.fn();
    await mod.saveTransactions([tx(1, 'a')]);
    mod.signOut();
    sessionStorage.setItem('gd_token', JSON.stringify({ token: 't2', expiresAt: Date.now() + 3600 * 1000 }));
    await mod.initAuth();
    fetch.mockClear();
    await mod.saveTransactions([tx(1, 'a')]);
    expect(fetch.mock.calls[0][0]).toContain('files?q=');
  });

  it('앞 저장의 fetch 가 실패해도 다음 저장은 실행되고 성공한다', async () => {
    fetch.mockRejectedValueOnce(new Error('net')).mockImplementation(async (url, options = {}) =>
      options.method === 'POST' ? res({ json: { id: 'n' } }) : res({ json: { files: [] } }));
    const { saveTransactions } = await loadFresh();
    const first = saveTransactions([tx(1, 'a')]);
    const second = saveTransactions([tx(1, 'a'), tx(2, 'b')]);
    await expect(first).rejects.toThrow('net');
    await expect(second).resolves.toBeUndefined();
  });
});
