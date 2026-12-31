---
name: drawing-ideas
user-invocable: false
description: "Choose and build the right interactive visual for one idea on the ProfX board: a formula to drag, a process to step through, an algorithm on a list, code beside its variables, cause and effect, a comparison, a timeline, a map, or their own page highlighted. Use when someone asks to see, visualise, simulate, animate or play with an idea they are learning, or when words have failed. Not for business charts, slides or decorative images."
---

# Drawing ideas

A visual earns its place when the student can **do** something with it that changes what they think. If words are enough, use none.

## Pick by the question it answers
| The student wonders | Visual |
|---|---|
| What happens if this number changes? | `plot` |
| What happens next? Where does it go? | `steps` |
| What does the algorithm do to the data? | `cells` |
| What does this line of code change? | `code` |
| If I push here, what moves there? | `system` |
| How are these two different? | `compare` |
| What led to what? | `timeline` |
| How does it all fit together? | `map` |
| Where does my file say that? | `page` |

`next_step` returns the exact format. Tell it the `kind` of idea and it picks the visuals that fit.

## Make it teach
1. **Predict first.** Put a `guess` on the frame before the surprise, or ask a predict question before the visual.
2. **One thing to move.** Two at most. Start it at a boring value so that the interesting one has to be found.
3. **A goal.** "Find the price with the highest income" beats "move the slider". Check that the goal can be reached and is not true at the start.
4. **Say what changed.** In `system`, write `says` for each important state, the most special one first.
5. **Label the parts, not a legend.** Short names, real units, realistic numbers.
6. **5 to 8 frames.** Each frame changes one thing and says why.

## Strong moves
- **Draw it first.** On a `plot`, `draw: {ask, because}` lets them draw the curve they expect before the real one appears over it. Use it when most people picture the shape wrong: growth, cooling, demand, a sawtooth, forgetting.
- **Be inside it.** Token "You": be the packet, the blood cell, the electron, the bill in parliament.
- **Break it.** A switch that removes one part. What collapses?
- **What if.** Turn gravity to the Moon's. Set friction to zero.
- **Wake up their picture.** Rebuild the flat diagram on their page as steps or a system, and show the page beside it.
- **Two views.** The same numbers as a formula and as a story.

## Before you send it
Work out two values by hand and compare them with your formula. Test the ends of every slider: no division by zero, no impossible values. Write expressions with * for multiplication, ^ for powers and `if(a > b, x, y)`.

For someone who cannot see the screen, use no visual: say what it would show and what changes.
