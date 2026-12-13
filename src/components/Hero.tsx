import { useEffect, useMemo, useState } from 'react';
import { useLanguage, useT } from '../i18n';

export interface HeroStats {
  windows: number;
  tabs: number;
  domains: number;
  dupGroups: number;
  readLater: number;
}

// 时段问候：按小时五档（设计稿 tickGreet）
function greetKey(hour: number): string {
  if (hour < 6) return 'hero.greetNight';
  if (hour < 12) return 'hero.greetMorning';
  if (hour < 14) return 'hero.greetNoon';
  if (hour < 18) return 'hero.greetAfternoon';
  return 'hero.greetEvening';
}

export default function Hero({ stats }: { stats: HeroStats }) {
  const t = useT();
  const lang = useLanguage();
  // 每分钟刷新问候与日期
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(id);
  }, []);

  // 统计数字每次 tab 事件都会变，本组件随之重渲染；formatter 构造开销不必每次重付
  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(lang, { month: 'long', day: 'numeric', weekday: 'long' }),
    [lang],
  );
  const dateText = dateFormat.format(now);

  const items: [number, string][] = [
    [stats.windows, t('stats.windows')],
    [stats.tabs, t('stats.tabs')],
    [stats.domains, t('stats.domains')],
    [stats.dupGroups, t('stats.dupGroups')],
    [stats.readLater, t('stats.readLater')],
  ];

  return (
    <div className="hero">
      <div className="hero-main">
        <div className="hero-heading">
          <h1 className="hero-greet">{t(greetKey(now.getHours()))}</h1>
          <div className="hero-date num">{dateText}</div>
        </div>
        <div className="stats num">
          {items.map(([n, label]) => (
            <div className="stat" key={label}>
              <b>{n}</b>
              <span>{label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
