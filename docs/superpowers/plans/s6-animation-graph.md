# S6 Animation Graph and NeoBuilder validation

S6 adds a lightweight animation view inspired by Actionforge's graph-based workflow. The active Three.js clip is the source for playback, scrubbing, curve inspection, and the normal GLB export. The graph displays the actual values and keys for a selected animation track. Its controls reuse the viewport mixer. Export uses the existing **Export GLB Current Animation** action and embeds the entire selected clip in the model.

1. Establish an Electron smoke test using an isolated copy of the Carnage rig and a saved animation. Require S6, working Play and Pause, a graph synchronized with the current clip, and a downloadable animated GLB. Verify the baseline fails on the missing S6 stage.
2. Add S6 and its bottom graph to the desktop workbench. Inspect translation, rotation, scale, and morph targets without changing the source animation. Provide a track selector, playhead, time readout, and keyboard-accessible scrub control.
3. Reuse the standard export button. Verify an exported GLB contains the selected clip, original mesh and skin, and tracks that bind back to that model. Test a model without animation and switching clips.
4. Use Systematic Debugging after the S6 test passes. Check Settings, S0 project and reference, S1 and S2 with the zero-cost demo, S3 import and FaceForge/SkinTokens readiness, S4 playback, S5 dry run, S6 and export. For observable faults, capture the failing path, isolate its cause, and apply a targeted fix with a regression check. Record boundaries of coverage, including external services and long GPU jobs.
5. Verify the Beta build, commit and push to the existing Beta branch, and update the desktop checkout with a fast-forward.

## Validation results

- Electron initially failed on the missing S6 tab. It now verifies empty state, clip selection, graph scrubbing while paused, playback, and download through the normal export menu. The Orc Walk GLB contains 195 channels and 65 joints.
- The stage audit verified dependency status, project and reference persistence, rigged GLB import routing, invalid input handling, attached clips, S5 dry run, and both GLB export variants. The separate FBX test verified Blender extraction, progress, and playback on the same model.
- The zero-cost demo completed the S1/S2 plans, and TypeScript type checking passed.
- A clip named literally `Walk &copy; <Test>` changed in the viewport dropdown. The dropdown built HTML from the imported name. Native option creation now preserves the name and is also used for model, prompt, and reference-set dropdowns.
- The desktop renderer still patches upstream HTML at runtime. A change to line endings broke a clip event during integration and was corrected at the existing one-line hook. A dedicated renderer entry point would reduce this maintenance risk.
- External generation and new FaceForge, SkinTokens, or AnyMove processing runs were outside this pass.
