import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getChromeMock } from '../../test/chrome-mock';

vi.mock('./sound', () => ({ playCloseSound: vi.fn() }));
vi.mock('./confetti', () => ({ shootConfetti: vi.fn() }));

import { playCloseSound } from './sound';
import { shootConfetti } from './confetti';
import { closeTabsWithEffect } from './batch';

function entry(tabId: number) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return { tabId, el };
}

describe('closeTabsWithEffect', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  it('空列表：无任何副作用', async () => {
    await expect(closeTabsWithEffect([])).resolves.toBe(true);
    expect(getChromeMock().chromeMock.tabs.remove).not.toHaveBeenCalled();
    expect(playCloseSound).not.toHaveBeenCalled();
  });

  it('批量：音效只播一次，粒子按 40ms 错开，动画后统一 remove', async () => {
    const { chromeMock } = getChromeMock();
    const entries = [entry(1), entry(2), entry(3)];
    const done = closeTabsWithEffect(entries);

    expect(playCloseSound).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(0);
    expect(shootConfetti).toHaveBeenCalledTimes(1); // 第 0 行立即
    vi.advanceTimersByTime(40);
    expect(shootConfetti).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(40);
    expect(shootConfetti).toHaveBeenCalledTimes(3);

    expect(chromeMock.tabs.remove).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300); // 最后一行的退场动画
    await expect(done).resolves.toBe(true);
    expect(chromeMock.tabs.remove).toHaveBeenCalledWith([1, 2, 3]);
  });

  it('大批量：错开总时长封顶 600ms，remove 不随行数线性推迟', async () => {
    const { chromeMock } = getChromeMock();
    const entries = Array.from({ length: 61 }, (_, i) => entry(i + 1));
    const done = closeTabsWithEffect(entries);

    // 未封顶时（40ms × 60）要 2.7s 才 remove
    vi.advanceTimersByTime(500);
    expect(chromeMock.tabs.remove).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400); // 600（错开封顶）+ 300（退场）
    await done;
    expect(chromeMock.tabs.remove).toHaveBeenCalledOnce();
    expect(shootConfetti).toHaveBeenCalledTimes(61); // 每行仍各出一次粒子
  });

  it('el 为 null 的行不出粒子但 tab 照常关闭', async () => {
    const { chromeMock } = getChromeMock();
    const done = closeTabsWithEffect([{ tabId: 7, el: null }]);
    vi.advanceTimersByTime(300);
    await done;
    expect(shootConfetti).not.toHaveBeenCalled();
    expect(chromeMock.tabs.remove).toHaveBeenCalledWith([7]);
  });

  it('tab 在动画期间被手动关闭导致 remove reject：不抛出，返回 false', async () => {
    const { chromeMock } = getChromeMock();
    chromeMock.tabs.remove.mockRejectedValueOnce(new Error('No tab with id: 2'));
    const done = closeTabsWithEffect([entry(2)]);
    vi.advanceTimersByTime(300);
    await expect(done).resolves.toBe(false);
  });

  it('remove 整批 reject：本批次仍开着的行摘掉 .closing，不留幽灵行', async () => {
    const { chromeMock } = getChromeMock();
    chromeMock.tabs.remove.mockRejectedValueOnce(new Error('No tab with id: 2'));
    const entries = [entry(1), entry(2), entry(3)];
    const done = closeTabsWithEffect(entries);
    vi.advanceTimersByTime((entries.length - 1) * 40 + 300);
    await done;
    entries.forEach((e) => expect(e.el.classList.contains('closing')).toBe(false));
  });
});
