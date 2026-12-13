import { findManagerTab } from './singleton';
import { managerUrl } from './urls';

// 工具栏、快捷键、设置页共享同一个锁和单例范围。
export async function openManager(): Promise<void> {
  await navigator.locks.request('tabstation:open-manager', openManagerUnlocked);
}

async function openManagerUnlocked(): Promise<void> {
  const url = managerUrl();
  const [{ settings }, current, tabs] = await Promise.all([
    chrome.storage.local.get('settings') as Promise<{
      settings?: { managerPageScope?: 'global' | 'per-window' };
    }>,
    chrome.windows.getLastFocused(),
    chrome.tabs.query({}),
  ]);
  const scope = settings?.managerPageScope ?? 'global';
  // 无聚焦窗口时（current.id 缺失或为 WINDOW_ID_NONE）统一按「无当前窗口」处理
  const currentWindowId =
    current.id === undefined || current.id === chrome.windows.WINDOW_ID_NONE
      ? chrome.windows.WINDOW_ID_NONE
      : current.id;
  const existing = findManagerTab(tabs, url, scope, currentWindowId);
  if (existing) {
    await chrome.windows.update(existing.windowId, { focused: true });
    if (existing.id !== undefined) await chrome.tabs.update(existing.id, { active: true });
  } else {
    await chrome.tabs.create(
      currentWindowId === chrome.windows.WINDOW_ID_NONE
        ? { url }
        : { url, windowId: currentWindowId },
    );
  }
}
