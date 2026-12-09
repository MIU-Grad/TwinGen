# Station Builder demo

The whole flow, from a sentence to a line in the twin, costs nothing in this demo. In the browser it
takes about two minutes. The terminal version takes about two seconds.

## In the terminal

```
npm run demo               # writes the line to a temporary folder; nothing in src/ changes
npm run demo -- --write    # writes it to src/station/generated/bottle-line/
```

The script uses the same `/api/*` handlers as the page. It goes through these steps:

1. **Spec extraction crew.** The Clarifier reads *"Glass juice bottles, 1200 per hour: fill, cap,
   inspect and pack."* It takes product, rate and steps from the sentence. It asks only the three
   questions still open (bottle size, conveyor, length limit) and takes their defaults.
2. **Spec writer.** It writes the spec: four stations, takt 3 s, and five values it guessed, each
   with its JSON Pointer. It applies a change ("run size 12") as a JSON Patch, undoes it, and then
   approves the spec.
3. **Builder.** It runs as the bottling rehearsal, with answers scripted from the hand-written
   bottling line. It builds the four stations in three phases each. That makes 12 gates, each
   approved with its `spec.json` diff.
4. **Checks.** The library checks run on the written line and all pass. The trail reads
   `clarify → spec → approve → build → checks → done`.

At the end it prints `Spent: $0.00 (0 live calls)`. With `--write`, the line passes `npm run verify`:

```
npm run verify -- bottle-line-fill bottle-line-cap bottle-line-inspect bottle-line-pack bottle-line
```

## In the browser

1. Run `npm run dev` and open the twin. Click **Station Builder** in the header, or go to `/agent.html`.
2. **Meet the crew.** The roles, the flow with its approval gate, the presets and the spending caps.
   Every role starts on Mock, so nothing is spent until you choose otherwise.
3. **New station.** Type the sentence above, or pick an example. Answer the cards (each has a
   one-click default), or type "you decide".
4. **The spec.** It is shown as cards:
   - the big numbers;
   - the top-view layout sketch, where stations slower than the takt show their parallel units;
   - "Things I guessed";
   - the process timeline against the takt.

   Click **Change something** and type "add a label step after cap" to see the before / after.
   Then discard or apply it, and undo with the history.
5. **Approve**, then choose **Bottling rehearsal ($0)**. Approve each of the 12 drafts and read its
   `spec.json` diff. You can also send one back with a comment.
6. When it finishes, the line is in `src/station/generated/bottle-line/`. Open the twin: it is in the
   Scene menu, as "Bottle line (generated)", after the hand-written lines.

## Mock, rehearsal and live

| Mode | What answers | Cost |
|---|---|---|
| Mock (default for every role) | Recorded answers in `agent/fixtures/responses/`, replayed by cache key. A request with no recording stops with a clear message. The Clarifier then words its questions with templates. | $0 |
| Rehearsal | The Builder's answers, made from a hand-written example line by the Builder's own schemas. Labelled as such on the page and in the line's `meta.source`. | $0 |
| Claude API / OpenAI | A live model. You choose it per role on Meet the crew. The budget guard refuses a call whose worst case would pass a cap (session, total, per station). | metered |

A live Claude call needs `@anthropic-ai/sdk`, which is not installed yet. It needs approval, and it is
loaded only when such a call is made. A live OpenAI call uses `openai`, which is installed.
