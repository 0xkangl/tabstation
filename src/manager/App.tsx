import PageHeader from '../components/PageHeader';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import Toolbar, { type Mode } from '../components/Toolbar';
import Hero from '../components/Hero';
import WindowSection from '../components/WindowSection';
import DomainGroupList from '../components/DomainGroupList';
import ReadLaterSidebar from '../components/ReadLaterSidebar';
import SessionSection from '../components/SessionSection';
import Toast from '../components/Toast';
import DragGhost from '../components/DragGhost';
import { CopyrightFooter } from '../components/CopyrightFooter';
import { Icon } from '../components/icons';
import type { MoveTarget } from '../components/MoveMenu';
import { I18nProvider, resolveLanguage, useLanguage, useT } from '../i18n';
import { useStorageState } from '../hooks/useStorageState';
import { useTabs } from '../hooks/useTabs';
import { useTheme } from '../hooks/useTheme';
import { closeTabsWithEffect } from '../lib/effects/batch';
import { animateElementOut, undoAnimateElementOut, EXIT_MS } from '../lib/effects/exit';
import { playCloseSound } from '../lib/effects/sound';
import { shootConfetti } from '../lib/effects/confetti';
import {
  findDuplicateGroups,
  planDedupe,
  type DuplicateGroup,
  type TabWithId,
} from '../lib/dedupe';
import { cardDropCollision, dragEndToMove, type DragTabData } from '../lib/dnd';
import { domainGroupKey, hostnameOf, sortWindowsCurrentFirst, visibleTabs } from '../lib/grouping';
import { tabMatchesSearch } from '../lib/tabs';
import { ownPagePrefix } from '../lib/urls';
import { createWindowBySetting } from '../lib/open-window';
import { restoreSession } from '../lib/restore-session';
import {
  DEFAULT_SETTINGS,
  mergeSettings,
  isSessionSnapshotCurrent,
  moveSessionTab,
  removeReadLater,
  removeSessionTab,
  renameSession,
  snapshotWindow,
  upsertReadLater,
  upsertReadLaterBatch,
  type ReadLaterItem,
  type SavedSession,
  type SessionTab,
  type Settings,
} from '../lib/storage';

// 移动菜单里的窗口标题截断（设计稿 move-menu）
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s);
const sessionMatchesSearch = (session: SavedSession, query: string) =>
  session.name.toLowerCase().includes(query) ||
  session.tabs.some((tab) => tabMatchesSearch(tab, query));
const SEARCH_FOCUS_AREA_SELECTOR = [
  'html',
  'body',
  '#root',
  '.hero',
  '.hero-main',
  '.control-wrap',
  '.control-bar',
  '.layout',
  '.main',
  '.win-flow',
  '.dom-flow',
  'aside',
].join(', ');

export default function App() {
  const [rawSettings, setSettings] = useStorageState<Settings>('settings', DEFAULT_SETTINGS);
  // 旧版本落盘数据可能缺新字段，读侧统一合并兜底
  const settings = mergeSettings(rawSettings);
  const language = resolveLanguage(settings.language, navigator.language);

  return (
    <I18nProvider language={language}>
      <AppInner
        settings={settings}
        saveTheme={(theme) => setSettings((prev) => ({ ...mergeSettings(prev), theme }))}
      />
    </I18nProvider>
  );
}

function AppInner({
  settings,
  saveTheme,
}: {
  settings: Settings;
  saveTheme: (theme: Settings['theme']) => Promise<void>;
}) {
  const { tabs, windows, currentWindowId } = useTabs();
  const t = useT();
  const language = useLanguage();
  // 视图不可切换（spec §3.1 2026-08-16 修订）：窗口模式固定列表视图，全部模式固定域名视图
  // 打开时进入设置的默认视图；一旦手动切段就以手动选择为准，不再被设置改动带走
  const [pickedMode, setPickedMode] = useState<Mode | null>(null);
  const [search, setSearch] = useState('');
  const normalizedSearch = search.trim().toLowerCase();
  const mode = pickedMode ?? settings.defaultView;
  const rowEls = useRef(new Map<number, HTMLElement>());
  const searchInputRef = useRef<HTMLInputElement>(null);
  const theme = useTheme(settings.theme);

  useEffect(() => {
    let hadTextSelectionAtPointerDown = false;
    const rememberTextSelection = () => {
      hadTextSelectionAtPointerDown = Boolean(window.getSelection()?.toString());
    };
    const focusSearchOnBlankClick = (event: MouseEvent) => {
      const hadTextSelection = hadTextSelectionAtPointerDown;
      hadTextSelectionAtPointerDown = false;
      if (event.defaultPrevented || hadTextSelection || window.getSelection()?.toString()) return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      // 只认布局层自身的留白；静态文案与卡片/按钮由更深的 target 承载。
      if (!target.matches(SEARCH_FOCUS_AREA_SELECTOR)) return;
      searchInputRef.current?.focus();
    };
    const focusByKey = (event: KeyboardEvent) => {
      if (
        event.key !== '/' ||
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey
      )
        return;
      if (
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest('input,textarea,select'))
      )
        return;
      event.preventDefault();
      searchInputRef.current?.focus();
    };
    document.addEventListener('keydown', focusByKey);
    document.addEventListener('pointerdown', rememberTextSelection);
    document.addEventListener('click', focusSearchOnBlankClick);
    return () => {
      document.removeEventListener('keydown', focusByKey);
      document.removeEventListener('pointerdown', rememberTextSelection);
      document.removeEventListener('click', focusSearchOnBlankClick);
    };
  }, []);

  // 整行是拖拽把手，需位移阈值，否则行内按钮的 pointerdown 会被判成起拖
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  // 相对时间由自走定时器驱动，逐层下传；避免行内自持快照导致时间冻结。
  // 展示粒度是分钟，30s 一跳足够；不挂在 tabs 变化上——那样每次刷新都要多一轮
  // 全树时间重渲染，且无 tab 事件时（纯阅读）时间反而会冻住
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // 隐身范围 = 本扩展全部页面（管理页 + 设置页），前缀过滤（spec §3.2）
  const extBase = ownPagePrefix();
  const visible = useMemo(() => visibleTabs(tabs, extBase), [tabs, extBase]);
  // 按窗口分桶算一次：窗口区块、关闭窗口、移动目标都要「某窗口的可见 tab」，
  // 各自 filter 一遍就是 O(窗口数 × tab 数)
  const visibleByWindowId = useMemo(() => {
    const m = new Map<number, TabWithId[]>();
    for (const tab of visible) {
      const bucket = m.get(tab.windowId);
      if (bucket) bucket.push(tab);
      else m.set(tab.windowId, [tab]);
    }
    return m;
  }, [visible]);
  const tabsOfWindow = (windowId: number | undefined): TabWithId[] =>
    windowId === undefined ? [] : (visibleByWindowId.get(windowId) ?? []);
  const dupGroups = useMemo(() => findDuplicateGroups(visible, extBase), [visible, extBase]);
  const dupGroupByTabId = useMemo(() => {
    const groups = new Map<number, DuplicateGroup>();
    for (const group of dupGroups) for (const tab of group.tabs) groups.set(tab.id, group);
    return groups;
  }, [dupGroups]);

  // 一键去重（spec §5.4）：hover 常驻预览，点击无确认直接执行
  const [dedupePreview, setDedupePreview] = useState(false);
  const dedupePlan = useMemo(() => planDedupe(dupGroups), [dupGroups]);
  // 悬停任一重复行 → 同组高亮（keep/close 样式与预览一致）
  const [hoverDupTabId, setHoverDupTabId] = useState<number | null>(null);
  const previewByTabId = useMemo(() => {
    const m = new Map<number, 'keep' | 'close'>();
    const group = hoverDupTabId === null ? undefined : dupGroupByTabId.get(hoverDupTabId);
    const plan = dedupePreview ? dedupePlan : group && planDedupe([group]);
    if (plan) {
      for (const id of plan.closeIds) m.set(id, 'close');
      for (const id of plan.keepIds) m.set(id, 'keep');
    }
    return m;
  }, [dedupePreview, hoverDupTabId, dedupePlan, dupGroupByTabId]);

  // 轻量 toast：2.5s 后自动清空；重复调用先清掉上一个定时器
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(toastTimer.current);
    };
  }, []);
  const showToast = (msg: string) => {
    if (!mounted.current) return;
    window.clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = window.setTimeout(() => setToast(null), 2500);
  };
  const reportFailure = () => showToast(t('toast.operationFailed'));

  const closeDuplicates = (ids: number[]) => {
    if (!ids.length) return;
    void closeTabsWithEffect(
      ids.map((id) => ({ tabId: id, el: rowEls.current.get(id) ?? null })),
    ).then(() => showToast(t('toast.dedupeDone', { n: ids.length })));
  };

  const runDedupe = () => {
    setDedupePreview(false);
    closeDuplicates(dedupePlan.closeIds);
  };

  // 搜索隐藏的成员仍参与本组去重。
  const runGroupDedupe = (tab: TabWithId) => {
    const group = dupGroupByTabId.get(tab.id);
    if (!group) return;
    setHoverDupTabId(null);
    closeDuplicates(planDedupe([group]).closeIds);
  };

  const registerRow = (tabId: number, el: HTMLElement | null) => {
    if (el) rowEls.current.set(tabId, el);
    else rowEls.current.delete(tabId);
  };

  const closeTab = (tab: TabWithId) =>
    void closeTabsWithEffect([{ tabId: tab.id, el: rowEls.current.get(tab.id) ?? null }]);

  const [readLater, setReadLater] = useStorageState<ReadLaterItem[]>('readLater', []);
  const openingReadIds = useRef(new Set<string>());

  // 保存即关 tab（spec 沿用 §5.5）；同 URL 归一化合并在 upsertReadLater 内。
  // 清单类写入一律走函数式更新：以最新已提交清单为基准，
  // 避免延迟提交（退场动画）或连点造成的丢更新/复活（见 useStorageState 注释）
  const saveReadLater = (tab: TabWithId) => {
    const url = tab.url;
    if (!url) return;
    void setReadLater((list) =>
      upsertReadLater(
        list,
        { url, title: tab.title ?? url, favIconUrl: tab.favIconUrl },
        Date.now(),
        crypto.randomUUID(),
      ),
    )
      .then(() => closeTabsWithEffect([{ tabId: tab.id, el: rowEls.current.get(tab.id) ?? null }]))
      .then(() => showToast(t('toast.readLaterSaved')))
      .catch(reportFailure);
  };

  // 打开即移除（沿用旧 spec）
  const openReadLater = (item: ReadLaterItem) => {
    if (openingReadIds.current.has(item.id)) return;
    openingReadIds.current.add(item.id);
    void chrome.tabs
      .create({ url: item.url })
      .then(() => setReadLater((list) => removeReadLater(list, item.id)))
      .catch(reportFailure)
      .finally(() => openingReadIds.current.delete(item.id));
  };

  // 新窗口打开：语义同「打开」，即从清单移除；尺寸遵循设置（spec §5.3）
  const openReadLaterNewWindow = (item: ReadLaterItem) => {
    if (openingReadIds.current.has(item.id)) return;
    openingReadIds.current.add(item.id);
    void createWindowBySetting(settings.newWindowMode, { url: item.url, focused: true })
      .then(() => setReadLater((list) => removeReadLater(list, item.id)))
      .catch(reportFailure)
      .finally(() => openingReadIds.current.delete(item.id));
  };

  // 全部打开：一个新窗口开全部并清空清单（spec §5.5）
  const openAllReadLater = () => {
    const targets = readLater.filter((item) => !openingReadIds.current.has(item.id));
    const n = targets.length;
    if (n === 0) return;
    const openedIds = new Set(targets.map((item) => item.id));
    openedIds.forEach((id) => openingReadIds.current.add(id));
    void createWindowBySetting(settings.newWindowMode, {
      url: targets.map((x) => x.url),
      focused: true,
    })
      .then(() => setReadLater((list) => list.filter((item) => !openedIds.has(item.id))))
      .then(() => showToast(t('toast.rlOpenAll', { n })))
      .catch(reportFailure)
      .finally(() => openedIds.forEach((id) => openingReadIds.current.delete(id)));
  };

  // 直接删除：仅退场动画，无音效/纸屑/确认。
  // 提交延后到动画结束（300ms），期间可能发生别的写入——必须以最新清单为基准，
  // 否则「300ms 内连删两条」会让先删的那条复活
  const deleteReadLater = (item: ReadLaterItem, el: HTMLElement | null) => {
    const commit = () =>
      void setReadLater((list) => removeReadLater(list, item.id)).catch(() => {
        if (el) undoAnimateElementOut(el);
        reportFailure();
      });
    if (el) animateElementOut(el, commit);
    else commit();
  };

  // 关闭窗口：区块级一次动效；管理页所在窗口只关其他 tab、保留管理页
  const closeWindow = (win: chrome.windows.Window, sectionEl: HTMLElement | null) => {
    const winVisible = tabsOfWindow(win.id);
    // 自有页面不被关闭类操作波及：窗口含任一自有页面（管理页/设置页）时只关其余 tab
    const containsOwnPage = tabs.some((x) => x.windowId === win.id && x.url?.startsWith(extBase));
    playCloseSound();
    if (sectionEl) {
      const rect = sectionEl.getBoundingClientRect();
      shootConfetti(rect.left + rect.width / 2, rect.top + rect.height / 2);
      animateElementOut(sectionEl);
    }
    window.setTimeout(() => {
      if (containsOwnPage) {
        void chrome.tabs.remove(winVisible.map((x) => x.id)).catch(() => {
          // 动画期间用户可能已手动关闭这些 tab，remove 会 reject；
          // 吞掉即可——useTabs 的事件驱动刷新会自愈状态
          // 但整个区块已经带上 .closing，remove 失败意味着窗口其实还活着，
          // 不摘掉的话这个区块会永久消失
          if (sectionEl) undoAnimateElementOut(sectionEl);
        });
      } else if (win.id !== undefined) {
        void chrome.windows.remove(win.id).catch(() => {
          if (sectionEl) undoAnimateElementOut(sectionEl);
        });
      }
    }, EXIT_MS);
  };

  const [sessions, setSessions] = useStorageState<SavedSession[]>('sessions', []);
  const searchSessions = useMemo(
    () =>
      mode === 'sessions' && normalizedSearch
        ? sessions.filter((session) => sessionMatchesSearch(session, normalizedSearch))
        : sessions,
    [mode, sessions, normalizedSearch],
  );

  // 窗口序号按 getAll 顺序固定，不受置顶排序、也不受空窗口过滤影响
  const numberByWindowId = useMemo(() => new Map(windows.map((w, i) => [w.id, i + 1])), [windows]);
  // 每个窗口只排一次。全部模式沿用 getAll 顺序，窗口模式才置顶当前窗口。
  const windowsWithTabs = useMemo(() => {
    const entries = [];
    for (const win of windows) {
      if (win.id === undefined) continue;
      const bucket = visibleByWindowId.get(win.id);
      if (!bucket) continue;
      entries.push({
        id: win.id,
        window: win,
        tabs: [...bucket].sort((a, b) => a.index - b.index),
      });
    }
    return entries;
  }, [windows, visibleByWindowId]);

  const searchWindowsWithTabs = useMemo(() => {
    if (mode === 'sessions') return [];
    const entries =
      mode === 'window'
        ? sortWindowsCurrentFirst(windowsWithTabs, currentWindowId)
        : windowsWithTabs;
    if (!normalizedSearch) return entries;
    return entries
      .map((entry) => ({
        ...entry,
        tabs: entry.tabs.filter((tab) => tabMatchesSearch(tab, normalizedSearch)),
      }))
      .filter((entry) => entry.tabs.length > 0);
  }, [mode, windowsWithTabs, currentWindowId, normalizedSearch]);

  const searchMergedTabs = useMemo(
    () => (mode === 'all' ? searchWindowsWithTabs.flatMap((entry) => entry.tabs) : []),
    [mode, searchWindowsWithTabs],
  );

  // 点击即保存无弹窗（沿用旧 spec §5.5）；空快照 → toast 且不创建
  const saveWindow = (win: chrome.windows.Window) => {
    const winTabs = tabs.filter((x) => x.windowId === win.id).sort((a, b) => a.index - b.index);
    const snapshot = snapshotWindow(winTabs, extBase);
    if (snapshot.length === 0) {
      showToast(t('sessions.emptySnapshot'));
      return;
    }
    const savedAt = Date.now();
    void setSessions((list) => [
      ...list,
      {
        id: crypto.randomUUID(),
        // 默认名 = 保存日期时间
        name: new Intl.DateTimeFormat(language, { dateStyle: 'short', timeStyle: 'short' }).format(
          savedAt,
        ),
        createdAt: savedAt,
        tabs: snapshot,
      },
    ])
      .then(() => {
        const n = numberByWindowId.get(win.id) ?? 0;
        if (settings.closeWindowAfterSave) {
          closeWindow(win, null);
          showToast(t('toast.sessionSavedClosed', { n }));
        } else {
          showToast(t('toast.sessionSaved', { n }));
        }
      })
      .catch(reportFailure);
  };

  const deleteSession = (s: SavedSession) =>
    void setSessions((list) => list.filter((x) => x.id !== s.id)).catch(reportFailure);
  const handleRename = (s: SavedSession, name: string) =>
    void setSessions((list) => renameSession(list, s.id, name)).catch(reportFailure);
  const handleMoveTab = (
    fromSessionId: string,
    fromIndex: number,
    toSessionId: string,
    toIndex: number,
  ) => {
    const fromSnapshot = sessions.find((session) => session.id === fromSessionId);
    const toSnapshot = sessions.find((session) => session.id === toSessionId);
    void setSessions((list) => {
      if (
        !isSessionSnapshotCurrent(list, fromSnapshot) ||
        !isSessionSnapshotCurrent(list, toSnapshot)
      ) {
        throw new Error('Session changed before moving tab');
      }
      return moveSessionTab(list, fromSessionId, fromIndex, toSessionId, toIndex);
    }).catch(reportFailure);
  };
  const handleDeleteTab = (s: SavedSession, index: number) =>
    void setSessions((list) => {
      if (!isSessionSnapshotCurrent(list, s))
        throw new Error('Session changed before deleting tab');
      return removeSessionTab(list, s.id, index);
    }).catch(reportFailure); // 删空自动删会话（storage.ts 保证）
  const openSessionTab = (tab: SessionTab) =>
    void chrome.tabs.create({ url: tab.url }).catch(reportFailure);
  // 会话条目「新窗口打开」：条目保留（模板式）；尺寸遵循设置
  const openSessionTabNewWindow = (tab: SessionTab) => {
    void createWindowBySetting(settings.newWindowMode, { url: tab.url, focused: true })
      .then(() => showToast(t('toast.openedNewWindow')))
      .catch(reportFailure);
  };

  // 拖影内容（spec 2026-08-16-session-card-dnd §3.4）：
  // win-block overflow:hidden 会裁剪跟随指针的原行，改用 DragOverlay portal 渲染
  const [dragGhost, setDragGhost] = useState<TabWithId | null>(null);

  const handleDragStart = (e: DragStartEvent) => {
    const data = e.active.data.current as DragTabData | undefined;
    if (!data) return;
    setDragGhost(tabsOfWindow(data.windowId).find((x) => x.id === data.tabId) ?? null);
  };

  const handleDragEnd = (e: DragEndEvent) => {
    setDragGhost(null);
    // data.current 的类型是 dnd-kit 定死的 Record<string, any>，属库边界；
    // 这里的具体形状由 TabRow 的 useSortable({ data }) 保证
    const move = dragEndToMove(
      e.active.data.current as DragTabData,
      (e.over?.data.current as DragTabData | undefined) ?? null,
    );
    if (move) void chrome.tabs.move(move.tabId, { windowId: move.windowId, index: move.index });
  };

  // 展示条数折叠的展开集合（会话内存状态，不落盘）
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(new Set());
  const toggleExpand = (key: string) =>
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // 移动目标：除源窗口外的其他所有窗口（设计稿 move-menu：窗口 N · 标题截断 + 数量）。
  // 窗口元信息按窗口算一次——原先每行都重扫「全部窗口 × 全部 tab」，行数多时是渲染热点
  const moveTargets = useMemo<MoveTarget[]>(
    () =>
      windows.flatMap((w) => {
        if (w.id === undefined) return [];
        const winTabs = visibleByWindowId.get(w.id) ?? [];
        if (winTabs.length === 0) return [];
        const title = winTabs.find((x) => x.active)?.title ?? winTabs[0]?.title ?? '';
        return [
          {
            windowId: w.id,
            label: `${t('window.label', { n: numberByWindowId.get(w.id) ?? 0 })} · ${clip(title, 12)}`,
            tabCount: winTabs.length,
          },
        ];
      }),
    [windows, visibleByWindowId, numberByWindowId, t],
  );
  const getMoveTargets = (tab: TabWithId): MoveTarget[] =>
    moveTargets.filter((target) => target.windowId !== tab.windowId);

  const moveTab = async (tab: TabWithId, target: MoveTarget) => {
    await chrome.tabs.move(tab.id, { windowId: target.windowId, index: -1 });
    showToast(t('toast.movedToWindow', { n: numberByWindowId.get(target.windowId) ?? 0 }));
  };

  // 拆到新窗口（spec §5.3）：单 tab 挪进按设置尺寸新建的窗口
  const splitTab = async (tab: TabWithId) => {
    await createWindowBySetting(settings.newWindowMode, {
      tabId: tab.id,
      sourceWindowId: tab.windowId,
    });
    showToast(t('toast.openedNewWindow'));
  };

  // 新建空窗口（设计稿 new-win 幽灵按钮）
  const newWindow = () => {
    void createWindowBySetting(settings.newWindowMode, {});
    showToast(t('toast.newWindow'));
  };

  // ===== 域名批量操作（spec §5.1）=====
  const domainHostLabel = (batch: TabWithId[]) =>
    hostnameOf(batch[0]?.url) || domainGroupKey(batch[0]?.url ?? '').slice(1);

  const domainReadLater = (batch: TabWithId[]) => {
    const targets = batch.filter((x) => !x.pinned && /^https?:\/\//.test(x.url ?? ''));
    if (targets.length === 0) {
      showToast(t('toast.domNoEligible'));
      return;
    }
    const savedAt = Date.now();
    const host = domainHostLabel(targets);
    void setReadLater((list) =>
      upsertReadLaterBatch(
        list,
        targets.map((tab) => ({
          url: tab.url ?? '',
          title: tab.title ?? tab.url ?? '',
          favIconUrl: tab.favIconUrl,
        })),
        savedAt,
        () => crypto.randomUUID(),
      ),
    )
      .then(() =>
        closeTabsWithEffect(
          targets.map((x) => ({ tabId: x.id, el: rowEls.current.get(x.id) ?? null })),
        ),
      )
      .then(() => showToast(t('toast.domReadLater', { host, n: targets.length })))
      .catch(reportFailure);
  };

  const domainCloseAll = (batch: TabWithId[]) => {
    const targets = batch.filter((x) => !x.pinned);
    if (targets.length === 0) {
      showToast(t('toast.domNoEligible'));
      return;
    }
    const host = domainHostLabel(targets);
    void closeTabsWithEffect(
      targets.map((x) => ({ tabId: x.id, el: rowEls.current.get(x.id) ?? null })),
    ).then(() => showToast(t('toast.domClosed', { host, n: targets.length })));
  };

  // 整域名拆到新窗口：含 pinned（设计稿语义）；move 后还原 pinned 态
  const domainSplit = async (batch: TabWithId[]) => {
    if (batch.length === 0) return;
    const [first, ...rest] = batch;
    const win = await createWindowBySetting(settings.newWindowMode, {
      tabId: first.id,
      sourceWindowId: first.windowId,
    });
    if (win?.id !== undefined && rest.length > 0) {
      await chrome.tabs.move(
        rest.map((x) => x.id),
        { windowId: win.id, index: -1 },
      );
    }
    await Promise.all(
      batch.filter((x) => x.pinned).map((x) => chrome.tabs.update(x.id, { pinned: true })),
    );
    showToast(t('toast.domSplit', { host: domainHostLabel(batch), n: batch.length }));
  };

  // ===== 渲染 =====
  const domainCount = useMemo(
    () => new Set(visible.map((x) => domainGroupKey(x.url ?? ''))).size,
    [visible],
  );
  const stats = {
    windows: windowsWithTabs.length,
    tabs: visible.length,
    domains: domainCount,
    dupGroups: dupGroups.length,
    readLater: readLater.length,
  };

  const noSearchResults =
    normalizedSearch !== '' &&
    (mode === 'sessions' ? searchSessions.length === 0 : searchWindowsWithTabs.length === 0);
  const draggable = mode === 'window' && !dedupePreview;
  // 去重预览时无成员的窗口区块整体隐藏
  const previewWindows =
    mode === 'window' && dedupePreview
      ? searchWindowsWithTabs.filter((entry) => entry.tabs.some((x) => previewByTabId.has(x.id)))
      : searchWindowsWithTabs;

  const shared = {
    now,
    dupGroupByTabId,
    previewByTabId,
    dedupePreview,
    registerRow,
    onCloseTab: closeTab,
    getMoveTargets,
    onMove: (tab: TabWithId, target: MoveTarget) => void moveTab(tab, target).catch(reportFailure),
    onReadLater: saveReadLater,
    onSplit: (tab: TabWithId) => void splitTab(tab).catch(reportFailure),
    onHoverDup: setHoverDupTabId,
    onDedupe: runGroupDedupe,
    onDomainReadLater: domainReadLater,
    onDomainSplit: (batch: TabWithId[]) => void domainSplit(batch).catch(reportFailure),
    onDomainCloseAll: domainCloseAll,
  };

  return (
    <>
      <PageHeader
        page="manager"
        theme={theme}
        onTheme={(next) => void saveTheme(next).catch(() => showToast(t('settings.saveFailed')))}
        onNavigate={() => chrome.runtime.openOptionsPage()}
      />
      <Hero stats={stats} />
      <Toolbar
        mode={mode}
        onMode={setPickedMode}
        dedupeCloseCount={dedupePlan.closeIds.length}
        search={search}
        searchInputRef={searchInputRef}
        onSearch={setSearch}
        onDedupe={runDedupe}
        onDedupeHover={setDedupePreview}
      />
      {/* 稍后阅读为空 → 侧栏整个不渲染，主区满宽（spec §3.1） */}
      <div className={`layout${readLater.length === 0 ? ' no-aside' : ''}`}>
        {/* key 随模式变化 → 重挂载重放 viewIn 过场（设计稿 view-switch） */}
        <main className={pickedMode ? 'main view-switch' : 'main'} key={mode}>
          {noSearchResults ? (
            <div className="empty-all">
              <span className="icon">
                <Icon name="search" size={16} />
              </span>
              <br />
              {t('empty.search')}
            </div>
          ) : mode === 'sessions' ? (
            <SessionSection
              sessions={searchSessions}
              visibleLimit={settings.visibleTabs}
              expandedKeys={expandedKeys}
              onToggleExpand={toggleExpand}
              onRestore={(s) => void restoreSession(s, settings.newWindowMode).catch(reportFailure)}
              onDelete={deleteSession}
              onRename={handleRename}
              onMoveTab={handleMoveTab}
              onDeleteTab={handleDeleteTab}
              onOpenTab={openSessionTab}
              onOpenTabNewWindow={openSessionTabNewWindow}
            />
          ) : searchWindowsWithTabs.length === 0 ? (
            <>
              <div className="empty-all">
                <span className="icon">
                  <Icon name="sparkle" size={16} />
                </span>
                <br />
                {t('empty.allClear')}
              </div>
              <div className="empty-all-newwin">
                <button className="new-win" onClick={newWindow}>
                  <Icon name="winNew" size={13} />
                  {t('newWindow')}
                </button>
              </div>
            </>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={cardDropCollision}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              onDragCancel={() => setDragGhost(null)}
            >
              {mode === 'window' ? (
                <>
                  <div className="win-flow">
                    {previewWindows.map(({ window: w, tabs: winTabs }) => (
                      <WindowSection
                        key={w.id}
                        window={w}
                        windowNumber={numberByWindowId.get(w.id) ?? 0}
                        tabs={winTabs}
                        isCurrent={w.id === currentWindowId}
                        draggable={draggable}
                        visibleLimit={settings.visibleTabs}
                        expandedKeys={expandedKeys}
                        onToggleExpand={toggleExpand}
                        onCloseWindow={closeWindow}
                        onSaveWindow={saveWindow}
                        {...shared}
                      />
                    ))}
                    {!dedupePreview && (
                      <button className="new-win" onClick={newWindow}>
                        <Icon name="winNew" size={13} />
                        {t('newWindow')}
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <DomainGroupList
                  tabs={searchMergedTabs}
                  visibleLimit={settings.visibleTabs}
                  expandedKeys={expandedKeys}
                  onToggleExpand={toggleExpand}
                  {...shared}
                />
              )}
              <DragOverlay>
                {dragGhost && (
                  <DragGhost
                    title={dragGhost.title}
                    url={dragGhost.url}
                    favIconUrl={dragGhost.favIconUrl}
                  />
                )}
              </DragOverlay>
            </DndContext>
          )}
        </main>
        {readLater.length > 0 && (
          <aside>
            <ReadLaterSidebar
              items={readLater}
              now={now}
              onOpen={openReadLater}
              onOpenNewWindow={openReadLaterNewWindow}
              onOpenAll={openAllReadLater}
              onDelete={deleteReadLater}
            />
          </aside>
        )}
      </div>
      <CopyrightFooter />
      <Toast message={toast} />
    </>
  );
}
