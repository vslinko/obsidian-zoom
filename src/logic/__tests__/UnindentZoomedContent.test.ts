import { EditorSelection, EditorState } from "@codemirror/state";

import { LoggerService } from "../../services/LoggerService";
import { SettingsService } from "../../services/SettingsService";
import { KeepOnlyZoomedContentVisible } from "../KeepOnlyZoomedContentVisible";
import { LimitSelectionOnZoomingIn } from "../LimitSelectionOnZoomingIn";
import { UnindentZoomedContent } from "../UnindentZoomedContent";
import { zoomInEffect, zoomOutEffect } from "../utils/effects";
import { rangeSetToArray } from "../utils/rangeSetToArray";

function createTestSetup(doc: string, unindentZoomedContent = true) {
  const logger = new LoggerService({ debug: false } as SettingsService);
  const keepVisible = new KeepOnlyZoomedContentVisible(logger);
  const settings = { unindentZoomedContent };
  const unindent = new UnindentZoomedContent(settings, keepVisible);

  const state = EditorState.create({
    doc,
    extensions: [keepVisible.getExtension(), unindent.getExtension()],
  });

  return { state, keepVisible, unindent, settings };
}

test("should hide base indentation of zoomed nested list item and its children", () => {
  const doc = [
    "- level 1",
    "\t- level 2",
    "\t\t- level 3",
    "\t\t\t- level 4",
    "\t\t\t\t- level 5",
    "- sibling",
  ].join("\n");

  const { state, unindent } = createTestSetup(doc);
  const line3 = state.doc.line(3);
  const line5 = state.doc.line(5);

  const zoomedState = state.update({
    effects: [zoomInEffect.of({ from: line3.from, to: line5.to })],
  }).state;

  expect(unindent.getBaseIndentColumns(zoomedState)).toBe(8);
  expect(rangeSetToArray(unindent.getUnindentDecorations(zoomedState))).toEqual(
    [
      { from: line3.from, to: line3.from + 2 },
      { from: state.doc.line(4).from, to: state.doc.line(4).from + 2 },
      { from: line5.from, to: line5.from + 2 },
    ]
  );
});

test("should clear unindent decorations on zoom out", () => {
  const doc = ["- level 1", "\t\t- level 3", "\t\t\t- level 4"].join("\n");
  const { state, unindent } = createTestSetup(doc);
  const line2 = state.doc.line(2);
  const line3 = state.doc.line(3);

  const zoomedState = state.update({
    effects: [zoomInEffect.of({ from: line2.from, to: line3.to })],
  }).state;

  expect(
    rangeSetToArray(unindent.getUnindentDecorations(zoomedState))
  ).toHaveLength(2);

  const unzoomedState = zoomedState.update({
    effects: [zoomOutEffect.of()],
  }).state;

  expect(unindent.getBaseIndentColumns(unzoomedState)).toBe(0);
  expect(
    rangeSetToArray(unindent.getUnindentDecorations(unzoomedState))
  ).toEqual([]);
});

test("should not add unindent decorations when zoomed into top-level heading or item", () => {
  const doc = ["# heading", "- item", "\t- child", "# heading 2"].join("\n");
  const { state, unindent } = createTestSetup(doc);
  const line1 = state.doc.line(1);
  const line3 = state.doc.line(3);

  const zoomedState = state.update({
    effects: [zoomInEffect.of({ from: line1.from, to: line3.to })],
  }).state;

  expect(unindent.getBaseIndentColumns(zoomedState)).toBe(0);
  expect(rangeSetToArray(unindent.getUnindentDecorations(zoomedState))).toEqual(
    []
  );
});

test("should do nothing when setting is disabled", () => {
  const doc = ["- level 1", "\t\t- level 3", "\t\t\t- level 4"].join("\n");
  const { state, unindent } = createTestSetup(doc, false);
  const line2 = state.doc.line(2);
  const line3 = state.doc.line(3);

  const zoomedState = state.update({
    effects: [zoomInEffect.of({ from: line2.from, to: line3.to })],
  }).state;

  expect(unindent.getBaseIndentColumns(zoomedState)).toBe(0);
  expect(rangeSetToArray(unindent.getUnindentDecorations(zoomedState))).toEqual(
    []
  );
});

test("should clamp cursor out of hidden indent prefix on zoom in and selection", () => {
  const doc = ["- level 1", "\t\t- level 3", "\t\t\t- level 4"].join("\n");
  const { state } = createTestSetup(doc);
  const line2 = state.doc.line(2);
  const line3 = state.doc.line(3);

  const zoomedState = state.update({
    effects: [zoomInEffect.of({ from: line2.from, to: line3.to })],
    selection: EditorSelection.cursor(line2.from),
  }).state;

  expect(zoomedState.selection.main.head).toBe(line2.from + 2);

  // Pressing ArrowLeft from visual start of child line moves to end of previous line
  const atChildVisualStart = zoomedState.update({
    selection: EditorSelection.cursor(line3.from + 2),
  }).state;

  const afterArrowLeft = atChildVisualStart.update({
    selection: EditorSelection.cursor(line3.from),
    userEvent: "select.keyboard",
  }).state;

  expect(afterArrowLeft.selection.main.head).toBe(line2.to);
});

test("should block backspace from deleting hidden root indentation", () => {
  const doc = ["- level 1", "\t\t- level 3", "\t\t\t- level 4"].join("\n");
  const { state } = createTestSetup(doc);
  const line2 = state.doc.line(2);
  const line3 = state.doc.line(3);

  const zoomedState = state.update({
    effects: [zoomInEffect.of({ from: line2.from, to: line3.to })],
    selection: EditorSelection.cursor(line2.from + 2),
  }).state;

  const afterBackspace = zoomedState.update({
    changes: { from: line2.from, to: line2.from + 2, insert: "" },
    userEvent: "delete.backward",
  }).state;

  expect(afterBackspace.doc.toString()).toBe(doc);
});

test("should join child line cleanly on backspace at visual start", () => {
  const doc = ["- level 1", "\t\t- level 3", "\t\tchild"].join("\n");
  const { state } = createTestSetup(doc);
  const line2 = state.doc.line(2);
  const line3 = state.doc.line(3);

  const zoomedState = state.update({
    effects: [zoomInEffect.of({ from: line2.from, to: line3.to })],
    selection: EditorSelection.cursor(line3.from + 2),
  }).state;

  const afterBackspace = zoomedState.update({
    changes: { from: line3.from, to: line3.from + 2, insert: "" },
    userEvent: "delete.backward",
  }).state;

  expect(afterBackspace.doc.toString()).toBe("- level 1\n\t\t- level 3child");
});

test("should join next line cleanly on forward delete at line end", () => {
  const doc = ["- level 1", "\t\t- level 3", "\t\tchild"].join("\n");
  const { state } = createTestSetup(doc);
  const line2 = state.doc.line(2);
  const line3 = state.doc.line(3);

  const zoomedState = state.update({
    effects: [zoomInEffect.of({ from: line2.from, to: line3.to })],
    selection: EditorSelection.cursor(line2.to),
  }).state;

  const afterDelete = zoomedState.update({
    changes: { from: line2.to, to: line3.from, insert: "" },
    userEvent: "delete.forward",
  }).state;

  expect(afterDelete.doc.toString()).toBe("- level 1\n\t\t- level 3child");
});

test("should clamp cursor after LimitSelectionOnZoomingIn when cursor starts outside range", () => {
  const doc = ["- level 1", "\t\t- level 3", "\t\t\t- level 4"].join("\n");
  const logger = new LoggerService({ debug: false } as SettingsService);
  const keepVisible = new KeepOnlyZoomedContentVisible(logger);
  const limitOnZoomIn = new LimitSelectionOnZoomingIn(logger);
  const unindent = new UnindentZoomedContent(
    { unindentZoomedContent: true },
    keepVisible
  );

  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(0),
    extensions: [
      keepVisible.getExtension(),
      limitOnZoomIn.getExtension(),
      unindent.getExtension(),
    ],
  });

  const line2 = state.doc.line(2);
  const line3 = state.doc.line(3);

  const zoomedState = state.update({
    effects: [zoomInEffect.of({ from: line2.from, to: line3.to })],
  }).state;

  expect(zoomedState.selection.main.head).toBe(line2.from + 2);
});

test("should update decorations dynamically when a new indented line is inserted", () => {
  const doc = ["- level 1", "\t\t- level 3", "\t\t\t- level 4"].join("\n");
  const { state, unindent } = createTestSetup(doc);
  const line2 = state.doc.line(2);
  const line3 = state.doc.line(3);

  const zoomedState = state.update({
    effects: [zoomInEffect.of({ from: line2.from, to: line3.to })],
  }).state;

  const afterInsert = zoomedState.update({
    changes: { from: line3.to, insert: "\n\t\t\t- level 4b" },
  }).state;

  const line4 = afterInsert.doc.line(4);
  expect(rangeSetToArray(unindent.getUnindentDecorations(afterInsert))).toEqual(
    [
      { from: line2.from, to: line2.from + 2 },
      { from: line3.from, to: line3.from + 2 },
      { from: line4.from, to: line4.from + 2 },
    ]
  );
});
