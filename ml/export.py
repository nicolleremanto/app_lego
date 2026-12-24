"""net.pt -> public/model.onnx (weights stored as float16, computed in float32)."""
import sys, numpy as np, onnx, torch
from onnx import numpy_helper as nh, helper as h, TensorProto as T
from model import Net
src, dst = sys.argv[1:3]
net = Net(); net.load_state_dict(torch.load(src, map_location="cpu")); net.eval()
x = torch.rand(1, 3, 512, 512)
torch.onnx.export(net, (x,), dst, input_names=["image"], output_names=["logits"], opset_version=17, dynamo=False)
m = onnx.load(dst); casts = []
for i, t in enumerate(list(m.graph.initializer)):
    a = nh.to_array(t)
    if a.dtype != np.float32 or a.size < 256: continue
    m.graph.initializer.remove(t)
    m.graph.initializer.append(nh.from_array(a.astype(np.float16), t.name + "_f16"))
    casts.append(h.make_node("Cast", [t.name + "_f16"], [t.name], to=T.FLOAT))
for c in reversed(casts): m.graph.node.insert(0, c)
onnx.checker.check_model(m); onnx.save(m, dst)
import onnxruntime as ort
o = ort.InferenceSession(dst).run(None, {"image": x.numpy()})[0]
print("max difference", np.abs(o - net(x).detach().numpy()).max(), "bytes", len(m.SerializeToString()))
