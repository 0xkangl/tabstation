import { ownPagePrefix } from './urls';

// 等待存储和退场动画期间，标签可能已移动或开始导航。忽略加载状态、标题等无关变化。
export async function windowMatchesSnapshot(windowId: number, snapshot: chrome.tabs.Tab[]) {
  const current = await chrome.tabs.query({ windowId });
  const extBase = ownPagePrefix();
  const expected = snapshot.filter((tab) => tab.windowId === windowId);
  const byId = new Map(
    current.filter((tab) => tab.windowId === windowId).map((tab) => [tab.id, tab]),
  );
  return (
    expected.length > 0 &&
    expected.length === byId.size &&
    expected.every((tab) => {
      const live = byId.get(tab.id);
      return (
        tab.id !== undefined &&
        live &&
        live.index === tab.index &&
        live.url === tab.url &&
        !live.pendingUrl?.startsWith(extBase) &&
        live.pendingUrl === tab.pendingUrl &&
        live.pinned === tab.pinned
      );
    })
  );
}
