# PRD Writing Kit — 产品文档写作规范（Antigravity Skill）

这是一套面向产品经理的 **Antigravity 写作与审查 Skill**，用来让 AI 稳定产出**白话易懂、结构清晰、无重复扯皮、贴合公司大需求模板**的 PRD 与产品文档。

本工具包**只包含通用写作方法与公司模板骨架，不含任何具体产品业务规则**。

---

## 1 分钟安装与配置

### 第 1 步：放进你的 Antigravity Skill 目录
二选一即可：
- **全局生效（推荐，所有项目都能用）**：把整个 `prd-writing-kit/` 文件夹复制到你的 `~/.gemini/config/skills/` 目录下（最终路径为 `~/.gemini/config/skills/prd-writing-kit/SKILL.md`）。
- **仅单个项目生效**：把整个 `prd-writing-kit/` 文件夹复制到你的需求仓库根目录的 `.agents/skills/` 下。

### 第 2 步：修改你的个人配置（唯一需要改的文件）
打开 [references/my-config.md](references/my-config.md)，花 2 分钟填上你自己的信息：
1. 修订表默认修订人姓名；
2. 你的默认交付版本要求（如果不需要默认值可留空）；
3. 你负责的产品正式名称、术语约定与禁用简称；
4. 你习惯的本地交付与图片命名方式（默认已配置好防 Antigravity 预览乱码的纯英文图片名规范）。

> **重要隔离提示**：`prd-writing-kit` 只管“文档怎么写清楚”。你负责产品的具体业务规则、老功能基线、历史决策请放在你自己的项目目录（如项目的 `docs/` 或 `AGENTS.md`）里，不要混写进这个 Skill。

---

## 5 分钟快速验真（推荐装完立刻试一次）

重启或新开一个 Antigravity 对话，随便找一份你以前写过的旧 PRD（或一段零散的会议纪要/需求想法），对它说：

- **试审查**：“用 `prd-writing-kit` 帮我按规范只读审查这份 PRD，指出哪里难懂、重复或有规则缺口（先别改文件）。”
- **试起稿**：“用 `prd-writing-kit` 帮我把下面这些零散需求整理成一份规范的需求主 MD。”

如果 AI 主动按“白话三层表达、图文前置、标准模板骨架、去重、两遍回读”输出，并套用了你在 `my-config.md` 里填的姓名与术语，就说明生效成功。

---

## 目录结构与后续升级

```text
prd-writing-kit/
├── SKILL.md                       # Skill 入口与 4 步工作流
├── README.md                      # 本安装与使用说明
└── references/
    ├── writing-principles.md      # 通用表达规范、专项场景与常见雷区正反对照
    ├── prd-structure.md           # 公司大需求模板骨架、复杂度两档判定、防冗余与保关键锚点、7 种业务写法
    ├── review-checklist.md        # 分级自审、8 类专项审查视角与标点编号复查
    └── my-config.md               # 【你唯一需要维护的文件】个人默认值与产品术语
```

以后收到新版写作规范更新包时，只需覆盖 `SKILL.md` 与前 3 个通用参考文件，**保留你自己的 `references/my-config.md` 不动**，即可无痛升级。
