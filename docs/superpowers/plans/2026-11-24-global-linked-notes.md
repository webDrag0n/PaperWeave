# 全局双链笔记实施计划

- [ ] 建立笔记纯函数、Store 迁移与关联／删除／冲突失败用例。
- [ ] 完成桌面与网页存储、IPC、preload 和桥接。
- [ ] 完成 Markdown 内链、补全解析、联想排序与即时预览编辑器。
- [ ] 完成全局笔记中心、阅读器关联笔记、论文页码回跳与摘录。
- [ ] 完成 HTTP、MCP、接口文档、Skill、i18n 和中英文文档。
- [ ] 运行 `npm test`、`apitest`、`mcptest`、`selftest` 并修复。
- [ ] 发布 v1.8.0（API v11），构建 Windows 安装包、便携版与插件包，并对便携版回归。

约束：不新增运行时依赖，不修改既有引用边方向，不泄露 `refText`，不执行 Git 提交、推送、标签或 GitHub Release。
