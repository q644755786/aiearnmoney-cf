-- AiEarnMoney (aiearnmoney.vip) — Sample Seed Data (Safe to re-run with INSERT OR IGNORE)

INSERT OR IGNORE INTO categories (id, name, slug, sort) VALUES
  (1, 'Ai实战教程', 'ai-tutorials', 1),
  (2, 'Ai软件', 'ai-software', 2),
  (3, '出海实战', 'overseas-practice', 3),
  (4, 'Ai副业分享', 'ai-side-hustle', 4);

INSERT OR IGNORE INTO courses
  (id, category_id, title, description, cover_gradient_idx, price, is_vip_free, is_featured, featured_type, pan_type, pan_url, pan_code, author, view_count)
VALUES
  (1, 1, 'ChatGPT Plus / Claude / Gemini 从 0 到 1 实战手册',
   '覆盖日常提问框架、文档总结、数据分析、深度研究与常见封号避坑清单，附完整 PDF 与示例提示词包。',
   0, 29.9, 1, 1, 'BIG', '夸克网盘', 'https://pan.quark.cn/s/REPLACE_WITH_YOUR_LINK_1', '8888', 'AiEarnMoney', 1240),
  (2, 2, 'Cursor + AI 编程提效：10 年程序员的实战工作流',
   '从规则配置、上下文管理到前后端项目快速交付，含真实项目模板与 Prompt 模板。',
   1, 39.9, 1, 1, 'SMALL', '百度网盘', 'https://pan.baidu.com/s/REPLACE_WITH_YOUR_LINK_2', 'ai88', 'AiEarnMoney', 892),
  (3, 1, '高转化爆款提示词合集（持续更新 200+ 条）',
   '按写作、代码、翻译、商业分析、社交媒体运营分类整理，开箱即用。',
   2, 19.9, 1, 1, 'SMALL', '夸克网盘', 'https://pan.quark.cn/s/REPLACE_WITH_YOUR_LINK_3', '6666', 'AiEarnMoney', 756),
  (4, 3, 'X (Twitter) 程序员冷启动与引流 SOP',
   '账号定位、主页三件套、选题库与日常互动节奏，附 30 天内容日历表格。',
   3, 29.9, 1, 1, 'SMALL', '阿里云盘', 'https://www.alipan.com/s/REPLACE_WITH_YOUR_LINK_4', 'x123', 'AiEarnMoney', 643),
  (5, 4, 'AI 工具站 / 信息差变现全流程拆解',
   '从选品、低成本建站、域名部署到私域承接，适合个人开发者低门槛起步。',
   4, 49.9, 1, 1, 'SMALL', '百度网盘', 'https://pan.baidu.com/s/REPLACE_WITH_YOUR_LINK_5', 'vip9', 'AiEarnMoney', 531),
  (6, 1, 'AI 订阅防坑指南：卡充 / 直充 / 成品号怎么选',
   '免费公开指南！帮你分清官方直充、成品号、代充与常见低价引流套路。',
   5, 0.0, 0, 0, 'NONE', '夸克网盘', '', '', 'AiEarnMoney', 1520),
  (7, 2, '自动化工作流模板包（Make / n8n / Dify）',
   '一键导入的 15 套自动化脚本模板，覆盖情报抓取、内容改写与自动排版。',
   6, 39.9, 1, 0, 'NONE', '夸克网盘', 'https://pan.quark.cn/s/REPLACE_WITH_YOUR_LINK_7', 'auto', 'AiEarnMoney', 418),
  (8, 3, 'Cloudflare 免费全家桶部署指南（Pages + Workers + D1）',
   '零服务器成本上线会员站、API 接口与数据库的完整实操笔记与配置模板。',
   7, 19.9, 1, 0, 'NONE', '百度网盘', 'https://pan.baidu.com/s/REPLACE_WITH_YOUR_LINK_8', 'cf88', 'AiEarnMoney', 367);

-- 预置 2 个演示卡密（上线前请在后台或 SQL 中删除/替换）
INSERT OR IGNORE INTO redeem_codes (code, plan_name, duration_days) VALUES
  ('AIEM-VIP-DEMO-30D', '月度VIP', 30),
  ('AIEM-VIP-DEMO-PERM', '永久VIP', 0);
