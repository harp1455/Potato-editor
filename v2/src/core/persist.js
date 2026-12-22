// 저장 공간 보호 부탁하기: PC 공간이 모자랄 때 브라우저가 이 프로그램의 작업을 먼저 지우지 않게 해요. 한 번만 부탁하고, 거절해도 그대로 써요
let asked = null;
export const askPersist = () => asked || (asked = (async () => { try { return !!(navigator.storage && navigator.storage.persist && await navigator.storage.persist()); } catch (_) { return false; } })());
export const persisted = async () => { try { return !!(navigator.storage && navigator.storage.persisted && await navigator.storage.persisted()); } catch (_) { return false; } };
