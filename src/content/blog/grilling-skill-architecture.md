---
title: '拆解 grilling Skill：Design Tree、非阻塞 Sub-agent 与完整工程联动'
description: '一篇把 Matt Pocock Skill 体系中的 grilling 彻底讲透的图解指南：核心追问循环、探索型 Sub-agent 的非阻塞并发、上下文卫生边界，以及它如何与其他工程 Skill 协同工作。'
date: '2026-12-03T02:25:00+08:00'
draft: false
tags:
  - AI Coding
  - Agent
  - Skills
  - grilling
  - Workflow
categories:
  - AI Engineering
comments: false
sidebar:
  enable: true
  toc: true
  relatedPosts: true
---

Matt Pocock 的 Skill 体系里，`grilling` 的原文只有短短三十行。字数很少，但初次读完往往会觉得抽象：什么是 **design tree**？什么是按轮次推进 **frontier**？为什么访谈阶段就要派 **sub-agent**？它跟后面写代码时的 sub-agent 是一回事吗？

这篇文章把 `grilling` 的执行逻辑、并发机制、时间生命周期以及它和整个 Skill 体系的联动关系拆开讲透。

> [!warning] 先破除一个最常见的误解
> `grilling` 中的 `sub-agent` **不是去写代码实施的**。
>
> 在整个 `grilling` 阶段，Agent 严格**只做决策、不动手执行**。它派发 `sub-agent` 的唯一用途，是开一个全新的 `context window` 去查环境里的**事实**（`filesystem`、`tools`、代码现状等），而且绝不阻塞其他问题的提问。真正派 `sub-agent` 并行写代码实施，是在达成共识之后的下游阶段（例如 `/implement-spec`）。

---

## 一、核心执行逻辑：Design Tree、Rounds 与 Frontier

平时和 Agent 讨论一个模糊方案，最常见的失控方式有两种：要么 Agent 自己脑补了一堆假设直接开写；要么像挤牙膏一样一次只问一个零碎问题，来回十几轮还没摸清全貌。

`grilling` 用三个概念把这件事结构化：**design tree**、**frontier** 和 **rounds**（轮次）。

### 1. 把想法拆成一棵 Design Tree

任何计划或设计都不是扁平的清单，而是一棵带依赖关系的决策树（**design tree**）：每个父节点的拍板，都会衍生出挂在它下面的子决策。

比如你要给系统加一个「异步导出」功能：

- 在还没决定**导出文件存哪里**（对象存储还是本地临时目录）之前，讨论「过期清理策略」或「签名下载链接」没有意义；
- 在还没决定**触发方式**（同步等待还是后台队列）之前，讨论「超时重试和进度条状态」也只能靠猜。

把依赖关系理出来之后，哪些问题能现在问、哪些问题必须往后放，就有了客观边界。

### 2. 什么是 Frontier？

**frontier**（前沿集合）的定义非常精准：**所有前置条件都已经敲定的决策集合**——也就是 Agent _现在_ 就能提出、不需要猜测用户尚未回答内容的问题。

这直接决定了两个硬规则：

1. **一轮抛出整个 frontier**：把当前已经解锁的所有独立问题编好号，一次性抛给用户，而不是一个一个挤牙膏。
2. **依赖本轮未决问题的内容留到后续轮次**：如果 `Q3` 的问法取决于 `Q1` 的选择，就不要在 Round 1 里假设 `Q1` 的答案去顺带问 `Q3`，把它留在树下层，等 `Q1` 敲定后再自然浮现到 Round 2 的 frontier。

### 3. 交互协议：推荐答案 + `"yes"` 即采纳

为了降低用户的回答成本，`grilling` 规定了非常克制的每轮格式：

```markdown
❓ **Q1** - **触发与等待模式**：数据量可能超过十万行，是否采用「提交任务后后台异步生成，完成后通知下载」的模式，而不是前端同步等待？

➡️ 采用异步任务模式，接口立即返回 taskId，由前端轮询状态。

---

❓ **Q2** - **导出文件存储位置**：生成的导出文件是否直接写入现有对象存储桶并设置 24 小时生命周期，而不是落本地磁盘？

➡️ 写入现有对象存储桶，24 小时后自动过期清理。
```

这里有两个很讲究的设计细节：

- **每题必须附带推荐答案**：Agent 不能把空白选择题甩回给人，必须基于工程判断给出默认推荐。
- **措辞保证回复 `"yes"` 即表示采纳**：这样用户如果认同大部分判断，回复 `"Q1 yes，Q2 改成本地临时目录先跑 MVP"` 就能瞬间推进一整层决策，把注意力省在真正有分歧的分叉口上。

用户答完这一轮后，树就会被重塑：已敲定的节点把 frontier 向外推了一层，原本挂在它们下面的子问题被解锁，进入下一轮提问。

```mermaid
flowchart TD
    Root["Root：初步想法与目标范围（已确立）"]
    Root --> Q1["Q1 · 核心交互模式（Round 1 frontier）"]
    Root --> Q2["Q2 · 数据存储方案（Round 1 frontier）"]
    Root --> Fact["Fact · 查现有接口与配置（探索 sub-agent，不问用户）"]

    Q1 -->|"用户拍板后解锁"| Q3["Q3 · 边界与异常态（Round 2 frontier）"]
    Q2 -->|"用户拍板后解锁"| Q4["Q4 · 迁移与清理策略（Round 2 frontier）"]
    Fact -->|"事实回报后解锁"| Q5["Q5 · 复用或新建接口（Round 2 frontier）"]

    Q3 --> Gate["frontier 为空：所有分支已遍历"]
    Q4 --> Gate
    Q5 --> Gate
    Gate --> Confirm["硬闸门：用户确认达成共识，才允许离开 grilling"]
```

---

## 二、关键澄清：事实归 Agent，决策归用户，探索绝不阻塞

理解了 design tree 之后，`grilling` 原文里最容易被误读的那一段就清晰了：

> 查清**事实**是你的职责，绝不是用户的事。当某个 frontier 问题需要从环境（`filesystem`、`tools` 等）获取事实时，派一个全新 `context window` 的 `sub-agent` 去查；凡是自己能查到的，都不要问用户。不要因此阻塞：正在进行的探索本身就是一个未敲定的前置条件，所以只需让它下游的问题等待 `sub-agent` 回报，frontier 中其余的问题照常先问。**决策**属于用户：逐一交给他们，等待回复。

这段话里其实藏着三层工程设计。

### 1. 严格区分「事实」与「决策」

- **事实（Facts）**：项目现在用的是哪版数据库驱动？有没有现成的任务队列模块？配置目录长什么样？这类信息存在于 `filesystem` 或 `tools` 里，是客观可查的。向用户问这些，纯粹是在浪费人的注意力。
- **决策（Decisions）**：我们要不要兼容旧版本？这个字段面向用户叫什么名字？失败后要不要自动重试？这类问题没有唯一客观答案，属于价值判断与取舍，必须交给用户拍板。

### 2. 为什么查事实要开全新的 Context Window？

查清一个环境事实往往意味着连环 `grep`、翻十几个文件、看配置文件和构建脚本。如果主 Agent 亲自在当前对话里翻代码，这些中间搜索输出会迅速塞满主 `context window`，稀释掉真正重要的设计上下文。

派一个全新 `context window` 的探索 `sub-agent` 去查，主上下文里最后只会收到一份干净、精准的事实结论，既省 token，又保持了主对话的信噪比。

### 3. 「非阻塞」到底是怎么工作的？

很多人以为派了 `sub-agent` 就得原地等它跑完再问用户。`grilling` 的设计正好相反：**把正在进行的探索视作一个「未敲定的前置条件」**。

也就是说，它和还没拍板的父决策一样，**只会挂起依赖该事实的下游问题**；frontier 里其余不依赖这个事实的决策问题，立刻放进本轮先问用户。用户思考和回复的那几十秒，探索 `sub-agent` 刚好在后台把代码查完。等到下一轮重算 frontier 时，用户的回答和 `sub-agent` 的事实报告正好汇合，顺理成章地解锁下一层问题。

```mermaid
sequenceDiagram
    participant U as 用户（拍板决策）
    participant M as 主 Agent（维护 design tree）
    participant S as 探索 Sub-agent（全新 context window）

    U->>M: 提出想法 / 计划，触发 grilling
    Note over M: 拆出 design tree，识别 Q1、Q2 为决策题<br/>识别 Q5 依赖环境事实 Fact
    M-->>S: 非阻塞派发：查 filesystem / tools 中的事实
    M->>U: Round 1：抛出 Q1、Q2（附推荐答案，暂挂 Q5）
    par 并行推进
        U->>U: 审阅推荐答案并决策
    and
        S->>S: 在独立上下文中查代码、读配置、调工具
    end
    S-->>M: 回传精炼的事实结论（不污染主上下文）
    U->>M: 回复 Round 1（例如："Q1 yes，Q2 选 B"）
    Note over M: 汇合决策 + 事实，重算 Round 2 frontier<br/>解锁 Q3、Q4、Q5
    M->>U: Round 2：抛出 Q3、Q4、Q5（附推荐答案）
    U->>M: 回复 Round 2
    Note over M: frontier 为空，所有分支已遍历，无隐含假设
    M->>U: 总结全部共识，等待确认
    U->>M: 明确确认达成共识（硬闸门放行）
```

### 4. 结束条件与硬闸门

`grilling` 只有在 **frontier 为空** 时才算结束：design tree 的每条分支都已遍历，没有任何未经确认的隐含假设藏在角落里。

更重要的是最后一句约束：**在用户确认双方已达成共识之前，不要付诸行动**。这意味着即使所有问题都答完了，Agent 也不能擅自顺手改代码、建文件或提 PR，必须先停在共识闸门前，等用户点头，再决定下一步流向哪个实施 Skill。

---

## 三、端到端时间生命周期与上下文卫生（Context Hygiene）

单独看 `grilling` 只是一个访谈循环；放到 Matt Pocock 整套 `idea → ship` 主流程里，才能看清它的时间位置，以及为什么上下文边界要这样切分。

```mermaid
flowchart LR
    subgraph W1["同一不中断 Context Window（逼近 ~150k smart zone 再在阶段边界 /compact）"]
        direction LR
        P1["1. 入口与追问<br/>/grill-with-docs 或 /grill-me<br/>（探索 sub-agent 查事实）"]
        Detour["卡住时的 4 条旁路（机制各不同）<br/>后台 sub-agent：/research<br/>/handoff 新会话：/prototype<br/>主会话内：/to-questionnaire · /wait-what"]
        P2["2. 共识硬闸门<br/>frontier = 空<br/>用户确认共识"]
        P3["3. 沉淀与拆票<br/>/to-spec → /to-tickets<br/>产出带 blocking edges 的票据"]

        P1 <--> Detour
        P1 --> P2 --> P3
    end

    subgraph W2["独立干净 Context Window（逐票重置或并行派发）"]
        direction LR
        P4["4. 真正实施<br/>逐票 /clear + /implement<br/>或 /implement-spec 并行派发<br/>实施 sub-agent + /tdd"]
        P5["5. 收尾与反哺<br/>/code-review → /pr → /retro<br/>优化规范与 Agent 环境"]

        P4 --> P5
    end

    P3 -->|"多会话大需求：切换干净上下文"| P4
    P2 -.->|"单会话小需求：同窗口直接 /implement"| P4
```

### 1. 追问途中卡住了怎么办？四条标准旁路（及各自机制）

并不是每个问题都能靠纯文字聊清楚。在 `grilling` 推进过程中，如果某个节点在纸面上定不下来，体系提供了四条精准旁路。**注意：这四条旁路并不是都走 `sub-agent`，它们对应三种不同的执行机制**：

- **`/research`（后台 `sub-agent`，AFK）**：当需要大量阅读外部一手官方文档、规范或源码时，派一个全新 `context window` 的后台 `sub-agent` 独立调研，并落盘一份带引用的 Markdown 笔记。你不需要停下来等它，主会话照常推进，研究完再把结论喂回设计。
- **`/prototype`（不是 `sub-agent`，走 `/handoff` ⇄ 独立新会话）**：当某个状态机逻辑或 UI 必须跑起来才能判断「手感对不对、长什么样」时，因为需要**人在环里**亲自交互体验（且常涉及独立目录或分支），不能甩给后台 `sub-agent` 盲做。标准做法是用 `/handoff` 带着问题摘要切到独立新会话跑 `/prototype`，验证完再 `/handoff` 带着结论回到原讨论线程（原型本身提交在 `prototype/<name>` 分支作为一手参考）。
- **`/to-questionnaire`（不是 `sub-agent`，留在当前主会话）**：当卡点既不在你脑子里也不在代码里，而在**别人脑子里**时，直接在当前主会话里通过两轮短问答（「发给谁」「需要对方回什么」），把信息缺口生成一份结构化 Markdown 问卷发给第三方异步填写，拿回答案后再回到 `grilling` 或 `/to-spec`。
- **`/wait-what`（不是 `sub-agent`，留在当前主会话）**：当 Agent 突然抛出一堆听不懂的黑话或推理跳步时，直接在当前主会话里喊停，它会紧扣当下上下文与 `GLOSSARY.md` 的统一领域词汇，用最平实的语言把刚才那条消息重新讲明白。

> [!tip] 背后统一的上下文判据（来自 `PHASE-BOUNDARIES.md`）
> 这四种安排并非随意规定，而是服从同一套阶段边界判断：
>
> - **AFK 且范围收口**（不需要人在环里实时交互）→ 派 **`sub-agent`**（例如 `grilling` 查环境事实、`/research` 查外部一手资料）；
> - **中途分叉出需要人交互或切换目录/环境的支线** → 用 **`/handoff` ⇄ 独立新会话**（例如 `/prototype`）；
> - **强依赖当前对话上下文的短交互** → **留在当前主会话**（例如 `/to-questionnaire`、`/wait-what`）。

### 2. 上下文卫生：什么时候不断开，什么时候 `/clear`？

`ask-matt` 对上下文管理有一条非常明确的原则——区分**一手来源（primary source）**和**二手摘要（secondary source）**：

- **从 `/grill-with-docs` 到 `/to-spec` 再到 `/to-tickets`，尽量保持在同一个不中断的 `context window` 里**。原因很直接：`/to-spec` 明确要求「不再重新访谈，直接综合已有讨论」，把整个追问过程中的原始取舍、否决过的方案和边界条件原封不动留在一手上下文里，写出来的 spec 和 ticket 才不会丢失 "why"。
- **这个「不断开」有一个物理上限——`smart zone`（约 ~150k tokens）**。在主流模型上，超过这个区间推理质量会开始下滑。如果还没走到 `/to-tickets` 就逼近上限，不要硬撑，而是在最近的**阶段边界（phase boundary）**用 `/compact`（附带下一阶段目标说明）做一次有指向性的压缩，切忌在一个阶段做到一半时中途压缩。
- **到了 `/to-tickets` 之后，立刻切换策略**。`/to-tickets` 产出的每一张 ticket 都是竖切（tracer-bullet vertical slice）且自包含的，并声明了 `blocking edges`（依赖边）。此后有两种实施路径：
  - **手工逐票推进**：每做完一张 ticket 就 `/clear` 清空上下文，开一个干净窗口用 `/implement` 拿下一张 unblocked ticket；
  - **一键编排整份 Spec**：运行 `/implement-spec`，它把所有 ticket 当成一张任务图（task graph），按 ticket 的 **frontier** 并行派发多个独立 worktree 的**实施 `sub-agent`**，每个内部驱动 `/tdd` 写代码与测试，完成后由 merger sub-agent 合入 integration branch，随着 frontier 推进继续拉起下一批，最后对 integration branch 跑一次统一的 `/code-review`。
  - 如果是体量很小的单会话需求，则可以跳过 `/to-spec` 和 `/to-tickets`，在达成共识后直接于当前窗口跑 `/implement`。
- **收尾复盘 `/retro`**：在清理会话之前运行（或清空后指向该会话日志），它改的不是业务代码，而是**Agent 的工作环境**——把机械错误变成 linter / CI / pre-commit 等确定性检查，把判断类经验沉淀进 `CODING_STANDARDS.md` 或导航指针，让下一次开发起点更高。

### 3. 一张表分清两个阶段的 `frontier + sub-agent`

之所以很多人会把 `grilling` 和实施阶段搞混，是因为 Matt Pocock 在两个完全不同的阶段里，都复用了 `frontier` 和 `sub-agent` 这两个模型。把它们摆在一起对比，差异一目了然：

| 对比维度 | `grilling` 阶段（探索与决策） | `/implement-spec` 阶段（编排与实施） |
| --- | --- | --- |
| **图结构是什么** | **Design Tree**（决策依赖树） | **Ticket Task Graph**（带 `blocking edges` 的任务图） |
| **Frontier 的含义** | 前置条件已敲定、现在就能问用户的决策集合 | 所有 blocker 都已完成、现在就能开工的 ticket 集合 |
| **Sub-agent 职责** | **探索型**：查 `filesystem` / `tools` 里的客观事实 | **实施型**：在独立 `worktree` 分支里按 `/tdd` 写代码 |
| **是否改动业务代码** | 绝不改动，只做事实查证与方案收敛 | 真正写代码、跑测试、合入 integration branch |
| **并行对象是谁** | 用户回答当前轮决策 ⇄ 探索 `sub-agent` 后台查事实 | 多个实施 `sub-agent` 并行消化当前可开工的 tickets |
| **阻塞语义** | 未完成的事实探索只挂起其下游问题，不阻塞本轮其他提问 | 未完成的 blocker ticket 只阻塞其下游依赖 tickets |
| **结束后去向** | 经用户确认共识后，同窗口进入 `/to-spec` 或 `/implement` | 全部合流后执行 `/code-review`、`/pr` 与 `/retro` |

---

## 四、与其他 Skill 的联动全景

`grilling` 在整套体系里的定位是一个**底层访谈原语（interview primitive）**。日常使用中，你很少直接调用 `/grilling` 本身，而是通过上层入口或复合工作流把它拉起来。

```mermaid
flowchart TD
    subgraph Up["① 上游入口与内部调用方（谁会拉起 grilling）"]
        GM["/grill-me<br/>无状态轻外壳"]
        GWD["/grill-with-docs<br/>仓库推荐主入口"]
        TR["/triage<br/>理清外部 Issue / PR"]
        WF["/wayfinder<br/>跨会话大项目决策地图"]
        ICA["/improve-codebase-architecture<br/>架构深化候选决策"]
    end

    subgraph Core["② 核心访谈原语与同频协作"]
        DM["/domain-modeling<br/>实时沉淀 GLOSSARY.md 与 ADR"]
        GR["/grilling<br/>design tree · frontier<br/>事实归 sub-agent · 决策归人"]
        Side["旁路补给（三类机制）<br/>后台 sub-agent：/research<br/>/handoff 独立会话：/prototype<br/>主会话内：/to-questionnaire · /wait-what"]
    end

    subgraph Down["③ 下游承接（达成共识后的流向）"]
        SPEC["/to-spec → /to-tickets<br/>多会话需求：沉淀 Spec 与任务图"]
        IMP["/implement<br/>小需求直接实施（含 /tdd + /code-review）"]
        IMPS["/implement-spec<br/>按 ticket frontier 并行实施并合流"]
    end

    GM --> GR
    GWD --> GR
    GWD --> DM
    TR --> GR
    TR --> DM
    WF --> GR
    WF --> DM
    ICA --> GR
    ICA --> DM

    DM -.->|"同频校准术语与决策记录"| GR
    GR <-.->|"卡在手感 / 资料 / 他人信息时"| Side

    GR --> SPEC
    GR --> IMP
    SPEC --> IMPS
    SPEC --> IMP
```

### 1. 两个直接入口：`/grill-me` vs `/grill-with-docs`

这两者跑的是完全相同的 `grilling` 原语，差别在于**是否留痕**：

- **`/grill-me`（无状态轻外壳）**：内部只有一句指令——调用 `grilling`。不读写任何项目文档，也不创建 `GLOSSARY.md`。适合**不在代码仓库里的场景**，比如打磨一篇技术文章大纲、推敲一个非代码决策、做个人方案压力测试。
- **`/grill-with-docs`（仓库内推荐主入口）**：内部同时调用 `grilling` 和 `domain-modeling`。只要你在工作目录里，就应该优先选它——一边逐轮追问，一边在术语敲定的当下直接更新 `GLOSSARY.md`（不含实现细节，只保领域语言干净）；遇到满足「**难逆转 + 缺上下文会令人困惑 + 真实权衡结果**」三条标准的架构决策时，才克制地提议记成一条 ADR。

### 2. 内部复用 `grilling` 的三个工程流程

除了手动启动，还有三个高阶工程 Skill 会在各自的关键节点把 `grilling` 请出来：

- **`/triage`（处理外部 Issue 与 PR）**：面对别人提进来的原始 bug 报告、feature request 或外部 PR，`/triage` 会先读上下文、查代码里是否已实现、查 `.out-of-scope/` 历史拒绝记录，并先**验证主张**（复现 bug 或检出 PR 跑测试）。确认值得继续推进但细节仍模糊时，它就会同时调用 `grilling` 和 `domain-modeling` 把需求追问成形，最后再贴上 `ready-for-agent` 的 agent brief，或者带着「已确认事项 + 具体待补充问题」切到 `needs-info`。
- **`/wayfinder`（装不进单次会话的超大模糊项目）**：当一个新项目或大功能雾太重、一次会话根本聊不完时，`/wayfinder` 会把规划拆成 issue tracker 上的一张共享决策地图（`wayfinder:map`）。画地图的第一步，它先用 `grilling` + `domain-modeling` 敲定目的地（Destination），再做一轮广度优先的 `grilling` 标出第一批可落票的决策与仍在迷雾中的区域（`Not yet specified`）；之后推进地图时，每张 `wayfinder:grilling` 类型的决策票同样通过二者单票逐个击破。迷雾散尽后，它不直接写代码，而是交棒给 `/to-spec` 把分散的决策收敛成可构建方案。
- **`/improve-codebase-architecture`（日常代码库健康巡检）**：它先结合 `git log` 锁定近期变更热点，派一个全新 `context window` 的 `sub-agent` 扫描浅模块与耦合痛点，生成一份带 Before/After 可视化的临时 HTML 报告让用户挑选。等用户选中某个深化候选之后，才会进入 `grilling` 循环，把目标模块的 `seam`、接口形态、兼容约束与保留测试一步步敲实，同时联动 `domain-modeling` 更新 `GLOSSARY.md`（若用户出于长期约束拒绝了某个候选，还会提议记一条 ADR 防止以后重复建议）。

### 3. 场景速查：遇到不同卡点该用哪一个？

| 你当前的处境 | 应该调用的 Skill | 执行机制 | 和 `grilling` 的关系 |
| --- | --- | --- | --- |
| 在代码仓库里打磨一个中等规模想法 | `/grill-with-docs` | 当前主会话（查事实派探索 `sub-agent`） | 默认主入口：`grilling` + `domain-modeling` |
| 不在仓库里，只想压力测试一个想法或文章结构 | `/grill-me` | 当前主会话（无状态） | 轻外壳，只调 `grilling` |
| 想法太大太模糊，单次会话根本聊不完 | `/wayfinder` | 跨会话共享决策地图 | 内部多处调用 `grilling` 逐票消雾，最后交 `/to-spec` |
| 追问到一半，需要深读外部官方文档或源码 | `/research` | **后台 `sub-agent`**（AFK、全新上下文） | 不中断主会话，落盘一手笔记后喂回讨论 |
| 追问到一半，某个状态机或 UI 纸面定不下来 | `/handoff` ⇄ `/prototype` | **`/handoff` 独立新会话**（非 `sub-agent`，需人交互） | 原型验证手感或 UI，带着结论回到主线程 |
| 卡住的决策需要问同事或业务方 | `/to-questionnaire` | **当前主会话**（2 轮短问答，非 `sub-agent`） | 生成给第三方的异步问卷，拿回答案再继续 |
| Agent 讲得太绕或术语没对齐 | `/wait-what` | **当前主会话**（即时重讲，非 `sub-agent`） | 结合 `GLOSSARY.md` 立刻用简明语言重述 |
| 已经达成共识，准备进入多会话开发 | `/to-spec` → `/to-tickets` | 同窗口承接（逼近 smart zone 再边界 `/compact`） | 综合 `grilling` 结论，产出带依赖边的任务图 |

---

## 小结

回过头看，`grilling` 原文之所以只有三十行却能撑起整套工程流的前半段，是因为它把「和 AI 聊需求」从开放式闲聊，改造成了一个纪律严明的状态机：

1. **用 design tree 管理依赖**，不提前猜答案；
2. **用 frontier 批量提问**，配合推荐答案把人的决策摩擦降到最低；
3. **用全新上下文的非阻塞 sub-agent 隔离事实排查**，把噪音留在外面，把判断权留给人；
4. **用共识硬闸门和上下文卫生边界**，确保在真正动第一行代码之前，所有分歧和隐含假设都已经浮出水面。

把这四条吃透，再去看 Matt Pocock 体系里的其他 Skill，整张协作图就会立刻连成一片。
