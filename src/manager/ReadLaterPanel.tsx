import { memo, useRef } from 'react';
import ReadLaterSidebar from '../components/ReadLaterSidebar';
import type { StorageWriter } from '../hooks/useStorageState';
import { useT } from '../i18n';
import { animateElementOut, undoAnimateElementOut } from '../lib/effects/exit';
import { createWindowBySetting } from '../lib/open-window';
import { removeReadLater, type ReadLaterItem, type Settings } from '../lib/storage';

type Props = {
  readLater: ReadLaterItem[];
  setReadLater: StorageWriter<ReadLaterItem[]>;
  newWindowMode: Settings['newWindowMode'];
  showToast: (message: string) => void;
  reportFailure: () => void;
};

function ReadLaterPanel({
  readLater,
  setReadLater,
  newWindowMode,
  showToast,
  reportFailure,
}: Props) {
  const t = useT();
  const openingReadIds = useRef(new Set<string>());

  // 两种打开方式共用防重入和成功后移除逻辑。
  const openReadLater = async (item: ReadLaterItem, inNewWindow = false) => {
    if (openingReadIds.current.has(item.id)) return;
    openingReadIds.current.add(item.id);
    try {
      if (inNewWindow) await createWindowBySetting(newWindowMode, { url: item.url, focused: true });
      else await chrome.tabs.create({ url: item.url });
      await setReadLater((list) => removeReadLater(list, item.id));
    } catch {
      reportFailure();
    } finally {
      openingReadIds.current.delete(item.id);
    }
  };

  // 全部打开：一个新窗口开全部并清空清单（spec §5.5）
  const openAllReadLater = () => {
    const targets = readLater.filter((item) => !openingReadIds.current.has(item.id));
    const n = targets.length;
    if (n === 0) return;
    const openedIds = new Set(targets.map((item) => item.id));
    openedIds.forEach((id) => openingReadIds.current.add(id));
    void createWindowBySetting(newWindowMode, {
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

  return (
    <ReadLaterSidebar
      items={readLater}
      onOpen={openReadLater}
      onOpenNewWindow={(item) => void openReadLater(item, true)}
      onOpenAll={openAllReadLater}
      onDelete={deleteReadLater}
    />
  );
}

export default memo(ReadLaterPanel);
