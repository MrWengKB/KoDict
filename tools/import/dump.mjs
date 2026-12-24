// 逐页读取 MediaWiki 数据包（已解压的 xml），各导入脚本共用
import fs from 'node:fs';
import readline from 'node:readline';

const unescape = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');

/** 依次给出正文页（ns 0，不含重定向）的 [标题, 维基文本] */
export async function* pages(src) {
  let title = '', ns = '', skip = false, buf = null;
  for await (const line of readline.createInterface({ input: fs.createReadStream(src, { highWaterMark: 1 << 20 }) })) {
    let text = null;
    if (buf) {
      const i = line.indexOf('</text>');
      if (i < 0) { buf.push(line); continue; }
      buf.push(line.slice(0, i)); text = buf.join('\n'); buf = null;
    } else if (line.startsWith('    <title>')) { title = unescape(line.slice(11, line.indexOf('</title>'))); skip = false; }
    else if (line.startsWith('    <ns>')) ns = line.slice(8, line.indexOf('</ns>'));
    else if (line.startsWith('    <redirect')) skip = true;
    else if (line.startsWith('      <text') && ns === '0' && !skip) {
      const a = line.indexOf('>');
      if (line[a - 1] === '/') continue;
      const b = line.indexOf('</text>');
      if (b >= 0) text = line.slice(a + 1, b); else buf = [line.slice(a + 1)];
    }
    if (text !== null) yield [title, unescape(text)];
  }
}
