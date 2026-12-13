# Storyboard component size contract

Storyboard components receive a resolved snapshot from the resolver. The component is an executor, not a layout engine.

- `resolved.x/y/width/height` are the only placement and box dimensions.
- `resolved.fontSize` is the final font size; components never reduce or recalculate it.
- Components use absolute positioning in the 1080x1920 design canvas.
- Components do not apply `below`, `rightOf`, `zone`, `gap`, or parent layout.
- Components do not silently clamp, move, resize, or reflow the resolved box.
- Text overflow is visible to the still measurement gate; it is not silently hidden as a fix.
- Motion presets may transform the element during animation, but the resting box remains the resolved box.

The same components are used by still previews and MP4 renders.
