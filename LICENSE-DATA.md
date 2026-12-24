# 数据许可

`dict/` 和由它生成的 `data/` 由下列来源整理合并而成。每条释义和例句的 `src` 字段标明来源，按各自的许可提供。

## 国立国语院 한국어기초사전 / KRDict（`src: krdict`）

- 版权归国立国语院（국립국어원）所有：https://krdict.korean.go.kr/
- 许可：CC BY-SA 2.0 KR https://creativecommons.org/licenses/by-sa/2.0/kr/
- 用到的内容：词头、释义、中文和英文对译、发音标注、词源、等级、例句、近反义词、活用形。不使用发音音频
- 用官网 2026 年 12 月 19 日的全量数据

标准国语大辞典（표준국어대사전，STDict）同属国立国语院，许可也是 CC BY-SA 2.0 KR；目前没有收入。

## Wiktionary（维基词典）

作者是各词条的编者，名单见原页面的“历史”。许可：CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/

- 韩文版 https://ko.wiktionary.org/ ，经 https://kaikki.org/ 提取（`kowikt`）
- 中文版 https://zh.wiktionary.org/ （`zhwikt`）
- 英文版 https://en.wiktionary.org/ （`enwikt`）

## Unicode Unihan

汉字的繁简、异体关系和部分读音，按 Unicode License v3 使用：https://www.unicode.org/license.txt

## 其他

- `tools/han.tsv`、`tools/simplify.mjs` 复制自 ChiDict；汉字的拼音取自 ChiDict。
- `js/forms.js` 复制自 EnDict。
