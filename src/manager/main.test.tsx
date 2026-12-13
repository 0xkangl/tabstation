import { act, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock(import('react-dom/client'), { spy: true });

describe('main.tsx 挂载', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.resetModules();
  });

  it('#root 不存在时抛出明确错误，而不是静默 return 导致白屏无线索', async () => {
    await expect(import('./main')).rejects.toThrow(/#root/);
  });

  it('#root 存在时正常挂载', async () => {
    document.body.innerHTML = '<div id="root"></div>';
    // 入口直接创建的 root 不归 Testing Library 的 cleanup 管理。
    const createRoot = vi.mocked((await import('react-dom/client')).createRoot);
    try {
      await act(async () => {
        await import('./main');
      });
      expect(createRoot).toHaveBeenCalledOnce();
      expect(screen.getByRole('searchbox')).toBeVisible();
    } finally {
      const result = createRoot.mock.results[0];
      createRoot.mockClear();
      if (result?.type === 'return') act(() => result.value.unmount());
    }
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });
});
