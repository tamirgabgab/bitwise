/**
 * Canvas editor: the drawing (document), its geometry, hit testing,
 * rendering and pointer/keyboard interaction. Depends on src/core, never
 * the other way around.
 */

export { CanvasController } from './canvasController.ts'
export { attached, useTapConnect, wireBetween } from './tapConnect.ts'
export { findParts, partFindWords, useFindMarks } from './find.ts'
export { freeSpot } from './freeSpot.ts'
export { MAX_TESTS_LENGTH, fillTests, parseTests, runTests } from './testTable.ts'
export { NET_COLORS, colorAt } from './netColor.ts'
export {
  CHALLENGES,
  CHALLENGE_TRACKS,
  challengeById,
  challengeDoc,
  checkChallenge,
  nextLevel,
  openLevels,
  radixOf,
  trackLevels,
} from './challenges.ts'
export type { Challenge, ChallengeResult } from './challenges.ts'
export type { ParsedTests, RowResult, TestRun } from './testTable.ts'
export { bendChain } from './wireShape.ts'
export { placementParams } from './placement.ts'
export { replaceable } from './replace.ts'
export type { Armed, Link } from './tapConnect.ts'
export type { FindMatch, TypeWords } from './find.ts'
export { canvasHooks, canvasMode, canvasRuntime, useCanvasPress } from './runtime.ts'
export type { ScreenBox } from './runtime.ts'
export { minimapPan, minimapScene } from './minimap.ts'
export type { MinimapScene } from './minimap.ts'
export { defaultParamsOf, renderSymbolIcon } from './render.ts'
export {
  MAX_COORD,
  MAX_DELAY,
  MAX_ITEMS,
  MAX_LABEL,
  MAX_TEXT,
  SUB_TYPE,
  FRAME_TYPE,
  NET_TYPE,
  TEXT_TYPE,
  isAnnotation,
  isSwitchKey,
  keyName,
  takesKey,
} from './document.ts'
export type { AlignEdge, Axis } from './arrange.ts'
export { extractable } from './extract.ts'
export type { CircuitDoc, DocComponent, Terminal } from './document.ts'
export { digitOfKey } from './digitKeys.ts'
export { describeEdit } from './editNames.ts'
export { MAX_TRUTH_ROWS, rowOf, truthTable } from './truthTable.ts'
export {
  MAX_EXPRESSION_LENGTH,
  isExpressionError,
  karnaughMap,
  parseExpression,
  tableExpression,
  variableNames,
} from './expression.ts'
export type { KarnaughMap, TableExpression } from './expression.ts'
export type { TruthColumn, TruthRow, TruthTable } from './truthTable.ts'
export type { Point } from './geometry.ts'
export { useProbe } from './probeStore.ts'
export { EXAMPLES, LESSONS } from './examples.ts'
export type { Example } from './examples.ts'
export { DEFAULT_SETTINGS, MAX_CIRCUITS, MAX_ID_NUMBER, fromProjectData, isBlankProject, isSafeId, toProjectData } from './project.ts'
export { projectSvg } from './svgExport.ts'
export type { PictureFit } from './svgExport.ts'
export { scopeSvg, scopeVcd } from './scopeExport.ts'
export {
  MACHINE_SPACE,
  MACHINE_TYPE,
  MAX_PIN_NAME,
  MAX_STATE_NAME,
  freeStateId,
  freeStateName,
  ruleOutputs,
  setMealy,
  shadowedRules,
} from './machine.ts'
export type { Machine, MachineNode, MachineRule } from './machine.ts'
export type { ProjectData } from './project.ts'
export {
  ACCUMULATOR_INSTRUCTIONS,
  MAX_CODE,
  MAX_INSTRUCTIONS,
  MAX_NAME,
  MAX_PROGRAM_LENGTH,
  accumulatorSet,
  assemble,
  disassemble,
  isAsmName,
  wordParams,
} from './assembler.ts'
export { MAX_MEMORY_FILE, bytesPerWord, hexImage, intelHex, readMemoryFile } from './memoryFile.ts'
export type { MemoryFileResult } from './memoryFile.ts'
export type { AsmError, Assembled, Instruction, InstructionSet, MemoryProgram } from './assembler.ts'
export { MAX_NOTE, MAX_STEPS } from './steps.ts'
export type { InputValue, Step } from './steps.ts'
export {
  addStepHere,
  showStep,
  updateStepHere,
  breakpointOn,
  currentScope,
  describeNode,
  projectSnapshot,
  readPart,
  isWatched,
  toggleWatch,
  toggleBusDigits,
  valuesInside,
  isBusOpened,
  wireTrail,
  heatOfParts,
  clearHeat,
  currentProblems,
  isMetered,
  meterReadings,
  toggleMeter,
  unpinMeter,
  unwatchRow,
  restartSimulation,
  runTicks,
  setBreakpoint,
  setSwitch,
  stepBack,
  stepSimulation,
  stepToClockEdge,
  switchValue,
  litLamps,
} from './session.ts'
export type { MeterReading, NodeInfo, ProbedPin } from './session.ts'
export type { TrailStep } from './trail.ts'
export { busFormatName, busFormatsFor, busTextOf, formatAt, readBusValue } from './busFormat.ts'
export type { BusFormat } from './document.ts'
export type { PartReading, PinReading } from './simBridge.ts'
export type { BreakHit, BreakWhen, BusValue, WorkKind, Worked } from './simStore.ts'
export { GLITCH_TICKS, MAX_LIST_LINES, digitOf, findHazards, listLines } from './scope.ts'
export type { Hazard, ListLine, ScopeSignal, ScopeValue, Span } from './scope.ts'
export {
  DEFAULT_SCOPE_VIEW,
  NO_MARKERS,
  SCOPE_NAMES,
  markerAt,
  markerText,
  markersBefore,
  placeMarker,
  SCOPE_ZOOMS,
  renderScope,
  scopeHeight,
  scopeRowAt,
  scopeStart,
  scopeTickAt,
  scopeTicks,
  scopePan,
  scopeZoom,
} from './scopeRender.ts'
export type { ScopeMarkers, ScopeView } from './scopeRender.ts'
export { MAX_CIRCUIT_NAME, MAX_FLAT_PARTS, canPlace, interfaceOf, usersOf } from './subcircuit.ts'
export type { LibraryMark } from './subcircuit.ts'
export { behindLibrary, cutForLibrary, hasFromLibrary } from './library.ts'
export { MAX_RUN_TICKS, SIM_SPEEDS } from './simRunner.ts'
export type { SimSpeed } from './simRunner.ts'
export { useSim } from './simStore.ts'
export { CANVAS_LOOKS, useEditor } from './store.ts'
export type { CanvasLook, Entered, ProjectSettings, StepTaken, ThemeChoice } from './store.ts'
export type { GateStyle } from './symbols.ts'
export { NORMAL_TEXT, TEXT_ALIGNS, TEXT_COLORS, TEXT_SIZES, textStyleOf } from './symbols.ts'
export type { TextAlign, TextStyle } from './symbols.ts'
export {
  SAFE_PALETTE,
  digitColor,
  gradientColor,
  inkOn,
  makeValueStyle,
  safeGradientColor,
  signalText,
  valueText,
} from './valueStyle.ts'
export type { ValueColors, ValueStyle } from './valueStyle.ts'
export { readCanvasTheme } from './theme.ts'
export type { CanvasTheme } from './theme.ts'
export { MAX_ZOOM, MIN_ZOOM, UNIT, centerOn, worldToScreen } from './view.ts'
export { componentBounds } from './hitTest.ts'
export { VIEW_MOTION_MS, glideToFit, glideZoom, moveView, viewAhead } from './viewMotion.ts'
export { drawingProblems } from './problems.ts'
export { describeCircuit } from './describe.ts'
export type { Problem, ProblemKind } from './problems.ts'
export { lookInside } from './inside.ts'
export type { InnerUse, InsideLook } from './inside.ts'
export { CHIP_SHAPES, DEFAULT_CHIP_WIDTH, MAX_CHIP_WIDTH, MIN_CHIP_WIDTH, PIN_SIDES } from './chipLook.ts'
export type { ChipLook, ChipShape, PinSide } from './chipLook.ts'
export type { SubPin, SubRef } from './symbols.ts'
export { fillTestsOffline, runTestsOffline } from './offline.ts'
export { cutForClipboard } from './clipboardCut.ts'
export type { ClipboardCut } from './clipboardCut.ts'
export { escapeXml } from './svgContext.ts'
export {
  MAX_TABLE_COLUMNS,
  MAX_TABLE_TEXT,
  columnNames,
  isTableProblem,
  looksLikeTable,
  parseTable,
  tableGateParams,
} from './pastedTable.ts'
export type { Cell, PastedTable } from './pastedTable.ts'
