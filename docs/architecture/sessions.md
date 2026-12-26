# Keep your place, with or without a clock

**[Bearing](../../README.md#start-locally).** The journey follows your calendar. Pomodoro runs inside it. `U` sets the lengths of focus and rest and the frequency of long rests. `Space` starts or pauses focus. A calendar hold pauses an unfinished round without losing the time left.

A full round or `B` opens a break across the tab. In Pomodoro settings, **Apply & take a break** saves the durations first. `+` adds a minute. `Esc` ends the break early. Your draft stays in place. Neither a break ending nor switching projects starts another timer.

Focus continues across starters and tasks in the same project. It pauses at the last known task or when Main is done. A ready Main draft can open automatically, but the clock stays off. **Switch task** opens a task without reordering the day. **Finish project…** is optional and separate: keep other bookings or explicitly move the next one earlier. Undo restores the plan and remaining time, not a running timer.

## A queue shift or an incident

`Alt+S` toggles SOC coverage alongside your projects. It doesn’t start a timer. `Alt+Q` parks work while you handle an item. Press `Space` to return to the draft with focus paused.

`Alt+X` starts incident response, even during a queue item or break. Press `Space` to end response. **Pick up the thread** shows the draft at your cursor, the task context and the live plan. `E` puts the cursor back in your draft. `Space` restores the previous view, including any open edit. A different scheduled project is an option, not an automatic switch. The timer stays paused.

The `|>` save point stays at the original interruption even if a SOC item becomes an incident. Select it under the timeline after a switch to return to that draft. Finishing that step, parking a new one or starting a new day clears the old marker. The notes remain.

**SOC item** and **Incident** are also available during breaks and on **Pick up the thread**. Taking a call ends a break. If you were creating a project during recovery, ending the new response returns you to that form.

`Alt+R` also ends either response. These shortcuts only work in the Bearing tab. Use Option on a Mac. Preferences lets you change or disable the Alt shortcuts separately from single keys. If you Tab to a button, `Space` activates that button.

Only the time between deliberate switches becomes a response draft. Check, correct or delete it in Wrap up. Reloading mid-response leaves the duration unknown. Coverage itself is never counted as effort.

`;` opens the current task’s update. **Current state**, **Next** and optional priority stay with that task, not the time block. The date changes when you edit the update, not when you look at it. Clear an update and use **Undo clear** before switching tasks if you need it back. Turn on private saving to keep changes across reloads.

In `W` **Wrap up**, `Enter` starts a new line in reflection, task updates and project notes. `Ctrl+Enter` (`Cmd+Enter` on Mac) advances through reflection, then from **Current state** to **Next action** to the next unfinished task. Click any task or update to edit it directly. **All open** includes tasks you didn’t work on today. Adding an update brings that task into **Today**.

**Contact** and **Follow up** are private reminders, not messages or holds. Details save as you type. `Enter` or `Esc` closes the editor. A blank field cancels without changing an existing reminder. Select a saved reminder to edit it or choose **Remove**. For a whole project, open **Project notes** beside its name. Editing a carried note leaves yesterday’s copy intact; **Earlier states** shows the history.

**End day** requires three short answers: what worked, what got in the way and what to keep or change. It closes coverage and shows today’s work. You can always leave Wrap up without ending the day. Like notes, briefs only survive a reload if you opt into plain-text browser storage. Leave sensitive details in your team’s systems.

The earlier session proposal below explores additional recovery and reconciliation options. Where it differs, the current Pomodoro behavior above takes precedence.

## Earlier interaction proposal

**Without timing:** keep the current question even with no task. **Step away** holds it and optionally sets a return reminder. **Back to this** restores it. **Choose instead** keeps the prior clue. No intervals or activity history. A new choice or closing cancels the old reminder. Hiding a running clock is different: elapsed timing continues.

**With timing:** Begin records elapsed time, not attention. One open session, including paused or on break. A task, a label like Help, or no label is enough. Starting a proposed task requires explicit acceptance. A plan, imported task, link, timer expiry or calendar event never starts work.

## Timed controls

| Action | No session | Working | Paused | Break |
| --- | --- | --- | --- | --- |
| Begin | Start now | Keep or offer Switch | Offer Resume or Switch | Offer Resume or Switch |
| Pause | — | End stretch, hold place | Stay paused | Cancel break cue, hold paused |
| Break | Rest freely | End stretch, enter break | Enter break | Stay, don’t reset cue |
| Resume | — | No change | Start new stretch now | Cancel cue, start new stretch now |
| Switch | Offer Begin | End and start other | End and start other | Cancel cue, end and start other |
| End session | — | End stretch and session | End, no extra time | Cancel cue and end |
| Close day | Optional review | End first | End first | End first |

- **Capture**, edit, change framing, dismiss a suggestion or **Accept for later** never changes timing. Park a new coding idea without replacing the open question. No compulsory return note.
- **Switch** takes effect on a different selection, not when opening the chooser. Cancel or same target changes nothing. Timed to untimed: explicitly **End session and select**. Ended sessions never restart. Choosing previous work after ending Help needs a new Begin, not Resume. Paused Help would resume Help.
- Keep a pointer to the chosen action, any permitted reference and optional clue, never the contents of an open app. For A → B → C keep each task’s place; offer one viable unfinished thread when C ends. Mark superseded clues as previous. Don’t suggest blocked work. [Waiting and return rules](decisions.md).
- A one-tap break needs no duration. Optional focus and break cues are independent. Expiry offers a single quiet choice; work stays working and rest stays rest. Skip, ignore or extend from now. Cancel departing cues. Resume restarts elapsed timing without a pacing cue. A real boundary takes precedence; no automatic overtime.

**Accessible controls:** named buttons, keyboard alternatives for ordering and corrections, clear focus, readable status independent of color, and reflow at 320 CSS pixels and 200% zoom. Restore focus after capture. Announce changes once without interrupting; no ticking announcements, forced motion or sound. Time and playful copy can be hidden independently. No sensitive OS notifications.

## External changes and recovery

| Event | Result |
| --- | --- |
| Busy time appears | Offer a stop, never force one. Only the union of actual busy overlaps with elapsed stretches is uncertain. Margins, pauses and breaks aren’t attendance. Cancellations affect future room, not history. |
| Stale calendar or offline | Local work continues. With a connected but unavailable calendar, flag affected stretches for individual review. Later free time doesn’t prove past availability. Manual mode needs no calendar. |
| Source completes, disappears or is removed | Keep timing and permitted personal notes. Distinguish completed, deleted and unavailable. Reconcile at a natural pause before returning. Only the authoritative source controls linked lifecycle. [Retention and consent](../integrations/connectors.md). |
| Quit or workday ends | Quit saves a pause; hiding the view doesn’t. At cutoff pause an active clock and flag the unclosed final stretch uncertain. Without a schedule or after hours use next local midnight as the recording limit. No auto-resume. |
| Sleep, crash, failed save or missing stop | Recover the last durable state. Hold interrupted work paused. Keep a reliable stored boundary or leave the end unknown; don’t use wake time. Preserve sealed stretches and held places, cancel obsolete reminders. Resume only on request, even after a week away. |

**Atomic changes:** serialize by session and displayed revision. A switch seals the old stretch, saves the place and starts the next at one instant or not at all. Ignore empty intervals. Replayed actions return their saved result; stale controls show current state. Acknowledge after durable save. On failure mark the clock unreliable, keep unsaved text available for retry, and never require waiting to leave.

**Clocks:** use monotonic elapsed time within a trusted run and real instants with display zones. Count start, exclude end. Split reports at local day/week boundaries. Disambiguate repeated times by offset, reject nonexistent ones. Quarantine stretches with unreliable placement after clock jumps or sleep. Don’t shift history after a zone change, project move or merge. Round after aggregation.

## Closing, within 5–10 minutes

1. End timing explicitly. Show what changed first, even with no sessions. An unanswered question stays unanswered. Save notes independently of time or completion. Skip without a morning repair queue.
2. Show at most one material mismatch; fold the rest. A single optional confirmation covers only visible, named stretches bounded by deliberate controls. Exclude conflicts, recovered or edited rows and anything still open at shutdown. No default approval.
3. Trim an early stop, split a missed switch, add missed work or leave it unknown. Label rough boundaries **estimated** and vouched-for ones **confirmed**. Unplaced durations remain notes. A project meeting counts as fixed or project time, never both.
4. Keep clock history distinct from corrected allocation. Split at boundaries; each past instant has at most one assignment. Preview replacement, save together, support undo with a fresh preview if later edits overlap. Never overwrite corrections on refresh or restart a clock on undo.

### Check the arithmetic · a separate messy day

| Clock trace | Person’s correction, in minutes |
| --- | --- |
| 09:00–09:35 Design; break until 09:50 | 35 confirmed Design; 15 break |
| 09:50–10:05 Design; 10:05–10:25 Help | 15 confirmed Design; 20 confirmed Help |
| 10:25–11:30 Design left running | 5 unknown; 30 confirmed meeting; 10 unknown; 20 estimated Help |
| 11:30–12:30 paused; 12:30–13:00 Design | 60 paused; 30 confirmed Design |
| 13:00–14:00 no session; 14:00–15:00 Reviews | Outcome note only; 60 confirmed Reviews |
| 15:00–15:15 no session; 15:15–16:50 Design | Forgot to stop: 50 estimated Design, 45 unknown |
| 16:50–17:00 closing | No project allocation |

Busy ranges 10:30–11:00 and 10:50–11:10 overlap: 40 minutes, not 50. The person confirms only the first 30. Intact rows cover 160 minutes. Including the confirmed meeting gives **190 confirmed + 70 estimated + 60 unresolved = 320 elapsed**. Another 15 break + 60 paused + 75 without a session + 10 closing = 480 minutes in the day, not 480 worked.
