---
name: ketangpai-course-fetch
description: 课堂派（ketangpai）课程资料批量下载、文件校验、打包归档，以及测验题面导出、批量作答（保存后回读校验）、交卷与多账号切换。Use when the user provides a ketangpai course or testpaper link, or asks to download course materials, crawl a course, package course files, export test questions, answer or submit an online test, or switch accounts on the platform.
---

# 课堂派课程资料与测验工具

前端站点与接口域名因学校部署而异，默认值取自示例部署，可用 `KT_WEB_BASE` / `KT_API_BASE` 覆盖。
脚本入口：仓库根 `ktp.mjs`；接口与字段细节见 `docs/api-reference.md`。

下面所有结论均来自对接口行为的验证，复现方式写在对应段落；平台改版后先跑 `node scan-all.mjs` 比对结构。

## 一、鉴权

token 来源优先级：

1. 环境变量 `KT_TOKEN`
2. `kt-token.txt`（一行 token）
3. `kt-users/current.json`

获取方式：

```js
// 浏览器登录后，控制台执行
JSON.parse(localStorage.getItem('userInfo')).token
```

或由脚本从已登录浏览器读取（需 Chrome 以 `--remote-debugging-port=9333` 启动，建议使用独立 `--user-data-dir`）：

```bash
node ktp.mjs who
```

失效判据：任意读接口返回 `code != 10000`，或 `data` 为空。

## 二、命令

```bash
# 课程资料
node ktp.mjs courses                             # 列出课程（多个来源合并去重）
node ktp.mjs list  <courseid> [ct...]            # 列出栏目条目与附件
node ktp.mjs pull  <courseid> <outDir> [ct...]   # 下载附件 + 导出公告正文
node ktp.mjs zip   <dir>                         # 打包 zip（UTF-8 文件名）

# 账号
node ktp.mjs users                               # 已存档账号
node ktp.mjs use   <学号|用户名>                  # 切换当前账号
node ktp.mjs logout                              # 清除登录态并回到登录页

# 测验
node ktp.mjs tests  <courseid>                   # 列出测验并分类
node ktp.mjs fetch  <testpaperid> [out]          # 导出题面
node ktp.mjs answer <testpaperid> <answers.json> # 批量保存（含回读校验）
node ktp.mjs verify <testpaperid> [answers.json] # 逐题反查
node ktp.mjs handup <testpaperid> --yes          # 交卷
```

公共选项：`--courseid=<id>`、`--list=<题面.json>`、`--port=<port>`。

## 三、contenttype 取值

| ct | 栏目 | 说明 |
|---|---|---|
| 1 | 互动课件 | 含 `task`（allowdown / pages / interactState） |
| 2 | 资料 | 文档、视频、压缩包主要在此栏目 |
| 3 | 互动答题 | 问卷类，通常无附件 |
| 4 | 作业 | 条目多无附件，正文需走详情接口 |
| 6 | 测试 | 试卷 |
| 7 | 公告 | 正文在 `content` 字段 |
| 8 | 外链 | `attachment` 为对象而非数组 |
| 0 / 5 / 9–12 | 空 | — |

同一门课的资料可能分布在 ct=1 或 ct=2，读取时应全量扫描，不能只查单一栏目。

## 四、接口

| 目的 | 接口 |
|---|---|
| 课程列表 | `GET /TestpaperApi/importlist?courserole=0`（另有 `/CourseApi/semesterCourseList`、`/LetterApi/getCourseList`，可合并去重） |
| 栏目内容 | `POST /FutureV2/CourseMeans/getCourseContent`，body：`{courseid, contenttype, dirid:0, lessonlink:[], sort:[], page:1, limit:200, desc:3, courserole:0, vtr_type:"", reqtimestamp}` |
| 目录树 | `GET /NewCourseApi/getHaveDirectory?courseid=&courserole=0` |
| 测验题目 | `POST /TestpaperApi/doSubjectList`，body：`{testpaperid, courseid, testCode, reqtimestamp}` |
| 试卷设置 | `GET /TestpaperApi/getTestpaper?testpaperid=` |
| 保存答案 | `POST /TestpaperApi/saveAnswer`，body：`{testpaperid, courseid, subjectid, answer, reqtimestamp}` |
| 交卷 | `POST /TestpaperApi/handup`，body：`{testpaperid, courseid, reqtimestamp}` |
| 交卷状态 | `GET /TestpaperApi/getHandupState?testpaperid=&courserole=0` |
| 作业正文 | `GET /HomeworkApi/getHandupHomework?homeworkid=&courseid=&courserole=0` → `data.homework.description` |
| 附件下载 | `attachment[].url`（含 `sign`、`expires` 的签名地址） |

## 五、字段形态

部分字段返回值形态不固定，读取前需归一化（实现见 `lib/api.mjs` 的 `normAtt()` / `normDir()`）：

| 字段 | 可能形态 |
|---|---|
| `attachment` | `null` / 数组 / 单个对象（外链栏目） |
| `dirid` | 字符串 / 数组 / 对象 |
| `task` | `null` / 对象（仅互动课件） |

直接对 `attachment` 做 `for...of` 时若为对象会抛 `object is not iterable`。

## 六、下载与校验

1. 附件地址为签名直链，需即时下载；过期后重新调用栏目接口获取。
2. `allowdown=0`（教师关闭下载入口）不影响直链下载。
3. 按扩展名核对文件头后再视为成功：pdf=`%PDF-`、docx/pptx/ppsx/xlsx/xlsm=`504b0304`、doc/ppt/xls=`d0cf11e0`、mp4=偏移 4 起 `ftyp`、mp3=`ID3` 或 `0xFF`、swf=`0x46/0x43/0x5A`、jpg=`ffd8`、exe=`MZ`；并比对 `orgin_size`。错误页会以 HTTP 200 返回。
4. 打包使用 .NET `ZipFile.CreateFromDirectory(..., new UTF8Encoding($false))`，以保证中文文件名解压不乱码。
5. 含大量视频的课程，先 `list` 确认体量再决定下载范围。

## 七、测验流程

### 7.1 三条约束

1. **保存答案必须携带 `reqtimestamp`（毫秒）**。缺失时接口返回 `status:1 code:10000 data:[]`，但答案不落库。
2. **以业务回读判定成功**：保存后重新拉取 `doSubjectList`，检查对应 `subjectid` 的 `myanswer`。批量保存后应输出「已答 n/总数」。
3. **答案以 `subjectid` 绑定**。`isrand=1` 时多次拉取的 `lists` 顺序可能不同；`Q<序号>` 仅在同一次题面导出内有效，跨会话需配合 `--list=<题面.json>`，或直接使用 `subjectid` 作键。

### 7.2 先分类再作答

```bash
node ktp.mjs tests <courseid>
```

判定规则：

| 条件 | 分类 |
|---|---|
| `handupState=0` 且 `over=0` 且 `endtime` 未到 | 可作答 |
| `handupState=1`/`2` | 已交卷（`rehandup` 为空表示未开放重做） |
| `over=1` 或 `endtime` 已过 | 已结束 |

### 7.3 答案文件

```json
{ "courseid": "<COURSE_ID>", "answers": { "Q1": "<OPTION_ID>", "<SUBJECT_ID>": "<OPTION_ID>" } }
```

- 单选：选项 `id` 字符串
- 多选：多个 `id` 以 `|` 连接
- 填空 / 简答 / 文件题：HTML 片段，如 `<p>答案</p>`，多段用多个 `<p>`

### 7.4 保存、校验、交卷

```bash
node ktp.mjs answer <tp> answers.json --courseid=<cid>   # 逐题间隔 120ms，失败重试 3 次，末尾回读
node ktp.mjs verify <tp> answers.json --courseid=<cid> --list=<题面.json>
node ktp.mjs handup <tp> --courseid=<cid> --yes
```

- 交卷不可逆，未显式传 `--yes` 时不执行。
- 交卷结果可通过 `getHandupState.handupstate`（0 → 1/2）与 `doSubmitStatus.dosubmit_status`（→ 3/4）确认。
- 学生身份通常无法查询成绩（`getScoreStat` 返回 `30202`）；当 `viewanswer=0` 时交卷后也不展示答案。

## 八、答案溯源

若要求答案具备可核对来源，按以下顺序处理：

1. `pull` 下载课件；
2. `bin/pdf2txt.py` 将课件转为文本（PDF 使用 PyMuPDF，PPT 使用 python-pptx；文字密度明显偏低通常表示扫描件，需另行处理）；
3. 以题干关键词检索课件原文，记录页码与原文要点；
4. 编写答案文件，同时生成逐题依据清单（题号 → 答案 → 出处）；
5. `answer` 保存后用 `verify` 反查。

课件未覆盖的题目，应在依据清单中注明所依据的教材或权威资料。

## 九、页面自动化

### 9.1 登录态

- Chrome 运行时会锁定 cookie 数据库文件，直接复制浏览器配置目录无法取得 cookie；缺失 cookie 时页面会跳转登录页。
- 可行做法：以独立 `--user-data-dir` 启动 Chrome，通过 CDP `Network.setCookie` 将 `token` 写入站点域名（含接口域名与父域），再刷新页面。
- 清除登录态（切换账号）：`node ktp.mjs logout`，即清空 cookie、`localStorage`、`sessionStorage` 后回到登录页。

### 9.2 点击与输入

- 部分前端框架的按钮不响应元素级 `click()`，应通过 CDP `Input.dispatchMouseEvent` 派发真实坐标点击；坐标取 `getBoundingClientRect()` 中心。
- 中文文本输入使用 `Input.insertText`。
- 按钮定位可用 XPath：`document.evaluate("//*[contains(text(),'关键字')]", document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null)`。

### 9.3 抓取实际请求

接口返回"成功但无效果"时，先 `Network.enable`，在页面上操作一次，再读取 `requestWillBeSent` 的 `postData` 与自建请求逐字段比对。`reqtimestamp` 一类隐藏字段即由此定位。

### 9.4 无 CDP 时的 UI 自动化

1. 真实坐标使用 `GetClickablePoint()`；`BoundingRectangle` 在高 DPI 缩放下存在偏移。
2. 不在新控制台运行脚本（会抢焦点导致按键丢失），改用当前进程内 `iex ([IO.File]::ReadAllText($path))`。
3. `SendInput` 结构体按 x64 定义：`Size=40`，`type` 在偏移 0，联合体在偏移 8。
4. 中文输入使用 `KEYEVENTF_UNICODE`（flags=0x0004、wVk=0、wScan=char），换行发送 VK 0x0D。

## 十、多账号

- `kt-users/<学号>.json` 保存 `{username, stno, uid, token, savedAt}`；`kt-users/current.json` 指向当前账号；`kt-token.txt` 兼容旧调用。
- 切换：`node ktp.mjs use <学号|用户名>`。
- `kt-token.txt` 与 `kt-users/` 等同账号权限，需加入 `.gitignore`。

## 十一、能力边界

**已覆盖**：课程 / 栏目 / 附件 / 公告读取与下载、文件头校验、打包；测验题面导出、全题型答案保存、回读校验、交卷；作业列表与正文读取；多账号凭据存档；CDP 身份读取与退出登录。

**未覆盖**：

- 作业提交：`HomeworkApi/submitHomework` + `UploadApi/uploadV2`
- 学习进度上报：`CoursewareLearnApi/startLearnStatusV2`、`watchTimeLogV2`
- 成绩查询：`ReviewTestpaperApi/lists`、`TestpaperApi/getScoreStat`（学生身份无权限）
- 互动答题（ct=3）、话题讨论（`topicDiscussApi/*`）
- 签到（`ReviewTestpaperApi/createAttence`）、资源库、知识图谱、AI 审阅

详见 `docs/capability-matrix.md`。

## 十二、结构自检

```bash
node scan-all.mjs     # 全课程全栏目扫描 → scan-result.json
```

比对产出与第三节的栏目分布、第五节的字段形态，可快速发现新增栏目或结构变化。

## 十三、已知课程规模参考

| 课程类型 | 典型附件数 | 典型体积 | 主要栏目 |
|---|---|---|---|
| 工科专业课（课件型） | 15–30 | 40–130 MB | ct=2 |
| 含视频课程 | 4–20 | 100–220 MB | ct=1 或 ct=2 |
| 资料稀少的课程 | 1–2 | < 1 MB | ct=2 |
