"""Bake rotations and proportion-adjusted root motion from FBX onto an existing rig."""
import math
import re
import sys
import bpy
from mathutils import Matrix

source, target, destination, clip_name = sys.argv[sys.argv.index("--") + 1:]


def progress(percent, message):
    print(f"FBX_PROGRESS {percent} {message}", flush=True)


def canonical(name):
    leaf = re.split(r"[:|]", name)[-1].lower()
    return re.sub(r"^mixamorig\d*", "", leaf)


def import_rig(operator, **kwargs):
    before = set(bpy.data.objects)
    operator(**kwargs)
    loaded = set(bpy.data.objects) - before
    rigs = [obj for obj in loaded if obj.type == "ARMATURE"]
    if len(rigs) != 1:
        raise RuntimeError("The file must contain one character armature.")
    for obj in [item for item in loaded if item.type == "MESH"]:
        loaded.remove(obj)
        bpy.data.objects.remove(obj, do_unlink=True)
    return rigs[0], loaded


def rest_position(rig, bone):
    return rig.matrix_world @ bone.head_local


def frame_of(rig, names):
    hips = rest_position(rig, names["hips"])
    up = rest_position(rig, names["head"]) - hips
    side = rest_position(rig, names["leftarm"]) - rest_position(rig, names["rightarm"])
    height = up.length
    if height < 1e-6 or side.length < 1e-6:
        raise RuntimeError("Could not determine the character's rest orientation.")
    up.normalize()
    side -= up * side.dot(up)
    side.normalize()
    forward = up.cross(side).normalized()
    return Matrix((side, forward, up)).transposed().to_quaternion(), height


def run():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    progress(30, "Loading character rig")
    dest, _ = import_rig(bpy.ops.import_scene.gltf, filepath=target)
    dest.animation_data_clear()
    progress(40, "Extracting FBX animation")
    src, loaded = import_rig(bpy.ops.import_scene.fbx, filepath=source)
    action = src.animation_data and src.animation_data.action
    if not action or action.frame_range[1] <= action.frame_range[0]:
        raise RuntimeError("The FBX does not contain a playable skeletal animation.")
    first, last = math.floor(action.frame_range[0]), math.ceil(action.frame_range[1])
    if last - first > 3600:
        raise RuntimeError("This FBX clip is longer than 3,600 frames. Import a shorter clip.")

    src_names = {canonical(bone.name): bone for bone in src.data.bones}
    dst_names = {canonical(bone.name): bone for bone in dest.data.bones}
    essentials = {"hips", "head", "leftarm", "rightarm", "leftupleg", "rightupleg"}
    shared = (src_names.keys() & dst_names.keys()) - {"root"}
    if not essentials <= shared or len(shared) < 12:
        raise RuntimeError("The FBX and the displayed model need compatible Mixamo bone names.")

    src_frame, src_height = frame_of(src, src_names)
    dst_frame, dst_height = frame_of(dest, dst_names)
    alignment = dst_frame @ src_frame.inverted()
    src_world = src.matrix_world.to_quaternion()
    dst_world = dest.matrix_world.to_quaternion()
    to_destination = dst_world.inverted() @ alignment
    scale = dst_height / src_height
    directions = {}
    rest = {}
    parents = {}
    for bone in dest.data.bones:
        rest[bone.name] = bone.matrix_local.to_quaternion()
        parents[bone.name] = bone.parent.name if bone.parent else None
    for name in shared:
        s, t = src_names[name], dst_names[name]
        source_rest = alignment @ src_world @ s.matrix_local.to_quaternion()
        dest_rest = dst_world @ rest[t.name]
        # A bone's local +Y axis points along it. Retain the target bone's rest roll.
        source_axis = source_rest.to_matrix().col[1]
        dest_axis = dest_rest.to_matrix().col[1]
        swing = source_axis.rotation_difference(dest_axis)
        correction = (swing @ source_rest).inverted() @ dest_rest
        directions[t.name] = (src.pose.bones[s.name], correction)

    ordered = []
    def visit(bone):
        ordered.append(dest.pose.bones[bone.name])
        for child in bone.children:
            visit(child)
    for bone in dest.data.bones:
        if not bone.parent:
            visit(bone)
    for bone in ordered:
        bone.matrix_basis = Matrix.Identity(4)
        bone.rotation_mode = "QUATERNION"

    src_hips = src.pose.bones[src_names["hips"].name]
    dst_hips = dest.pose.bones[dst_names["hips"].name]
    root_to_armature = dest.matrix_world.inverted().to_3x3()
    scene.frame_set(first)
    start = src.matrix_world @ src_hips.head
    previous = {}
    last_progress = 49
    for frame in range(first,last+1):
        percent = 50 + 39 * (frame - first) // (last - first + 1)
        if percent > last_progress:
            progress(percent, "Transferring animation to the character rig")
            last_progress = percent
        scene.frame_set(frame)
        orientations = {}
        for bone in ordered:
            name = bone.name
            parent = parents[name]
            parent_pose = orientations[parent] if parent else None
            rest_local = rest[parent].inverted() @ rest[name] if parent else rest[name]
            parent_rest = parent_pose @ rest_local if parent else rest_local
            if name in directions:
                original, roll = directions[name]
                desired = to_destination @ src_world @ original.matrix.to_quaternion() @ roll
                local = (parent_rest.inverted() @ desired).normalized()
                if name in previous and previous[name].dot(local) < 0:
                    local.negate()
                previous[name] = local
                bone.rotation_quaternion = local
                bone.keyframe_insert(data_path="rotation_quaternion", frame=frame, group=name)
                orientations[name] = desired
            else:
                orientations[name] = parent_rest

        displacement = (src.matrix_world @ src_hips.head) - start
        translated = root_to_armature @ (alignment @ displacement * scale)
        parent = parents[dst_hips.name]
        hips_basis = (orientations[parent] @ rest[parent].inverted() @ rest[dst_hips.name]
                      if parent else rest[dst_hips.name])
        dst_hips.location = hips_basis.inverted() @ translated
        dst_hips.keyframe_insert(data_path="location", frame=frame, group=dst_hips.name)

    for obj in loaded:
        bpy.data.objects.remove(obj,do_unlink=True)
    scene.frame_start, scene.frame_end = first,last
    scene.frame_set(first)
    baked_action = dest.animation_data.action
    for action in list(bpy.data.actions):
        if action != baked_action:
            bpy.data.actions.remove(action, do_unlink=True)
    baked_action.name = clip_name
    bpy.ops.object.select_all(action="DESELECT")
    dest.select_set(True)
    bpy.context.view_layer.objects.active = dest
    progress(90, "Exporting animation clip")
    bpy.ops.export_scene.gltf(
        filepath=destination, export_format="GLB", use_selection=True,
        export_animations=True, export_animation_mode="ACTIONS",
        export_force_sampling=True, export_frame_range=True, export_frame_step=1
    )
    print(f"Baked {clip_name}: {last-first+1} frames on {len(shared)} matched bones")


try:
    run()
except (RuntimeError, ValueError) as error:
    print("FBX_IMPORT_ERROR: "+str(error),file=sys.stderr,flush=True)
    sys.exit(1)
