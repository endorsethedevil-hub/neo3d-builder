"""Use the complete AnyMove reader checkpoint without fetching backbone weights."""
import json
import sys
from pathlib import Path

config, video, reader, reference, output = sys.argv[1:]
sys.path.insert(0, str(Path.cwd()))

import cv2
from transformers import AutoConfig, AutoModel
from mocap import detect, model


class OfflineBackbone:
    @staticmethod
    def from_pretrained(_identifier):
        parameters = json.loads(Path(config).read_text(encoding="utf-8"))
        architecture = parameters.pop("model_type")
        return AutoModel.from_config(AutoConfig.for_model(architecture, **parameters))


def bounded_frames(path):
    reader = cv2.VideoCapture(path)
    try:
        fps = reader.get(cv2.CAP_PROP_FPS)
        if not 1 <= fps <= 120:
            raise ValueError("The MP4 has no valid frame rate.")
        frames = []
        while True:
            ok, frame = reader.read()
            if not ok:
                break
            if len(frames) >= 450 or len(frames) >= 15 * fps:
                raise ValueError("Use a two-view clip of at most 15 seconds and 450 frames.")
            scale = min(1280 / frame.shape[1], 720 / frame.shape[0], 1)
            if scale < 1:
                frame = cv2.resize(frame, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
            frames.append(frame[..., ::-1])
        if not frames:
            raise ValueError("The MP4 did not contain readable video frames.")
        return detect.np.array(frames), fps
    finally:
        reader.release()


try:
    model.AutoModel = OfflineBackbone
    detect.read_frames = bounded_frames
    original_run = detect.run
    detect.run = lambda network, views: original_run(network, views, bs=4)
    sys.argv = [sys.argv[0], video, reader, reference, output]
    detect.main()
except Exception as error:
    print("ANYMOVE_ERROR: " + str(error).splitlines()[0], file=sys.stderr, flush=True)
    raise
