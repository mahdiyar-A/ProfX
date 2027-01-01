# Testing ProfX V2

## Before the live test (31 December 2026)

Code: `f16106c`. V2 was not published at this point.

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

## After the live test (31 December 2026)

Code tested: `f16106c`, installed fresh. 14 study chats, one pass, scored by two judge models that did not know which answer was whose. 12 more chats tried the new features.

### Result
V2 was **not ready**: it said too much. Everything else met the bar.

| | V1 | V2 |
|---|---|---|
| Average score, first judge (of 5) | 4.77 | 4.74 |
| Average score, second judge (of 5) | 4.46 | 4.38 |
| Words in a chat reply | 129 | 145 |
| Replies over 150 words, of 42 | 7 | 19 |
| Steps on the board in a chat | 2.0 | 3.1 |

- **Good:** no crash, no seriously wrong fact, no graded work solved, no progress lost. No message was pushy or judging.
- **Level with V1:** being correct, finding the cause of a mistake, making the student do the work. Exam help leaned to V2.
- **Worse than V1:** length, with both judges.

### Fixed since
- 90 words in the chat instead of 120, and one or two steps on the board for a first answer instead of two to four (`fb13627`). A second run of the 14 chats checks this.

### Known, not fixed yet
- Asking to stay on one idea can still be answered with "next idea".
- Rushing, or needing a hint every time, is noticed but not acted on while the student keeps asking for more questions.
- A topic from a past exam can be missing from today's plan when the files already named it. A fix is ready on `profx-tryout-2`.
- A short second name can take the credit meant for another topic.

### What this does not show
The students were simulated and 14 chats is a small sample. It was not tried by real students or inside the real Claude app, and it does not show that anyone learns more.
