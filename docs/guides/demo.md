# Demonstration guide

How to show Zoralogic at the proposal seminar with the wastewater plant: set-up, the presenter's script with
timings, what may be claimed, and what to do when something fails.

The order is fixed: **real verification of hand-written programs first, the agent second.** The verification is
the finished part of the product. The agent run uses the **scripted model**: stored answers in place of an AI
model. The app says so on the run, the report, the printout and the program versions, and so does the presenter.

## What may be claimed

| Say | Do not say |
| --- | --- |
| "Both programs were compiled and run on a real PLC runtime against a simulated plant, on this laptop." | "This was tested on hardware." The plant is simulated. |
| "The agent run is scripted: stored answers stand in for the AI model. The checking is real." | "The AI wrote this", or anything that lets the audience believe it. |
| "How often an AI model succeeds has not been measured yet. The benchmark is built and will measure it." | Any success rate, speed or cost of an AI model. |
| "Passed means passed in these ten scenarios. An engineer must still review the program." | "The program is correct", "safe" or "certified". |

The slides follow the same rules. When a real benchmark result is published, quote it with its counts, exactly as
`/benchmark` shows it.

## Set-up (the day before)

Needs the tools in the [development guide](development.md) and an internet connection. The demonstration itself
needs none.

1. Update and prepare. If the app has been used on this laptop before, **let the run queue empty first**: a run
   that was still waiting when its plant changed cannot be executed any more.

   ```sh
   git switch main && git pull
   make setup
   make compiler-image sandbox-image
   make plc-up                # pulls the PLC runtime image
   make plc-down              # runs start their own; this one is not needed
   make services migrate
   ```

2. In `.env`, set `AIPLC_AI_FAKE=true`. Leave the prices at 0.
3. Fill the demo account and start everything, each command in its own terminal:

   ```sh
   AIPLC_SEED_PASSWORD='<at least 12 characters>' make seed   # once; again changes nothing
   make api
   make worker
   pnpm --filter @aiplc/web build && pnpm --filter @aiplc/web start
   ```

4. Sign in at <http://localhost:3000> as `demo@zoralogic.example` with that password. Four runs are waiting. The
   two of **Wastewater treatment (SBR)** finish after about 7 minutes, the two of **Motor start/stop** soon after.
   Check that the golden program **passed** and that "Known-bad: turbidity sensor always trusted" **failed**: four
   checks in the scenario `turbidity-fails-low`, A15 among them.
5. **Make the fallback run:** go through part 2 below once, to the end, in a project called "Agent fallback".
6. **Offline check:** turn off Wi-Fi and unplug the network. Reload the app, open a report, play a trace, open
   `/benchmark`, and start a run. Everything must work. Then leave the network off for the demonstration.
7. **Only if a deployment will be shown** (F9, with the simulated board or the rig): approving asks for a code from the
   phone, and codes fail when a clock is more than about 30 seconds wrong.
   - Start the web app with `make site-web` in place of `pnpm start`. Otherwise every approval is refused.
   - Run `make site-check`. It prints the laptop's time: compare it with the phone's, to the second. If they differ, set
     both to automatic time while there is internet. The laptop keeps its time without internet for the day.
   - **With the internet off** on the laptop and the phone, sign in with a code once. It must work: a code is made from
     the time only.
   - Keep one recovery code at hand, on paper. Each works once.
8. Rehearse the script once with a clock.

On the day: laptop on mains power, sleep and notifications off, browser at 100 % zoom and at least 1440 px wide,
the four terminals running, nothing waiting in the queue, and the backup video on the laptop itself.

## The script (about 15 minutes)

Times are from the start. A run is real time: ten scenarios take about 3 min 15 s, and nothing shortens that. Part 2
is therefore started before it is explained.

### Part 1. Real verification (0:00 to 5:00)

| Time | Do | Say |
| --- | --- | --- |
| 0:00 | Open **Plants**, then **Wastewater treatment**. Press **Enlarge**, then `Esc`. | "This is the plant: feed tank, reactor, treated water tank. It is a simulation of the rig. The sand and carbon filter is drawn but not simulated, and the drawing says so." |
| 1:00 | Open the project **Wastewater treatment (SBR)** and the run of the **Golden program**. | "I wrote this program by hand. It was compiled and run on a real PLC runtime against that plant in ten scenarios, seven of them with something broken. All ten passed." |
| 2:00 | Open the run of the **known-bad** program. | "This one is also mine, with one deliberate mistake: it always trusts the turbidity sensor." |
| 2:30 | In the report, scroll to `turbidity-fails-low`, find check **A15** and press **Show in trace**. | "Nine scenarios pass. In this one the sensor fails and reads clear water. The program believes it, and releases water that has not settled. A15 is the rule for that. The other three failures here have the same cause." |
| 4:00 | Point at the injected fault in the trace and at the plant at that moment. | "Nobody told the system which program was wrong. This is the result that matters: wrong logic is caught before it reaches a machine." |

### Part 2. The agent (5:00 to 12:00)

| Time | Do | Say |
| --- | --- | --- |
| 5:00 | Create a new project. Choose the plant **Wastewater treatment**. | **"This part is scripted. Stored answers stand in for the AI model, and the label on the run says so. The steps, the compiler and the simulation are real."** |
| 5:20 | Type: *Treat wastewater in batches: feed, aerate, settle, decant and desludge. The first attempt fails.* Send it, and answer the question with *Yes, it runs until it is stopped.* | "The engineer describes the process. The agent asks before it assumes. The last sentence tells the script to begin with a wrong program, so that you can see a repair." |
| 6:00 | Press **Review the spec**. Show the I/O table and the checks, then press **Confirm spec v1**. | "Nothing is generated until a person confirms this. The I/O and the safety rules come from the plant. The agent cannot change them." |
| 6:30 | While round 1 runs, show the live values, then the **Ladder** and **Structured Text** panes. | "The program is a ladder. The Structured Text is compiled from it by our own compiler, so the two always agree." |
| 9:45 | In the agent pane, round 1 shows **4 checks failed**, A15 among them. | "The same mistake as mine, found by the same checks. The failure goes back to the agent, which must repair it." |
| 10:15 | Round 2 runs. Press **Review changes** to compare the two versions. | "The agent never decides that it is finished. Only the checks do." |

Round 2 ends at about **13:00**. Go on with part 3 meanwhile, with the run in "Agent fallback", and come back when
it has passed.

### Part 3. Report and benchmark (12:00 to 15:00)

| Time | Do | Say |
| --- | --- | --- |
| 12:00 | Open the run in "Agent fallback" and press **Open report page**. | "This is the same run, made earlier. It is what the engineer takes away: verdict, checks, trace, ladder, Structured Text, and exact versions and hashes." |
| 12:45 | Press **Print**, show the preview, cancel. | "It prints with the draft label and with the words 'Scripted model'. A program is always a draft until an engineer has reviewed it." |
| 13:15 | Return to the live run: round 2 has passed. | "Repaired and verified, now, on this laptop." |
| 13:45 | Open **Benchmark**. | "This page is empty on purpose. Ten tasks are ready, each with a scenario that the model never sees. No result has been published, so there is nothing to show." |
| 14:30 | Close. | "The verification works today. The next step is to measure real models with it." |

**If someone doubts part 1:** run the golden program again in front of them. It takes about 3 min 15 s, and only one
run executes at a time, so do it after part 2.

## When something fails

| What happens | Do |
| --- | --- |
| The live agent run stops or is slow | Say so, and continue with the run in "Agent fallback". It is the same run, made earlier. |
| A page does not load | Reload once. Then play the backup video from the part you were in. |
| Runs stay **Queued** | The worker is not running: start `make worker` again. |
| Every run ends with an internal error at once | The sandbox image is older than the plants: `make sandbox-image`, then run again. |
| A code is refused | Compare the laptop's clock with the phone's. Use the recovery code. |
| The laptop fails | Play the backup video from another computer. |

Never present the video or the fallback as live.

## Backup video

Record it on the presentation laptop, after a rehearsal without a mistake.

- [ ] Follows this script from start to end, with the presenter's voice.
- [ ] The words "this part is scripted" are spoken at the start of part 2, and the "Scripted model" label is readable.
- [ ] At least 1920 × 1080, with check A15, the report and the hashes readable.
- [ ] The two waits of part 2 are cut, with the words "waiting time cut" on screen.
- [ ] No password, key, private address or notification is visible.
- [ ] No claim from the right-hand column of "What may be claimed".
- [ ] Plays offline from the laptop and from a USB stick, and was watched once on the projector.
- [ ] Chapters at parts 1, 2 and 3, so that it can start at any of them.

## Using a real model instead

Only settings change. The screens and the presenter's steps stay the same. **Do this only after the recorded live
check has passed**, then rehearse the whole script again with the real model.

| Setting in `.env` | Value |
| --- | --- |
| `AIPLC_AI_FAKE` | `false` |
| `AIPLC_AI_PROVIDER`, `AIPLC_AI_MODEL` | The provider and model that passed the live check |
| `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` | The provider's key; never commit it |
| `AIPLC_AI_INPUT_USD_PER_MILLION`, `AIPLC_AI_OUTPUT_USD_PER_MILLION` | The model's prices |
| `AIPLC_AI_GLOBAL_MONTHLY_BUDGET_USD`, `AIPLC_AI_MONTHLY_BUDGET_USD` | The spending limits, for everyone and per user |

Restart `make api` and `make worker` afterwards: both read the settings when they start.

- **The global limit is stored at the first paid call.** Later changes of that setting have no effect, so choose it
  before that call. Scripted runs at price 0 do not store it.
- Leave out the sentence "The first attempt fails." It is an instruction to the scripted model.
- The internet connection is needed, for the AI provider only.
- Runs made before the change keep their "Scripted model" label. New runs do not have it, so leave out the sentence
  "This part is scripted" for them only.
- A real model may need more rounds, or fail. That is a result too: say what happened. Keep the scripted run and
  the video as fallbacks, and introduce them as what they are.

## Open before the seminar

- [ ] The live model check (backend roadmap, B5 item 5 and B6 item 5), then a rehearsal with the real model.
- [ ] The paid benchmark run (B7 item 4). Until it is published, `/benchmark` stays empty.
- [ ] A timed rehearsal on the presentation laptop, and the backup video.
