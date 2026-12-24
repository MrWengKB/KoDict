# 한국어 사전 KoDict

免费的韩语词典网站：https://kodict.mrwengkb.com

支持韩韩、韩汉、韩英、汉韩、英韩五个查询方向，可离线使用（PWA）。纯静态网站，没有服务器程序。

- 韩语：词头、活用形和带助词的形式（먹었어요 → 먹다）、初声（ㅎㄱ）、罗马字（hakgyo）
- 汉韩：简体、繁体、韩国汉字、拼音
- 英韩：原形和变化形（went → go）
- 通配符：`?` 代替一个字，`*` 代替几个字

## 文件

| 位置 | 内容 |
| :-- | :-- |
| `dict/` | 主数据，订正直接改这里 |
| `data/` | 网站用的数据，由 `tools/publish.mjs` 生成，不要手改 |
| `js/` | `app.js` 页面；`search.js` 检索；`hangul.js` 谚文、初声、罗马字；`deinflect.js` 韩语词尾还原；`forms.js` 英语变化形；`labels.js` 界面名称 |
| `tools/import/` | 从原始数据导入的脚本，用法写在各文件开头 |

原始数据和中间文件在 `../KoDict-raw/`，不在本仓库。

## 订正

1. 改 `dict/words/` 里的词条（按词头的初声分文件），改过的释义 `src` 写 `manual`
2. 要删词条，删掉那一行，把 `id` 写进 `dict/removed.txt`
3. 运行 `node tools/publish.mjs`，会检查格式并打印覆盖率
4. 自测：`node tools/test-search.mjs`、`node tools/test-deinflect.mjs`

## 词条字段（`dict/words/*.jsonl`）

| 字段 | 内容 |
| :-- | :-- |
| `id` `k` `hom` | 编号、词头、同形词序号 |
| `hanja` `alt` | 汉字、其他写法 |
| `pron` `pos` `level` | 发音、词性、等级（초급、중급、고급） |
| `origin` `ety` | hanja、loan、mixed、native；词源 |
| `f` | 例句里的词频，0–99 |
| `ko` | `[{def, src, pat 句型, note, tag}]`，顺序就是义项序号 |
| `zh` `en` | `[{def 对应词, exp 解释, src, s 义项序号, tag, via}]`，没有 `s` 的未与韩语义项对齐 |
| `ex` | `[{ko, zh, en, src, s}]` |
| `syn` `ant` `rel` `short` `full` `hon` `hum` `der` | 近义、反义、参考、缩略、全称、敬语、谦语、派生 |
| `of` | 惯用语、俗语所属词条的 `id` |
| `norm` | 检索用的归一化写法 |

`src`：`krdict` 国立国语院한국어기초사전；`kowikt` `zhwikt` `enwikt` 各语种维基词典，加 `_tr` 的取自译语表；`en_pivot` 经英文对应；`manual` 人工订正。

数据许可见 [LICENSE-DATA.md](LICENSE-DATA.md)。
