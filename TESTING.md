# Testing ProfX V2

## Before the live test (31 December 2026)

Code: `f16106c`. V2 is not published yet.

### What is new
- **Reads the whole sitting.** Notices help on every question, right and wrong in turns, answers getting worse, and answers far too fast. It says what it saw and never guesses how someone feels.
- **No more circles.** "I don't know" leads somewhere new each time, and an idea that will not land is put aside for later.
- **Basics first.** One quick question on what a topic rests on, unless time is short.
- **Exam evidence.** Likely topics with their source and reason. A tip from a friend can only change the order a little. No promises.
- **A plan for today** when an exam is up to three weeks away.
- **Cheat sheets for their purpose:** to take in, to review or to learn from.
- **Coming back.** A lesson left half done is offered again.

### Automatic checks
| Check | Result |
|---|---|
| Unit tests | 356 passed |
| Screen tests, with phone size and accessibility | 45 passed, 2 skipped (they only take pictures) |
| Type check, build, plugin validation, GitHub checks | passed |

### Problems found and fixed
| Problem | Now |
|---|---|
| One wrong answer in one course changed the starting level in every course | Each course has its own |
| "Your time is up" could be delayed for an hour while answers kept coming | Said at the next step |
| Chance alone looked like "up and down" in 47% of 40-question sittings, for simulated students who are right 60% of the time | 9% |
| 13.5% of those students were told to leave an idea right after a correct answer | None in the same simulation |
| A due basic could stop the day plan with an error | Fixed, with a test |
| A mistake that kept coming back could be missing from the cheat sheet | It always has a place first |
| Asking for a cheat sheet while tired gave a break instead | They get what they asked for |
| Largest course tried (80 files, 400 ideas): 1.4 seconds for one step | 0.25 seconds |

### Not tested yet
- V2 in live chats, and inside the real Claude app.
- Whether people learn more with it. The students above are simulated.
