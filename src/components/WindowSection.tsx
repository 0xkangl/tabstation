import TooltipButton from './TooltipButton';
import { useRef } from 'react';
import { useT } from '../i18n';
import { Icon } from './icons';
import { FaviconStack } from './Favicon';
import TabList, { type TabListProps } from './TabList';

interface WindowSectionProps extends TabListProps {
  window: chrome.windows.Window;
  windowNumber: number;
  isCurrent: boolean;
  draggable: boolean;
  onCloseWindow?: (win: chrome.windows.Window, sectionEl: HTMLElement | null) => void;
  onSaveWindow?: (win: chrome.windows.Window) => void;
}

// 窗口区块（设计稿 win-block）：区块头 + 列表；当前窗口强调描边
export default function WindowSection(props: WindowSectionProps) {
  const { window: win, windowNumber, tabs, isCurrent, dedupePreview, previewByTabId } = props;
  const t = useT();
  const sectionRef = useRef<HTMLElement>(null);

  const pinnedCount = tabs.filter((x) => x.pinned).length;

  const shownTabs = dedupePreview ? tabs.filter((x) => previewByTabId.has(x.id)) : tabs;
  return (
    <section
      className={`win-block${isCurrent ? ' is-current' : ''}`}
      data-window-id={win.id}
      ref={sectionRef}
    >
      <div className="win-head">
        <span className="win-title">
          {t('window.label', { n: windowNumber })}
          {isCurrent && <span className="cur-chip">{t('window.current')}</span>}
        </span>
        <FaviconStack tabs={tabs} />
        <span className="win-meta num">
          {t('window.tabCount', { n: tabs.length })}
          {pinnedCount > 0 && ` · ${t('window.pinnedCount', { n: pinnedCount })}`}
        </span>
        <span className="win-acts">
          {props.onSaveWindow && (
            <TooltipButton
              className="icon-btn"
              title={t('window.save')}
              onClick={() => props.onSaveWindow?.(win)}
            >
              <Icon name="save" size={13} />
            </TooltipButton>
          )}
          {props.onCloseWindow && (
            <TooltipButton
              className="icon-btn danger"
              title={t('window.close')}
              onClick={() => props.onCloseWindow?.(win, sectionRef.current)}
            >
              <Icon name="close" size={13} />
            </TooltipButton>
          )}
        </span>
      </div>
      <TabList {...props} tabs={shownTabs} foldKey={`w${win.id}`} />
    </section>
  );
}
