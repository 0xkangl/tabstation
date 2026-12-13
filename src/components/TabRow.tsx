import { memo } from 'react';
import TooltipButton from './TooltipButton';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { TabWithId } from '../lib/dedupe';
import { isCrossCardOver, type DragTabData } from '../lib/dnd';
import { useT } from '../i18n';
import Favicon from './Favicon';
import RelativeTime from './RelativeTime';
import { GripIcon, Icon } from './icons';
import { RowMoveMenu, type MoveTarget } from './MoveMenu';

interface TabRowProps {
  tab: TabWithId;
  dupCount?: number;
  dupPreview?: 'keep' | 'close';
  draggable: boolean;
  /** 域名区块已在组头显示站点图标和主机名。 */
  groupHost?: string;
  now?: number;
  onActivateFailure?: () => void;
  registerRow: (tabId: number, el: HTMLElement | null) => void;
  onClose: (tab: TabWithId) => void;
  onMove?: (tab: TabWithId, target: MoveTarget) => void;
  onReadLater?: (tab: TabWithId) => void;
  onSplit?: (tab: TabWithId) => void;
  /** 悬停重复行 → 上报以高亮同组（spec §5.4）；离开上报 null */
  onHoverDup?: (tabId: number | null) => void;
  onDedupe?: (tab: TabWithId) => void;
}

// 仅省略组头已有的主机名。不同端口、特殊协议和未分组地址仍需辨认。
function subtitle(url: string, groupHost?: string): string {
  const text = url.replace(/^https?:\/\//i, '');
  if (!groupHost || text === url) return text;
  if (text === groupHost) return '/';
  return text.startsWith(groupHost + '/') ? text.slice(groupHost.length) : text;
}

const TabRow = memo(function TabRow(props: TabRowProps) {
  return props.groupHost === undefined ? <SortableRow {...props} /> : <RowContent {...props} />;
});
export default TabRow;

function SortableRow(props: TabRowProps) {
  const { tab, draggable } = props;
  // 固定标签不能拖动，但仍是合法的放置目标。
  const sortable = useSortable({
    id: tab.id,
    disabled: { draggable: !draggable || tab.pinned, droppable: false },
    data: { tabId: tab.id, windowId: tab.windowId, index: tab.index },
  });
  return <RowContent {...props} sortable={sortable} />;
}

function RowContent({
  tab,
  dupCount,
  dupPreview,
  draggable,
  groupHost,
  now,
  onActivateFailure,
  registerRow,
  onClose,
  onMove,
  onReadLater,
  onSplit,
  onHoverDup,
  onDedupe,
  sortable,
}: TabRowProps & { sortable?: ReturnType<typeof useSortable> }) {
  const t = useT();

  const dropTarget =
    sortable &&
    isCrossCardOver(
      sortable.isOver,
      (sortable.active?.data.current as DragTabData | undefined)?.windowId,
      tab.windowId,
    );

  const activate = async () => {
    try {
      await chrome.windows.update(tab.windowId, { focused: true });
      await chrome.tabs.update(tab.id, { active: true });
    } catch {
      onActivateFailure?.();
    }
  };

  const previewClass =
    dupPreview === 'close' ? ' dup-doomed' : dupPreview === 'keep' ? ' dup-keep' : '';

  return (
    <li
      ref={(el) => {
        sortable?.setNodeRef(el);
        registerRow(tab.id, el);
      }}
      style={
        sortable && {
          transform: CSS.Transform.toString(sortable.transform),
          transition: sortable.transition,
        }
      }
      className={`tab-row${previewClass}${sortable?.isDragging ? ' dragging' : ''}${dropTarget ? ' drop-target' : ''}`}
      onMouseEnter={dupCount !== undefined ? () => onHoverDup?.(tab.id) : undefined}
      onMouseLeave={dupCount !== undefined ? () => onHoverDup?.(null) : undefined}
      {...sortable?.attributes}
      {...sortable?.listeners}
    >
      {/* 整行可点 = 跳转；Enter/空格 键盘等效（设计稿 tab-line） */}
      <div
        className="tab-line"
        role="button"
        tabIndex={0}
        title={`${tab.title ?? ''} · ${t('tab.activate')}`}
        onClick={() => void activate()}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          if ((e.target as HTMLElement).tagName === 'BUTTON') return;
          e.preventDefault();
          void activate();
        }}
      >
        {draggable && (
          <span className={`drag-grip${tab.pinned ? ' ghost' : ''}`} title={t('tab.drag')}>
            <GripIcon />
          </span>
        )}
        {groupHost === undefined && <Favicon url={tab.url} favIconUrl={tab.favIconUrl} />}
        {tab.pinned && (
          <span className="tab-pin" title={t('tab.pinned')}>
            <Icon name="pin" size={12} />
          </span>
        )}
        <span className="tab-text">
          <span className="tab-title">{tab.title}</span>
          {tab.url && (
            <span className="tab-url" title={tab.url}>
              {subtitle(tab.url, groupHost)}
            </span>
          )}
        </span>
        {dupCount !== undefined &&
          (onDedupe ? (
            <TooltipButton
              type="button"
              className="dup-badge dup-action num"
              title={t('dup.dedupeGroup')}
              aria-label={t('dup.dedupeGroup')}
              onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              onFocus={() => onHoverDup?.(tab.id)}
              onBlur={() => onHoverDup?.(null)}
              onClick={(e) => {
                e.stopPropagation();
                onDedupe(tab);
              }}
            >
              <span className="dup-action-label">{t('dup.dedupe')} </span>
              <span>{t('dup.badge', { n: dupCount })}</span>
            </TooltipButton>
          ) : (
            <span className="dup-badge num">{t('dup.badge', { n: dupCount })}</span>
          ))}
        <span className="row-tail">
          <span className="tab-time num">
            {dupPreview ? (
              t(dupPreview === 'keep' ? 'dup.keep' : 'dup.close')
            ) : (
              <RelativeTime timestamp={tab.lastAccessed} now={now} />
            )}
          </span>
          <span className="row-acts">
            {/* 稍后阅读仅 http(s)、非 pinned（沿用旧 spec §5.4） */}
            {onReadLater && !tab.pinned && /^https?:\/\//.test(tab.url ?? '') && (
              <TooltipButton
                className="icon-btn"
                title={t('tab.readLater')}
                onClick={(e) => {
                  e.stopPropagation();
                  onReadLater(tab);
                }}
              >
                <Icon name="bookAdd" size={13} />
              </TooltipButton>
            )}
            {onSplit && !tab.pinned && (
              <TooltipButton
                className="icon-btn"
                title={t('tab.split')}
                onClick={(e) => {
                  e.stopPropagation();
                  onSplit(tab);
                }}
              >
                <Icon name="winNew" size={13} />
              </TooltipButton>
            )}
            {onMove && (
              <RowMoveMenu windowId={tab.windowId} onPick={(target) => onMove(tab, target)} />
            )}
            <TooltipButton
              className="icon-btn danger"
              title={t('tab.close')}
              onClick={(e) => {
                e.stopPropagation();
                onClose(tab);
              }}
            >
              <Icon name="close" size={13} />
            </TooltipButton>
          </span>
        </span>
      </div>
    </li>
  );
}
