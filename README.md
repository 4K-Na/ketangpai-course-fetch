# ketangpai-course-fetch

课堂派（ketangpai / `kt.jmu.edu.cn`）课程资料抓取 + 试卷作业工具包，一个 DSH/Claude 技能（`SKILL.md`）加配套 Node 脚本。

v3 起覆盖**整条链路**：列课程 → 批量下载课件（带魔数校验）→ 打包 → 题库取题 → 批量保存答案（带服务端回读校验）→ 交卷。同时支持多账号存档与从浏览器抓登录态。

## 环境

- Node.js ≥ 22（用到内置 `fetch` 与 `WebSocket`）
- 可选：PyMuPDF + python-pptx（`bin/pdf2txt.py` 抽课件文本，用于"答案必须有出处"的作答流程）
- 可选：Chrome（`who` / `logout` 子命令需要，以 `--remote-debugging-port=9333` 启动）

## 快速开始

```bash
git clone https://github.com/4K-Na/ketangpai-course-fetch.git
cd ketangpai-course-fetch

# 1) 取 token：浏览器登录课堂派 → 控制台执行
#    JSON.parse(localStorage.getItem('userInfo')).token
#    或直接用 CDP 抓（推荐，免手抄）
node ktp.mjs who            # 需先以 --remote-debugging-port=9333 启动 Chrome

# 2) 课程资料
node ktp.mjs courses                                  # 列全部课程
node ktp.mjs list  <courseid>                         # 列各栏目（1/2/3/4/6/7/8）
node ktp.mjs pull  <courseid> ./out                   # 下载全部附件 + 公告正文
node ktp.mjs zip   ./out                              # 打包（UTF-8 文件名）

# 3) 试卷
node ktp.mjs tests  <courseid>                        # 列测试：可作答 / 已交卷 / 已结束
node ktp.mjs fetch  <testpaperid> --courseid=<cid>    # 取题面 → .json + .md
node ktp.mjs answer <testpaperid> answers.json --courseid=<cid>
node ktp.mjs verify <testpaperid> answers.json --courseid=<cid> --list=<fetch出的题面.json>
node ktp.mjs handup <testpaperid> --courseid=<cid> --yes   # 不可逆
```

> `--list=<题面.json>`：`Q<序号>` 形式的答案键要按**写答案时那份题面**的顺序解析。平台题序随机，
> 不指定它就会按"当前接口顺序"解析，可能错位；用完整 `subjectid` 当键则不需要这个参数。

## 命令表

| 命令 | 作用 |
|---|---|
| `courses` | 三门课源接口合并去重，列全部课程 |
| `list <courseid> [ct...]` | 列栏目条目与附件（默认扫 1,2,3,4,6,7,8） |
| `pull <courseid> <outDir> [ct...]` | 下载附件（签名直链现取现下）+ 公告正文导出 txt |
| `zip <dir>` | .NET `ZipFile` 打包，中文名不乱码 |
| `token` | 打印当前 token |
| `who` | 从已登录浏览器读 `userInfo` → 存档到 `kt-users/` 并设为当前 |
| `users` | 列出已存档账号 |
| `use <学号\|姓名>` | 切换当前账号（同步 `kt-token.txt`） |
| `logout` | 清 cookie/localStorage 并回登录页（浏览器侧退出） |
| `tests <courseid>` | 扫描 ct=6，逐卷取题并分类：可作答 / 已交卷 / 已结束 |
| `fetch <testpaperid> [out]` | 题面落盘 `.json` + 可读 `.md`（含每题选项 id） |
| `answer <testpaperid> <answers.json>` | 批量保存，失败重试 3 次，结束后回读校验 |
| `verify <testpaperid> [answers.json]` | 逐题反查"题干 → 已选选项文本"，标出空答/与答案文件不一致 |
| `handup <testpaperid> --yes` | 交卷（需 `--courseid`，不可逆） |

## 五个必须知道的坑（代码里都已做防护）

1. **`saveAnswer` 必须带 `reqtimestamp`（毫秒）**。缺了照样返回 `code:10000 data:[]`，但答案被静默丢弃。最坑的一条，靠抓真实报文才发现。
2. **`code:10000` 不等于生效**。写操作一律回读 `doSubjectList.myanswer` 才算数；`answer`/`verify` 内置回读，未答满时退出码为 2。
3. **题序随机（`isrand=1`）**。同一份卷子每次 `doSubjectList` 返回的 `lists` 顺序都可能不同，答案必须按 `subjectid` 绑定，不能用下标。
4. **cookie 复制不出来**。Chrome 锁死 `Network/Cookies`（`copy`/`FileStream` 全失败），而页面缺 cookie 会跳 `#/login`。做法：独立 `--user-data-dir` 启动 + CDP `Network.setCookie` 注入 `token`（`kt.jmu.edu.cn`、`ktopenapi.jmu.edu.cn`、`.jmu.edu.cn` 三处都写）。
5. **`element.click()` 点不动 Vue 按钮**。必须用 CDP `Input.dispatchMouseEvent` 打真实坐标（`getBoundingClientRect` 中心点），中文输入用 `Input.insertText`。

## 目录约定

```
kt-token.txt          当前账号 token（gitignore，绝不入库）
kt-users/<学号>.json  账号存档 {username, stno, uid, token, savedAt}
kt-users/current.json 当前账号指针
fuji-tests/*.json     取下来的题面（本地产物）
fuji-answers/*.json   答案文件（本地产物）
fuji-text/*.txt       课件抽取文本（本地产物）
```

答案文件格式见 `examples/answers.sample.json`：键可用 `Q<序号>`、完整 `subjectid` 或题干前缀，值是该选项的 `option id`；填空/简答写 HTML 片段（`<p>...</p>`）。

## 答案与出处

做试卷建议流程：`pull` 下课件 → `bin/pdf2txt.py` 抽文本 → 按题干关键词 grep 定位原文 → 写 `answers.json` → `answer` 保存 → `verify` 反查。答案与课件页码一并记进 `_答题依据.md`，可复核、可申诉。

## 文件

| 文件 | 说明 |
|---|---|
| `SKILL.md` | 技能定义（DSH/Claude skill 直接用） |
| `ktp.mjs` | 主 CLI，见上表 |
| `lib/api.mjs` | 接口封装、字段归一化、HTML 清洗 |
| `lib/users.mjs` | 多账号模型 |
| `lib/cdp.mjs` | 极简 CDP 客户端（读身份、点击、抓报文、退出登录） |
| `bin/pdf2txt.py` | 课件转文本（PDF / PPTX） |
| `scan-all.mjs` | 平台改版自检：全课程全栏目扫描，对比条目分布 |
| `docs/操作手册.md` | 展开版：接口表、字段形态、实测数据 |
| `docs/覆盖度评估报告.md` | 能力边界与缺口 |
| `CHANGELOG.md` | 版本变更 |

## 注意

- 附件直链是带 `expires` 的签名 URL，有效期约 2 小时，必须现取现下。
- `handup`（交卷）不可逆，默认必须显式 `--yes`。
- `kt-token.txt` 与 `kt-users/` 等同账号权限，已在 `.gitignore`，不要提交、不要分享。
- 抓取行为请遵守所在学校平台的使用规定，仅用于个人学习资料的离线备份。

## License

MIT
