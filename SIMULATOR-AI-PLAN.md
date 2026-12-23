# Plan: more from the simulator, new technology, and AI agents

Written 23 December 2026. A plan, not a promise. Order can change after the audit.

## Goal
Ask a question, get a place, a design and an honest answer with proof. A person can click it together. An AI agent can do
the same work with the same rules. "We don't know" stays a real answer, for both.

## What we tried today
A script used the live Simulated map the way an agent would: a 20 MW data centre near Oslo, Luleå, Odense and Tampere.
Each place took about 1.3 seconds: the nearest real substations were found and a connection was built.
What was missing:
- Nothing says when a new answer is ready. The script read the old one ("Not connected yet").
- There is no written list of what a program may ask for. We only knew because we built it.
- Answers are made for the screen, so a program must dig for the reason and the source.

## Part 1. One set of tools (first, everything else uses it)
A small file, `world-map-tools.js`, with a few clear tools. Each one waits until it is done and returns data:
| Tool | Gives back |
|---|---|
| `list_things` | what can be built, with units and limits |
| `find_places` | best places for a thing and a size, and why ("Where can it go?") |
| `check_place` | land, nature, power, room on the grid, water at one point |
| `build` / `change` / `remove` | the new item, or why it was refused |
| `connect` | the line to the nearest real substation that is strong enough |
| `result` | the answer, each reason, its source and date, and what is not known |
| `compare` | two to five designs side by side |
| `undo`, `export` | the step before; the project as a file |
Rules for every tool: every number carries unit, source, date and whether it is measured, estimated or unknown. Changes
only touch the Simulated map, never real data. Every change can be undone. The page shows what the agent did, step by step.

## Part 2. AI agents, three doors to the same tools
1. **An agent in the visitor's own browser.** WebMCP is a draft standard that lets a page offer tools to agents
   (`document.modelContext`). Chrome runs a public trial of it. We add it where the browser has it; others see no change.
   https://developer.chrome.com/docs/ai/webmcp
2. **An agent anywhere else** (Claude, ChatGPT, own code): a read-only service with the same tools, so no browser is needed.
   Needs: the find, check and result code moved to run outside the page, limits per user, and a decision on hosting.
3. **People without an agent:** "Copy instructions for your AI" on the page, plus a plain file that explains the tools.
   A built-in chat that builds for you comes last: it costs money for every question, so it needs a budget and a login.

Text from data sources is data, never instructions. No tool can publish, buy, or change real data.

**How we know it is good:** 20 fixed tasks with known answers ("20 MW data centre in Denmark, at least 1 km from protected
nature"). We measure how many an agent solves, how often it invents something, and compare with a person clicking.

## Part 3. New technology in the simulator
Every technology page gets "Put it on the map". A technology can only be placed when its numbers have a source.
| Add | What it changes in the answer |
|---|---|
| Transformer choice in a substation (normal, amorphous core, plant oil, rebuilt) | loss, fire and water risk, waiting time |
| Solid-state transformer for data centres | fewer steps from grid to servers; marked "being developed" |
| Better use of old lines (new wires, live rating) | more room without a new line |
| Batteries that move power in time | needs the hour simulation, so it waits until that matches real days |
| Heat from data centres to homes | useful heat, and how far the nearest town is |
| Flexible use ("we can turn down") | more room with a promise to use less at peak |

## Part 4. What else would make it stronger
- **Line failure test:** switch one line off and see what happens. The first question a grid company asks.
- **Cost and time as ranges**, with a source for each, never one false exact number.
- **Report** a company can hand over: map, answers, sources, date, and what nobody has checked.
- **More countries:** land and wind data exist for Europe; free room on the grid is the hard part.
- **Watch my project:** say when the data behind a saved project changes.

## Order
1. Audit energy.nordl.dev and fix wrong numbers.
2. Tools file (part 1) with the 20 tasks. Everything after it depends on this.
3. Browser agents and "Copy instructions for your AI".
4. Transformer choice in substations, linked with the Transformers page.
5. Line failure test, then cost and time ranges.
6. The service for agents outside the browser. Needs a decision on cost and hosting.

## Decisions for the owner
- Is the outside service free, limited, or part of a paid plan? Some sources do not allow resale.
- Should an agent's design be shareable with a link?
