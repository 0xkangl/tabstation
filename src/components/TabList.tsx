import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useT } from '../i18n';
import type { DuplicateGroup, TabWithId } from '../lib/dedupe';
import { foldTabs } from '../lib/fold';
import type { Settings } from '../lib/storage';
import type { MoveTarget } from './MoveMenu';
import TabRow from './TabRow';

export interface TabListProps {
  tabs: TabWithId[];
  now: number;
  dupGroupByTabId: ReadonlyMap<number, DuplicateGroup>;
  previewByTabId: Map<number, 'keep' | 'close'>;
  dedupePreview: boolean;
  visibleLimit: Settings['visibleTabs'];
  expandedKeys: ReadonlySet<string>;
  onToggleExpand: (key: string) => void;
  onActivateFailure?: () => void;
  registerRow: (tabId: number, el: HTMLElement | null) => void;
  onCloseTab: (tab: TabWithId) => void;
  getMoveTargets?: (tab: TabWithId) => MoveTarget[];
  onMove?: (tab: TabWithId, target: MoveTarget) => void;
  onReadLater?: (tab: TabWithId) => void;
  onSplit?: (tab: TabWithId) => void;
  onHoverDup?: (tabId: number | null) => void;
  onDedupe?: (tab: TabWithId) => void;
}

type Props = TabListProps & {
  foldKey: string;
  groupHost?: string;
  draggable?: boolean;
};

export default function TabList(props: Props) {
  const { tabs, foldKey, groupHost, draggable = false, previewByTabId, onToggleExpand } = props;
  const t = useT();
  // 预览列表由区块筛选；普通列表中的重复组成员始终豁免折叠。
  const fold = foldTabs(
    tabs,
    props.dedupePreview ? 'all' : props.visibleLimit,
    props.expandedKeys.has(foldKey),
    (tab) => props.dupGroupByTabId.has(tab.id),
  );
  const list = (
    <ul className="tab-list">
      {fold.shown.map((tab) => (
        <TabRow
          key={tab.id}
          tab={tab}
          now={props.now}
          dupCount={props.dupGroupByTabId.get(tab.id)?.tabs.length}
          dupPreview={previewByTabId.get(tab.id)}
          draggable={draggable}
          groupHost={groupHost}
          onActivateFailure={props.onActivateFailure}
          registerRow={props.registerRow}
          onClose={props.onCloseTab}
          getMoveTargets={props.getMoveTargets}
          onMove={props.onMove}
          onReadLater={props.onReadLater}
          onSplit={props.onSplit}
          onHoverDup={props.onHoverDup}
          onDedupe={props.onDedupe}
        />
      ))}
      {fold.hiddenCount > 0 && (
        <li className="more-row">
          <button className="more-btn num" onClick={() => onToggleExpand(foldKey)}>
            {fold.expanded ? t('more.collapse') : t('more.expand', { n: fold.hiddenCount })}
          </button>
        </li>
      )}
    </ul>
  );
  if (groupHost !== undefined) return list;
  return (
    <SortableContext items={fold.shown.map((tab) => tab.id)} strategy={verticalListSortingStrategy}>
      {list}
    </SortableContext>
  );
}
