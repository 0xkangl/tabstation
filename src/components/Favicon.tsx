import { useState } from 'react';
import { faviconUrl } from '../lib/favicon';
import { hostnameOf } from '../lib/grouping';
import { LetterBadge } from './icons';

// 站点图标三级回退（spec §5.1）：声明的 favIconUrl →（无声明/加载失败）Chrome 本地 _favicon 缓存 → 字母徽标
export default function Favicon({
  url,
  favIconUrl,
  host,
}: {
  url?: string;
  favIconUrl?: string;
  host?: string;
}) {
  // 分别记住失败的地址，换站点后仍可尝试新图标。
  const [failedIcon, setFailedIcon] = useState<string>();
  const [failedPage, setFailedPage] = useState<string>();
  if (favIconUrl && favIconUrl !== failedIcon) {
    return (
      <img
        loading="lazy"
        className="favicon"
        src={favIconUrl}
        alt=""
        onError={() => setFailedIcon(favIconUrl)}
      />
    );
  }
  if (url && url !== failedPage) {
    return (
      <img
        loading="lazy"
        className="favicon"
        src={faviconUrl(url)}
        alt=""
        onError={() => setFailedPage(url)}
      />
    );
  }
  return <LetterBadge host={host ?? (hostnameOf(url) || '?')} />;
}

// 窗口和已保存窗口均按主机去重，保留前四个站点。
export function FaviconStack({ tabs }: { tabs: readonly { url?: string; favIconUrl?: string }[] }) {
  const hosts = new Set<string>();
  const icons = [];
  for (const tab of tabs) {
    const host = hostnameOf(tab.url);
    if (hosts.has(host)) continue;
    hosts.add(host);
    icons.push(<Favicon key={host} url={tab.url} favIconUrl={tab.favIconUrl} />);
    if (icons.length === 4) break;
  }
  return <span className="fav-stack">{icons}</span>;
}
