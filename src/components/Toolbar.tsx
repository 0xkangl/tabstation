import { useCallback, type RefObject } from 'react';
import { useT } from '../i18n';
import { Icon } from './icons';

export type Mode = 'all' | 'window' | 'sessions';

export interface ToolbarProps {
  mode: Mode;
  onMode: (m: Mode) => void;
  /** 去重待关数；0 = 无重复，按钮不渲染（设计稿规则） */
  dedupeCloseCount: number;
  /** 主区搜索词；仅影响展示，不改变统计与去重范围 */
  search: string;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  onSearch: (search: string) => void;
  onDedupe: () => void;
  onDedupeHover: (hovering: boolean) => void;
}

// 控制条（设计稿 control-bar）：吸顶毛玻璃，模式居左，去重 CTA 居右
export default function Toolbar({
  mode,
  onMode,
  dedupeCloseCount,
  search,
  searchInputRef,
  onSearch,
  onDedupe,
  onDedupeHover,
}: ToolbarProps) {
  const t = useT();
  // 外部关闭最后一个重复页时，按钮直接卸载，浏览器未必派发 blur / mouseleave。
  const dedupeRef = useCallback(
    (button: HTMLButtonElement | null) => {
      if (!button) onDedupeHover(false);
    },
    [onDedupeHover],
  );
  return (
    <div className="control-wrap">
      <div className="control-bar">
        <div className="seg-group" role="group">
          <button className="seg" aria-pressed={mode === 'all'} onClick={() => onMode('all')}>
            <Icon name="globe" size={16} />
            {t('toolbar.modeAll')}
          </button>
          <button className="seg" aria-pressed={mode === 'window'} onClick={() => onMode('window')}>
            <Icon name="win" size={16} />
            {t('toolbar.modeWindow')}
          </button>
          <button
            className="seg"
            aria-pressed={mode === 'sessions'}
            onClick={() => onMode('sessions')}
          >
            <Icon name="session" size={16} />
            {t('toolbar.modeSessions')}
          </button>
        </div>
        <div className="toolbar-search">
          <Icon name="search" size={16} />
          <input
            type="search"
            aria-keyshortcuts="/"
            value={search}
            aria-label={t('toolbar.search')}
            placeholder={t('toolbar.search')}
            spellCheck={false}
            ref={searchInputRef}
            onChange={(e) => onSearch(e.target.value)}
          />
          {!search && <kbd aria-hidden="true">/</kbd>}
        </div>
        {/* 一键去重（spec §5.4）：仅有重复时出现；会话模式下不渲染；hover 预览、点击无确认执行 */}
        {mode !== 'sessions' && dedupeCloseCount > 0 && (
          <button
            ref={dedupeRef}
            className="btn-dedupe"
            onMouseEnter={() => onDedupeHover(true)}
            onMouseLeave={() => onDedupeHover(false)}
            onFocus={() => onDedupeHover(true)}
            onBlur={() => onDedupeHover(false)}
            onClick={onDedupe}
          >
            <Icon name="sparkle" size={16} />
            {t(search.trim() ? 'toolbar.globalDedupe' : 'toolbar.dedupe')} ·{' '}
            {t('toolbar.closeCount', { n: dedupeCloseCount })}
          </button>
        )}
      </div>
    </div>
  );
}
