# Bitwise

A browser-based digital logic simulator inspired by CedarLogic: build a
circuit and watch it simulate at the same time. The roadmap and the
reasoning behind the architecture live in `docs/PLAN.md`.

The app was called Cedar Logic until November 2026. The browser storage
keys (`cedar-logic.*`) and the file format mark (`FILE_FORMAT`) keep the old
name, so saved projects and files still open; do not rename them. A saved
file is now `.bitwise.json`, and `.cedar.json` still opens.

## Commands

- `npm run dev` — start the dev server
- `npm test` — run unit tests once, the React component tests in jsdom
  among them (`npm run test:watch` to watch)
- `npm run lint` — oxlint
- `npm run build` — type-check, then build to `dist/`
- `npm run pictures` — draw the README pictures again (`scripts/readme-pictures.ts`
  into `docs/pictures`); run it after a change to how circuits look
- `npm run build:e2e`, then `npm run e2e` — the end-to-end tests (Playwright,
  `e2e/`) against the build for them, in Chromium at desktop and phone size
- `npm run site-pictures` — after `build:e2e`: the icons of the site and of
  the desktop app, the share picture (`public/og.png`), and the README's
  screenshot and film (`docs/pictures/app.png`, `demo.gif`; needs ffmpeg)
- `npm run build:desktop` — the page for the desktop app, into `dist-desktop`;
  `npm run tauri build` builds the app itself, which needs Rust

Run lint, test and build before calling a change done. CI runs the same three,
and the end-to-end tests besides.

Every push to `main` that passes them all is published to GitHub Pages
(`.github/workflows/pages.yml`), at https://tamirgabgab.github.io/bitwise/.
The build uses relative paths (`base: './'`), so it works under that folder.
`.github/workflows/desktop.yml` builds the desktop app for Windows, macOS and
Linux on the same pushes, keeps the installers as an artifact of the run for
two weeks, and drafts a release for a `v*` tag; publish the draft by hand.
Old drafts are always deleted (the owner's rule), never a published
release. A cloud session may not change releases, so it tells the owner
which drafts to delete.
The app updates itself (the updater plugin, offered by `desktop.ts` once a
start): it reads `latest.json` from the latest published release and checks
its signature against the public key in `tauri.conf.json`. CI makes and
signs the update bundles only when the secret `TAURI_SIGNING_PRIVATE_KEY`
(with `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) is set
(`tauri.updater.conf.json`). Only CI has Rust; nothing is built for the
desktop locally. The version is the same in `package.json`,
`src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`. `.gitattributes`
keeps text files LF in the repository.

## Layers

- `src/core` — simulation engine. Pure TypeScript: no React, no DOM, no
  imports from other `src/` layers. It must run in Node and in a Web Worker.
- `src/editor` — canvas rendering and interaction. May import `core`.
- `src/ui` — React panels and app shell. May import `core`, `editor`, `io`.
- `src/io` — file format, save/load, export. May import `core`.
- `src/i18n` — the language of the interface. Imports nothing; every layer,
  `core` included, may import it.

## Core model

- A wire carries a digit: 0 to radix-1, or X (unknown), or Z (floating). The
  radix (2 to 16, default 2) belongs to the whole circuit, `Simulator.radix`.
  Changing it restarts the circuit. A `Signal` is an array of digits with
  the least significant at index 0. Text form (`parseSignal`,
  `formatSignal`) puts the most significant first and uses 0-9, A-F, X, Z.
- Gates are defined for any radix and must reduce to Boolean logic at radix
  2: AND is min, OR is max, NOT is (n-1)-x, NAND is min+1 and NOR is max+1
  modulo n, XOR is the sum modulo n, Shift is x+k modulo n. `evaluate` gets
  the radix through its fourth argument, `env`. A digit the radix has no
  room for reads as X.
- `presets.ts` lists the gate kits and says for which radix each one is
  available and universal. `presets.test.ts` proves it by construction;
  the mathematics is in `docs/n_ary_logic_sim_spec.md`.
- Every pin and net has a width. Width 1 is a plain wire, more is a bus.
  A net has one width: the editor never joins pins of different widths.
- Larger parts work on buses and follow the flip-flop rules at radix n:
  `components/bus.ts` (splitter, merger), `select.ts` (multiplexer,
  demultiplexer, decoder: one select digit chooses among n ways),
  `arith.ts` (adder, subtractor, multiplier, ALU, shifter, comparator) and
  `register.ts` (register, counter). A flag such as a carry is 0 or the top
  value, and a control input is on only at the top value. Unattached, `cin`
  and `bin` are 0, `en` is on, and `load` and `reset` are off. The
  multiplier's product is twice as wide as its inputs. The ALU's `op` is a
  number naming one of `ALU_OPERATIONS`; AND, OR, XOR and NOT are the gates'
  meaning at radix n. The shifter's amount comes from a pin; its direction
  (`left`) and fill (`rotate`) are parameters, chosen in the inspector.
- Driving a shared wire (`components/drive.ts`): a tri-state buffer passes
  `in` while `en` is on and floats (Z) while it is off; a pull resistor sits
  between a bus and its readers and turns Z into the top value (`up` 1) or
  0. The engine is untouched: a pull is a part in the line, not a weak
  driver. A D latch (`dlatch`) follows D while `en` is on; a shift register
  (`shiftreg`) moves its digits up on the clock edge with `din` at digit 0.
  A seven-segment display (`seg7`, pins `a` to `g` and `dp`) and a digit
  display (`digit`, one bus, 0 to F) are sinks drawn by `drawSegments` in
  `render.ts` through `readout.kind`; a lamp's `color` (1 to 5, the CSS
  `--lamp-*` colors) lights it at the top value.
- Parts for the world outside (`components/peripheral.ts`): a keyboard
  holds what is typed while it is selected (the controller sends keys
  through `typeOnKeyboard`, the bridge sets its state with `typed`) and
  gives the oldest on `data`, read away on a clock edge while `read` is on;
  a terminal prints the character on `data` on a clock edge while `we` is
  on; a lamp matrix lights one row per bus; a random source gives the same
  numbers again from its `seed`. A part with text on its face has `screen`
  in its `ComponentDef` (`readout.kind` `screen`). An encoder (`select.ts`)
  gives the number of the input that is on, the highest with `priority`; a
  bit extender (`convert.ts`) widens with zeros or the sign, or narrows.
- A net is one electrical node. Several outputs may drive it: Z drivers are
  ignored, and two different digits read as X and set the net's `conflict`
  flag.
- An unattached input floats (Z), and gates treat Z like X.
- Time is integer ticks. A component is evaluated when one of its inputs
  changes, and its outputs take effect `delay` ticks later. Delay is per
  component and at least 1, which is what keeps oscillating circuits from
  hanging the engine. Do not allow a delay of 0.
- An output is X until its first evaluation takes effect. `restart()` puts
  the whole circuit back in that state.
- A component can wake itself: `evaluate` returns `wake: k` to be evaluated
  again in k ticks (at least 1), and that evaluation gets `env.woke`. One
  request per component at a time. Only the clock uses it. A circuit with a
  running clock never settles: `pendingEvents` stays above 0 and `settle()`
  returns false, so tests of clocked circuits use `run`. A clock whose `on`
  parameter is 0 is stopped: it gives 0 and never wakes.
- Sequential parts (`components/sequential.ts`) follow the owner's rules for
  radix n: the clock alternates between 0 and the top value; a clock input
  is high when 2 * value >= radix, and a rising edge is low to high, never
  out of X or Z; J, K, S, R, Set and Reset are on only at the top value; T
  adds its value modulo n; Q starts at 0. An unknown control input makes the
  outputs X but must not destroy the stored value. A part that keeps a
  value says what it is through `stored` in its `ComponentDef`; the
  inspector shows it.
- The simulator generates numeric component and net ids. The editor keeps
  its own ids and maps them.
- The core knows nothing about named circuits. The editor flattens them
  first (`flatten.ts`), so do not add hierarchy to the engine.

## Editor model

- The drawing is an immutable `CircuitDoc` (`src/editor/document.ts`): parts
  with a position and rotation, junctions, and wires between terminals. An
  edit returns a new document, and undo and redo step through old ones.
- Positions are in grid units. Pins and junctions sit on whole numbers. One
  unit is 16 px at 100% zoom.
- A wire stores only its two ends, each a pin or a junction. Its path is
  never saved: `wireLayout.ts` routes all wires of a document together, so
  wires of different nets do not touch, and caches the result per document.
- Nets are derived from the wires (`connectivity.ts`). `SimBridge` applies
  only the difference to the simulator, inside `sim.batch`, so untouched
  parts keep their state while the user edits. Do not rebuild the simulator
  from scratch on an edit.
- Symbols (`symbols.ts`) own the pin positions. Pin names must match the
  port names in `src/core`; a test checks this for every built-in type.
- A pin's name inside a box (`blockSymbol`) has `inward` on its
  `SymbolLabel`: its `pos` is on the box's edge, and `insideEdge` in
  `render.ts` measures the writing and pushes it in as far as it needs at
  any turn. Writing that holds Hebrew (or another right-to-left script) is
  drawn right to left (`ctx.direction`; `direction="rtl"` in `SvgContext`).
- A symbol does not draw the leads of its pins. Each pin says how long its
  lead is (`lead`, 1 by default), and `drawPart` in `render.ts` draws it
  under the body: in the look of the wire on the pin when it has one, so a
  value's color runs up to the part, otherwise like the outline.
- `CanvasController` owns pointer and keyboard input for the canvas. React
  draws only the chrome around it and reaches the editor through the
  `useEditor` store.
- A finger is a pointer of type `touch`, and the controller keeps where
  each one is (`touches`). One finger dragged over empty canvas moves the
  view, where a mouse draws a selection box; on a part, a pin or a wire it
  does what a mouse does. Two fingers move and zoom the view (`pinchView`
  in `view.ts`) and drop whatever the first one began. A finger that rests
  for `LONG_PRESS` does what a right click does (`secondary`), and on empty
  canvas starts the selection box instead. A finger needs `TOUCH_SLOP`
  pixels before a press is a drag. The first finger down (`isPrimary`)
  forgets any finger the canvas never heard lift.
- A drag that comes within `EDGE_ZONE` pixels of the canvas's edge (moving
  parts, drawing a wire or a selection box, bending a wire, resizing a
  frame) moves the view every frame while it rests there (`edgeScroll` in
  `view.ts`), faster the nearer, and plays the pointer again so what is
  dragged stays under it.
- On the palette a finger swipes the strip (`touch-action: pan-x pan-y`)
  and a tap adds the part mid-canvas; it picks a part up only after resting
  on it for `PICK_UP` (`placing.ts`), and the click that follows adds nothing.
  The phone end-to-end tests move a real finger through Chromium's touch
  events (`e2e/phone.spec.ts`).
- Project settings (radix, gate kit, sandbox, value colors) live in the
  `useEditor` store next to the document. They are not part of undo.
- A project holds several circuits (`circuits`, `order`, `active`). The open
  one's drawing is `doc`, and `circuits[active].doc` is always the same
  object. Each circuit has its own undo history and view.
  A tab's menu (`CircuitTabs.tsx`: a right-click, a finger resting on it or
  the menu key) opens, renames, duplicates (`duplicateCircuit`: steps, tests
  and look, not the challenge or the library entry, right after it), moves
  it a place (`moveCircuit`, named by the side of the screen), lists the
  circuits that use it and deletes it. The mouse drags a tab to another
  place; a finger swipes the bar, so on a phone the menu moves it. The
  mouse resting on the tab of another circuit for `PREVIEW_DELAY` shows a
  card under it (`TabPreview.tsx`): its picture (`projectSvg` with that
  circuit open, kept per drawing), its name and its count of parts; never
  for a finger, and gone on a press, a drag or a menu. The mouse resting on
  a use of a named circuit for `PEEK_DELAY` shows the same card beside it
  (`CircuitPeek`, through `canvasHooks.peek`; the controller times it and
  puts it away on a press, the wheel, a key or leaving), over the part
  when there is no room under it.
- Looking inside one use of a named circuit (`inside.ts`, `InsideDialog.tsx`,
  from the inspector or the part menu): `flatten` lists the terminals inside
  a named circuit under their path (`c7/` before the key), and
  `valuesInside(path)` in `session.ts` reads them as a `ValueSource`, so
  `readLiveValues` draws that use's values on the circuit's own drawing.
- A named circuit can have a symbol of its own (`chipLook.ts`, `look` on the
  `Circuit`, saved in both readers, not part of undo): an outline (box,
  round, notch), a color for its name band, an even width, and a side for
  each pin. It rides on every `SubRef`, so `reconcileAll` redraws every use;
  `chipSymbol` keeps every pin on the grid. The inspector edits it.
- The circuit library (`editor/library.ts`, `io/circuitLibrary.ts`,
  `ui/circuitLibrary.ts`, `LibraryDialog.tsx`) is kept by the browser for
  all projects under `cedar-logic.library`, at most `MAX_LIBRARY_ENTRIES`
  entries. An entry is a circuit with every circuit it uses
  (`cutForLibrary`), as the text of a small project file, read back through
  `parseProject`. A project takes its own copy (`takeFromLibrary` in the
  store), and each copied circuit keeps `library` (entry, version, its id
  there; saved in both readers), so a newer version replaces it in place
  and its uses stay. `watchLibraryUpdates` offers a newer version once a
  session.
- A part of type `SUB_TYPE` stands for another circuit of the project. It
  caches that circuit's name and pins as a `SubRef`; `reconcileAll`
  (`subcircuit.ts`) brings every drawing up to date after each edit. Its
  pins are the circuit's switches and output parts, by part id. A circuit
  must never contain itself: check `canPlace` before adding one.
- The value of a switch lives in the simulator, not in the document, so
  toggling one is not an edit and is not undone.
- A part gets its width from its `width` parameter (`widths.ts`, at most
  `MAX_WIDTH`, 64 digits, in the inspector as in the core). When a wire joins pins of different widths,
  `SimBridge` keeps each width on a net of its own and reports the wire as
  `mixed`; it is drawn like a conflict. The value of a wide switch is a
  string of digits (`InputValue`), in steps and in the saved file.
- A bus is drawn heavy and in the neutral wire color, with its value written
  beside the longest straight run of the net. Value colors are for wires of
  one digit. With `wireValues` (an app preference in `useEditor`,
  `cedar-logic.wire-values`; the Values button of the status bar and the
  command search) a wire of one digit has its value written too, smaller;
  never one the simulator has no node for (`FLOATING` in `liveValues.ts`).
- Larger parts are drawn by `blockSymbol` in `symbols.ts`: a titled box with
  inputs on the left, outputs on the right and steering pins underneath.
  `placement.ts` says what a part starts with: a choosing part gets one way
  for every value of the radix.
- Long runs on a copy of a circuit (a test table's run and fill) go to a
  Web Worker (`offline.ts`, `offline.worker.ts`, the jobs in
  `offlineJobs.ts`), told the page's language and dictionary; with no
  worker, or one that fails, the job runs in place with the same answer.
  A worker is built as a module (`worker.format` in `vite.config.ts`).
- `session.ts` owns one `SimBridge` per circuit and the run loop; only the
  open circuit runs. `SimRunner` turns
  wall-clock time into ticks; time moves only while a change is waiting, and
  a frame simulates at most 2000 ticks, and no more than its time budget.
  It advances one tick at a time so the timing diagram misses nothing.
  `useSim` holds what the chrome shows (running, speed, tick, conflicts,
  clocks, oscillating).
- The live simulation runs in a worker (`liveSim.worker.ts`,
  `liveHost.ts`). What looks at every tick (the runner, the record of the
  timing diagram, breakpoints, the heat count, step-back history) is a
  `SimHost` (`simHost.ts`), which knows the circuit only by simulator pins.
  The page keeps the drawing and a `JournaledSimulator` of the same shape:
  every change made to it is written down (`SimOp`) and replayed on the
  worker's copy, so both hand out the same ids, and the worker answers each
  round with what changed since its last answer (`snapshotDelta` in
  `core/simulator.ts`); the page patches a copy of the last snapshot with
  every answer (`patchSnapshot`) and restores it (`LiveWorker` in
  `hostLink.ts`). At full speed the page asks for the next round as soon as
  an answer comes, so the worker never waits for a frame. The page reads every value from its own simulator at once,
  as before; a switch shows its new value before the worker answers, and a
  snapshot older than the last message is not restored. The record comes
  back as changes (`RecordOp`) for a copy on the page. With no worker (tests,
  jsdom) or one that fails, the same `SimHost` runs on the page
  (`localLink`); `startLiveWorker` takes a stand-in worker in tests.
- The timing diagram (`scope.ts`, `scopeRender.ts`) picks its own rows: the
  clocks, switches and outputs of the open circuit, plus any wire the user
  asked for, from its menu or a right-click on a pin (`toggleWatch` in
  `session.ts`). Each circuit has its own
  `Recorder`, which keeps only the changes. Zoom, freeze and the cursor are
  a `ScopeView` that lives in `TimingPanel`; freezing stops only the
  scrolling, never the simulation. It is drawn like the screen of a scope:
  every fifth mark is a major division down the rows, the others are small
  crosses at the row edges, and a bus is a lane with crossed ends. This is
  the one bold place of the chrome; the top bar and the empty canvas stay
  quiet.
- The simulation controls (run, steps, run ticks, restart, speed) sit in
  one framed strip, `.transport`. Run ticks moves a paused circuit on by
  the number in its field (`runCount` in `useChrome`) and stops sooner at
  rest, at a breakpoint or past `RUN_BUDGET` ms (`runTicks` in `session.ts`,
  `stepTicks` on `SimRunner` and both hosts, at most `MAX_RUN_TICKS`). At 1040px and narrower the top bar folds what does
  not fit into the More menu (`MoreMenu`, the commands in `MORE_COMMANDS`);
  a phone keeps only File, undo, redo, run and More. Under `pointer: coarse` every target is at least
  40px; those rules are the `touch` layer (`styles/touch.css`), the last, so they win.
- A destructive action asks first and names what it destroys. Inside a
  dialog (the projects window) the question is asked in place, in the row,
  never as a second dialog.
- `liveValues.ts` reads what each wire carries and `valueStyle.ts` decides
  how it is drawn: the classic look at radix 2, a palette up to 10 values,
  a gradient above. Z is dashed, X dotted, a conflict thick and dashed.
- A wire must not run through a part. `wireLayout.ts` first tries the simple
  channels of `routing.ts`; when all of them touch a part or another net,
  `mazeRoute.ts` searches the grid for a way around. Text labels are not
  obstacles. The search is bounded (`MARGIN`, `MAX_AREA`, `MAX_VISITS`), and
  the layout runs for every drag preview, so keep it cheap. Where a level
  stretch crosses an upright one of another net, strictly inside both, the
  level one hops over it (`wireHops` in `wireLayout.ts`, `HOP_RADIUS` in
  `render.ts`), on the screen and in pictures alike.
- A text label is a part of type `TEXT_TYPE` with a `text` field and no
  pins. `flatten.ts` skips it, so the simulator never sees it. Its `size`
  (an index of `TEXT_SIZES`, `NORMAL_TEXT` when left out), `bold`, `align`
  (an index of `TEXT_ALIGNS`: around its point, from it to the right,
  ending on it; the canvas never turns, so left and right are the
  screen's) and `color` (0 the ink, else a lamp color up to `TEXT_COLORS`)
  are its only parameters, kept only when not the default (`setTextStyle`,
  `textStyleParams` in `symbols.ts`) and checked by both readers
  (`MAX_TEXT_SIZE`, `MAX_TEXT_ALIGN`, `MAX_TEXT_COLOR`); bold is drawn as
  the writing with an outline of its own color (`heavy` on the
  `SymbolLabel`). The inspector chooses them. A double-click writes it in
  place (`InlineText.tsx`, through `canvasHooks.editText`), in its own size,
  alignment and color and outside the chrome's zoom: Enter or leaving keeps it as one edit, Esc
  puts it back. A new text or frame starts with its word in the open
  language.
- `arrange.ts` aligns and spreads parts; `extract.ts` turns a selection
  into a named circuit (switches and outputs stay behind, and every wire
  that crosses the edge of the selection becomes a pin).
- Presentation steps (`steps.ts`) belong to a circuit: a note and the
  values of its switches. They are saved with the project but are not part
  of undo. While the steps panel is open, the arrow keys walk the steps.
- `svgExport.ts` draws a circuit through the same `render.ts` code as the
  screen, into `SvgContext`, which records the canvas calls as SVG. A new
  canvas call in `render.ts` needs its counterpart there.
- The longest path (`criticalPath` in `core/cost.ts`) is marked on the
  canvas while `useSim.criticalShown` is on. `criticalMarks` in
  `session.ts` maps it to parts and wires, cached until the next edit.
- Connecting by taps (`tapConnect.ts`, `TapConnectBar.tsx`): a click or tap
  on a pin without a drag arms it (`useTapConnect`), and the next press on a
  pin, part, wire or junction makes the wire; on the same two pins a wire
  joins already, it takes that wire away. The inspector's Connect button
  arms a whole part: the next part gets the first output that fits to its
  first free input (`linksBetweenParts`, the other way round when the first
  has none), and several outputs are offered to choose from. The bar over
  the canvas says what the next tap does and lists the wires of an armed
  pin, each to disconnect; a selected wire has a Disconnect button. A
  finger finds a pin `FINGER_REACH` pixels off (`pinNear`). A part added by
  a tap lands near the middle where it covers no other (`freeSpot.ts`).
- Dragging a selected wire moves the straight stretch under the pointer
  (`runAt` in `wireLayout.ts`): `bendWire` puts a junction at each end of
  it and moves them, so the file format has no bends of its own. The one
  selected wire shows a handle in the middle of each straight stretch
  (`wireHandles` in `wireShape.ts`, `handles` in the scene), and after a
  bend the stretch that moved stays selected. Each end of the one selected
  wire has a hollow handle (`ends` in the scene); dragged to a pin, a
  junction or another wire it moves that end (`moveWireEnd` in
  `document.ts`: the wire keeps its id and marks, a junction left with no
  wire goes; "Reconnect wire"), and let go on nothing changes nothing.
  Automatic route
  (`unbendWire`) drops the junctions that only bend it (`bendChain`: on
  through every junction with just two wires) and joins its ends again. A
  finger reaches pins, junctions and wires further (`slack` in `hitTest`).
- ROM and RAM (`components/memory.ts`) hold up to `MAX_WORDS` words of up
  to `MAX_WORD_WIDTH` digits, in the parameters `m0` to `m255`, written for
  radix 16 like a table gate. The address pin is `address` digits wide; an
  address past the words reads X. A RAM writes `d` on the rising edge of
  `clk` while `we` is on (unattached, off), starts from the same words and
  goes back to them on a restart; `memory` in its `ComponentDef` gives the
  inspector every word (`MemoryEditor.tsx`). The words load from and save
  to a file (`memoryFile.ts`): Logisim's "v2.0 raw" hex image and Intel
  HEX, read with every checksum checked and every mistake named by line;
  a load is one edit.
- The assembler (`assembler.ts`, `AssemblerDialog.tsx`, opened from the
  words of a ROM or RAM): the part keeps `program` (its text and an
  `InstructionSet`; saved in both readers, `MAX_PROGRAM_LENGTH` and
  `MAX_INSTRUCTIONS` alike), and its words are its parameters as always.
  A word is the instruction's code in the high digits and the operand in the
  low `operandDigits`, in the project's radix. `assemble` takes labels,
  comments (`;`, `#`, `//`), numbers (decimal, `0x`, `0b`, `0t`, a quoted
  character, a minus counting back from the top), `.org` and `.word`, and
  names every mistake with its line; "Assemble into the memory" is one edit
  (`setProgram`). `accumulatorSet` is the instruction set of the examples'
  processors; the user can change the table. The text opens from and
  saves to an `.asm` file.
- A state machine (`components/machine.ts`, type `fsm`): on the rising
  edge of `clk` it follows the first rule of its state whose conditions the
  inputs meet, and `reset` at the top value takes it at once to state 0,
  the start. It is Moore (each state gives the outputs) unless `mealy` is
  set on the `Machine`: then each rule has `outputs` of its own, given at
  once while its condition holds, and the digits of the state are what it
  gives when no rule matches (`machineOutputs`). A rule keeps its digits
  when the machine goes back to Moore; `setMealy` makes the change, and a
  rule that never had digits takes those of its state, so nothing changes
  until one is edited. The engine reads it from parameters; the drawing
  keeps the `Machine` on the part (`editor/machine.ts`: inputs, outputs,
  states with a name and a place, rules), and `compileMachine` makes the
  parameters again on every change and on load. `MachineEditor.tsx` draws
  it in a window of its own (double-click the part). `machineCircuit.ts`
  builds it from D flip-flops and gates as a new circuit: state k is kept
  as the digits of k, and each function is a sum of products minimized in
  the manner of Quine and McCluskey at any radix, up to `MAX_MACHINE_ROWS`
  rows. A test proves the result behaves like the part.
- A table gate (`components/table.ts`, type `table`) keeps its answers in
  the parameters `c0` to `c255`, laid out for radix 16 (`tableCell`), so it
  keeps them when the radix changes; one it has no room for reads as X. The
  inspector edits them (`TableEditor.tsx`), and a table of its shape pasted
  there (Ctrl+V on an answer, or its Paste button) fills them in one edit
  (`tableGateParams`), the rows it leaves out X.
- A table pasted on the canvas (`pastedTable.ts`: tabs, commas, semicolons
  or a Markdown table, `looksLikeTable`; a first line of names when it is
  not values; `-`, X or nothing is any value) opens `TableDialog.tsx`, also
  from the command search, with a preview and the number of input columns.
  `tableCircuit` builds it as a new circuit (`tableToCircuit` in the
  store): a switch per input, an output per output column, each output a
  sum of products; two rows that disagree are refused by line. Up to
  `MAX_TABLE_COLUMNS` columns, `MAX_EXPRESSION_ROWS` input rows and
  `MAX_TABLE_TEXT` characters.
- `sumOfProducts.ts` builds a function of digits from gates as a sum of
  products (`minimize`, after Quine and McCluskey, at any radix); the state
  machine and the expressions both use it. `expression.ts` reads an
  expression (`&` or `·` AND, `|` or `+` OR, `^` XOR, `~` or `'` NOT, `x=v`
  a value; the gates' meaning at radix n), builds it as a new circuit
  (`expressionToCircuit` in the store, `ExpressionDialog.tsx`), writes a
  truth table back as an expression, and lays out a Karnaugh map (Gray
  order, 2 to 4 inputs, at most `MAX_MAP_SIDE` a side). Both show under the
  truth table in the inspector.
- A test table (`testTable.ts`, `TestsDialog.tsx`) is text kept on a
  circuit (`tests`, saved with the project, not part of undo, at most
  `MAX_TESTS_LENGTH` in both readers): a line naming switches and outputs,
  then rows of values; `C` pulses a switch, `-` takes any output value. The
  rows run in order on a fresh `SimBridge`, so memory carries over, and each
  row passes or names what it got. "Fill from the circuit" writes the table
  of the circuit as it behaves now, up to `MAX_FILLED_ROWS`.
- Challenges (`challenges.ts`): levels with a goal, the parts they allow,
  a test table and the fewest gates known (`best`, proved by a solution in
  `challenges.test.ts`). A level starts as a project of its own whose
  circuit keeps `challenge` (saved in both readers); `ChallengeBar.tsx`
  checks it, and `checkChallenge` counts gates through named circuits. What
  is solved, and in how many gates, is kept by the browser
  (`challengeProgress.ts`, `cedar-logic.challenges`), never in a project;
  each level opens the next in its track (`openLevels`, `nextLevel`). A
  level has a `radix` (2 when left out), and each radix is a track whose
  first level is open from the start; a level above radix 2 opens with
  every gate on the palette (`sandbox`) and allows only its `parts`.
- The truth table in the inspector copies out for a spreadsheet (tabs, with
  an HTML table beside them that keeps the digits as text) or as Markdown
  (`truthTableText.ts`).
- `truthTable.ts` gives the truth table of a part with no memory: a
  built-in part from its `evaluate`, a named circuit by running it once a
  row. At most `MAX_TRUTH_ROWS`; otherwise it gives a reason.
- A part can be flipped (`flip` on `DocComponent`, saved in both readers):
  its symbol is mirrored left to right before it turns (`orientPoint`,
  `placeRect` in `geometry.ts`), and `render.ts` draws it through
  `ctx.scale(-1, 1)` while `drawText` keeps writing the right way round, so
  `SvgContext` has `scale` and sweeps its arcs the other way in a mirror. F
  flips (a switch the user gave F keeps it), Ctrl+D duplicates, `.` zooms
  to the selection (`zoomToSelection` on `canvasRuntime`).
- A part can be locked in place (`locked` on `DocComponent`, saved in both
  readers; `setLocked` in `document.ts`, from its menu or the command
  search): moving, turning, flipping, aligning and the automatic layout
  leave it where it is, a locked frame keeps its size, and it can still be
  deleted. A try to move one counts up `lockedTried` in the store, and a
  short message says why nothing moved. A selected locked part shows an
  amber padlock (`drawLock`, never under `LOCK_MIN_PX` on the screen). Its
  menu also selects every part of its type (`selectSameAs`; a named circuit
  by the circuit it uses).
- Opening a named circuit from one of its uses (`enterCircuit`, by a
  double-click or the inspector) leaves a trail (`trail` in the store, at
  most `MAX_TRAIL`, not saved); `BackBar.tsx` over the canvas goes back
  (`goBack`) to the circuit it came from with that use selected, and
  forgets the way once another circuit is opened by hand. The inspector of
  a use lists every circuit that uses it (`usersOf`), each a button there.
- Copying between tabs and projects: Ctrl+C (and the command) also writes
  the selection to the system's clipboard as the text of a small project
  file (`cutForClipboard` in `clipboardCut.ts`, `ui/systemClipboard.ts`).
  Ctrl+V takes the clipboard from the paste event that follows the key;
  text from another tab is a file from anyone, read with `parseProject`,
  and goes in through `pasteCircuits` in the store: a named circuit with
  the same name and pins is used, any other is added under a free name.
  Text the tab wrote or took itself pastes the tab's own clipboard, so the
  copies stagger.
- A right-click or a long press on a part that does nothing else there opens
  its menu (`PartMenu.tsx`, through `canvasHooks.partMenu`), and on a wire
  the wire's menu (`WireMenu.tsx`, `canvasHooks.wireMenu`: the timing
  diagram, the meter board, the net color, the bus format, the automatic
  route, disconnecting); on a pin or a junction it shows the wire in the
  timing diagram at once. Both menus are a `ContextMenu`; a double-click
  on a part that is not worked by a click focuses its name in the inspector
  (`canvasHooks.renamePart`, the field marked `data-name-field`).
- A right-click on empty canvas opens its menu (`CanvasMenu.tsx`,
  `canvasHooks.canvasMenu`): paste, a part (quick add), a text or a frame
  where the click was (`paste(at)` puts the clipboard's top left corner
  there), select all, fit and the automatic layout. A wire drawn from a pin
  and let go on nothing opens quick add for that spot
  (`canvasHooks.wireToNothing`, `quickAdd.from`); the part chosen lands with
  the pin that fits the wire (`pinToMeet` in `tapConnect.ts`) on the spot,
  wired, as one edit (`addWired` in the store).
- A new switch is named A to W and a new output part X to Z, then the
  letters again with 1, 2 and on, never a name another part of the drawing
  has, whatever its case (`freePinName` in `document.ts`).
- A net can have a color of the user's own (`netColor.ts`): `color`, 1 to
  `NET_COLORS`, on its wires like a bus format, carried by `marksOf` when a
  wire is cut or joined. It is a soft band in a `--lamp-*` color under the
  wires; the wire keeps the color of its value.
- R turns what is carried: the parts of a move drag (`turns` on the
  `move` mode, `turnComponents` in `document.ts`) or a part on its way from
  the palette (`rotation` on `Placing`, the ghost drawn turned), in the same
  edit as the move or the drop.
- While parts are dragged, `guides.ts` finds where their box or pins line
  up with a part that stays put, and `render.ts` draws the guides.
- With the pointer on a switch, a digit key (`digitKeys.ts`) puts it on
  that value and the wheel steps it; elsewhere the wheel zooms. This wins
  over a key the user gave a switch.
- The cone of influence (`cone.ts`, `useSim.coneShown`) lights what the
  selection drives and fades what has nothing to do with it.
- Finding parts (`find.ts`, `FindBar.tsx`, Ctrl+F or the command search):
  every word of the query in a part's words (its type's name in the open
  language and in English, `partTypeWords`; its name, text, net label or
  named circuit), in every circuit of the project, the one where the walk
  began first, each read top to bottom. Enter selects the next and glides
  to it two frames later, once the inspector has opened, opening its
  circuit when it is another; the others found in the open circuit are
  ringed (`useFindMarks`, `found` in the scene). `useChrome` keeps whether
  it is open and the query, not saved.
- A floating bar over the selected parts (`SelectionBar.tsx`): rotate,
  flip, duplicate, lock, delete, and the part's menu for one part. It is
  placed in the canvas's pixels above the parts, or under them at the top
  edge, follows the view, and hides while a pointer is down on the canvas
  (`useCanvasPress`, kept by the controller), while placing, presenting or
  read only. On a phone its buttons are finger sized.
- The pointer on a pin, a junction or a wire lights the whole node it is on
  (`nodeWires` in `netMarks.ts`, net labels of one name joined). While a
  wire is drawn, the pins of its width are ringed in amber and those of
  another get a broken ring (`pinMarks`), only in a drawing with pins of
  more than one width.
- Undo keeps only drawings. `describeEdit` (`editNames.ts`) names a step
  from the difference between the drawing before and after it ("Add AND",
  "Connect wire"), and `jumpHistory` goes straight to any step; the edit
  history window (`HistoryDialog.tsx`) lists them. Each undo and redo says
  what it did in a short message (`lastStep` in the store, `stepNotes.ts`),
  each replacing the last.
- A part can be replaced by another of its palette section (`replace.ts`,
  `replacementsFor` in `paletteModel.ts`; the gates of the kit for a gate):
  from its menu, the inspector's Type field or the command search. It keeps
  its place, turn, name, delay and every parameter the new type has; wires
  stay on pins of the same name, the rest go, and a message counts them
  (`replacing.ts`). One edit, named "Replace {old} with {new}".
- With several parts selected, the inspector's arrange panel has the
  numbers and choices they share (`SelectionFields.tsx`), within the range
  every one of them allows; one that differs reads Mixed. A value set there
  goes to each part that has it, in one edit (`setPartsParams`,
  `setPartsDelay` in `document.ts`).
- A part with no wires that is dropped onto a wire, by a drag or from the
  palette, goes into it (`splice.ts`): the side with a driver goes to an
  input, an output takes the rest. Only a wire of the width of its pins.
- Pins that meet after a drag are wired (`pinTouch.ts`): when moving parts
  (or dropping one from the palette) leaves a pin of what moved on a pin of
  a part that stayed, `joinTouching` adds the wire in the same edit, so one
  undo takes both back ("Move {part} and connect it"). Only an input with
  an output (or a net label on either side), of one width when both are
  known, not already one node, and an input that has no wire yet; each pin
  once. While the drag lasts the canvas rings each meeting in amber
  (`touchingPins`, `joins` in the scene). A key nudge never joins.
- A frame is a part of type `FRAME_TYPE` with a title (`text`) and a
  `size`; its `pos` is its top left corner. Like a text label it is not in
  the circuit and wires may pass it. Whatever lies wholly inside it moves
  and copies with it (`withFrameContents`). It is picked up by its title
  band or its edge, resized from its lower right corner, and drawn under
  everything in tints of the ink, never a value color or amber unless it
  is selected.
- A net label is a part of type `NET_TYPE` with one pin, `NET_PIN`, and
  its name in `label`. Labels with the same name in one drawing are one
  node: `terminalNets` and `flatten` join them, each within its own
  drawing, so a name never reaches into or out of a named circuit. The wire
  layout asks `terminalNets(doc, false)`, so two tagged groups are never
  drawn touching. `extract.ts` leaves labels behind, and the new pin takes
  the label's name.
- How a bus is written (`busFormat.ts`): digits, decimal, balanced with a
  sign, or hex. The choice is `format` on the wires of the net, saved with
  the drawing; any wire of a net gives it to the whole net, and new wires
  cut from one keep it. The canvas, the inspector, the meter board and the
  timing diagram all write a bus through it.
- `verilogExport.ts` (`circuitVerilog`) writes the open circuit as Verilog,
  only at radix 2: a module for it and, before it, one for each circuit it
  uses. A switch is an `input`, an output part and a display an `output`;
  a button, a clock and a cycle are inputs too, handed up through every
  module that uses the circuit. One-bit gates are primitives, buses and
  larger parts `assign` with operators, memory parts `always`; delays are
  left out. An input nothing drives is written as what the part counts it
  as (`UNATTACHED`), else `'bz`. A new part type needs a case in `emit`.
  The writer is loaded on first use (`exportCircuitVerilog` in
  `persistence.ts`), so do not export it from `editor/index.ts`.
- `verilogParse.ts` reads Verilog text into a tree and `verilogImport.ts`
  (`verilogCircuits`) builds circuits from it, only at radix 2: a module is
  a named circuit, an `input` a switch, an `output` an output part. The
  code is built as written, a part for each operator at the width of its
  bus, and a gate the project's kit lacks is made from the gates it has.
  A clocked `always` gives flip-flops and registers, an `always @(*)` the
  multiplexers of its `if` and `case`; a latch is refused. A memory
  (`reg [7:0] m [0:15]`) is a ROM where nothing writes it, with a ROM for
  each address it is read at, and a RAM where a clocked block writes it
  under its `if`s; its first words come from an `initial` block, the only
  thing an `initial` may do. A value is kept
  bit by bit and drawn as wires only when the module is read to its end,
  so order does not matter, loops through parts work, and a splitter or a
  merger appears only where one is needed. What is not read is refused
  with its line and column, never skipped. `VerilogDialog.tsx` keeps the
  text in the browser (`cedar-logic.verilog`), not in the project, and
  adds the circuits through `addBuiltCircuits`; the builder is loaded with
  the window, so do not export it from `editor/index.ts`.
- A picture of the open circuit: `circuitSvg` and `circuitPng`
  (`svgExport.ts`, one scene from `pictureOf`; the PNG is drawn on a real
  canvas at `PNG_SCALE`), saved through `downloadBlob` (`fileHooks.saveBytes`
  in the desktop app). Ctrl+P prints the circuit alone (`printCircuit`, a
  `.print-sheet` picture; the chrome is hidden for print). "Copy a picture"
  (`copyCircuitPicture` in `persistence.ts`) puts a PNG of the selection,
  or of the whole circuit, on the clipboard (`selectionDoc`).
- The page to embed (`embed.ts`, `EmbedView.tsx`): a share link with
  `embed=1` (`copyEmbedCode` writes the frame) opens in `main.tsx` without
  the project list or persistence, on a canvas with `canvasMode.readOnly`:
  it moves, zooms and works switches and buttons, and edits nothing.
- `logisimImport.ts` (`logisimCircuits`) reads a Logisim file (.circ, 2.7
  or Evolution, told apart by `source`) through `xml.ts`, a small bounded
  XML reader, into a new project at radix 2 (`openLogisimFile`, loaded on
  first use, so do not export it from `editor/index.ts`). Each circuit
  keeps its parts where they stood (10 px to a grid unit); pins are joined
  where Logisim's pins and wire ends touch, gate inputs placed as Logisim
  places them (`gateInputOffset`), and a gate keeps only the inputs that
  are reached. It reads gates, NOT, buffer, pins, probes, clocks, one-bit
  constants, tunnels (as net labels), LEDs, buttons, texts, splitters and
  circuits used inside others; anything else is refused with its circuit
  and place. A used circuit is built first and becomes a named circuit,
  its pins where its Logisim look puts them (classic, Evolution or one
  drawn by hand, `lookOf`); only the first pin lands on Logisim's place,
  the rest are joined by wires. A splitter is a splitter or a merger by
  the side something drives (`splitterDirections`; driven from both is
  refused), and bits spread out of order become a splitter into single
  bits and a merger for each end.
- `scopeExport.ts` takes the timing diagram out: `scopeSvg` draws what is
  on screen through `renderScope` into `SvgContext` (so a new canvas call
  there needs its counterpart, `measureText` included), and `scopeVcd`
  writes the whole record as a VCD file, one tick to a nanosecond, only at
  radix 2. The buttons are in the header of `TimingPanel`.
- "Find glitches" in the header of `TimingPanel` rings in amber every pulse
  of `GLITCH_TICKS` or less that goes back to the value before it
  (`findHazards` in `scope.ts`), clocks and pulses to X or Z left out. Time
  stops once a circuit settles, so it reads one tick past the end.
- Seeing values over time: the probe shows what the wire carried lately
  (`WireTrail` in `trail.ts`, noted per net on each `publish`, with the
  tick each value began); the timing panel's List button shows the record
  as a logic analyzer lists it (`listLines`, `TimingList.tsx`, the latest
  `MAX_LIST_LINES`); a bus row opens to a row per digit by a click on its
  name (`toggleBusDigits`, rows `digitRows`, keys `digitKey`), and the
  digit rows keep the bus's past (`Recorder.backfill`); the heat map
  (`useSim.heatShown`, the status bar) counts evaluations per part while
  it is on (`heatOfParts`) and tints parts in amber, the busiest deepest.
- Lessons (`LESSONS` in `examples.ts`) are small projects whose steps
  explain them; they are built when opened, so their notes are in the open
  language, and `openLesson` opens them with the steps panel at the first.
  The examples end with two processors of one design
  (`accumulatorProcessor` in `examples.ts`), at radix 2 and at radix 3: a
  program counter that loads on a jump, a ROM with its program, an ALU, an
  accumulator, a decoder of the instruction and a zero flag read from the
  accumulator. Their programs (LDI, JMP, JZ and the ALU's operations) are
  assembled when the example is built, and a test runs each. Two lessons
  build on them: the assembler (a ROM read one address at a time, each
  word cut into instruction and operand) and the processor with a Clock
  switch for its clock (`processorCircuit` with `manual`), a step for each
  rise and fall; a test walks the steps of each.
- The meter board (`MeterBoard.tsx`) and the timing diagram's markers A and
  B live only for the session: the board in `session.ts` next to the
  watched wires, the markers in `TimingPanel`.
- Every input with no wire, but those with a default (`OPTIONAL_INPUTS`),
  has a thin hollow ring in the color of Z (`openInputs` in `problems.ts`,
  cached per drawing; `openPins` in the scene), never read only or in a
  picture. The part under a resting mouse has a soft outline (`hoverPart`),
  not when selected and never a frame.
- `tidy.ts` (`tidyCircuit`, in the store and `tidying.ts`; the command
  search and the canvas menu) cleans a drawing in one edit: a wire that
  doubles another or ends where it starts, a junction with no wire, a stub
  that reaches only junctions, and every junction that only bends a wire
  (`unbendWire`). A short message counts the wires and junctions taken.
- `problems.ts` lists what is likely a mistake: unattached inputs (not
  `cin`, `bin`, `en`, `load`, `set` or `reset`), wires nothing drives, loops with
  no memory part, parts that drive nothing, and from the running circuit
  conflicts and mixed widths. The status bar counts the ones read off the
  drawing; the strip under the canvas lists them all.
- `layout.ts` (`autoLayout`) arranges the whole open circuit as one edit:
  each part a column after what feeds it (longest path, back edges of a
  loop cut), switches first and outputs last, rows by where the feeders
  sit. A top-level frame moves as one block with what it holds, a net
  label with its part, a text with the part beside it. Bend junctions are
  dropped; branch junctions go to the middle of their neighbours.
- `describe.ts` tells a circuit in words: what it is made of, what each
  output depends on, and the first problem. The same text is the canvas's
  `aria-description` and the "Describe the circuit" window. A named
  circuit is not a built-in type: check `builtinComponents.has` before
  `get`, which throws.
- Breakpoints (`session.ts`, `SimRunner`) and the probe (`probeStore.ts`)
  live only for the session. A breakpoint on a bus can wait for a value,
  typed in the bus's format and read by `readBusValue` (`busFormat.ts`); it
  keeps the digits to compare and the text as typed (`BusValue`). Step back uses a short history of simulator
  states, `HISTORY_TICKS` in `simRunner.ts`.
- The canvas look (`canvasLook`: classic, blueprint, chalk, scope) and the
  gate style (`gateStyle`: ANSI or IEC) are app preferences in `useEditor`,
  next to the theme, each under its own storage key. A look is
  `data-canvas` on the page and repaints only the canvases (`.canvas`,
  `.minimap`, the timing diagram), never the chrome; an SVG picture keeps
  the plain look. An IEC face is `iec` on a gate's symbol, picked by
  `inStyle`, and shares its pins and bounds, so nothing moves.
  `canvasLooks.test.ts` reads `index.css` and checks every look's signal
  colors against its background.
- Colors safe for color blindness (`valueColors`, `safe` or `standard`) are
  an app preference too (`cedar-logic.value-colors`): `makeValueStyle` takes
  `SAFE_PALETTE` (Okabe and Ito) over the project's palette, a gradient of
  its own past ten values, and at radix 2 the theme's `--signal-safe-high`
  for 1; the top value's wire is `SAFE_TOP_WEIGHT` heavier, so it reads
  without its hue. Only the screen: an SVG picture keeps the project's
  colors.
- Canvas colors come from CSS variables in `src/index.css`. Amber is the
  only accent color; the other hues are reserved for signal values.
- Keyboard shortcuts match on `event.code`, so they work on any layout.

## Language

- The interface speaks English and Hebrew. A message is its English text:
  `t('Delete {name}', { name })` gives it in the open language, and `msg()`
  marks a constant whose text is said later through `t(value)`. Never build
  the text of `t` or `msg` from a template string; put the changing part in
  a `{place}`.
- The Hebrew lives in `src/i18n/he/`, one dictionary per group of files
  (`docs/hebrew.md` lists them, with the style and the glossary), and loads
  as a chunk of its own. `i18n.test.ts` reads the sources and fails on a
  message without Hebrew, a Hebrew one nothing asks for, a key in two
  dictionaries, or places that differ. Names of gates (AND, XOR, ...),
  Verilog and file formats are not translated.
- `src/ui/language.ts` chooses: the saved choice (`cedar-logic.language`),
  else the browser's. `speak` loads the dictionary and sets `lang` and `dir`
  on the page before anything is drawn, and a change draws the app again
  (`Root.tsx`, keyed by the language); the stores keep the project. The
  choice is in the settings and the command search.
- Hebrew mirrors the chrome: the styles use logical properties only
  (`inline-start`, `padding-inline`, ...), never left and right. The
  canvases do not turn (`direction: ltr`), and neither do media controls
  or values.

## App chrome

- The status bar says when the project was last kept in the browser
  (`savedAt` in `useStorage`, written by `savedWhen`), unless a file is
  kept; the tab's title is the project's name (`useOpenName`).
- When a panel opens beside the canvas, `keepInSight` (`view.ts`) keeps the
  drawing where it was on the screen, also when the canvas's left edge
  moves (the inspector of a right-to-left page), then keeps it in sight.
- `useChrome` (`src/ui/chrome.ts`) holds what belongs to the app and not to
  the project: the open overlay (command search, shortcuts, tour, home,
  versions), presentation mode, folded
  palette sections, parts used lately, the height of the timing panel,
  whether the tour was shown, the home screen's order and the interface
  size. It is saved under its own storage key.
- The interface size (`uiSize.ts`: small, normal, large, larger; 90% to
  130%) is `data-ui-size` on the page and `--ui-zoom` in CSS: every piece of
  the chrome has `zoom` (`base.css`), the canvases never do. Zoom magnifies
  viewport units too, so a `vh` or `vw` in the chrome styles is divided by
  `--ui-zoom`, and a place measured on the screen for a magnified piece
  goes through `chromeLength`. The top bar folds by its own width
  (`@container topbar` in `screens.css`), so a larger size folds sooner.
- Fit, zoom to the selection and the zoom buttons glide (`viewMotion.ts`,
  `VIEW_MOTION_MS`, the zoom in equal factors and the middle of the canvas
  in a straight line, `viewBetween`); the wheel, a drag, a pinch and opening
  a circuit move at once, and so does everything under
  `prefers-reduced-motion`. A move the hand interrupts gives way.
- The slash key opens the command search as quick add (`quickAdd` in
  `useChrome`): it lists only commands with `place`, and puts the part at
  `canvasRuntime.pointerGrid()`, or mid-canvas when the pointer is away.
- `listCommands()` (`commands.ts`) is the one list of actions behind the
  command search. A command with a shortcut must also be in `shortcuts.ts`;
  a test checks it.
- Overlays are native `<dialog>` elements opened with `showModal()`
  through `useModal` (`src/ui/useModal.ts`). The
  canvas ignores keys whose target is inside a dialog. Everything outside
  an open modal is inert, so `useOpenModals` keeps the stack of open ones
  and `ToastHost` draws the short messages inside the topmost.
- The inspector is docked on the right and is there only while something
  is selected. On a phone it is a bottom sheet (`InspectorSheet.tsx`) that
  comes up low, with only what is selected, and opens to the settings with
  a tap or a swipe up (`sheet.ts`); short messages drop from the top there,
  so they never cover it. Its numbers are `Stepper`s:
  a typed field between − and +, checked by `readWholeNumber`
  (`wholeNumber.ts`) against the range, with a note naming the range when
  a value is refused.
- `paletteModel.ts` decides the palette sections and the search: every
  word of the query in a part's words (`partWords`: name, hint and
  `KEYWORDS`, in the open language and in English), one slip forgiven after
  the first letter of a word of four letters or more. On a phone the search
  sits at the start of the strip with a button to `PartPicker.tsx`, a
  window of every part.
- Favorites (`favorites` in `useChrome`, at most `MAX_FAVORITES`) lead the
  palette in a section of their own, before the parts used lately, which
  leave them out (`withPersonalSections`). A part's star shows while the
  pointer is on it (out of the tab order: the part's menu, a right-click
  or the menu key, does the same); on a phone a long press picks a part
  up, so the star is in `PartPicker.tsx`, always shown.
- `paletteModel.ts` decides the palette sections and the search;
  `minimap.ts` the overview map, shown only when part of the drawing is out
  of sight; `toasts.ts` the short messages (one that offers a button,
  `offer`, stays until it is answered); `tour.ts` the steps of the tour
  and where its card goes.
- `pulses.ts` notes which wires changed and which way a wire carries its
  value. `render.ts` draws the wave only when the scene has `pulse`: never
  in an SVG export, and never under `prefers-reduced-motion`.
- Soft sounds (`sounds.ts`, made with Web Audio, no files) are off until
  the user turns them on (`sounds` in `useChrome`, from the settings or the
  command search; turning them on clicks once, which lets the page's audio
  start): a click when the user works a switch or a push button
  (`worked` in `useSim`, counted in `session.ts`), and a chime when a lamp
  of the open circuit lights (`litLamps`), at most one each `CHIME_GAP`.
  Lamps already lit when the sounds come on or another circuit opens ring
  nothing.
- The base calculator (`BaseCalculator.tsx`, `calculator.ts`) is an
  overlay; it starts at the project's radix.
- The settings end with About (`appInfo.ts`): the version (`APP_VERSION`,
  the build's `__APP_VERSION__`, a `define` in `vite.config.ts` read from
  `package.json`), What's new, and a copy of the details for a bug report
  (`reportDetails`: the version, the browser, the language, the screen, the
  radix and kit, and the last errors `watchErrors` noted). Never anything
  of the user's projects; the details stay in English.
- A chip for a value gets its colors from `swatch.ts`, in the settings
  panel and in the legend alike.
- Values (wire and probe readouts, digits and buses on the canvas, the
  timing diagram) are set in IBM Plex Mono: `--font-mono` in CSS,
  `drawValue` in `render.ts`, `VALUE_FONT` in `scopeRender.ts`. Both
  canvases redraw on `document.fonts` `loadingdone`.
- Font sizes come from the four `--text-*` variables in `src/index.css`.
  Do not write a pixel size in the styles of `src/ui/styles`.
- The styles are in cascade layers, in this order: `reset` (`index.css`:
  the colors, fonts and bare elements), `base` (`styles/base.css`: tools,
  buttons, menus, keycaps, steppers, fields, the dialog), `components`
  (one file per area of the app, `styles/*.css`, in the order `App.css`
  imports them) and `touch`. A later layer wins whatever the selectors, so
  a part of the app styles a building block without raising specificity;
  a new generic rule goes in `base`, everything else in its area's file.
- `.ux-profile.md` at the root is the visual and copy standard ("Instrument",
  on a Linear base) that the UX skills and `ux-audit` read. Read it before
  changing UI, CSS or microcopy.
- The home screen (`HomeScreen.tsx`, overlay `home`) is where every visit
  but the first starts (the first starts with the tour), except the first
  after a new release: that one starts at what it brought
  (`WhatsNewDialog.tsx`, overlay `news`, the notes in `whatsNew.ts`,
  newest first). `useChrome.seenRelease` keeps the release last shown; the
  tour counts as having seen it. A release with notes adds an entry at the
  top of `RELEASES`. It lists the
  projects the browser keeps and the examples, each with a picture
  (`Thumbnail.tsx`, from `projectSvg` in `svgExport.ts`), drawn one at a
  time after the screen shows and kept in memory. A picture is drawn for
  the box it is shown in (`fit`): writing too small there is left out and
  lines are heavier (`lineScale` on `SvgContext`); a project with no parts
  says it is still empty. With more than one project it finds them by name
  and orders them by the time saved or by name (`arrangeProjects` in
  `projectList.ts`).
- Presentation mode (`presentation.ts`, `useChrome.presenting`) hides the
  chrome with the `.presenting` class, asks for the browser's full screen,
  opens the steps when the circuit has some, and draws the pointer as an
  amber laser (`LaserPointer.tsx`). Esc or leaving full screen ends it;
  clicks still reach the canvas.

## Conventions

- Every behavior in `src/core` gets a unit test next to it (`*.test.ts`).
  Editor logic that is not drawing or input handling is tested the same way.
- A React component is tested in jsdom with Testing Library: a `*.test.tsx`
  whose first line is `// @vitest-environment jsdom` and whose first import
  is `src/ui/domTesting.ts` (cleanup, `<dialog>`, `matchMedia`).
- Components (gates, flip-flops, ...) are defined as data plus a pure
  `evaluate` function, one file per component family under
  `src/core/components`, and registered in `components/index.ts`. Adding one
  must not touch the engine.
- Saved files carry `FILE_FORMAT_VERSION`. A breaking format change bumps it
  and adds a migration from the previous version.
- The file shape is described twice: `src/io/projectFile.ts` (strict parse
  with user-facing errors) and `src/editor/project.ts` (lenient load). They
  do not import each other and meet in `src/ui` (`persistence.ts`); change
  both together, and `projectRoundTrip.test.ts` checks they still match.
- A file can come from anyone, and the site is public. Both readers keep
  the same limits (`MAX_COORD`, `MAX_ITEMS`, `MAX_CIRCUITS`,
  `MAX_FLAT_PARTS`, the delay, `MAX_FILE_LENGTH`): the strict one refuses,
  the lenient one cuts, and `store.ts` makes no edit that would go past
  them. An id must pass `isSafeId`, and a record keyed by a value from a
  file is read with `Object.hasOwn`, never `in`. SVG text goes through
  `escapeXml`. The built page carries a Content Security Policy
  (`src/csp.ts`): no inline script or style, nothing from another site.
  `fileFuzz.test.ts` damages real projects, share links, XML, Logisim and
  Verilog files with a seeded random source and checks that each reader
  reads or refuses with its own error, and that what it reads runs.
- The browser keeps a list of projects (`src/io/storage.ts`): an index under
  `cedar-logic.projects` and each project's text under its own key. New
  projects, opened files and examples join the list instead of replacing the
  open one; `persistence.ts` asks before replacing only when storage is off.
  Each tab has its own open project; the index remembers only the one
  opened last, where a new tab starts.
- A project can be pinned (`pinned` on its entry in the index, `pinLocal`):
  the home screen lists the pinned first under a heading of their own, found
  and ordered like the rest. A copy is not pinned; one brought back from the
  trash is pinned again.
- Deleting a project moves it to the trash at once (`trashLocal`, `trash`
  in the index beside `projects`; its text and versions stay under their
  keys), and a short message offers Undo (`brief`, `OFFER_TIME`); Undo
  also takes away the empty project that opened in its place if nothing
  changed it. The home screen lists the trash (`HomeTrash.tsx`): bring
  back (`restoreLocal`, under a free name), delete for good and empty the
  trash, the last two asked in place. Nothing leaves the trash by itself,
  except when storage is too full for a save: then the oldest go first
  (`setMakingRoom`) and `watchTrashDrops` says which.
- A new circuit is named in the open language ("Main" for the first,
  "Circuit {number}" after it), through `t`; the store's first project is
  made again once the language is known (`startPersistence`).
- A share link (`src/io/shareLink.ts`) carries the whole project in the
  address fragment, `#n=<name>&p=<data>`: the text of the project file,
  raw deflate, base64url. It is a file from anyone: unpacking stops past
  `MAX_FILE_LENGTH` and the text goes through `parseProject`. It opens as a
  new project of the list (`openLinkInAddress` in `persistence.ts`), and
  the fragment is cleared so a reload does not open it again.
- The built site works without a network: `src/serviceWorker.ts` is the
  source of `sw.js`, written by the build with the release's files (a
  plugin in `vite.config.ts`), and `src/ui/offline.ts` registers it and
  offers to reload when a new release takes over. The site is an installable
  app (`public/manifest.webmanifest`, icons in `public/icons`).
- The build modes: `e2e` adds `window.bitwise` (`src/ui/e2eHook.ts`), which
  tells the tests where parts and pins are drawn; `desktop` leaves the
  service worker out, lets the page talk to the app (`DESKTOP_CONTENT_SECURITY_POLICY`)
  and loads `src/ui/desktop.ts`, which saves and opens through the system's
  dialogs (`fileHooks` in `src/io/files.ts`). The desktop app (`src-tauri`,
  Tauri 2) saves a project as `.bitwise` and opens one on a double click;
  the site opens `.bitwise`, `.bitwise.json` and `.cedar.json`.
- The windows not needed for the first screen load on first open
  (`LazyOverlays.tsx`), and the libraries are a chunk of their own
  (`vite.config.ts`). A new large window goes there too.
- Versions of a project (`src/io/versions.ts`) are kept in the browser under
  `cedar-logic.versions.<id>`, never in the project file: one by hand, one
  each time the project is opened, and one before going back to an older
  version. At most `MAX_VERSIONS`, the oldest automatic ones going first;
  a full storage drops the oldest. Deleting a project deletes its versions.
- A backup (`src/io/backup.ts`, from the home screen or the command search)
  is one file with every project the browser keeps (`bitwise-backup`, its
  own version; versions and app preferences are not in it). A restore reads
  each project through `parseProject`, adds it beside the others under a
  free name and skips one whose text is already kept; it replaces nothing.
- Keeping saving to a file (`keptFile.ts`, the File menu, only where the
  browser has `showSaveFilePicker` and never in the desktop app): every
  save of the open project also writes the chosen file, the latest text
  last, until the tab closes, another project opens or a write fails. The
  status bar names the file.
- TypeScript runs with `erasableSyntaxOnly`: no enums, namespaces or
  parameter properties. Use union types and `as const` objects.
- Relative imports include the `.ts` / `.tsx` extension.

## Starting a session

- Each task usually starts in a fresh session. Before starting work, read
  `HANDOFF.md` from the top through the end of section 2 (goals and current
  state). Read the decisions log after it only when the task touches those
  areas. Do not load the whole file by default; it is long.

## Git workflow

- Work directly on `main` and push to `origin/main` after every completed
  change. No feature branches or pull requests unless the owner asks.
- Push only when everything is green: `npm run lint`, `npm test` and
  `npm run build` all pass with no errors or warnings that indicate a real
  problem. If anything fails, fix it first or stop and report. Never push a
  failing tree.
- Keep `HANDOFF.md` (written in Hebrew) current at the end of a work session,
  and update the status line in `docs/PLAN.md` when a phase is finished.
- The push rule wins over any other instruction that says not to commit. In
  particular, the handoff skill's "do not commit" line does not apply here:
  `HANDOFF.md` is committed and pushed like everything else.

## Licensing

This project is MIT. CedarLogic, Logisim Evolution and Digital are GPL: take
ideas and behavior from them, never code.
