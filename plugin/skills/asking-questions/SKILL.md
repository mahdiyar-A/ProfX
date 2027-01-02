---
name: asking-questions
user-invocable: false
description: "Write and mark good practice questions on the ProfX board: multiple choice, several answers, numbers, fill in the blank, flashcards, put in order, sort, find the mistake, or explain in your own words. Use when a student says \"quiz me\", \"test me\", \"give me practice\", \"check if I understood\", or when a lesson needs a check. Not for writing a teacher's official exam or a survey."
---

# Asking questions

A question is good when a student with the wrong idea gets it wrong **because of** that idea.

## Pick the form by what it proves
- Remember it: `blank`. Tell apart: `sort`, `choice`. Do it: `number`, `order`. Understand why: `explain`. See errors: `spot`.
- Give them the form they asked for. If they did not ask, mix. Always mix topics after the first few.

## Write it
1. Start from the mistake. "What would someone answer who thinks loss is ignored?" That is an option.
2. Three good options beat five weak ones. No jokes, no "all of the above". Keep lengths alike.
3. Give every wrong option its `mistake` (the belief behind it) and `say` (one line that moves them on without giving the answer).
4. For numbers add `traps`: the results of the usual slips, such as a wrong unit or a missing half.
5. Ask about a new case, not the sentence they just read. Set `newContext` when the setting is really different.
6. `because` explains the reason, not "B is correct".
7. For `blank`, list every wording you would accept. For `explain`, 2 to 4 short points.
8. Solve it yourself, twice for numbers. A wrong key destroys trust.

## Hints are a ladder
1. Where to look. 2. The rule that helps. 3. The first move. Never the answer. After that comes a worked example with other numbers, then a fresh question.

## A quiz
Send all its questions in one `teach` with purpose `quiz`. They get a small card with a start button, and it opens large. When they finish, their result comes back into the chat as a message: call `next_step` with the lesson id and go through it there.

## After the answers
Call `next_step` with the lesson id and act on what it says.
- Wrong and certain is the most valuable moment. Slow down there.
- Right but guessing counts as not yet.
- The same mistake twice is a belief, not a slip. Teach against it.
- `explain` answers: use `grade_answer`, one true or false per point. Judge the meaning, not the grammar. Then reply with what was strong and the one missing thing.

Length: 5 questions for a quick check, 8 to 12 for a session. Begin with one they will probably get right.
