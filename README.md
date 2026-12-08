# 鱼的距离 · dsh-fish-distance

让 DSH 到点主动发消息的插件。设置入口在 **DSH 设置 → 鱼的距离**。

![总开关](docs/master-switch.png)

## 功能

- **总开关**：设置页顶部一键启用/暂停全部定时消息；关闭后设置保留。
- **每日固定时间**：可添加多个 `HH:mm`；一个都不加时，每天在随机时段里挑一个时间发送。
- **随机时段**：默认 `00:00–23:59`，可改开始/结束时间。
- **今天天气**：发送时附带天气；填城市走 Open-Meteo，留空走 wttr.in 按出口 IP 定位。获取失败不会阻止发送。
- **让 DSH 自己决定**：勾选后，提醒只作为提示，由 DSH 判断发不发、发什么；不勾选则要求 DSH 到点发送。**休息日始终由 DSH 决定。**
- **内容列表**：每一条都能增删改；支持随机一条、按顺序轮流、全部交给 DSH 参考。
- **冷却**：所有定时触发共享同一冷却时间，单位分钟，`0` 表示不限制。
- **主人的作息**：起床、下班/放学、晚上休息三个时间点，各自可开关。
- **休息日**：勾选星期几；休息日的提醒会明确告诉 DSH 这是休息日。
- **目标会话**：默认自动选最近注册的活动会话，也可以指定。

## 安装

```powershell
# 从 GitHub（推荐）
plugin_manager action=install_bundle target="github:ywx1510763412/dsh-fish-distance"

# 或从本地目录
plugin_manager action=install_bundle target="<插件目录>"
```

安装后如果设置里没有出现「鱼的距离」，完全退出 DSH（含托盘）再打开。

## 使用

1. 打开 **设置 → 鱼的距离**。
2. 按需添加每日时间，或留空使用随机时段。
3. 编辑发送内容，选择内容方式。
4. 打开页面顶部的「总开关」。
5. 点「保存设置」。

「测试发送」会立即在目标会话里触发一次模型回复，**会消耗模型额度**；它使用已保存的设置，建议先保存再测试。

## 行为细节

### 触发与去重

- 每 30 秒检查一次；到点后 5 分钟内仍会补发，超过 5 分钟视为错过。
- 每个事件每天只触发一次，状态写入 `dsh-fish-distance.json`，重启后不会重复。
- 同一分钟有多个事件（例如每日 09:00 和起床 09:00）会合并成一条提醒。
- 冷却中的事件会被标记为已处理，并记录到「最近跳过」。

### 消息形态

插件把一条带 `source.kind = "schedule"` 和 `form = "notice"` 的用户消息送入目标会话。DSH 会把它显示成一条可展开的「鱼的距离」上下文行，然后由模型生成真正的回复。

### 模型自主决定

勾选「让 DSH 自己决定发不发」后，提醒会要求模型：

- 结合时间、天气、作息、休息日和最近对话判断；
- 不适合发送时调用 `dsh_reminder_skip` 工具并结束，不输出正文；
- 适合时直接输出要发送的消息。

休息日会覆盖这个勾选：即使没勾选，休息日也由 DSH 自行决定。模型如果不调用 skip 工具，仍然可能输出文字，这是模型行为，不是插件能完全控制的。

### 天气

- 填城市：`geocoding-api.open-meteo.com` + `api.open-meteo.com`。
- 留空：`wttr.in` 按出口 IP 自动定位。
- 天气缓存 30 分钟；失败缓存 5 分钟。
- 天气是插件唯一主动访问的外部网络；消息本身仍通过 DSH 的模型通道发送。

## 数据文件

```text
C:\Users\<你>\.dsh\dsh-fish-distance.json
C:\Users\<你>\.dsh\dsh-reminder.json   # 旧版文件，首次启动会自动迁移
```

包含配置和运行状态（上次发送、已触发事件、随机时间、天气缓存）。删除新文件会在下次启动时恢复默认设置；已发送记录不会恢复。旧版 `dsh-reminder.json` 只在首次启动时作为迁移来源读取，不会覆盖新文件。

## 本地 API

仅监听回环地址，并由 DSH 的 `connection.requestRejection` 做认证；写请求还要求 Host 为 `127.0.0.1` / `localhost` / `[::1]`。

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/dsh-fish-distance/api/config` | 读取配置和状态 |
| PUT | `/dsh-fish-distance/api/config` | 保存配置 |
| GET | `/dsh-fish-distance/api/status` | 读取状态 |
| POST | `/dsh-fish-distance/api/test` | 立即测试发送 |
| GET | `/dsh-fish-distance/api/weather?refresh=1` | 刷新天气 |

## 已知限制

- 目标会话必须处于活动状态；没有活动会话时不会发送。
- 插件不创建新会话，也不会把消息发到已归档会话。
- 随机时间在当天第一次计算后固定；重启后如果还没触发，可能重新抽一次。
- 天气依赖第三方服务，失败时提醒仍会发送。
- 模型是否真的跳过由模型决定；`dsh_reminder_skip` 只是给它一个明确的跳过出口。
- 测试发送会真实产生一次模型调用和费用。

## 开发

```powershell
# 语法检查（用 DSH 自带 Node）
node --check lib/index.js
node --check lib/core.js
node --check lib/client.js

# 规则与宿主集成测试
node test/core.test.mjs
node test/host.test.mjs
node test/client.test.mjs
```

目录：

```text
lib/core.js     配置校验、时间/随机/内容/提示词等纯函数
lib/index.js    宿主：定时器、JSON 存储、HTTP API、天气、会话投递
lib/client.js   设置页（DSH client module）
cordis.patch.yml
test/           离线测试
```
