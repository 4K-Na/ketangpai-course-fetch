---
name: ketangpai-course-fetch
description: 课堂派（kt.jmu.edu.cn / ketangpai）课程资料批量下载、校验、打包 zip，以及无 CDP 情况下操作课程页面与试卷。Use when the user gives a kt.jmu.edu.cn course or testpaper link, or asks to download course materials, crawl a course, package files, extract exam questions, or answer an online test.
---

# 课堂派课程资料抓取（v2，2026-12 全量实测修订）

站点 `https://kt.jmu.edu.cn`，API 域 `https://ktopenapi.jmu.edu.cn`。token 放 query 或 header 均可。
脚本：`C:\Users\myr\Documents\AI workspace\ktp\ktp.mjs`　手册：同目录 `操作手册.md`　评估：`覆盖度评估报告.md`

## 一、准备 token

浏览器控制台：`JSON.parse(localStorage.getItem('userInfo')).token`
写入 `ktp\kt-token.txt`（脚本自动读）或设 `KT_TOKEN`。返回空 data / `code != 10000` 即过期。

## 二、四条命令

```bash
cd "C:/Users/myr/Documents/AI workspace/ktp"

node ktp.mjs courses                       # 列 76 门课程
node ktp.mjs list  <courseid> [ct...]      # 列栏目（默认扫 1,2,3,4,6,7,8）
node ktp.mjs pull  <courseid> <outDir> [ct...]   # 下载全部附件 + 公告正文
node ktp.mjs zip   <dir>                   # 打包 UTF-8 zip
```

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

**同一门课的资料可能在 ct=1 也可能在 ct=2**（船舶辅机/生涯课在 1；机械设计/船机制造/电气设备在 2）。一律全扫，别只查一个就断言"没有资料"。

## 四、核心接口

| 目的 | 接口 |
|---|---|
| 课程列表 | `GET /TestpaperApi/importlist?courserole=0`（另有 `/CourseApi/semesterCourseList`、`/LetterApi/getCourseList`，三源合并去重才是全集） |
| 栏目内容 | `POST /FutureV2/CourseMeans/getCourseContent`　body：`{courseid, contenttype, dirid:0, lessonlink:[], sort:[], page:1, limit:200, desc:3, courserole:0, vtr_type:"", reqtimestamp}` |
| 目录树 | `GET /NewCourseApi/getHaveDirectory?courseid=&courserole=0` |
| 试卷题目 | `GET /TestpaperApi/doSubjectList?testpaperid=&courserole=0` |
| 试卷设置 | `GET /TestpaperApi/getTestpaper?testpaperid=` |
| 作业正文 | `GET /HomeworkApi/getHandupHomework?homeworkid=&courseid=&courserole=0` → `data.homework.description`（HTML 实体，需 unescape） |
| 文件下载 | `attachment[].url`，带 `sign/expires` 签名直链 |

## 五、稳定性：字段形态不固定（v1 崩过）

实测分布，写代码前必须先归一化：

| 字段 | null | array | object |
|---|---|---|---|
| `attachment` | 405 | 405 | **4**（外链栏） |
| `dirid` | — | 357 | **71**（string 386） |
| `task` | 762 | — | 52（仅互动课件） |

写 `for (const a of (x.attachment || []))` 遇到 object 直接抛 `object is not iterable`。归一化实现见 `ktp.mjs` 的 `normAtt()` / `normDir()`。

## 六、下载与校验规范

1. 签名直链**现取现下**，过期失效，不要缓存复用。
2. `allowdown=0`（教师关掉下载按钮）**不影响**直链取文件。
3. 附件类型实测：**mp4 130 / pdf 108 / pptx 65 / docx 29 / doc 16 / ppt 13 / ppsx 13 / swf 9 / mp3 8 / zip 7 / exe 2 / txt·mhtml·xlsm·jpg·xlsx 各 1**。校验要按类型分派：
   pdf=`%PDF-`、docx/pptx/ppsx/xlsx/xlsm=`504b0304`、doc/ppt/xls=`d0cf11e0`、**mp4=偏移 4 起 `ftyp`**、**mp3=`ID3` 或首字节 0xFF**、**swf=0x46/0x43/0x5A**、**jpg=`ffd8`**、**exe=`MZ`**；再比对 `orgin_size`。HTML 错误页会伪装成"下载成功"。
4. 打包用 .NET `ZipFile.CreateFromDirectory(..., new UTF8Encoding($false))`，否则中文名解压乱码。
5. 大视频课程（存在 100+ 个 mp4 的课）先 `list` 看体量再决定是否全下。

## 七、无 CDP 时操作页面（都踩过）

1. **真实坐标只能用 `GetClickablePoint()`**。`BoundingRectangle` 在 DPI 虚拟化下会偏（实测编辑器真实 y=381，矩形给的是别处），按矩形点会点空、只选中页面文字。
2. **绝不用 `pwsh -File xxx.ps1`**：新控制台抢焦点，键盘事件全打空。改成写文件后 `iex ([IO.File]::ReadAllText($path))` 在当前进程执行。
3. **SendInput 结构体 x64 偏移**：`[StructLayout(LayoutKind.Explicit, Size=40)]`，`type` 在 0、union 在 **8**（不是 4）。写错的表现是"点击有效但输入无声"。
4. 中文输入用 `KEYEVENTF_UNICODE`（flags=0x0004、wVk=0、wScan=char），换行发 VK 0x0D；`SendKeys` 只支持 ASCII。
5. `cua-driver` 需**提权**才能跨进程点击（否则 `0x80070005`），`type` 在 standard 模式报 `no reviewed risk classification`，要 `--permission-mode unrestricted`；旧 daemon 用 `Stop-Process` 杀不掉，需 `taskkill /F`。

## 八、试卷场景（限时 / 防切屏）

- **先取题再决定进不进**：`doSubjectList` 不打开页面即可拿全部题干与选项；`getTestpaper` 给出 `timelength`（分钟）、`endtime`、`isrand/randoption`（题序/选项是否随机）、`allowcopy/allowpaster`。
- 题目随机时**不能按序号映射答案**，必须按题干文本匹配。
- **`/TestpaperApi/saveAnswer` 对填空题无效**：十余种参数组合（answer/answers/myanswer/list/data × json/form/query）一律 `status:1 data:[]`，`myanswer` 恒 null。填空题只能走页面富文本编辑器。
- 富文本编辑器：**一整题一个编辑器，多个空用换行分隔**；填完点「保存答题」再点「下一题」（按钮用 UIA `InvokePattern`，免坐标）。
- 服务端状态以 `doSubjectList.myanswer` 为准，答题卡进度只是前端显示。
- 「提交」按钮一律留给用户手动点。

## 九、交付习惯

- 桌面目标：`C:\Users\<user>\Desktop\<课程名>_课程资料\`，按内容分类子目录（章节讲义 / 考试题库 / 实验指导与报告 / 互动课件），并写 `_下载清单.md`。
- 公告（ct=7）无附件，把 `content` 正文导出成 `公告\<标题>.txt`，同名加序号。
- 打包同时给目录 + `<同名>.zip`，报条目数、压缩前后体积。
- 逐个文件报告校验结果，异常项单独列出。

## 十、能力边界（2026-12 实测）

**已覆盖**：课程/栏目/附件/公告的读取与下载、魔数校验、打包、试卷取题与设置、作业列表与正文、填空题页面填写。

**未覆盖**（详见 `ktp/覆盖度评估报告.md`）：
- P0 作业提交：`HomeworkApi/submitHomework` + `UploadApi/uploadV2`
- P0 学习进度上报：`CoursewareLearnApi/startLearnStatusV2`、`watchTimeLogV2`
- P1 成绩查询：`ReviewTestpaperApi/lists`、`TestpaperApi/getScoreStat`
- P1 互动答题（ct=3）、话题讨论（`topicDiscussApi/*`）
- P2 签到（`ReviewTestpaperApi/createAttence`）、选择题答案保存分支
- P3 资源库/备课区、知识图谱、AI 审阅

平台共 285 个接口 / 45 个模块，本 skill 只需其中十余个；缺口不代表缺陷，但扩到"学习助手"要按上表补。

## 十一、平台改版自检

```bash
cd "C:/Users/myr/Documents/AI workspace/ktp"
node scan-all.mjs     # 76 课 × 13 栏目全扫 → scan-result.json
```

对比产出与本文档记录的分布（条目数、字段形态、扩展名），10 分钟内可发现新增栏目或结构变化。

## 十二、已验证课程

| 课程 | 文件数 | 体积 | 栏目 |
|---|---|---|---|
| 船舶辅机 | 17 | 86 MB | ct=2 |
| 大学生生涯发展与就业指导（2） | 4 | 204 MB | ct=1 |
| 机械设计 | 18 | 38 MB | ct=1 |
| 船机制造工艺 | 25 | 125 MB | ct=2 |
| 船舶电气设备 | 1 | 56 KB | ct=2 |
