// 記事の表を、スマホではカード型に並べ替えるための下準備（ビルド時のみ）。
// 見出し行の文字を各セルの data-label に入れる。CSS 側は attr(data-label) で表示する。
// display を変えると表の意味が読み上げソフトに伝わらなくなることがあるので、role も付ける。

/** この幅（全角=2、半角=1）以下の短いセルは、PC表示で折り返さない（人数・種類など） */
const SHORT_CELL_WIDTH = 18;

const elements = (node: any, tag?: string): any[] =>
  (node.children ?? []).filter((c: any) => c.type === 'element' && (!tag || c.tagName === tag));

const textOf = (node: any): string =>
  node.type === 'text' ? node.value : (node.children ?? []).map(textOf).join('');

const widthOf = (s: string): number =>
  [...s.trim()].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e7f ? 2 : 1), 0);

function labelTable(table: any) {
  const head = elements(table, 'thead')[0];
  const headRow = head && elements(head, 'tr')[0];
  if (!headRow) return;
  const bodies = elements(table, 'tbody');
  const bodyRows = bodies.flatMap((b) => elements(b, 'tr'));
  const headers = elements(headRow, 'th');
  const labels = headers.map((th) => textOf(th).trim());
  table.properties = { ...table.properties, role: 'table' };
  for (const group of [head, ...bodies]) group.properties = { ...group.properties, role: 'rowgroup' };
  for (const tr of [headRow, ...bodyRows]) tr.properties = { ...tr.properties, role: 'row' };
  for (const th of headers) th.properties = { ...th.properties, role: 'columnheader' };
  for (const tr of bodyRows) {
    elements(tr).forEach((td, i) => {
      const short = i > 0 && widthOf(textOf(td)) <= SHORT_CELL_WIDTH;
      td.properties = { ...td.properties, role: 'cell', dataLabel: labels[i] ?? '', ...(short && { dataShort: '' }) };
      // 値を1つの span にまとめる（スマホで「見出し」と「値」を横に並べるため）
      td.children = [{ type: 'element', tagName: 'span', properties: {}, children: td.children }];
    });
  }
}

export function rehypeTableLabels() {
  const walk = (node: any) => {
    if (node.type === 'element' && node.tagName === 'table') return labelTable(node);
    node.children?.forEach(walk);
  };
  return walk;
}
