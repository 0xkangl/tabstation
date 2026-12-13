import TooltipButton from './TooltipButton';
import { useMemo } from 'react';
import type { TabWithId } from '../lib/dedupe';
import { useT } from '../i18n';
import { groupByDomain } from '../lib/grouping';
import { Icon } from './icons';
import Favicon from './Favicon';
import TabList, { type TabListProps } from './TabList';

interface DomainActionHandlers {
  onDomainReadLater: (tabs: TabWithId[]) => void;
  onDomainSplit: (tabs: TabWithId[]) => void;
  onDomainCloseAll: (tabs: TabWithId[]) => void;
}

type DomainGroupListProps = TabListProps & DomainActionHandlers;

// 域名行批量操作组（spec §5.1）：稍后阅读 / 拆窗 / 关闭，悬停浮现
function DomainActs({
  tabs,
  onDomainReadLater,
  onDomainSplit,
  onDomainCloseAll,
}: { tabs: TabWithId[] } & DomainActionHandlers) {
  const t = useT();
  return (
    <span className="dom-acts">
      <TooltipButton
        className="icon-btn"
        title={t('dom.readLater')}
        onClick={() => onDomainReadLater(tabs)}
      >
        <Icon name="bookAdd" size={13} />
      </TooltipButton>
      <TooltipButton
        className="icon-btn"
        title={t('dom.split')}
        onClick={() => onDomainSplit(tabs)}
      >
        <Icon name="winNew" size={13} />
      </TooltipButton>
      <TooltipButton
        className="icon-btn danger"
        title={t('dom.closeAll')}
        onClick={() => onDomainCloseAll(tabs)}
      >
        <Icon name="close" size={13} />
      </TooltipButton>
    </span>
  );
}

// 域名视图（spec §5.1，仅全部模式）：按 hostname 聚合、注册域排序、两行式标签行、只读不可拖
export default function DomainGroupList(props: DomainGroupListProps) {
  const { tabs, dedupePreview, previewByTabId } = props;
  const t = useT();
  const label = (key: string) =>
    key === '#chrome'
      ? 'chrome'
      : key === '#file'
        ? t('domain.localFiles')
        : key === '#other'
          ? t('domain.other')
          : key;

  // 去重预览：只保留重复组成员，空组隐藏（spec §5.4）
  // 分组是 O(tab 数) 的全量重算，父级每次 tab 事件刷新都会重渲染本组件，故记忆化
  const domainGroups = useMemo(() => groupByDomain(tabs), [tabs]);
  const groups = useMemo(
    () =>
      dedupePreview
        ? domainGroups
            .map((g) => ({
              ...g,
              tabs: g.tabs.filter((x) => previewByTabId.has(x.id)),
            }))
            .filter((g) => g.tabs.length > 0)
        : domainGroups,
    [domainGroups, dedupePreview, previewByTabId],
  );

  const headFavicon = (groupTabs: TabWithId[], key: string) => {
    // 组内任一有声明图标的 tab 代表整组（spec §5.1）
    const rep = groupTabs.find((x) => x.favIconUrl) ?? groupTabs[0];
    return (
      <Favicon
        url={rep?.url}
        favIconUrl={rep?.favIconUrl}
        host={key.startsWith('#') ? key.slice(1) : key}
      />
    );
  };

  // 每域名一个区块，大屏双列瀑布 + 折叠
  return (
    <div className="dom-flow">
      {groups.map((g) => (
        <section className="win-block" key={g.key}>
          <div className="win-head">
            <span className="win-title">
              {headFavicon(g.tabs, g.key)}
              <span className="dom-name">{label(g.key)}</span>
            </span>
            <span className="win-meta num">{t('window.tabCount', { n: g.tabs.length })}</span>
            <DomainActs
              tabs={g.tabs}
              onDomainReadLater={props.onDomainReadLater}
              onDomainSplit={props.onDomainSplit}
              onDomainCloseAll={props.onDomainCloseAll}
            />
          </div>
          <TabList {...props} tabs={g.tabs} foldKey={`d${g.key}`} groupHost={g.key} />
        </section>
      ))}
    </div>
  );
}
