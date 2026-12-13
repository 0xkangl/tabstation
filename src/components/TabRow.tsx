import TooltipButton from './TooltipButton';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { TabWithId } from '../lib/dedupe';
import { isCrossCardOver, type DragTabData } from '../lib/dnd';
import { useLanguage, useT } from '../i18n';
import Favicon from './Favicon';
import { formatRelative, lastAccessedDisplay } from '../lib/time';
import { GripIcon, Icon } from './icons';
import MoveMenu, { type MoveTarget } from './MoveMenu';

interface TabRowProps {
  tab: TabWithId;
  dupCount?: number;
  dupPreview?: 'keep' | 'close';
  draggable: boolean;
  /** 域名区块已在组头显示站点图标和主机名。 */
  groupHost?: string;
  now: number;
  onActivateFailure?: () => void;
  registerRow: (tabId: number, el: HTMLElement | null) => void;
  onClose: (tab: TabWithId) => void;
  getMoveTargets?: (tab: TabWithId) => MoveTarget[];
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

export default function TabRow({
  tab,
  dupCount,
  dupPreview,
  draggable,
  groupHost,
  now,
  onActivateFailure,
  registerRow,
  onClose,
  getMoveTargets,
  onMove,
  onReadLater,
  onSplit,
  onHoverDup,
  onDedupe,
}: TabRowProps) {
  const t = useT();
  const lang = useLanguage();

  // pinned 不可拖（spec 沿用旧 §5.2）；但保持 droppable（spec §3.4）：
  // 否则碰撞检测会跳过 pinned 行，悬停其上时指示与落点漂到别的行
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver, active } =
    useSortable({
      id: tab.id,
      disabled: { draggable: !draggable || Boolean(tab.pinned), droppable: false },
      data: { tabId: tab.id, windowId: tab.windowId, index: tab.index },
    });
  // 跨窗口悬停 → 插入指示线（spec 2026-08-16-session-card-dnd §3.4）
  const dropTarget = isCrossCardOver(
    isOver,
    (active?.data.current as DragTabData | undefined)?.windowId,
    tab.windowId,
  );

  const display = lastAccessedDisplay(tab.lastAccessed, now);
  const timeText =
    display.kind === 'missing'
      ? '—'
      : display.kind === 'justNow'
        ? t('time.justNow')
        : formatRelative(lang, display.value, display.unit);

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
  const moveTargets = getMoveTargets && onMove ? getMoveTargets(tab) : [];

  return (
    <li
      ref={(el) => {
        setNodeRef(el);
        registerRow(tab.id, el);
      }}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`tab-row${previewClass}${isDragging ? ' dragging' : ''}${dropTarget ? ' drop-target' : ''}`}
      onMouseEnter={dupCount !== undefined ? () => onHoverDup?.(tab.id) : undefined}
      onMouseLeave={dupCount !== undefined ? () => onHoverDup?.(null) : undefined}
      {...attributes}
      {...listeners}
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
            {dupPreview ? t(dupPreview === 'keep' ? 'dup.keep' : 'dup.close') : timeText}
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
            {moveTargets.length > 0 && onMove && (
              <MoveMenu targets={moveTargets} onPick={(target) => onMove(tab, target)} />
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
