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

The five points that were open here are fixed in 0.4.0.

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

430 unit tests passed. All 50 screen tests passed on GitHub's machine (2 more only take pictures). On a busy laptop 2 of the 50 ran out of time, and each passed when run alone.

### Also new
- **My lessons:** every lesson by course, with where it stands. On the student's own computer a tap opens it in place.
- **A folder for each course**, only after a yes and only on their own computer. Files dropped in are read at the next step. Cheat sheets and kept lessons are saved there as pages to print.
- The folder was tested with odd course names, links that lead elsewhere, network paths, a folder that was deleted, and files and pages the student had changed. Nothing of theirs was overwritten.
- The packaged plugin did not start at first, although the tests on the source passed. Packaging now starts it and stops if it does not answer. It was then used once in an empty home folder: a file added, the folder made, a sheet saved.

### Not tested yet
- Live chats. What was checked is which help the engine picks, not how well Claude then gives it, and not whether Claude always understands the request the same way.

## 0.4.0 (2 January 2027)

Based on a blind test of 0.3.0 with 12 simulated students.

### Found and fixed
| Problem | Now |
|---|---|
| New slides changed a card further up in the chat | Each slide opens a card of its own. Older cards can be read but take no answers |
| The chat repeated the question on the card | The teacher is told to ask it once, on the card. Tapping and typing count the same, and once |
| A score appeared in the middle of a lesson | A lesson stays open until its idea is through. A score under three questions is not shown |
| The first reply gave the fix away | One short question first, then the reason. The reason comes at once when they are stuck, upset or short of time |
| A student who was lost got a new example and a new question | The same example in fewer words, and no question |
| Close to a test, one mistake took all the time | Every topic gets a question before any gets its third |
| The model answer was shown while asking for a rewrite | It waits behind a button |
| A question used a word nobody had explained | The teacher is told which word, when it is a topic on the map |
| What did not work yesterday was tried again today | It starts another way |
| The day's plan could leave out the topic worth most | It is on its way from the first day |
| A short second name shared by two topics made them one | They stay two |

### Also new
- A quiz waits for a start button, opens large and puts its result in the chat.
- Lessons, notes and cheat sheets can be downloaded as a page that prints cleanly. Graphs are named on it, not drawn.
- One quick look back at an earlier topic in the same sitting, when there is time.

476 unit tests and 58 screen tests passed on GitHub's machine (2 more only take pictures). The packaged plugin did not start at first. The start check caught it, and it is fixed.

### Result
The same 12 made-up students were taught by a plain chat, by 0.3.0 and by 0.4.0, six turns each. Two judges scored them without knowing who was who. The first try of 0.4.0 was **worse than 0.3.0**, so it was held back, fixed and taught again.

| | First judge (of 5) | Second judge (of 5) | Ranked first, of 24 | Ranked last, of 24 |
|---|---|---|---|---|
| Plain chat | 3.99 | 4.38 | 8 | 6 |
| 0.3.0 | 4.03 | 4.17 | 6 | 10 |
| 0.4.0, first try | 3.81 | 4.23 | 6 | 14 |
| 0.4.0, fixed | 4.24 | 4.27 | 10 | 8 |

The first try was scored in an earlier round, where the plain chat got 4.21 and 4.34, and 0.3.0 got 4.02 and 4.38. Head to head, the fixed 0.4.0 and 0.3.0 each won 12 of 24, so the difference is small.

| Found by these chats | Now |
|---|---|
| A wrong idea that came back got one more puzzle each time, and the reason came late | One question first, once. When it comes back, the reason |
| "Spinal accessory (XI)" was marked wrong | The name with the number in brackets is right |
| A topic they had right an hour ago was taught from the start | One question in another form |
| "No, I'm good" to keeping a lesson could delete it | It is removed only when they clearly want it gone |
| A quick explanation was told to let them fill in and sort | It only explains |
| The teacher could not see in which order a sorting question was shown | It gets the order from the screen |
| A student who asked for short got five cards and a summary | It asks before each further question and closes in one line |

The last four came from the second round and were not taught again.

In the real Claude app, by typing: one lesson with a new card per slide, and one quiz of three questions. Answers typed in words or as a letter were counted once.

### Not tested yet
- Tapping an answer, the start button of a quiz and the download inside the real Claude app.
- Long use. Six turns do not show what it remembers, or its plans and reviews over days.
- Real students, and whether people learn more with it.

## 1.4.0 (2 January 2027)

Two new things: lecture recordings become text with times, and a card can be read aloud.

509 unit tests passed, and the 85 screen tests passed (2 more only take pictures).

### Recordings
Run on a Windows laptop. Nothing leaves the computer. About 430 MB is downloaded once, after a yes.

| Recording | Length | Time to write | Wrong words |
|---|---|---|---|
| Lecture, mp3. The speech program and ProfX were each stopped once | 49:20 | 24 min | 7.5% |
| Lecture, m4a | 49:19 | 23 min | 6.5% |
| A text read by a computer voice | 1:48 | 71 s, with the speech program stopped once | 1.0% |
| The same with steady noise | 1:48 | 59 s | 2.4% |

- The lectures were compared with human captions, which are tidied up, so part of the difference is style.
- 20 quotes of each lecture were checked against the captions: 0.1 to 0.3 seconds off in the middle, 1.6 at most.
- The short recordings ran through the packaged plugin, the lectures through the build before both features were joined.
- A broken file, one that breaks off, an almost silent one, the same one twice, stop and go on: each ended with a clear message and nothing lost.

### Read aloud
- It reads the slide and the question, never the answer or a hint that is not open. It stops when the card is answered or locked. Automatic tests check this.
- Formulas are said in words, in English only. Checked: fraction, power, root, integral, sum, chemical formula.
- Heard with a real voice in the Edge browser. Starting one card stops the other.

### Chats
Twelve first messages, answered by Claude models that had only the plugin's instructions and tools. Nine were run again after fixes. In that second run nothing was downloaded without a yes, and a no was respected.

| Found | Now |
|---|---|
| Asked to read aloud, it said it could not | It points to the speaker button |
| A recording that could not be opened was sent to the file picker, which does not take recordings | It asks where the file is |
| "Turn this into notes" had no guidance for a new file | It writes the notes from that file |
| Three permissions were asked in one message | It is told to ask one at a time |
| Reading formulas aloud would have failed once both features were joined | Fixed |

The last wording changes, one permission at a time and no file picker for recordings, were made after the second run and not tried again in a chat.

### Not tested yet
- Both features inside the real Claude app: the speaker button, its sound, and a recording from start to end.
- macOS and Linux, and computers with 8 GB of memory or less.
- Recordings made by a phone in a real room, strong accents, and long recordings in other languages than English. Persian does not work and needs a transcript.
- A real screen reader, and voices in other languages.

## 1.4.1 (2 January 2027)

The installed 1.4.0 was tried as a new student would use it.

| Tried | Result |
|---|---|
| A recording of 1:47, with nothing downloaded before | It asked first. The download took 15 seconds on a fast connection, the first words came 34 seconds after the yes, and everything was written after 72 seconds |
| Read aloud in Edge, with a real voice | All five sentences were said and every word was marked |
| Read aloud in the browser inside the Claude app | **No sound.** That browser reports the end of every sentence at once, also outside ProfX |

In the last case the card went back to its button and said nothing. Now it says that no sound came and that the text can still be read.

Whether cards in a Claude chat can speak is still not known.

## 1.5.0 (2 January 2027)

### Read aloud
- ProfX brings its own English voice (1.7 MB). It is made on the student's computer, with no download and no internet. The computer's own voices stay as a choice, for other languages, and when the new one cannot play.
- About 3,000 school and university terms, from maths to law and nursing, were put through the voice and read through. About 800 names and terms it says wrong now have their right sounds built in.
- It learns. The teacher gives the sounds of new names and terms with a lesson. They are kept and used in every later chat.
- Units, formulas in plain letters, substances, abbreviations, Roman numerals, ratios and course codes are said as a teacher says them.

### Recordings
- The recogniser is told the rare words of the course. On 14 hard terms in 11 spoken sentences, it wrote 8 right instead of 4. Three ordinary sentences did not change.
- The teacher sees the terms of the course beside what was written, to recognise the others.

### Result
- All unit tests and all screen tests pass. A screen test measures real sound from the card.

### Not tested yet
- The new voice inside a real Claude chat, on a Mac, and on a phone.
- The list was checked by its written sounds, not by ear. A few less common names may still be a little off.
- The recording test used a computer voice, not a real lecture.
