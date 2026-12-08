# N30BUILD3R 1.1 Beta

| Placement | Operation | Input | Output |
|---|---|---|---|
| S3 Refine, after mesh changes | Recalculate with SkinTokens | Displayed project GLB with the existing Mixamo armature | Project-local GLB candidate with revised per-vertex weights |
| S3 Refine, after face geometry is finalized | Face Shapes | GLB with authored morph targets, including OmniFaceRig results | Viewport preview of individual expressions |
| S4 Mixamo | Load body animation | The selected S3 result and an animation clip | A preview on the existing Mixamo rig |

Use the final mesh topology for skinning and facial morph targets. Keep the current S0 through S5 sequence and stable project locations. Both S3 operations are optional. A character can continue to S4 with its original weights.

## SkinTokens

The local Carnage test used the existing rig as conditioning and produced weights for 544,608 vertices. The saved Blender copy retained all 65 Mixamo joints, their hierarchy and rest transforms. SkinTokens conditioned on 52 weighted or structural joints. The other 13 remained in the original armature.

Select the refined rigged character from the active S0 project and use **Recalculate with SkinTokens**. The app writes a separate GLB to the project's `output` folder, adds it to the viewport selector and pre-fills the S4 input. It copies the original GLB data and replaces only the skin attributes. This works with the optimized GLB and preserves compression, materials, textures, animation clips and morph targets. Compare each candidate against the source in the same Mixamo poses before adopting the weights.

In **Settings → SkinTokens**, select **Install SkinTokens** once. NeoBuilder downloads the pinned source, creates a Python 3.11 environment with CUDA-enabled PyTorch, verifies the model checkpoints, and enables **Recalculate with SkinTokens** in S3. The first setup needs an NVIDIA GPU and several GB of downloads. Interrupted model downloads resume from the completed parts. The installation log is `data/skintokens/install.log` under the beta installation.

The managed environment lives under `data/skintokens/managed`. An existing compatible environment at `data/skintokens/SkinTokens` or `N30_SKINTOKENS_HOME` can also be used. The app uses PyTorch SDPA on Windows and runs SkinTokens locally without an additional server.

## Facial morph targets

Start with `Jaw Open`, `Mouth Corner Left`, `Mouth Corner Right`, and `Tongue Out`. Keep controls for the left and right sides independent. A tongue shape requires actual tongue geometry. Fit any new mouth components to the head, then validate mouth closure, collisions and GLB morph-target playback alongside body animation.

Load an exported OmniFaceRig GLB to preview its named morph targets in **Face Shapes**. The public [Meta OmniFaceRig repository](https://github.com/facebookresearch/omnifacerig) currently provides generated assets and dataset validation. A runnable generator for custom meshes is required to enable facial-shape generation in NeoBuilder.
