# AiEarnMoney 教程与会员网盘站（Cloudflare 免费方案）

完全零服务器成本，不占你 `192.238.237.28` 的任何内存，也不会动到 `sing-box`。

- **前端**：[public/index.html](file:///d:/代充/aiearnmoney-cf/public/index.html)（原生单文件，响应式 iOS 风格，含登录/注册、VIP 卡密兑换、网盘链接提取、管理后台）
- **后端**：[functions/api/[[path]].js](file:///d:/代充/aiearnmoney-cf/functions/api/%5B%5Bpath%5D%5D.js)（Cloudflare Pages Functions，零依赖，PBKDF2 密码哈希 + HMAC-SHA256 JWT + 原子卡密核销）
- **数据库**：Cloudflare D1（SQLite），表结构见 [schema.sql](file:///d:/代充/aiearnmoney-cf/schema.sql)，示例数据见 [schema_seed.sql](file:///d:/代充/aiearnmoney-cf/schema_seed.sql)

---

## 1. 上线前修改联系方式

打开 `public/index.html`，修改 `SITE_CONFIG`：

```js
const SITE_CONFIG = {
  payUrl: "https://pay.aiearnmoney.vip",
  wechat: "请替换为你的微信号",
  qq: "请替换为你的QQ号",
  xHandle: "@你的X用户名",
};
```

## 2. 一键部署到 Cloudflare（约 5 分钟）

在 PowerShell 进入 `d:\代充\aiearnmoney-cf`：

```powershell
# 1) 登录 Cloudflare（会弹出浏览器授权）
npx wrangler login

# 2) 创建免费 D1 数据库（把输出里的 database_id 填进 wrangler.toml）
npx wrangler d1 create aiearnmoney-db

# 3) 建表 + 导入示例教程与 2 个测试卡密
npx wrangler d1 execute aiearnmoney-db --remote --file=./schema.sql
npx wrangler d1 execute aiearnmoney-db --remote --file=./schema_seed.sql

# 4) 首次部署 Pages（会让你确认创建项目）
npx wrangler pages deploy public --project-name=aiearnmoney-tutorials
```

## 3. 配置两个环境变量（必做）

打开 Cloudflare Dashboard → **Workers & Pages → `aiearnmoney-tutorials` → Settings → Environment variables**，添加：

- `JWT_SECRET`：一串随机长字符串（如 32 位以上随机字母数字，类型选 Encrypt/Secret）
- `ADMIN_SETUP_KEY`：一次性初始化管理员密钥（创建好管理员后可删除）

然后回到 **Settings → Functions → D1 database bindings**，确认绑定名称为 `DB`，指向 `aiearnmoney-db`。

## 4. 绑定 `aiearnmoney.vip` 自定义域名

在 `aiearnmoney-tutorials` → **Custom domains → Set up a custom domain**，输入 `aiearnmoney.vip` 按提示在 Spaceship 配置解析（自动签发 HTTPS）。

## 5. 创建你自己的管理员账号（仅一次）

部署完成并配好环境变量后，执行一次：

```powershell
Invoke-RestMethod -Method Post `
  -Uri "https://aiearnmoney.vip/api/auth/setup-admin" `
  -ContentType "application/json" `
  -Body '{"setupKey":"你的ADMIN_SETUP_KEY","email":"你的邮箱","username":"admin","password":"你的强密码(>=8位)"}'
```

创建完成后，用该账号登录网站，右上角就会出现紫色的 **「管理」** 按钮：
- **教程与网盘管理**：新增/编辑/删除教程，填入你的真实夸克/百度/阿里云盘链接和提取码（只有 VIP 登录后才能提取到）。
- **VIP 卡密生成**：一键批量生成月度/季度/年度/永久 VIP 卡密，复制发给付款客户即可。

## 6. 代充站（`pay.aiearnmoney.vip`）怎么挂？

把原来的 [d:\代充\aiearnmoney-site](file:///d:/代充/aiearnmoney-site/README.md) 单独建一个 Pages 项目绑定 `pay.aiearnmoney.vip`，两个站互相导流、都是 0 服务器成本！

> **安全提醒**：`schema_seed.sql` 里预置的 `AIEM-VIP-DEMO-30D` 和 `AIEM-VIP-DEMO-PERM` 仅用于演示，正式上线前请删掉或兑换作废。
