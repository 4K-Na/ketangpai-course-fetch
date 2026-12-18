# ketangpai-course-fetch

课堂派（ketangpai）平台课程资料抓取与测验工具，含一个 skill 定义（`SKILL.md`）与配套 Node 脚本。

功能范围：列出课程与栏目 → 批量下载附件（按扩展名校验文件头）→ 打包归档 → 读取测验题面 → 批量保存答案（保存后回读校验）→ 交卷；附带多账号凭据存档与浏览器登录态读取。

## 环境要求

| 依赖 | 用途 | 必需 |
|---|---|---|
| Node.js ≥ 22 | 主脚本（使用内置 `fetch`、`WebSocket`） | 是 |
| Chrome（`--remote-debugging-port`） | `who` / `logout` 子命令 | 否 |
| Python 3 + PyMuPDF + python-pptx | `bin/pdf2txt.py` 提取课件文本 | 否 |

## 配置

不同学校的课堂派为私有部署，接口路径一致但域名不同。三项配置均可用环境变量覆盖：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `KT_WEB_BASE` | `https://kt.jmu.edu.cn` | 前端站点（示例部署，改成本校地址） |
| `KT_API_BASE` | `https://ktopenapi.jmu.edu.cn` | 接口域名（示例部署，改成本校地址） |
| `KT_TOKEN` | 无 | 登录 token，优先于本地文件 |

token 获取方式二选一：

```bash
# 方式一：浏览器控制台
JSON.parse(localStorage.getItem('userInfo')).token

# 方式二：由脚本从已登录的浏览器直接读取（推荐，避免手抄出错）
chrome --remote-debugging-port=9333 --user-data-dir=/path/to/isolated-profile
node ktp.mjs who
```

## 命令

```bash
# 课程资料
node ktp.mjs courses                             # 列出全部课程
node ktp.mjs list  <courseid> [ct...]            # 列出栏目条目（默认 1,2,3,4,6,7,8）
node ktp.mjs pull  <courseid> <outDir> [ct...]   # 下载全部附件 + 导出公告正文
node ktp.mjs zip   <dir>                         # 打包为 UTF-8 zip

# 账号
node ktp.mjs token                               # 打印当前 token
node ktp.mjs who                                 # 从浏览器读取账号并存档
node ktp.mjs users                               # 列出已存档账号
node ktp.mjs use   <学号|用户名>                  # 切换当前账号
node ktp.mjs logout                              # 清除浏览器登录态并回到登录页

# 测验
node ktp.mjs tests  <courseid>                   # 列出测验并分类：可作答 / 已交卷 / 已结束
node ktp.mjs fetch  <testpaperid> [out]          # 导出题面 .json + .md
node ktp.mjs answer <testpaperid> <answers.json> # 批量保存，结束后回读校验
node ktp.mjs verify <testpaperid> [answers.json] # 逐题反查已保存答案
node ktp.mjs handup <testpaperid> --yes          # 交卷（不可逆）
```

公共选项：`--courseid=<id>`（测验类命令建议一并传入）、`--list=<题面.json>`（按指定题面顺序解析 `Q<序号>` 键）、`--gap=<毫秒>`（`answer` 每题间隔，默认 1200）、`--port=<port>`（CDP 端口，默认 9333）。

## 接口约束

以下行为由平台接口决定，脚本已按此实现：

1. **保存答案需要 `reqtimestamp`（毫秒时间戳）**。缺少该字段时接口仍返回 `code:10000` 与空 `data`，但答案不落库。
2. **`code:10000` 表示请求被受理，不表示业务生效**。判断写入是否成功需回读业务字段，例如 `doSubjectList` 中对应题目的 `myanswer`。
3. **答案以 `subjectid` 为唯一标识**。试卷可开启题序随机（`isrand=1`），此时同一份卷子多次拉取得到的 `lists` 顺序可能不同，不能用下标定位答案。
4. **写接口仅凭 header `token` 鉴权**，不依赖 cookie；但浏览器页面的登录态依赖 cookie，二者需分别处理。
5. **附件直链为带 `expires` 的签名地址**，需即时下载，不可缓存复用。
6. **交卷不可逆**。`handup` 默认拒绝执行，需显式 `--yes`。
7. **交卷后逐题得分可读**：`doSubjectList` 每题带 `myscore` 与 `myscoreShow`，求和即本卷得分；`getScoreStat`、`ReviewTestpaperApi/lists` 学生身份无权限。标准答案在 `viewanswer` 到期前不公开。
8. **判断题的答案也是选项 id**（"对/错"各一个 id），不是文字；题型与答案写法的对照见 `SKILL.md` 7.3。
9. **同一 `testpaperid` 的题库跨账号一致**（`subjectid` 不变，题序随机），答案可按 `subjectid` 复用；复用前须剔除已判错（`myscore < score`）的题，否则会重犯同样的错。
10. **批量保存节奏**：题间 1.2–2.5 s、卷间 2 s 较稳；几百题的卷子不要用 120 ms 连发。

## 产物目录

```
kt-token.txt           当前 token（git 忽略）
kt-users/<学号>.json    账号存档 { username, stno, uid, token, savedAt }
kt-users/current.json   当前账号指针
<outDir>/               下载的附件与 _download-report.json
<outDir>.zip            打包结果
<testpaperid>.json/.md  导出的题面
```

答案文件格式见 `examples/answers.sample.json`：

```json
{
  "courseid": "<COURSE_ID>",
  "answers": {
    "Q1": "<OPTION_ID>",
    "<SUBJECT_ID>": "<OPTION_ID>"
  }
}
```

- 判断：选项 `id` 字符串（"对"或"错"对应的 id，不是文字）
- 单选：选项 `id` 字符串
- 多选：多个 `id` 以 `|` 连接
- 填空：**每个空单独占一行**——整题一个 HTML 片段，用多个 `<p>空</p>`（或 `<br>`）分隔；平台提示"若为多空填空题，则输入时每空答案需占一行"，挤在一行用 `；` 连接会判 0 分
- 简答 / 文件题：HTML 片段，如 `<p>答案</p>`，多段使用多个 `<p>`

`Q<序号>` 键依赖题面顺序，跨会话使用时需配 `--list=<fetch 导出的题面.json>`；也可直接用 `subjectid` 作键，不受题序影响。

## 从答案到依据

若要求答案可溯源，建议流程：`pull` 下载课件 → `bin/pdf2txt.py` 转文本 → 按题干关键词检索原文 → 编写 `answers.json` → `answer` 保存 → `verify` 反查。课件未被覆盖的题目应在答案文件旁注明依据来源。

## 测试

```bash
node --test test/zip.test.mjs test/cli.test.mjs   # 或 npm test
```

覆盖：ZIP 写入/读取与 UTF-8 文件名（含中文）、无 token 时打印帮助不抛错、无凭据环境下 `zip` 子命令直接可用。

## 文件

| 文件 | 说明 |
|---|---|
| `SKILL.md` | skill 定义与操作说明 |
| `ktp.mjs` | 命令行入口（延迟取 token，`node ktp.mjs` 无参看帮助） |
| `lib/api.mjs` | 接口封装、字段归一化、HTML 清洗 |
| `lib/users.mjs` | 多账号凭据存档 |
| `lib/cdp.mjs` | CDP 客户端：读身份、点击、`insertText` 输入、抓请求、清登录态 |
| `lib/zip.mjs` | 零依赖 ZIP 写入器（zlib + 手写 ZIP 结构，跨平台） |
| `bin/pdf2txt.py` | 课件转文本（PDF / PPTX） |
| `scan-all.mjs` | 全课程全栏目扫描，用于平台改版后的结构对比 |
| `test/` | `node --test` 冒烟测试 |
| `docs/api-reference.md` | 接口与字段形态参考 |
| `docs/capability-matrix.md` | 接口覆盖矩阵与缺口 |
| `CHANGELOG.md` | 版本记录 |

## 许可

MIT
