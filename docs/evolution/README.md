# Sky Shield: Gameplay Evolution (baseline 0.26.0)

Audit and plan written on 2026-12-05 in answer to the "gameplay evolution, strategic depth and production roadmap" brief. **No game code was changed.** Everything below is a proposal that waits for approval.

## الخلاصة

- **ما وجدته:** الأساس التقني متين، والمعركة بلوحة الإطلاق هي هوية اللعبة. لكن قرارات اللاعب خارج المعركة لا تؤثر تقريباً. قِستُ ذلك بلاعبَين آليَّين، كل منهما لعب كل مرحلة 20 مرة:
  - الترقية من المستوى 1 إلى 3 لا تكاد تغيّر النتيجة؛
  - الذخيرة المجانية لم تنفد في أي مباراة، فالمستودع بلا دور؛
  - المدينة جميلة لكنها للزينة فقط؛
  - الحملة كلها نحو 4 دقائق من القتال؛
  - الزعيم بلا مراحل.
- **خطر تقني مهم:** أي تغيير في صيغة الحفظ يمسح تقدّم اللاعب بصمت، ولا توجد نسخة احتياطية. هذا يجب إصلاحه قبل أي إصدار.
- **الاقتراح:** ربط المدينة بالمعركة بمبانٍ قليلة قوية:
  - **رادار** يكشف التهديدات أبكر في نصف السماء الذي يقف فيه؛
  - **ورشة ذخيرة** تنتج ذخيرة بعد كل فوز؛
  - **أهداف اختيارية** لكل مرحلة تعطي الإعادة معنى؛
  - **زعيم بثلاث مراحل**؛
  - **تهديدان جديدان** يطرح كل منهما سؤالاً مختلفاً؛
  - **شاشة استعداد** قبل المعركة؛
  - **مدينة تتفاعل** مع المعركة: إنذار أثناءها، وأضواء الأحياء بعدها.
- **الترتيب:** أولاً حماية الحفظ وأداة لقياس الاقتصاد، ثم تجربة 30 لاعباً، ثم التطوير حسب نتائجها. العوالم الجديدة تأتي فقط بعد نجاح العالم الأول.

## Documents

| # | Document | What it answers |
| --- | --- | --- |
| 1 | [Project audit report](01-PROJECT-AUDIT.md) | What really exists, measured gameplay, technical risks, weaknesses, opportunities |
| 2 | [Game design evolution](02-GAME-DESIGN-EVOLUTION.md) | Identity, core loop, city, combat, threats, boss, economy, progression, UX, worlds |
| 3 | [Feature priority matrix](03-FEATURE-PRIORITY-MATRIX.md) | P0–P3 with value, cost, dependencies, risk; what is not recommended |
| 4 | [Technical implementation plan](04-TECHNICAL-IMPLEMENTATION-PLAN.md) | Module changes, data model, tests, performance, persistence and security |
| 5 | [Release readiness plan](05-RELEASE-READINESS-PLAN.md) | Every remaining real-world task and its owner; release gates |
| 6 | [Development roadmap](06-DEVELOPMENT-ROADMAP.md) | Phases A–E, milestones M27–M34, durations, acceptance, approvals needed |

## How the numbers were measured

- **Gameplay numbers** come from the battle simulation (`StageSim`), played by the scripted players in `tests/helpers.ts`. Each stage was played 20 times per player type and level, at Standard difficulty. They are not playtest results: real players will do worse.
- **Performance numbers** come from the Android emulator ([PERF_BUDGETS.md](../PERF_BUDGETS.md)). They are not real-phone results.
