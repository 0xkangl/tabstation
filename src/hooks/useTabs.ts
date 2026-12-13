import { useEffect, useState } from 'react';

// Chrome 是唯一数据源。单次刷新期间只记待办，密集事件按 60ms 合流。
const COALESCE_MS = 60;

function sameFields<T extends object>(left: T, right: T): boolean {
  const keys = Object.keys(left) as (keyof T)[];
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.is(left[key], right[key]))
  );
}

function sameTab(left: chrome.tabs.Tab, right: chrome.tabs.Tab): boolean {
  const keys = Object.keys(left) as (keyof chrome.tabs.Tab)[];
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => {
      if (key === 'mutedInfo' && left.mutedInfo && right.mutedInfo) {
        return sameFields(left.mutedInfo, right.mutedInfo);
      }
      return Object.is(left[key], right[key]);
    })
  );
}

function reuseSnapshot<T>(previous: T[], next: T[], equal: (left: T, right: T) => boolean): T[] {
  return previous.length === next.length &&
    previous.every((item, index) => equal(item, next[index]))
    ? previous
    : next;
}

function reuseTabs(previous: chrome.tabs.Tab[], next: chrome.tabs.Tab[]) {
  const byId = new Map(previous.map((tab) => [tab.id, tab]));
  const merged = next.map((tab) => {
    const old = tab.id === undefined ? undefined : byId.get(tab.id);
    return old && sameTab(old, tab) ? old : tab;
  });
  return reuseSnapshot(previous, merged, Object.is);
}

export function useTabs(): {
  tabs: chrome.tabs.Tab[];
  windows: chrome.windows.Window[];
  currentWindowId: number | undefined;
} {
  const [tabs, setTabs] = useState<chrome.tabs.Tab[]>([]);
  const [windows, setWindows] = useState<chrome.windows.Window[]>([]);
  const [currentWindowId, setCurrentWindowId] = useState<number>();

  useEffect(() => {
    let alive = true;
    let running = false;
    let queued = false;
    let cooldown: number | undefined;
    let knownWindows: Set<number> | undefined;
    let windowsDirty = true;

    async function refresh() {
      running = true;
      const includeWindows = windowsDirty || !knownWindows;
      windowsDirty = false;
      try {
        // 标题、图标等普通更新不改变窗口集合。等待整轮结束，包括部分失败的情况。
        const [tabsResult, windowsResult, currentResult] = await Promise.allSettled([
          chrome.tabs.query({}),
          includeWindows ? chrome.windows.getAll() : undefined,
          includeWindows ? chrome.windows.getCurrent() : undefined,
        ]);
        if (!alive) return;
        if (
          tabsResult.status === 'rejected' ||
          windowsResult.status === 'rejected' ||
          currentResult.status === 'rejected'
        ) {
          windowsDirty = true;
          return;
        }
        const allWindows = windowsResult.value;
        if (allWindows && currentResult.value) {
          knownWindows = new Set(allWindows.map((w) => w.id).filter((id) => id !== undefined));
          setWindows((previous) => reuseSnapshot(previous, allWindows, sameFields));
          setCurrentWindowId(currentResult.value.id);
        }
        // tabs.query 还会返回不在 windows.getAll 中的窗口，不能让它们参与去重。
        const knownTabs = tabsResult.value.filter((tab) => knownWindows?.has(tab.windowId));
        setTabs((previous) => reuseTabs(previous, knownTabs));
      } finally {
        running = false;
        if (alive && queued) schedule();
      }
    }

    function schedule() {
      queued = true;
      if (running || cooldown !== undefined) return;
      queued = false;
      cooldown = window.setTimeout(() => {
        cooldown = undefined;
        if (queued) schedule();
      }, COALESCE_MS);
      void refresh();
    }
    const refreshWindows = () => {
      windowsDirty = true;
      schedule();
    };
    void refresh();
    chrome.tabs.onUpdated.addListener(schedule);
    const events = [
      chrome.tabs.onCreated,
      chrome.tabs.onRemoved,
      chrome.tabs.onMoved,
      chrome.tabs.onActivated,
      chrome.tabs.onAttached,
      chrome.tabs.onDetached,
      // 预渲染换页会替换 tabId：不重查则列表里的 id 变陈旧，点击激活/关闭都会打空
      chrome.tabs.onReplaced,
      chrome.windows.onCreated,
      chrome.windows.onRemoved,
      chrome.windows.onFocusChanged,
    ];
    events.forEach((e) => e.addListener(refreshWindows));
    return () => {
      alive = false;
      window.clearTimeout(cooldown);
      chrome.tabs.onUpdated.removeListener(schedule);
      events.forEach((e) => e.removeListener(refreshWindows));
    };
  }, []);

  return { tabs, windows, currentWindowId };
}
