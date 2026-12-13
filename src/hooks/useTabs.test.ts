import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getChromeMock } from '../test/chrome-mock';
import { makeTab, makeWindow } from '../test/factories';
import { useTabs } from './useTabs';

describe('useTabs', () => {
  it('内容相同的刷新复用快照，嵌套 mutedInfo 也按值比较', async () => {
    const { chromeMock } = getChromeMock();
    const tab = makeTab({ id: 1, mutedInfo: { muted: false } });
    const win = makeWindow({ id: 1 });
    chromeMock.tabs.query.mockImplementation(async () => [{ ...tab, mutedInfo: { muted: false } }]);
    chromeMock.windows.getAll.mockImplementation(async () => [{ ...win }]);
    const { result } = renderHook(() => useTabs());
    await waitFor(() => expect(result.current.tabs).toHaveLength(1));
    const previous = result.current;

    await act(async () => chromeMock.tabs.onUpdated.emit(1 as never, {} as never, {} as never));

    expect(result.current.tabs).toBe(previous.tabs);
    expect(result.current.windows).toBe(previous.windows);
  });

  it.each([
    { title: 'Changed' },
    { url: 'https://new.example/' },
    { index: 3 },
    { windowId: 2 },
    { pinned: true },
    { lastAccessed: 500 },
    { mutedInfo: { muted: true } },
    { status: 'complete' as const },
  ])('快照字段变化仍传播：%j', async (patch) => {
    const { chromeMock } = getChromeMock();
    const tab = makeTab({ id: 1, mutedInfo: { muted: false } });
    chromeMock.tabs.query.mockResolvedValue([tab]);
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 }), makeWindow({ id: 2 })]);
    const { result } = renderHook(() => useTabs());
    await waitFor(() => expect(result.current.tabs).toHaveLength(1));
    const previous = result.current.tabs;
    chromeMock.tabs.query.mockResolvedValue([{ ...tab, ...patch }]);

    await act(async () => chromeMock.tabs.onUpdated.emit(1 as never, {} as never, {} as never));

    expect(result.current.tabs).not.toBe(previous);
    expect(result.current.tabs[0]).toMatchObject(patch);
  });

  it('挂载时全量拉取 tabs/windows/currentWindowId', async () => {
    const { chromeMock } = getChromeMock();
    chromeMock.tabs.query.mockResolvedValue([makeTab({ id: 1 })]);
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
    chromeMock.windows.getCurrent.mockResolvedValue(makeWindow({ id: 1 }));
    const { result } = renderHook(() => useTabs());
    await waitFor(() => {
      expect(result.current.tabs).toHaveLength(1);
      expect(result.current.windows).toHaveLength(1);
      expect(result.current.currentWindowId).toBe(1);
    });
  });

  it('tabs 事件触发重查', async () => {
    const { chromeMock } = getChromeMock();
    chromeMock.tabs.query.mockResolvedValue([]);
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
    const { result } = renderHook(() => useTabs());
    await waitFor(() => expect(result.current.tabs).toEqual([]));

    chromeMock.tabs.query.mockResolvedValue([makeTab({ id: 2 })]);
    await act(async () => {
      chromeMock.tabs.onCreated.emit(makeTab({ id: 2 }) as never);
    });
    await waitFor(() => expect(result.current.tabs).toHaveLength(1));
  });

  it('冷却窗口内连发的事件：首个立即重查，其余合并为一次尾随重查', async () => {
    const { chromeMock } = getChromeMock();
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
    renderHook(() => useTabs());
    await waitFor(() => expect(chromeMock.tabs.query).toHaveBeenCalledTimes(1));

    await act(async () => {
      for (let i = 0; i < 5; i++) {
        chromeMock.tabs.onUpdated.emit(1 as never, {} as never, {} as never);
      }
    });
    expect(chromeMock.tabs.query).toHaveBeenCalledTimes(2); // 首个事件立即

    await waitFor(() => expect(chromeMock.tabs.query).toHaveBeenCalledTimes(3)); // 余下 4 个合并成 1 次
    await new Promise((resolve) => setTimeout(resolve, 120)); // 冷却窗口过后不应再有补刷
    expect(chromeMock.tabs.query).toHaveBeenCalledTimes(3);
  });

  it('onReplaced（预渲染换页）也触发重查', async () => {
    const { chromeMock } = getChromeMock();
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
    renderHook(() => useTabs());
    await waitFor(() => expect(chromeMock.tabs.query).toHaveBeenCalledTimes(1));
    await act(async () => {
      chromeMock.tabs.onReplaced.emit(2 as never, 1 as never);
    });
    expect(chromeMock.tabs.query).toHaveBeenCalledTimes(2);
  });

  it('卸载后移除全部监听', async () => {
    const { chromeMock } = getChromeMock();
    const { unmount } = renderHook(() => useTabs());
    await waitFor(() => expect(chromeMock.tabs.query).toHaveBeenCalled());
    unmount();
    const before = chromeMock.tabs.query.mock.calls.length;
    await act(async () => {
      chromeMock.tabs.onRemoved.emit(1 as never, {} as never);
    });
    expect(chromeMock.tabs.query.mock.calls.length).toBe(before);
  });

  it('windowId 不在 windows.getAll() 结果里的 tab（如 devtools/app 窗口）会被过滤掉', async () => {
    const { chromeMock } = getChromeMock();
    chromeMock.tabs.query.mockResolvedValue([
      makeTab({ id: 1, windowId: 1 }),
      makeTab({ id: 2, windowId: 99 }), // 孤儿 tab：不在 windows.getAll() 里
    ]);
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
    chromeMock.windows.getCurrent.mockResolvedValue(makeWindow({ id: 1 }));
    const { result } = renderHook(() => useTabs());
    await waitFor(() => expect(result.current.windows).toHaveLength(1));
    expect(result.current.tabs.map((t) => t.id)).toEqual([1]);
  });

  it('增删标签导致数组位置改变时，仍按 id 复用内容未变的标签对象', async () => {
    const { chromeMock } = getChromeMock();
    const first = makeTab({ id: 1 });
    const second = makeTab({ id: 2 });
    const third = makeTab({ id: 3 });
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
    chromeMock.tabs.query.mockResolvedValueOnce([first, second, third]);
    const { result } = renderHook(() => useTabs());
    await waitFor(() => expect(result.current.tabs).toHaveLength(3));
    const previous = result.current.tabs;

    chromeMock.tabs.query.mockResolvedValue([{ ...second }, { ...third, title: '更新' }]);
    await act(async () => chromeMock.tabs.onRemoved.emit(1 as never, {} as never));

    expect(result.current.tabs).toHaveLength(2);
    expect(result.current.tabs[0]).toBe(previous[1]);
    expect(result.current.tabs[1]).not.toBe(previous[2]);
    expect(result.current.tabs[1].title).toBe('更新');
  });

  describe('慢查询与补查', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('仅 onUpdated 时刷新标签并复用窗口信息', async () => {
      vi.useFakeTimers();
      const { chromeMock } = getChromeMock();
      chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
      const tab = makeTab({ id: 1 });
      chromeMock.tabs.query.mockResolvedValueOnce([tab]);
      const { result } = renderHook(() => useTabs());
      await act(() => vi.advanceTimersByTimeAsync(60));

      const updated = { ...tab, title: '新标题' };
      chromeMock.tabs.query.mockResolvedValue([updated]);
      chromeMock.tabs.onUpdated.emit(
        1 as never,
        { title: updated.title } as never,
        updated as never,
      );
      await act(() => vi.advanceTimersByTimeAsync(60));

      expect(result.current.tabs).toEqual([updated]);
      expect(chromeMock.tabs.query).toHaveBeenCalledTimes(2);
      expect(chromeMock.windows.getAll).toHaveBeenCalledTimes(1);
      expect(chromeMock.windows.getCurrent).toHaveBeenCalledTimes(1);
    });

    it('合流时窗口创建事件不会被后续 onUpdated 降级为仅刷新标签', async () => {
      vi.useFakeTimers();
      const { chromeMock } = getChromeMock();
      const first = makeWindow({ id: 1 });
      const second = makeWindow({ id: 2 });
      chromeMock.windows.getAll.mockResolvedValue([first]);
      const { result } = renderHook(() => useTabs());
      await act(() => vi.advanceTimersByTimeAsync(60));
      await act(async () => chromeMock.tabs.onUpdated.emit(1 as never, {} as never, {} as never));

      const tab = makeTab({ id: 2, windowId: 2 });
      chromeMock.tabs.query.mockResolvedValue([tab]);
      chromeMock.windows.getAll.mockResolvedValue([first, second]);
      chromeMock.windows.getCurrent.mockResolvedValue(second);
      chromeMock.windows.onCreated.emit(second as never);
      chromeMock.tabs.onUpdated.emit(2 as never, {} as never, tab as never);
      await act(() => vi.advanceTimersByTimeAsync(120));

      expect(result.current.windows).toEqual([first, second]);
      expect(result.current.currentWindowId).toBe(2);
      expect(result.current.tabs).toEqual([tab]);
      expect(chromeMock.tabs.query).toHaveBeenCalledTimes(3);
      expect(chromeMock.windows.getAll).toHaveBeenCalledTimes(2);
      expect(chromeMock.windows.getCurrent).toHaveBeenCalledTimes(2);
    });

    it('挂载查询未完成时不并发重查，先展示首轮结果再补查一次并保留最新结果', async () => {
      vi.useFakeTimers();
      const { chromeMock } = getChromeMock();
      chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
      let finishFirst!: (tabs: chrome.tabs.Tab[]) => void;
      let finishNext!: (tabs: chrome.tabs.Tab[]) => void;
      chromeMock.tabs.query
        .mockReturnValueOnce(
          new Promise((resolve) => {
            finishFirst = resolve;
          }),
        )
        .mockReturnValueOnce(
          new Promise((resolve) => {
            finishNext = resolve;
          }),
        );
      const { result } = renderHook(() => useTabs());
      for (let i = 0; i < 3; i++) {
        chromeMock.tabs.onCreated.emit(makeTab({ id: 99 }) as never);
        await act(() => vi.advanceTimersByTimeAsync(70));
      }
      expect(chromeMock.tabs.query).toHaveBeenCalledTimes(1);
      expect(chromeMock.windows.getAll).toHaveBeenCalledTimes(1);
      expect(chromeMock.windows.getCurrent).toHaveBeenCalledTimes(1);

      await act(async () => finishFirst([makeTab({ id: 1 })]));
      expect(result.current.tabs.map((tab) => tab.id)).toEqual([1]);
      await act(() => vi.advanceTimersByTimeAsync(60));
      expect(chromeMock.tabs.query).toHaveBeenCalledTimes(2);
      await act(async () => finishNext([makeTab({ id: 99 })]));
      await act(() => vi.advanceTimersByTimeAsync(120));
      expect(chromeMock.tabs.query).toHaveBeenCalledTimes(2);
      expect(result.current.tabs.map((tab) => tab.id)).toEqual([99]);
    });

    it('更新查询失败保留上次快照，下一次事件能恢复刷新', async () => {
      vi.useFakeTimers();
      const { chromeMock } = getChromeMock();
      chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
      chromeMock.tabs.query
        .mockResolvedValueOnce([makeTab({ id: 1 })])
        .mockRejectedValueOnce(new Error('Query failed'))
        .mockResolvedValueOnce([makeTab({ id: 2 })]);
      const { result } = renderHook(() => useTabs());
      await act(() => vi.advanceTimersByTimeAsync(60));
      chromeMock.tabs.onUpdated.emit(1 as never, {} as never, {} as never);
      await act(() => vi.advanceTimersByTimeAsync(60));
      expect(result.current.tabs.map((tab) => tab.id)).toEqual([1]);
      chromeMock.tabs.onCreated.emit(makeTab({ id: 2 }) as never);
      await act(() => vi.advanceTimersByTimeAsync(60));
      expect(result.current.tabs.map((tab) => tab.id)).toEqual([2]);
    });
  });
});
