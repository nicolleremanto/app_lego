# Analysis model

`model.onnx` takes a 512 × 512 RGB picture and returns three logits per pixel: building, road, water.

- Architecture: `model.py`, a U-Net on the first three stages of an ImageNet ResNet-18d (3.1 M weights, 6 MB in float16).
- Training: `train.py`. Export: `export.py`.
- Metrics on held-out tiles: see `metrics.txt`.

## Data

`train.py` reads `raw/*.npy`, one `uint8` array of shape (H, W, 5) per tile: R, G, B, label (building or road, 0/1),
water (0/1, 2 = ignore). They were made from:

1. SpaceNet 2 (`SN2_buildings/train`, PS-RGB + `geojson_buildings`) and SpaceNet 3 (`SN3_roads/train`, PS-RGB +
   `geojson_roads`, lines widened by 1 m + 1.6 m per lane) for Las Vegas, Paris, Shanghai and Khartoum, about 1,300 tiles
   from the public `spacenet-dataset` bucket. Water-rich tiles were added on purpose.
2. ESA WorldCover 2021 (10 m), class 80, resampled on each tile. A band around the shore is ignored.

`split.json` holds `val` (every 12th tile, never trained on) and `water` (tiles with more than 5 % water).
The three sample views of the site come from the validation tiles.
