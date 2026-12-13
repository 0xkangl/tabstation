import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useLanguage, useT } from '../i18n';
import { formatRelative, lastAccessedDisplay } from '../lib/time';

const Clock = createContext(0);

// 只唤醒时间文本，避免每 30 秒刷新整个管理页。
export function RelativeTimeProvider({ children }: { children: ReactNode }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return <Clock.Provider value={now}>{children}</Clock.Provider>;
}

export default function RelativeTime({ timestamp, now }: { timestamp?: number; now?: number }) {
  const clock = useContext(Clock);
  const t = useT();
  const lang = useLanguage();
  const display = lastAccessedDisplay(timestamp, now ?? clock);
  if (display.kind === 'missing') return '—';
  return display.kind === 'justNow'
    ? t('time.justNow')
    : formatRelative(lang, display.value, display.unit);
}
