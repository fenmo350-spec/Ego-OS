# ⚡ EgoOS — 隐私优先的多巴胺个人成长系统

> **Local-First · BYOK (Bring Your Own Key) · Zero-Build PWA**  
> 一个把**隐私脱敏反思、FSRS 微技能复习、VLM 饮食脑雾预警、语义降噪资讯**整合在一起的个人微成长工作台。

---

## 🎯 为什么做 EgoOS？（产品设计思考）

传统的个人成长工具生态往往存在两个痛点：
1. **高摩擦导致习惯流产**：记日记、学技能、记饮食、看资讯分散在 4 个 App 中，繁琐的录入消耗意志力，多数人两周内弃用。
2. **公有云 AI 隐私顾虑**：把职场吐槽、人际矛盾、个人健康直接发给云端大模型，缺乏数据主权与隐私隔离。

**EgoOS 的解法**：用**零后端 PWA + 端侧实时脱敏 + FSRS 确定性调度 + 弹性连胜激励**，把碎片化成长闭环压缩到每天 3~5 分钟，并让所有原始数据 100% 留在你自己的设备中。

---

## 🏗️ 系统架构

```mermaid
flowchart LR
    U[用户输入: 复盘 / 拍照 / 笔记 / 资讯] --> L1[本地隐私脱敏层\n正则 + 自定义词典打码]
    U --> L2[本地存储层\nIndexedDB + JSON 备份]
    L1 -->|仅脱敏文本| LLM[BYOK 大模型 / 本地 Ollama\n苏格拉底追问 · VLM识图 · 制卡]
    LLM --> L2
    L2 --> FSRS[FSRS 记忆调度引擎]
    L2 --> INS[跨维统计洞察\n饮食 GI vs 午后精力]
```

---

## ✨ 核心功能模块

1. **🛡️ 双轨脱敏反思仓**：输入日记时在浏览器本地实时将人名（含自定义词典与称谓）、机构、手机号、邮箱、金额替换为 `[PERSON_1]` / `[ORG_1]` 等占位符，脱敏预览可见后再调用大模型进行**苏格拉底式追问**（拒绝空洞安慰），原文 100% 留在本地 IndexedDB。
2. **🧩 3 分钟微技能通关（FSRS 调度）**：内置开源 FSRS 幂律遗忘曲线算法 $R(t, S) = (1 + f \cdot t / S)^{-0.5}$，按钮直接预览下次复习间隔；支持从任何笔记、反思或资讯一键生成实战情境题。
3. **🥑 饮食与精力感知**：自然语言或拍照上传餐食（前端自动压缩并预览），调用多模态大模型（VLM）估算营养区间与午后“脑雾”风险，配合首页 1 秒钟精力自评追踪关联。
4. **🛑 降噪资讯网**：支持自定义负向屏蔽词与文章粘贴提炼，自动拦截娱乐八卦、情绪煽动与营销软文（可展开查看被拦截内容及原因），只保留 30 秒核心事实与批判性反方思考。
5. **🎯 开箱即用体验**：支持首页一键**「加载 7 天示例数据体验」**，以及设置页一键填入 **DeepSeek / OpenAI / 硅基流动 / 本地 Ollama** 预设与连接测试。

---

## 🚀 快速开始

### 方式一：本地一键运行
需要安装 [Node.js](https://nodejs.org/)（v18+）：
```bash
git clone https://github.com/<your-username>/EgoOS.git
cd EgoOS
node server.mjs
```
浏览器访问 `http://127.0.0.1:4173`（Windows 用户可直接双击 `start.bat`）。

### 方式二：零成本部署到 GitHub Pages
仓库已内置 [`.github/workflows/pages.yml`](./.github/workflows/pages.yml)：
1. 将代码推送到 GitHub 的 `main` 分支。
2. 在仓库 **Settings → Pages → Build and deployment** 中，将 Source 改为 **GitHub Actions**。
3. 部署完成后即可通过 `https://<your-username>.github.io/EgoOS/` 访问，并支持在手机浏览器「添加到主屏幕」作为 PWA 离线使用。

---

## 🧪 运行单元测试
```bash
node --test tests/*.test.js
```

## 📄 License
[MIT](./LICENSE)
