# ketangpai-course-fetch

课堂派（ketangpai / kt.jmu.edu.cn）课程资料抓取工具包 —— 一个 DSH/Claude 技能 + 配套 Node 脚本。

面向场景：批量下载课程资料、校验文件完整性、打包、按目录归档，以及在浏览器未开 CDP 时用 UI Automation 操作课程页面与限时试卷。

## 内容

| 文件 | 说明 |
|---|---|
| `SKILL.md` | 技能定义（frontmatter + 操作手册），DSH 的 skill 目录直接放这个文件的父目录即可 |
| `ktp.mjs` | 抓取脚本：`courses` / `list` / `pull` / `zip` |
| `scan-all.mjs` | 全量扫描脚本，平台改版后用来对比结构变化 |
| `操作手册.md` | 展开版手册：接口表、字段形态、踩坑细节 |
| `覆盖度评估报告.md` | 76 门课 × 13 栏目实测得出的能力边界与缺口 |

## 快速开始

```bash
git clone https://github.com/4K-Na/ketangpai-course-fetch.git
cd ketangpai-course-fetch

# 1) 填入你的登录 token（见下）
echo "<YOUR_TOKEN>" > kt-token.txt

# 2) 用
node ktp.mjs courses                          # 列课程
node ktp.mjs list  <courseid>                 # 列某课所有栏目
node ktp.mjs pull  <courseid> ./out           # 下载全部附件
node ktp.mjs zip   ./out                      # 打包
```

## 取 token

浏览器登录后，控制台执行：

```js
JSON.parse(localStorage.getItem('userInfo')).token
```

写入 `kt-token.txt`（脚本自动读取），或设环境变量 `KT_TOKEN`。

**`kt-token.txt` 已在 `.gitignore` 里，不会进版本库。** token 等同于账号权限，不要提交、不要分享。

## 能力边界（实测）

- ✅ 课程 / 栏目 / 附件 / 公告的读取与下载，逐文件魔数校验
- ✅ 打包 zip（UTF-8 文件名，解压不乱码）
- ✅ 试卷取题与设置读取、填空题经页面富文本填写
- ✅ 作业列表与正文读取
- ⬜ 作业提交、学习进度上报、成绩查询、互动答题、话题、签到（详见 `覆盖度评估报告.md`）

## 注意

- 文件直链是带 `expires` 的签名 URL，有效期约 2 小时，必须现取现下。
- 脚本只做读取与暂存；试卷「提交」动作始终留给人工。
- 抓取行为请遵守所在学校平台的使用规定，仅用于个人学习资料的离线备份。

## License

MIT

