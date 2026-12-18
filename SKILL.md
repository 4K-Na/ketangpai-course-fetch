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
| 提交状态 | `GET /TestpaperApi/doSubmitStatus?testpaperid=&courserole=0` → `data.dosubmit_status`（2/3/4 已提交） |
| 试卷详情 | `GET /TestpaperApi/testpaperdetails?testpaperid=` → `data.testpaper.score`、`total_score` |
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
4. 打包用 `node ktp.mjs zip <dir>`：内置 ZIP 写入器（`lib/zip.mjs`，zlib + 手写 ZIP 结构，UTF-8 文件名标志位 0x0800），不依赖 PowerShell 或系统 `zip` 命令，Windows / Linux / macOS 通用。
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

**同一门课在不同账号下的可作答集合不同**（有的账号已交卷、有的还是空白），切换账号后必须重新 `tests` 扫描，不能沿用上一个账号的结果。

### 7.3 答案文件

```json
{ "courseid": "<COURSE_ID>", "answers": { "Q1": "<OPTION_ID>", "<SUBJECT_ID>": "<OPTION_ID>" } }
```

一张卷子可以同时含多种题型，`answer` 的形态按 `type` 分派：

| `type` | 题型 | `answer` 写法 |
|---|---|---|
| 1 | 判断 | 选项 `id` 字符串（"对"或"错"对应的那个 id），**不是**文字"对/错" |
| 2 | 单选 | 选项 `id` 字符串 |
| 3 | 多选 | 多个 `id` 以 `\|` 连接 |
| 4 | 简答 | HTML 片段，多个自然段用多个 `<p>` |
| 5 / 6 | 填空 | **每个空单独占一行**：多个 `<p>空</p>`（或 `<br>`）分隔；判分按行对位 |
| 7 | 文件题 | 同简答，写 HTML 片段 |

要点：

- 判断/单选的选项顺序可能被随机（`randoption`），只能按 `id` 提交，不能按"A/B/C/D"位置。
- **多空填空必须"每空一行"**（页面输入框提示原文：「若为多空填空题，则输入时每空答案需占一行」）。实测把三个空写成 `A；B；C` 挤在一个 `<p>` 里，判分 0 分；写成 `<p>A</p><p>B</p><p>C</p>` 才按空对位。填空题的每一空只有 1 分，格式错了整题丢分。
- 简答尽量分条、写清楚要点，便于人工或自动批阅；简答里用分号不影响（不限行）。

### 7.4 保存、校验、交卷

```bash
node ktp.mjs answer <tp> answers.json --courseid=<cid>   # 逐题保存，失败重试 3 次，末尾回读
node ktp.mjs verify <tp> answers.json --courseid=<cid> --list=<题面.json>
node ktp.mjs handup <tp> --courseid=<cid> --yes
```

**节奏**：`answer` 默认题间 1200 ms，可用 `--gap=<毫秒>` 调整（建议 1200–2500；小卷 <50 题可降到 200–300 ms，几百题的批量任务宁慢勿快）。卷与卷之间另留 2 s 左右。

- 交卷不可逆，未显式传 `--yes` 时不执行。
- 交卷结果可通过 `getHandupState.handupstate`（0 → 1/2）与 `doSubmitStatus.dosubmit_status`（→ 3/4）确认。
- `viewanswer` 是时间戳：未到期时即使已交卷也看不到正确答案。

### 7.5 判分与复盘

交卷后 **逐题得分可直接读**：`doSubjectList` 返回的每道题带 `myscore`（得分）与 `myscoreShow`，无需教师批阅接口。

```js
const s = await api.subjectList(tp, { courseid });
const got = s.lists.reduce((a, q) => a + Number(q.myscore || 0), 0);   // 本卷得分
const full = s.lists.reduce((a, q) => a + Number(q.score || 0), 0);    // 满分
const wrong = s.lists.filter(q => Number(q.myscore) < Number(q.score)); // 错题
```

- 汇总数可与 `testpaperdetails` 的 `score` / `total_score` 对上。
- `getScoreStat`、`ReviewTestpaperApi/lists` 学生身份返回 `30202`；不要用它们判断"没有成绩"。
- **正确答案未公开**：`options[].status` 全为 0，`viewanswer` 未到期；只能知道"哪题错、我选了什么"，不能知道标准答案。
- 错题清单建议固定输出为：`题干（截断）｜我选的选项文本｜myscore/score`，供用户复核。

### 7.6 跨账号复用答案

同一 `testpaperid` 的题库在各账号间共享：**`subjectid` 相同，题面顺序随机会变**。因此可以按 `subjectid` 把一份答案搬到另一个账号，但必须先做一次过滤：

1. 用原账号拉 `doSubjectList`，取出 `myscore < score` 的 qid 集合（已判错的题）；
2. 新账号拉题面，按 `subjectid` 求交集；
3. **跳过已判错的 qid**，其余直接复用；
4. 剩下的（判错题 + 未判分题）重新作答；
5. 提交后回读校对，确认 0 缺答、0 不一致。

直接把判错答案再交一遍，等于把同样的错题在新账号再错一次。已被判错但平台未公布标准答案时，不要凭猜测改选择题选项，应重新查课件/题库或标注"依据不足"交给用户决定。

### 7.7 平台上的两类常见异常

- **题干与选项错配**：个别题目的题干和选项分属不同题（例如题干问 A 概念，四个选项是 B 题的答案）。这种题按哪个选项都可能判错，做题时照常作答，并在交付里指出是哪一题、建议向教师反馈。
- **课件与平台标准答案不一致**：照课件原文作答仍可能判错。判错后优先查公开题库的**原题答案**，查不到就记录"平台答案与课件冲突"，不要反复改。
- 题干里可能混入 Word 样式垃圾字符串（`Normal 0 7.8 磅 ...`），匹配和显示前先清洗。

## 八、答案溯源

若要求答案具备可核对来源，按以下顺序处理：

1. `pull` 下载课件；
2. `bin/pdf2txt.py` 将课件转为文本（PDF 使用 PyMuPDF，PPT 使用 python-pptx；文字密度明显偏低通常表示扫描件，需另行处理）；
3. 以题干关键词检索课件原文，记录页码与原文要点；
4. 编写答案文件，同时生成逐题依据清单（题号 → 答案 → 出处）；
5. `answer` 保存后用 `verify` 反查。

课件未覆盖的题目，应在依据清单中注明所依据的教材或权威资料；有歧义时优先找同一题库里的**原题标准答案**（公开题库、教材习题册），把"课件原文"与"标准答案"两行依据都记下来。

若课件原文与平台判分结果冲突，在依据清单里如实标注（哪一题、课件怎么说、平台判错），不要为了迁就分数而改依据。

## 九、页面自动化

### 9.1 登录态

- Chrome 运行时会锁定 cookie 数据库文件，直接复制浏览器配置目录无法取得 cookie；缺失 cookie 时页面会跳转登录页。
- 可行做法：以独立 `--user-data-dir` 启动 Chrome，通过 CDP `Network.setCookie` 将 `token` 写入站点域名（含接口域名与父域），再刷新页面。
- 清除登录态（切换账号）：`node ktp.mjs logout`，即清空 cookie、`localStorage`、`sessionStorage` 后回到登录页；**清完后须再 `Page.reload` 一次**，否则页面可能仍停在旧状态。
- `who` 读的是站点域名下的 `localStorage`；当前标签不在该域名时，先导航到 `/#/main` 再读。
- 登录后从 `#/main` 进入测试答题页需要先点「继续答题」，答题页路径形如 `#/class_testPreview?testpaperid=...`。

### 9.2 点击与输入

- 部分前端框架的按钮不响应元素级 `click()`，应通过 CDP `Input.dispatchMouseEvent` 派发真实坐标点击；坐标取 `getBoundingClientRect()` 中心。
- 中文文本输入使用 `Input.insertText`；`lib/cdp.mjs` 已封装为 `insertText(text)`：

```js
import { connect } from './lib/cdp.mjs';
const cdp = await connect();          // 默认 9333
await cdp.clickAt(x, y);              // 先把焦点点到可编辑区域
await cdp.insertText('面向连接的虚电路服务');   // 中文直接输入
```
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

**已覆盖**：课程 / 栏目 / 附件 / 公告读取与下载、文件头校验、打包；测验题面导出、全题型答案保存（判断/单选/多选/填空/简答/文件题）、回读校验、交卷；**交卷后逐题得分与错题清单读取（`myscore`）**；多账号凭据存档与答案复用；CDP 身份读取与退出登录。

**未覆盖**：

- 作业提交：`HomeworkApi/submitHomework` + `UploadApi/uploadV2`
- 学习进度上报：`CoursewareLearnApi/startLearnStatusV2`、`watchTimeLogV2`
- 成绩汇总接口：`ReviewTestpaperApi/lists`、`TestpaperApi/getScoreStat`（学生身份无权限；成绩请用 7.5 的逐题 `myscore` 求和）
- 标准答案回看：`viewanswer` 未到期前 `options[].status` 不给正确选项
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
