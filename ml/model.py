"""U-Net on the first three stages of an ImageNet ResNet-18d (timm weights, Apache-2.0).
RGB (0..1) -> 3 logits (building, road, water). Decodes to half resolution, then upsamples."""
import torch, torch.nn as nn, torch.nn.functional as F

def conv(i, o, s=1, k=3, d=1):
    return nn.Sequential(nn.Conv2d(i, o, k, s, d * (k // 2), dilation=d, bias=False), nn.BatchNorm2d(o), nn.ReLU(True))

class Block(nn.Module):
    def __init__(s, i, o, st=1):
        super().__init__()
        s.conv1 = nn.Conv2d(i, o, 3, st, 1, bias=False); s.bn1 = nn.BatchNorm2d(o)
        s.conv2 = nn.Conv2d(o, o, 3, 1, 1, bias=False); s.bn2 = nn.BatchNorm2d(o)
        s.downsample = nn.Sequential(nn.AvgPool2d(2, 2), nn.Conv2d(i, o, 1, bias=False), nn.BatchNorm2d(o)) if st > 1 else nn.Identity()
    def forward(s, x):
        return F.relu(s.bn2(s.conv2(F.relu(s.bn1(s.conv1(x))))) + s.downsample(x))

class Encoder(nn.Module):
    def __init__(s):
        super().__init__()
        s.conv1 = nn.Sequential(nn.Conv2d(3, 32, 3, 2, 1, bias=False), nn.BatchNorm2d(32), nn.ReLU(True),
                                nn.Conv2d(32, 32, 3, 1, 1, bias=False), nn.BatchNorm2d(32), nn.ReLU(True),
                                nn.Conv2d(32, 64, 3, 1, 1, bias=False))
        s.bn1 = nn.BatchNorm2d(64)
        s.layer1 = nn.Sequential(Block(64, 64), Block(64, 64))
        s.layer2 = nn.Sequential(Block(64, 128, 2), Block(128, 128))
        s.layer3 = nn.Sequential(Block(128, 256, 2), Block(256, 256))
    def forward(s, x):
        a = F.relu(s.bn1(s.conv1(x))); b = s.layer1(F.max_pool2d(a, 3, 2, 1)); c = s.layer2(b)
        return a, b, c, s.layer3(c)

class Net(nn.Module):
    def __init__(s):
        super().__init__()
        s.enc = Encoder()
        s.ctx = nn.Sequential(conv(256, 96, k=1), conv(96, 96, d=2), conv(96, 96, d=4))
        s.l3, s.l2, s.l1 = conv(128, 48, k=1), conv(64, 32, k=1), conv(64, 16, k=1)
        s.d3, s.d2, s.d1 = conv(96 + 48, 64), conv(64 + 32, 48), conv(48 + 16, 32)
        s.out = nn.Conv2d(32, 3, 1)
        s.register_buffer("mean", torch.tensor([.485, .456, .406]).view(1, 3, 1, 1))
        s.register_buffer("std", torch.tensor([.229, .224, .225]).view(1, 3, 1, 1))
    def forward(s, x):
        up = lambda t: F.interpolate(t, scale_factor=2, mode="bilinear", align_corners=False)
        a, b, c, d = s.enc((x - s.mean) / s.std)
        y = s.d3(torch.cat([up(s.ctx(d)), s.l3(c)], 1))
        y = s.d2(torch.cat([up(y), s.l2(b)], 1))
        y = s.d1(torch.cat([up(y), s.l1(a)], 1))
        return up(s.out(y))
