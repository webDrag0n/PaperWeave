# 设计记录

本目录保存较大功能在开发前写下的设计说明与实施计划。它们是**历史记录**：描述的是动笔时的意图与方案，实现过程中的调整不会回写到这里。当前行为以代码和 [架构与设计](../architecture.md) 为准。

- `specs/`：设计说明。回答要解决什么问题、选了哪个方案、为什么不选其他方案、边界情况如何处理。
- `plans/`：实施计划。把设计拆成可逐项执行与验证的任务，供 coding agent 或开发者按步骤完成。

目录名与文件格式来自 agent 工作流工具 superpowers 的默认约定，文件名为 `YYYY-MM-DD-<主题>[-design].md`。

## 索引

| 功能 | 设计说明 | 实施计划 | 发布于 |
| --- | --- | --- | --- |
| 正文引用悬浮卡片 | [2026-11-04](specs/2026-11-04-citation-hover-design.md) | [2026-11-06](plans/2026-11-06-citation-hover.md) | 1.2.0 |
| 自适应并行下载与参考文献提取增强 | [2026-11-07](specs/2026-11-07-adaptive-downloads-reference-extraction-design.md) | [2026-11-07](plans/2026-11-07-adaptive-downloads-reference-extraction.md) | 1.2.0 |
| 引用网络时间线与上下游发展史 | [2026-11-07](specs/2026-11-07-citation-timeline-design.md) | [2026-11-07](plans/2026-11-07-citation-timeline.md) | 1.3.0 |
| 全局双链笔记与论文关联 | [2026-11-24](specs/2026-11-24-global-linked-notes-design.md) | [2026-11-24](plans/2026-11-24-global-linked-notes.md) | 1.8.0 |

## 何时需要写设计记录

满足任一条件时，先写设计说明并在 Issue 或 PR 中达成一致，再开始实现：

- 新增或改变持久化数据结构。
- 改变 Agent 接口契约的既有行为。
- 涉及鉴权、配对或网络暴露面。
- 跨越主进程、渲染进程与外部客户端中的两个以上部分。
- 引入新的运行时依赖。

小范围的缺陷修复和界面调整不需要设计记录，在 PR 描述中说明即可。新增记录后在上面的索引表中追加一行。
