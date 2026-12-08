# DayLoop 1.2.6 · Build 22

Android version code: 36. This is a proposed release, not a published APK.

## What's changed

- **Tasks:** A single responsive feed with distinct Urgent, High, Normal and Low card themes and a separate Completed state. Card surfaces follow the selected appearance preset in light or dark; Mono keeps the priority icons and labels without color. Unfinished tasks come first and completed tasks move to the bottom in views that include them. The Open filter still only shows unfinished work.
- **Habits:** Today's pending entries come first, followed by failed, declined or skipped entries, then successful check-ins. Undo returns a completed check-in to the pending section. A dated edit only changes today's order when it targets today in the habit's timezone.
- **Layouts:** Removed the Tasks and Habits layout controls and their Settings entries. List and Matrix remain available in Streak History.
- **Dialogs:** On successful create, edit, delete, archive or check-in, the relevant dialog dismisses. Failed submissions retain input and show a retryable error. Duplicate submissions are blocked.
- **Finance:** Transactions, Spending and Budgets live inside Finance. Old links redirect to the relevant section, and global swipes skip the former standalone pages. Currency selection applies consistently to cached and online totals.
- **Reliability:** Hardened certificate refresh on sign-in, validated account time zones, handled old invalid preferences and updated dependencies flagged by dependency scans.

## Tracking and acceptance

- Build tracker: [#70](https://github.com/vasan06/Dayloop/issues/70). Follow-up to [#64](https://github.com/vasan06/Dayloop/issues/64), [#66](https://github.com/vasan06/Dayloop/issues/66), [#67](https://github.com/vasan06/Dayloop/issues/67) and [#68](https://github.com/vasan06/Dayloop/issues/68).
- Android phone acceptance is pending: check all four priority cards and the Completed state in light and dark; record a missed and a successful habit and undo the success; check a successful save and a rejected save; swipe past Finance without landing on the embedded sections; confirm old Finance links still work.
- Repeat sign-in and Android native notification smoke checks on a real device before declaring release acceptance. Review the notification retry ticket lifecycle separately; this release does not redesign it.
