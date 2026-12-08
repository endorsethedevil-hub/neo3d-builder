import sys
import bpy

source, destination = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
if not any(obj.type == "ARMATURE" for obj in bpy.context.scene.objects):
    raise RuntimeError("The input model does not have a rig.")
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=destination)
