# Coding standards

These are the judgement rules for a change to this repository. Review a change against them, and cite a rule by its number.

Each rule is a call that no check makes. CI, the tests, the fixture hash pin, gitleaks and `docs/spec.md` hold the rest, and none of it is repeated here. Each rule ends with the review finding it came from.

## 1. A guard has its own failing test

For each limit, refusal or check a change adds, break that one guard in a scratch copy and see a named test go red. If none does, add the test before the commit.

A guard on how a value is read gets one test for each form the code that reads it can meet it in: written directly, as a null, by a reference to a value, and by a reference to a null. Each of those tests goes red under its own mutant, one that mishandles that form and no other.

From build issue 21, review F2. From build issue 33, review F2 and F3. From build issue 34, review F3 and first re-check N2. From build issue 44, review F2. From build issue 30, review F1. From build issue 73, review F1.

## 2. Words say only what the code shows

A comment, test name, spec row or report line claims no more than the code or assertion beside it. A "never" or an "every" names the code that enforces it.

From build issue 35, review F4. From build issue 21, review F3 and F4. From build issue 22, review F5 and F6. From build issue 32, review F3. From build issue 40, review F2. From build issue 12, review finding 1.

## 3. An assertion can fail

Do not compare a value with the one it was made from, do not mask the value under test before comparing it, and match a scanned call however it is spelled.

From build issue 40, review F1. From build issue 29, review F1 and F2. From build issue 25, review F2.

## 4. A check fails closed

A check names what it allows and refuses the rest, including empty, unknown and cut-off input. Its tests hold one unknown input and one empty one.

From build issue 2, review F1 and F2. From build issue 22, review F4. From build issue 21, review F6.

## 5. A pre-check reads what the consumer reads

Where a check reads a header, name or length that a library reads again, show from the library's source that both read the same bytes, or compare after the library has read them.

From build issue 35, review F1 and F2. From build issue 33, review F1.

## 6. A work budget charges what is read and done

Charge every decode, hash and repeated reading to the budget, not only the bytes written. A small output can still cost minutes.

From build issue 34, review F1 and first re-check N1. From build issue 35, first re-check N1.

## 7. A refusal's words are true and name the cause

Refuse as unreadable only what the data caused, and let any other error surface as itself. Words that reach the person say no more than was measured and do not throw on odd input.

From build issue 34, review F2. From build issue 35, fourth re-check finding 1. From build issue 32, review F2.

## 8. A changed limit or name sweeps its old wording

Search comments, docs, test names and the spec for the old word, and fix every hit in the same change.

From build issue 21, review F3 and F4. From build issue 22, second re-check L3.

## 9. A timed or display-bound test keeps its margin

Compare against a baseline timed in the same run, or put the window where the test needs it and wait for the page to follow. Assume the PC is busy.

From build issue 21, review F5. From build issue 8, review F4. From build issue 32, review F1.

## 10. A cache is a copy

Probe a cache by editing its file. A damaged or edited copy must not switch off a build block or change a refusal.

From build issue 8, review F3 and re-check R1.

## 11. A state that ends on one event ends on that event only

For a state the spec holds until a named event, list every event the fold accepts and show that no other ends it. For events that act on one record, try each after each of the others.

From build issue 8, review F1. From build issue 9, review M1 and M3.

## 12. Read the words of generated output

Generate one document of each kind and read its text, not only its structure. Test a view with the shape the real producer gives, not a stand-in.

From build issue 3, review F2. From build issue 22, review F3.

## 13. Logic that CI cannot reach moves where it can

Sequencing kept in a file that needs a page or Electron moves into a function that takes its calls as arguments, and CI tests it there.

From build issue 30, review F1.

## 14. One copy of a helper

A function needed in two modules is exported from one of them, not copied.

From build issue 17, retro item 3. From build issue 22, review F8.

## 15. Cite an old private issue as "build issue N"

Write "build issue 139" for an issue of the private record of the build before 0.1.0, in a comment, a test name, a string or a document (see "Build issue numbers" in `CONTRIBUTING.md`). In prose, a hash sign and a number is an issue of this repository, and it is written only for one. (A colour such as a hash sign and three hex digits, or a PDF name escape, is no reference.) The tree review before the clean commit rewrote every old number to "build issue N", and the guard test that failed on the short form passed on the commit before this rule changed. No test checks the rule from now on, since no test on text can tell a public issue, a hash sign and 12, from an old private one with the same number.

From build issue 195, the tree review before the clean commit, and build issue 209.
