# CHANGELOG

## 3.0.0 — 2026-12-14

以"计算机网络体系结构2（57 题）+ 船舶辅机 15 份测试（295 题）+ 3 个账号切换"三轮实战为基准重构。

### 修复（错误的旧结论）

- **`saveAnswer` 不是"只能页面填"**：真因是缺少 `reqtimestamp`（毫秒）字段，服务器会返回 `code:10000 data:[]` 但静默丢弃。补齐后单选/多选/填空/简答/文件题全部可 API 直写。
- **答案不能按序号映射**：`isrand=1` 时同一份卷子每次 `doSubjectList` 的顺序都可能变，改为按 `subjectid` 绑定。旧文档"按题干文本匹配"的说法不再作为首选方案。
- **`code:10000` 不等于生效**：新增硬规则——写操作一律回读 `doSubjectList.myanswer` 校验。

### 新增

- `tests <courseid>`：扫描测试栏目并三态分类（可作答 / 已交卷 / 已结束），避免对已截止的卷子白做。
- `fetch <testpaperid>`：题面落盘 `.json` + 可读 `.md`（含每题 option id）。
- `answer <testpaperid> <answers.json>`：批量保存，题间 120 ms，失败重试 3 次，结束回读并报告空题号；未答满时退出码 2。
- `verify <testpaperid> [answers.json]`：逐题反查"题干 → 已选选项文本"，标出空答与与答案文件不一致的题。
- `handup <testpaperid> --yes`：交卷，默认拒绝执行，需显式确认；回报 `handupState` 变化。
- `who` / `users` / `use` / `logout`：多账号模型（`kt-users/<学号>.json` + `current.json`），从浏览器读身份、切换账号、清登录态回登录页。
- `lib/cdp.mjs`：极简 CDP 客户端（读身份、真实坐标点击、`Input.insertText`、抓 `requestWillBeSent` 报文、退出登录）。
- `bin/pdf2txt.py`：课件转文本（PDF 走 PyMuPDF、PPTX 走 python-pptx），配合"答案必须有出处"的作答流程。

### 结构

- 代码拆分：`ktp.mjs`（CLI）+ `lib/api.mjs`（接口与归一化）+ `lib/users.mjs` + `lib/cdp.mjs`；文档移到 `docs/`。
- 新增 `VERSION`、`CHANGELOG.md`、`examples/answers.sample.json`。
- `.gitignore` 补 `kt-users/`、`fuji-*`、`preview-*`、生成文档等，确保 token 与作答产物不入库。

### 文档

- `SKILL.md` 重写为 14 节：token 三来源、命令总览、字段形态、试卷全链路三硬规则、作答出处规范、CDP 优先 + UIA 兜底、多账号、能力边界、实测记录（带日期）。
- `README.md` 增补命令表、五个必须知道的坑、目录约定、答案文件格式。

## 2.0.0 — 2026-12-04

- 附件/目录字段归一化（`attachment` 可能是对象）、默认扫描扩到 ct=1,2,3,4,6,7,8、公告正文导出、按类型魔数校验。

## 1.0.0

- 首版：课程列表、栏目列表、附件下载、zip 打包。
