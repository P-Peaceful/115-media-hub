# 全局通知中心技术设计

## Architecture

新增 `notifications` 领域模块，分为数据库仓储、业务服务和 HTTP 适配层。通知服务拥有持久化和内存订阅。任务服务在任务完成后通过注入的观察回调请求通知服务创建通知；创建成功后再广播 `notification.created`，已读操作广播 `notification.updated`。本次不实现前端组件和查询 hooks。

前端由 App 层维护唯一 SSE 连接和通知查询失效，`features/notifications` 提供 API、查询 hooks、通知面板和展示映射。`AppShell` 只负责放置入口和面板，不持有通知事实状态。HeroUI Toast 继续作为即时反馈，但任务终态改由通知中心提供可追溯记录。

## Data model

SQLite 新增迁移表 `notifications`：

- `id`：不透明字符串主键；
- `kind`：稳定类型，例如 `task.completed`、`task.failed`、`task.partial_failure`；
- `level`：`info`、`success`、`warning`、`error`；
- `title`、`message`：面向管理员的脱敏文本；
- `source_type`、`source_id`：来源类型和任务 ID；
- `target_path`：可选的站内跳转路径；
- `dedupe_key`：来源终态幂等键，唯一；
- `created_at`、`read_at`：UTC 时间和可空已读时间。

索引覆盖 `created_at DESC, id DESC` 和 `read_at IS NULL`。删除/清理不纳入 MVP，后续可增加保留策略；列表服务端限制单页最多 50 条或按项目上限 200 条。

## HTTP and SSE contract

在 `api/openapi.yaml` 定义：

- `GET /api/v1/notifications?limit=&cursor=`：返回 `items`、`next_cursor`、`unread_count`；
- `PATCH /api/v1/notifications/{id}/read`：幂等标记单条已读并返回通知；
- `POST /api/v1/notifications/read-all`：幂等标记当前全部未读并返回更新数量。

复用认证、CSRF 和错误响应约定。`/api/v1/events` 增加 `notification.created` 与 `notification.updated`，事件 payload 只携带通知 ID、变化类型和必要的来源信息；客户端收到后重新拉取列表，避免 SSE payload 成为第二份事实状态。

## Data flow and deduplication

任务终态写入任务表后调用通知观察器。观察器以 `task:{job_id}:{outcome}` 作为 `dedupe_key`，由数据库唯一约束保证重试/重复观察不产生重复通知；唯一冲突视为已存在并不影响任务完成。通知创建、SSE 广播和查询刷新遵循“先持久化，后发布”。

SSE 重连时只执行通知列表查询失效；如果连接中断期间产生通知，刷新会读到持久化记录。多个标签页各自接收事件并重新读取同一份服务端状态，已读写入保持幂等。

## Frontend handoff contract

前端实现者使用生成的 TypeScript 类型消费通知 API 和 SSE 事件。后端保证字段使用 snake_case、时间为 RFC 3339 UTC、ID 为不透明字符串、集合为空时返回空数组；未知 SSE 事件可安全忽略。前端 Bell、面板、Toast 协调、键盘和主题表现不在本次实现范围内。

## Compatibility and rollback

先新增迁移和可选通知依赖，再接入任务终态观察与路由；旧客户端忽略未知 SSE 事件，旧后端不会被新前端调用通知 API 的场景覆盖。若回滚前端，可保留通知数据；若回滚后端代码，不应回滚已应用且可能含数据的迁移，恢复需通过向前兼容迁移或备份恢复流程。

## Risks / deferred items

- 任务服务和通知服务之间若不是同一数据库事务，极端崩溃可能留下已完成任务但尚未生成通知；通过在任务完成后重启回读/补偿或后续事务化事件表解决，MVP 先保证幂等和可重试。
- 页面级提示全部迁移会扩大范围；本次优先完成任务终态及已确认的高价值操作，其他提示保留现状并建立接入函数。
