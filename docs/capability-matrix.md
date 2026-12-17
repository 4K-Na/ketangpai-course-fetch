# 能力矩阵

按模块列出脚本已实现、已验证与未覆盖的接口范围。未覆盖项按实现优先级排序。

## 一、总览

| 模块 | 覆盖情况 | 说明 |
|---|---|---|
| 课程与栏目 | 已实现 | 多来源课程列表合并；8 类栏目读取 |
| 附件下载 | 已实现 | 签名直链即时下载，按文件头校验 |
| 打包归档 | 已实现 | UTF-8 文件名 zip |
| 公告正文 | 已实现 | 导出为文本文件 |
| 测验题面 | 已实现 | 题面、选项 id、试卷设置、交卷状态 |
| 测验作答 | 已实现 | 判断 / 单选 / 多选 / 填空 / 简答 / 文件题 |
| 测验交卷 | 已实现 | 需显式确认 |
| 测验得分 | 已实现 | 逐题 `myscore` 求和得总分、可列错题；标准答案未公开 |
| 作业读取 | 已实现 | 列表与正文 |
| 作业提交 | 未实现 | 见第三节 |
| 学习过程 | 未实现 | 进度上报、观看时长 |
| 成绩汇总接口 | 未实现 | `getScoreStat` / `ReviewTestpaperApi/lists` 学生身份无权限 |
| 互动答题 / 话题 / 签到 | 未实现 | ct=3 及其他互动类接口 |

## 二、已实现接口

| 接口 | 用途 |
|---|---|
| `GET /TestpaperApi/importlist` | 课程列表 |
| `GET /CourseApi/semesterCourseList` | 课程列表（备用来源） |
| `GET /LetterApi/getCourseList` | 课程列表（备用来源） |
| `POST /FutureV2/CourseMeans/getCourseContent` | 栏目内容 |
| `GET /NewCourseApi/getHaveDirectory` | 目录树 |
| `POST /TestpaperApi/doSubjectList` | 测验题目 |
| `GET /TestpaperApi/getTestpaper` | 试卷设置 |
| `POST /TestpaperApi/saveAnswer` | 保存答案 |
| `POST /TestpaperApi/handup` | 交卷 |
| `GET /TestpaperApi/getHandupState` | 交卷状态 |
| `GET /TestpaperApi/doSubmitStatus` | 提交状态 |
| `GET /HomeworkApi/getHandupHomework` | 作业正文 |

## 三、未覆盖

| 优先级 | 模块 | 相关接口 | 说明 |
|---|---|---|---|
| P0 | 作业提交 | `HomeworkApi/submitHomework`、`UploadApi/uploadV2` | 需处理文件上传与提交态校验 |
| P0 | 学习进度上报 | `CoursewareLearnApi/startLearnStatusV2`、`watchTimeLogV2` | 涉及时长与状态机 |
| P1 | 成绩查询 | `ReviewTestpaperApi/lists`、`TestpaperApi/getScoreStat` | 学生身份返回 `30202` 无权限 |
| P1 | 互动答题 | `InteractApi/doSubjectList`、`InteractApi/saveAnswer` | ct=3 栏目 |
| P1 | 话题讨论 | `topicDiscussApi/*` | — |
| P2 | 签到 | `ReviewTestpaperApi/createAttence` | — |
| P2 | 资源库 / 备课区 | `ResourceApi/*` | — |
| P3 | 知识图谱、AI 审阅 | — | 平台扩展模块 |

## 四、约束与判定

| 场景 | 判定依据 |
|---|---|
| token 是否有效 | 任一读接口返回 `code=10000` 且 `data` 非空 |
| 答案是否保存 | `doSubjectList` 中对应 `subjectid` 的 `myanswer` 等于提交值 |
| 试卷是否可作答 | `handupState=0` 且 `over=0` 且 `endtime` 未到 |
| 交卷是否成功 | `getHandupState.handupstate` 由 `0` 变为 `1`/`2`；`dosubmit_status` 变为 `3`/`4` |
| 题目顺序是否稳定 | `testpaper.isrand`，为真时顺序随请求变化，答案须按 `subjectid` 绑定 |
