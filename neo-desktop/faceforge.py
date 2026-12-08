import bpy
import numpy as np
import sys
from pathlib import Path

checkout, input_glb, output_glb = sys.argv[sys.argv.index("--") + 1:]
sys.path.insert(0, checkout)
from captureforge.face import bake


def run():
    scene = bpy.context.scene
    source = scene.objects.get("FaceForge Source")
    if source is None or source.type != "MESH":
        raise ValueError('Name the posed mesh "FaceForge Source".')
    markers = {marker.name: marker.frame for marker in scene.timeline_markers}
    neutral_markers = [name for name in markers if name.casefold() == "neutral"]
    neutral = markers.pop(neutral_markers[0]) if len(neutral_markers) == 1 else None
    if neutral is None or not markers:
        raise ValueError('Add a "Neutral" timeline marker and markers named after the desired shape keys.')

    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=input_glb)
    imported = set(bpy.data.objects) - before
    meshes = [obj for obj in imported if obj.type == "MESH"]
    candidates = [obj for obj in meshes if len(obj.data.vertices) == len(source.data.vertices)]
    if len(candidates) != 1:
        raise ValueError("The posed mesh must match exactly one mesh in the selected GLB.")
    target, = candidates
    scene.frame_set(neutral)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    source_positions = bake.world_coords(source, depsgraph)
    target_positions = bake.world_coords(target, depsgraph)
    tolerance = max(source.dimensions.length, target.dimensions.length) * 1e-4
    if source_positions.shape != target_positions.shape or not np.allclose(
        source_positions, target_positions, rtol=0, atol=tolerance
    ):
        raise ValueError("Neutral face geometry or vertex order differs from the selected GLB. Build poses from that GLB.")
    names = bake.bake_shapes(scene, [(source, target)], sorted(markers.items(), key=lambda item:item[1]), neutral)
    if set(names) != set(markers):
        raise ValueError("FaceForge did not return every requested shape.")
    bpy.ops.object.select_all(action="DESELECT")
    for obj in imported:
        if obj.name in scene.objects:
            obj.select_set(True)
    scene.frame_set(neutral)
    bpy.ops.export_scene.gltf(
        filepath=output_glb, export_format="GLB", use_selection=True,
        export_animations=True, export_morph_normal=False,
        export_morph_tangent=False, export_try_sparse_sk=True
    )
    if not Path(output_glb).is_file():
        raise ValueError("Blender did not write the FaceForge GLB.")


try:
    run()
except Exception as error:
    print(f"FACEFORGE_ERROR: {error}", file=sys.stderr, flush=True)
    raise
