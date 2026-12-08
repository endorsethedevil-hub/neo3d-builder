# N30BUILD3R 1.1 Beta

| Placement | Operation | Input | Output |
|---|---|---|---|
| S3 Refine, after mesh changes and before GLB compression | Recalculate Skin Weights (SkinTokens) | Refined mesh in rest pose with the existing Mixamo armature | Project-local candidate with revised per-vertex weights |
| S3 Refine, after mesh changes and skinning, before GLB compression | Face Shapes (OmniFaceRig when a runnable release is available) | Refined head, with separate mouth components where available | Named facial morph targets and any required mouth geometry |
| S4 Mixamo | Load body animation | The selected S3 result and an animation clip | A preview on the existing Mixamo rig |

Use the final mesh topology for skinning and facial morph targets. Keep the current S0 through S5 sequence and stable project locations. Both S3 operations are optional. A character can continue to S4 with its original weights.

## SkinTokens

The local Carnage test used the existing rig as conditioning and produced weights for 544,608 vertices. The saved Blender copy retained all 65 Mixamo joints, their hierarchy and rest transforms. SkinTokens conditioned on 52 weighted or structural joints. The other 13 remained in the original armature.

The beta integration should apply verified weights to the existing mesh and armature. It should preserve the original surface materials and textures for a usable GLB. Keep the source as the comparison baseline and store the candidate in the active project. Require a local opt-in CUDA setup and verify the joint mapping, normalized vertex weights, unchanged topology, and shoulder, elbow, hand and hip deformation with the same Mixamo clip before adopting the candidate.

## Facial morph targets

Start with `Jaw Open`, `Mouth Corner Left`, `Mouth Corner Right`, and `Tongue Out`. Keep controls for the left and right sides independent. A tongue shape requires actual tongue geometry. Fit any new mouth components to the head, then validate mouth closure, collisions and GLB morph-target playback alongside body animation.

The public [Meta OmniFaceRig repository](https://github.com/facebookresearch/omnifacerig) currently provides generated assets and dataset validation. A runnable generator for custom meshes is required to enable that provider in NeoBuilder. Facial-shape generation is pending.
