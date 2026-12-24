"""Train on SpaceNet 2 (buildings) + SpaceNet 3 (roads), with water from ESA WorldCover 2021.
Each tile labels buildings or roads; the loss is masked. Usage: train.py <minutes> [checkpoint]"""
import glob, sys, time, random, numpy as np, torch, torch.nn.functional as F
from PIL import Image
from model import Net
S = 224; MIN = float(sys.argv[1]); BS = 14
import json
split = json.load(open("split.json"))
files = sorted(glob.glob("raw/*.npy")); val = split["val"]
tr = [f for f in files if f not in set(val)]
b = [f for f in tr if "SN2" in f]; r = [f for f in tr if "SN3" in f]; w = [f for f in b if f in set(split["water"])]

def stretch(x, per):
    x = x.astype("f4")
    s = x[::4, ::4].reshape(-1, 3)
    if per: lo, hi = np.percentile(s, 1.5, 0), np.percentile(s, 98.5, 0)
    else: lo, hi = np.percentile(s, 1.5), np.percentile(s, 98.5)
    return np.clip((x - lo) / (hi - lo + 1e-3), 0, 1)

def sample(f, train=True, gsd=None):
    z = np.load(f, mmap_mode="r"); x, y, h2o, road = z[..., :3], z[..., 3], z[..., 4], "SN3" in f
    n = min(x.shape[:2])
    top = n / S                       # largest zoom-out possible in this tile
    k = gsd or np.exp(np.random.uniform(np.log(0.8), np.log(min(top, 4.2))))
    k = min(k, top); c = int(S * k)
    i, j = (np.random.randint(0, n - c + 1, 2) if train else ((n - c) // 2,) * 2)
    x = np.array(x[i:i + c, j:j + c]); y = np.array(y[i:i + c, j:j + c])
    ix = (np.arange(S) + .5) * c / S; ix = ix.astype(int); h2o = np.array(h2o[i:i + c, j:j + c][ix][:, ix])
    x = np.asarray(Image.fromarray(x).resize((S, S), Image.BOX if k > 1 else Image.BILINEAR))
    y = np.asarray(Image.fromarray(y * 255).resize((S, S), Image.BOX if k > 1 else Image.BILINEAR)) / 255.
    x = stretch(x, not train or random.random() < .8)
    if train:
        g = np.random.uniform(.6, 1.35); x = x ** g
        x = x * np.random.uniform(.8, 1.15) * np.random.uniform(.92, 1.08, 3) + np.random.uniform(-.05, .12)
        m = x.mean(2, keepdims=True); x = m + (x - m) * np.random.uniform(.4, 1.5)
        if random.random() < .3: x = x + np.random.normal(0, .02, x.shape)
        q = random.randrange(4); x, y, h2o = np.rot90(x, q), np.rot90(y, q), np.rot90(h2o, q)
        if random.random() < .5: x, y, h2o = x[:, ::-1], y[:, ::-1], h2o[:, ::-1]
    return np.clip(x, 0, 1).astype("f4").transpose(2, 0, 1).copy(), y.astype("f4").copy(), int(road), h2o.copy()

class DS(torch.utils.data.IterableDataset):
    def __iter__(s):
        seed = (torch.initial_seed()) % 2**31
        np.random.seed(seed); random.seed(seed)
        while True: yield sample(random.choice(random.choices((b, r, w), (.5, .32, .18))[0]))

def loss(o, y, c, h):
    p = o[torch.arange(len(c)), c]
    l = F.binary_cross_entropy_with_logits(p, y)
    q = p.sigmoid(); d = 1 - (2 * (q * y).sum((1, 2)) + 20) / (q.sum((1, 2)) + y.sum((1, 2)) + 20)
    keep = (h < 2).float(); t = (h == 1).float()
    lw = (F.binary_cross_entropy_with_logits(o[:, 2], t, reduction="none") * keep).mean()
    qw = o[:, 2].sigmoid() * keep; dw = 1 - (2 * (qw * t).sum() + 50) / (qw.sum() + t.sum() + 50)
    return l + .6 * d.mean() + .5 * lw + .2 * dw

def evaluate(net):
    net.eval(); out = []
    with torch.no_grad():
        for g in (1.0, 2.0):
            st = np.zeros((3, 3))
            for f in val:
                x, y, c, h = sample(f, False, g)
                o = (net(torch.from_numpy(x)[None])[0] > 0).numpy(); p = o[c]; t = y > .5
                m = h < 2; pw = o[2] & m; tw = h == 1; st[2] += (pw & tw).sum(), (pw & ~tw).sum(), (~pw & tw).sum()
                st[c] += (p & t).sum(), (p & ~t).sum(), (~p & t).sum()
            out.append(" ".join(f"{n} IoU {s[0]/max(1,s.sum()):.3f} P {s[0]/max(1,s[0]+s[1]):.2f} R {s[0]/max(1,s[0]+s[2]):.2f}" for n, s in zip(("bld", "road", "water"), st)))
    net.train(); return " || ".join(out)

if __name__ == "__main__":
    torch.set_num_threads(3)
    net = Net(); torch.nn.init.constant_(net.out.bias, -1.5)
    if len(sys.argv) > 2:  # resume
        d = torch.load(sys.argv[2]); d = {k: v for k, v in d.items() if v.shape == net.state_dict()[k].shape}; print(net.load_state_dict(d, strict=False))
    else: net.enc.load_state_dict(torch.load("enc.pt"))
    net.to(memory_format=torch.channels_last); print(sum(p.numel() for p in net.parameters()))
    opt = torch.optim.AdamW([{"params": net.enc.parameters(), "k": .3}, {"params": [p for n_, p in net.named_parameters() if not n_.startswith("enc.")], "k": 1.}], 2e-3, weight_decay=1e-2)
    it = iter(torch.utils.data.DataLoader(DS(), BS, num_workers=2, prefetch_factor=6))
    ema = {k: v.clone() for k, v in net.state_dict().items()}
    t0 = time.time(); n = 0; al = 0; nxt = 240
    while (el := time.time() - t0) < MIN * 60:
        fr = el / (MIN * 60); lr = 2e-3 * min(1, (n + 1) / 100) * (.02 + .98 * .5 * (1 + np.cos(np.pi * fr)))
        for gr in opt.param_groups: gr["lr"] = lr * gr["k"]
        x, y, c, h = next(it)
        with torch.autocast("cpu", torch.bfloat16): o = net(x.to(memory_format=torch.channels_last))
        l = loss(o.float(), y, c, h)
        opt.zero_grad(); l.backward(); torch.nn.utils.clip_grad_norm_(net.parameters(), 2.); opt.step(); n += 1
        al = .98 * al + .02 * l.item() if n > 1 else l.item()
        for k, v in net.state_dict().items():
            ema[k] = v.clone() if not v.is_floating_point() else ema[k].lerp(v, .01)
        if n % 200 == 0: print(n, f"{el/60:.1f}m loss {al:.3f}", flush=True)
        if el > nxt:
            nxt += 360; e = Net(); e.load_state_dict(ema); torch.save(ema, "ml/net.pt"); print("VAL", evaluate(e), flush=True)
    e = Net(); e.load_state_dict(ema); torch.save(ema, "ml/net.pt"); print("FINAL", evaluate(e), flush=True)
