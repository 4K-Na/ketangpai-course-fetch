---
name: ketangpai-course-fetch
description: 课堂派（kt.jmu.edu.cn / ketangpai）课程资料批量下载、校验、打包 zip，以及试卷作业全链路（取题、批量作答并回读校验、交卷）与多账号切换。Use when the user gives a kt.jmu.edu.cn course or testpaper link, or asks to download course materials, crawl a course, package files, extract exam questions, answer/submit an online test, or switch accounts on the platform.
---

# 课堂派课程资料与试卷工具（v3，2026-12 全量实测）

站点 `https://kt.jmu.edu.cn`，API 域 `https://ktopenapi.jmu.edu.cn`。token 放 query 或 header 均可。
脚本：仓库根 `ktp.mjs`；本 skill 目录内的路径以仓库为基。

> **结论标注约定**：本文每条结论都带实测时间，可复现的命令写在句后。平台改版后先跑 `node scan-all.mjs` 与本文数据对比，再动代码。

## 一、准备 token（三个来源，按优先级）

1. 环境变量 `KT_TOKEN`
2. `kt-token.txt`（一行 token）
3. `kt-users/current.json`

**推荐用 CDP 自动抓，不要手抄**（手抄 64 位 hex 极易错）：

```bash
chrome --remote-debugging-port=9333 --user-data-dir=<独立目录>   # 独立目录，不打断日常浏览器
node ktp.mjs who        # 读 localStorage.userInfo → 存档 kt-users/<学号>.json 并设为当前
```

判断 token 失效：任意读接口返回 `code != 10000`，或 `data` 为空。

## 二、命令总览

```bash
node ktp.mjs courses                              # 列全部课程（三门课源合并去重）
node ktp.mjs list  <courseid> [ct...]             # 列栏目（默认扫 1,2,3,4,6,7,8）
node ktp.mjs pull  <courseid> <outDir> [ct...]    # 下载全部附件 + 公告正文
node ktp.mjs zip   <dir>                          # 打包 UTF-8 zip

node ktp.mjs users                                # 已存档账号
node ktp.mjs use   <学号|姓名>                     # 切换当前账号
node ktp.mjs logout                               # 清登录态回登录页

node ktp.mjs tests  <courseid>                    # 列测试并分类：可作答/已交卷/已结束
node ktp.mjs fetch  <testpaperid> [out]           # 取题面 → .json + .md
node ktp.mjs answer <testpaperid> <answers.json>  # 批量保存（内置回读校验）
node ktp.mjs verify <testpaperid> [answers.json]  # 逐题反查
node ktp.mjs handup <testpaperid> --yes           # 交卷（不可逆）
```

试卷类命令建议都带 `--courseid=<courseid>`。

## 三、contenttype 实测含义（76 课 × 13 栏目全扫，754 条目）

| ct | 栏目 | 条目 | 说明 |
|---|---|---|---|
| 1 | 互动课件 | 52 | 带 `task`（allowdown / pages / interactState） |
| 2 | 资料 | 353 | 主力栏目：文档、视频、压缩包都在这里 |
| 3 | 互动答题 | 14 | 问卷类，无附件 |
| 4 | 作业 | 205 | 均无附件，正文要走 detail 接口 |
| 6 | 测试 | 115 | 试卷 |
| 7 | 公告 | 71 | 正文在 `content` 字段 |
| 8 | 外链 | 4 | `attachment` 是**对象**，不是数组 |
| 0/5/9–12 | 空 | 0 | — |

**同一门课的资料可能在 ct=1 也可能在 ct=2**（船舶辅机在 2；机械设计在 1）。一律全扫，别只查一个就断言"没有资料"。

## 四、核心接口

| 目的 | 接口 |
|---|---|
| 课程列表 | `GET /TestpaperApi/importlist?courserole=0`（另有 `/CourseApi/semesterCourseList`、`/LetterApi/getCourseList`，三源合并去重） |
| 栏目内容 | `POST /FutureV2/CourseMeans/getCourseContent`　body：`{courseid, contenttype, dirid:0, lessonlink:[], sort:[], page:1, limit:200, desc:3, courserole:0, vtr_type:"", reqtimestamp}` |
| 目录树 | `GET /NewCourseApi/getHaveDirectory?courseid=&courserole=0` |
| 试卷题目 | `POST /TestpaperApi/doSubjectList`　body：`{testpaperid, courseid, testCode, reqtimestamp}` |
| 试卷设置 | `GET /TestpaperApi/getTestpaper?testpaperid=` |
| 保存答案 | `POST /TestpaperApi/saveAnswer`　body：`{testpaperid, courseid, subjectid, answer, reqtimestamp}` |
| 交卷 | `POST /TestpaperApi/handup`　body：`{testpaperid, courseid, reqtimestamp}` |
| 交卷状态 | `GET /TestpaperApi/getHandupState?testpaperid=&courserole=0` |
| 作业正文 | `GET /HomeworkApi/getHandupHomework?homeworkid=&courseid=&courserole=0` → `data.homework.description` |
| 文件下载 | `attachment[].url`，带 `sign/expires` 签名直链 |

## 五、字段形态不固定（写代码前必须归一化）

| 字段 | null | array | object |
|---|---|---|---|
| `attachment` | 405 | 405 | **4**（外链栏） |
| `dirid` | — | 357 | **71**（string 386） |
| `task` | 762 | — | 52（仅互动课件） |

`for (const a of (x.attachment || []))` 遇 object 直接抛 `object is not iterable`。归一化见 `lib/api.mjs` 的 `normAtt()` / `normDir()`。

## 六、下载与校验

1. 签名直链**现取现下**，过期失效，不要缓存复用。
2. `allowdown=0`（教师关掉下载按钮）**不影响**直链取文件。
3. 按扩展名分派魔数：pdf=`%PDF-`、docx/pptx/ppsx/xlsx/xlsm=`504b0304`、doc/ppt/xls=`d0cf11e0`、**mp4=偏移 4 起 `ftyp`**、mp3=`ID3` 或 `0xFF`、swf=`0x46/0x43/0x5A`、jpg=`ffd8`、exe=`MZ`；再比对 `orgin_size`。HTML 错误页会伪装成"下载成功"。
4. 打包用 .NET `ZipFile.CreateFromDirectory(..., new UTF8Encoding($false))`，否则中文名解压乱码。
5. 大视频课程先 `list` 看体量再决定是否全下。

## 七、试卷全链路（v3 新增，2026-12 实测 15 份卷子 / 295 题）

### 7.1 三个硬规则

1. **`saveAnswer` 必须带 `reqtimestamp`（毫秒）**。缺了这个字段，服务器照返 `status:1 code:10000 data:[]`，答案被**静默丢弃**。v2 曾因此误判"填空题不支持 API"。
2. **`code:10000` 不代表生效**。唯一判据是紧接着回读 `doSubjectList` 中该 `subjectid` 的 `myanswer`。批量提交后必须打印"已答 n/总数"。
3. **答案按 `subjectid` 绑定**。`isrand=1` 时同一份卷子每次 `doSubjectList` 返回的 `lists` 顺序都可能变，禁止用下标表达答案；`Q<序号>` 只适合单次会话内使用（`answer` 命令会当场把序号映射成 subjectid）。

### 7.2 先分类，再作答

```bash
node ktp.mjs tests <courseid>      # 三态分类
```

- `handupState=0 && over=0 && endtime>now` → 可作答
- `handupState=1/2` → 已交卷（`rehandup=null` 说明教师没开重做，写库会被拒）
- `over=1` 或 `endtime` 已过 → 已结束

实测教训：15 份测试里只有 5 份可答，另 10 份已交卷且已截止——先分类能省掉大半无用功。

### 7.3 answer 文件格式

见 `examples/answers.sample.json`：

```json
{ "courseid": "<cid>", "answers": { "Q7": "343910952", "<subjectid>": "343908891" } }
```

- 单选：选项 `id` 字符串
- 多选：`id1|id2`
- 填空/简答/文件题：HTML 片段，如 `<p>答案</p>`，多段用多个 `<p>`

### 7.4 保存 → 校验 → 交卷

```bash
node ktp.mjs answer <tp> answers.json --courseid=<cid>   # 逐题 120ms 间隔，失败重试 3 次，末尾回读
node ktp.mjs verify <tp> answers.json --courseid=<cid>   # 逐题打印「题干 → 已选文本」，标出空答与不一致
node ktp.mjs handup <tp> --courseid=<cid> --yes          # 交卷；成功标志 handupState 0→1/2
```

- 交卷不可逆，**默认要求 `--yes`**；用户没说交卷就停在保存态。
- 交卷后 `doSubmitStatus.dosubmit_status` 变 3/4，`getHandupState.handupstate` 由 `0` 变 `1`/`2`。
- 学生身份查不到分数：`getScoreStat` 返回 `30202 没有权限`；`viewanswer=0` 时交卷后也看不到答案。

## 八、作答必须有出处（用户硬要求）

1. 先 `pull` 下课件，再用 `bin/pdf2txt.py` 转文本（PDF 走 PyMuPDF，PPT 走 python-pptx；PPT 导出的 PDF 文字层通常完整，密度 <40 字符/页 说明是扫描件，需要另想办法）。
2. 按题干关键词 grep 定位原文，取课件页码与新结论。
3. 写 `answers.json`，同时产出《_答题依据.md》：题号 → 答案 → 课件页码 → 原文要点。
4. 课件未覆盖的题，注明依据来源（教材/权威资料），**不得凭空作答**。

## 九、页面操作（CDP 优先，UIA 兜底）

### 9.1 登录态怎么拿到（踩过的坑）

- Chrome 锁死 `Network/Cookies`，`copy` / `FileStream` 复制全部失败 → 无法靠复制 profile 带登录态。
- 正确做法：独立 `--user-data-dir` 起 Chrome（`--remote-debugging-port=9333`），用 CDP `Network.setCookie` 把 `token` 写到 `kt.jmu.edu.cn`、`ktopenapi.jmu.edu.cn`、`.jmu.edu.cn` 三处，再刷新页面即可正常进入。
- 退出登录（换账号）：`node ktp.mjs logout` —— `Network.clearBrowserCookies` + 清 localStorage/sessionStorage + 回 `#/login`。

### 9.2 点击与输入

- **`element.click()` 对 Vue 绑定的按钮无效**，必须 `Input.dispatchMouseEvent` 打真实坐标；坐标取 `getBoundingClientRect()` 中心点即可（不需要 `GetClickablePoint()`）。
- 中文输入用 `Input.insertText`；`SendKeys` 只支持 ASCII。
- 典型流程：`classDetail` 页点「继续答题」→ 跳到 `#/class_testPreview`，此页才是答题界面。
- 找不到按钮时用 XPath 按文字定位：`document.evaluate("//*[contains(text(),'继续答题')]", ...)`。

### 9.3 抓真实报文（通用排障法）

接口"成功但无效"时，先 `Network.enable`，在页面上手点一次，用 `apiCalls()` 打印 `requestWillBeSent` 的 `postData`，与自己的 body 逐字段对比。`reqtimestamp` 就是这样发现的。

### 9.4 无 CDP 时的 UIA 兜底（老办法，仍可用）

1. 真实坐标只能用 `GetClickablePoint()`；`BoundingRectangle` 在 DPI 虚拟化下会偏。
2. 绝不用 `pwsh -File xxx.ps1`（新控制台抢焦点，键盘事件全打空），改 `iex ([IO.File]::ReadAllText($path))`。
3. `SendInput` 结构体 x64 偏移：`Size=40`，`type` 在 0、union 在 **8**。
4. 中文用 `KEYEVENTF_UNICODE`（flags=0x0004、wVk=0、wScan=char），换行 VK 0x0D。
5. `cua-driver` 需提权（否则 `0x80070005`），`type` 要 `--permission-mode unrestricted`，旧 daemon 要 `taskkill /F`。

## 十、多账号

- `kt-users/<学号>.json` 存 `{username, stno, uid, token, savedAt}`；`kt-users/current.json` 是当前指针；`kt-token.txt` 保持兼容。
- 切账号：`node ktp.mjs use 202421036006`；交卷/查分时直接切回某人的存档 token，不用重新登录。
- `kt-users/` 与 `kt-token.txt` 等同账号权限，**必须 gitignore**。

## 十一、能力边界（2026-12）

**已覆盖**：课程/栏目/附件/公告读取与下载、魔数校验、打包；试卷取题、全题型作答（单选/多选/填空/简答/文件题）、回读校验、交卷；作业列表与正文；多账号；CDP 身份获取与退出登录。

**未覆盖**：
- P0 作业提交：`HomeworkApi/submitHomework` + `UploadApi/uploadV2`
- P0 学习进度上报：`CoursewareLearnApi/startLearnStatusV2`、`watchTimeLogV2`
- P1 成绩查询：`ReviewTestpaperApi/lists`、`TestpaperApi/getScoreStat`（学生身份 30202 无权限）
- P1 互动答题（ct=3）、话题讨论（`topicDiscussApi/*`）
- P2 签到（`ReviewTestpaperApi/createAttence`）、资源库/备课区、知识图谱、AI 审阅

## 十二、平台改版自检

```bash
node scan-all.mjs     # 全课程全栏目扫描 → scan-result.json
```

对比产出与第三节的分布（条目数、字段形态、扩展名），10 分钟内可发现新增栏目或结构变化。

## 十三、实测记录

| 日期 | 事项 | 结果 |
|---|---|---|
| 2026-12 | 76 课 × 13 栏目全扫 | 754 条目，见第三节 |
| 2026-12 | 计算机网络体系结构2（57 题） | 32 客观 + 25 主观全部保存并交卷，`dosubmit_status=3` |
| 2026-12 | 船舶辅机 15 份测试 / 295 题 | 5 份可作答（90 题）全部保存并交卷；10 份已交卷归档题面 |
| 2026-12 | 多账号切换（3 个账号） | cookie 注入 + `who`/`use` 流程验证通过 |

## 十四、已验证课程

| 课程 | 文件数 | 体积 | 栏目 |
|---|---|---|---|
| 船舶辅机 | 17 | 86 MB | ct=2 |
| 大学生生涯发展与就业指导（2） | 4 | 204 MB | ct=1 |
| 机械设计 | 18 | 38 MB | ct=1 |
| 船机制造工艺 | 25 | 125 MB | ct=2 |
| 船舶电气设备 | 1 | 56 KB | ct=2 |
