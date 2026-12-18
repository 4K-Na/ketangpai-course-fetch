# 接口参考

基础地址：`KT_API_BASE`（默认示例部署 `https://ktopenapi.jmu.edu.cn`）。除特别标注外，均为 `POST` + JSON body，鉴权通过请求头 `token`。

## 一、通用约定

- 响应结构：`{ status, code, message, data }`。`status=1` 且 `code=10000` 表示请求被受理。
- **`code=10000` 不代表业务生效**。写操作需回读业务字段确认。
- 请求体中的 `reqtimestamp` 为毫秒时间戳，需按当前时间生成；部分写接口缺少该字段会导致数据不落库。
- 失败码示例：`30202` 无该班级权限；`20003` 未登录。

## 二、课程与栏目

### 课程列表

```
GET /TestpaperApi/importlist?courserole=0
GET /CourseApi/semesterCourseList?courserole=0
GET /LetterApi/getCourseList?courserole=0
```

三个来源返回结构不同，字段不统一（`id`/`courseid`、`coursename`/`name`/`title`），合并时应去重。

### 栏目内容

```
POST /FutureV2/CourseMeans/getCourseContent
{
  "courseid": "...",
  "contenttype": 2,
  "dirid": 0,
  "lessonlink": [],
  "sort": [],
  "page": 1,
  "limit": 200,
  "desc": 3,
  "courserole": 0,
  "vtr_type": "",
  "reqtimestamp": 1700000000000
}
```

返回 `data.list` 为条目数组，`data.total` 为总数。

### 目录树

```
GET /NewCourseApi/getHaveDirectory?courseid=&courserole=0
```

## 三、字段形态

| 字段 | 可能形态 | 说明 |
|---|---|---|
| `attachment` | `null` / 数组 / 对象 | 外链栏目返回对象；条目无附件时为 `null` |
| `dirid` | 字符串 / 数组 / 对象 | 目录归属，需统一转字符串 |
| `task` | `null` / 对象 | 仅互动课件栏目存在，含 `allowdown`、`pages`、`interactState` |

## 四、附件

`attachment[]` 主要字段：

| 字段 | 说明 |
|---|---|
| `name` | 原始文件名（含扩展名） |
| `url` | 下载地址，含 `sign` 与 `expires` 参数 |
| `orgin_size` | 原始字节数，可用于校验 |
| `ext_type` | 扩展名 |

注意事项：

- `url` 为签名地址，过期即失效，需即时下载。
- 下载结果应按扩展名核对文件头（见 `README.md`「下载与校验」），HTTP 200 不代表内容正确。

## 五、测验

### 题目列表

```
POST /TestpaperApi/doSubjectList
{ "testpaperid": "...", "courseid": "...", "testCode": "", "reqtimestamp": 1700000000000 }
```

返回 `data`：

| 字段 | 说明 |
|---|---|
| `lists[]` | 题目数组，每项含 `id`(subjectid)、`title`、`type`、`score`、`options[]`、`myanswer`、`myscore`（逐题得分）、`myscoreShow` |
| `testpaper` | 试卷设置：`timelength`、`begintime`、`endtime`、`isrand`、`randoption`、`over`、`countDown` |
| `handupState` | 交卷状态：`0` 未交，`1`/`2` 已提交 |
| `remainTimes` | 剩余时间（秒） |

`options[]` 每项含 `id`、`title`、`subjectid`。

题型 `type`：`1` 判断、`2` 单选、`3` 多选、`4` 简答、`5`/`6` 填空、`7` 文件题。

### 试卷设置

```
GET /TestpaperApi/getTestpaper?testpaperid=
```

### 保存答案

```
POST /TestpaperApi/saveAnswer
{ "testpaperid": "...", "courseid": "...", "subjectid": "...", "answer": "...", "reqtimestamp": 1700000000000 }
```

`answer` 取值：

| 题型 | 格式 |
|---|---|
| 判断 / 单选 | 选项 `id` 字符串（判断题为"对"或"错"对应的 id） |
| 多选 | 多个选项 `id` 以 `|` 连接 |
| 填空 | 每空占一行：整题一个 HTML 片段，用多个 `<p>空</p>`（或 `<br>`）分隔；挤在一行用 `；` 连接判 0 分 |
| 简答 / 文件题 | HTML 片段，如 `<p>答案</p>`，多段使用多个 `<p>`；多个自然段用多个 `<p>` |

注：`options[].status` 在 `viewanswer` 到期前恒为 0，不暴露正确选项；交卷后的逐题得分仍在 `doSubjectList` 的 `myscore` 中，求和即为卷面得分。

### 交卷

```
POST /TestpaperApi/handup
{ "testpaperid": "...", "courseid": "...", "reqtimestamp": 1700000000000 }
```

### 交卷状态

```
GET /TestpaperApi/getHandupState?testpaperid=&courserole=0
GET /TestpaperApi/doSubmitStatus?testpaperid=&courserole=0
```

`doSubmitStatus.data.dosubmit_status`：`2` 已提交（已结束试卷）、`3` 已提交、`4` 已提交。

## 六、作业

```
GET /HomeworkApi/getHandupHomework?homeworkid=&courseid=&courserole=0
```

正文位于 `data.homework.description`，内容为 HTML 实体编码，读取后需反转义。

## 七、页面地址

| 用途 | 路径 |
|---|---|
| 登录 | `/` → `#/login` |
| 课程详情 | `#/main/classDetail?courseid=&courserole=0` |
| 测验答题 | `#/class_testPreview?testpaperid=&courserole=0` |
