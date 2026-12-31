---
description: "A path for the time you have left"
argument-hint: "[course and time left]"
---

The student asked for: $ARGUMENTS

If that is empty, use what they attached or were just talking about. If there is nothing, ask what they want to work on, in one short question.

Call the ProfX tool `next_step` with intent `catchup` and follow it, using the exam-prep skill. If you do not know the time left, ask for only that. Then follow the move: with only hours left that is a time plan in the chat first, otherwise show the path and start the first lesson.
