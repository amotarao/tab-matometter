/**
 * 並べ替えの単位となる、連続したタブの区間
 */
type Segment = {
  /** 区間の先頭タブのインデックス */
  startIndex: number;
  tabs: chrome.tabs.Tab[];
};

/**
 * タブを並べ替え
 */
const main: Parameters<typeof chrome.action.onClicked.addListener>[0] = async () => {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  tabs.sort((a, b) => a.index - b.index);

  const segments = splitIntoSegments(tabs);
  // 区間ごとにタブ数は変わらないため、各区間の startIndex は並べ替え後も有効
  for (const segment of segments) {
    await sortSegment(segment);
  }
};

/**
 * タブを「ピン留め / 同じグループ / グループ外」が連続する区間に分割
 *
 * グループ外のタブはグループの間に散らばっていることがあるため、
 * 連続している範囲ごとに別の区間として扱い、既存のタブグループを壊さないようにする
 */
const splitIntoSegments = (tabs: chrome.tabs.Tab[]): Segment[] => {
  const segments: Segment[] = [];
  let currentKey: string | null = null;

  for (const tab of tabs) {
    const key = tab.pinned ? "pinned" : `group:${tab.groupId}`;
    if (key !== currentKey || segments.length === 0) {
      segments.push({ startIndex: tab.index, tabs: [] });
      currentKey = key;
    }
    segments[segments.length - 1].tabs.push(tab);
  }

  return segments;
};

/**
 * タブをまとめるためのキーを取得
 *
 * - 通常の URL はオリジン
 * - `chrome://` や `file://` などオリジンが "null" になる URL は「スキーム + ホスト」
 * - URL が取得できない・解釈できない場合は空文字
 */
const getTabKey = (tab: chrome.tabs.Tab): string => {
  const url = tab.url || tab.pendingUrl || "";
  try {
    const { origin, protocol, host } = new URL(url);
    if (origin !== "null") {
      return origin;
    }
    return `${protocol}//${host}`;
  } catch {
    return "";
  }
};

/**
 * 区間内のタブを、キーの初出順にまとめて並べ替え
 */
const sortSegment = async (segment: Segment): Promise<void> => {
  if (segment.tabs.length < 2) {
    return;
  }

  const keyOrder = new Map<string, number>();
  const items = segment.tabs.map((tab) => {
    const key = getTabKey(tab);
    if (!keyOrder.has(key)) {
      keyOrder.set(key, keyOrder.size);
    }
    return { tab, order: keyOrder.get(key)! };
  });

  // Array.prototype.sort は安定ソートなので、同じキー内の順序は保たれる
  const sorted = [...items].sort((a, b) => a.order - b.order);

  const isUnchanged = sorted.every((item, i) => item === items[i]);
  if (isUnchanged) {
    return;
  }

  const tabIds = sorted.map(({ tab }) => tab.id).filter((id): id is number => id !== undefined);

  // 配列で 1 回だけ move すると、指定した順序で startIndex から連続して並ぶ
  await chrome.tabs.move(tabIds, { index: segment.startIndex });
};

chrome.action.onClicked.addListener(main);
