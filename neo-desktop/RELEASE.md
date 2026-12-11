# Neo Builder Tripo 1.1 RC2 source release

The release archives contain the program source and lockfiles. The Windows runtime, Electron, Node.js, npm, Python, Blender, MinGit, model weights, project data, demo character, and the sample Mixamo skeleton are provisioned separately.

## Run the desktop build on Windows x64

Clone the release tag into a directory named `pipeline` inside a dedicated installation folder. With Node.js 24 and npm available, run the desktop installer from the parent folder.

```powershell
git clone --branch v1.1.0-rc.2 https://github.com/endorsethedevil-hub/neo3d-builder.git pipeline
& .\pipeline\neo-desktop\install.ps1
```

The installer provisions the JavaScript dependencies and creates the desktop launchers. Configure the additional pipeline tools in **Settings → Local Dependencies**. To compile `Neo Builder 1.1.exe` for a staged portable build, compile `neo-desktop/WindowsLauncher.cs` as an x64 Windows Forms executable and place it beside `desktop/`, `electron/`, `pipeline/` and `runtime/`.

Use your own reference images and GLB files in the release build.
