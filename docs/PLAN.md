# Pathiel — Personal learning and knowledge system

*From pāṭha — lesson, reading.*

Status: approved product design, initial implementation handoff. This document describes intended capabilities and design judgments, not proof of implementation. The implementation agent may extend and adapt the design while preserving its domain guarantees. Follow current Ahara standards and integration contracts; the initial source delivery is not a substitute for those documents. Production auth/deployment remain dependent on Ahara Auth readiness. The initial source has not been compiled or tested at the owner's direction.

## 1. Product vision

Pathiel is a personal, adaptive learning environment that combines structured curricula, a connected knowledge base, assessments, and persistent AI-assisted tutoring.

A conventional LMS is organized around delivering a predefined curriculum to a population of students. Pathiel should instead be organized around an individual acquiring, retaining, exploring, and applying knowledge over an extended period. That distinction should drive the architecture.

Pathiel should combine the strongest aspects of several categories of learning software without attempting to reproduce all of them.

| System | Capability worth incorporating |
|---|---|
| University LMS | Structured curricula, lessons and assessments |
| Obsidian | Connected knowledge, backlinks and personal annotations |
| Anki | Knowledge retention and targeted review |
| University textbooks | Substantive, organized written material |
| Research libraries | Primary sources, papers and references |
| AI tutors | Explanations, exploration, individualized feedback |
| Skill trees | Visible progression and branching specializations |

The unifying feature is that these capabilities operate on **the same underlying body of knowledge and learner history**.

A conversation with Claude about gradient interference should not be an isolated conversation. It should be capable of enriching your notes, identifying a knowledge gap, recommending prerequisite material, producing new practice questions, and suggesting a deeper exploration of multi-task optimization. Months later, a conversation with ChatGPT should be able to pick up that educational context without you having to reconstruct it.

### North star

Pathiel is successful when:

- You can systematically develop advanced knowledge without wasting time repeating material you already understand.
- You can explore an interesting tangent without losing your position in a larger curriculum.
- Knowledge acquired through reading, assessments, experimentation, and external conversations accumulates coherently.
- The system helps identify what you understand, what you only recognize, and what you repeatedly struggle with.
- Adding an entirely new field of study requires new educational content, not new application functionality.

## 2. Core domain model

Build the framework around six core domain areas. These are conceptual boundaries, not necessarily separate services or database schemas.

| Domain | Responsibility |
|---|---|
| Curriculum | Learning paths, topics, sequencing, branches and learning objectives |
| Knowledge | Explanations, concepts, terminology, derivations, articles and reference material |
| Resources | External videos, courses, papers, books, repositories and datasets |
| Assessment | Questions, exercises, quizzes, tests, rubrics and attempts |
| Learner | Progress, demonstrated understanding, annotations and knowledge gaps |
| Guidance | Recommendations, review priorities and proposed curriculum extensions |

MCP is an interface to these domains, not a domain of its own.

### 2.1 Curriculum: paths, topics and branches

A **learning path** is a deliberately constructed route toward a learning objective. It is not simply a folder of educational material.

A **topic** is a reusable, coherent unit of study that defines what should be understood and organizes the material necessary to develop that understanding. A topic can contain multiple lessons, readings, exercises, resources, and assessments. Topics should vary naturally in size and depth.

A **branch** is an alternative or supplementary route through topics. It can diverge from the primary path, rejoin it, or lead into a specialization.

Illustrative curriculum structure (not the finished deep learning curriculum):

```mermaid
graph TD
  Math[Mathematical foundations] --> NN[Neural network internals]
  NN --> Opt[Optimization and gradients]
  Opt --> Train[Training dynamics]
  Train --> Att[Attention and transformers]
  Train --> Rep[Representation learning]
  Train --> Multi[Multi-task learning]
  Att --> MoE[Mixture of experts] --> Router[Router training and expert collapse]
  Rep --> SSL[Self-supervised learning] --> Collapse[Representation collapse]
  Multi --> Interference[Gradient interference] --> Meta[Meta-learning and adaptation]
  Opt -.-> Interference
  Router --> Research[Research and applied problem solving]
  Collapse --> Research
  Meta --> Research
```

A useful distinction is between the structure of a curriculum and the relationships within knowledge itself.

| Relationship | Meaning |
|---|---|
| Prerequisite | Understanding A is necessary or strongly beneficial for understanding B |
| Progression | B is the recommended next topic in a particular path |
| Extension | B explores a deeper or more specialized aspect of A |
| Related | A and B have a meaningful conceptual relationship |
| Reference | One piece of material cites or explains another |

These should not be collapsed into a generic link with no semantics. Conversely, they do not require five different graph implementations.

A topic should be reusable across multiple learning paths. Probability distributions, for example, could appear in deep learning, Bayesian statistics, computational physics, and procedural generation without duplicating the underlying educational content.

The path supplies the context, sequencing, depth expectations, and selection of material.

**Progression should be advisory by default.** You should be able to navigate ahead, skip familiar material, or pursue a tangent without having to unlock every preceding topic.

### 2.2 Knowledge: an actual body of educational material

This is where Pathiel substantially differentiates from a curated course directory. The system needs a first-class, addressable knowledge library containing internally hosted educational material.

| Content type | Purpose |
|---|---|
| Lesson | Structured instruction on a subject |
| Concept | Explanation of a mechanism, idea, or theoretical construct |
| Term | Concise definition, terminology and aliases |
| Article / white paper | Extended treatment, synthesis or investigation |
| Worked example | Step-by-step mathematical or practical demonstration |

These can share a common rich-content representation with type-specific metadata. They do not each need their own publishing subsystem.

Content rendering should support mathematical notation, code with syntax highlighting, diagrams, images, tables, citations, internal links, and embedded or linked external media.

Every entry should be independently searchable, linkable and annotatable, even outside its original curriculum.

Consider a lesson on mixture-of-experts architectures. The lesson could link directly to concept pages explaining categorical distributions, softmax, conditional computation, load-balancing loss, and expert specialization. Each of those pages exposes backlinks to the lessons and papers that use it.

Pathiel consequently develops into a knowledge reference system that remains useful **after you finish studying a subject**.

### 2.3 Resources: curated external material

External material should be reusable records, rather than URLs buried inside lesson text.

A resource record should support its title, authors or institution, URL, resource type, publication information, and relevant sections or timestamps.

Its association with a topic should explain why it is relevant, whether it is core or supplementary material, and what you should understand after consuming it.

Example resource association: Stanford CS336 — Attention Alternatives and Mixture of Experts, university lecture, core material. Purpose: understand sparse conditional computation, routing, expert capacity, and the motivation for distributing model parameters across experts. Associated concepts: sparse activation, top-k routing, load balancing, expert parallelism. See https://cs336.stanford.edu/.

One paper or lecture can be associated with several topics, with a different educational purpose in each.

YouTube and similar videos should be playable inline where supported. There is no reason to build a video hosting or streaming platform.

### 2.4 Assessment: understanding rather than completion

Assessment needs to be considerably more expressive than conventional multiple-choice quizzes.

The original motivation for Pathiel was encountering advanced questions where you understood the terminology but could not reason through the problem. The assessment system should specifically address that distinction.

| Question type | What it evaluates |
|---|---|
| Single/multiple choice | Recognition and conceptual distinctions |
| Short answer | Recall and understanding without prompting |
| Mathematical problem | Derivation and quantitative understanding |
| Scenario-based problem | Application of knowledge to unfamiliar situations |
| Free-form explanation | Depth and coherence of understanding |
| Practical exercise | Implementation, experimentation and analysis |

Questions should be reusable across assessments and linked to the concepts and learning objectives they evaluate.

The same question bank should support several assessment modes:

| Mode | Behavior |
|---|---|
| Diagnostic | Identify existing competence before studying a topic |
| Practice | Immediate feedback, explanations and references |
| Quiz | Evaluate understanding of a specific topic |
| Test | Evaluate retention and application across multiple topics |
| Review | Revisit previously misunderstood or insufficiently retained material |

Questions with deterministic answers can be graded directly. More advanced questions should support model answers, evaluation rubrics, self-assessment, and grading through external AI tutors.

For example, a scenario-based question should be able to evaluate whether you identified relevant constraints, proposed a reasonable solution, understood its limitations, and considered alternative explanations—not merely whether you included particular keywords.

Every assessment attempt should retain its answers, evaluation, feedback, and associated content revision. This provides the foundation for individualized learning.

### 2.5 Learner model: persistent understanding

Avoid reducing educational progress to percentages. Watching every video in a course does not demonstrate understanding. Correctly answering a multiple-choice question does not necessarily demonstrate the ability to apply a concept.

Pathiel should distinguish three dimensions:

| Dimension | Information |
|---|---|
| Activity | What you have read, watched, attempted or completed |
| Understanding | What you have demonstrated, self-reported or struggled with |
| Retention | Whether previously demonstrated understanding remains current |

Illustrative learner profile: backpropagation and gradient descent demonstrated; gradient interference and expert load balancing developing; loss landscape geometry familiar; router gradient dynamics not assessed; numerical stability review needed. An identified gap might be understanding how auxiliary losses influence optimization but having difficulty explaining their interaction with expert specialization. Evidence might be two practice responses and one tutor observation. These examples are illustrative, not observations about the owner.

The underlying information is more important than the visualization. Pathiel should retain evidence from assessments, tutor observations, user corrections, self-reported familiarity, and successful practical exercises. Different evidence types should have distinguishable provenance and reliability.

Initially use understandable, evidence-based rules rather than introduce a sophisticated probabilistic learner model. There is room later for Bayesian knowledge tracing or more advanced adaptive learning algorithms if the accumulated data justifies them.

### 2.6 Personal knowledge and guidance

Personal learning artifacts should attach to the curriculum and knowledge library without modifying the authoritative educational material.

| Artifact | Example |
|---|---|
| Note | My own explanation of how a concept works |
| Gotcha | A distinction or subtlety I frequently overlook |
| Open question | Something I still do not understand |
| Learning observation | Evidence that I understand or struggle with something |
| Recommendation | A resource, exercise or topic worth pursuing |
| Curriculum proposal | A suggested new topic, branch or change in depth |

These have different semantics, even though several could share a common underlying annotation representation.

For example, a gotcha should be available during review. An unresolved question should remain discoverable until addressed. A curriculum proposal should be actionable. A learning observation should contribute to the learner profile.

This is the mechanism that makes external AI conversations meaningfully persistent.

## 3. Content and system boundary

This should be one of Pathiel's strongest architectural guarantees. There are actually three boundaries, rather than two:

| Layer | Owns |
|---|---|
| System | Educational capabilities, rendering, behavior and rules |
| Content | What is being taught and how it is organized |
| Learner state | Individual interactions, understanding and adaptations |

Educational content (deep learning, music production, comparative religion, computational geography, etc.) interacts with the framework through a versioned content contract. Personal learning state references content through stable identities.

### Content authoring and portability

A versioned, declarative content package format using structured metadata and Markdown for rich educational material is recommended.

Illustrative structure (not prescribed):

```text
deep-learning/
  manifest.yaml
  paths/
  topics/
  concepts/
  lessons/
  articles/
  assessments/
  resources/
  assets/
```

The precise format is an implementation decision. The important capabilities are:

- Bulk authoring and import by coding and research agents.
- Validation of identifiers, references, content structure, and prerequisite relationships.
- Export of existing educational material.
- Stable identities across content revisions.
- Updating educational content without losing notes or historical assessment attempts.
- Adding a new subject without modifying the frontend or backend implementation.

Make PostgreSQL the sole authoritative educational library from the first authored record onward. Fresh databases contain schema only — never a checked-in repository curriculum or seed. Structured packages serve as a portable transfer/recovery format, while web authoring, content agents, and tutor draft bundles all operate on the same revision-aware content service with per-revision provenance and conflict detection, independently of application releases.

That also allows MCP to create new draft educational material without needing Git access. Personal information should never be exported into public content packages implicitly, particularly given that Pathiel's repository is public.

### What the framework must not know

The system should not contain hardcoded knowledge of transformers, mathematical prerequisites, research papers, neural networks, or any other subject. It understands concepts such as prerequisites, assessments, learning objectives, mathematical content, proficiency, and related material. That is the reusable abstraction.

## 4. Application experience

Organize the application around six primary experiences rather than numerous feature-specific screens.

| Experience | Primary capabilities |
|---|---|
| Overview | Resume learning, recent activity, recommended next steps, outstanding questions |
| Learning paths | Expandable curriculum outline, branch visualization, progress, prerequisites and depth |
| Knowledge | Rich reading experience, full-text search, glossary, related concepts, backlinks |
| Assessments | Interactive questions, quizzes, tests, feedback and attempt history |
| Notebook | Personal notes, gotchas, questions and tutor observations |
| Review | Knowledge gaps, targeted practice, retention and recommended material |

The reading experience should integrate related knowledge and personal annotations directly. You should not have to navigate to a separate notebook every time you want to see a gotcha associated with a topic.

The curriculum visualization should support both a structured outline and a graph. Graphs are particularly useful for understanding branch relationships, but a large knowledge graph is generally a poor primary reading and navigation interface.

Content authoring and editing should also be possible within the application, although prioritize efficient structured imports and MCP authoring over building a sophisticated visual CMS initially.

The UI should give the reading material sufficient space and support math, diagrams, code and references. A topic page should expose its objectives, lesson, resources, related knowledge and contextual notes without forcing the user into separate tools. UI layouts are design intent, not prescribed implementation.

## 5. MCP integration

**MCP should be a first-release capability, not a later integration.** It is central to how Pathiel is intended to be used. The system should function as a persistent educational context shared across different AI assistants.

### 5.1 Conversation lifecycle

1. Study a topic: read lessons, follow resources, attempt exercises.
2. Discuss with ChatGPT or Claude: the tutor retrieves curriculum and learner context through MCP.
3. Capture educational outcomes: notes, knowledge gaps, corrections, questions and recommendations.
4. Adapt learning: targeted exercises, review material and new curriculum branches.
5. Continue with persistent context: the next tutor can retrieve accumulated learning history.

### 5.2 MCP capability surface

Expose semantic educational operations rather than generic database CRUD tools. These are illustrative capabilities, not finalized tool signatures.

| MCP operation | Responsibility |
|---|---|
| `search_knowledge` | Find relevant topics, concepts, lessons and resources |
| `get_learning_path` | Retrieve curriculum structure and branches |
| `get_learning_context` | Retrieve a topic alongside objectives, prerequisites and personal learning history |
| `get_learner_profile` | Retrieve understanding, knowledge gaps and relevant prior evidence |
| `record_learning_session` | Capture multiple outcomes from a tutoring conversation |
| `manage_annotations` | Create, revise and resolve notes, gotchas and questions |
| `get_assessment` | Retrieve suitable questions without exposing hidden answer keys |
| `submit_assessment` | Record answers, evaluations and supporting evidence |
| `get_recommendations` | Retrieve pending guidance and recommended review material |
| `propose_content` | Create or extend draft educational material |
| `propose_path_change` | Suggest new branches, prerequisites or curriculum extensions |
| `apply_path_change` | Apply authorized changes to a personal learning path |

`record_learning_session` is particularly important. It should allow an assistant to persist a set of related observations in one operation, rather than require a separate tool call for every individual note.

### 5.3 Example conversation outcome

Suppose a 30-minute discussion about mixture-of-experts training discovers that the learner understands conditional computation but is confusing expert specialization with routing collapse.

The session could produce the following structured outcomes:

- **Note:** Load balancing addresses utilization and computational capacity, not necessarily semantic specialization.
- **Gotcha:** A skewed distribution of expert assignments does not by itself demonstrate routing collapse.
- **Learning observation:** Difficulty distinguishing the optimization objective from the behavior it is intended to induce.
- **Open question:** How can auxiliary losses affect specialization during training?
- **Recommended exercise:** Compare several hypothetical expert-utilization distributions and determine what additional evidence would be needed to diagnose routing collapse.
- **Proposed curriculum extension:** Optimization under competing objectives and gradient interference.

These outcomes become independently useful within Pathiel rather than simply being stored as a conversation summary. The distinction between an observation and a demonstrated capability matters. An assistant should not mark a concept as mastered simply because it provided a comprehensive explanation.

### 5.4 Adaptive curriculum

Preserve the distinction between the authored curriculum and the personal learning trajectory. If a tutor discovers a significant gap in information theory, it should be able to recommend a remedial branch. If the learner develops an interest in neurosymbolic learning, it should be able to propose an entirely new specialization.

Accepted changes become part of the personal path without silently rewriting the canonical curriculum. New general-purpose educational material can be promoted from drafts into the shared content library separately.

### 5.5 MCP limitations and authority

MCP does not automatically give Pathiel access to complete ChatGPT or Claude conversation histories. The assistant must explicitly send relevant outcomes through tool calls. Conversation references and excerpts should be retained when available, with source attribution.

Both ordinary learning records and user-authorized content changes should be writable through MCP. Canonical content publication and destructive operations should have distinguishable authority.

ChatGPT and Claude support authenticated remote MCP integration, although authentication discovery and client registration requirements differ. Pathiel should use the Ahara authentication system rather than introduce its own independent identity provider. Verify current platform and client contracts during deployment.

## 6. Technical architecture

No specialized infrastructure stack is needed. Use the existing Ahara platform.

```mermaid
graph TD
  Web[React / TypeScript web app] --> Ahara[Ahara ALB and identity]
  ChatGPT[ChatGPT] --> Ahara
  Claude[Claude] --> Ahara
  Ahara --> HTTP[HTTP API]
  Ahara --> MCP[MCP adapter]
  HTTP --> App[Shared application and domain logic]
  MCP --> App
  App --> PG[(Pathiel PostgreSQL database on shared RDS)]
```

| Component | Proposed approach |
|---|---|
| Frontend | React, TypeScript, Vite; Ahara frontend standards |
| Backend | Rust, modular application architecture |
| Database | PostgreSQL using the existing shared RDS |
| Knowledge relationships | Relational graph representation |
| Search | PostgreSQL full-text search initially |
| Rich content | Markdown-based rendering with math, code and diagram support |
| MCP | Remote MCP adapter over shared application services |
| Static assets | Existing Ahara website and object-storage patterns |
| Authentication | Ahara Auth and shared Cognito |
| Infrastructure | Existing Terraform modules and shared ALB |
| Deployment | Existing Ahara CI/CD workflow |
| Observability | Existing Ahara observability integration |

Do not introduce a dedicated graph database merely because the curriculum is graph-shaped. Its expected traversals—prerequisites, related material, backlinks, curriculum membership—are well within PostgreSQL's capabilities.

Similarly, semantic search and embeddings could become useful as the knowledge library grows, but they are not necessary to establish the first usable product.

The graph, assessment, curriculum, and learner logic should live behind shared application interfaces used by both the frontend API and MCP. There should not be duplicate implementations of educational behavior.

### Ahara-specific considerations

The existing platform explicitly requires shared infrastructure rather than per-application VPCs, databases, load balancers, or identity pools. Its preferred Rust Lambda integration is `lambda_http`.

The new Ahara Auth repository describes agent sign-in, resource-bound token audiences, and shared application registration. Pathiel should consume those capabilities once they are operational.

The responsible implementation agent should follow the current authoritative documents:

- [Ahara platform integration guide](https://github.com/chris-arsenault/ahara/blob/main/INTEGRATION.md)
- [Ahara architecture](https://github.com/chris-arsenault/ahara/blob/main/docs/architecture.md)
- [Ahara engineering standards](https://github.com/chris-arsenault/ahara-standards/blob/main/standards/README.md)
- [Ahara Auth](https://github.com/chris-arsenault/ahara-auth)

The specific remote MCP hosting arrangement still needs verification against ALB transport constraints and the evolving authentication implementation. Do not force a particular MCP runtime or build an alternative authentication system to work around the current problems.

## 7. Initial learning path: Advanced deep learning

The initial path should be designed for an experienced software engineer who already has conventional machine learning knowledge, rather than someone learning ML for the first time.

The objective is to develop the ability to reason about advanced learning systems, training behavior, architectural choices, research papers, and unfamiliar problems.

The following is the proposed curriculum scope, not the finished content.

| Area | Role | Topics |
|---|---|---|
| Mathematical foundations | Diagnostic and gap-filling | Linear algebra, matrix calculus, probability, information theory, numerical optimization, stochastic processes |
| Neural computation | Core | Backpropagation, autodifferentiation, initialization, normalization, activation functions, numerical stability |
| Optimization and training dynamics | Core | Loss landscapes, gradient behavior, regularization, convergence, competing objectives, generalization, failure modes |
| Representation learning | Core | Latent spaces, embeddings, contrastive learning, self-supervised learning, representation collapse, disentanglement |
| Advanced neural architectures | Specialization | Attention, transformers, conditional computation, MoE, routing, state-space models, architectural inductive biases |
| Reinforcement learning | Specialization | MDPs, value functions, policy gradients, actor-critic methods, reward design, exploration, model-based learning |
| Multi-agent learning | RL extension | Stochastic games, coordination, credit assignment, decentralized learning, emergent behavior and partial observability |
| Multi-task and meta-learning | Specialization | Transfer, adaptation, gradient interference, continual learning, catastrophic forgetting, learning to learn |
| Probabilistic and generative models | Specialization | Variational inference, Bayesian learning, latent variable models, diffusion, generative objectives |
| Deep learning systems | Cross-cutting specialization | Scaling laws, distributed training, mixed precision, parallelism, computational efficiency |
| Research methodology | Cross-cutting practice | Paper analysis, reproductions, ablation studies, experimental design, interpreting empirical results and developing hypotheses |

The curriculum should draw on the courses discussed earlier—[Stanford CS336](https://cs336.stanford.edu/), [CS234](https://web.stanford.edu/class/cs234/), [CS330](https://web.stanford.edu/class/cs330/), [Berkeley CS285](https://rail.eecs.berkeley.edu/deeprlcourse/), [MIT deep learning coursework](https://deeplearning6-7960.github.io/)—and extend them with primary research, original explanatory material, derivations, worked examples, and assessments.

Research methodology should run throughout the curriculum, rather than exist exclusively as a final module.

The eventual deep learning content deserves its own substantial research and authoring effort. It should not be generated as a few paragraphs per topic with links to university videos.

## 8. Implementation plan

The following phases represent meaningful deliverables rather than prescribed implementation tasks. The responsible coding agent should adapt them to Ahara's standards and the actual implementation environment.

### Phase 1 — Domain foundation and content contract

Establish the reusable learning framework. Deliver the domain model, persistence, content representation, relationships, package import/export, revision handling, and validation. Use a small amount of real deep learning material to validate the design rather than relying exclusively on artificial fixtures.

**Acceptance outcome:** A curriculum containing reusable topics, lessons, concepts, papers, resources, questions, and branching relationships can be authored, imported, queried, revised, and exported without subject-specific application code.

### Phase 2 — Curriculum and knowledge experience

Deliver the usable learning and reading environment. Implement curriculum navigation, branch visualization, topic pages, rich content rendering, embedded media, search, concept navigation, backlinks, and basic learning activity tracking. Include practical content authoring capabilities.

**Acceptance outcome:** You can independently navigate and study a real learning path, follow references, explore related concepts, pursue a branch, and resume the original path.

### Phase 3 — Assessments and learner modeling

Deliver the interactive assessment framework and persistent personal learning state. Support question types, feedback, assessment composition, historical attempts, learner observations, proficiency evidence, notes, gotchas, open questions, and targeted review.

**Acceptance outcome:** Pathiel can distinguish familiar material from demonstrated understanding, identify gaps across concepts, and recommend appropriate review based on recorded evidence.

### Phase 4 — MCP tutoring and adaptive learning

Deliver the external AI integration. Expose curriculum and learner context, session recording, assessment interactions, annotations, recommendations, draft content authoring, and personal curriculum changes. Validate equivalent workflows through both ChatGPT and Claude when the authentication environment permits.

**Acceptance outcome:** A tutoring conversation in one external assistant can produce persistent educational outcomes that appear in Pathiel and are available to another assistant in a subsequent conversation.

### Phase 5 — Deep learning curriculum development

Research, author, and populate the substantive initial curriculum. Develop the curriculum in depth, including original instructional material, authoritative resources, papers, mathematical explanations, practical exercises, diagnostics, and scenario-based assessments.

This effort can begin once the content contract is stable; it does not need to wait for all framework features to be complete.

**Acceptance outcome:** The curriculum is sufficiently substantive that Pathiel becomes a primary learning environment rather than merely an index of external courses.

### Phase 6 — Ahara production integration

Complete platform registration, infrastructure, deployment, authentication, and remote MCP connectivity using the existing platform capabilities. This phase depends on the resolution of the current Ahara Auth issues, but local application development and content authoring should not.

**Acceptance outcome:** A deployed and persistent Pathiel application with authenticated web and MCP access, operating under Ahara's established security and infrastructure model.

## 9. Scope discipline

The following distinctions keep the first release manageable without sacrificing expressiveness.

| Build into the first release | Defer unless justified |
|---|---|
| Branching curricula | Automated curriculum generation engines |
| Rich instructional content | Fully general-purpose visual CMS |
| Concept relationships and backlinks | Dedicated graph database |
| Full-text search | Semantic retrieval infrastructure |
| Diagnostic and advanced assessments | Automated examination proctoring |
| Evidence-based learner profiles | Advanced probabilistic knowledge tracing |
| Targeted review | Elaborate spaced-repetition optimization |
| External AI tutoring through MCP | Built-in AI chat platform |
| Structured content packages | SCORM, xAPI and institutional LMS interoperability |
| Personal learning trajectories | Classroom administration, cohorts and certifications |
| Practical exercise descriptions and evaluation | Hosted code execution and notebook infrastructure |

These are release-scope decisions, not permanent prohibitions on extending the architecture.

## 10. Definition of a successful first release

The strongest end-to-end acceptance scenario would be:

1. Begin studying mixture-of-experts architecture.
2. A diagnostic assessment identifies a gap in understanding of training objectives.
3. Follow a supplementary branch, read an internally authored explanation, watch part of a Stanford lecture, and inspect a research paper.
4. Discuss the material with ChatGPT through MCP.
5. ChatGPT records notes, gotchas, a learning observation, and an additional exercise.
6. Pathiel incorporates the relevant information into the notebook, learner profile, and review recommendations.
7. Complete a scenario-based assessment.
8. Days later, Claude retrieves the learning history and continues the discussion at an appropriate level.
9. Add an unrelated learning path using the same framework, without changing application code.

If that works coherently, the foundation is sound.

The principal design decision is that **Pathiel owns the persistent learning state and educational knowledge, while external AI assistants act as interchangeable tutors, researchers, assessors, and content authors.** This gives it adaptive capabilities without requiring another AI agent harness.

The proposed technical stack, six domain areas, content-package approach, and evidence-based learner model are approved design recommendations. Remaining technical uncertainty is primarily remote MCP hosting and authentication compatibility with the evolving Ahara Auth system.
