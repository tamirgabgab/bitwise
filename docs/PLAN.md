# Work plan

Goal: a comfortable, good-looking logic simulator that runs in the browser,
in the spirit of CedarLogic. You can build architectures out of gates,
flip-flops and (later) state-diagram components, and save the circuits.

Status: Phases 0 to 6 are done, and so are buses and larger components (without RAM and ROM), three rounds of interface work (finding things, the workspace, polish and a first-visit tour) and a round of fixes and additions after a review in the browser (readability, the full timing diagram, a richer inspector, a list of projects, the critical path, quick add and wire dragging). After those, the follow-up rounds chosen in `HANDOFF.md` began: round 1 (a table gate, a live truth table and a base calculator), round 2 (alignment guides, typing a value on a switch and the cone of influence), round 3 (dropping a part onto a wire, frames and a named edit history), round 4 (net labels), round 5 (markers, a meter board, bus formats and a problems panel), round 6 (auto layout and a description in words), round 7 (canvas looks and IEC gate symbols) and round 8 (a home screen, project versions and presentation mode) are done. That list is finished. Then a security review hardened reading a project from anyone (limits, safe ids, clean SVG text and a Content Security Policy), and two items of "After the MVP" were done: a ROM and a RAM, and a state machine with its own editor and a build from flip-flops and gates. The site is published on GitHub Pages. The owner then chose the next work, in this order: sharing by URL, code splitting, expression to circuit and back, a Karnaugh map, a Mealy machine, export of the timing diagram (SVG and VCD), more arithmetic parts, Verilog export and import, touch gestures, a Hebrew interface, end-to-end tests, a landing page, a PWA and a Tauri desktop build. All of them are done: the last four were a Hebrew interface, end-to-end tests in CI, a landing page with share tags and a PWA that works offline, and a Tauri desktop app built in GitHub Actions. After them came a plan of six days: day 1 (a UX audit in both languages and at both sizes, version 0.1.0 with installers kept on every build, and `.gitattributes`) is done, with five additions: a breakpoint on a value of a bus, buses 64 digits wide in the inspector, ROM and RAM read from Verilog, tests of React components in jsdom, and home pictures that follow the theme. The details are in section 8 of `HANDOFF.md`.

## Decisions

| Topic | Decision |
| --- | --- |
| Platform | Web app. A Tauri desktop wrapper can be added later on the same code. |
| Stack | TypeScript, Vite, React, Canvas 2D for the circuit, Vitest, oxlint |
| UI language | English |
| First version (MVP) | Gates, flip-flops and a clock, with save/load |
| License | MIT, as a clean implementation (see "Licensing") |
| Package manager | npm |

State management is Zustand, added in Phase 2 when the editor first needed it.

## What the research showed

### CedarLogic

- C++ with wxWidgets and OpenGL, GPL-3.0. The last stable release is from
  2011/12; later versions added buses and a black-box feature but were
  less stable.
- Its defining idea is build-and-simulate: there is no separate edit mode and
  run mode. Wires are colored by value: red for high, black for low, green
  for high impedance.
- The logic core (`logic/`) is separate from the GUI (`src/gui`), and the
  component library is data in `cl_gatedefs.xml`, not code.
- Components: basic gates, buses, JK and D flip-flops, multiplexers, decoders,
  adders, counters, registers, RAM/ROM and a Z80. Students have used it to
  build a full Mano machine.

### Ideas worth taking from other simulators

- Digital: event-based simulation, an FSM editor, test cases for circuits.
- Logisim Evolution: hierarchical circuits and a timing chronogram.
- CircuitVerse: subcircuits, testbench, sharing a circuit by URL.
- DigiSim and Falstad: signal-propagation animation, an oscilloscope, and
  instant use with no account.

### Licensing

CedarLogic, Logisim Evolution and Digital are all GPL. This project copies
none of their code. It reimplements behavior and ideas, which keeps the
license choice open.

## Architecture

- **Layers.** `src/core` is the simulation engine in pure TypeScript with no
  browser dependency. `src/editor` draws and edits the circuit on a canvas.
  `src/ui` holds the React panels. `src/io` owns the file format.
- **Engine.** Event-driven, with a time-ordered event queue and an integer
  gate delay (default 1). Delays are what make latches and flip-flops built
  from gates settle correctly.
- **Signal values.** A wire carries one of n digits, 0 to n-1, where the
  radix n is a setting of the whole circuit (2 to 16, default 2). On top of
  the digits there are X (unknown) and Z (high impedance), plus detection of
  two outputs driving one wire to different values.
- **Component library.** Each component is data (pins, shape) plus an
  evaluation function, so a new component is one file.
- **File format.** JSON with a `version` field, so old circuits keep loading
  after the format changes.

## Phases to the MVP

### Phase 0: project scaffold (done)

Vite + React + TypeScript, oxlint, Vitest, GitHub Actions CI, MIT license,
`CLAUDE.md`, and the four-layer folder layout.

### Phase 1: simulation core (done)

Built in `src/core`:

- `signal.ts`: the four bit values, bus signals, gate logic per bit, and
  resolution of several drivers on one net.
- `component.ts`: the component definition format (ports, integer
  parameters, a pure `evaluate` function) and the registry.
- `eventQueue.ts`: a min-heap of scheduled output changes.
- `simulator.ts`: components, nets, live editing and the event loop.
- `components/`: AND, OR, NOT, NAND, NOR, XOR, XNOR, Buffer, and an input
  source that tests and later switches use to drive a circuit.

Choices made with the owner before building:

- **Bus-ready from the start.** Every pin and net has a width. Gates take a
  `width` parameter and work bit by bit.
- **A floating input is unknown.** An unattached input reads Z and gates
  treat it as X, unless the other inputs already decide the output.
- **A delay per component.** Default 1 tick, minimum 1, changeable at any
  time.
- **2 to 8 inputs per gate.** XOR with more than two inputs is odd parity.

Covered by unit tests: full truth tables over 0, 1, X and Z for every gate,
an SR latch from two NOR gates (set, hold, reset, hold, and the race when
both inputs are released together), a ring oscillator that the engine stops
at the tick limit, driver conflicts, buses, and editing a running circuit.

A way for a component to wake itself up later was left out on purpose and
arrived in Phase 5, with the clock that needs it.

### Phase 2: canvas editor (done)

Built in `src/editor` and `src/ui`:

- `document.ts`: the drawing as an immutable document of parts, junctions
  and wires. Every edit returns a new document, which is what undo steps
  through.
- `routing.ts` and `wireLayout.ts`: wire paths. They are computed from the
  whole drawing and never stored, so wires follow the parts they connect.
- `connectivity.ts` and `simBridge.ts`: nets derived from the wires, and a
  bridge that applies only the difference to the simulator, so a running
  circuit keeps its state while it is edited.
- `symbols.ts` and `render.ts`: gate shapes, pin positions and canvas drawing.
- `canvasController.ts`: pointer and keyboard input for the canvas.
- `store.ts`: the editor state (document, history, selection, view,
  clipboard, theme) as a Zustand store.
- `src/ui`: top bar, parts palette, canvas and status bar.

Choices made with the owner before building:

- **Classic ANSI gate shapes**, as in CedarLogic.
- **Wires route themselves** in horizontal and vertical runs and follow the
  parts when they move. A junction, made by ending a wire on another wire,
  branches a net and can be dragged to steer the wires around it.
- **Light and dark themes** that follow the system, with a toggle.

What works: drag or click a part in from the palette; select by click,
shift-click or marquee; move by dragging or with the arrow keys; rotate (R);
delete; wire pin to pin, pin to wire and wire to wire; undo and redo; copy,
cut and paste; pan (Space or middle button) and zoom (wheel or the top bar).
The engine gained `Simulator.batch`, which applies several edits as one.

Known limits, left for later phases:

- Wire layout is greedy: each wire avoids the wires placed before it, and
  nothing routes around parts. A dense drawing can still look crowded.
- Mouse and keyboard only. Touch works for single-pointer drags, with no
  pinch zoom.

### Phase 3: live simulation and n-valued logic (done)

The owner widened this phase: besides showing the simulation on the canvas,
a wire can now carry n values instead of two. The mathematics, and the
reasoning behind every gate kit, are in
[n_ary_logic_sim_spec.md](n_ary_logic_sim_spec.md) (in Hebrew).

Built in `src/core`:

- `signal.ts`: a digit is 0 to radix-1, or X, or Z. The gate operations are
  the usual generalizations: AND is the minimum, OR the maximum, NOT the
  mirror (n-1)-x, and there are sum and product modulo n.
- `component.ts`: `evaluate` receives the radix through a fourth argument.
- `components/`: NAND is min+1 and NOR is max+1 (the Webb function), both
  modulo n. New parts: Shift (x+k mod n, which is NOT at radix 2), Add, Mul,
  Is (a detector: n-1 when the input equals a chosen digit, else 0),
  Constant, Push button and Output.
- `presets.ts`: the gate kits a project can use, and for which radix each is
  available and universal.
- `simulator.ts`: `radix` and `setRadix`, `restart` (a power cycle), `probe`
  (the resolved value on a pin) and the count of conflicting nets.

Built in `src/editor` and `src/ui`:

- `simRunner.ts`, `simStore.ts` and `session.ts`: the run loop. Wall-clock
  time becomes ticks at 1, 5, 25 or 100 ticks a second, or everything at
  once. Time only moves while a change is waiting, and a frame simulates at
  most 2000 ticks, so an oscillator cannot freeze the page.
- `liveValues.ts` and `valueStyle.ts`: what each wire carries and how it is
  drawn.
- Switches, push buttons, constants and outputs show their value on a face.
  Click a switch to step it to the next value (Shift-click or right-click
  steps back). A push button gives n-1 while it is held.
- Top bar: Run or Pause, Step, Restart and speed. Settings panel: radix,
  gate kit, colors. Inspector: the parameters of the selected part.

Choices made with the owner before building:

- **One round per part.** This round is live simulation and n values.
  Saving with named circuits, and then clocks with flip-flops, each get
  their own round.
- **X and Z stay** next to the digits. The spec's "an unattached wire is 0"
  is therefore replaced: an unattached input floats, as in Phase 1.
- **Kits by default, a sandbox on request.** The palette shows the gates of
  the chosen kit. A "sandbox" setting shows every gate.
- **Saving will be both** autosave in the browser and a JSON file.

Choices made while building, open to change:

- The kits are Classic (radix 2 only), NAND, Kleene + Shift, Post
  (Shift + AND), NOR (Webb), Detectors (Is, AND, OR, Constant), Field (Add,
  Mul, Constant; prime radix only) and Pure Kleene (not universal above
  radix 2, and marked so).
- Radix 2 starts with the Classic kit, a higher radix with NAND. A kit that
  still fits the new radix is kept when the radix changes.
- Changing the radix restarts the circuit: switches go back to 0.
- A switch value lives in the simulator, not in the drawing, so it is not
  part of undo. Saving will have to store it separately.
- Colors: at radix 2 the classic CedarLogic look (dark, red, green for Z,
  blue for X). Above that an editable 10-color palette, and a blue-to-red
  gradient above 10 values. Z is a dashed line, X dotted, a conflict thick
  and dashed. A color too close to the canvas gets an outline.
- Digits next to output pins are on by default above radix 2. An odd radix
  can be shown balanced (-1, 0, +1); that changes the display only.

Covered by unit tests: tables for every gate at several radixes, De Morgan
for radix 2 to 16, backward compatibility of every kit at radix 2, and
universality of each universal kit for radix 2 to 5, shown by building
mirror, OR, constants, detectors and an arbitrary table from the kit's own
gates. Also the run loop, live values, value styling and the settings.

Known limits:

- Derived gates from section 4 of the spec (MOD-SUM, threshold, literal
  gates and others) are not parts of their own yet. They can be built from
  a kit, and they belong with named circuits in Phase 4.
- No truth-table view yet.
- Buses are simulated but cannot be drawn: every part in the editor is one
  digit wide.

### Phase 4: saving and named circuits (done)

- Save to and load from a JSON file, and autosave in the browser. The file
  stores the radix, the kit and the palette. A file without a radix loads
  as radix 2.
- Named circuits: package a drawing under a name and use it as a part. A
  named circuit is valid for the radix it was built in.
- A few ready-made example circuits.

The owner's decisions, asked before the work started:

- A project holds several circuits, each in its own tab. Every other circuit
  of the project shows in the palette and can be dragged in as a part.
- A circuit's pins are its switches (inputs) and its output parts
  (outputs), named by the labels the user gives them.
- Every use is a reference to the original: a change to the circuit shows
  everywhere it is used. A wire on a pin that is deleted is disconnected.
- Named circuits live inside the project file; one file holds everything.

How it was built, and choices made along the way:

- The core is untouched. `src/editor/flatten.ts` expands every named-circuit
  part, as deep as it goes, into plain parts keyed by path (`c7/c3`) before
  `SimBridge` diffs it into the simulator. Inside a circuit, its switches
  and outputs are nodes, not parts.
- A named-circuit part caches its circuit's name and pins (`SubRef`) in the
  document, and `reconcileAll` updates every drawing after each edit, so
  the symbol of a part stays a pure function of the part.
- A circuit can never contain itself, directly or through others: placing,
  pasting and loading all check it.
- A push button inside a circuit stays inside; only switches become pins.
  Unlabeled pins are named `in1`, `out1` and so on, ordered top to bottom,
  then left to right.
- Each circuit has its own simulator, undo history and view; only the open
  one runs. Changing the radix restarts every circuit.
- Deleting a circuit removes its uses elsewhere and cannot be undone, so it
  asks first. Circuit names and project settings are not part of undo.
- The file (format version 1) also keeps each circuit's view and switch
  values. `src/io` parses strictly with messages meant for the user; the
  editor loads leniently. The two describe the same shapes without importing
  each other and meet in `src/ui`, where a test holds them together.
- Two examples: a two-bit binary adder built from half and full adders, and
  ternary Max, Is zero and Equal built from the Kleene + Shift kit, each
  checked against its truth table.

### Phase 5: sequential logic (done)

Choices made with the owner before building:

- **The clock alternates between 0 and the top value** at every radix.
- **A rising edge is the clock crossing the middle of the digits**: from
  the lower half (2 * value < radix) to the upper half. X and Z are in
  neither half, so coming out of them is no edge.
- **T adds its value.** On an edge Q becomes Q + T modulo the radix, so
  with T at 1 a T flip-flop is one digit of a counter.
- **J, K, S, R, Set and Reset act only at the top value.** J or S sets Q to
  the top value, K or R clears it to 0, and J and K together add 1.
- **Q starts at 0**, so a counter counts without being reset first.
- **The timing diagram picks its rows by itself**: every clock, switch and
  output of the open circuit, named by its label.
- **The number display shows the digits in the radix and the decimal value
  under them.**
- **A warning for a circuit that oscillates without a clock** was added to
  this phase. A keyboard key bound to a switch was offered and not chosen.

Built:

- `src/core`: an `evaluate` result may carry `wake`, a number of ticks after
  which the component is evaluated again, and `EvalEnv.woke` tells it that
  this is that evaluation. One request per component at a time; `restart`
  drops them. `Simulator.pendingWakes` counts them.
- `components/sequential.ts`: `clock` (parameter `half`, ticks per half
  period), `sr`, `dff`, `tff`, `jkff`. Each flip-flop has Q and its mirror,
  and Set and Reset that act at once and are off when left unattached.
  While a control input is unknown and could change the result, the outputs
  read X but the stored value is kept; otherwise the X every wire carries
  for a moment at power-on would wipe the memory.
- `components/output.ts`: `display`, 1 to 8 digit inputs, least significant
  first, and `numberValue`.
- `src/editor`: symbols for all of these, with a triangle on the clock pin,
  Set on top and Reset below. `scope.ts` records what each row of the timing
  diagram carried (changes only, the last 2000 ticks) and `scopeRender.ts`
  draws it. `SimRunner` steps tick by tick so the record is complete, runs
  to the next rising clock edge (`stepToEdge`), and reports a circuit with
  no clock that is still changing 200 ticks after it was last touched.
- `src/ui`: a Sequential section in the palette, the clock period and the
  digit count in the inspector, a step-to-edge button, the timing panel
  under the canvas, and "Never settles" in the status bar.
- Examples: a four-bit ripple counter from JK flip-flops, and a two-digit
  ternary counter from T flip-flops. Each stage is clocked by the mirrored
  output of the one before, which rises exactly when that stage wraps to 0.

Known limits:

- A flip-flop is one digit wide. Registers come with buses, after the MVP.
- The timing diagram had a fixed scale of 4 pixels per tick and no cursor.
  Both came later: zoom, freeze and a cursor with values.
- A push button has no row in the timing diagram.

### Phase 6: polish

The owner widened this phase after Phase 5. It is built in four rounds,
each pushed on its own.

Round A, tools for finding out what a circuit does:

- **A keyboard key for a switch.** Set in the inspector. It adds 1 modulo
  the radix, with Shift it takes 1 away, and it holds a push button down.
- **A probe on hover.** Pointing at a wire shows its value, its net and
  what drives it; on a conflict, which outputs disagree.
- **Showing how a change spreads.** While stepping one tick at a time, the
  parts evaluated in that tick are highlighted.
- **A breakpoint on a wire.** The run pauses when the wire takes a chosen
  value or goes into conflict.
- **Step back.** One tick back in time, out of a short history of states.
- **Cost.** The number of gates and the longest delay from an input to an
  output, in the status bar. A named circuit counts as the gates inside it.
- **Delay in the inspector**, next to the parameters it has now.

Round B, parts for n-valued logic:

- **The table of a gate.** Hovering a gate in the palette shows its n by n
  table at the current radix, in the value colors.
- **A cycling switch.** A source that walks through every value on its
  own, a set number of ticks on each.
- **Digit to bits and back.** One digit becomes several binary wires and
  the other way round. A bit on a wire is 0 or the top value, like the
  clock.

Round C, editing:

- **Align and distribute** the selected parts.
- **Duplicate by dragging** with Alt, wires inside the selection included.
- **Turn a selection into a named circuit**, replaced by one part.
- **Text labels on the canvas.**

Round D, showing and finishing:

- **Steps to present.** A list of saved states (switch values and a note)
  to walk through with the arrow keys.
- **Export the circuit as SVG.**
- **Wire routing that goes around parts.**

Left out: width in the inspector waits for buses, and touch gestures were
not chosen.

Dark and light themes and the keyboard shortcuts were planned here and
arrived early, in Phase 2.

### MVP done when

You can build a 4-bit counter from JK flip-flops with a clock, watch it
count, save it, close the browser, and load it back.

## After the MVP

- **Buses and larger components.** Done. Any part can
  be given a width in the inspector, a bus is drawn as a heavy line with its
  value written beside it, and a splitter and a merger go between a bus and
  its digits. The larger parts are a multiplexer, a demultiplexer, a
  decoder, an adder, a comparator, a register and a counter, all defined
  for any radix: one select digit chooses among n ways, and a flag (carry,
  comparison, decoder output) is 0 or the top value. A wire between pins of
  different widths is drawn like a conflict and each side keeps to itself.
  A ROM and a RAM hold up to 256 words of up to 8 digits, with a separate
  data input and output; their words are typed or pasted in the inspector.
- **Timing diagram.** Done. Signals over time, oscilloscope style: any wire
  by a right-click, zoom in time, a freeze that stops the scrolling, a
  cursor that reads every row's value, and a step trace in value colors
  above radix 2.
- **State-diagram (FSM) editor.** Done. A Moore machine of up to 16 states,
  4 inputs and 4 outputs is drawn in a window of its own and runs as a part.
  "Build from gates" makes a new circuit of D flip-flops and gates, minimized
  in the manner of Quine and McCluskey at any radix.
- **Testing and sharing.** Automatic truth table: done, in the inspector, up
  to 256 rows and for parts without memory. Left to do: testbench, share by
  URL.
- **Desktop build.** A Tauri wrapper around the same code.

## Phase DD: the broad review of December 2026

A review of the whole app, in the browser at desktop and phone size and
against Logisim Evolution, Digital, CircuitVerse and nandgame, gave the list
below. The owner asked for all of it, in rounds, each pushed to `main` when
it is done. A round is checked with lint, unit tests, the build and the
end-to-end tests, and `HANDOFF.md` notes it.

- **DD1, fixes found in the review.** A project or example that opens is
  fitted to the canvas, also on a phone. The top bar folds what does not fit
  into a "More" menu on a phone and a tablet. A short message on a phone is
  slimmer and goes by itself.
- **DD2, parts every course needs.** A tri-state buffer, pull-up and
  pull-down resistors, a seven-segment display, a digit display, a lamp of a
  chosen color, a D latch and a shift register.
- **DD3, more parts.** An encoder and a priority encoder, a bit extender, a
  keyboard, a text terminal, a matrix of lamps and a random source.
- **DD4, test tables.** A table of inputs and expected outputs kept with a
  circuit, run against it, each row marked passed or failed.
- **DD5, working on the canvas.** A menu on a right-click or a long press,
  flipping a part, duplicating in place, zooming to the selection, renaming
  on the canvas and a color of one's own for a net.
- **DD6, challenges.** Levels with a goal, checked by a test table, scored
  by the number of gates, each one opening the next.
- **DD7, learning.** Lessons inside the app, a slow-motion view of signals
  passing gate by gate, a finder of hazards in the timing diagram, and more
  examples up to a small processor.
- **DD8, large circuits.** Looking into one use of a named circuit with its
  live values, a symbol of one's own for a named circuit, a library shared
  by all projects, and the simulation in a Web Worker.
- **DD9, seeing values.** The recent history of a wire under the pointer, a
  logic analyzer view of the timing diagram, a heat map of activity, and a
  bus opened to its digits.
- **DD10, sharing.** A PNG picture and printing, a read-only page to embed,
  and reading Logisim files.

Status: DD1 to DD10 done. The live simulation runs in a worker, with the page as a fallback, and long runs on a copy of a circuit go to a worker of their own.

## Phase EE: programs, trits and speed

The owner chose three ideas from a list of extensions, released together.

- **EE1, a faster live worker.** The worker sends only the parts and nets
  that changed since its last answer (`snapshotDelta`, `patchSnapshot`), and
  at full speed asks itself for the next round as soon as the page has the
  answer, so it never waits for a frame.
- **EE2, an assembler.** A ROM or RAM keeps a program and the instruction
  set that assembles it (`assembler.ts`, `AssemblerDialog.tsx`): labels,
  comments, numbers in several bases, `.org` and `.word`, every mistake on
  its line. The set is a table the user can change for a processor of
  their own.
- **EE3, processors with jumps.** The small processor gets LDI, JMP and JZ
  (a decoder of the instruction, a zero flag read from the accumulator, a
  counter that loads), and a ternary processor of the same design runs in
  trits.
- **EE4, a ternary track of challenges.** Six levels at radix 3, open from
  the start: NOT from NAND, a value detector, MIN and MAX, a half adder, a
  three-way selector and a counter modulo 3.

Status: EE1 to EE4 done.

## Phase FF: release 0.2.0, quality and reach

The owner chose nine items from a list of suggestions, released together as
version 0.2.0 of the site and the desktop app.

- **FF1 and FF2, cleaner code.** The two old lint warnings are gone, and
  `Inspector.tsx` is split by kind of part (`PartInspector`, `SubInspector`,
  `NoteInspector`, `WireInspector`, `ArrangePanel`, `ChipLookPanel`, the
  shared fields in `inspectorFields.tsx`); `Stepper` has a file of its own.
- **FF3, styles in layers.** Cascade layers (`reset`, `base`, `components`,
  `touch`) and `App.css` split by area into `src/ui/styles`; a comparison
  of computed styles across 26 states of the app found no difference.
- **FF4, fuzz tests.** Damaged projects, share links, XML, Logisim and
  Verilog files: each reader reads or refuses with its own error.
- **FF5, memory files.** A ROM's words in and out as a hex image or Intel
  HEX, and the assembler's program as `.asm`.
- **FF6, more of Logisim.** Circuits used inside others (classic,
  Evolution and drawn looks) and splitters, both ways and in any spread.
- **FF7, lessons.** The assembler, and the small processor stepped by hand.
- **FF8, what is new.** A window a returning visitor sees once after a
  release, with links to the new lessons and challenges.
- **FF9, desktop updates.** The updater plugin with a signed `latest.json`
  on the release, and version 0.2.0.

Status: FF1 to FF9 done. The update bundles are made once the secret
`TAURI_SIGNING_PRIVATE_KEY` is set in the repository.

## Small fixes after phase FF

From a look at the home screen and the processor example: the first
project, the examples' circuits and their notes are named in the open
language, and Hebrew on the canvas is written right to left; a pin's name
never crosses the edge of its box; an empty project says so on the home
screen, and the pictures there are drawn for their size, so a large circuit
reads as a clear shape.

Status: done.

## Phase HH: editing, saving and access

Chosen by the owner from a list of suggestions (not the landscape phone, a
QR code for sharing or screenshot tests).

- **Editing.** Replace a part with another of its palette section, keeping
  its place, parameters and the wires on pins of the same name; edit the
  shared numbers and choices of several selected parts at once; copy the
  selection or the circuit to the clipboard as a picture.
- **Projects and saving.** The home screen finds projects by name and
  orders them; a backup of every project in one file, and a restore that
  adds beside them; keeping the open project saved to a file on the
  computer until the tab closes.
- **Access and look.** Colors safe for color blindness, with the top value
  drawn heavier; the interface in four sizes, the canvases left alone; fit
  and zoom to the selection glide instead of jumping.

Status: done.

## Phase II: seeing what is joined, and knowing what happened

The owner took the recommended three of a new list of suggestions.

- **The canvas.** The pointer on a pin, a junction or a wire lights the
  whole node it is on, net labels of one name included; while a wire is
  drawn, the pins of its width are ringed and those of another get a
  broken ring, in a drawing with more than one width.
- **Knowing what happened.** The status bar says when the project was last
  saved; the tab's title is the project's name; each undo and redo says
  what it took back or did again.
- **A menu for a wire.** A right-click or a resting finger on a wire opens
  its menu: the timing diagram, the meter board, the net color, how a bus
  is written, the automatic route and disconnecting.
- **Found on the way.** In Hebrew the inspector opens on the left of the
  canvas, and the drawing jumped sideways with the canvas's edge; it now
  stays where it was.

Status: done.

## Phase JJ: reading a drawing, named circuits and running

The owner chose ten items from a list in four areas and answered four
guiding questions.

- **Reading a drawing.** A level wire hops over an upright wire of another
  net where they cross, on the screen and in pictures. A part's menu
  selects every part of its type, and locks the part in place: it does not
  move, turn or flip, and it can still be deleted.
- **Named circuits.** Opening a circuit from one of its uses leaves a way
  back, a bar over the canvas; the inspector of a use lists every circuit
  that uses it. Ctrl+C also writes the selection to the system's
  clipboard, so it pastes in another tab or project with the named
  circuits it uses.
- **Running and copying out.** Run ticks in the transport moves a paused
  circuit on by a number of ticks and stops; the truth table copies out
  for a spreadsheet or as Markdown.
- **About the app.** The settings show the version, open What's new, and
  copy the details a bug report needs, with nothing of the projects.

Status: done.

## Phase KK: names, a trash, tables and favorites

The owner chose four items and answered four guiding questions.

- **Names in the open language.** The first circuit of a new project and
  every circuit added after it are named in the language of the interface.
- **A trash.** Deleting a project moves it to the trash at once, with Undo
  on a short message; the home screen brings it back, deletes it for good
  or empties the trash, asking first for the last two. Nothing leaves the
  trash by itself unless storage is too full for a save. Short messages
  now show inside an open window, where their buttons work.
- **Pasting a table.** A table pasted on the canvas, from a spreadsheet, a
  CSV file or Markdown, is built as a new circuit after a preview; a table
  gate takes a table of its shape into its answers.
- **Favorites.** A star on a part of the palette, or its menu, puts it in a
  section at the top; on a phone the star is in the window of every part.

Status: done.

## Phase LL: finding, a floating bar and pinning

The owner chose three items and answered four guiding questions.

- **Finding parts.** Ctrl+F opens a bar over the canvas that finds parts by
  name, type or label in every circuit of the project; Enter selects each
  in turn and glides to it, opening its circuit, and the others found are
  ringed.
- **A floating bar.** Over the selected parts, on the desktop and on a
  phone: rotate, flip, duplicate, lock, delete and the part's menu. It
  keeps out of the way of a drag.
- **Pinned projects.** A pin on a project's card keeps it at the top of the
  home screen, under a heading of its own.

Status: done.

## Phase MM: wires to nowhere, two menus and names

The owner chose four items and answered three guiding questions.

- **A wire to nowhere.** A wire let go on empty canvas opens quick add
  there; the part chosen lands on its end, wired to the pin that fits.
- **A menu for the empty canvas.** Paste, a part, a text or a frame where
  the click was; select all, fit and the automatic layout.
- **A menu for a circuit tab.** Rename, duplicate, move, where it is used,
  delete; the mouse also drags a tab to another place.
- **Names for new switches and outputs.** A, B, C for switches and X, Y, Z
  for outputs, never a name taken.

Status: done.

## Phase NN: the view follows a drag, values on wires, soft sounds

The owner chose two items and answered two guiding questions; a third came
with them.

- **The view follows a drag.** Carrying parts, a wire or a selection box
  to the edge of the canvas moves the view along.
- **Values on every wire.** A button of the status bar, off by default and
  kept by the browser, writes beside each wire of one digit what it
  carries, as a bus has.
- **Soft sounds.** A click for a switch or a button, a short chime when a
  lamp lights; off until turned on in the settings.

Status: done.

## Phase OO: pins that meet, writing on the canvas, a picture on a tab

The owner asked for things to see and to use rather than to hear, chose
three, and answered two guiding questions (the sounds stay, off).

- **Pins that meet are wired.** A part dragged until one of its pins lies on
  a fitting pin of another is joined to it by a wire, in the same step of
  undo; the meeting is ringed in amber while the drag lasts.
- **Writing on the canvas.** A text label comes in four sizes and in bold,
  chosen in the inspector, and a double-click writes it in place.
- **A picture on a tab.** The mouse resting on the tab of another circuit
  shows what it holds and how many parts.

Status: done.

## Phase PP: open inputs, wire ends, a peek inside, tidy drawings

The owner asked for more things to see and to use, chose seven, and
answered two guiding questions (open inputs always marked, softly; a wire
end let go on nothing goes back).

- **Open inputs.** Every input with no wire, except those with a default,
  has a thin hollow ring in the color of Z.
- **The part under the mouse** has a soft outline.
- **Turning what is carried.** R turns the parts of a drag, or the part on
  its way from the palette, in the same step as the move.
- **Wire ends.** The ends of the selected wire have handles; one dragged to
  another pin, junction or wire moves that end, as one edit.
- **A peek inside.** The mouse resting on a use of a named circuit shows the
  card of its tab beside it.
- **Text color and alignment**, in the inspector and in both readers.
- **Clean up the circuit.** Doubled wires, loose junctions, stubs and the
  bends of wires go in one edit, and a short message counts them.

Status: done.

## Sources

- [The Best Digital Logic Simulators in 2026 (DigiSim)](https://digisim.io/blog/best-digital-logic-simulators-2026)
- [CedarvilleCS/CedarLogic](https://github.com/CedarvilleCS/CedarLogic)
- [CedarLogic: A New Graphical Digital Logic CAD Tool (ASEE 2007)](https://peer.asee.org/cedarlogic-a-new-graphical-digital-logic-cad-tool)
- [A Simulated Mano Machine (ASEE)](https://peer.asee.org/a-simulated-mano-machine-an-novel-project-for-computer-architecture-class)
- [hneemann/Digital](https://github.com/hneemann/digital)
- [Survey of Simple Logic Simulators (Hackaday)](https://hackaday.com/2021/06/10/survey-of-simple-logic-simulators)
