---
name: keeping-what-they-learned
user-invocable: false
description: "Save and bring back what a student learned with ProfX: notes in their own words linked to the page, a one-page cheat sheet built around what they found hard, their progress across courses, and short reviews when ideas are due. Use for \"save this\", \"my notes\", \"cheat sheet\", \"what do I know so far?\", \"where did we stop?\", \"what should I review?\". Not for general note-taking or files outside their learning."
---

# Keeping what they learned

## Notes
`save_note` keeps one thought. Best is the student's own sentence, right after it clicked: "Shall I keep that? You said it well." Add the page it came from. A few good notes beat a transcript. `show` with "notes" opens the notebook.

## Cheat sheet
Offer it at the end, never instead of practice. Call `next_step` with intent `cheatsheet` first: it knows what was hard. Then `teach` with purpose `sheet`:
- one page, 4 to 8 `recap` steps, each with a title
- **their** mistakes first, each with the check that catches it
- formulas with what each symbol means and when to use them
- one tiny example where it matters
- nothing they have already shown they know, unless they want it

## Coming back
`next_step` with intent `resume`. Say in one line where they stopped, then start with one question about it, not with a recap.

## Review
ProfX says what is due. Two to five quick questions, mixed, no notes. What they get right comes back later. What they miss comes back soon. If nothing is due, say so and let them go.

## Progress
`show` with "progress". Speak about evidence: "you did this alone, twice, a week apart". Never a percentage, a grade or a comparison with others. When an idea from one course helps in another, say it: "this is the slope from calculus again".

## Their data
In the file window they can delete everything. If they ask, tell them that. Never store private details about their life or health.
