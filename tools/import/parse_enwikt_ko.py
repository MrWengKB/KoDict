"""从英文版 Wiktionary 数据包取出两样东西：英文词条的韩语译词（连同一义项下的汉语译词），和带英文释义的韩语词条、汉字训音。
改自 ChiDict 的 tools/import/translations.py，目标语言换成韩语。
用法：python3 -I parse_enwikt_ko.py enwiktionary-….xml.bz2 英韩译词.jsonl 韩语词条.jsonl
译词每行：[英文词, 词性, 义项提示, [[韩语词, 汉字], …], [汉语译词, …]]
韩语词条每行：{t, h:[汉字], pos, s:[{def, tag, ex:[{ko,en}]}, …]}；单字：{c, r:[[音, 训, 训的原形, 两头音]], en:[…]}
展开模板用 EnDict 的 tools/import/wiktionary/extract.py，两个仓库要放在同一个文件夹里。
数据包是单个 bz2 流，这里按 bz2 块切开并行解压。"""
import bz2, html, json, multiprocessing as mp, os, re, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../EnDict/tools/import/wiktionary'))
from extract import R

MAGIC, END = (0x314159265359).to_bytes(6, 'big'), 0x177245385090
STEP, OVER = 24_000_000, 2_500_000
POS = {'Noun', 'Verb', 'Adjective', 'Adverb', 'Pronoun', 'Preposition', 'Conjunction', 'Interjection', 'Determiner', 'Numeral', 'Proper noun', 'Phrase', 'Proverb', 'Prepositional phrase', 'Prefix', 'Suffix', 'Letter', 'Symbol', 'Particle', 'Contraction', 'Article', 'Idiom', 'Counter', 'Adnominal', 'Combining form', 'Classifier'}
HEAD = re.compile(r'^(={2,6})\s*([^=].*?)\s*\1\s*$')
T = re.compile(r'\{\{tt?\+?\|(ko|cmn|zh)\|((?:[^{}]|\{\{[^{}]*\}\})*)\}\}')
LINK = re.compile(r'\[\[(?:[^\[\]|]*\|)?([^\[\]|]*)\]\]')
HAN = re.compile('[\u3005\u3007\u3400-\u9fff\U00020000-\U0003ffff]')

def blocks(path, start):
    """块起点落在 [start, start+STEP) 字节内的各块，解压后依次给出"""
    size = os.path.getsize(path)
    with open(path, 'rb') as f:
        f.seek(start); raw = f.read(STEP + OVER)
    n = len(raw) * 8; big = int.from_bytes(raw, 'big'); at = []
    for s in range(8):
        d = (big >> s).to_bytes(len(raw), 'big'); i = d.find(MAGIC)
        while i >= 0:
            at.append(i * 8 - s); i = d.find(MAGIC, i + 1)
        if start + len(raw) >= size:
            i = d.rfind(END.to_bytes(6, 'big'))
            if i >= 0: at.append(i * 8 - s)
    at = sorted(p for p in at if p >= 0)
    for a, b in zip(at, at[1:]):
        if a >= STEP * 8: break
        a8, b8 = a // 8, -(-b // 8)
        part = int.from_bytes(raw[a8:b8], 'big') >> (b8 * 8 - b) & ((1 << (b - a)) - 1)
        crc = part >> (b - a - 80) & 0xffffffff
        bits = b - a + 80; v = (part << 80) | (END << 32) | crc; pad = -bits % 8
        yield bz2.decompress(b'BZh9' + (v << pad).to_bytes((bits + pad) // 8, 'big'))

plain = lambda s: LINK.sub(r'\1', s)
def args(s):
    pos, kw = [], {}
    for p in s.split('|'):
        m = re.match(r'\s*([\w-]+)\s*=(.*)$', p, re.S)
        if m: kw[m[1]] = m[2].strip()
        else: pos.append(p.strip())
    return pos, kw
wordy = lambda s: re.sub(r"[\s%^.'\-]", '', re.sub(r'<[^<>]*>', '', plain(s)))

KO_TAG = {'syn', 'ant', 'cot', 'ko-hanjatab', 'c', 'cln', 'senseid', 'topics', 'synonyms', 'antonyms', 'hyper', 'hypo', 'coordinate terms', 'syn of'}
ko = lambda s: re.sub(r'\s+', ' ', re.sub(r"[%^]|'{2,}|(?<=\S)-(?=\S)", '', re.sub(r'<[^<>]*>', '', plain(s)))).strip(' -')
class Ko(R):
    hanja = None
    def tmpl(self, m):
        parts = m[1].split('|'); low = parts[0].strip().lower(); pos = [x for x in parts[1:] if not re.match(r'\s*[\w-]+\s*=', x)]
        a = lambda i: ko(pos[i]) if i < len(pos) else ''
        _, kw = args('|'.join(parts[1:])); t = lambda i: ko(kw.get('t') or kw.get('gloss') or '') or a(i)
        if low in ('ko-l', 'ko-inline'): return a(0) + (f' (“{t(2)}”)' if t(2) and not HAN.search(t(2)) else '')
        if low == 'ko-hanja form of': return a(1)
        if low in ('hanja form of', 'hangul form of', 'ko-hangul form of'): self.hanja = a(1 if a(0) == 'ko' else 0); return ''
        if low in KO_TAG - {'syn of'}: return ''
        if low == 'given name': return f'a {a(1)} given name'.replace('  ', ' ')
        if low == 'surname': return 'a surname'
        if low in ('ko-usex', 'ko-x', 'ux', 'uxi', 'usex'): return ''
        if low.startswith('ko-'): self.bad = True; self.unknown[low] += 1; return ''
        if low in ('lang',): return a(1)
        return super().tmpl(m)

HANGUL = re.compile('[\uac00-\ud7a3]')
UNK = {}
def korean(text):
    m = re.search(r'<title>(.*?)</title>\s*<ns>0</ns>', text)
    if not m or '==Korean==' not in text: return []
    t = html.unescape(m[1]); solo = len(t) == 1 and HAN.match(t)
    if not solo and not HANGUL.search(t): return []
    body = html.unescape(re.split(r'<text[^>]*>', text, maxsplit=1)[-1].split('</text>')[0])
    body = re.split(r'(?m)^==\s*Korean\s*==\s*$', body)[-1]
    body = re.sub(r'<!--.*?-->|<ref[^<>]*/>|<ref[^<>]*>.*?</ref>', '', re.split(r'(?m)^==[^=]', body)[0], flags=re.S)
    if solo:
        out = {'c': t, 'r': [], 'en': []}
        for x in re.finditer(r'\{\{ko-hanja(?:/new)?\|([^{}]*)\}\}', body):
            p, kw = args(plain(x[1])); alt = []
            if '' in p: i = p.index(''); p, alt = p[:i], p[i + 1:]
            p = [y for y in p if HANGUL.search(y)]
            if not p: continue
            row = [p[-1], p[-2] if len(p) > 1 else '', p[0] if len(p) > 2 else '', [y for y in alt if HANGUL.search(y)]]
            if row not in out['r']: out['r'].append(row)
        for l in body.split('\n'):
            d = re.match(r'#+\s*([^:*#\s].*)$', l)
            if not d: continue
            r = Ko(); g = r.render(d[1])
            if not r.bad and re.search(r'[A-Za-z]', g) and g not in out['en'] and not HANGUL.search(g): out['en'].append(g)
        return [out] if out['r'] else []
    out, cur, eh, pos = [], None, [], ''
    def hanja(v, to):
        for y in re.split(r'[,/、]', ko(v)):
            y = re.sub(r'[\s\-]', '', y)
            if HAN.search(y) and re.fullmatch('[\u3400-\u9fff\uf900-\ufaff\U00020000-\U0003ffff\uac00-\ud7a3]+', y) and y not in to: to.append(y)
    for line in body.split('\n'):
        h = HEAD.match(line)
        if h:
            pos = h[2]; cur = None
            if re.match(r'Etymology', pos): eh = []
            if pos in POS or pos in ('Determiner', 'Root', 'Bound noun', 'Dependent noun'): cur = {'t': t, 'h': [], 'pos': pos, 's': []}; out.append((cur, eh))
            continue
        for x in re.finditer(r'\{\{(ko-[a-z -]+|head)((?:\|(?:[^{}]|\{\{[^{}]*\}\})*)?)\}\}', line):
            n = x[1].strip(); p, kw = args(plain(x[2][1:]))
            to = cur['h'] if cur else eh
            if n == 'ko-hanjatab': continue
            for k in ('hanja', 'hj', 'hanja2'):
                if kw.get(k): hanja(kw[k], to)
        for x in re.finditer(r'\{\{(?:ko-etym-sino|ko-etym-Sino)\|([^{}]*)\}\}', line):
            p, _ = args(plain(x[1])); y = ''.join(q for q in p if re.fullmatch('[\u3400-\u9fff]+', q))
            if len(y) == len(re.sub(r'\W', '', t)) and not cur and y not in eh: eh.append(y)
        if not cur: continue
        d = re.match(r'#+\s*([^:*#\s].*)$', line)
        if d:
            r = Ko(); g = r.render(d[1])
            for k, v in r.unknown.items(): UNK[k] = UNK.get(k, 0) + v
            if r.bad or r.hanja or not re.search(r'[A-Za-z]', g): cur['s'].append(None); continue
            cur['s'].append({'def': re.sub(r'\s+', ' ', g).strip(' ,;'), **({'tag': '; '.join(r.labels)} if r.labels else {})}); continue
        d = re.match(r'#+[:*]+\s*\{\{(?:ko-usex|ko-x|uxi?|usex)\|((?:[^{}]|\{\{[^{}]*\}\})*)\}\}', line)
        if d and cur['s'] and cur['s'][-1] and len(cur['s'][-1].get('ex', [])) < 2:
            p, kw = args(plain(re.sub(r'\{\{[^{}|]*\|([^{}|]*)[^{}]*\}\}', r'\1', d[1])))
            if p and p[0] == 'ko': p = p[1:]
            if len(p) < 1 or not HANGUL.search(p[0]): continue
            e = html.unescape(re.sub(r"'{2,}|<[^<>]*>", '', kw.get('t') or next((q for q in p[1:] if re.search('[a-z]', q)), ''))).strip()
            k = re.sub(r'\s+([.?!,])', r'\1', ko(re.sub(r'\((?=[^()]*[\u3400-\u9fff])[^()]*\)', '', p[0])))
            if e and 3 <= len(k) <= 90 and not re.search(r'[{}\[\]=]', k + e): cur['s'][-1].setdefault('ex', []).append({'ko': k, 'en': e})
    res = []
    for c, eh in out:
        c['s'] = [x for x in c['s'] if x]
        if not c['s']: continue
        c['h'] = c['h'] or list(eh); res.append(c)
    return res

def page(text):
    m = re.search(r'<title>(.*?)</title>\s*<ns>0</ns>', text)
    if not m or '==English==' not in text and '/translations' not in m[1]: return []
    if '|ko|' not in text: return []
    word = html.unescape(m[1]).removesuffix('/translations'); body = html.unescape(re.split(r'<text[^>]*>', text, maxsplit=1)[-1])
    pos = gloss = ''; lang = 'English' if '/translations' in m[1] else ''
    ja, zh, out = [], [], []
    def done():
        if ja and gloss != 'CHECK': out.append([word, pos, gloss, list(ja), list(zh)])
        ja.clear(); zh.clear()
    for line in body.split('\n'):
        h = HEAD.match(line)
        if h:
            done()
            if len(h[1]) == 2: lang = h[2]
            elif h[2] in POS: pos = h[2]
            gloss = ''
        elif line.startswith('{{trans-top') or line.startswith('{{checktrans-top'):
            done(); p = [x for x in line[2:].split('}}')[0].split('|')[1:] if '=' not in x]
            gloss = 'CHECK' if line.startswith('{{check') else (plain(p[0]) if p else '')
        elif lang == 'English':
            for x in T.finditer(line):
                p, kw = args(plain(x[2])); w = kw.get('alt') or p[0]
                if x[1] == 'ko':
                    w = ko(w); h = re.search('[(（]([^()（）]*[\u3400-\u9fff][^()（）]*)[)）]', w)
                    w = re.sub(r'\s*[(（][^()（）]*[)）]', '', w).strip()
                    if not HANGUL.search(w) or re.search(r'[{}\[\]<>=A-Za-z\u3400-\u9fff]', w): continue
                    y = [w, h[1] if h else '']
                    if y not in ja: ja.append(y)
                else:
                    w = wordy(w)
                    if not HAN.search(w) or re.search(r'[{}\[\]<>=]', w): continue
                    for y in w.split('//'):
                        if y and y not in zh: zh.append(y)
    done()
    return out

def both(p, rows): rows[0].extend(page(p)); rows[1].extend(korean(p))

def work(a):
    path, start = a
    data = b''.join(blocks(path, start)).decode('utf-8', 'surrogateescape')
    i = data.find('<page>'); j = data.rfind('</page>') + 7
    if i < 0 or j < 7 or j < i: return data, None, None
    rows = [], []
    for p in data[i:j].split('</page>'): both(p, rows)
    return data[:i], data[j:], rows

if __name__ == '__main__':
    src = sys.argv[1]; files = [open(x, 'w') for x in sys.argv[2:4]]; tail = ''; n = [0, 0]
    fix = lambda s: s.encode('utf-8', 'surrogateescape').decode('utf-8', 'replace')
    def put(rows):
        for i in (0, 1):
            for r in rows[i]: files[i].write(fix(json.dumps(r, ensure_ascii=False)) + '\n')
            n[i] += len(rows[i])
    with mp.Pool(7) as pool:
        for head, rest, rows in pool.imap(work, [(src, s) for s in range(0, os.path.getsize(src), STEP)]):
            if rest is None: tail += head; continue
            edge = [], []
            for p in (tail + head).split('</page>'): both(p, edge)
            put(edge); put(rows); tail = rest
    for f in files: f.close()
    print('英韩译词', n[0], '韩语词条', n[1], '末尾', repr(tail.strip()[-20:]))
