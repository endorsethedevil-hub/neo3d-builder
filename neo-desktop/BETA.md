# N30BUILD3R 1.1 Beta

| Placement | Operation | Input | Output |
|---|---|---|---|
| S3 Refine, after mesh changes | Recalculate with SkinTokens | Displayed project GLB with the existing Mixamo armature | Project-local GLB candidate with revised per-vertex weights |
| S3 Refine, after face geometry is finalized | Face Shapes | GLB with authored morph targets, including OmniFaceRig results | Viewport preview of individual expressions |
| S4 Animation | Load body animation or capture an AnyMove clip | A Mixamo FBX and the selected S3 model, or a two-view Dragon video | A viewport animation and project-local GLB |

Use the final mesh topology for skinning and facial morph targets. Keep the current S0 through S5 sequence and stable project locations. Both S3 operations are optional. A character can continue to S4 with its original weights.

## SkinTokens

The local Carnage test used the existing rig as conditioning and produced weights for 544,608 vertices. The saved Blender copy retained all 65 Mixamo joints, their hierarchy and rest transforms. SkinTokens conditioned on 52 weighted or structural joints. The other 13 remained in the original armature.

Select the refined rigged character from the active S0 project and use **Recalculate with SkinTokens**. The app writes a separate GLB to the project's `output` folder, adds it to the viewport selector and pre-fills the S4 input. It copies the original GLB data and replaces only the skin attributes. This works with the optimized GLB and preserves compression, materials, textures, animation clips and morph targets. Compare each candidate against the source in the same Mixamo poses before adopting the weights.

In **Settings → SkinTokens**, select **Install SkinTokens** once. NeoBuilder downloads the pinned source, creates a Python 3.11 environment with CUDA-enabled PyTorch, verifies the model checkpoints, and enables **Recalculate with SkinTokens** in S3. The first setup needs an NVIDIA GPU and several GB of downloads. Interrupted model downloads resume from the completed parts. The installation log is `data/skintokens/install.log` under the beta installation.

The managed environment lives under `data/skintokens/managed`. An existing compatible environment at `data/skintokens/SkinTokens` or `N30_SKINTOKENS_HOME` can also be used. The app uses PyTorch SDPA on Windows and runs SkinTokens locally without an additional server.

## AnyMove

**Settings → AnyMove → Install AnyMove** downloads the capture tools, Python and CUDA dependencies, the Dragon reader and rig assets, and the sample video. Setup builds the Dragon rig locally in Blender. In **S4 Animation**, **Run Dragon Demo** processes the bundled two-view roar video. **Load Dragon MP4** accepts a compatible front-and-side Dragon video of at most 15 seconds and 450 frames. The source rig and reader are specific to the Dragon. The output folder contains the detected joints, motion data, and animated GLB. The viewport opens the GLB and uses its embedded animation. The workflow never calls a video generation service.

[AnyMove](https://github.com/bakboem/anymove) supplies the capture pipeline and demo assets. The demo remains in local app data and is fetched from the official release.

The Dragon reference video was captured locally at 24 fps and exported with its original 42-bone rig. The AnyMove solver also accepted a read-only rig description from all 65 Mixamo joints in the Carnage SkinTokens export. Carnage needs its own camera framing, tracked joints, and trained reader before video capture can use that rig. The Dragon reader is specific to the Dragon keypoints.

## Facial morph targets

Start with `Jaw Open`, `Mouth Corner Left`, `Mouth Corner Right`, and `Tongue Out`. Keep controls for the left and right sides independent. A tongue shape requires actual tongue geometry. Fit any new mouth components to the head, then validate mouth closure, collisions and GLB morph-target playback alongside body animation.

Load an exported OmniFaceRig GLB to preview its named morph targets in **Face Shapes**. The public [Meta OmniFaceRig repository](https://github.com/facebookresearch/omnifacerig) currently provides generated assets and dataset validation. A runnable generator for custom meshes is required to enable facial-shape generation in NeoBuilder.

## S5 Repair

Select a viewport animation or load a saved clip from the active project. Strip Fingers and Strip In-Place preview track changes by default. Enable **Save a repaired GLB** to open a new copy with the repaired clip from the project output folder.

## Local Dependencies

In **Settings → Local Dependencies**, select **Install Local Dependencies** to download and verify portable Blender and Git, provision Python 3.11 with the pipeline packages, and use the bundled Node.js and npm. NeoBuilder prefers these tools from its own runtime folder. GPU drivers and accounts for optional AI services are managed outside this setup.

## FaceForge → SkinTokens

In **S3 → FaceForge → SkinTokens**, display the rigged project GLB, choose its posed Blender file, and select **Bake Face & Recalculate Weights**. Start the Blender scene from the same GLB and keep vertex order and the world-space neutral pose. Name the posed mesh **FaceForge Source**. Add a **neutral** timeline marker and name the other markers after their target shapes. The first run downloads the pinned CaptureForge checkout locally. Blender bakes the marked poses and SkinTokens immediately weights the baked GLB. The project output folder contains both the baked and reweighted GLBs, and the viewport opens the weighted result. The separate SkinTokens action is available to retry a weight calculation on the baked GLB.

## S6 Action Graph

Load a clip with **Load Animation** and select a track in the lower graph. Use **Play**, **Pause**, **Stop**, and the playhead to inspect keyframe curves. Select **Export → Export GLB Current Animation** to write the selected clip with the model, including its mesh and armature. [S6 integration plan](../docs/superpowers/plans/s6-animation-graph.md)

## Desktop renderer

Electron opens the dedicated renderer at `/neo/renderer/`. Its HTML, stylesheet, entry module, viewport, and workbench controls are checked-in files under `neo-desktop/renderer`. The desktop backend serves them directly and uses the same job runner, asset routes, and SSE implementation as the browser Studio.
