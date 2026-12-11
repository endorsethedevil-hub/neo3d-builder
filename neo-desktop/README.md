# Neo Builder Tripo

The Windows application wraps the original charpipe pipeline. It opens a workspace with a central 3D viewport, a right-hand command panel, a timeline, and a dock for Codex and job output.

The [1.1 Beta plan](BETA.md) describes the SkinTokens and face-rigging work. This edition tracks the `tripo` branch. For existing high-resolution GLBs, see [Neo Builder Hi-Resolution](https://github.com/endorsethedevil-hub/neo3d-builder-v2).

## Install on Windows

Install Git, Node.js 24 with npm, Python, Blender and Codex CLI. Clone this fork into a dedicated installation directory with a checkout named `pipeline`, then run the installer once.

```powershell
New-Item -ItemType Directory "$env:LOCALAPPDATA/Neo-Builder-Tripo"
Set-Location "$env:LOCALAPPDATA/Neo-Builder-Tripo"
git clone --branch tripo https://github.com/endorsethedevil-hub/neo3d-builder.git pipeline
& .\pipeline\neo-desktop\install.ps1
```

Open **Neo Builder Tripo** from the Desktop. The application checks the tracked GitHub branch at startup and installs fast-forward updates before starting Studio. It continues with the installed version when GitHub is unavailable. Use `UPDATE.cmd` to check manually while the app is closed.

Use **New Project Folder** in **S0** to open the Windows folder picker. You can create a folder there or select an existing one outside the Git checkout. The picker starts in the app's `projects` directory or the most recent project. Studio uses the selected folder for imports, generated views, intermediate files, and deliverables. Previously selected projects are available in the **Existing project** list. Existing files under the checkout's `workspace` remain available in the viewer.

Use **Export** in the viewport toolbar to save the model currently displayed as GLB or a ZIP package. A project ZIP includes supported files associated with the selected model, including its source reference, generated views, Blender scene and previews when present. **S0 Load Reference** and the **+** in Codex select the same local reference. After selection, Studio pre-fills the Concept stage and hides the sample dry-run button. The reference is attached when you send a chat message.

Use **Load Animation** to play a GLB, glTF or Mixamo FBX clip on the displayed character. For FBX, Blender transfers the animation locally onto a compatible Mixamo rig and saves a separate animation-only GLB. **Animation Extraction in Progress** shows the background steps, transfer progress, and any import error. The viewport plays the resulting clip automatically and keeps the existing model and materials.

Choose **Export GLB Current Animation** to embed the selected viewport clip in the model's GLB. Choose **Export GLB No Animation** for a GLB with the original rig and no animation clips.

Use **Import GLB** to bring an existing model into the current project. Studio copies the source into the project, opens S3, and sets **Input GLB (Stage 2 Output)** and **Output Game GLB**. Select **Run Stage 3 Refine** or **Start Process** to run local refinement. A Mixamo-compatible rig is required for S3. Importing does not run refinement or call an online service.

The viewport has independent **Shaded**, **Normal Map** and **Wireframe** controls. Turn off Shaded to see neutral geometry. Normal Map applies the model's existing normal maps to the lighting in either surface mode. Wireframe overlays mesh edges without changing the exported model.

Select **Start Process** in S0 or enter `Start Process` in a chat tab to review and approve the full character job. A confirmed job creates four views with the Codex subscription, submits HD multiview and Mixamo rigging through Tripo Studio MCP, then saves a Blender scene and refines the GLB locally. Log in to Codex and Tripo before starting. The job saves its Tripo task IDs and resumes the same jobs for the same reference. Mixamo animation clips and motion repair are separate steps for projects with animation inputs.

The workspace opens S0 while the job checks its prerequisites and advances through S1, S2, and S3 as each stage begins. Completed tabs are marked, and a failure returns focus to the stage that stopped.

Global pipeline overrides are read from `pipeline/pipeline.config.json`. Desktop state is stored in `data`. To set a legacy workspace GLB as the startup model when no project is selected, write `{"startupModel":"workspace/path/model.glb"}` to `data/viewer.json`. Tripo generation requires deliberate execution.

The chat dock shows a tab for each available supported CLI login. Gemini CLI requires an eligible organization account for Google sign-in. Google moved personal accounts to [Antigravity CLI](https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/). Settings reports the CLI version separately from chat availability. Account changes are detected when the window regains focus and during periodic checks. Conversations stay separate by provider. **Log** remains available even without a chat login.

Studio binds to localhost and protects its routes with a per-session token. The desktop launcher includes the upstream MIT license by inheritance. The upstream sample character retains its separate terms under `examples/sample-character/LICENSE.md`.
