# 贡献指南 (Contributing to AgentCD-CN)

非常欢迎你为 **AgentCD-CN** 贡献代码、新增国内 AI 助手适配器或反馈本地日志格式变更！

## 隐私红线（必须遵守）

所有适配器必须严格遵循以下原则：
1. **只读本地日志**：仅读取客户端已经写入磁盘的会话/追踪/用量文件。
2. **零凭据触碰**：严禁读取 `.credentials`、Cookie、API Key、OAuth Token、登录密码或加密钱包。
3. **零外发网络请求**：严禁调用厂商远程用量接口或上报任何遥测数据。
4. **诚实标注精度**：无官方服务端 Token 字段时，必须将 `precision` 设为 `"estimated"`，绝不伪造精确数字。

## 如何新增一个国内 AI 助手适配器

只需 3 步（约 30~60 行 TypeScript）：

1. 在 `src/core/types.ts` 的 `SourceId` 联合类型中添加新助手 ID。
2. 在 `src/core/adapters/` 下新增适配器文件，实现 `AssistantAdapter` 接口（返回 `AdapterResult`）。
3. 在 `src/core/scanner.ts` 的 `ALL_ADAPTERS` 数组中注册该适配器，并在 `tests/adapters.test.mjs` 中补充脱敏测试样例。

## 本地验证命令

```bash
npm run typecheck
npm run build
npm test
```
