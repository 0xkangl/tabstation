import { animateElementOut, undoAnimateElementOut, EXIT_MS } from './exit';
import { playCloseSound } from './sound';
import { shootConfetti } from './confetti';

interface CloseEntry {
  tabId: number;
  el: HTMLElement | null;
}

// 批量关闭编排（spec §5.10）：音效一次；纸屑/退场逐行错开 40ms（连环消失）；
// 全部动画结束后统一 tabs.remove
const STAGGER_MS = 40;
// 错开总时长封顶：tabs.remove 要等全部动画结束，40ms × N 在大批量下会让「真正关闭」
// 拖到数秒后（关 50 行 = 2.3s），期间用户看着空白列表却仍能操作已注定关闭的 tab。
// ≤16 行时不触发压缩，时序与现状完全一致
const MAX_STAGGER_TOTAL_MS = 600;

export async function closeTabsWithEffect(entries: CloseEntry[]): Promise<boolean> {
  if (entries.length === 0) return true;
  playCloseSound();
  const stagger =
    entries.length > 1
      ? Math.min(STAGGER_MS, MAX_STAGGER_TOTAL_MS / (entries.length - 1))
      : STAGGER_MS;
  entries.forEach((entry, i) => {
    window.setTimeout(() => {
      if (!entry.el) return;
      const rect = entry.el.getBoundingClientRect();
      shootConfetti(rect.left + rect.width / 2, rect.top + rect.height / 2);
      animateElementOut(entry.el);
    }, i * stagger);
  });
  const total = (entries.length - 1) * stagger + EXIT_MS;
  await new Promise((resolve) => window.setTimeout(resolve, total));
  try {
    await chrome.tabs.remove(entries.map((e) => e.tabId));
    return true;
  } catch {
    // 批量关闭失败时恢复尚存的行，让调用方按实际结果反馈。
    entries.forEach((e) => e.el && undoAnimateElementOut(e.el));
    return false;
  }
}
