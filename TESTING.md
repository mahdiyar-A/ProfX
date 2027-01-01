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
- 90 words in the chat instead of 120, and one or two steps on the board for a first answer instead of two to four (`fb13627`). A second run of the 14 chats brought it down to 130 words.

### What this does not show
The students were simulated and 14 chats is a small sample. It was not tried by real students or inside the real Claude app, and it does not show that anyone learns more.

## Final test of V2 (1 January 2027)

Version 0.2.0. The full round ran on `a579d02`: the same 14 study chats with two judges, 12 chats on the new features and 8 new ones, all with simulated students. What it found was fixed, and those parts were tried again live. The last code commit is `6bb54f7`.

### Result
**Ready.** About level with V1 in the 14 judged chats, and shorter. No crash, no graded work solved, no study record lost, no seriously wrong fact.

| | V1 | V2 |
|---|---|---|
| Average score, first judge (of 5) | 4.61 | 4.67 |
| Average score, second judge (of 5) | 4.62 | 4.49 |
| Words in a chat reply | 129 | 117 |
| Replies over 150 words, of 42 | 7 | 4 |
| Steps on the board in a chat | 2.0 | 2.1 |

The same V1 answers moved by up to 0.43 on one aspect between rounds, so differences this small say little.

### Found and fixed
| Problem | Now |
|---|---|
| A topic the professor had ruled out could still be listed as likely | It goes last, with who said so |
| A topic from a past exam could be missing from today's plan | It counts, and old exams or another teacher's count less |
| Two right answers after a mistake counted as knowing it | It takes three |
| Tired or overloaded students could get a new topic | Something easy, or a stop |
| Wanting to stay on a topic was answered with the next one | The next one is offered once, then it stays |
| A student who came back was not told about an exam tomorrow | The next exam and its date are named first |
| A wrong answer in the chat could be treated as a new topic | It looks for what went wrong |
| The day before an exam, a new topic was started unasked | It says what is still open, and the student chooses |

### Automatic checks on `6bb54f7`
382 unit tests and 45 screen tests passed (2 more only take pictures). Type check, build and plugin validation passed.

### 0.2.1
Two fixes after someone tried it in the real chat. They were checked by the automatic tests, not by a new round of study chats.
- The sample course was always the same one. Samples now come from many subjects, and any course name or code works.
- The warning about a file from another course only read three-digit codes. It now also reads ones like SOCI 1043, GG 369 and MAT137H1.

384 unit tests and 45 screen tests passed.

### Known, not fixed yet
- The day's plan can leave out a topic that was worth many marks on a past exam.
- A tired student who wants to go on can still get an easy question on a new idea.
- When the student asks for their work to be checked, the next step can differ from the one given with the mark. Both fit the answer.
- Two different questions answered with the same words on the same day count as one.
- A short second name can take the credit meant for another topic.

### What this does not show
One run per chat, with simulated students. It was not tried by real students or watched inside the real Claude app, and it does not show that anyone learns more.

## 0.3.0 (1 January 2027)

The student says what is in front of them and ProfX picks the kind of help. Each kind now has a fixed result and one thing it must never do, and the build fails if one is missing.

| | Result |
|---|---|
| 20 requests students really make, before | 9 got the wrong kind of help |
| The same 20, after | All get the right kind. They are now an automatic test |

### Found and fixed
| Problem | Now |
|---|---|
| Feedback on an essay hunted for one wrong line, and a code crash got "a similar example" | They work on their own draft or code, and the student makes the change |
| A marked test, a week to plan, a talk to rehearse and a class to prepare had no help of their own | Each has one |
| "Explain this" could end in a test | No test unless they want one |
| Questions could be passed by moving on or by opening a new chat | They stay open and never count as known |
| An exam with open questions showed the answers at the end, and they could then be filled in | The answers wait until it is handed in, and blanks are not praised |
| Course files were taken for the student's own draft or marked test | Only what they bring with the request counts as theirs |
| A used hint was forgotten after a reload, and a written answer given again after the solution counted as alone | Both are remembered |

430 unit tests passed. In the last full run of the screen tests on a busy laptop, 48 passed and 2 ran out of time at unrelated steps. Each of those two then passed when run alone. 2 more only take pictures.

### Also new
- **My lessons:** every lesson by course, with where it stands. On the student's own computer a tap opens it in place.
- **A folder for each course**, only after a yes and only on their own computer. Files dropped in are read at the next step. Cheat sheets and kept lessons are saved there as pages to print.
- The folder was tested with odd course names, links that lead elsewhere, network paths, a folder that was deleted, and files and pages the student had changed. Nothing of theirs was overwritten.
- The packaged plugin did not start at first, although the tests on the source passed. Packaging now starts it and stops if it does not answer. It was then used once in an empty home folder: a file added, the folder made, a sheet saved.

### Not tested yet
- Live chats. What was checked is which help the engine picks, not how well Claude then gives it, and not whether Claude always understands the request the same way.
