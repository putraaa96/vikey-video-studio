# Storyboard v2

Storyboard v2 is the canonical visual contract between production, approval, and Remotion.

- The LLM produces `layout` intent and visual meaning.
- A resolver produces `resolved` coordinates.
- `lint()` validates token cues, style tokens, safe area, relationships, and geometry.
- Only the resolved snapshot is approved and locked.
- Remotion reads storyboard elements; motion presets only interpolate movement.

Use `hashStoryboard()` for the visual snapshot and `hashRenderSnapshot()` for a reproducible render identity.
