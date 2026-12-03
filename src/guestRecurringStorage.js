import { sanitizeRecurring, toRecurringFile } from './recurring';
import { guestStore } from './guestStore';

// 비로그인(게스트) 상태의 반복 거래 규칙을 localStorage에 저장/복원
export const GUEST_RECURRING_KEY = 'guest_recurring';

const store = guestStore(GUEST_RECURRING_KEY, () => [], sanitizeRecurring, toRecurringFile);

export const loadGuestRecurring = store.load;
export const saveGuestRecurring = store.save;
export const clearGuestRecurring = store.clear;
