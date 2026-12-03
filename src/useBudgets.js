import { loadBudgets, saveBudgets } from './googleDrive';
import { mergeBudgets, sanitizeBudgets, BudgetFileCorruptError } from './budget';
import { loadGuestBudgets, saveGuestBudgets, clearGuestBudgets } from './guestBudgetStorage';
import { useDriveDoc } from './useDriveDoc';

const CFG = {
  load: () => loadBudgets(),
  save: (v) => saveBudgets(v),
  merge: (data, guest) => mergeBudgets(data, guest),
  sanitize: (v) => sanitizeBudgets(v),
  same: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  loadGuest: () => loadGuestBudgets(),
  saveGuest: (v) => saveGuestBudgets(v),
  clearGuest: () => clearGuestBudgets(),
  CorruptError: BudgetFileCorruptError,
};

// 예산 상태 + 동기화 훅. 거래와는 별개의 실패 영역이다.
// authState: App 의 'idle' | 'loading' | 'signed-in' | 'error'
export function useBudgets(authState) {
  const { value: budgets, setValue: setBudgets, syncState, loadFailed, loadError, loading, retry, retrySave, overwriteDrive } =
    useDriveDoc(authState, CFG);
  return { budgets, setBudgets, syncState, loadFailed, loadError, loading, retry, retrySave, overwriteDrive };
}
