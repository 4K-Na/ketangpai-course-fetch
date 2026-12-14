# CHANGELOG

## 3.0.0

### 修复

- 答案保存失败原因修正：`saveAnswer` 需要当前时间戳字段 `reqtimestamp`，缺失时接口返回 `code:10000` 但数据不落库。此前将现象归因为"填空题不支持接口"，结论不成立。
- 答案定位方式修正：试卷开启题序随机（`isrand=1`）时，`lists` 顺序在多次请求间不保证一致，答案改为以 `subjectid` 为标识；`Q<序号>` 键仅在指定题面文件（`--list`）时解析。
- 写入结果判据修正：统一以业务字段回读（`doSubjectList.myanswer`）判定成功，不再以 `code:10000` 作为成功依据。

### 新增

- `tests`：扫描测验栏目并按可作答 / 已交卷 / 已结束分类。
- `fetch`：导出题面为 `.json` 与 `.md`（含每题选项 id）。
- `answer`：批量保存答案，题间 120 ms，失败重试 3 次，结束后回读并报告空题号；未答满时退出码为 2。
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
