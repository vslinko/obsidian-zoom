import { Notice, Plugin } from "obsidian";

import { foldable } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { Feature } from "./Feature";
import { isFoldingEnabled } from "./utils/isFoldingEnabled";

import { CalculateRangeForZooming } from "../logic/CalculateRangeForZooming";
import { KeepOnlyZoomedContentVisible } from "../logic/KeepOnlyZoomedContentVisible";
import { LoggerService } from "../services/LoggerService";
import { getEditorViewFromEditor } from "../utils/getEditorViewFromEditor";

export type ZoomInCallback = (view: EditorView, pos: number) => void;
export type ZoomOutCallback = (view: EditorView) => void;

export class ZoomFeature implements Feature {
  private zoomInCallbacks: ZoomInCallback[] = [];
  private zoomOutCallbacks: ZoomOutCallback[] = [];

  private keepOnlyZoomedContentVisible = new KeepOnlyZoomedContentVisible(
    this.logger
  );

  private calculateRangeForZooming = new CalculateRangeForZooming();

  constructor(private plugin: Plugin, private logger: LoggerService) {}

  public calculateVisibleContentRange(state: EditorState) {
    return this.keepOnlyZoomedContentVisible.calculateVisibleContentRange(
      state
    );
  }

  public calculateHiddenContentRanges(state: EditorState) {
    return this.keepOnlyZoomedContentVisible.calculateHiddenContentRanges(
      state
    );
  }

  public notifyAfterZoomIn(cb: ZoomInCallback) {
    this.zoomInCallbacks.push(cb);
  }

  public notifyAfterZoomOut(cb: ZoomOutCallback) {
    this.zoomOutCallbacks.push(cb);
  }

  public refreshZoom(view: EditorView) {
    const prevRange =
      this.keepOnlyZoomedContentVisible.calculateVisibleContentRange(
        view.state
      );

    if (!prevRange) {
      return;
    }

    const newRange = this.calculateRangeForZooming.calculateRangeForZooming(
      view.state,
      prevRange.from
    );

    if (!newRange) {
      return;
    }

    this.keepOnlyZoomedContentVisible.keepOnlyZoomedContentVisible(
      view,
      newRange.from,
      newRange.to,
      { scrollIntoView: false }
    );
  }

  public zoomIn(view: EditorView, pos: number) {
    const l = this.logger.bind("ZoomFeature:zoomIn");
    l("zooming in");

    if (!isFoldingEnabled(this.plugin.app)) {
      new Notice(
        `In order to zoom, you must first enable "Fold heading" and "Fold indent" under Settings -> Editor`
      );
      return;
    }

    const range = this.calculateRangeForZooming.calculateRangeForZooming(
      view.state,
      pos
    );

    if (!range) {
      l("unable to calculate range for zooming");
      return;
    }

    this.keepOnlyZoomedContentVisible.keepOnlyZoomedContentVisible(
      view,
      range.from,
      range.to
    );

    for (const cb of this.zoomInCallbacks) {
      cb(view, pos);
    }
  }

  public zoomOut(view: EditorView) {
    const l = this.logger.bind("ZoomFeature:zoomIn");
    l("zooming out");

    this.keepOnlyZoomedContentVisible.showAllContent(view);

    for (const cb of this.zoomOutCallbacks) {
      cb(view);
    }
  }

  public zoomOutOneLevel(view: EditorView) {
    const l = this.logger.bind("ZoomFeature:zoomOutOneLevel");
    l("zooming out one level");

    const parentRange = this.findParentZoomTarget(view);
    if (parentRange) {
      l("zooming out to parent", parentRange.from, parentRange.to);
      this.keepOnlyZoomedContentVisible.keepOnlyZoomedContentVisible(
        view,
        parentRange.from,
        parentRange.to
      );
      // Refresh breadcrumb header for the parent level
      for (const cb of this.zoomInCallbacks) {
        cb(view, parentRange.from);
      }
    } else {
      this.zoomOut(view);
    }
  }

  /**
   * Find the parent heading or list item that contains the current visible range.
   * Scans upward from the start of the visible range and returns the first foldable
   * line whose fold range encompasses the current visible range.
   */
  private findParentZoomTarget(view: EditorView) {
    const visible =
      this.keepOnlyZoomedContentVisible.calculateVisibleContentRange(
        view.state
      );
    if (!visible) return null;

    const state = view.state;
    let pos = visible.from - 1;

    while (pos > 0) {
      const line = state.doc.lineAt(pos);

      const isHeading = /^(#{1,6})\s/.test(line.text);
      const isList = /^\s*([-*+]|\d+\.)\s/.test(line.text);

      if (isHeading || isList) {
        const foldRange = foldable(state, line.from, line.to);
        if (foldRange && foldRange.to >= visible.to) {
          return { from: line.from, to: foldRange.to };
        }
      }

      pos = line.from - 1;
    }

    return null;
  }

  async load() {
    this.plugin.registerEditorExtension(
      this.keepOnlyZoomedContentVisible.getExtension()
    );

    this.plugin.addCommand({
      id: "zoom-in",
      name: "Zoom in",
      icon: "zoom-in",
      editorCallback: (editor) => {
        const view = getEditorViewFromEditor(editor);
        this.zoomIn(view, view.state.selection.main.head);
      },
      hotkeys: [
        {
          modifiers: ["Mod"],
          key: ".",
        },
      ],
    });

    this.plugin.addCommand({
      id: "zoom-out",
      name: "Zoom out the entire document",
      icon: "zoom-out",
      editorCallback: (editor) => this.zoomOut(getEditorViewFromEditor(editor)),
      hotkeys: [
        {
          modifiers: ["Mod", "Shift"],
          key: ".",
        },
      ],
    });

    this.plugin.addCommand({
      id: "zoom-out-one-level",
      name: "Zoom out one level",
      icon: "zoom-out",
      editorCallback: (editor) =>
        this.zoomOutOneLevel(getEditorViewFromEditor(editor)),
      hotkeys: [
        {
          modifiers: ["Mod", "Alt"],
          key: ".",
        },
      ],
    });
  }

  async unload() {}
}
