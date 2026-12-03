import { emptyBudgets, sanitizeBudgets } from './budget';
import { guestStore } from './guestStore';

// 비로그인(게스트) 상태의 예산을 localStorage에 저장/복원
export const GUEST_BUDGET_KEY = 'guest_budgets';

const store = guestStore(GUEST_BUDGET_KEY, emptyBudgets, sanitizeBudgets);

export const loadGuestBudgets = store.load;
export const saveGuestBudgets = store.save;
export const clearGuestBudgets = store.clear;
