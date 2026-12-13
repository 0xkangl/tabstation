import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getChromeMock } from '../test/chrome-mock';
import { makeTab, makeWindow } from '../test/factories';
import App from './App';

afterEach(() => vi.useRealTimers());

function seed() {
  const handle = getChromeMock();
  handle.chromeMock.tabs.query.mockResolvedValue([
    makeTab({ id: 1, title: 'Source', url: 'https://a.com/' }),
  ]);
  handle.chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
  return handle;
}

const readItem = { id: 'r1', url: 'https://a.com/', title: 'Saved', savedAt: 1 };

describe('保存与关闭的异步顺序', () => {
  it.each([
    ['all', '收进稍后阅读（保存并关闭）'],
    ['all', '全部收进稍后阅读（保存并关闭，固定与非网页标签除外）'],
    ['window', '保存窗口'],
  ] as const)('%s：%s 必须等持久化成功才关闭源对象', async (mode, title) => {
    const { chromeMock, storageData } = seed();
    storageData.settings = { defaultView: mode, closeWindowAfterSave: true };
    render(<App />);
    await screen.findByText('Source');
    let complete!: () => void;
    chromeMock.storage.local.set.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        complete = resolve;
      }),
    );
    vi.useFakeTimers();

    fireEvent.click(screen.getByRole('button', { name: title }));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(chromeMock.tabs.remove).not.toHaveBeenCalled();
    expect(chromeMock.windows.remove).not.toHaveBeenCalled();

    await act(async () => complete());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    if (mode === 'window') expect(chromeMock.windows.remove).toHaveBeenCalledWith(1);
    else expect(chromeMock.tabs.remove).toHaveBeenCalledWith([1]);
  });

  it.each([
    '收进稍后阅读（保存并关闭）',
    '全部收进稍后阅读（保存并关闭，固定与非网页标签除外）',
    '保存窗口',
  ])('%s：写入失败保留源对象并反馈失败', async (title) => {
    const { chromeMock, storageData } = seed();
    storageData.settings = {
      defaultView: title === '保存窗口' ? 'window' : 'all',
      closeWindowAfterSave: true,
    };
    render(<App />);
    await screen.findByText('Source');
    chromeMock.storage.local.set.mockRejectedValueOnce(new Error('Storage failed'));

    await userEvent.click(screen.getByRole('button', { name: title }));

    expect(await screen.findByText('操作失败，请重试')).toBeInTheDocument();
    expect(chromeMock.tabs.remove).not.toHaveBeenCalled();
    expect(chromeMock.windows.remove).not.toHaveBeenCalled();
  });
});

// docs/specs/2026-12-13-manager-cleanup.md
describe('浏览器操作完成后反馈结果', () => {
  it.each(['聚焦窗口失败', '激活标签失败'])('点击标签时%s，提示失败', async (stage) => {
    const { chromeMock } = seed();
    const focusFailed = stage === '聚焦窗口失败';
    const update = focusFailed ? chromeMock.windows.update : chromeMock.tabs.update;
    update.mockRejectedValueOnce(new Error('Update failed'));
    render(<App />);

    await userEvent.click(await screen.findByText('Source'));

    expect(chromeMock.windows.update).toHaveBeenCalledWith(1, { focused: true });
    if (focusFailed) expect(chromeMock.tabs.update).not.toHaveBeenCalled();
    else expect(chromeMock.tabs.update).toHaveBeenCalledWith(1, { active: true });
    expect(await screen.findByText('操作失败，请重试')).toBeInTheDocument();
  });

  it('拖拽移动失败时提示失败', async () => {
    const { chromeMock, storageData } = seed();
    storageData.settings = { defaultView: 'window' };
    chromeMock.tabs.query.mockResolvedValue([
      makeTab({ id: 1, title: 'Source' }),
      makeTab({ id: 2, title: 'Target', index: 1, url: 'https://b.com/' }),
    ]);
    chromeMock.tabs.move.mockRejectedValueOnce(new Error('Move failed'));
    render(<App />);
    const source = await screen.findByText('Source');
    const target = screen.getByText('Target').closest('li')!;
    // jsdom 不计算布局，给目标行设置可命中的矩形。
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 40, 100, 40));

    vi.useFakeTimers();
    fireEvent.pointerDown(source, { isPrimary: true, button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(document, { clientX: 10, clientY: 20 });
    fireEvent.pointerMove(document, { clientX: 10, clientY: 60 });
    fireEvent.pointerUp(document, { clientX: 10, clientY: 60 });
    // dnd-kit 延迟 50ms 移除拦截点击的文档监听器，避免影响下一个用例。
    await act(() => vi.advanceTimersByTimeAsync(50));

    expect(chromeMock.tabs.move).toHaveBeenCalledWith(1, { windowId: 1, index: 1 });
    expect(screen.getByText('操作失败，请重试')).toBeInTheDocument();
  });

  it('新建窗口等待创建完成才提示成功', async () => {
    const { chromeMock, storageData } = seed();
    storageData.settings = { defaultView: 'window' };
    let complete!: (win: Awaited<ReturnType<typeof chromeMock.windows.create>>) => void;
    chromeMock.windows.create.mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
    render(<App />);

    await screen.findByText('Source');
    await userEvent.click(screen.getByRole('button', { name: '新建窗口' }));
    await waitFor(() => expect(chromeMock.windows.create).toHaveBeenCalledOnce());
    expect(screen.queryByText('已新建窗口')).not.toBeInTheDocument();

    await act(async () => complete({ id: 2, tabs: [] }));
    expect(screen.getByText('已新建窗口')).toBeInTheDocument();
  });

  it('新建窗口被拒绝时提示失败', async () => {
    const { chromeMock, storageData } = seed();
    storageData.settings = { defaultView: 'window' };
    chromeMock.windows.create.mockRejectedValueOnce(new Error('Create failed'));
    render(<App />);

    await screen.findByText('Source');
    await userEvent.click(screen.getByRole('button', { name: '新建窗口' }));

    expect(await screen.findByText('操作失败，请重试')).toBeInTheDocument();
    expect(screen.queryByText('已新建窗口')).not.toBeInTheDocument();
  });

  it('保存后关闭窗口失败时保留快照，不提前提示已关闭', async () => {
    const { chromeMock, storageData } = seed();
    storageData.settings = { defaultView: 'window', closeWindowAfterSave: true };
    chromeMock.windows.remove.mockRejectedValueOnce(new Error('Remove failed'));
    render(<App />);
    const button = await screen.findByRole('button', { name: '保存窗口' });
    vi.useFakeTimers();

    fireEvent.click(button);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.queryByText(/已保存并关闭窗口/)).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.getByText('操作失败，请重试')).toBeInTheDocument();
    expect(storageData.sessions).toMatchObject([{ tabs: [{ url: 'https://a.com/' }] }]);
  });

  it.each([
    ['关闭标签页', false],
    ['关闭该域名全部标签页（固定标签除外）', false],
    ['收进稍后阅读（保存并关闭）', true],
    ['全部收进稍后阅读（保存并关闭，固定与非网页标签除外）', true],
  ] as const)('%s：关闭失败恢复行并保留已写入的数据', async (title, saved) => {
    const { chromeMock, storageData } = seed();
    chromeMock.tabs.remove.mockRejectedValueOnce(new Error('Remove failed'));
    render(<App />);
    const row = (await screen.findByText('Source')).closest('li');
    vi.useFakeTimers();

    fireEvent.click(screen.getByRole('button', { name: title }));
    await act(() => vi.advanceTimersByTimeAsync(1000));

    expect(chromeMock.tabs.remove).toHaveBeenCalledWith([1]);
    expect(row).not.toHaveClass('closing');
    expect(screen.getByText('操作失败，请重试')).toBeInTheDocument();
    if (saved) expect(storageData.readLater).toMatchObject([{ url: 'https://a.com/' }]);
  });
});

describe('稍后阅读打开成功后才移除', () => {
  it('全部打开等待期间重复点击不会创建重复窗口', async () => {
    const { chromeMock, storageData } = seed();
    storageData.readLater = [readItem];
    render(<App />);
    await screen.findByText('Saved');
    let complete!: (win: Awaited<ReturnType<typeof chromeMock.windows.create>>) => void;
    chromeMock.windows.create.mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: '在新窗口打开全部，并清空清单' }));
    await userEvent.click(screen.getByRole('button', { name: '在新窗口打开全部，并清空清单' }));

    expect(chromeMock.windows.create).toHaveBeenCalledTimes(1);
    await act(async () => complete({ id: 2, tabs: [] }));
    await waitFor(() => expect(storageData.readLater).toEqual([]));
  });

  it('删除写入失败恢复退场行，保留清单并提示失败', async () => {
    const { chromeMock, storageData } = seed();
    storageData.readLater = [readItem];
    render(<App />);
    const row = (await screen.findByText('Saved')).closest('li');
    chromeMock.storage.local.set.mockRejectedValueOnce(new Error('Storage failed'));

    await userEvent.click(screen.getByRole('button', { name: '从清单删除' }));

    expect(await screen.findByText('操作失败，请重试')).toBeInTheDocument();
    expect(row).not.toHaveClass('closing');
    expect(storageData.readLater).toEqual([readItem]);
  });

  it.each(['打开并从清单移除', '新窗口打开（并从清单移除）', '全部打开'])(
    '%s：创建失败时保留清单',
    async (title) => {
      const { chromeMock, storageData } = seed();
      storageData.readLater = [readItem];
      render(<App />);
      await screen.findByText('Saved');
      if (title === '打开并从清单移除')
        chromeMock.tabs.create.mockRejectedValueOnce(new Error('No tab'));
      else chromeMock.windows.create.mockRejectedValueOnce(new Error('No window'));

      await userEvent.click(
        title === '全部打开'
          ? screen.getByRole('button', { name: '在新窗口打开全部，并清空清单' })
          : screen.getByRole('button', {
              name: title === '打开并从清单移除' ? readItem.title : title,
            }),
      );

      expect(await screen.findByText('操作失败，请重试')).toBeInTheDocument();
      expect(storageData.readLater).toEqual([readItem]);
      expect(screen.getByText('Saved')).toBeInTheDocument();

      // 失败后解除防重入标记，用户可以立即重试。
      await userEvent.click(
        title === '全部打开'
          ? screen.getByRole('button', { name: '在新窗口打开全部，并清空清单' })
          : screen.getByRole('button', {
              name: title === '打开并从清单移除' ? readItem.title : title,
            }),
      );
      await waitFor(() => expect(storageData.readLater).toEqual([]));
    },
  );

  it('全部打开期间新增的条目不会被清空', async () => {
    const { chromeMock, storageData } = seed();
    storageData.readLater = [readItem];
    render(<App />);
    await screen.findByText('Saved');
    let complete!: (win: Awaited<ReturnType<typeof chromeMock.windows.create>>) => void;
    chromeMock.windows.create.mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: '在新窗口打开全部，并清空清单' }));
    await waitFor(() => expect(chromeMock.windows.create).toHaveBeenCalled());
    const added = { ...readItem, id: 'r2', url: 'https://b.com/', title: 'Added' };
    await act(() => chromeMock.storage.local.set({ readLater: [readItem, added] }));

    await act(async () => complete({ id: 2, tabs: [] }));

    await waitFor(() => expect(storageData.readLater).toEqual([added]));
    expect(screen.getByText('Added')).toBeInTheDocument();
  });
});

describe('会话条目并发修改', () => {
  it('连续移除旧快照下标时拒绝过期操作，不误删其他条目', async () => {
    const { chromeMock, storageData } = seed();
    storageData.sessions = [
      {
        id: 's',
        name: 'Session',
        createdAt: 1,
        tabs: ['A', 'B', 'C'].map((title) => ({
          title,
          url: `https://${title.toLowerCase()}.com/`,
        })),
      },
    ];
    render(<App />);
    await userEvent.click(screen.getByText('已保存窗口'));
    await screen.findByText('A');
    const originalSet = chromeMock.storage.local.set.getMockImplementation()!;
    let complete!: () => Promise<void>;
    chromeMock.storage.local.set.mockImplementationOnce(
      (items) =>
        new Promise<void>((resolve) => {
          complete = async () => {
            await originalSet(items);
            resolve();
          };
        }),
    );
    const buttons = screen.getAllByRole('button', { name: '移除此条' });
    await userEvent.click(buttons[0]);
    await userEvent.click(buttons[1]);

    await act(() => complete());

    expect(await screen.findByText('操作失败，请重试')).toBeInTheDocument();
    expect(
      (storageData.sessions as { tabs: { title: string }[] }[])[0].tabs.map((tab) => tab.title),
    ).toEqual(['B', 'C']);
    expect(screen.getByText('C')).toBeInTheDocument();
  });
});

// docs/specs/2026-12-13-manager-performance.md
describe('关窗前重新核对窗口内容', () => {
  it.each([
    { id: 2 },
    { url: 'https://changed.com/' },
    { pendingUrl: 'https://next.com/' },
    { pinned: true },
    { index: 1 },
    null,
  ])('手动关闭期间变化或查询失败（%j），撤回动画并保留窗口', async (change) => {
    const { chromeMock, storageData } = seed();
    storageData.settings = { defaultView: 'window' };
    render(<App />);
    const button = await screen.findByRole('button', { name: '关闭窗口' });
    const section = button.closest('section');
    vi.useFakeTimers();

    fireEvent.click(button);
    expect(section).toHaveClass('closing');
    if (change) {
      chromeMock.tabs.query.mockResolvedValue([
        makeTab({ id: 1, title: 'Source', url: 'https://a.com/', ...change }),
      ]);
    } else chromeMock.tabs.query.mockRejectedValueOnce(new Error('Query failed'));
    await act(() => vi.advanceTimersByTimeAsync(1000));

    expect(chromeMock.windows.remove).not.toHaveBeenCalled();
    expect(chromeMock.tabs.remove).not.toHaveBeenCalled();
    expect(section).not.toHaveClass('closing');
    expect(
      screen.getByText(change ? '窗口内容已变化，未关闭窗口' : '操作失败，请重试'),
    ).toBeInTheDocument();
  });

  it('一直在导航到管理页的标签，即使两次快照一致也不能关闭', async () => {
    const { chromeMock, storageData } = seed();
    storageData.settings = { defaultView: 'window' };
    chromeMock.tabs.query.mockResolvedValue([
      makeTab({
        id: 1,
        url: 'https://a.com/',
        pendingUrl: 'chrome-extension://test-id/src/manager/index.html',
      }),
    ]);
    render(<App />);
    const button = await screen.findByRole('button', { name: '关闭窗口' });
    vi.useFakeTimers();

    fireEvent.click(button);
    await act(() => vi.advanceTimersByTimeAsync(1000));

    expect(chromeMock.windows.remove).not.toHaveBeenCalled();
    expect(chromeMock.tabs.remove).not.toHaveBeenCalled();
    expect(button.closest('section')).not.toHaveClass('closing');
    expect(screen.getByText('窗口内容已变化，未关闭窗口')).toBeInTheDocument();
  });

  it('自动关窗前新增标签，保留整个窗口和已写入的原快照', async () => {
    const { chromeMock, storageData } = seed();
    storageData.settings = { defaultView: 'window', closeWindowAfterSave: true };
    render(<App />);
    const button = await screen.findByRole('button', { name: '保存窗口' });
    vi.useFakeTimers();

    fireEvent.click(button);
    await act(() => vi.advanceTimersByTimeAsync(0));
    chromeMock.tabs.query.mockResolvedValue([
      makeTab({ id: 1, title: 'Source', url: 'https://a.com/' }),
      makeTab({ id: 2, index: 1 }),
    ]);
    await act(() => vi.advanceTimersByTimeAsync(1000));

    expect(chromeMock.windows.remove).not.toHaveBeenCalled();
    expect(chromeMock.tabs.remove).not.toHaveBeenCalled();
    expect(storageData.sessions).toMatchObject([{ tabs: [{ url: 'https://a.com/' }] }]);
    expect(screen.getByText('窗口内容已变化，未关闭窗口')).toBeInTheDocument();
    expect(screen.queryByText(/已保存并关闭窗口/)).not.toBeInTheDocument();
  });
});
