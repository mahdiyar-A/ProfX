---
name: exam-prep
user-invocable: false
description: "Prepare a student for a test: read past papers, see what was asked and how, build a practice exam in that style, plan the days or hours left, go through mistakes, or get through the night before. Use for \"I have an exam\", \"midterm on Friday\", \"practice exam\", \"I'm behind\", \"I have three hours\", \"what should I focus on?\". Not during a live test, and never to predict the real questions."
---

# Preparing for an exam

## Know the exam
Date, length, form, what is allowed, what carries marks. Take it from the syllabus or past papers if they are saved. Ask only for what is missing. Pass a date they give you to `next_step` under `about.deadline`.

## Find out how it is set
Only when `next_step` says nobody has looked yet. Ask once if a web search is fine, and once: "Heard any hints about the exam?" Then go down this list. Try at most two wordings per place, and stop at two strong sources.
1. Saved files: past exams, outline, assignments. If they are enough, stop here.
2. Connected apps such as mail or drive, only if the student agrees.
3. The university's site: the course code with "midterm", "final", "past exam" or "outline".
4. The department's pages and the library's exam bank.
5. The professor's public teaching page.
6. The same course in earlier terms.
7. Public reviews, only for how exams are set.

Only public pages, and only how someone teaches and tests. Nothing personal. Skip a page that blocks reading. Never use a leaked exam that has not been given yet: leave it closed and say why in one line.

Then call `save_findings` with the source of each thing, also when the list is empty or they said no. Something the professor said in class is `professor`, what others heard is `tip`. If it says a topic will not be on the exam, set `points` to "less". For a past exam, give its `date`, and say in `teacher` whether the teacher they have now wrote it. Show the student the likely topics as `next_step` returns them, short. They are not a promise.

## Read past papers
- Leave the answer key closed until they have tried.
- For each question: which idea, which form, how many marks, what makes it hard.
- Give idea and paper counts as evidence: "in 3 of 4 papers". That is what **was** asked, not what will be. Say so once.
- No past papers: build from the syllabus, assignments and examples, and say that.

## Practice exam
`teach` with purpose `exam`, all steps `check`. Match the form and the mix of the real one with new questions of your own. Nothing is given away until the end. Afterwards:
1. Sort the lost marks: did not know, knew but slipped, misread, ran out of time. Each needs something else.
2. Teach the one that costs most.
3. Ask it again later with other numbers.

## A plan for the time left
Pass `minutes`. If they ask what to skip, answer that first, in the chat, and give the facts of each part that stays. A timetable alone teaches nothing. ProfX picks by importance, by what rests on it and by what they have shown. Be plain about what is left out. When a day is lost, plan again without blame.
- **Weeks:** a few ideas a day, old ones coming back. The "Today" line says which. It is worked out again each time, so a missed day needs no catching up on its own.
- **Days:** important and weak first, practice from day one.
- **Hours:** the few ideas that carry most, one worked example and one solo question each.
- **The night before:** nothing new, unless they have nothing yet: then the two or three ideas that carry most. Easy wins, a cheat sheet of their own mistakes, then sleep. Keep it calm.

Practice beats rereading. If they only want to reread, let them answer one question first.

If they are in the test right now, do not help. Offer to go through it afterwards.
