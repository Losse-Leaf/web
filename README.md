# 《散页》 · Loose Leaf Web Client

> **Digital Atelier & Living Archive · 线上公开画廊与生活时间流**
>
> 组织主页: [https://github.com/Losse-Leaf](https://github.com/Losse-Leaf)  
> 线上展厅: [https://leaf.starryheavens.uk](https://leaf.starryheavens.uk)  
> 后端核心: [https://github.com/Losse-Leaf/backend](https://github.com/Losse-Leaf/backend)

---

## 项目概览

《散页》Web 端是面向公众与主理人的数字生活档案展厅与全平台管理中枢。整体排版遵循纸本印刷出版物与银盐暗房美学，追求极简、克制与呼吸感。

- **核心技术**：Vue 3 + Vite + TypeScript + Tailwind CSS
- **排版字体**：Newsreader（电影级衬线体）+ JetBrains Mono（等宽数字刻度）+ Plus Jakarta Sans
- **视觉特性**：
  - 纯原生 SVG 纸张微噪点覆盖（0 外部网络请求）
  - 胶片暗房装裱底片框 (`.film-frame`) 与全屏沉浸灯箱 (`EditorialLightbox`)
  - 全自研纸本档案表单控件（`PaperSelect` 纸签下拉菜单、`PaperDatePicker` 印章日历选择器）
  - 岁月留白刻度与支出大地光谱细线条
- **核心板块与能力**：
  - **时间流 (Life Stream)**：多态内容排版（日常/摄影/旅途/静物/影像/心愿）、多图沉浸灯箱 (`EditorialLightbox`)、年度生活年鉴 (`AlmanacModal`)、全局即时检索 (`SearchModal`)
  - **记账与资产 (Bookkeeping)**：按日汇聚流水、自然语义极速记账 (`QuickLedgerBar`)、月内关键词/类型检索与年月快速跳转、软删 5 秒撤销与全局 Toast (`ToastHost`)、多币种汇率实时换算、分期渠道与分类词典 CRUD
  - **心愿单 (Wishlist)**：种草中 / 已圆梦 / 已拔草三态闭环，支持圆梦时联动生成伴生账目与散页手记
  - **受信任设备与灾备中枢**：Vesper Auth 通行证登入与局域网配对二维码签发、在线重命名/吊销设备、存储与公开模块配置
  - **本地增量同步 (`archiveDb.ts`)**：IndexedDB 持久化档案与账本快照，配合 `?since=&include_deleted=true`（仅管理员）增量游标与过期媒体签名自动换签实现瞬时首屏渲染与墓碑对齐

---

## 本地开发与验证

```bash
cd web
npm install

# 1. 启动开发服务器 (默认端口 5174，自动反代至后端 8088 端口)
npm run dev

# 2. 运行单元与契约测试（Node Test Runner）
npm test

# 3. TypeScript 类型检查与生产打包
npm run build
```

详细设计与规范参见 [`docs/web.md`](https://github.com/Losse-Leaf/docs/blob/main/web.md) 与 [`docs/backlog.md`](https://github.com/Losse-Leaf/docs/blob/main/backlog.md)。
