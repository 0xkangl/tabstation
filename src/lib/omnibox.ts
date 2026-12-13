import type { ReadLaterItem, SavedSession } from './storage';
import { tabMatchesSearch } from './tabs';
import { hostnameOf } from './url';

export type OmniItem =
  | { kind: 'tab'; tabId: number; windowId: number; title: string; url: string }
  | { kind: 'read'; id: string; title: string; url: string }
  | { kind: 'session'; id: string; name: string; tabCount: number };

export interface OmniSource {
  tabs: chrome.tabs.Tab[];
  readLater: ReadLaterItem[];
  sessions: SavedSession[];
}

const CATEGORY_LIMIT = 3;
const TOTAL_LIMIT = 6;

// 每类仅保留最新的几项。同一时间按输入顺序排列，满额后跳过不可能入选的项。
function recentMatches<T>(
  items: T[],
  matches: (item: T) => boolean,
  timestamp: (item: T) => number,
  limit = CATEGORY_LIMIT,
): T[] {
  const best: T[] = [];
  for (const item of items) {
    if (best.length === limit && timestamp(item) <= timestamp(best[limit - 1])) continue;
    if (!matches(item)) continue;
    const time = timestamp(item);
    let index = best.length;
    while (index > 0 && time > timestamp(best[index - 1])) index--;
    best.splice(index, 0, item);
    if (best.length > limit) best.pop();
  }
  return best;
}

export function matchOmnibox(input: string, source: OmniSource): OmniItem[] {
  const query = input.trim().toLowerCase();
  if (!query) return [];

  const results: OmniItem[] = [];
  const tabs = recentMatches(
    source.tabs,
    (tab) => Boolean(tab.id) && tabMatchesSearch(tab, query),
    (tab) => tab.lastAccessed ?? 0,
  );
  for (const tab of tabs) {
    results.push({
      kind: 'tab',
      tabId: tab.id!,
      windowId: tab.windowId,
      title: tab.title || tab.url || 'Unknown',
      url: tab.url || '',
    });
  }

  const reads = recentMatches(
    source.readLater,
    (item) => tabMatchesSearch(item, query),
    (item) => item.savedAt,
  );
  for (const { id, title, url } of reads) results.push({ kind: 'read', id, title, url });

  if (results.length === TOTAL_LIMIT) return results;
  const sessions = recentMatches(
    source.sessions,
    (session) => session.name.toLowerCase().includes(query),
    (session) => session.createdAt,
    Math.min(CATEGORY_LIMIT, TOTAL_LIMIT - results.length),
  );
  for (const { id, name, tabs } of sessions) {
    results.push({ kind: 'session', id, name, tabCount: tabs.length });
  }
  return results;
}

export function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// 在原始文本中查找匹配，逐段转义后才插 match 标记，避免标记跨越转义实体
function highlightMatch(text: string, query: string): string {
  const lowerQuery = query.toLowerCase();
  const lowerText = text.toLowerCase();
  const index = lowerText.indexOf(lowerQuery);

  if (index === -1) {
    return escapeXml(text);
  }

  const pre = text.slice(0, index);
  const match = text.slice(index, index + query.length);
  const post = text.slice(index + query.length);

  return escapeXml(pre) + `<match>${escapeXml(match)}</match>` + escapeXml(post);
}

// 三类的行内类型标签；background 在 service worker 中按语言注入翻译后的文案，
// 页面外（如单测）不传时落回中文——保持与 spec §5.1 字面表格一致
export interface OmniboxLabels {
  tab: string;
  read: string;
  session: string;
  tabCount: (n: number) => string;
}

const DEFAULT_LABELS: OmniboxLabels = {
  tab: '标签页',
  read: '稍后阅读',
  session: '已保存窗口',
  tabCount: (n) => `${n} 个标签页`,
};

export function buildSuggestion(
  item: OmniItem,
  query: string,
  labels: OmniboxLabels = DEFAULT_LABELS,
): chrome.omnibox.SuggestResult {
  const content = toContent(item);
  if (item.kind === 'session') {
    const name = highlightMatch(item.name, query);
    return {
      content,
      description: `<dim>${labels.session}</dim> ${name} <dim>${labels.tabCount(item.tabCount)}</dim>`,
    };
  }
  const title = highlightMatch(item.title, query);
  const host = highlightMatch(hostnameOf(item.url), query);
  return {
    content,
    description: `<dim>${labels[item.kind]}</dim> ${title} <url>${host}</url>`,
  };
}

export function toContent(item: OmniItem): string {
  if (item.kind === 'tab') {
    return `tab:${item.tabId}`;
  }
  return `${item.kind}:${item.id}`;
}

export function parseContent(content: string): { kind: OmniItem['kind']; id: string } | null {
  const parts = content.split(':');
  if (parts.length !== 2) return null;

  const kind = parts[0];
  const id = parts[1];

  if (kind === 'tab' || kind === 'read' || kind === 'session') {
    return { kind, id };
  }

  return null;
}

// 三态默认建议文案；background 按语言现场 translate() 后传入，
// 未传时落回中文默认值——与 spec §5.3 字面表格一致
export interface DefaultSuggestionStrings {
  empty: string;
  found: string;
  none: string;
}

export function defaultDescription(
  input: string,
  count: number,
  strings: DefaultSuggestionStrings = {
    empty: '搜索标签页、稍后阅读与已保存窗口',
    found: `搜索「${escapeXml(input.trim())}」 · 找到 ${count} 项`,
    none: '没有匹配项 · 回车打开 Tab Station',
  },
): string {
  const normalized = input.trim();
  if (!normalized) {
    return strings.empty;
  }
  if (count > 0) {
    return strings.found;
  }
  return strings.none;
}
