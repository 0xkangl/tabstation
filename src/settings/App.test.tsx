import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getChromeMock } from '../test/chrome-mock';
import { makeTab } from '../test/factories';
import { managerUrl } from '../lib/urls';
import App from './App';

afterEach(() => {
  delete document.documentElement.dataset.theme;
  vi.useRealTimers();
});

describe('设置页', () => {
  it('设置顶栏提供主题和文字返回按钮，回到已有管理页并遵守全浏览器单例', async () => {
    const user = userEvent.setup();
    const { chromeMock } = getChromeMock();
    chromeMock.tabs.query.mockResolvedValue([makeTab({ id: 33, windowId: 2, url: managerUrl() })]);
    render(<App />);
    await screen.findByText('⌘');
    const header = within(screen.getByRole('banner'));
    expect(header.getByText('设置')).toBeVisible();
    expect(header.getByRole('button', { name: /切换至/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '设置' })).not.toBeInTheDocument();
    const back = header.getByRole('button', { name: '返回标签管理' });
    expect(back).toHaveTextContent('返回标签管理');

    await user.click(back);

    await waitFor(() => expect(chromeMock.tabs.update).toHaveBeenCalledWith(33, { active: true }));
    expect(chromeMock.windows.update).toHaveBeenCalledWith(2, { focused: true });
    expect(chromeMock.tabs.create).not.toHaveBeenCalled();
  });

  it('设置目录标识当前分区，点击切换当前项', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText('⌘');
    const appearance = screen.getByRole('link', { name: '外观' });
    const behavior = screen.getByRole('link', { name: '行为' });
    expect(appearance).toHaveAttribute('aria-current', 'location');

    await user.click(behavior);

    expect(behavior).toHaveAttribute('aria-current', 'location');
    expect(appearance).not.toHaveAttribute('aria-current');
  });

  it('设置页顶栏主题切换同步选中卡片和存储偏好', async () => {
    const user = userEvent.setup();
    const { storageData } = getChromeMock();
    storageData.settings = { theme: 'dark' };
    render(<App />);

    await user.click(await screen.findByRole('button', { name: '切换至浅色' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: '浅色' })).toHaveAttribute('aria-pressed', 'true'),
    );
    expect(storageData.settings).toMatchObject({ theme: 'light' });
  });

  it('存储写入尚未完成时不显示成功反馈', async () => {
    const { chromeMock } = getChromeMock();
    render(<App />);
    await screen.findByText('⌘');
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

    await userEvent.click(screen.getByText('深色'));
    expect(screen.queryByText('主题已切换')).not.toBeInTheDocument();

    await act(() => complete());
    expect(await screen.findByText('主题已切换')).toBeInTheDocument();
  });

  it('写入失败显示失败反馈，不谎报成功，并恢复已保存设置', async () => {
    const { chromeMock } = getChromeMock();
    render(<App />);
    await screen.findByText('⌘');
    chromeMock.storage.local.set.mockRejectedValueOnce(new Error('Storage failed'));

    await userEvent.click(screen.getByText('深色'));

    expect(await screen.findByText('保存失败，请重试')).toBeInTheDocument();
    expect(screen.queryByText('主题已切换')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '自动（跟随系统）' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('渲染五个分组与版本号', async () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: '设置' })).toBeInTheDocument();
    expect(screen.getByText(/所有改动即时保存/)).toBeInTheDocument();
    expect(screen.getAllByText('外观').length).toBeGreaterThan(0);
    expect(screen.getByText('v0.1.0')).toBeInTheDocument();
    expect(screen.getByText(/版本 0\.1\.0/)).toBeInTheDocument();
    // 快捷键读取实际绑定（chrome-mock 返回 ⌘⇧E）
    await waitFor(() => expect(screen.getByText('⌘')).toBeInTheDocument());
  });

  it('页脚展示版权链接并跳转官网', () => {
    render(<App />);

    const footer = within(screen.getByRole('contentinfo'));
    expect(footer.queryByRole('button')).not.toBeInTheDocument();
    expect(footer.getAllByRole('link')).toHaveLength(2);
    expect(footer.getByRole('link', { name: 'Tab Station' })).toHaveAttribute(
      'href',
      'https://tabstation.omnikit.run',
    );
    expect(footer.getByText(/^© \d{4}$/)).toBeVisible();
    const link = footer.getByRole('link', {
      name: 'Hangzhou Changye Network Technology Co., Ltd.',
    });
    expect(link).toHaveAttribute('href', 'https://changyetech.com');
    expect(screen.getAllByText(/Hangzhou Changye Network Technology Co\., Ltd\./)).toHaveLength(1);
  });

  it('主题卡片：点击深色 → 落盘 + data-theme 切换 + 分组反馈', async () => {
    const { storageData } = getChromeMock();
    render(<App />);
    await userEvent.click(screen.getByText('深色'));
    await waitFor(() => expect((storageData.settings as { theme: string }).theme).toBe('dark'));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByText('主题已切换')).toBeInTheDocument();
  });

  it('保存后关闭窗口：开关落盘并显示保存反馈', async () => {
    const { storageData } = getChromeMock();
    render(<App />);
    await userEvent.click(screen.getByRole('checkbox'));
    await waitFor(() =>
      expect((storageData.settings as { closeWindowAfterSave: boolean }).closeWindowAfterSave).toBe(
        true,
      ),
    );
    expect(screen.getByText('已保存，即时生效')).toBeInTheDocument();
  });

  it('保存反馈位于对应分组，连续修改只保留最新分组的提示', async () => {
    render(<App />);
    const appearance = screen.getByRole('heading', { name: '外观' }).closest('section')!;
    const behavior = screen.getByRole('heading', { name: '行为' }).closest('section')!;
    await userEvent.click(screen.getByText('深色'));
    expect(within(appearance).getByRole('status')).toHaveTextContent('主题已切换');
    await userEvent.click(screen.getByRole('checkbox'));
    expect(within(appearance).getByRole('status')).toBeEmptyDOMElement();
    expect(within(behavior).getByRole('status')).toHaveTextContent('已保存，即时生效');
  });

  it('语言切换后的保存反馈同步使用当前语言', async () => {
    render(<App />);
    await userEvent.selectOptions(screen.getByLabelText('界面语言'), 'en');
    const language = screen.getByRole('heading', { name: 'Language' }).closest('section')!;
    expect(within(language).getByRole('status')).toHaveTextContent('Saved');
  });

  it('连续保存重置提示时限，2.2 秒后清空', async () => {
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(screen.getByText('深色'));
    expect(screen.getAllByRole('status').some((el) => el.closest('#appearance'))).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(1500));
    fireEvent.click(screen.getByText('浅色'));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.getByText('主题已切换')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1200));
    expect(screen.queryByText('主题已切换')).not.toBeInTheDocument();
  });

  it('展示条数默认选中 8 条，提供 6、8、12 条和全部显示', async () => {
    render(<App />);

    const select = await screen.findByRole('combobox', { name: '每个区块默认展示条数' });
    expect(select).toHaveValue('8');
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['6 条', '8 条（默认）', '12 条', '全部显示']);
  });

  it('展示条数：选 6 落盘为数字，选全部落盘为 all', async () => {
    const user = userEvent.setup();
    const { storageData } = getChromeMock();
    render(<App />);
    const select = screen.getByRole('combobox', { name: '每个区块默认展示条数' });

    await user.selectOptions(select, '6');
    await waitFor(() => expect(storageData.settings).toMatchObject({ visibleTabs: 6 }));

    await user.selectOptions(select, 'all');
    await waitFor(() => expect(storageData.settings).toMatchObject({ visibleTabs: 'all' }));
  });

  it.each([
    { savedLimit: 16, selectedLimit: '8' },
    { savedLimit: 12, selectedLimit: '12' },
  ])(
    '已保存的展示条数 $savedLimit 加载后选中 $selectedLimit',
    async ({ savedLimit, selectedLimit }) => {
      const { storageData } = getChromeMock();
      storageData.settings = { language: 'en', visibleTabs: savedLimit };

      render(<App />);

      const select = await screen.findByRole('combobox', {
        name: 'Default visible tabs per block',
      });
      expect(select).toHaveValue(selectedLimit);
    },
  );

  it('默认视图：默认全部模式，切窗口模式落盘（default-view spec）', async () => {
    const { storageData } = getChromeMock();
    render(<App />);
    const select = screen.getByLabelText('默认视图');
    expect(select).toHaveValue('all');
    // 已保存窗口不作为默认视图选项
    expect(screen.queryByRole('option', { name: '已保存窗口' })).not.toBeInTheDocument();
    await userEvent.selectOptions(select, 'window');
    await waitFor(() =>
      expect((storageData.settings as { defaultView: string }).defaultView).toBe('window'),
    );
  });

  it('新窗口默认行为：切换落盘', async () => {
    const { storageData } = getChromeMock();
    render(<App />);
    await userEvent.selectOptions(screen.getByLabelText('新窗口默认行为'), 'max');
    await waitFor(() =>
      expect((storageData.settings as { newWindowMode: string }).newWindowMode).toBe('max'),
    );
  });

  it('管理页单例：切每窗口一个落盘', async () => {
    const { storageData } = getChromeMock();
    render(<App />);
    await userEvent.click(screen.getByText('每窗口一个'));
    await waitFor(() =>
      expect((storageData.settings as { managerPageScope: string }).managerPageScope).toBe(
        'per-window',
      ),
    );
  });

  it('语言切换立即生效：落盘且界面文案切英文', async () => {
    const { storageData } = getChromeMock();
    render(<App />);
    await userEvent.selectOptions(screen.getByLabelText('界面语言'), 'en');
    await waitFor(() => expect((storageData.settings as { language: string }).language).toBe('en'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
  });

  it.each([
    ['ru', 'Настройки'],
    ['ko', '설정'],
    ['ja', '設定'],
    ['fr', 'Paramètres'],
  ])('语言切换为 %s：落盘且界面立即翻译', async (language, title) => {
    const { storageData } = getChromeMock();
    render(<App />);

    await userEvent.selectOptions(screen.getByLabelText('界面语言'), language);

    await waitFor(() =>
      expect((storageData.settings as { language: string }).language).toBe(language),
    );
    expect(await screen.findByRole('heading', { name: title, level: 1 })).toBeInTheDocument();
  });

  it('「在 Chrome 中修改」打开扩展快捷键页', async () => {
    const { chromeMock } = getChromeMock();
    render(<App />);
    await userEvent.click(screen.getByText('在 Chrome 中修改'));
    expect(chromeMock.tabs.create).toHaveBeenCalledWith({ url: 'chrome://extensions/shortcuts' });
  });
});

describe('设置页与管理页联动', () => {
  it('storage.onChanged 外部变更 → 本页控件即时同步', async () => {
    const { chromeMock } = getChromeMock();
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText('新窗口默认行为')).toHaveValue('same'));
    // 模拟另一页写入
    await chromeMock.storage.local.set({
      settings: { newWindowMode: 'max' },
    });
    await waitFor(() => expect(screen.getByLabelText('新窗口默认行为')).toHaveValue('max'));
  });
});
