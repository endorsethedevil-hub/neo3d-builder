"""Run SkinTokens locally and return only weights indexed by the original glTF joints."""
import json
import sys
import types
from pathlib import Path


def load_runner():
    import torch
    from transformers import AutoModelForCausalLM

    # Keep upstream checkpoints and use PyTorch SDPA on Windows.
    adapter = types.ModuleType("flash_attn_interface")

    def flash_attn_func(q, k, v):
        result = torch.nn.functional.scaled_dot_product_attention(
            q.transpose(1, 2), k.transpose(1, 2), v.transpose(1, 2))
        return result.transpose(1, 2).contiguous(), None

    adapter.flash_attn_func = flash_attn_func
    sys.modules["flash_attn_interface"] = adapter
    upstream = AutoModelForCausalLM.from_config

    def from_config(_cls, *args, **kwargs):
        if kwargs.get("attn_implementation") == "flash_attention_2":
            kwargs["attn_implementation"] = "sdpa"
        return upstream(*args, **kwargs)

    AutoModelForCausalLM.from_config = classmethod(from_config)
    sys.path.insert(0, str(Path.cwd()))
    import demo
    return demo, torch


def predict(demo, torch, input_path, checkpoint):
    if not torch.cuda.is_available():
        raise RuntimeError("SkinTokens needs a CUDA-enabled NVIDIA GPU.")
    demo.load_model(checkpoint, None)
    config = demo.DatasetConfig.parse(
        shuffle=False, batch_size=1, num_workers=0, pin_memory=True,
        persistent_workers=False, datapath={
            "data_name": None, "loader": "bpy",
            "filepaths": {"articulation": [str(input_path)]},
        },
    ).split_by_cls()
    loader = demo.RigDatasetModule(
        predict_dataset_config=config, predict_transform=demo.transform,
        tokenizer=demo.tokenizer, process_fn=demo.model._process_fn,
    ).predict_dataloader()["articulation"]
    batch = next(iter(loader))
    batch = {key: value.to("cuda") if isinstance(value, torch.Tensor) else value
             for key, value in batch.items()}
    if batch.get("skeleton_tokens") is None:
        raise RuntimeError("SkinTokens could not read the existing armature.")
    mask = batch["skeleton_mask"][0] == 1
    tokens = batch["skeleton_tokens"][0][mask].cpu().numpy()
    batch["generate_kwargs"] = dict(
        max_length=2048, top_k=5, top_p=0.95, temperature=1.0,
        repetition_penalty=1.2, num_return_sequences=1, num_beams=1, do_sample=True,
    )
    result, = demo.model.predict_step(batch, skeleton_tokens=[tokens], make_asset=True)["results"]
    return result.asset, batch["model_input"][0].asset


def write_weights(scratch, result, conditioned):
    import bpy
    import numpy as np
    from scipy.optimize import linear_sum_assignment
    from scipy.spatial import cKDTree, distance_matrix
    from src.rig_package.parser.bpy import BpyParser

    if result is None or result.skin is None or not np.isfinite(result.skin).all():
        raise RuntimeError("SkinTokens did not return valid skin weights.")
    if len(result.joints) != len(conditioned.joints):
        raise RuntimeError("SkinTokens returned a different joint count.")
    distances = distance_matrix(conditioned.joints, result.joints)
    rows, mapped = linear_sum_assignment(distances)
    if distances[rows, mapped].max() > 0.04:
        raise RuntimeError("Predicted joints do not match the existing armature.")
    for parent, predicted in zip(conditioned.parents, result.parents[mapped]):
        if int(predicted) != (-1 if parent < 0 else mapped[parent]):
            raise RuntimeError("SkinTokens returned an incompatible joint hierarchy.")

    original = BpyParser.load(filepath=str(scratch / "input.glb"))
    if not set(conditioned.joint_names) <= set(original.joint_names):
        raise RuntimeError("The conditioned joint names could not be matched.")
    retained = [original.joint_names.index(name) for name in conditioned.joint_names]
    removed = sorted(set(range(len(original.joint_names))) - set(retained))
    if np.any(original.skin[:, removed].sum(axis=0) > 1e-6):
        raise RuntimeError("SkinTokens omitted joints that still have weights.")
    if (len(result.skin) != len(original.vertices) or conditioned.mesh_names != original.mesh_names
            or not np.array_equal(conditioned.faces, original.faces)):
        raise RuntimeError("The conditioned mesh does not match the input topology.")

    weights = np.zeros_like(original.skin, dtype=np.float32)
    weights[:, retained] = np.maximum(result.skin[:, mapped], 0)
    empty = weights.sum(axis=1) <= 1e-8
    weights[empty] = original.skin[empty]
    order = np.argsort(weights, axis=1)[:, -4:]
    values = np.take_along_axis(weights, order, axis=1)
    totals = values.sum(axis=1)
    if np.any(totals <= 1e-8):
        raise RuntimeError("The input contains vertices without usable weights.")
    values /= totals[:, None]

    points = []
    for name in original.mesh_names:
        mesh = bpy.data.objects[name]
        local = np.empty(len(mesh.data.vertices) * 3, np.float32)
        mesh.data.vertices.foreach_get("co", local)
        matrix = np.asarray(mesh.matrix_world)
        points.append(local.reshape(-1, 3) @ matrix[:3, :3].T + matrix[:3, 3])
    points = np.concatenate(points)
    tolerance = max(float(np.ptp(points, axis=0).max()) * 1e-5, 1e-6)
    tree = cKDTree(points)
    for task in json.loads((scratch / "primitives.json").read_text(encoding="utf-8")):
        index = str(task["id"])
        targets = np.fromfile(scratch / (index + ".positions"), dtype="<f4").reshape(-1, 3)
        distance, nearest = tree.query(targets, k=1)
        if len(targets) != task["count"] or distance.max() > tolerance:
            raise RuntimeError(f"Could not match the original vertex positions (error {distance.max():.6g}).")
        lookup = {name: j for j, name in enumerate(task["joints"])}
        mapping = np.array([lookup.get(name, -1) for name in original.joint_names])
        indices = mapping[order[nearest]]
        selected = values[nearest]
        if np.any((indices < 0) & (selected > 0)):
            raise RuntimeError("Could not map a weighted joint to the original GLB.")
        np.maximum(indices, 0).astype("<u2").tofile(scratch / (index + ".joints"))
        selected.astype("<f4").tofile(scratch / (index + ".weights"))


if __name__ == "__main__":
    try:
        directory = Path(sys.argv[1])
        runner, torch = load_runner()
        result, conditioned = predict(runner, torch, directory / "input.glb", sys.argv[2])
        write_weights(directory, result, conditioned)
    except Exception as error:
        print("SKINTOKENS_ERROR: " + str(error).splitlines()[0], file=sys.stderr, flush=True)
        raise
