import {
  EditorSelection,
  EditorState,
  Extension,
  Prec,
  StateEffect,
  StateField,
  Transaction,
  TransactionSpec,
} from "@codemirror/state";
import { Decoration, DecorationSet, EditorView } from "@codemirror/view";

import {
  getIndentPrefixLength,
  getLeadingIndentColumns,
} from "./utils/calculateIndentPrefix";
import { isZoomInEffect, zoomOutEffect } from "./utils/effects";

export interface UnindentSettings {
  unindentZoomedContent: boolean;
}

export interface CalculateVisibleContentRange {
  calculateVisibleContentRange(
    state: EditorState
  ): { from: number; to: number } | null;
}

export const refreshUnindentEffect = StateEffect.define<void>();

const unindentMarkHidden = Decoration.replace({});

interface UnindentState {
  decorations: DecorationSet;
  baseIndentColumns: number;
  visibleRange: { from: number; to: number } | null;
}

const EMPTY_UNINDENT_STATE: UnindentState = {
  decorations: Decoration.none,
  baseIndentColumns: 0,
  visibleRange: null,
};

function buildUnindentState(
  state: EditorState,
  visibleRange: { from: number; to: number } | null
): UnindentState {
  if (!visibleRange) {
    return EMPTY_UNINDENT_STATE;
  }

  const firstLine = state.doc.lineAt(visibleRange.from);
  const lastLine = state.doc.lineAt(visibleRange.to);
  const tabSize = state.tabSize;
  const baseIndentColumns = getLeadingIndentColumns(firstLine.text, tabSize);

  if (baseIndentColumns === 0) {
    return {
      decorations: Decoration.none,
      baseIndentColumns: 0,
      visibleRange,
    };
  }

  const ranges = [];
  for (let lineNo = firstLine.number; lineNo <= lastLine.number; lineNo++) {
    const line = state.doc.line(lineNo);
    const prefixLen = getIndentPrefixLength(
      line.text,
      baseIndentColumns,
      tabSize
    );
    if (prefixLen > 0) {
      ranges.push(unindentMarkHidden.range(line.from, line.from + prefixLen));
    }
  }

  return {
    decorations: Decoration.set(ranges, true),
    baseIndentColumns,
    visibleRange,
  };
}

export class UnindentZoomedContent {
  private unindentStateField: StateField<UnindentState>;

  constructor(
    private settings: UnindentSettings,
    private calculateVisibleContentRange: CalculateVisibleContentRange
  ) {
    this.unindentStateField = StateField.define<UnindentState>({
      create: () => EMPTY_UNINDENT_STATE,

      update: (value, tr) => {
        if (!this.settings.unindentZoomedContent) {
          return value === EMPTY_UNINDENT_STATE ? value : EMPTY_UNINDENT_STATE;
        }

        let shouldRebuild = tr.docChanged;

        for (const e of tr.effects) {
          if (
            isZoomInEffect(e) ||
            e.is(zoomOutEffect) ||
            e.is(refreshUnindentEffect)
          ) {
            shouldRebuild = true;
            break;
          }
        }

        if (!shouldRebuild) {
          return value;
        }

        const visibleRange =
          this.calculateVisibleContentRange.calculateVisibleContentRange(
            tr.state
          );

        return buildUnindentState(tr.state, visibleRange);
      },

      provide: (field) => [
        EditorView.decorations.from(field, (state) => state.decorations),
        EditorView.atomicRanges.of(
          (view) => view.state.field(field).decorations
        ),
      ],
    });
  }

  public getExtension(): Extension {
    return [
      this.unindentStateField,
      Prec.high(
        EditorState.transactionFilter.of(this.handleSelectionAndDeletion)
      ),
    ];
  }

  public getUnindentDecorations(state: EditorState): DecorationSet {
    return state.field(this.unindentStateField).decorations;
  }

  public getBaseIndentColumns(state: EditorState): number {
    return state.field(this.unindentStateField).baseIndentColumns;
  }

  public refresh(view: EditorView) {
    view.dispatch({
      effects: [refreshUnindentEffect.of()],
    });
  }

  private handleSelectionAndDeletion = (tr: Transaction) => {
    if (!this.settings.unindentZoomedContent) {
      return tr;
    }

    const deletionResult = this.filterHiddenIndentDeletion(tr);
    if (deletionResult !== null) {
      return deletionResult;
    }

    const indentResult = this.filterDisallowedIndentation(tr);
    if (indentResult !== null) {
      return indentResult;
    }

    const selectionResult = this.filterHiddenIndentSelection(tr);
    if (selectionResult !== null) {
      return selectionResult;
    }

    return tr;
  };

  private filterHiddenIndentDeletion(
    tr: Transaction
  ): TransactionSpec | readonly TransactionSpec[] | null {
    if (!tr.docChanged || !tr.startState.selection.main.empty) {
      return null;
    }

    const prevState = tr.startState.field(this.unindentStateField);
    if (prevState.baseIndentColumns === 0 || !prevState.visibleRange) {
      return null;
    }

    const tabSize = tr.startState.tabSize;
    const cursor = tr.startState.selection.main.head;

    if (tr.isUserEvent("delete.backward")) {
      const line = tr.startState.doc.lineAt(cursor);
      const prefixLen = getIndentPrefixLength(
        line.text,
        prevState.baseIndentColumns,
        tabSize
      );
      const visualLineStart = line.from + prefixLen;

      if (prefixLen > 0 && cursor === visualLineStart) {
        let touchesHiddenPrefix = false;
        let touchesBeforeLine = false;
        tr.changes.iterChangedRanges((fromA, toA) => {
          if (fromA < visualLineStart && toA > line.from) {
            touchesHiddenPrefix = true;
          }
          if (fromA < line.from) {
            touchesBeforeLine = true;
          }
        });

        if (touchesHiddenPrefix && !touchesBeforeLine) {
          if (line.from <= prevState.visibleRange.from) {
            return [];
          }

          return {
            changes: { from: line.from - 1, to: visualLineStart, insert: "" },
            selection: EditorSelection.cursor(line.from - 1),
            userEvent: "delete.backward",
          };
        }
      }
    }

    if (tr.isUserEvent("delete.forward")) {
      const line = tr.startState.doc.lineAt(cursor);
      if (cursor === line.to && line.to < prevState.visibleRange.to) {
        const nextLine = tr.startState.doc.line(line.number + 1);
        const nextPrefixLen = getIndentPrefixLength(
          nextLine.text,
          prevState.baseIndentColumns,
          tabSize
        );

        if (nextPrefixLen > 0) {
          let changedRangeCount = 0;
          let singleFrom = -1;
          let singleTo = -1;
          tr.changes.iterChangedRanges((fromA, toA) => {
            changedRangeCount++;
            singleFrom = fromA;
            singleTo = toA;
          });

          if (
            changedRangeCount === 1 &&
            singleFrom === line.to &&
            singleTo === nextLine.from
          ) {
            return {
              changes: {
                from: line.to,
                to: nextLine.from + nextPrefixLen,
                insert: "",
              },
              selection: EditorSelection.cursor(line.to),
              userEvent: "delete.forward",
            };
          }
        }
      }
    }

    return null;
  }

  private filterDisallowedIndentation(
    tr: Transaction
  ): TransactionSpec | readonly TransactionSpec[] | null {
    if (!tr.docChanged || tr.isUserEvent("undo") || tr.isUserEvent("redo")) {
      return null;
    }

    const prevState = tr.startState.field(this.unindentStateField);
    if (prevState.baseIndentColumns === 0 || !prevState.visibleRange) {
      return null;
    }

    const { from: visibleFrom, to: visibleTo } = prevState.visibleRange;
    const tabSize = tr.startState.tabSize;
    let isPureIndentChange = true;
    let isDisallowed = false;

    tr.changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
      if (!isPureIndentChange) {
        return;
      }

      if (fromA < visibleFrom || toA > visibleTo) {
        isPureIndentChange = false;
        return;
      }

      const deletedText = tr.startState.doc.sliceString(fromA, toA);
      const insertedText = inserted.toString();

      if (
        deletedText === insertedText ||
        !/^[ \t]*$/.test(deletedText) ||
        !/^[ \t]*$/.test(insertedText)
      ) {
        isPureIndentChange = false;
        return;
      }

      const prevLine = tr.startState.doc.lineAt(fromA);
      if (toA > prevLine.to) {
        isPureIndentChange = false;
        return;
      }

      const prevLeadingCols = getLeadingIndentColumns(prevLine.text, tabSize);
      const prevLeadingEnd =
        prevLine.from +
        getIndentPrefixLength(prevLine.text, prevLeadingCols, tabSize);

      if (toA > prevLeadingEnd) {
        isPureIndentChange = false;
        return;
      }

      const nextLine = tr.newDoc.lineAt(fromB);
      const nextLeadingCols = getLeadingIndentColumns(nextLine.text, tabSize);

      if (prevLine.from === visibleFrom) {
        if (nextLeadingCols !== prevState.baseIndentColumns) {
          isDisallowed = true;
        }
      } else if (
        prevLeadingCols >= prevState.baseIndentColumns &&
        nextLeadingCols < prevState.baseIndentColumns
      ) {
        isDisallowed = true;
      }
    });

    if (isPureIndentChange && isDisallowed) {
      return [];
    }

    return null;
  }

  private filterHiddenIndentSelection(
    tr: Transaction
  ): TransactionSpec | readonly TransactionSpec[] | null {
    const isZoomIn = tr.effects.some(isZoomInEffect);
    if (!isZoomIn && (!tr.selection || tr.docChanged)) {
      return null;
    }

    if (tr.newSelection.ranges.length !== 1) {
      return null;
    }

    const nextState = tr.state.field(this.unindentStateField);
    if (nextState.baseIndentColumns === 0 || !nextState.visibleRange) {
      return null;
    }

    const { anchor, head, goalColumn } = tr.newSelection.main;
    const prevHead = tr.changes.mapPos(tr.startState.selection.main.head);

    const clampEndpoint = (
      pos: number,
      allowMoveToPrevLine: boolean
    ): number => {
      if (
        pos < nextState.visibleRange.from ||
        pos > nextState.visibleRange.to
      ) {
        return pos;
      }

      const line = tr.state.doc.lineAt(pos);
      const prefixLen = getIndentPrefixLength(
        line.text,
        nextState.baseIndentColumns,
        tr.state.tabSize
      );
      const visualLineStart = line.from + prefixLen;

      if (prefixLen === 0 || pos >= visualLineStart) {
        return pos;
      }

      const movedLeftFromVisualStart =
        allowMoveToPrevLine &&
        tr.isUserEvent("select.keyboard") &&
        prevHead === visualLineStart &&
        line.from > nextState.visibleRange.from;

      return movedLeftFromVisualStart ? line.from - 1 : visualLineStart;
    };

    if (anchor === head) {
      const targetPos = clampEndpoint(head, true);
      if (targetPos === head) {
        return null;
      }
      return [tr, { selection: EditorSelection.cursor(targetPos) }];
    }

    const newAnchor = clampEndpoint(anchor, false);
    const newHead = clampEndpoint(head, true);

    if (newAnchor === anchor && newHead === head) {
      return null;
    }

    return [
      tr,
      { selection: EditorSelection.range(newAnchor, newHead, goalColumn) },
    ];
  }
}
