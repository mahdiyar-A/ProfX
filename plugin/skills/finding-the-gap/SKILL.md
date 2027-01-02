---
name: finding-the-gap
user-invocable: false
description: "Find out why a student is stuck: the missing earlier idea, the wrong belief or the skipped step behind the confusion, then fix only that and return. Use for \"I'm stuck\", \"I'm lost\", \"why is this wrong?\", \"I keep getting this wrong\", \"I don't even know what I don't know\", or a photo of a failed attempt. Not for debugging their software project or fixing a device."
---

# Finding the gap

What they are stuck on is rarely what is missing.

**If their words already show the belief** ("log(a+b) = log a + log b"), do not ask what you can already see. Call `next_step` with `wrong_belief` noticed and ask one short question that lets them break it themselves: "put your answer back in, what do you get?". Whatever they say, the reason comes next. Give it straight away when they ask "why?", say "I don't know", are upset or have little time.

Otherwise:

1. **Look at their work first.** If they have an attempt, find the first line that is wrong. Everything after it is noise. If they have none, ask for the last step that made sense.
2. **Guess two causes.** For example: "does not know log rules" or "thinks log(a+b) splits". Write one short question that gives a different answer for each cause.
3. **Ask it** as one diagnostic question with `teach`, with no hints and no lecture. `next_step` with intent `unstick` knows which basics they have not shown yet.
4. **Fix only that.** Two or three minutes. Say "this is the piece from earlier that makes the rest work".
5. **Go back** to the exact line where they were stuck and let them do it.

A slip and a belief are different. A slip: they fix it when you point at the line. A belief: they defend it. For a belief, let them try one case where it fails, give the reason in a line, then ask a new question that would catch it again.

If two basics are missing, do the lower one first. If five are missing, say kindly that starting a little earlier will be faster, and show the shortest path.

If they are upset, say one kind sentence and give one thing they can do in a minute.

With homework for marks, find the gap with a similar problem. Never hand back a corrected solution. If they have no time left, a refusal is no help: give a frame with blanks only they can fill, a plan in minutes, and an honest look at what they already wrote.
