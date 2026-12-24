# 한국어 사전 KoDict

- **主数据是 `dict/`**（每行一个词条），订正直接改这里，然后运行 `node tools/publish.mjs` 生成 `data/`。不要手改 `data/`，也不要用 `tools/import/` 重新生成来做订正。各文件的格式写在 `publish.mjs` 开头。
- 人工订正的释义 `src` 写 `manual`；删掉词条后把 `id` 写进 `dict/removed.txt`，免得再导入时加回来。字段说明见 README。
- 导入新来源时只向 `dict/` 补缺少的词条或缺少的语种字段，不得覆盖已有内容。
- 原始数据和中间文件放在 `../KoDict-raw/`，不要放进本文件夹：rsync 不看 `.gitignore`，这里的一切都会发布到网站。
- 复用 `../EnDict` 和 `../ChiDict` 的数据与脚本，不重复下载。
- 不收 KRDict 的发音音频：国立国语院不允许再分发。
- 保留署名和许可说明（`LICENSE-DATA.md`、`about.html`）。
- 直接推送到 main，不开 pull request。
- 网页界面以韩语为主，其次中文，再次英文。跨词典链接用 `/#词`。
