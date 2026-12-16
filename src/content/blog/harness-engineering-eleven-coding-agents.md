---
title: '拆解 11 个 Coding Agent 的 Harness：7 个子系统、2 个缺席和 18 条建议'
description: '一篇 83 页的论文把 Claude Code、Codex、Gemini CLI 等 11 个系统的源码逐个读完。这是我的整理：Harness 由哪 7 个子系统组成，哪些设计各家在互相抄，哪两样东西没人做，自己做 Agent 时该抄什么。'
date: '2026-12-16T09:00:00+08:00'
draft: false
tags:
  - AI Coding
  - Agent
  - Harness
  - Claude Code
  - Codex
categories:
  - AI Engineering
comments: false
sidebar:
  enable: true
  toc: true
  relatedPosts: true
---

「Harness」这个词现在到处都是，但多数文章讲的是理念：给 Agent 好的上下文、好的工具、好的验证。一个 Harness 里面到底有什么，各家分别是怎么做的，一直缺一份对着源码的回答。

arXiv 上的论文 [Harness Engineering: Anatomy, Architecture, and Evolution of Coding Agents](https://arxiv.org/abs/2609.00006) 补上了这个缺口。作者把 Claude Code、Codex CLI、Gemini CLI 等 11 个系统的源码逐个读完，83 页，18 张表，覆盖约 400 万行代码。它不跑分、不排名，原话是：

> It does not benchmark or rank; it describes and compares how the systems are built.

这篇是我的读后整理：论文看到了什么，哪些结论我直接拿走，哪些不能照搬到业务 Agent 上。

> [!tip] 先说结论
>
> 1. **Harness 是模型之外的一切。** 它能拆成 7 个子系统，从一百行的研究原型到百万行的产品，每家都要对这 7 件事表态。
> 2. **有两样东西没人用。** 没有一家在 Agent 运行时里 import LangChain 这类框架，也没有一家对代码做向量检索。
> 3. **九十天里，趋同变成了模仿。** Codex 逐字采用 Claude Code 的 hook 事件名，OpenCode 直接读 Claude Code 的 Skills 目录。
> 4. **行为规则正在从 prompt 搬进配置。** 论文的总结是：行为策略正从「模型读的地方」（prompt）迁到「平台执行的地方」（配置）。
> 5. **安全是选择，不是规模的结果。** 最大的几个系统里，照样有不做 OS 级隔离的。

---

## 一、这份研究是怎么做的

先把尺子说清楚，后面才好判断哪些结论能信。

| 项目 | 内容 |
| --- | --- |
| 作者 | Paul Barbaste、Tristan Darrigol、Germain Vu、Tom Wiltberger |
| 语料 | 11 个系统。模型厂商原生的 4 个：Claude Code、Codex CLI、Gemini CLI、Mistral Vibe；开源的 7 个：OpenHands、Aider、Mini-SWE-Agent、Hermes、Pi、OpenCode、OpenClaw |
| 对照点 | Omnigent，Databricks 的 meta-harness。它自己不做编辑循环，只拿来对照，不算第 12 个 |
| 方法 | 读源码，不跑运行时。版本钉在 2026 年 7 月；其中 8 个系统 4 月读过一次，这次保留旧快照做纵向对比 |
| 产出 | 13 条横向观察、29 个设计模式、18 条设计建议，外加一个约 90 行的最小 Harness |

作者主动交代了六条边界，前三条最影响怎么读它：

- **不测性能。** 基准分数是各家在不同模型、不同日期上自报的，这一版已经从对比表里拿掉。作者只主张一件事：

  > We do not claim to know how fast any of these systems *are*; we claim to know how they are *structured*.

- **Claude Code 不开源。** 它那一栏依据的是一份 2026 年 3 月公开流传的源码快照，不是官方发布。作者自己说这是复现上最弱的一环。
- **没有访谈工程师。** 「某家的做法和 Anthropic 博客的建议对得上」只是对得上，不等于因果。
- **没有在同一个任务集上跑这 11 个系统。** 所有比较都是各自读源码得出的定性判断，打分里带着作者的判断。
- **四月版有三条观察，这一版被新证据改写了。** 所以作者把结论分成两类：工具数、版本号这类「清单型」结论保鲜期只有几周，「结构性」结论才指望它站得住。
- **「没人用框架」是保守估计。** 作者没有追踪内部 fork、动态加载的插件和转译后的发行版。

另外有三处容易读岔的地方，引用具体数字时要留意：

- 摘要把 11 个系统都叫 coding harness，但 OpenClaw 自述是个人助理网关，自己不带编辑代码的工具，编码任务是转给别的 Agent 的。
- ACP 的支持数说有 6 家，但点名的第 6 家 Gemini CLI 走的是 A2A，论文自己也加了括号说这是另一种协议。
- 「版本钉在 7 月」有两个例外：Aider 用的是 5 月的版本，Claude Code 是 3 月的快照。

---

## 二、Harness 是什么：7 个子系统

论文的定义只有两句：

> An agent is a model plus a harness. The harness is everything except the model: the runtime that couples an LLM to the world—its loop, its tools, its context, its safety controls, its orchestration, and its extension surfaces.

翻成一句话：**Agent = 模型 + Harness**，Harness 是把 LLM 接到真实世界的那层 runtime。论文把它拆成 7 个子系统，每个都给了语料里最小的做法和最大的做法：

```mermaid
flowchart TB
    U["用户"] --> UI["界面层<br/>CLI / TUI / IDE / SDK"]
    UI --> L["① Agent loop"]
    L --> M["② LLM 接入<br/>prompt、缓存、路由"]
    M --> MODEL["模型"]
    L --> T["③ 工具与动作"]
    T --> W["文件系统 / 终端 / git"]
    T -. "每次调用先过" .-> S["⑤ 安全与权限"]
    L -. "读写" .-> C["④ 记忆与上下文"]
    L -. "需要时派发" .-> O["⑥ 编排：子 Agent"]
    E["⑦ 扩展<br/>hooks / Skills / 插件 / MCP"] -. "挂进循环" .-> L
```

| 子系统 | 管什么 | 最小做法 | 最大做法 |
| --- | --- | --- | --- |
| ① Agent loop | 在推理和执行之间来回，决定何时停、失败怎么恢复 | 一个 `while` 循环套一个 bash 工具 | OpenHands：建立在持久事件日志上的对话，可以并行执行一批动作 |
| ② LLM 接入 | 讲各家模型协议，组装 prompt，管缓存、思考、路由 | 一次 LiteLLM 调用，一个 Jinja 模板 | Hermes：自有 5 种传输、29 个模型档案；Codex：模型目录由服务端下发 |
| ③ 工具与动作 | 定义并执行 Agent 能做的事，头号是改文件 | 只有 bash | Claude Code：43 个带类型的工具，延迟加载；Codex：工具调用是能被执行的代码 |
| ④ 记忆与上下文 | 给上下文窗口分额度，跨轮、跨会话留住知识 | 不限长度的线性历史 | Codex：由 Agent 自己维护的跨会话记忆；Gemini CLI：基于图的上下文蒸馏 |
| ⑤ 安全与权限 | 决定什么能跑、什么要问、什么禁止，以及怎么隔离 | 成本和步数上限 | Codex：策略规则 + LLM 审批 + 三平台 OS 沙箱 |
| ⑥ 编排 | 派生和协调子 Agent，连接别的 Agent | Aider：刻意不做 | Claude Code：递归组合 |
| ⑦ 扩展 | 让用户和生态加能力：配置、hooks、Skills、插件、MCP | Python 的结构化类型 | Pi：一切皆扩展；Codex：靠应用市场分发的插件 |

最小的一栏除了「编排」，全是 Mini-SWE-Agent：一个循环、一个模板、一个工具、一个消息列表、两个上限，一百行左右，七件事全齐。所以问题从来不是「要不要这 7 块」，而是「每一块选哪种做法」，哪怕选的是不做。

语料的代码规模横跨三个数量级，工具数量最直观（2026 年 7 月快照，数字取自论文的表 4）：

```text
Mini-SWE-Agent     1  ▏
Pi                 7  ▎
Mistral Vibe     12+  ▍
OpenCode          17  ▋
OpenHands        25+  ▉
Codex          25–30  █
Gemini CLI       35+  █▏
Claude Code       43  █▋
Hermes            69  ██▌
OpenClaw        109+  ████
```

一格（█）约 27 个工具。带加号的是下限；OpenHands 和 Codex 写的是默认暴露的数量，完整目录更多。Aider 没列，它统计的是 13 种编辑格式。

多出来的这些行数，大部分不是为了「能不能完成任务」。作者的判断是：

> loop sophistication does not predict benchmark performance

生产系统的大头花在安全、体验和扩展上，而且越来越多花在客户端和传输层：OpenCode 约 3/5 的非测试代码是 TUI、Web、桌面和 SDK 客户端，不是 Harness 本体。

> 从一百行到一百万行，多出来的不是「会做题」，而是安全、恢复、成本和扩展。

---

## 三、两个缺席：没人用框架，没人对代码做 RAG

这部分是我最看重的。作者不只统计了「大家做了什么」，还专门去找「大家都没做什么」，而且找了好几周才认了这个结果。

### 1. 没有一家在运行时里用 Agent 框架

作者查了每个系统的依赖清单，又在源码里搜 import，范围包括 LangChain、LangGraph、LlamaIndex、AutoGen、CrewAI、Pydantic AI、Genkit、Semantic Kernel 和 Google 的 ADK。结论：

> Across roughly 4 M lines of Python, TypeScript, and Rust, no production agent code path imports any of them

Gemini CLI 连 Google 自家的 Genkit 和 ADK 都没用。所有循环都是用宿主语言的原生设施手写的：

| 循环的写法 | 系统 |
| --- | --- |
| asyncio | OpenHands、Mistral Vibe、Hermes |
| 阻塞式同步 Python | Aider、Mini-SWE-Agent |
| Promise、异步迭代器 | Claude Code、Gemini CLI、Pi、OpenCode、OpenClaw |
| Tokio | Codex |

工具注册表都是在 Pydantic、Zod、TypeBox、Effect Schema 或 Rust enum 上自己搭的，prompt 模板就是纯 Markdown、Jinja2 或者字符串拼接。

两个边界情况论文也点了名：Aider 的 `/help` 可以装 llama-index，但只对 Aider 自己的文档做 RAG；OpenCode 把内层的模型和工具管道交给了 Vercel 的 AI SDK，论文把它归为模型厂商抽象层，不算编排框架。

作者的解释是，改真实代码时出错的代价太高，可调试性和 prompt 的透明度比复用更重要。还有第二层读法：

> they do not need frameworks because the harness *is itself the framework*

传统框架提供的东西，循环、工具注册表、记忆、配置、扩展机制，每个生产系统里都有。区别是它不是你 import 进来的库，而是你在里面干活的 runtime。开发者的「程序」变成了一句自然语言任务，加一树 Markdown 文件：

> The "API" is the filesystem, the terminal, and git.

### 2. 没有一家对代码做向量检索

作者搜了向量库依赖、embedding 库，以及名字里带 embedding、vector_store、rag、retrieval 的目录。对代码检索，11 个系统的结果是零。

大家找代码靠的是 ripgrep、glob、tree-sitter，加上自动发现的 Markdown 上下文文件。论文给了三条理由：

1. 代码自带稠密的结构信息：文件路径、语言服务器、tree-sitter 解析结果、类型信息。按语义相似度检索复刻不了这些。
2. 代码随时在变：

   > Code changes minute to minute, so pre-indexed embeddings are stale almost by construction.

3. 每个编码环境本来就带着一套接近最优的检索系统：ripgrep、find、glob。

向量检索只在「回忆聊天记录」这个场景出现，而且只有一家默认开启：OpenClaw 的记忆插件对聊天历史做混合检索，从不拿来读源码树。Hermes 反其道而行，会话检索只用 SQLite 的全文检索，不调模型。

---

## 四、九十天：趋同变成了模仿

第一版研究是 2026 年 4 月做的，覆盖 8 个系统。这一版没有把它们换掉，而是各自升到 7 月的新版本再读一遍，所以论文里多了一组很少见的纵向对比：同一批系统，隔着一个季度的源码 diff。

| 变化 | 四月到七月 | 证据 |
| --- | --- | --- |
| 趋同变成模仿 | 从「各自撞上同一个答案」到「看得出学的是谁」 | Codex 逐字采用 Claude Code 的 hook 事件名和 plan 模式的交互；OpenHands 采用 Claude Code 的插件清单格式；OpenCode 直接读 `~/.claude/skills`；Hermes 的源码注释写明借鉴了谁 |
| 模式往下扩散 | 延迟加载 1 → 3 家，只读 plan 模式 2 → 4 家，LLM 审批分类器 1 → 2 家，轮级 checkpoint 1 → 3 家 | 原来是一家的独门设计，一个季度就扩散到另外几家 |
| 策略搬出 prompt | 行为规则从 prompt 搬进 hooks、策略文件和 feature flag | 见下文 |
| 代码量 | Codex 从 62.1 万行涨到约 112 万行 Rust，89 → 126 个 crate；Mistral Vibe 涨了 77% | 先驱 Aider 转入社区维护，窗口内 18 次提交 |

> Cross-harness lineage is now written in the code itself.

> The half-life of a competitive distinctive in this field is currently measurable in weeks.

第三条值得展开。「不许自己 commit」是四月时各家 prompt 里最一致的一条规则，凡是提到 git 的都写了。到七月分成了几路：

| 系统 | 七月时的做法 |
| --- | --- |
| Claude Code、OpenCode、Hermes | 继续禁止，用户不说就不 commit |
| Mistral Vibe | 反过来：删掉「Never Commit」硬规则，开始教模型怎么 commit |
| OpenHands | 从来没有这条禁令，一直教 commit，只把 push 和建 PR 留给用户确认 |
| Codex | 旧一代 prompt 还在禁，最新一代里已经没有 commit 这个词 |

唯一还家家成立的是一条外部底线：

> no prompt in the corpus permits autonomous *push*, force-push, or history rewriting

作者的总结是，行为策略正在搬家：

> behavioral policy is moving from the prompt (where the model reads it) to configuration (where the platform enforces it)

论文里还有个小例子可以当注脚。OpenCode 的 edit 工具，描述里承诺的能力比实现多，作者的评语是：

> the description overclaims, a reminder that prompt text is a behavioral wish, not a mechanism

---

## 五、三块值得单独看的设计

### 1. 记忆：压缩已经收敛，分歧在谁写、谁审

压缩这件事基本收敛了。11 家里有 7 家都属于「剩余窗口低于一个阈值就触发 LLM 摘要」，具体阈值和善后各家不同。Claude Code 的缓冲是 13K token，压缩完最多再恢复 5 个文件，预算 5 万 token；Gemini CLI 在 50% 处压缩，保留最后 30% 的原文。

真正拉开差距的是跨会话记忆。作者的原话：

> Persistent memory has replaced compaction as the frontier of context engineering.

各家的设计只在一个问题上分岔：记忆由谁写，由谁审。

| 模式 | 代表 | 做法 |
| --- | --- | --- |
| Agent 自己维护 | Codex | 后台两阶段：先从最近的会话里抽取结构化记忆，再由一个跑在沙箱里的子 Agent 整理进一个以 git 为基线的记忆目录 |
| 人工把关 | Gemini CLI | 抽取子 Agent 从会话里挖出补丁，写进一个收件箱，用户审核后才生效。论文说这是语料里唯一的设计 |
| 模型直接写，但有边界 | Hermes、OpenHands、Claude Code | Hermes 是两个有字符上限的 Markdown 文件，以冻结快照的形式注入；OpenHands 让模型把持久事实写进 AGENTS.md；Claude Code 按项目存 Markdown |
| 回复前先召回 | OpenClaw | 每次回复前先跑一个记忆子 Agent |

有一点要强调：11 家里没有一家把向量检索当作记忆的主要底座。Hermes 的会话检索是 SQLite 全文检索加 BM25，论文把它称为「生产上限」。

### 2. 扩展：Skills 多过 MCP

两个标准管的不是一层。MCP 是 Agent 跟一个独立进程说话的线协议，Skills 是把「一份说明加可选脚本」放进一个目录、让 Agent 自己发现的文件系统约定。

四月两家还打平，都是 8 家里的 6 家。七月 Skills 是 9/11，MCP 是 8/11。差别出在 Pi：它实现了 Skills，却明确拒绝 MCP，文档的原话是 `build CLI tools with READMEs`。

> Skills-as-MCP-replacement is now an articulated position, not a coexistence.

- **只预加载元数据。** 9 家支持 Skills 的系统里，8 家只把元数据读进 prompt，正文等用到再取。
- **互相通读。** OpenCode 会去读 `~/.claude/skills`，给 Claude Code 装的 Skill 不改就能用；`.agents/skills/` 这个路径有 6 家认。
- **长出了供应链。** 出现了注册表、信任分层、安装前扫描和隔离。Skills 还有了非人类作者：Hermes 的后台 Agent 会从做完的任务里自己写和改 Skill，Gemini CLI 的抽取子 Agent 会把会话挖成 Skill 补丁。
- **Hooks 和事件总线成了扩展的地基。** 11 家里 9 家把 hooks 或事件总线作为扩展的基础，只有 Aider 和 Mini-SWE-Agent 不做。

论文给了优先级：Skills 放能力模板，也就是工作流、领域知识、操作步骤；MCP 放外部集成，比如 Slack、数据库、内部 API。顺序是 Skills 在前。关于 Skills 我之前写过两篇：[拆解 grilling Skill](/blog/grilling-skill-architecture/) 和 [69 分钟交付 21,000 行代码](/blog/ship-21k-lines-with-mattpocock-skills/)。

### 3. 安全：是选择，不是规模的结果

Claude Code 和 Codex 的权限栈放在一起看，思路不一样：

| | Claude Code | Codex |
| --- | --- | --- |
| 第 1 层 | PreToolUse hooks，静态模式匹配 | ExecPolicy，用 Starlark 写的规则 |
| 第 2 层 | LLM 风险分类器 | 生命周期 hooks，事件名和 Claude Code 兼容 |
| 第 3 层 | 交互式对话框 | Guardian，LLM 审批，出错时默认拒绝 |
| 第 4 层 | 无 | OS 级沙箱 |
| 执行方式 | 默认在宿主机执行，沙箱要自己开 | 默认在沙箱里执行 |

作者的概括是，两家真正的分歧不在工作流，而在安全由谁来保证：Codex 靠 OS 强制，Claude Code 靠层层审查。

但有的大系统走了完全相反的路。Hermes 是语料里最大的 Python 系统，自己的工具树里没有任何 OS 级隔离原语，隔离交给可插拔的执行后端。它在本地把力气花在策略上：一个 3,200 行的审批模块，12 条硬底线（`rm -rf /`、`mkfs`、fork 炸弹这一类）在 `--yolo` 下照样生效。

> the YOLO environment variable is frozen at module import precisely so a prompt-injected skill cannot flip it at runtime

OpenCode 是不带 OS 级隔离的系统里第二大的，默认在项目内放行。它的投入是用 tree-sitter 解析每一条 bash 命令，按命令的结构授权。靠的是一份约 130 条、明确由 LLM 生成的「命令带几个参数」字典，所以「总是允许」能授到 `git commit *` 这一级，而不是一刀切。

Pi 更极端，把「不做」写成了安全论证：它的安全文档说，进程内的半吊子沙箱很容易被误解成安全边界。

> Safety is architecturally expensive—and a choice, not a consequence of scale.

另一个容易被忽略的点：有三家明确把子 Agent 的权限收得比父 Agent 窄。

| 系统 | 做法 |
| --- | --- |
| OpenCode | containment is asymmetric: children inherit only the parent's deny rules |
| Hermes | subagent must not gain tools the parent lacks |
| Claude Code | 后台和 fork 出来的子 Agent 只有前两层权限，本该弹窗的请求一律变成拒绝 |

反过来看最底下的 Mini-SWE-Agent：它只有步数、成本和墙上时钟上限。论文的评价是：

> sufficient for benchmark evaluation but inadequate for production use

---

## 六、自己做 Harness：抄什么，不抄什么

论文最后给了 18 条建议，大致按搭一个 Coding Agent 的先后顺序排。我把它压成一张表：

| 环节 | 建议 | 论文给的依据 |
| --- | --- | --- |
| 循环 | 从线性 `while` 循环起步。等到轮次策略多到三种（轮数上限、成本上限、自动压缩……），再换成中间件管道 | Mistral Vibe |
| 模型接入 | 发自家模型，就紧贴自家，再留一个通用兜底；不发，厂商专属优化照样能做，只是要为每个模型维护一份适配层 | Mistral Vibe 是前一种；Pi、Hermes、OpenCode 是后一种 |
| 工具 | 先只给一个 bash 工具，观察到具体的失败再加。工具超过 15 个左右，再上延迟加载 | Claude Code 初始 prompt 省约 40%；Codex 用 BM25 搜工具 |
| 编辑 | 强模型用精确的唯一子串替换，弱一些的模型用容错级联。不管哪种，漂移都在工具层处理，绝不靠行号 | Mistral Vibe 中途删掉了 SEARCH/REPLACE |
| 上下文 | 自动发现分层的 Markdown 上下文文件，顺手读邻居的文件名（AGENTS.md、CLAUDE.md、`.cursorrules`）。嵌套的文件等工具碰到那个目录再加载 | Hermes、OpenCode、Gemini CLI |
| 压缩 | 在窗口下方留固定缓冲触发；保留最近的原文；新摘要基于旧摘要增量合并；同一个例程兼管溢出报错 | Claude Code、Gemini CLI、Pi、OpenCode、Mistral Vibe |
| 安全：个人工具 | PLAN / DEFAULT / YOLO 三档审批 | Gemini CLI |
| 安全：企业、共享、自动化 | OS 级沙箱 + 策略即代码 + 每个 Agent 的审计记录。开了 YOLO 也要留底线 | Codex、Gemini CLI；Hermes |
| 多 Agent | 说不出一个具体需要并行探索的阶段，就保持单 Agent | 论文引用 Anthropic 的研究：多 Agent 系统的 token 消耗约是一次简单对话的 15 倍 |
| 协议 | 对外发布 ACP server；自己的子 Agent 留在进程内 | ACP 有 6 家支持；9 个多 Agent 系统里 8 个的子 Agent 不走标准协议 |
| 扩展 | Skills 放能力模板，MCP 放外部集成，Skills 在前 | Skills 9/11，MCP 8/11 |

四条「不要做」：

- 不要拿 LangChain、LangGraph、AutoGen、CrewAI、LlamaIndex、Pydantic AI、Genkit、Google ADK、Semantic Kernel 做 Agent 运行时。想省事，就直接用各家的 Harness SDK（Claude Agent SDK、openai-codex、openhands-sdk），论文说这一层现在就是框架层。
- 不要给代码建向量检索层。真觉得自己的领域需要，先在留出的任务集上证明它比 ripgrep + tree-sitter 强，再加这套基础设施。
- 不要把每个上游 SaaS API 都一对一包成工具，要合并。
- 不要过度工程化卡死检测，但便宜的上限要上，十几行代码的事。Claude Code 和 Codex 至今没有自动的卡死检测，Agent 照样能用。

作者还附了一个约 90 行 Python 的最小 Harness：线性循环，四个工具（bash、read、write、search_replace），向上自动发现 AGENTS.md，到阈值就压缩。沙箱、多 Agent、MCP、Skills 都刻意没放。它直接实现了 18 条建议里的 10 条，作者对它的定位是：

> It is not a drop-in library; it is a scaffold to be copied and specialized.

不该抄的是规模。Codex 那一百多万行里，有六位数行数的代码花在传输层、插件和实时语音上，benchmark 一个都不量。作者的判断：

> Production systems invest in scaffolding not because models need it for task completion, but because users need it for safety, reliability, and workflow integration.

---

## 七、我的对照：换成业务 Agent，这张图要补几块

前面都是论文的内容，这一节是我的看法。

先说一个容易混的地方：「Harness」这个词现在有两种范围。论文讲的是模型外面那层 runtime。OpenAI 那篇《Harness engineering》和 Böckeler 的文章讲的是另一头：团队怎么给 Agent 设计环境、反馈回路和约束。我之前在[《AI 编程的核心不是 prompt，而是环境》](/blog/ai-coding-environment/)里写的三层，说的是后一种。两层能对上：

| 我的三层 | 在论文的 7 个子系统里的位置 |
| --- | --- |
| 入口层：AGENTS.md / CLAUDE.md | ④ 记忆与上下文。自动发现分层的 Markdown 上下文文件，嵌套的等碰到再加载 |
| 能力层：Skills | ⑦ 扩展。9/11 支持 Skills，9 家里 8 家只预加载元数据 |
| 验证层：Tests / CLI / CI / Review / MCP | ③ 工具与动作（bash、MCP）和 ⑤ 安全与权限。「验证」本身不是子系统，只是一种少数派模式 |

再看论文的边界。它拆的是一个开发者面对一个仓库的 Harness，结论搬到业务 Agent 上要打折扣。我做过运维方向的 Agent（[Jarvis 运维数字员工](/projects/jarvis/)），结构是入口层、Agent Harness、工具层、数据与评估闭环四层。拿它对照论文的 7 个子系统，有三处对不上：

| | 论文里的 Coding Harness | 业务 Agent |
| --- | --- | --- |
| 评测 | 不是子系统。只有 OpenHands 和 Hermes 有「做完再验一遍」的外层循环 | 评估闭环决定能不能持续迭代 |
| 可观测 | 不是子系统。Gemini CLI 和 Mistral Vibe 接了 OpenTelemetry，Pi 做了一个每轮的「缓存未命中浪费多少钱」审计 | 没有 trace 和样本回流，优化只能靠感觉 |
| 知识 | 代码靠路径、类型和 tree-sitter，11 家都不做 RAG | 知识是文档、工单、聊天记录，要做检索，而且要能回溯来源 |

所以有两条结论不能照搬：

- **「不要对代码做 RAG」只对代码成立。** 论文的理由是代码自带确定性的结构信息，而且随时在变。文档和工单没有这些，语义检索仍然是对的。论文自己也说，生产级的 SWE Agent 和通用的 LLM 应用走的不是一套复杂度预算。
- **「没有一家用框架」说的是 Coding Agent 的运行时。** 它的动作空间小到论文直接说 API 就是文件系统、终端和 git。业务 Agent 接的是告警、日志、工单、知识库、监控这些系统，工具的输入输出、权限边界、失败处理都要花功夫。论文里最接近的两句话是：接口面越大，安全保障越多，工程成本也越高；不要把每个上游 API 一对一包成工具。

还有一块是论文里没有的：**私有化交付是约束条件。** 部署、数据和权限边界得在架构设计阶段就考虑，不是最后再补。

---

## 结语：马上能用的 7 条清单

不管做不做 Coding Agent，下面这些都能直接用：

1. **看一个 Agent 工具，按 7 个子系统挨个问**：它选了哪种做法，哪一块是刻意不做。
2. **自己搭 Agent，从线性循环加一个 bash 工具开始**，观察到具体的失败再加东西。
3. **上下文文件分层放**：顶层内容进 system prompt，嵌套的等碰到再加载。
4. **工具超过 15 个再上延迟加载**；编辑工具别靠行号，模型越强，契约越严格。
5. **Skills 在前，MCP 在后**；代码靠 grep 和 tree-sitter，不建向量索引。
6. **要兜住的安全规则写进策略文件**，不要只写在 prompt 里；开了 YOLO 也要留底线。
7. **先别上多 Agent**；要上，子 Agent 留在进程内，权限不要比父 Agent 宽。

---

## 来源

- [Harness Engineering: Anatomy, Architecture, and Evolution of Coding Agents](https://arxiv.org/abs/2609.00006)：本文所有英文引句都出自这篇。它是第二版，第一版是 2026 年 4 月的研究。
- [Harness engineering: leveraging Codex in an agent-first world](https://openai.com/index/harness-engineering/)（OpenAI）：五个月零手写代码交付一个内部产品的记录，讲的是团队怎么为 Agent 设计环境。
- [Harness engineering for coding agent users](https://martinfowler.com/articles/harness-engineering.html)（Birgitta Böckeler，martinfowler.com）：从使用者的角度讲怎么让 Coding Agent 少需要监督。
- [AI 编程的核心不是 prompt，而是环境](/blog/ai-coding-environment/)：我之前写的入口层、能力层、验证层三层。
