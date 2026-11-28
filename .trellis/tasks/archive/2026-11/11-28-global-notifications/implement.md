# 全局通知中心实施计划

## Ordered checklist

1. 更新 OpenAPI，定义通知 DTO、分页响应、读状态 mutation、SSE 事件 payload 和错误响应；生成 Go/TypeScript 类型并检查无手工修改生成物，供前端实现者消费。
2. 新增 SQLite migration、通知 domain/repository/service，覆盖游标列表、未读计数、单条已读、全部已读、dedupe key 和订阅发布。
3. 将通知服务接入应用装配、认证边界和 HTTP 路由；实现任务终态观察器，确保成功、部分成功、失败结果映射到通知并幂等。
4. 扩展任务 SSE 或共享事件流以发布通知变化，保留旧 `task.changed` 行为并确保慢订阅/会话失效处理符合现有约定。
5. 为后续页面操作通知提供稳定的服务层创建/映射边界；本次不接入运行日志清理/导出等页面内操作。
6. 添加后端 repository/service/http 测试，覆盖 API 合同、SSE 和任务终态；前端测试由其他实现者负责。

## Validation commands

- `make generate`
- `make check-generated`
- `make check`
- 必要时单独运行 `go test ./...` 和 OpenAPI 生成/漂移检查。

## Risky files / rollback points

- `api/openapi.yaml` 与生成类型：必须成对更新并检查漂移。
- `backend/internal/app/app.go`、`backend/internal/http/router.go`、任务服务装配：依赖注入错误会导致全局路由或后台任务启动失败。
- 任务完成路径和迁移文件：必须保留既有任务历史和幂等语义。
- 前端 `app.tsx`、`app-shell.tsx`、SSE 监听：本次不修改，由其他实现者根据交接契约实现。

## Review gates before activation

- PRD 已明确后端持久化、单管理员边界、MVP 接入范围和验收标准。
- design.md 已明确数据模型、API/SSE、去重、兼容与回滚策略。
- implement.jsonl/check.jsonl 已包含实际相关规范/研究条目。
- 用户明确批准最终规划摘要后，才执行 `task.py start` 和产品代码改动。
