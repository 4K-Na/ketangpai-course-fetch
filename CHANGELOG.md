# CHANGELOG

## 3.1.2

### 修复

- **多空填空题答案必须"每空占一行"**：页面输入框原文提示「若为多空填空题，则输入时每空答案需占一行」。把多个空写成 `A；B；C` 挤在一个 `<p>` 里会被判 0 分；改为多个 `<p>空</p>`（或 `<br>` 分隔）才按空对位。已同步 SKILL 7.3、README、`docs/api-reference.md`。
- 实测佐证：整卷填空 18 题、每空 1 分，用分号串行的版本只有 3 题得分；改成逐空占行后重新校对成功。
- 已交卷的卷子无法再改：`saveAnswer` 对 `handupState≠0` 的试卷返回 false，页面也不允许修改；格式问题必须在交卷前校验。

## 3.1.1

### 修复（对照评审意见逐条）

- **zip 不再绑定 PowerShell**：`zip` 子命令改为内置 ZIP 写入器 `lib/zip.mjs`（zlib + 手写 ZIP 结构，UTF-8 文件名标志 0x0800），Windows / Linux / macOS 走同一套代码，无外部进程依赖。
- **`--gap` 真正生效**：`ktp.mjs answer` 默认题间改为 1200 ms，并新增 `--gap=<毫秒>` 参数（3.1.0 文档写了 1.2–2.5 s，但代码写死 120 ms 且未解析该参数）。SKILL 里引用的不存在的 `slow-answer.mjs` 已删掉，改为文档化参数。
- **无 token 也能看帮助**：`ktp.mjs` 改为延迟取 token（Proxy），`node ktp.mjs`（空参）与 `zip` 不再因缺 token 抛错；`token` 子命令改为现取。
- **CDP 补 `insertText(text)`**：`lib/cdp.mjs` 导出面补齐文档要求的文本输入封装。
- **scan-all.mjs 补 `import fs`**：不再依赖"Node 22 全局 fs"这一隐性行为。
- **文档一致性**：SKILL 接口表补 `doSubmitStatus`、`testpaperdetails`；`zip` 说明改为内置写入器；CHANGELOG 3.0.0 的 120 ms 标注为当时默认（现已是 1200 ms）。

### 新增

- 自动化测试：`node --test test/zip.test.mjs test/cli.test.mjs`（zip 读写与 UTF-8 名校验、无 token 显示帮助、无凭据 `zip` 子命令）。

## 3.1.0

### 新增（SKILL.md 7.5–7.7、README、api-reference）

- **判分与复盘**：交卷后 `doSubjectList` 每题带 `myscore` / `myscoreShow`，求和即卷面得分、可列出错题；`getScoreStat`、`ReviewTestpaperApi/lists` 学生身份仍无权限。注明 `options[].status` 不暴露标准答案、`viewanswer` 为时间戳。
- **跨账号复用答案**：同一 `testpaperid` 的题库跨账号共享（`subjectid` 不变、题序随机）；复用前必须剔除 `myscore < score` 的已判错题，否则会重犯同样的错。
- **混合题型答案格式**：判断题也用选项 id（"对/错"的 id），不是文字；填空整题一个 HTML 片段、多空用 `；` 分隔；简答多段用多个 `<p>`；补了 type→写法对照表。
- **提交节奏**：文档写批量题间 1.2–2.5 s、卷间 2 s（代码默认值在 3.1.1 才改为 1200 ms，见上）。
- **平台异常**：题干与选项错配的题照答并指出；课件原文与平台判分冲突时记录冲突、优先查原题标准答案、不凭猜测改选项；题干可能混入 Word 样式垃圾字符串需清洗。
- **按账号重扫**：同一门课不同账号可作答集合不同，切账号后必须重新 `tests`。
- **CDP 细节**：`logout` 清完后需 `Page.reload`；`who` 需在站点域名下拉取；答题页路径 `#/class_testPreview`。

### 修订

- 「能力边界」：成绩从"未覆盖"改为"逐题得分可读（`myscore`）"；未覆盖项改为成绩汇总接口与标准答案回看。
- `docs/capability-matrix.md`：测验作答补"判断"，新增"测验得分"行。
- `docs/api-reference.md`：题目字段补 `myscore` / `myscoreShow`；答案格式表按题型细化。

## 3.0.0

### 修复

- 答案保存失败原因修正：`saveAnswer` 需要当前时间戳字段 `reqtimestamp`，缺失时接口返回 `code:10000` 但数据不落库。此前将现象归因为"填空题不支持接口"，结论不成立。
- 答案定位方式修正：试卷开启题序随机（`isrand=1`）时，`lists` 顺序在多次请求间不保证一致，答案改为以 `subjectid` 为标识；`Q<序号>` 键仅在指定题面文件（`--list`）时解析。
- 写入结果判据修正：统一以业务字段回读（`doSubjectList.myanswer`）判定成功，不再以 `code:10000` 作为成功依据。

### 新增

- `tests`：扫描测验栏目并按可作答 / 已交卷 / 已结束分类。
- `fetch`：导出题面为 `.json` 与 `.md`（含每题选项 id）。
- `answer`：批量保存答案，题间 120 ms（3.1.1 起默认 1200 ms，可用 `--gap`），失败重试 3 次，结束后回读并报告空题号；未答满时退出码为 2。
- `verify`：逐题输出「题干 → 已选选项文本」，标出空答及与答案文件不一致的题目。
- `handup`：交卷，需显式 `--yes`，并回读 `handupState` 确认。
- `who` / `users` / `use` / `logout`：多账号凭据存档、账号切换、浏览器登录态读取与清除。
- `lib/cdp.mjs`：无第三方依赖的 CDP 客户端，提供真实坐标点击、文本输入、请求抓取、登录态清理。
- `bin/pdf2txt.py`：课件转文本（PDF / PPTX），用于答案溯源。
- 基础地址配置：`KT_WEB_BASE` / `KT_API_BASE` 支持不同学校部署。

### 结构

- 拆分模块：`ktp.mjs`（命令行）、`lib/api.mjs`（接口与字段归一化）、`lib/users.mjs`、`lib/cdp.mjs`。
- 文档整理至 `docs/`，新增 `VERSION`、`CHANGELOG.md`、`examples/answers.sample.json`。
- `.gitignore` 覆盖凭据、账号存档、运行产物与生成文档。

## 2.0.0

- 字段形态归一化：`attachment` 可能为对象、`dirid` 可能为数组或对象。
- 默认扫描范围扩展至 ct=1,2,3,4,6,7,8。
- 公告正文导出为文本文件。
- 文件校验按扩展名分派文件头规则。

## 1.0.0

- 首版：课程列表、栏目列表、附件下载、zip 打包。
