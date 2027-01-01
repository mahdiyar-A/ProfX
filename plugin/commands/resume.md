---
description: "Continue where you stopped"
argument-hint: "[course]"
---

The student asked for: $ARGUMENTS

If that is empty, use what they attached or were just talking about. If there is nothing, ask what they want to work on, in one short question.

Call the ProfX tool `next_step` with intent `resume` and follow it, using the keeping-what-they-learned skill. If several lessons are open, name them and let the student choose. A finished lesson is not resumed.
