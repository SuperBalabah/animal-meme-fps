"""
Batch GLB normalizer & Draco compressor for animal-meme-fps.
Compatible with Blender 4.x and 5.x background mode:

  blender --background --python scripts/fix_and_export.py -- input.glb output.glb [--rot-y 180] [--max-tris 14500] [--height 1.7]

Features:
- Clears default scene and imports GLB/GLTF/FBX.
- Optional --rot-y (degrees around vertical up axis) to correct backward-facing models.
- Computes evaluated world bounding box, scales uniformly to exact target height (1.7m),
  and translates so feet bottom center sits precisely at (0, 0, 0).
- Preserves COLOR_0 vertex colors by attaching a Principled BSDF reading the active color attribute
  when a mesh has no existing materials.
- Recalculates outward normals on all meshes.
- Decimates static/non-shape-key meshes down to --max-tris (default 14,500) preserving UVs & vertex colors.
- Never runs destructive transform_apply when Armature/animations exist.
- Exports binary glTF (.glb) with Draco compression (level 6).
- Emits a single JSON summary line prefixed with RESULT_JSON:.
"""

import argparse
import json
import math
import os
import sys
import bpy
import bmesh
from mathutils import Matrix, Vector


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser()
    parser.add_argument("input", help="Input .glb/.gltf/.fbx path")
    parser.add_argument("output", help="Output .glb path")
    parser.add_argument("--rot-y", type=float, default=0.0, help="Rotate model around up axis (degrees)")
    parser.add_argument("--max-tris", type=int, default=14500, help="Target max triangle count")
    parser.add_argument("--height", type=float, default=1.7, help="Normalized height in meters")
    parser.add_argument("--draco-level", type=int, default=6, help="Draco compression level (0-10)")
    return parser.parse_args(argv)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_model(path: str):
    ext = os.path.splitext(path)[1].lower()
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=path)
    else:
        raise ValueError(f"Unsupported input extension: {ext}")


def get_mesh_objects():
    return [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]


def get_armature_objects():
    return [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]


def count_tris(mesh_objs):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    total = 0
    for obj in mesh_objs:
        ev = obj.evaluated_get(depsgraph)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        total += len(me.loop_triangles)
        ev.to_mesh_clear()
    return total


def compute_world_bbox(mesh_objs):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    min_v = Vector((float("inf"), float("inf"), float("inf")))
    max_v = Vector((float("-inf"), float("-inf"), float("-inf")))
    for obj in mesh_objs:
        ev = obj.evaluated_get(depsgraph)
        mw = ev.matrix_world
        for corner in ev.bound_box:
            wc = mw @ Vector(corner)
            min_v.x = min(min_v.x, wc.x)
            min_v.y = min(min_v.y, wc.y)
            min_v.z = min(min_v.z, wc.z)
            max_v.x = max(max_v.x, wc.x)
            max_v.y = max(max_v.y, wc.y)
            max_v.z = max(max_v.z, wc.z)
    return min_v, max_v


def ensure_vertex_color_material(obj):
    me = obj.data
    color_attrs = getattr(me, "color_attributes", None)
    if not color_attrs or len(color_attrs) == 0:
        return False

    # Ensure there is an active color attribute
    attr_name = color_attrs[0].name
    if color_attrs.active_color_index < 0:
        color_attrs.active_color_index = 0

    if len(obj.data.materials) > 0:
        return True

    mat = bpy.data.materials.new(name=f"VC_{obj.name}")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out_node = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.68
    bsdf.inputs["Metallic"].default_value = 0.04

    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = attr_name

    nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])

    obj.data.materials.append(mat)
    return True


def recalc_normals_outward(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    # Apply smooth shading across organic chibi silhouettes
    for poly in obj.data.polygons:
        poly.use_smooth = True
    obj.data.update()


def main():
    args = parse_args()
    raw_bytes = os.path.getsize(args.input)

    clear_scene()
    import_model(args.input)

    mesh_objs = get_mesh_objects()
    arm_objs = get_armature_objects()
    has_armature = len(arm_objs) > 0
    has_anims = len(bpy.data.actions) > 0

    if not mesh_objs:
        raise RuntimeError(f"No mesh objects found in {args.input}")

    raw_tris = count_tris(mesh_objs)

    # Check vertex colors & wire Principled BSDF material so glTF preserves COLOR_0 cleanly
    has_vc = False
    for obj in mesh_objs:
        if ensure_vertex_color_material(obj):
            has_vc = True

    # Identify top-level root objects so transforms propagate cleanly
    roots = [obj for obj in bpy.context.scene.objects if obj.parent is None]

    # Optional Y-up rotation (in Blender Z-up, vertical axis is Z!)
    if abs(args.rot_y) > 1e-4:
        rot_rad = math.radians(args.rot_y)
        rot_mat = Matrix.Rotation(rot_rad, 4, "Z")
        for r in roots:
            r.matrix_world = rot_mat @ r.matrix_world
        bpy.context.view_layer.update()

    # Decimate high-poly meshes safely (skip meshes with Shape Keys!)
    if raw_tris > args.max_tris:
        target_ratio = max(0.03, min(1.0, args.max_tris / float(raw_tris)))
        for obj in mesh_objs:
            if obj.data.shape_keys and len(obj.data.shape_keys.key_blocks) > 0:
                continue
            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            mod = obj.modifiers.new(name="AutoDecimate", type="DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = target_ratio
            mod.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier=mod.name)

    # Recalculate outward normals on every mesh
    for obj in mesh_objs:
        recalc_normals_outward(obj)

    bpy.context.view_layer.update()

    # Normalize scale to exact target height (1.7m) and feet bottom center to (0, 0, 0)
    min_v, max_v = compute_world_bbox(mesh_objs)
    cur_h = max_v.z - min_v.z
    scale_factor = (args.height / cur_h) if cur_h > 1e-5 else 1.0
    center_x = (min_v.x + max_v.x) * 0.5
    center_y = (min_v.y + max_v.y) * 0.5
    bottom_z = min_v.z

    norm_mat = Matrix.Scale(scale_factor, 4) @ Matrix.Translation((-center_x, -center_y, -bottom_z))
    for r in roots:
        r.matrix_world = norm_mat @ r.matrix_world

    bpy.context.view_layer.update()

    # Only apply transforms on STATIC meshes (never break Armature animation keyframes!)
    if not has_armature and not has_anims:
        bpy.ops.object.select_all(action="DESELECT")
        for obj in mesh_objs:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = mesh_objs[0]
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Final verification bbox
    bpy.context.view_layer.update()
    fmin, fmax = compute_world_bbox(mesh_objs)
    out_tris = count_tris(mesh_objs)

    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)

    export_kwargs = dict(
        filepath=args.output,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_normals=True,
        export_attributes=True,
        export_draco_mesh_compression_enable=True,
        export_draco_compression_level=args.draco_level,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_draco_color_quantization=10,
        export_animations=has_anims,
        export_skins=has_armature,
    )

    # Gracefully drop unsupported kwargs across Blender 4.x vs 5.x minor versions
    valid_props = {p.identifier for p in bpy.ops.export_scene.gltf.get_rna_type().properties}
    filtered = {k: v for k, v in export_kwargs.items() if k in valid_props}
    bpy.ops.export_scene.gltf(**filtered)

    out_bytes = os.path.getsize(args.output)
    anim_names = [a.name for a in bpy.data.actions]

    report = {
        "input": os.path.basename(args.input),
        "output": os.path.basename(args.output),
        "rawBytes": raw_bytes,
        "outBytes": out_bytes,
        "rawTris": raw_tris,
        "outTris": out_tris,
        "finalHeight": round(fmax.z - fmin.z, 4),
        "finalMinZ": round(fmin.z, 4),
        "hasVertexColors": has_vc,
        "hasArmature": has_armature,
        "animations": anim_names,
        "blenderVersion": bpy.app.version_string,
    }
    print("RESULT_JSON:" + json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
