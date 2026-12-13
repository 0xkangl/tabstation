import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { getChromeMock } from '../test/chrome-mock';
import { makeTab, makeWindow } from '../test/factories';
import App from './App';

const MANAGER = 'chrome-extension://test-id/src/manager/index.html';

function seedTwoWindows() {
  const { chromeMock } = getChromeMock();
  chromeMock.tabs.query.mockResolvedValue([
    makeTab({ id: 1, windowId: 1, index: 0, title: 'A1', url: 'https://a.com/', active: true }),
    makeTab({ id: 2, windowId: 1, index: 1, title: 'Manager', url: MANAGER }),
    makeTab({ id: 3, windowId: 2, index: 0, title: 'B1', url: 'https://b.com/', active: true }),
  ]);
  chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 }), makeWindow({ id: 2 })]);
  chromeMock.windows.getCurrent.mockResolvedValue(makeWindow({ id: 2 }));
}

// 默认视图是「全部模式」（default-view spec）：断言窗口卡片的用例需先落盘窗口视图
function seedWindowView() {
  getChromeMock().storageData.settings = { defaultView: 'window' };
}

const winBlockOf = (label: string) => {
  const el = screen.getByText(label).closest('section');
  if (!el) throw new Error(`${label} 区块未找到`);
  return el;
};

describe('App', () => {
  // docs/specs/2026-12-13-manager-performance.md
  it('全部模式行无拖拽语义，进入窗口模式后可拖拽', async () => {
    const user = userEvent.setup();
    seedTwoWindows();
    render(<App />);

    expect((await screen.findByText('A1')).closest('li')).not.toHaveAttribute(
      'aria-roledescription',
    );
    await user.click(screen.getByRole('button', { name: '窗口模式' }));

    expect(screen.getByText('A1').closest('li')).toHaveAttribute('aria-roledescription');
  });

  it('打开的移动菜单同步其他窗口标题，保留正确移动目标', async () => {
    const user = userEvent.setup();
    const { chromeMock } = getChromeMock();
    seedTwoWindows();
    render(<App />);
    const row = (await screen.findByText('A1')).closest('li')!;
    await user.click(within(row).getByRole('button', { name: '移动到其他窗口' }));
    expect(screen.getByText('窗口 2 · B1')).toBeInTheDocument();

    const changed = makeTab({
      id: 3,
      windowId: 2,
      title: 'B2',
      url: 'https://b.com/',
      active: true,
    });
    chromeMock.tabs.query.mockResolvedValue([
      makeTab({ id: 1, windowId: 1, index: 0, title: 'A1', url: 'https://a.com/', active: true }),
      makeTab({ id: 2, windowId: 1, index: 1, title: 'Manager', url: MANAGER }),
      changed,
    ]);
    await act(async () =>
      chromeMock.tabs.onUpdated.emit(3 as never, { title: 'B2' } as never, changed as never),
    );

    expect(screen.queryByText('窗口 2 · B1')).not.toBeInTheDocument();
    await user.click(await screen.findByText('窗口 2 · B2'));
    expect(chromeMock.tabs.move).toHaveBeenCalledWith(1, { windowId: 2, index: -1 });
  });

  it('顶栏只保留主题和设置图标，键盘聚焦显示设置提示，Enter 打开扩展选项', async () => {
    const user = userEvent.setup();
    seedTwoWindows();
    render(<App />);
    await screen.findByText('A1');
    const header = within(screen.getByRole('banner'));
    const theme = header.getByRole('button', { name: /切换至/ });
    const settings = screen.getByRole('button', { name: '设置' });
    expect(header.getAllByRole('button')).toEqual([theme, settings]);
    expect(header.queryByText('标签管理')).not.toBeInTheDocument();
    expect(header.queryByText('设置')).not.toBeInTheDocument();
    expect(settings).toHaveAttribute('aria-label', '设置');
    expect(settings.textContent).toBe('');
    expect(settings.querySelector('svg')).toBeInTheDocument();

    await user.tab();
    expect(theme).toHaveFocus();
    await user.tab();
    expect(settings).toHaveFocus();
    expect(screen.getByRole('tooltip')).toHaveTextContent('设置');
    expect(settings).toHaveAccessibleDescription('设置');
    expect(getChromeMock().chromeMock.runtime.openOptionsPage).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');

    expect(getChromeMock().chromeMock.runtime.openOptionsPage).toHaveBeenCalledTimes(1);
  });

  it('顶栏切换主题落盘且保留其他偏好', async () => {
    const user = userEvent.setup();
    seedTwoWindows();
    const { storageData } = getChromeMock();
    storageData.settings = { theme: 'light', visibleTabs: 12 };
    render(<App />);
    await screen.findByText('A1');

    await user.click(screen.getByRole('button', { name: '切换至深色' }));

    expect(await screen.findByRole('button', { name: '切换至浅色' })).toBeInTheDocument();
    expect(storageData.settings).toMatchObject({ theme: 'dark', visibleTabs: 12 });
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('斜杠聚焦搜索，保留修饰键组合与输入框内的斜杠', async () => {
    const user = userEvent.setup();
    seedTwoWindows();
    render(<App />);
    await screen.findByText('A1');
    const input = screen.getByRole('searchbox');

    await user.keyboard('{Control>}/{/Control}');
    expect(input).not.toHaveFocus();
    await user.keyboard('/');
    expect(input).toHaveFocus();
    expect(input).toHaveValue('');
    await user.keyboard('a/b');
    expect(input).toHaveValue('a/b');
  });

  it('窗口模式：当前窗口置顶带「当前」胶囊、管理页隐身且不计数', async () => {
    seedTwoWindows();
    seedWindowView();
    render(<App />);
    await waitFor(() => expect(screen.getByText('窗口 2')).toBeInTheDocument());
    // 当前窗口（id=2）置顶且带胶囊
    const blocks = document.querySelectorAll('.win-block');
    expect(blocks[0]).toHaveTextContent('窗口 2');
    expect(within(blocks[0] as HTMLElement).getByText('当前')).toBeInTheDocument();
    // 窗口 1 有 2 个真实 tab，但管理页隐身 → 只计 1 个
    expect(winBlockOf('窗口 1')).toHaveTextContent('1 个标签页');
    expect(screen.queryByText('Manager')).not.toBeInTheDocument();
    // 窗口卡片列表在 win-flow 容器内（无侧栏时大屏多列瀑布）
    expect(document.querySelector('.main .win-flow .win-block')).not.toBeNull();
  });

  it('Hero 统计：窗口 / 标签页 / 域名 / 待读', async () => {
    seedTwoWindows();
    render(<App />);
    await waitFor(() => expect(screen.getByText('A1')).toBeInTheDocument());
    const stats = document.querySelector('.stats');
    expect(stats).toHaveTextContent('2窗口');
    expect(stats).toHaveTextContent('2标签页');
    expect(stats).toHaveTextContent('2域名');
    expect(stats).toHaveTextContent('0待读');
  });

  it('页脚展示版权年份及 Tab Station 和 OmniKit 链接', async () => {
    seedTwoWindows();
    render(<App />);
    await waitFor(() => expect(screen.getByText('A1')).toBeInTheDocument());

    const footer = within(screen.getByRole('contentinfo'));
    expect(footer.queryByRole('button')).not.toBeInTheDocument();
    expect(footer.getAllByRole('link')).toHaveLength(2);
    expect(footer.getByRole('link', { name: 'Tab Station' })).toHaveAttribute(
      'href',
      'https://tabstation.omnikit.run/',
    );
    expect(footer.getByText(/^© \d{4}$/)).toBeVisible();
    const link = footer.getByRole('link', { name: 'OmniKit' });
    expect(link).toHaveAttribute('href', 'https://omnikit.run/');
    expect(footer.queryByText(/Hangzhou/)).not.toBeInTheDocument();
  });

  it('默认视图：无设置时进全部模式（default-view spec）', async () => {
    seedTwoWindows();
    render(<App />);
    await waitFor(() => expect(screen.getByText('A1')).toBeInTheDocument());
    expect(screen.getByText('全部模式').closest('button')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('窗口 1')).not.toBeInTheDocument();
  });

  it('默认视图设为窗口模式：手动切到全部模式后不被设置带回', async () => {
    seedTwoWindows();
    seedWindowView();
    render(<App />);
    await waitFor(() => expect(screen.getByText('窗口 1')).toBeInTheDocument());
    await userEvent.click(screen.getByText('全部模式'));
    // 设置页此刻改默认视图（跨页 onChanged 同步）→ 已手动切段的页面不受影响
    await getChromeMock().chromeMock.storage.local.set({ settings: { defaultView: 'window' } });
    expect(screen.queryByText('窗口 1')).not.toBeInTheDocument();
  });

  it('全部模式：固定域名视图，跨窗口按域名聚合为区块', async () => {
    seedTwoWindows();
    render(<App />);
    await waitFor(() => expect(screen.getByText('A1')).toBeInTheDocument());
    await userEvent.click(screen.getByText('全部模式'));
    const heads = [...document.querySelectorAll('.win-block .win-title')].map(
      (el) => el.textContent,
    );
    expect(heads.some((x) => x?.includes('a.com'))).toBe(true);
    expect(heads.some((x) => x?.includes('b.com'))).toBe(true);
    expect(screen.getByText('A1')).toBeInTheDocument();
    expect(screen.getByText('B1')).toBeInTheDocument();
  });

  it('全部模式：搜索按标题或 URL 即时过滤，空分组隐藏且统计不变', async () => {
    seedTwoWindows();
    render(<App />);
    await waitFor(() => expect(screen.getByText('A1')).toBeInTheDocument());

    const search = screen.getByRole('searchbox', { name: '搜索标签页' });
    await userEvent.type(search, 'B.COM');

    expect(screen.queryByText('A1')).not.toBeInTheDocument();
    expect(screen.getByText('B1')).toBeInTheDocument();
    expect(document.querySelectorAll('.dom-flow .win-block')).toHaveLength(1);
    expect(document.querySelector('.stats')).toHaveTextContent('2标签页');

    await userEvent.type(search, '-missing');
    expect(screen.getByText('没有匹配的标签页 / 已保存窗口')).toBeInTheDocument();
    expect(screen.queryByText('B1')).not.toBeInTheDocument();

    await userEvent.clear(search);
    expect(screen.getByText('A1')).toBeInTheDocument();
    expect(screen.getByText('B1')).toBeInTheDocument();
  });

  it('跨模式保留搜索，同域标签按窗口和 index 排列，仅窗口模式置顶当前窗口', async () => {
    seedTwoWindows();
    getChromeMock().chromeMock.tabs.query.mockResolvedValue([
      makeTab({ id: 1, windowId: 2, index: 0, title: 'Hit C', url: 'https://a.com/c' }),
      makeTab({ id: 2, windowId: 1, index: 1, title: 'Hit B', url: 'https://a.com/b' }),
      makeTab({ id: 3, windowId: 1, index: 0, title: 'Hit A', url: 'https://a.com/a' }),
      makeTab({ id: 4, windowId: 2, index: 1, title: 'Other', url: 'https://a.com/d' }),
    ]);
    render(<App />);
    await screen.findByText('Other');
    const search = screen.getByRole('searchbox');
    const titles = () => screen.getAllByText(/^Hit [ABC]$/).map((el) => el.textContent);

    await userEvent.type(search, 'hit');
    expect(titles()).toEqual(['Hit A', 'Hit B', 'Hit C']);
    expect(screen.queryByText('Other')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '窗口模式' }));
    expect(search).toHaveValue('hit');
    expect(titles()).toEqual(['Hit C', 'Hit A', 'Hit B']);
    expect(screen.queryByText('Other')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '全部模式' }));
    expect(titles()).toEqual(['Hit A', 'Hit B', 'Hit C']);
    expect(screen.queryByText('Other')).not.toBeInTheDocument();
  });

  it('窗口模式：搜索隐藏空窗口，去重统计仍按全浏览器计算', async () => {
    const { chromeMock } = getChromeMock();
    chromeMock.tabs.query.mockResolvedValue([
      makeTab({ id: 1, windowId: 1, index: 0, title: 'D1', url: 'https://d.com/' }),
      makeTab({
        id: 2,
        windowId: 1,
        index: 1,
        title: 'D2',
        url: 'https://d.com/',
        lastAccessed: 200,
      }),
      makeTab({ id: 3, windowId: 2, index: 0, title: 'X1', url: 'https://x.com/' }),
    ]);
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 }), makeWindow({ id: 2 })]);
    chromeMock.windows.getCurrent.mockResolvedValue(makeWindow({ id: 2 }));
    seedWindowView();
    render(<App />);
    await waitFor(() => expect(screen.getByText('D1')).toBeInTheDocument());

    await userEvent.type(screen.getByRole('searchbox', { name: '搜索标签页' }), 'x1');

    expect(screen.getByText('X1')).toBeInTheDocument();
    expect(screen.queryByText('D1')).not.toBeInTheDocument();
    expect(screen.queryByText('窗口 1')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /全局去重.*关闭 1 页/ })).toBeInTheDocument();
  });

  it('空白点击聚焦搜索框；控件点击与文本选择不抢焦点', async () => {
    seedTwoWindows();
    const { container } = render(<App />);
    container.id = 'root';
    await waitFor(() => expect(screen.getByText('A1')).toBeInTheDocument());

    const search = screen.getByRole('searchbox', { name: '搜索标签页' });
    await userEvent.click(screen.getByRole('button', { name: '窗口模式' }));
    expect(search).not.toHaveFocus();
    await userEvent.click(screen.getByText('A1'));
    expect(search).not.toHaveFocus();
    await userEvent.click(screen.getByText('标签页'));
    expect(search).not.toHaveFocus();
    await userEvent.click(container);
    expect(search).toHaveFocus();
    search.blur();

    const selection = window.getSelection();
    const selectionRange = document.createRange();
    selectionRange.selectNodeContents(document.body);
    selection?.removeAllRanges();
    selection?.addRange(selectionRange);
    await userEvent.click(document.body);
    expect(search).not.toHaveFocus();

    selection?.removeAllRanges();
    await userEvent.click(document.body);
    expect(search).toHaveFocus();
  });

  it('移动到其他窗口：菜单不含 tab 自己所在窗口，点击调用 chrome.tabs.move', async () => {
    const { chromeMock } = getChromeMock();
    seedTwoWindows();
    render(<App />);
    const a1 = await screen.findByText('A1');
    const row = a1.closest('li');
    if (!row) throw new Error('A1 所在行未找到');
    await userEvent.click(within(row).getByRole('button', { name: '移动到其他窗口' }));
    // A1 在窗口 1，目标菜单经 portal 挂到 body，应只含窗口 2
    expect(screen.queryByText(/^窗口 1 ·/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByText('窗口 2 · B1'));
    expect(chromeMock.tabs.move).toHaveBeenCalledWith(1, { windowId: 2, index: -1 });
  });

  it('拆到新窗口（默认随当前窗口）：create({tabId}) 复制源窗口尺寸并偏移，不最大化', async () => {
    const { chromeMock } = getChromeMock();
    seedTwoWindows();
    chromeMock.windows.get.mockResolvedValue(makeWindow({ id: 2 }));
    render(<App />);
    const b1 = await screen.findByText('B1');
    const row = b1.closest('li');
    if (!row) throw new Error('B1 所在行未找到');
    await userEvent.click(within(row).getByRole('button', { name: '拆到新窗口' }));
    await waitFor(() =>
      expect(chromeMock.windows.create).toHaveBeenCalledWith({
        tabId: 3,
        left: 40,
        top: 40,
        width: 1280,
        height: 800,
      }),
    );
    expect(chromeMock.windows.update).not.toHaveBeenCalledWith(9002, { state: 'maximized' });
  });

  it('新建窗口幽灵按钮：按默认尺寸策略（随最近聚焦窗口）创建空窗口', async () => {
    const { chromeMock } = getChromeMock();
    seedTwoWindows();
    seedWindowView();
    chromeMock.windows.getLastFocused.mockResolvedValue(makeWindow({ id: 1 }));
    render(<App />);
    await waitFor(() => expect(screen.getByText('新建窗口')).toBeInTheDocument());
    // 按钮跟窗口卡片同在 win-flow 内 → 多列时按列排布，不独占一行
    expect(screen.getByText('新建窗口').closest('.win-flow')).not.toBeNull();
    await userEvent.click(screen.getByText('新建窗口'));
    await waitFor(() =>
      expect(chromeMock.windows.create).toHaveBeenCalledWith({
        left: 40,
        top: 40,
        width: 1280,
        height: 800,
      }),
    );
  });

  it('关闭窗口·窗口含管理页：无确认，只关非管理页 tab，窗口存活', async () => {
    const { chromeMock } = getChromeMock();
    seedTwoWindows();
    seedWindowView();
    render(<App />);
    await waitFor(() => expect(screen.getByText('窗口 1')).toBeInTheDocument());
    await userEvent.click(within(winBlockOf('窗口 1')).getByRole('button', { name: '关闭窗口' }));
    await waitFor(() => expect(chromeMock.tabs.remove).toHaveBeenCalledWith([1]));
    expect(chromeMock.windows.remove).not.toHaveBeenCalled();
  });

  it('关闭窗口·窗口不含管理页：关整个窗口', async () => {
    const { chromeMock } = getChromeMock();
    seedTwoWindows();
    seedWindowView();
    render(<App />);
    await waitFor(() => expect(screen.getByText('窗口 2')).toBeInTheDocument());
    await userEvent.click(within(winBlockOf('窗口 2')).getByRole('button', { name: '关闭窗口' }));
    await waitFor(() => expect(chromeMock.windows.remove).toHaveBeenCalledWith(2));
    expect(chromeMock.tabs.remove).not.toHaveBeenCalled();
  });

  it('关闭窗口·窗口含设置页：只关其余 tab，窗口存活', async () => {
    const { chromeMock } = getChromeMock();
    seedTwoWindows();
    seedWindowView();
    // 窗口 2 原本不含任何自有页面（会整窗关闭），追加一个设置页 tab 后应改为存活
    chromeMock.tabs.query.mockResolvedValue([
      makeTab({ id: 1, windowId: 1, index: 0, title: 'A1', url: 'https://a.com/', active: true }),
      makeTab({ id: 2, windowId: 1, index: 1, title: 'Manager', url: MANAGER }),
      makeTab({ id: 3, windowId: 2, index: 0, title: 'B1', url: 'https://b.com/', active: true }),
      makeTab({
        id: 99,
        windowId: 2,
        index: 1,
        url: 'chrome-extension://test-id/src/settings/index.html',
      }),
    ]);
    render(<App />);
    await waitFor(() => expect(screen.getByText('窗口 2')).toBeInTheDocument());
    await userEvent.click(within(winBlockOf('窗口 2')).getByRole('button', { name: '关闭窗口' }));
    await waitFor(() => expect(chromeMock.tabs.remove).toHaveBeenCalledWith([3]));
    expect(chromeMock.windows.remove).not.toHaveBeenCalled();
  });

  it('关闭窗口·windows.remove reject：区块摘掉 .closing，不永久消失', async () => {
    const { chromeMock } = getChromeMock();
    seedTwoWindows();
    seedWindowView();
    chromeMock.windows.remove.mockRejectedValueOnce(new Error('No window'));
    render(<App />);
    await waitFor(() => expect(screen.getByText('窗口 2')).toBeInTheDocument());
    const section = winBlockOf('窗口 2');
    await userEvent.click(within(section).getByRole('button', { name: '关闭窗口' }));
    await waitFor(() => expect(chromeMock.windows.remove).toHaveBeenCalledWith(2));
    await waitFor(() => expect(section).not.toHaveClass('closing'), { timeout: 2000 });
  });

  it('关闭窗口·tabs.remove reject（管理页豁免场景）：区块摘掉 .closing，不永久消失', async () => {
    const { chromeMock } = getChromeMock();
    seedTwoWindows();
    seedWindowView();
    chromeMock.tabs.remove.mockRejectedValueOnce(new Error('No tab'));
    render(<App />);
    await waitFor(() => expect(screen.getByText('窗口 1')).toBeInTheDocument());
    const section = winBlockOf('窗口 1');
    await userEvent.click(within(section).getByRole('button', { name: '关闭窗口' }));
    await waitFor(() => expect(chromeMock.tabs.remove).toHaveBeenCalledWith([1]));
    await waitFor(() => expect(section).not.toHaveClass('closing'), { timeout: 2000 });
  });
});

describe('一键去重', () => {
  function seedDuplicates() {
    const { chromeMock } = getChromeMock();
    chromeMock.tabs.query.mockResolvedValue([
      makeTab({
        id: 1,
        windowId: 1,
        index: 0,
        title: 'D1',
        url: 'https://d.com/',
        lastAccessed: 100,
      }),
      makeTab({
        id: 2,
        windowId: 1,
        index: 1,
        title: 'D2',
        url: 'https://d.com/',
        lastAccessed: 200,
      }),
    ]);
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
    chromeMock.windows.getCurrent.mockResolvedValue(makeWindow({ id: 1 }));
    return chromeMock;
  }

  it('键盘聚焦全局去重按钮预览保留与待删除，移出焦点取消且没有执行', async () => {
    const user = userEvent.setup();
    const chromeMock = seedDuplicates();
    render(<App />);
    await screen.findByText('D1');
    await user.click(screen.getByRole('searchbox'));

    await user.tab();
    expect(screen.getByRole('button', { name: /一键去重/ })).toHaveFocus();
    expect(screen.getByText('D1').closest('li')).toHaveClass('dup-doomed');
    expect(screen.getByText('D2').closest('li')).toHaveClass('dup-keep');
    await user.tab({ shift: true });

    expect(screen.getByText('D1').closest('li')).not.toHaveClass('dup-doomed');
    expect(screen.getByText('D2').closest('li')).not.toHaveClass('dup-keep');
    expect(chromeMock.tabs.remove).not.toHaveBeenCalled();
  });

  it('键盘预览中其他窗口移除最后一个重复项，按钮消失后恢复普通标签页', async () => {
    const user = userEvent.setup();
    const { chromeMock } = getChromeMock();
    const original = makeTab({ id: 1, windowId: 1, title: '保留的标签', url: 'https://a.com/' });
    const other = makeTab({
      id: 2,
      windowId: 1,
      index: 1,
      title: '普通标签',
      url: 'https://b.com/',
    });
    const duplicate = makeTab({
      id: 3,
      windowId: 2,
      title: '其他窗口的副本',
      url: 'https://a.com/',
    });
    chromeMock.tabs.query.mockResolvedValue([original, other, duplicate]);
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 }), makeWindow({ id: 2 })]);
    render(<App />);
    await screen.findByText('普通标签');
    await user.click(screen.getByRole('searchbox'));
    await user.tab();
    expect(screen.getByRole('button', { name: /一键去重/ })).toHaveFocus();
    expect(screen.queryByText('普通标签')).not.toBeInTheDocument();

    chromeMock.tabs.query.mockResolvedValue([original, other]);
    await act(async () => chromeMock.tabs.onRemoved.emit());

    expect(screen.queryByRole('button', { name: /一键去重/ })).not.toBeInTheDocument();
    expect(screen.getByText('普通标签')).toBeInTheDocument();
    expect(screen.getByText('保留的标签')).toBeInTheDocument();
    expect(chromeMock.tabs.remove).not.toHaveBeenCalled();
  });

  it('常驻 ×2 徽标；hover 去重按钮 → 待删行出现删除线样式', async () => {
    seedDuplicates();
    render(<App />);
    await waitFor(() => expect(screen.getAllByText('×2')).toHaveLength(2));

    await userEvent.hover(screen.getByText(/一键去重/));
    // lastAccessed 较旧的 D1 将被关闭
    expect(screen.getByText('D1').closest('li')).toHaveClass('dup-doomed');
    expect(screen.getByText('D2').closest('li')).toHaveClass('dup-keep');
    // 待删行不再渲染额外 ✕ 标记（spec §5.4 2026-08-16 修订：避免与行操作区关闭按钮重复）
    expect(document.querySelector('.doom-mark')).toBeNull();

    await userEvent.unhover(screen.getByText(/一键去重/));
    expect(screen.getByText('D1').closest('li')).not.toHaveClass('dup-doomed');
  });

  it('按钮说明将关闭 1 页；点击 → 关闭待删 tab（保留最近浏览）', async () => {
    const chromeMock = seedDuplicates();
    render(<App />);
    await waitFor(() => expect(screen.getByText('D1')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /一键去重.*关闭 1 页/ })).toBeInTheDocument();
    await userEvent.click(screen.getByText(/一键去重/));
    await waitFor(() => expect(chromeMock.tabs.remove).toHaveBeenCalledWith([1]));
  });

  it('去重关闭失败时恢复待删行并提示失败', async () => {
    const chromeMock = seedDuplicates();
    chromeMock.tabs.remove.mockRejectedValueOnce(new Error('Remove failed'));
    render(<App />);
    const row = (await screen.findByText('D1')).closest('li');

    await userEvent.click(screen.getByRole('button', { name: /一键去重/ }));

    expect(await screen.findByText('操作失败，请重试')).toBeInTheDocument();
    expect(row).not.toHaveClass('closing');
    expect(screen.queryByText('已关闭 1 个重复标签页')).not.toBeInTheDocument();
  });

  it('悬停重复行：同组行同步高亮（spec §5.4）', async () => {
    seedDuplicates();
    render(<App />);
    await waitFor(() => expect(screen.getAllByText('×2')).toHaveLength(2));
    await userEvent.hover(screen.getByText('D1'));
    expect(screen.getByText('D1').closest('li')).toHaveClass('dup-doomed');
    expect(screen.getByText('D2').closest('li')).toHaveClass('dup-keep');
    await userEvent.unhover(screen.getByText('D1'));
    expect(screen.getByText('D2').closest('li')).not.toHaveClass('dup-keep');
  });

  it.each(['all', 'window'] as const)(
    '%s 模式：徽标只去重本组，跨窗口和搜索过滤保留固定标签',
    async (mode) => {
      const { chromeMock, storageData } = getChromeMock();
      storageData.settings = { defaultView: mode };
      chromeMock.tabs.query.mockResolvedValue([
        makeTab({ id: 1, title: '目标', url: 'https://d.com/#one', lastAccessed: 300 }),
        makeTab({ id: 2, windowId: 2, title: '隐藏固定', url: 'https://d.com/#two', pinned: true }),
        makeTab({ id: 3, title: '其他旧', url: 'https://other.com/', lastAccessed: 100 }),
        makeTab({ id: 4, title: '其他新', url: 'https://other.com/', lastAccessed: 200 }),
      ]);
      chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 }), makeWindow({ id: 2 })]);
      chromeMock.windows.getCurrent.mockResolvedValue(makeWindow({ id: 1 }));
      render(<App />);
      await screen.findByText('目标');
      await userEvent.type(screen.getByRole('searchbox', { name: '搜索标签页' }), '目标');
      const badge = screen.getByRole('button', { name: '去除此组重复标签' });
      act(() => badge.focus());
      expect(screen.getByText('目标').closest('li')).toHaveClass('dup-doomed');
      await userEvent.keyboard('{Enter}');
      await waitFor(() => expect(chromeMock.tabs.remove).toHaveBeenCalledWith([1]));
      expect(chromeMock.tabs.remove).toHaveBeenCalledTimes(1);
      expect(chromeMock.tabs.update).not.toHaveBeenCalled();
    },
  );

  it('孤儿 tab（windowId 不在 windows.getAll() 里）不渲染、不计入 ×N、去重按钮不出现', async () => {
    const { chromeMock } = getChromeMock();
    chromeMock.tabs.query.mockResolvedValue([
      makeTab({
        id: 1,
        windowId: 1,
        index: 0,
        title: 'D1',
        url: 'https://d.com/',
        lastAccessed: 100,
      }),
      // 孤儿：与 D1 同 URL，若未被过滤会被算作重复对象
      makeTab({
        id: 2,
        windowId: 99,
        index: 0,
        title: 'D2',
        url: 'https://d.com/',
        lastAccessed: 200,
      }),
    ]);
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
    chromeMock.windows.getCurrent.mockResolvedValue(makeWindow({ id: 1 }));
    render(<App />);
    await waitFor(() => expect(screen.getByText('D1')).toBeInTheDocument());
    expect(screen.queryByText('D2')).not.toBeInTheDocument();
    expect(screen.queryByText('×2')).not.toBeInTheDocument();
    // 无有效重复组 → 去重按钮不渲染（设计稿规则）
    expect(screen.queryByText(/一键去重/)).not.toBeInTheDocument();
  });
});

describe('稍后阅读', () => {
  it('空清单：aside 整个不渲染，.layout 满宽（no-aside）；收进条目后恢复双栏', async () => {
    const { chromeMock } = getChromeMock();
    chromeMock.tabs.query.mockResolvedValue([
      makeTab({ id: 1, windowId: 1, index: 0, title: 'A1', url: 'https://a.com/', active: true }),
    ]);
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
    chromeMock.windows.getCurrent.mockResolvedValue(makeWindow({ id: 1 }));
    render(<App />);
    await waitFor(() => expect(screen.getByText('A1')).toBeInTheDocument());
    expect(document.querySelector('aside')).toBeNull();
    expect(document.querySelector('.layout')).toHaveClass('no-aside');

    await userEvent.click(screen.getAllByRole('button', { name: '收进稍后阅读（保存并关闭）' })[0]);
    await waitFor(() => expect(document.querySelector('aside')).not.toBeNull());
    expect(document.querySelector('.layout')).not.toHaveClass('no-aside');
  });

  it('行内「收进稍后阅读」→ 落盘 + 关闭该 tab；面板出现条目', async () => {
    const { chromeMock, storageData } = getChromeMock();
    chromeMock.tabs.query.mockResolvedValue([
      makeTab({ id: 1, windowId: 1, index: 0, title: 'A1', url: 'https://a.com/', active: true }),
      makeTab({ id: 2, windowId: 1, index: 1, title: 'A2', url: 'https://x.com/' }),
    ]);
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
    chromeMock.windows.getCurrent.mockResolvedValue(makeWindow({ id: 1 }));
    render(<App />);
    await waitFor(() => expect(screen.getByText('A1')).toBeInTheDocument());
    // 空清单：整卡隐藏
    expect(screen.queryByText('稍后阅读')).not.toBeInTheDocument();

    await userEvent.click(screen.getAllByRole('button', { name: '收进稍后阅读（保存并关闭）' })[0]);
    await waitFor(() => {
      expect((storageData.readLater as unknown[]).length).toBe(1);
    });
    await waitFor(() => expect(chromeMock.tabs.remove).toHaveBeenCalledWith([1]), {
      timeout: 2000,
    });
    expect(screen.getByText('稍后阅读')).toBeInTheDocument();
  });

  it('全部打开：一个新窗口带全部 URL，清单清空', async () => {
    const { chromeMock, storageData } = getChromeMock();
    storageData.readLater = [
      { id: 'r1', url: 'https://a.com/', title: 'RA', savedAt: 1 },
      { id: 'r2', url: 'https://b.com/', title: 'RB', savedAt: 2 },
    ];
    chromeMock.tabs.query.mockResolvedValue([]);
    chromeMock.windows.getAll.mockResolvedValue([]);
    chromeMock.windows.getCurrent.mockResolvedValue(makeWindow({ id: 1 }));
    render(<App />);
    await waitFor(() => expect(screen.getByText('RA')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: '在新窗口打开全部，并清空清单' }));
    await waitFor(() =>
      expect(chromeMock.windows.create).toHaveBeenCalledWith(
        expect.objectContaining({ url: ['https://a.com/', 'https://b.com/'], focused: true }),
      ),
    );
    await waitFor(() => expect(storageData.readLater).toEqual([]));
  });
});

describe('保存窗口', () => {
  it('过滤后为空 → 不创建会话，toast 提示', async () => {
    const { chromeMock, storageData } = getChromeMock();
    chromeMock.tabs.query.mockResolvedValue([
      makeTab({
        id: 1,
        windowId: 1,
        index: 0,
        url: 'chrome://history/',
        title: 'History',
        active: true,
      }),
    ]);
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
    chromeMock.windows.getCurrent.mockResolvedValue(makeWindow({ id: 1 }));
    seedWindowView();
    render(<App />);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '保存窗口' })).toBeInTheDocument(),
    );
    await userEvent.click(screen.getByRole('button', { name: '保存窗口' }));
    expect(await screen.findByText('没有可保存的标签页')).toBeInTheDocument();
    expect(storageData.sessions).toBeUndefined();
  });

  it('正常路径：窗口内有可保存的 tab → 会话写入 storage，内容与快照一致', async () => {
    const { chromeMock, storageData } = getChromeMock();
    chromeMock.tabs.query.mockResolvedValue([
      makeTab({ id: 1, windowId: 1, index: 0, url: 'https://a.com/', title: 'A1', active: true }),
      makeTab({ id: 2, windowId: 1, index: 1, url: 'https://b.com/', title: 'B1' }),
    ]);
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
    chromeMock.windows.getCurrent.mockResolvedValue(makeWindow({ id: 1 }));
    seedWindowView();
    render(<App />);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '保存窗口' })).toBeInTheDocument(),
    );
    await userEvent.click(screen.getByRole('button', { name: '保存窗口' }));
    await waitFor(() => expect(storageData.sessions).toBeDefined());
    const sessions = storageData.sessions as { tabs: { url: string }[] }[];
    expect(sessions).toHaveLength(1);
    expect(sessions[0].tabs.map((t) => t.url)).toEqual(['https://a.com/', 'https://b.com/']);
  });

  it('恢复会话：新窗口带全部 url（尺寸遵循设置），只对 pinned 下标调用 tabs.update', async () => {
    const { chromeMock, storageData } = getChromeMock();
    storageData.sessions = [
      {
        id: 's1',
        name: '2026/8/15 09:00',
        createdAt: 1,
        tabs: [
          { url: 'https://a.com/', title: 'A', pinned: true },
          { url: 'https://b.com/', title: 'B' },
        ],
      },
    ];
    chromeMock.tabs.query.mockResolvedValue([]);
    chromeMock.windows.getAll.mockResolvedValue([]);
    chromeMock.windows.getCurrent.mockResolvedValue(makeWindow({ id: 1 }));
    chromeMock.windows.create.mockResolvedValue({
      id: 9002,
      tabs: [
        makeTab({ id: 10, windowId: 9002, index: 0 }),
        makeTab({ id: 11, windowId: 9002, index: 1 }),
      ],
      // chrome-mock 的 create 实现里 tabs 字面量推断为 never[]，此处按其自身解析类型断言
    } as Awaited<ReturnType<typeof chromeMock.windows.create>>);
    chromeMock.tabs.update.mockResolvedValue(undefined);
    render(<App />);
    // 会话已迁入主区第三模式（spec §5.5 2026-08-16 修订）：默认窗口模式下不可见，需切段
    await waitFor(() => expect(screen.getByText('已保存窗口')).toBeInTheDocument());
    expect(screen.queryByText(/2026\/8\/15 09:00/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByText('已保存窗口'));
    await waitFor(() => expect(screen.getByText(/2026\/8\/15 09:00/)).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: '恢复到新窗口（保留已保存窗口）' }));
    await waitFor(() =>
      expect(chromeMock.windows.create).toHaveBeenCalledWith(
        expect.objectContaining({
          url: ['https://a.com/', 'https://b.com/'],
          focused: true,
        }),
      ),
    );
    await waitFor(() => expect(chromeMock.tabs.update).toHaveBeenCalledWith(10, { pinned: true }));
    expect(chromeMock.tabs.update).not.toHaveBeenCalledWith(11, { pinned: true });
    expect(chromeMock.tabs.update).toHaveBeenCalledTimes(1);
  });
});

describe('工具栏搜索 · 已保存窗口', () => {
  function seedSessions() {
    const { storageData } = getChromeMock();
    storageData.sessions = [
      {
        id: 's1',
        name: 'Release',
        createdAt: 1,
        tabs: [{ url: 'https://release.example/', title: 'Checklist', pinned: false }],
      },
      {
        id: 's2',
        name: 'Trip',
        createdAt: 2,
        tabs: [{ url: 'https://trip.example/', title: 'Itinerary', pinned: false }],
      },
    ];
    getChromeMock().chromeMock.tabs.query.mockResolvedValue([]);
    getChromeMock().chromeMock.windows.getAll.mockResolvedValue([]);
    getChromeMock().chromeMock.windows.getCurrent.mockResolvedValue(makeWindow({ id: 1 }));
    return storageData;
  }

  it('已保存窗口首次进入才读取，之后仍同步其他页面的修改', async () => {
    const user = userEvent.setup();
    const { chromeMock } = getChromeMock();
    seedSessions();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '窗口模式' }));
    expect(chromeMock.storage.local.get).not.toHaveBeenCalledWith('sessions');

    await user.click(screen.getByText('已保存窗口'));
    expect(await screen.findByText('Release')).toBeInTheDocument();
    await act(async () => chromeMock.storage.local.set({ sessions: [] }));

    expect(screen.queryByText('Release')).not.toBeInTheDocument();
  });

  it('按会话名或条目标题 / URL 过滤，清空后恢复', async () => {
    seedSessions();
    render(<App />);
    await userEvent.click(screen.getByText('已保存窗口'));
    await waitFor(() => expect(screen.getByText('Release')).toBeInTheDocument());

    await userEvent.type(screen.getByRole('searchbox', { name: '搜索标签页' }), 'trip');

    expect(screen.queryByText('Release')).not.toBeInTheDocument();
    expect(screen.getByText('Trip')).toBeInTheDocument();

    await userEvent.clear(screen.getByRole('searchbox', { name: '搜索标签页' }));
    expect(screen.getByText('Release')).toBeInTheDocument();
    expect(screen.getByText('Trip')).toBeInTheDocument();
  });
});

describe('域名批量操作', () => {
  it('关闭该域名全部（跳过 pinned）', async () => {
    const { chromeMock } = getChromeMock();
    chromeMock.tabs.query.mockResolvedValue([
      makeTab({ id: 1, windowId: 1, index: 0, title: 'C1', url: 'https://c.com/1', active: true }),
      makeTab({ id: 2, windowId: 1, index: 1, title: 'C2', url: 'https://c.com/2', pinned: true }),
      makeTab({ id: 3, windowId: 1, index: 2, title: 'E1', url: 'https://e.com/' }),
    ]);
    chromeMock.windows.getAll.mockResolvedValue([makeWindow({ id: 1 })]);
    chromeMock.windows.getCurrent.mockResolvedValue(makeWindow({ id: 1 }));
    render(<App />);
    await waitFor(() => expect(screen.getByText('C1')).toBeInTheDocument());
    await userEvent.click(screen.getByText('全部模式'));
    const closeButtons = screen.getAllByRole('button', {
      name: '关闭该域名全部标签页（固定标签除外）',
    });
    await userEvent.click(closeButtons[0]); // c.com 组（2 个）排最前
    await waitFor(() => expect(chromeMock.tabs.remove).toHaveBeenCalledWith([1]), {
      timeout: 2000,
    });
  });
});

describe('测试 harness 冒烟', () => {
  it('chrome mock：storage 读写往返且触发 onChanged', async () => {
    const { chromeMock } = getChromeMock();
    let fired: string[] = [];
    const listener = (changes: Record<string, unknown>) => {
      fired = Object.keys(changes);
    };
    chromeMock.storage.onChanged.addListener(listener);
    try {
      await chromeMock.storage.local.set({ settings: { language: 'auto' } });
      const res = await chromeMock.storage.local.get('settings');
      expect(res.settings).toEqual({ language: 'auto' });
      expect(fired).toEqual(['settings']);
    } finally {
      // MockEvent 实例跨用例复用（见 chrome-mock.ts graft 注释），这里手写的裸监听器
      // 不经 React 组件卸载清理，必须手动 removeListener，否则会泄漏到后续用例
      chromeMock.storage.onChanged.removeListener(listener);
    }
  });
});
