// 비로그인(게스트) 상태의 값을 localStorage에 저장/복원하는 공통 함수. 읽기 실패·손상 시 empty() 를 돌려준다
export const guestStore = (key, empty, sanitize, toStored = (v) => v) => ({
  load: () => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return empty();
      return sanitize(JSON.parse(raw));
    } catch {
      return empty();
    }
  },
  // 저장. 성공 여부 반환
  save: (value) => {
    try {
      localStorage.setItem(key, JSON.stringify(toStored(value)));
      return true;
    } catch {
      return false;
    }
  },
  // 삭제. 성공 여부 반환
  clear: () => {
    try {
      localStorage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  },
});
