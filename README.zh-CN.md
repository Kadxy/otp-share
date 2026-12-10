# OTP Share

<div align="center">

<img src="public/icon.svg" alt="OTP Share logo" width="80" height="80" />

**浏览器端生成 TOTP · 两种分享方式 · 文本/JSON API · 自托管**

在本地生成 TOTP 验证码，创建配置链接、分享临时验证码，或通过无状态 API 获取当前验证码。

[English](README.md) · 简体中文

[报告问题](https://github.com/Kadxy/otp-share/issues) · [功能建议](https://github.com/Kadxy/otp-share/issues)

</div>

## 特性

- 在浏览器中生成 TOTP 验证码，无需账号，也无需数据库。
- 支持 SHA1、SHA256、SHA512 算法，6 位或 8 位验证码，以及 15、30、60 秒周期。
- 支持粘贴 `otpauth://totp/...` 链接自动识别并导入密钥与参数（自动丢弃邮箱/发行方标签以保护隐私）。
- 为身份验证器 App 生成 `otpauth://` 二维码。
- 提供纯客户端的配置链接，以及临时验证码链接（1 小时、12 小时、24 小时或 7 天），支持按需读取、可选提前撤销以及纯文本/JSON 访问。
- 开箱内置 128 MB TTL 内存存储（无需部署 Redis），也支持通过 `REDIS_URL` 接入 Redis（`OTP2` 二进制 + `GETRANGE`）以在应用重启后保留链接并支持多副本共享。
- 通过 `/api/code` 以 JSON 或纯文本返回当前验证码。
- 提供英文和简体中文界面，支持浅色与深色主题。
- 在 GHCR 发布预构建的 `linux/amd64` 与 `linux/arm64` 镜像（约 107 MB），支持单容器零依赖一键启动、Docker Compose 搭配 Redis 部署，以及通过 `deno compile` 编译为单文件可执行程序。

## 访问模式

OTP Share 有意提供三种信任边界不同的模式：

| 模式 | URL | 服务器能收到什么 | 有效期与访问方式 |
| --- | --- | --- | --- |
| 配置链接 | `https://host/#<secret>` | HTTP 请求中不包含 fragment | 接收方拿到完整的 TOTP 密钥，在密钥轮换前可以一直生成后续验证码 |
| 临时链接 | `https://host/s/<id>` | 预先生成的验证码（BCD 紧缩），绝不包含 TOTP 密钥 | 界面可选 1 小时、12 小时、24 小时或 7 天；按需返回、可选阅后即焚、可选提前撤销，并支持纯文本/JSON API |
| 验证码 API | `/api/code?secret=<secret>` | 每次请求都包含 TOTP 密钥 | 无状态；按服务器当前时间返回验证码，不会主动持久化密钥 |

这几种模式不能互相替代。配置链接让应用服务器接触不到密钥，但会把密钥交给接收方；临时链接限制了接收方能拿到的内容；而验证码 API 则会明确把密钥发送给服务器来计算。

## 快速开始

### 方式一：单容器启动（零 Redis）

个人自托管或演示站点无需任何外部数据库和 Compose 文件——未设置 `REDIS_URL` 时，临时链接自动使用内置 128 MB TTL 内存存储：

```bash
docker run -d \
  --name otp-share \
  --restart unless-stopped \
  -p 3000:3000 \
  ghcr.io/kadxy/otp-share:latest
```

打开 [http://localhost:3000](http://localhost:3000) 即可。注意：重启容器会清空内存中的临时链接。

### 方式二：Docker Compose + Redis（推荐用于生产环境）

环境要求：安装了 Compose 插件（`docker compose`）的 Docker。搭配 Redis 可以在应用升级/重启时保留有效临时链接，并支持多副本共享。

```bash
mkdir otp-share && cd otp-share
curl -fsSLO https://raw.githubusercontent.com/Kadxy/otp-share/refs/heads/main/compose.yaml
docker compose up -d
```

打开 [http://localhost:3000](http://localhost:3000) 即可。只需要 `compose.yaml` 这一个文件：不用克隆仓库，不用构建镜像，也不需要环境变量文件、数据库迁移或初始化命令。

如需更换宿主机端口，可以在 shell 中或 `compose.yaml` 同目录的 `.env` 文件里设置 `PORT`：

```bash
PORT=8080 docker compose up -d
```

常用命令：

```bash
docker compose ps
docker compose logs -f app
docker compose down
```

应用容器只对外发布 `3000` 端口，Redis 只能在 Compose 内部网络中访问。

### 升级

```bash
docker compose pull
docker compose up -d
```

Compose 只会重建镜像或配置发生变化的容器。重建 Redis 容器会清空所有有效的临时链接；如果只想升级应用并保留这些链接，请用 `docker compose pull app` 代替 `docker compose pull`。

## Docker 镜像

镜像由 GitHub Actions 在原生 amd64 和 arm64 runner 上构建，并发布到 `ghcr.io/kadxy/otp-share`：

| 标签 | 来源 |
| --- | --- |
| `latest` | `main` 分支的最新提交 |
| `X.Y.Z`、`X.Y` | 形如 `v1.2.3` 的发布标签 |
| `sha-<commit>` | 某个具体提交，例如 `sha-b0ca842` |

`latest` 会跟随 `main` 更新。如需固定版本，可以在 shell 或 `.env` 中设置 `OTP_SHARE_TAG`：

```bash
OTP_SHARE_TAG=1.2.3 docker compose up -d
```

如需改用本地构建的镜像：

```bash
git clone https://github.com/Kadxy/otp-share.git
cd otp-share
docker build -t ghcr.io/kadxy/otp-share:local .
OTP_SHARE_TAG=local docker compose up -d
```

## 配置链接

使用默认配置（SHA1、6 位、30 秒）时，配置链接只包含规范化后的 Base32 密钥：

```text
https://example.com/#JBSWY3DPEHPK3PXP
```

非默认配置使用以下 fragment 格式：

```text
#<secret>.<algorithm-code>.<digits>.<period>
```

例如：

```text
https://example.com/#JBSWY3DPEHPK3PXP.256.8.60
```

算法代码：`1` 表示 SHA1，`256` 表示 SHA256，`512` 表示 SHA512。三个配置字段必须同时提供。

配置链接的 fragment 接受不区分大小写、不带填充的 Base32 密钥，并忽略空白字符。这比验证码 API 更严格，后者还接受合法的 Base32 填充。

URL fragment 不会出现在 HTTP 请求或 HTTP `Referer` 头中，但接收方、浏览器历史记录、剪贴板、浏览器扩展、截图以及页面上运行的任何客户端代码仍然可以看到它。请把配置链接视为 TOTP 凭据本身：它不是临时的，除非轮换密钥，否则无法撤销。

为了兼容，旧的 `?secret=...` 链接仍然可用，浏览器会把它改写为 fragment 形式。请不要再创建新的查询参数形式的配置链接，因为初始 URL 可能会被服务器、代理和统计分析系统记录。

## 临时链接

临时链接完全在浏览器中创建：

1. 发送方浏览器通过 Web Worker 计算所选时间窗口内的全部验证码，并打包为紧凑 BCD 字节（6 位码占 3 字节，8 位码占 4 字节）。
2. 仅将 Base64 编码后的验证码与时间元数据发送到 `POST /api/share`（绝不上传 TOTP 密钥）。
3. 服务端以随机七位 ID 存为单条紧凑二进制记录（`OTP2` 固定头 + BCD 码体）并设置 TTL——未配置 `REDIS_URL` 时存入内置 128 MB 内存存储，配置了 `REDIS_URL` 时存入 Redis 并通过 `GETRANGE` 实现 O(1) 按需切片。
4. 接收方打开 `/s/<id>`（或通过 API 获取），拿到与服务器当前时间对应的验证码。

界面提供 1 小时、12 小时、24 小时与 7 天四种有效期（API 参数值 `1h`、`12h`、`24h`、`7d`），默认开启**阅后即焚**；关闭阅后即焚（可重复使用链接）时，**允许提前撤销**变为可选项（默认关闭）。

- **阅后即焚链接**：首次成功调用读取接口时会原子性地删除存储的数据，并返回 `max(10, ceil(180 / period))` 个连续验证码（30s/60s 为 10 个，15s 为 12 个），避免刚拿到验证码就到期；有效窗口未结束前刷新或关闭网页会触发浏览器离开确认提示。后续请求返回 `410 Gone`（`SHARE_BURNED`）。普通 HTML `GET`/`HEAD /s/<id>` 访问（包括携带 `Accept: */*` 的链接预览爬虫）不会消耗链接。
- **可重复使用链接**：每次按需仅返回当前码与下一周期码，网页端会在本地缓冲耗尽前自动静默刷新。
- **提前撤销**：可重复使用链接的可选功能（默认关闭）。开启后，持有分享 ID 的人可通过 `/s/<id>` 页面确认弹窗，或发送 `DELETE /api/share/<id>`（同样支持 `DELETE /s/<id>`）提前使其失效；撤销后读取返回 `410 Gone`（`SHARE_REVOKED`）。若未开启（或为阅后即焚链接），`DELETE` 返回 `403 Forbidden`（`SHARE_REVOKE_DISABLED`）。

### 临时链接 API

临时链接支持与 `/api/code` 一致的格式协商：

```bash
# 通过 /s/<id> 或 /api/share/<id> 获取纯文本验证码
curl -sS 'http://localhost:3000/s/<id>?format=text'
curl -sS -H 'Accept: text/plain' 'http://localhost:3000/s/<id>'

# 获取精简 JSON（当前验证码 + 元数据 + 短缓冲）
curl -sS 'http://localhost:3000/api/share/<id>'

# 提前撤销（开启允许撤销时）
curl -sS -X DELETE 'http://localhost:3000/s/<id>'
```

对于可重复使用链接，纯文本模式只返回当前单个验证码并换行；对于阅后即焚链接，纯文本模式每行返回一个验证码（共 10~12 个，第一行为当前码）并立即销毁链接。纯文本响应附带 `X-OTP-Remaining-Seconds`、`X-OTP-Valid-From`、`X-OTP-Valid-Until`、`X-OTP-Period`、`X-OTP-Count`、`X-OTP-Burn-After-Reading`、`X-OTP-Allow-Revoke` 和 `X-OTP-Expires-At` 响应头。

临时链接属于持有者凭据（bearer credential）：任何拿到 URL 的人都能打开（若开启提前撤销也可撤销）。生成的验证码以明文 BCD 形式存放在服务端或 Redis 内存中；底层的 TOTP 密钥绝不会被存储。

## 验证码 API

`GET /api/code` 按应用服务器的时钟返回当前 TOTP 验证码，不依赖 Redis。

### 参数

| 参数 | 必填 | 默认值 | 可选值 |
| --- | --- | --- | --- |
| `secret` | 是 | — | Base32 密钥；不区分大小写，忽略空白字符，带或不带填充均可，原始长度最多 1024 个字符 |
| `token` | 否 | — | `secret` 的别名；两者同时存在时以 `secret` 为准 |
| `algorithm` | 否 | `SHA1` | `SHA1`、`SHA256`、`SHA512` |
| `digits` | 否 | `6` | `6`、`8` |
| `period` | 否 | `30` | `15`、`30`、`60` 秒 |
| `format` | 否 | `json` | `json`、`text` |

未指定 `format` 时，接口默认返回 JSON，除非 `Accept` 头中明确包含允许的 `text/plain` 媒体类型。

### JSON

```bash
curl 'http://localhost:3000/api/code?secret=JBSWY3DPEHPK3PXP&format=json'
```

```json
{
  "code": "123456",
  "algorithm": "SHA1",
  "digits": 6,
  "period": 30,
  "remainingSeconds": 18,
  "validFrom": "2026-07-12T10:29:30.000Z",
  "validUntil": "2026-07-12T10:30:00.000Z"
}
```

### 纯文本

```bash
curl 'http://localhost:3000/api/code?secret=JBSWY3DPEHPK3PXP&format=text'
```

```text
123456
```

纯文本格式的成功响应还会带上 `X-OTP-Remaining-Seconds` 和 `X-OTP-Valid-Until` 响应头。为方便命令行使用，文本响应体以换行符结尾。

### 错误

无效请求会返回 HTTP `400`，并附带以下错误码之一：

- `MISSING_SECRET`
- `INVALID_SECRET`
- `INVALID_FORMAT`
- `INVALID_ALGORITHM`
- `INVALID_DIGITS`
- `INVALID_PERIOD`

生成过程中出现意外错误时返回 HTTP `500` 和 `INTERNAL_SERVER_ERROR`。当 `format=text` 有效时，错误以纯文本返回；`format` 本身无效时始终返回 JSON。

该接口面向服务器之间调用、命令行和同源场景，目前不提供跨域 CORS 响应头，也没有应用层的身份验证或限流。

> API 不会主动存储密钥，但密钥仍然会通过 URL 经过应用服务器，可能被浏览器历史、shell 历史、反向代理、CDN/WAF、APM 工具或访问日志记录。请使用 HTTPS，并在整条请求链路上对 `/api/code` 的查询字符串做脱敏处理。

## 本地开发

环境要求：

- [Deno 2](https://deno.com/)（2.9.9 或更高版本）
- Redis 为可选项（仅在需要测试 Redis 存储后端时才需要）

安装依赖：

```bash
deno install
```

开发模式启动（带 Vite 热更新，开两个终端）：

```bash
# 终端 1：Deno 后端 API 与分享服务（端口 3002，保存自动重载）
deno task dev:api

# 终端 2：Vite 前端开发服务器（端口 3000，自动代理 /api、/s、/view 到 :3002）
deno task dev:web
```

或者直接构建并以生产模式单进程启动在 `3000` 端口：

```bash
deno task build
deno task start
```

### 编译为单文件可执行程序

将前端静态资源与后端服务打包为一个自包含可执行文件（`build/otp-share`，约 72 MB，运行时无需安装 Node、Deno 或 Redis）：

```bash
deno task compile
./build/otp-share
```

### 搭配本地 Redis 测试（可选）

临时链接默认直接走内置内存存储；如需测试 Redis 后端，可启动一个本地容器并通过 `REDIS_URL` 指定：

```bash
docker run --rm -d \
  --name otp-share-dev-redis \
  -p 127.0.0.1:6379:6379 \
  redis:7.4-alpine \
  redis-server --save "" --appendonly no

REDIS_URL=redis://127.0.0.1:6379 deno task start
```

用完后删除示例 Redis 容器：

```bash
docker rm -f otp-share-dev-redis
```

常用开发命令：

```bash
deno task check    # 类型检查（服务端 Deno + 前端 TypeScript）
deno task lint     # 代码规范检查（src/ 与 server/）
deno task test     # 运行 RFC 6238 与 HTTP 端到端测试
deno task build    # 构建 Vite 前端生产产物到 dist/
deno task compile  # 编译单文件二进制到 build/otp-share
```

## 配置

Compose 变量可以在 shell 中设置，也可以写在 `compose.yaml` 同目录的 `.env` 文件里：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 应用在宿主机上的端口。设为 `127.0.0.1:3000` 则只接受本机连接，适合反向代理与应用部署在同一台主机的情况 |
| `OTP_SHARE_TAG` | `latest` | `ghcr.io/kadxy/otp-share` 的镜像标签 |

应用服务端读取的环境变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | HTTP 服务监听端口 |
| `HOSTNAME` | `0.0.0.0` | HTTP 服务绑定地址 |
| `REDIS_URL` | *（未设置）* | 可选的 Redis 连接地址。未设置或为空时自动使用内置 128 MB 内存存储；`compose.yaml` 中已设为 `redis://redis:6379` |

如果不使用 `compose.yaml`，但希望接入外部 Redis：

```bash
docker run -d -p 3000:3000 \
  -e REDIS_URL=redis://redis.example.internal:6379 \
  ghcr.io/kadxy/otp-share:latest
```

## 存储行为

临时链接支持两种存储模式，根据 `REDIS_URL` 自动切换：

### 内置内存模式（未设置 `REDIS_URL` 时默认启用）

- 零外部依赖，适合单容器、演示站或单文件二进制部署。
- 采用与 Redis 相同的紧凑 `OTP2` 二进制格式，内存上限为 128 MB，超限时优先淘汰最快过期的记录。
- 进程重启会清空所有有效临时链接，且状态不在多副本间共享。

### Redis 模式（设置 `REDIS_URL` 时启用，含 `compose.yaml`）

`compose.yaml` 自带的 Redis 服务被刻意设计为临时存储：

- 关闭了 RDB 快照和 AOF。
- `/data` 挂载为 16 MB 的 `tmpfs` 而不是磁盘卷，因此不会遗留匿名卷。
- Redis 的 `maxmemory` 设为 128 MB。这是 Redis 数据集的上限，而不是容器或进程的内存限制。
- 在内存紧张时，`volatile-ttl` 淘汰策略可能会在 TTL 到期前移除仍然有效的链接。

只重启应用容器不会影响有效链接；重启、替换或删除 Redis 容器则会清空所有链接。多个应用副本可以在负载均衡后共享同一个 Redis 实例。这套部署面向用完即弃的分享场景，不提供持久化存储或高可用。

## 生产环境与反向代理检查清单

- 公开对外提供服务前，先在前面终止 HTTPS。
- 如果反向代理与应用在同一台主机上，设置 `PORT=127.0.0.1:3000`，避免应用被直接访问。
- 将应用部署在域名根路径，例如 `https://otp.example.com/`。当前的客户端 URL 和 API 调用不支持挂载到 `/otp-share` 这样的子路径下。
- 通过 NTP 保持宿主机、容器和用户设备的时钟同步。浏览器端验证码使用设备时钟，`/api/code` 使用应用服务器时钟，临时链接则依赖发送方与服务器的时间一致。
- 对 `/api/code`、`/api/share`、`/api/share/*` 和 `/s/*` 绕过缓存。这些路由本身也会返回 `no-store` 响应头。
- 对 `/api/code` 的查询字符串做脱敏，避免使用会采集配置链接 fragment 或完整 URL 的客户端统计分析工具。
- 在 CDN 或反向代理层对 `/api/code` 和分享相关接口做限流。
- 在请求到达应用之前，把 `/api/share` 的请求体限制在 256 KiB 以内（已覆盖最极端 `7d / 15s / 8位` 的 ~210 KiB BCD+Base64 上传）。
- 不要把 Redis 端口暴露到公网。
- 配置链接和临时链接都是持有者凭据，没有基于账号的访问控制。

## 技术栈

- [Deno 2](https://deno.com/)（`Deno.serve` + `URLPattern`）运行时、测试运行器、Linter 与 `deno compile` 单二进制打包
- [Vite 6](https://vite.dev/)、React 19 与 TypeScript
- Tailwind CSS 4
- 零依赖 RFC 6238 TOTP 实现（`fast-totp.ts`，浏览器 Web Worker 与 `/api/code` 共用）
- 轻量内置中英文国际化
- 双模式临时链接存储：内置 128 MB TTL 内存存储（默认）+ 可选 Redis 7.4（`OTP2` 二进制 + `GETRANGE`）
- 多阶段 Alpine Docker 镜像（`denoland/deno:alpine`），由 GitHub Actions 构建并发布到 GHCR

## 参与贡献

提交 Pull Request 前，请先运行：

```bash
deno task check
deno task lint
deno task build
deno task test
```

CI 会对每个 Pull Request 运行类型检查、lint、单测/端到端测试并构建 amd64 和 arm64 镜像。只有 `main` 分支和发布标签才会推送镜像；推送后，CI 会在 amd64 和 arm64 runner 上用 `compose.yaml` 部署新镜像并做冒烟测试。

欢迎通过 [GitHub Issues](https://github.com/Kadxy/otp-share/issues) 报告问题或提出功能建议。

## 许可证

基于 MIT 许可证发布，详见 [LICENSE](LICENSE)。
