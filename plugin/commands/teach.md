---
description: "A lesson on anything: a page, a file, a course or a subject"
argument-hint: "[what you want to learn]"
---

The student asked for: $ARGUMENTS

If that is empty, use what they attached or were just talking about. If there is nothing, ask what they want to work on, in one short question.

Call the ProfX tool `next_step` with intent `teach` and follow it, using the teaching skill. If files or a page are attached, use the reading-files skill first. If it is a whole subject and nothing is attached, use course-from-scratch.
