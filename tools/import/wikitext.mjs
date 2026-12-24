// 维基文本转纯文字，各导入脚本共用
export const HAN = /[\p{Script=Han}〇々]/u;

export const args = body => {
  const parts = body.split('|'), name = parts.shift().replace(/_/g, ' ').trim().toLowerCase(), pos = [], named = {};
  let n = 0;
  for (const p of parts) {
    const m = p.match(/^\s*([\w-]+)\s*=([\s\S]*)$/);
    if (!m) pos[n++] = p.trim();
    else if (/^\d+$/.test(m[1])) pos[m[1] - 1] = m[2].trim();
    else named[m[1]] = m[2].trim();
  }
  for (let i = 0; i < pos.length; i++) pos[i] ??= '';
  return { name, pos, named };
};

export const links = s => s
  .replace(/\[\[\s*:?(?:file|image|category|파일|분류|그림|文件|分[类類]|檔案|文件)\s*:[^\[\]]*\]\]/gi, '')
  .replace(/\[\[(?:[^\[\]|]*\|)?([^\[\]|]*)\]\]/g, (_, t) => t.replace(/^:?(?:w|wikipedia|s):/i, '').replace(/^:/, '').replace(/#.*$/, ''));

export const strip = s => s.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^<>]*\/>/gi, '').replace(/<ref[^<>]*>[\s\S]*?<\/ref>/gi, '')
  .replace(/__\w+__/g, '').replace(/<(s|del|strike)>[\s\S]*?<\/\1>/gi, '').replace(/<(?:rt|rp)>[^<]*<\/(?:rt|rp)>/gi, '');

/** tmpl({name,pos,named}) 返回替换文字；返回 null 表示不认识，整条作废（render 返回 null） */
export function render(s, tmpl) {
  s = strip(s).replace(/-\{(?:[^{}|]*\|)?([^{}]*)\}-/g, '$1');
  let bad = false;
  for (let i = 0; i < 8 && s.includes('{{'); i++) {
    const t = s.replace(/\{\{([^{}]*)\}\}/g, (_, b) => {
      // 模板参数里的链接先化掉，免得里面的 | 把参数切开
      const r = tmpl(args(links(b)));
      if (r === null || r === undefined) { bad = true; return ''; }
      return r;
    });
    if (t === s) break;
    s = t;
  }
  if (bad || /\{\{|\}\}/.test(s)) return null;
  s = links(s).replace(/\[https?:\S+\s+([^\]]*)\]/g, '$1').replace(/\[?https?:\/\/[^\s\]]+\]?/g, '')
    .replace(/<br\s*\/?>/gi, ' ').replace(/<\/?[a-z][^<>]*>/gi, '').replace(/'{2,}/g, '')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&[a-z]+;/g, '')
    .replace(/[\u200b\u200e\u200f\ufeff]/g, '').replace(/[ \t\n]+/g, ' ').trim();
  return s;
}

export const lines = async function* (file) {
  const { default: fs } = await import('node:fs'), { default: readline } = await import('node:readline');
  for await (const l of readline.createInterface({ input: fs.createReadStream(file) })) if (l) yield l;
};
export const add = (list, ...xs) => { for (const x of xs) if (x && !list.includes(x)) list.push(x); return list; };
