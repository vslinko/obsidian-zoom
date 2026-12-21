import { MarkdownView, Plugin } from "obsidian";

import { EditorState } from "@codemirror/state";

import { Feature } from "./Feature";

import { UnindentZoomedContent } from "../logic/UnindentZoomedContent";
import { SettingsService } from "../services/SettingsService";
import { getEditorViewFromEditor } from "../utils/getEditorViewFromEditor";

export interface CalculateVisibleContentRange {
  calculateVisibleContentRange(
    state: EditorState
  ): { from: number; to: number } | null;
}

export class UnindentZoomedContentFeature implements Feature {
  private unindentZoomedContent = new UnindentZoomedContent(
    this.settings,
    this.calculateVisibleContentRange
  );

  constructor(
    private plugin: Plugin,
    private settings: SettingsService,
    private calculateVisibleContentRange: CalculateVisibleContentRange
  ) {}

  async load() {
    this.plugin.registerEditorExtension(
      this.unindentZoomedContent.getExtension()
    );

    this.settings.onChange(
      "unindentZoomedContent",
      this.onUnindentSettingChange
    );
  }

  async unload() {
    this.settings.removeCallback(
      "unindentZoomedContent",
      this.onUnindentSettingChange
    );
  }

  private onUnindentSettingChange = () => {
    this.plugin.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView && leaf.view.editor) {
        const cm = getEditorViewFromEditor(leaf.view.editor);
        if (cm) {
          this.unindentZoomedContent.refresh(cm);
        }
      }
    });
  };
}
