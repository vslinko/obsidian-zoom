import { EditorState, Extension, StateField } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView } from "@codemirror/view";

import { zoomInEffect, zoomOutEffect } from "./utils/effects";
import { rangeSetToArray } from "./utils/rangeSetToArray";

import { LoggerService } from "../services/LoggerService";

const zoomMarkHidden = Decoration.replace({ block: true });
const indentStripDecoration = Decoration.replace({});

const zoomStateField = StateField.define<DecorationSet>({
  create: () => {
    return Decoration.none;
  },

  update: (value, tr) => {
    value = value.map(tr.changes);

    for (const e of tr.effects) {
      if (e.is(zoomInEffect)) {
        value = value.update({ filter: () => false });

        if (e.value.from > 0) {
          value = value.update({
            add: [zoomMarkHidden.range(0, e.value.from - 1)],
          });
        }

        if (e.value.to < tr.newDoc.length) {
          value = value.update({
            add: [zoomMarkHidden.range(e.value.to + 1, tr.newDoc.length)],
          });
        }

        // Reduce indentation: find the minimum indentation among visible lines,
        // then strip that many spaces from the beginning of each visible line.
        const doc = tr.newDoc;
        let minIndent = Infinity;
        let pos = e.value.from;
        while (pos <= e.value.to) {
          const line = doc.lineAt(pos);
          if (line.text.trim().length > 0) {
            const indent = line.text.match(/^\s*/)![0].length;
            if (indent < minIndent) {
              minIndent = indent;
            }
          }
          pos = line.to + 1;
        }

        if (minIndent > 0 && minIndent < Infinity) {
          pos = e.value.from;
          while (pos <= e.value.to) {
            const line = doc.lineAt(pos);
            const currentIndent = line.text.match(/^\s*/)![0].length;
            const stripAmount = Math.min(currentIndent, minIndent);
            if (stripAmount > 0) {
              value = value.update({
                add: [
                  indentStripDecoration.range(
                    line.from,
                    line.from + stripAmount
                  ),
                ],
              });
            }
            pos = line.to + 1;
          }
        }
      }

      if (e.is(zoomOutEffect)) {
        value = value.update({ filter: () => false });
      }
    }

    return value;
  },

  provide: (zoomStateField) => EditorView.decorations.from(zoomStateField),
});

export class KeepOnlyZoomedContentVisible {
  constructor(private logger: LoggerService) {}

  public getExtension(): Extension {
    return zoomStateField;
  }

  public calculateHiddenContentRanges(state: EditorState) {
    const allRanges = rangeSetToArray(state.field(zoomStateField));
    const docLength = state.doc.length;
    // Only keep ranges that represent hidden content blocks:
    // they either start at position 0 (hiding above) or end at doc end (hiding below).
    // Indent strip decorations are small inline ranges and are filtered out.
    return allRanges.filter(
      (r) => r.from === 0 || r.to === docLength
    );
  }

  public calculateVisibleContentRange(state: EditorState) {
    const hidden = this.calculateHiddenContentRanges(state);

    if (hidden.length === 1) {
      const [a] = hidden;

      if (a.from === 0) {
        return { from: a.to + 1, to: state.doc.length };
      } else {
        return { from: 0, to: a.from - 1 };
      }
    }

    if (hidden.length === 2) {
      const [a, b] = hidden;

      return { from: a.to + 1, to: b.from - 1 };
    }

    return null;
  }

  public keepOnlyZoomedContentVisible(
    view: EditorView,
    from: number,
    to: number,
    options: { scrollIntoView?: boolean } = {}
  ) {
    const { scrollIntoView } = { ...{ scrollIntoView: true }, ...options };

    const effect = zoomInEffect.of({ from, to });

    this.logger.log(
      "KeepOnlyZoomedContent:keepOnlyZoomedContentVisible",
      "keep only zoomed content visible",
      effect.value.from,
      effect.value.to
    );

    view.dispatch({
      effects: [effect],
    });

    if (scrollIntoView) {
      view.dispatch({
        effects: [
          EditorView.scrollIntoView(view.state.selection.main, {
            y: "start",
          }),
        ],
      });
    }
  }

  public showAllContent(view: EditorView) {
    this.logger.log("KeepOnlyZoomedContent:showAllContent", "show all content");

    view.dispatch({ effects: [zoomOutEffect.of()] });
    view.dispatch({
      effects: [
        EditorView.scrollIntoView(view.state.selection.main, {
          y: "center",
        }),
      ],
    });
  }
}
