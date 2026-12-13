# Storyboard DOM measurement baseline

Measured with the production Remotion composition at 1080x1920, frame 45, Node 20, Remotion 4.0.530, headless-shell, and local fonts. The resolved boxes in this first smoke fixture were authored in `props/storyboard-gate.json`; they were not produced by the resolver's intrinsic text measurement. Therefore the exact rows below only verify absolute placement plumbing, not text measurement.

| element | resolved box | DOM box | note |
|---|---|---|---|
| title | x66 y250 w948 h160 | x66 y250 w948 h160 | exact |
| caption | x66 y1340 w948 h100 | x66 y1340 w948 h100 | exact |
| card | x180 y620 w720 h260 | x180 y620 w720 h260 | exact |
| stamp | x300 y1000 w480 h160, rotation -6° | x292.95 y975.38 w494.10 h209.25 | rotated visual bounding box |

The stamp difference is expected: `resolved` stores the unrotated layout box, while the DOM measurement reports the post-transform bounding box. The post-lint must compare rotated elements using a transformed bounding box, not treat this as an ordinary overflow.

This is a placement smoke baseline, not a text-measurement baseline and not the final tolerance. The next baseline must use resolver-generated `fontSize`, `lineCount`, `textWidth`, and `textHeight`, then measure natural text height, line rects, overflow, and font readiness.
