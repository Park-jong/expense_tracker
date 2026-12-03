import { useCallback } from 'react';
import { loadRecurring, saveRecurring } from './googleDrive';
import { mergeRecurring, sanitizeRecurring, applyGenerationUpdates, RecurringFileCorruptError } from './recurring';
import { loadGuestRecurring, saveGuestRecurring, clearGuestRecurring } from './guestRecurringStorage';
import { useDriveDoc } from './useDriveDoc';

const CFG = {
  load: () => loadRecurring(),
  save: (v) => saveRecurring(v),
  merge: (data, guest) => mergeRecurring(data, guest),
  sanitize: (v) => sanitizeRecurring(v),
  same: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  loadGuest: () => loadGuestRecurring(),
  saveGuest: (v) => saveGuestRecurring(v),
  clearGuest: () => clearGuestRecurring(),
  CorruptError: RecurringFileCorruptError,
};

// 반복 거래 규칙 상태 + 동기화 훅. 거래와는 별개의 실패 영역이다.
// authState: App 의 'idle' | 'loading' | 'signed-in' | 'error'
export function useRecurring(authState) {
  const { value: rules, setValue: setRules, source: rulesSource, loaded, syncState, loadFailed, loadError, loading, retry, retrySave, overwriteDrive } =
    useDriveDoc(authState, CFG);

  // 자동 생성 결과(lastGenerated)를 반영: 그 사이 삭제된 규칙이나 이미 앞선 값은 건드리지 않음. 변경이면 저장 대상이 된다.
  const markGenerated = useCallback((updates) => {
    setRules((prev) => applyGenerationUpdates(prev, updates));
  }, [setRules]);

  // 거래 자동 생성에 써도 되는 상태: 현재 인증 상태와 rules 의 출처가 일치할 때만.
  // 로그아웃 직후 한 커밋 동안은 rules 가 아직 Drive 규칙이므로 rulesSource 가 달라 false 가 된다.
  const guestMode = authState === 'idle' || authState === 'error';
  const ready =
    (guestMode && rulesSource === 'guest') ||
    (authState === 'signed-in' && loaded && !loadFailed && rulesSource === 'drive');

  return { rules, rulesSource, setRules, markGenerated, ready, syncState, loadFailed, loadError, loading, retry, retrySave, overwriteDrive };
}
