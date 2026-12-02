---
title: '69 分钟交付 21,000 行代码：拆解 Matt Pocock 全流程 AI 工程实战'
description: '深度拆解 Matt Pocock 用 mattpocock/skills 从零交付 21,000 行真实功能的 69 分钟全流程：两头高杠杆的人机分工、grilling 中途后台派发 prototype sub-agent 的真实机制、Smart Zone 上下文压缩、Stacked Diffs 与棘轮 Lint，以及 /retro 复盘与“注释即遮羞布”审计。'
date: '2026-12-03T02:40:00+08:00'
draft: false
tags:
  - AI Coding
  - Agent
  - Skills
  - Workflow
  - Domain Modeling
  - Retro
categories:
  - AI Engineering
comments: false
sidebar:
  enable: true
  toc: true
  relatedPosts: true
---

如果你读过 `mattpocock/skills` 的文档，大概率会有一个疑问：这套由几十个 Markdown 文件组成的 Skill 体系，在真实的大中型功能开发里跑起来到底长什么样？

在 69 分钟的端到端实战录像 [Watch me ship a 21,000-line feature with mattpocock/skills](https://www.youtube.com/watch?v=jVBlkOF8sHk) 里，Matt Pocock 在 Claude Code + Opus（medium effort）环境下，不跳步、不美颜，现场为自己的 Course Video Manager（CVM）交付了一个 **21,000 行代码**的新功能——把原本“切去 TLDraw 流程图视图手动截图 → 切回缩略图编辑器粘贴 → 抠图对齐 → 错了重截”的繁琐流程，彻底重构为“在缩略图画布里把人脸 cutout 与 TLDraw 流程图原位（in place）同画布编辑”。

这期视频最有价值的地方，不是看 Agent 写了多少行代码，而是看清 Matt 贯穿全程的核心判断：**在 AI 工程里，人类工程师最高杠杆的投入不在中间写代码，而在“哑铃”的两头——开头的深度对齐（`grilling` + `domain-modeling` + `prototype`）与结尾的系统进化（`Human Review` + `retro`）。** 中间几万行代码的落地，反而是最适合交给 Agent 离开键盘（AFK）按轨道跑完的部分。

> [!tip] 延伸阅读与阅读方式
> 本文在关键节点都标注了原视频时间戳（如 `14:40`），方便你按图索骥回看现场操作。如果你想先系统了解 `grilling` 自身的 `design tree`、非阻塞 `frontier` 与上下文卫生设计，建议配合上一篇 [拆解 grilling Skill：Design Tree、非阻塞 Sub-agent 与完整工程联动](/blog/grilling-skill-architecture/) 一起阅读。

```mermaid
flowchart LR
    subgraph Left["高杠杆左端 · 强 HITL（约前 45 分钟）"]
        direction TB
        A1["/grill-with-docs<br/>对齐 Why · 敲定领域语言与 ADR"]
        A2["后台 /prototype + 浏览器试玩<br/>用真实手感锁死 UI 形态"]
        A3["/to-spec + /to-tickets<br/>47 条 User Stories · 9 张带依赖子票"]
        A1 --> A2 --> A3
    end

    subgraph Mid["低干预中段 · 纯 AFK（45–60 分钟）"]
        direction TB
        B1["手动 /compact 回到 Smart Zone"]
        B2["/implement-spec 并行实施<br/>多 Worktree + TDD + 自动 Code Review"]
        B3["交付 21,000 行代码草稿 PR"]
        B1 --> B2 --> B3
    end

    subgraph Right["高杠杆右端 · 强 HITL（约后 20 分钟）"]
        direction TB
        C1["拆分为 7 个 Stacked Diffs<br/>6 个 Two-way doors + 1 个 One-way door"]
        C2["Human Review 审查工程系统<br/>12 条聚焦坏味道与棘轮规则的评论"]
        C3["/retro 复盘 ~30 份日志 + 注释审计<br/>产出 ~20 个仓库与 Skill 进化 Issue"]
        C1 --> C2 --> C3
    end

    Left -->|"把决策空间压缩到近乎为零"| Mid
    Mid -->|"产出结果作为系统体检样本"| Right
    Right -.->|"Lint · ADR · 文档 · Skill 升级反哺下一轮"| Left
```

---

## 一、前置对齐的艺术：`grill-with-docs`、领域语言与切斯特顿的栅栏

视频从 `03:08` 开始，Matt 先展示了自己每次开工前的入口决策树：先估算目标 `diff` 的体量。极小改动直接 one-shot，不必搞前置仪式；一旦确认改动不小，优先从 `/grill-with-docs` 起手，而不是一上来就开重型的 `/wayfinder`——因为如果聊着聊着发现大到装不进单次会话，随时可以 bail out 切去 `/wayfinder`，反之则省去了多会话编排的开销。

真正进入访谈后，有四个细节直接决定了这次 21,000 行代码为什么能一气呵成。

### 1. 给 Agent `Why`（痛点），不要给 `What`（写死方案）

`04:43` 时，Matt 用语音把需求口述给 Agent，整段话的核心全在讲**痛点（rigmarole）**：在流程图视图和缩略图编辑器之间来回切换截图很烦，稍微对不齐就得重截；他想要的是在缩略图场景里直接把流程图画在自己脸旁边，并且明确摊牌——“UI 上该怎么处理、长什么样，我完全没头绪”。

他在 `05:45` 专门点破了这种提法的用意：**给 Agent `Why`，它会被授权成为共同设计者，主动探索更优解；一上来就给死板的 `What`（“给我做个 X 按钮配 Y 弹窗”），Agent 只会机械照搬，你反而丢掉了它最具创造力的设计空间。**

### 2. 560 行 `GLOSSARY.md` 与切斯特顿的栅栏（Chesterton's Fence）

视频前 25 分钟，Matt 花了看似“奢侈”的精力在反复抠词。很多人觉得这太有仪式感、太慢，但在 `10:23` 展开仓库里那份 **560 行**的 `GLOSSARY.md` 后，原因立刻明了：

CVM 里已经有一套成熟的流程图概念体系：

- **`diagram`**：随课程片段演变的一组快照集合；
- **`diagram snapshot`**：某段 clip 拍摄瞬间定格下来的只读拷贝；
- **`active diagram`**：作者当下正在编辑的画布；
- **`preserved snapshot`**：即使没有任何 clip 引用，也依然保留在 `diagram` 时间线里的快照。

当 Agent 追问“缩略图里的图算不算一个真正的 `diagram`”时，双方讨论的根本不是咬文嚼字，而是**新功能要长在已有数据模型的什么位置上**（`19:43`：“一旦语言定下来，数据库表名、外键引用、模块边界几乎就自动长出来了”）。

在 `16:25`，主 Agent 主动翻出历史文件 `ADR 003`（_Diagrams as first-class entities with per-clip snapshots_）。Matt 借此引出了经典的 **Chesterton's Fence（切斯特顿的栅栏）** 原则：

> 如果路中央立着一道栅栏，轻率的改革者会说“我看不出它有什么用，拆了吧”；明智的改革者会说“既然你还看不出它为什么存在，我就绝不允许你拆掉它——先搞明白当年为何立起这道栅栏，再谈要不要改”。

在 AI 协作的代码库里，`GLOSSARY.md` 和源码只描述了“**系统现在长什么样**”，而 **ADR（Architecture Decision Records）** 记录的是“**当年为什么立这道栅栏**”。没有 ADR，Agent 在触碰成熟老模块时只能靠猜，极易顺手拆掉关键不变量；而认真维护 ADR，本质上是在为未来每一次 `grilling` 充值上下文质量（`22:10`）。

### 3. Scenario Testing 实录：如何敲定 `thumbnail diagram` 并消灭 `component` 撞名

到 `20:53` 时出现了一个非常真实的插曲：主 Agent 没等 Matt 点头，就擅自把新概念命名为 `thumbnail drawing` 写进了 `GLOSSARY.md` 和新建的 ADR。Matt 当场叫停——一方面反感 `drawing` 与 `diagram` 在直觉上互相打架，另一方面追问 Agent 为何不先征询意见就直接落盘 ADR（按 `domain-modeling` 规范，ADR 必须同时满足“难逆转、缺上下文令人困惑、真实权衡结果”三条件且应克制提议）。

为了把命名彻底聊透，Matt 在 `22:37` 要求 Agent 做一次 **Scenario Testing（场景测试表）**：把 `thumbnail diagram snapshot`、`thumbnail diagram` 和 `thumbnail scene` 三个候选词放进同一组日常工作语句里逐条压力测试：

| 候选名称 | 真实场景压力测试的表现 | 致命硬伤 |
| --- | --- | --- |
| `thumbnail diagram snapshot` | “我在 `thumbnail diagram snapshot` 里拖了一个箭头” | 违背已有定义（`snapshot` 是不可变定格副本），且口语太啰嗦 |
| `thumbnail scene` | 技术逻辑上几乎每一行测试场景都打满了对勾 | **不是人会脱口而出的词**（把代码词塞进了领域语言），且搜索 `GLOSSARY.md` 发现项目别处已占用 `scene` |
| `thumbnail diagram` | 最贴合 Matt 的真实心智模型，日常交流自然顺口 | 唯一风险：容易让人误以为它是主时间线里 `diagram` 的一种 |

最终拍板非常精彩（`24:58`）：**放弃技术上“最工整”但反直觉的 `thumbnail scene`，选用最上口的 `thumbnail diagram`，同时用一份专门的 ADR（`ADR 060`）把边界钉死——“它叫 `thumbnail diagram`，但它独立于主 `diagram` 时间线存储，仅通过可空字段 `startedFromSnapshot` 记录拷贝来源以保证无损溯源（not lossy）”。**

顺着同一套领域语言体检，Matt 在 `27:50` 又当场抓出一个隐藏多年的命名冲突：原词汇表里把可复用流程图元素直接叫 `component`，结果讨论“抽一个共享 React component 来渲染 component 列表”时直接卡壳。当场拍板全部加前缀改名为 **`diagram component`**。紧接着，围绕 `not lossy` 原则，双方顺藤摸瓜敲定了缩略图改用**软删除（soft delete / archive）**、抽取**单一共享流程图编辑器**（避免两套 editor 制造体验割裂），以及**双向跨搜索**（在流程图演练场搜历史缩略图，在缩略图编辑器搜历史流程图与快照）。

### 4. 驾驭 Grilling 的节奏控制术

很多人怕 `grilling` 问个没完、动辄几百轮。视频里 Matt 演示了三招极其好用的节奏手柄：

1. **你才是驾驶者，不是受审者（`14:20`）**：随时可以叫停，觉得够清楚了就直接推进下一步；
2. **遇死结缩紧带宽，打通后立刻放宽**：在 `15:45` 面对“到底混不混用现有 `diagram/snapshot` 模型”这个全篇最难的分叉口时，Matt 主动收窄节奏——**“现在先只聚焦这一题，一次只问我一个问题，直到我说可以放开”**；等核心模型和命名在 `25:36` 尘埃落定，立刻切回高速档——**“核心已经摸清了，现在放开，一次抛多个问题吧”**；
3. **识别对齐完成的体感信号（`38:44`）**：当提问推进到 Q34–Q38，你发现自己连续五题只需要回复 `"yes / I agree"` 时，说明 Agent 已经完全吸收了你的偏好与权衡标准，开始像你一样做判断——这就是 `grilling` 即将收尾的可靠信号。

---

## 二、重点深挖：为什么主 Agent 会在 Grilling 中途派后台 Sub-agent 做原型？

如果你看过上一篇 [拆解 grilling Skill](/blog/grilling-skill-architecture/)，看到视频 `14:40` 这一幕时很可能会愣一下：

> 不是说 `grilling` 阶段严格只做决策、不动手写代码，而且 `ask-matt` 的文档里也写过 `/prototype` 走的是 `/handoff` ⇄ 独立新会话吗？为什么视频里主 Agent 会在 `grilling` 才聊到一半时，直接把“写 3 套 UI 原型”派给了一个后台 `sub-agent`？

这恰恰是整段视频最值得拆解的架构细节。先把真实时间线原原本本还原出来：

- **`09:25`（Q7）**：主 Agent 问“原位编辑是不是把实时 TLDraw 画布裁进缩略图框里”。Matt 担心空间太局促、操作憋屈，**主动提出**“这里可能要做几个原型试试看”；
- **`12:50`（Q11）**：主 Agent 在下一轮把“做几套不同编辑表面的 UI 原型”正式列成一道决策题，列出候选方案并征求批准，Matt 回复 `"Q11 yes"`；
- **`14:40`**：在顺手更新完 `GLOSSARY.md` 的缩略图词条后，主 Agent 立刻派发一个 **`Backgrounded agent`**（后台 `sub-agent`）去跑 `prototype` Skill 的 UI 分支，在同一路由下构建 A/B/C 三套风格迥异的可切换变体；
- **`14:40`–`33:13`**：主会话**一秒没停**。在后台默默敲原型代码的近 19 分钟里，Matt 和主 Agent 并发完成了最烧脑的领域建模、`ADR 060`、Scenario Testing 以及 Q14–Q29 全部业务边界决策；
- **`33:13`**：后台原型就绪，Matt 切到浏览器亲自试玩——**Variant A**（画布集成 + 鼠标移入时触发 `ghost face` 隐去手部遮挡）一眼命中；**Variant B**（画布内人脸过大+左侧丑栏）和 **Variant C**（左右分屏盲对齐手指）当场淘汰。Matt 感叹：“**做出你不喜欢的原型，往往比做出喜欢的更能帮 Agent 看懂你真正要什么**”（`13:28`）；
- **`36:15`**：Matt 给出精准反馈（砍掉 B/C，把 A 嵌进真实缩略图页面，调低人脸左右拖拽灵敏度，把预览挪到底部，补齐 `diagram component` 搜索，把移动/重拍人脸接入 TLDraw 原生 `undo history`，并排查导出预览右侧白边），主 Agent 将修订指令发回原型 `sub-agent` 继续迭代；
- **`37:21`–`42:29`**：试玩第二版原型，还原度已极高；原以为的白边 bug 经浏览器逐像素采样排查，最终定位为 Windows 125% 系统缩放下 Chrome 缩略绘制 120px 宽预览图的子像素边缘伪影，并非真正导出缺陷。

把前后两段双轨并发画在一张时序图里，全貌一目了然：

```mermaid
sequenceDiagram
    participant H as Matt（HITL 决策与品味）
    participant M as 主 Agent（grilling / 编排）
    participant P as 后台 Prototype Sub-agent
    participant I as /implement-spec 实施集群
    participant G as 后台 Merge Sub-agent

    H->>M: 04:43 /grill-with-docs 抛出痛点（Why）
    H->>M: 09:25 Q7 提出需要原型 · 12:50 Q11 正式批准
    M-->>P: 14:40 派发后台任务：构建 UI 变体 A / B / C
    par 前半程双轨并发（14:40–33:13）
        H->>M: 推进领域语言 · ADR 060 · Scenario Testing · Q14–Q29
    and
        P->>P: 在抛弃分支独立编写 A / B / C 原型代码
    end
    P-->>M: 原型就绪（可 URL 参数切换）
    H->>H: 33:13 浏览器试玩：选 A 弃 B/C，提修订意见
    M-->>P: 36:15 派回迭代（嵌真实页 · 查白边）
    P-->>M: 42:29 第二版就绪 + 白边根因确认
    H->>M: 43:05 /to-spec → /to-tickets → 手动 /compact
    M-->>I: 47:15 /implement-spec（AFK 45–60 分钟并发实施 + Code Review）
    I-->>M: 产出 21,000 行 PR → 拆为 7 个 Stacked Diffs
    H->>H: 51:30 Human Review，留 12 条系统治理评论
    H->>M: 57:50 手动 /compact，启动收尾双轨
    M-->>G: 后台按序等 CI 合并全部 7 个 PR
    par 后半程双轨并发（58:11–1:05:58）
        H->>M: 运行 /retro（扫 ~30 份日志 + 12 条评论）+ 注释激进审计
    and
        G->>G: 等待 CI 检查逐个合入生产
    end
    G-->>H: 1:05:58 全部合入生产，现场实测交付
```

### 从机制上拆解：这和文档里的 `/handoff` ⇄ `/prototype` 矛盾吗？

答案是**完全不矛盾，反而是同一套原则在真实工程里的灵活落位**。拆开看有三层原因：

1. **它没有破坏 `grilling`“不动正式代码”的纪律**：打开 `prototype/SKILL.md` 的第一句话——*"A prototype is throwaway code that answers a question"*。这里写的既不是生产代码、也不进主干、更没有持久化和测试，而是**为了回答 Q7/Q11“手感与布局怎么定”而造的一次性探针**。最终只留一条 `prototype/` 抛弃分支的引用挂在 Spec 上当作一手参考。
2. **Skill 权限机制允许模型在授权后直接调起**：核对仓库里各 Skill 的 frontmatter 就会发现，`/to-spec`、`/implement-spec`、`/retro` 都显式声明了 `disable-model-invocation: true`（强制必须由人输入斜杠命令触发，视频 `43:05` Matt 甚至吐槽了 Claude Code 必须把 `/to-spec` 写在输入框最开头）；而 `prototype/SKILL.md` **并没有** `disable-model-invocation: true`。也就是说，一旦用户在 Q11 明确批准，主 Agent 合法地具备直接调用 `prototype` 并后台派发的能力。
3. **被异步后台化的只是“纯编码等待期”，HITL 一秒都没省**：回顾 `ask-matt/PHASE-BOUNDARIES.md` 的核心判据——**AFK 且范围收口走 `sub-agent`，需要人实时交互走 `/handoff` 独立会话**。一次 UI 原型其实天然包含两半：**写三套变体代码的那十几分钟不需要人实时盯着（纯 AFK），真正需要人在环里的是跑起来之后的浏览器试玩与拍板（强 HITL）**。主 Agent 把前半段纯构建异步化，让你在同一时间把领域模型和 Q14–Q29 聊完；等代码跑起来，交互体验与裁决权依然 100% 留在人手里。相比之下，如果原型中途需要反复边改边聊、或者跨目录/跨工具链，则依然适合用 `/handoff` 切去独立会话。

> [!warning] Matt 现场指出的反面教训（`39:51`）
> 在排查右侧白边 bug 时，主 Agent 偷了个懒——它没有新开一个干净上下文的 `sub-agent`，而是把之前已经累积到 **260k tokens** 的旧原型 `sub-agent` 又拽出来继续查。Matt 当场提醒：这个 sub-agent 此时已经深陷 `dumb zone`，更优做法应该是**把明确复现步骤交给一个全新上下文的诊断 `sub-agent`**。哪怕后来它侥幸查出了真相，这个上下文复用习惯依然值得引以为戒。

---

## 三、Smart Zone、手动 `/compact` 与把决策空间压到零

借着那个 260k tokens 的 sub-agent，Matt 在 `40:15` 停下来系统讲透了 **Smart Zone vs Dumb Zone**（概念源自 HumanLayer 出身、现任职 Factory 的 Dex Horthy）以及他在大需求上的上下文操作手法。

### 1. 为什么过了 ~150k tokens 模型会变“钝”？

核心原因不是 token 数量线性变多，而是每个 token 都需要和窗口里其他所有 token 维持注意力关系——**关系数量按平方级（$O(n^2)$）膨胀**，模型要从噪音里捞出信号的难度呈指数级上升。

Matt 也更新了这个概念在新一代强模型上的判断（`41:26`）：

- **上一代模型（如 Sonnet 3.5）**：跨过 80k–120k 会直接爆发明显的事实性幻觉；
- **新一代强模型**：`dumb zone` 不一定表现为胡说八道，而是表现为**代码与推理质量的软性劣化**，叠加**极其肉痛的经济账**——在 750k 上下文里运行，一旦 Prompt Cache 失效过期，前面所有历史 token 都要重新跑一遍、重新计费。

因此，尽量留在 `smart zone` 已经从“防幻觉的生存底线”，变成了**质量与成本的双重最优化策略**。

### 2. `/to-spec` → `/to-tickets` → 手动 `/compact` 的黄金动作

在 `43:05` 确认全部设计收敛后，Matt 没有直接让当前臃肿的会话开始写代码，而是走了极其利落的三步：

1. **`/to-spec` 沉淀目的地文档**：先确认测试接缝（testing seams）——他特别称赞了自己代码库里现成的 `reducer` 架构，因为把状态收敛在纯 reducer 里极便于 Agent 扩展与测试。随后生成一份厚实的 GitHub Issue，包含 **47 条 User Stories**、完整实现决策、Out of Scope 清单，以及**指向本地原型分支的上下文指针**；
2. **`/to-tickets` 拆出带依赖图的任务票**：一次性拆成 **9 张带阻塞边（blocking edges）的子票**。非常漂亮的一点是，第一张票自动规划成了一个 **pre-factor（前置重构）**——先把现有的流程图编辑器抽成共享组件，为后面多张票并行铺路；
3. **在阶段边界立刻手动 `/compact`（`46:28`）**：Matt 坦言自己依然不太信任 `auto-compact`，因为自动触发的时机经常在任务半路突袭，一刀把关键推理切没了。但**在刚刚把整场对话完整物化成外部文档（`GLOSSARY.md` + `ADR 060` + 原型分支 + 47 条 Spec + 9 张子票）的这一刻，手动 `/compact` 几乎是零风险、近乎免费的**——花一分钟，上下文瞬间回到清爽的起跑线。

### 3. 把 Agent 的决策空间压到接近于零，再安心 AFK

在 `45:34`，Matt 说出了整场实战最值得刻在墙上的一句话：

> **“每当你把哪怕一点模糊的决策空间留给 Agent，它就多了一分做出坏决定的概率。给它的选项越多，它选错的几率就越大。”**

此时此刻，`GLOSSARY.md` 定死了词汇，`ADR 060` 定死了数据边界，本地原型分支定死了 UI 细节，47 条 User Stories 与 9 张子票定死了验收标准和实施顺序。于是 `47:15` 他直接输入 `/implement-spec`，看着主 Agent 瞬间并行拉起首批 3 张无阻塞的子票（各自在独立 worktree 里按 TDD 推进），然后彻底离开键盘 **45–60 分钟**。

等他回到座位（`48:10`），一个 **21,000 行代码**的 PR 已经躺在 GitHub 上，而且 `/implement-spec` 末尾自带的两轴 `/code-review`（分别审查 Standards 与 Spec）已经提前跑完，抓出 1 处硬违规和几处 scope creep，正自动派发修复 sub-agent 收口。

---

## 四、Stacked Diffs 与 Human Review 的范式转移

面对 21,000 行巨型 PR，Matt 在 `48:43` 刻意做了一次“假装这是百万用户生产系统”的演练，演示了后半程最关键的工程纪律。

### 1. 用 7 个 Stacked Diffs 把单向门拆成一串双向门

他让 Agent 参照 `pr` Skill 里 **Two-way door（双向门）** 与 **One-way door（单向门）** 的定义，把大 PR 拆成一串可独立评审的 **Stacked Diffs**（同时专门嘱咐：“你当前上下文偏紧了，把拆 PR 的重活派给 sub-agent 做”）：

- **Two-way door**：合入后随时可以无痛 revert，像双向弹簧门一样进退自如；
- **One-way door**：合入后难以回退（涉及不可逆数据结构、外部副作用或正式切流）。

看到第一版拆分方案里最后一个 PR 还是偏大时，Matt 追问每个 PR 的预计行数，并主动提出用 **Feature Flag** 把最后一块再切细——让新旧两套缩略图实现在生产线上并存，前面连续合入 **6 个随时可回滚的 Two-way doors**（例如 PR #1 纯粹只是 `GLOSSARY.md`、`diagram component` 改名和 `ADR 060`，CI 绿灯直接 auto-merge；核心数据加性迁移 `schema.ts` 独立成一个必审 PR），直到最后一个 **One-way door** PR 轻轻拨动开关完成切流。

### 2. Human Review 审的不是某几行代码，而是“产出代码的系统”

在 `52:10`，Matt 给出一个颠覆传统代码评审习惯的观点：他今天一行行看是为了录视频演示，在真实日常里并不要求人把 AI 写的每一行都当肉眼编译器扫一遍。**Human Review 真正高杠杆的目标，是审查“生产出这些代码的工程系统”**——每当你皱眉觉得某段代码“看着别扭”，都要把它翻译成一个系统级假设：**这种模式是否在持续污染 Agent 工作的环境？我能不能用确定性规则把它彻底灭绝？**

于是他在 7 个 PR 上留下了 **12 条锋利且刻意标为非阻塞（non-blocking）的 Review 评论**——不卡住这次上线，而是为紧接着的 `/retro` 喂弹药。其中反复出现的一个核心武器，叫 **Ratcheting Lint Rules（棘轮式渐进收紧规则）**：面对历史代码库里动辄上千处的存量坏味道，无法第一天全局报错；棘轮机制就像棘轮扳手，**先锁死现有存量水位线、禁止任何新代码继续恶化，再按目录或批次单向收紧，只进不退**。

| Review 抓出的坏味道 | Matt 提出的问题假设 | 系统级治理方案（棘轮 / 基础设施） | 仓库存量现实（`/retro` 扫出） |
| --- | --- | --- | --- |
| 业务代码中滥用 `as` 类型断言 | 绕过 TypeScript 类型保护，掩盖真实边界缺陷 | 封杀共享工具目录之外的一切 `as`，封装受控 helper | 存量高达 **~2,000 处** |
| 使用 `Pick<...> & { ... }` 交叉类型 | 可读性与类型推导劣于继承表达 | 强制改用 `interface extends`；OXlint 无内置则写自定义 lint 规则 | 纳入棘轮自定义规则 |
| 业务组件里随处写 `useEffect` | 极易制造竞态与隐蔽副作用 | 除指定 `hooks/` 目录外全部禁用 | 140 个文件里约 **230 处** |
| `useSearchParams` 读写魔法字符串 | 改参数名无类型报错，Agent 极易踩坑 | 封装类型安全 search params helper + 棘轮禁用原 hook | 全库逐步替换 |
| 裸调 `fetch` 甚至忽略返回值 | 把异常处理与接口契约的决策空间留给了 Agent | 禁用裸 `fetch`，统一收敛进 typed API client 模块 | 压缩 Agent 自由发挥空间 |
| 大段冗余且会迅速过时的注释 | 增大 Agent 每次改动的维护表面积，沦为“会话便签” | 分目录试行 `no-comments` 规则 + 激进注释审计 | 新功能高达 **18%–20%**（全库均值 12%） |

---

## 五、`/retro` 复盘闭环与“注释即遮羞布”审计

到了 `57:50`，整场视频进入第二轮精彩的双轨并发：

Matt 先手动 `/compact`，把“**按顺序等 CI 通过并合并全部 7 个 PR（先忽略刚才那 12 条评论）**”交给一个**后台 `sub-agent`**；与此同时，主会话直接跑起 **`/retro`**。

### 1. 用 Token 审计 AFK 盲区：一次复盘拉出 ~20 个进化 Issue

虽然刚才执行了 `/compact`，但之前所有会话记录都完好保存在本地磁盘上。`/retro` 直接派 agent 扫了一遍本次开发产生的 **~30 份会话日志**，并调 GitHub CLI 拉下那 **12 条 Review 评论**——等于用极廉价的 token，把刚才 AFK 那一小时里没人盯着的全部实施轨迹完整“体检”了一遍（`59:18`）。

复盘结论一针见血（`59:50`）：**那 12 条 Review 评论表面分散，实则指向同一个根因——仓库的 `CODING_STANDARDS.md` 压根没写这些红线，甚至现存文档（如前端状态指南）和主干数千处老代码都在“言传身教”那些被拒绝的写法。**

按严重度排完序，Matt 一口气立项了 **~20 个改进 Issue**（全是小改动，后续无需 grilling 直接交给 Agent one-shot 即可），而且同时反哺了两个层面：

- **反哺业务仓库环境**：把上述 6 类红线做成棘轮 lint、修正教坏 Agent 的旧文档、对慢测试套件做爬山优化（hill-climb 提速）、修补浏览器自检 Skill `verify-cvm`；
- **反哺 `mattpocock/skills` 工具箱本身**（Matt 坦言自己的开源 Skill 就是靠每次实战 `/retro` 这么一路打磨出来的，`1:02:18`）：
  - **`prototype` + `implement-spec`**：抓出实施 Agent 偷懒直接抄走了原型分支代码、而没有按生产标准重写，需在 Skill brief 里明确阻断；
  - **`code-review`**：原有的 **400 词报告上限** 和单组 Reviewer 根本兜不住 21,000 行的超大 diff，需演进为按模块分片给多 sub-agent 审查；
  - **`implement-spec`**：合并阶段过早拉起专门的 merger sub-agent，无冲突场景其实可以直接尝试合并省开销。

```mermaid
flowchart LR
    Run["本轮开发交付<br/>~30 份本地会话日志 + 7 个 Stacked PR"] --> HR["Human Review<br/>不逐行抓虫，专抓坏味道与环境假设<br/>（12 条非阻塞评论）"]
    Run --> Retro["/retro 深度复盘<br/>扫描离线日志 + 拉取 PR 评论"]
    HR --> Retro

    Retro --> Env1["确定性护栏<br/>Ratcheting Lint · 自定义规则 · CI 提速"]
    Retro --> Env2["知识与契约<br/>修正错误文档 · 新增 ADR · 注释审计"]
    Retro --> Env3["工具链进化<br/>升级 code-review / prototype / implement-spec"]

    Env1 --> Next["下一轮 Agent 启动环境<br/>更小决策空间 · 更少人工返工"]
    Env2 --> Next
    Env3 --> Next
```

### 2. 震撼全场的“注释即遮羞布”审计

最后 6 分钟（`1:01:19`–`1:07:54`）是整场视频最锋利的思想火花。

`/retro` 报出一组让人头皮发麻的数据：**整个仓库平均有 12% 的行是代码注释，而这次新写的功能目录里，注释占比竟然飙到了 18%–20%（约 2,000 行）**。

Matt 先让 Agent 评估“如果一把删光这些注释会损失什么”。第一轮审计相当温和：约 940 行可立刻删（其中 **7 条刚写完就已经过时 stale**），另外约 1,000 行“解释了从代码里看不出的原因”。

Matt 在 `1:04:40` 当场对 Agent 火力全开，引用了 Lauren Tan（`@poteto`）关于禁止注释的著名观点：

> **注释常常充当了一块遮羞布（fig leaf）和被滥用的安全阀——Agent（或人）每写下一个丑陋的 workaround，只要在旁边补一段言辞恳切的注释，就仿佛获得了“这样做没问题”的合法性。如果你根本不被允许写注释，你就会被迫把 workaround 本身消灭掉。**

他命令 Agent **采取更激进的标准重新审计**：哪些纯粹多余？哪些其实是裹着注释的 workaround？哪些才真正配得上写进 ADR？

几分钟后，重审结果直接反转（`1:07:09`）：

- **22 处**纯废话，**直接删除**；
- **18 处**表面像“必要说明”，扒开全是 **workaround**——应当用干净的适配层（例如把 TLDraw 和 Command K 的怪癖封装进专门的 adapter wrapper）把 hack 连同注释一起消灭；
- **仅 3 处**是真正不可推导的系统契约，**升格为正式 ADR**（CVM 自定义图形作为持久化契约、人脸居中偏移量系人工目测微调、diagram PNG 依赖运行态应用渲染）；
- 至于涉及**竞态条件约束**的文字说明，最好的归宿不是源码注释，而是**写进测试名称（test names）**——那是代码库里唯一既有执行力、又天然合法的自由文本栖息地。

就在这份激进审计打包成总控 Issue 的同一瞬间（`1:05:58`），后台 merge sub-agent 悄悄完成了第 7 个 PR 的合入。Matt 打开生产版 CVM 现场实测：拍脸、原位拖拽框线、一键插入图标、切换深色背板、保存回看再编辑，与原型几乎一比一还原——这期视频自己的 YouTube 缩略图，就此诞生。

---

## 结语：明天就能直接复用的 5 条实战清单

把这 69 分钟浓缩成可落地的工程动作，其实并不依赖特定的框架或编程语言，任何用 Coding Agent 做严肃开发的工程师都可以直接照搬：

1. **开局先倒 `Why`，把词汇聊硬再动代码**：在写第一行代码前，用 `GLOSSARY.md` 锁死核心名词，用 Scenario Testing 拷问歧义，用 ADR 护住老系统的“切斯特顿栅栏”。
2. **手感类分叉别靠脑补，用后台一次性原型并发试错**：当设计卡在“好不好用、长什么样”时，把生成多套 UI 变体的纯编码阶段甩给后台抛弃式原型，主会话继续推进数据与边界决策，再把人的注意力精准花在试玩和拍板上。
3. **卡在阶段边界手动 `/compact`，别把旧 sub-agent 拖进 `dumb zone`**：文档（Spec / Tickets / 原型分支）落盘的一刻是手动 `/compact` 最安全的窗口；遇到新 bug 排查，宁可新开一个干净上下文的 sub-agent，也别续用已经 200k+ tokens 的老线程。
4. **把 Human Review 升级为“系统体检 + 棘轮收紧”**：大改动尽量用 Stacked Diffs 拆成一串可回滚的 Two-way doors + 末尾 Feature Flag 控制的 One-way door；审代码时别只修眼前的错，把机械坏味道沉淀成只进不退的 Ratcheting Lint。
5. **收尾必跑 `/retro`，把注释当成代码坏味道来审**：不要让 AFK 期间几十份会话轨迹白白躺死在磁盘上；定期扫日志 + Review 评论反哺文档、Lint 与你的 Skill 库，并警惕高注释率背后藏着的 workaround。
